// taskwraith-e2ee-v1 — the iOS endpoint of the transport. The production
// counterpart of tests/fake-iphone/FakeIphoneClient.ts: scan a QR bootstrap
// (or resolve a trusted reconnect), open the relay WebSocket, drive the
// E2eeSession handshake, then exchange encrypted app messages.
//
// An actor so all session + socket state is serialized; the receive loop and
// public API hop onto it. Outbound frames drain from the session in call order
// and are awaited sequentially, preserving wire order. The identity crosses the
// isolation boundary as a 32-byte seed (Sendable) and is reconstructed into a
// CryptoKit key inside the actor.

import Foundation
import CryptoKit

/// Result slot for a WebSocket ping whose completion lands on a URLSession
/// queue while the probe polls from the actor.
private final class PingOutcome: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: Bool?

    var value: Bool? {
        lock.lock()
        defer { lock.unlock() }
        return stored
    }

    func set(_ value: Bool) {
        lock.lock()
        if stored == nil { stored = value }
        lock.unlock()
    }
}

public enum TransportEvent: Sendable {
    case confirmCode(String)
    case established
    case message(method: String, params: Data?)
    case error(String)
    case closed
}

public struct AckResult: Sendable {
    public let ok: Bool
    public let result: Data?  // raw JSON of `result`, if any
    public let error: String?

    public init(ok: Bool, result: Data?, error: String?) {
        self.ok = ok
        self.result = result
        self.error = error
    }
}

/// `AckResult.error` strings are a contract with the session model and the
/// offline outbox. `timeout` = the link still looks calm but the Mac never
/// answered; `disconnected` = the socket died with the request in flight.
/// BOTH are ambiguous post-send (the frame may have been delivered) and must
/// never be auto-replayed as a mutation. Only a thrown
/// `TransportError.hostUnavailable` from `request` means provably unsent.
public enum AckErrors {
    public static let timeout = "timeout"
    public static let disconnected = "disconnected"
}

public enum TransportError: Error, Sendable {
    case invalidRelayUrl
    case notScanned
    case resolveFailed(Int)
    case resolveNoSession
    case timeout(String)
    case hostUnavailable
    case badBootstrap(String)
    case badIdentity
}

extension TransportError: LocalizedError {
    public var errorDescription: String? {
        switch self {
        case .invalidRelayUrl:
            return "Invalid relay URL — refresh the QR and try again."
        case .notScanned:
            return "No pairing code has been scanned yet."
        case .resolveFailed(let status):
            return "The Mac's relay could not resolve this paired device (HTTP \(status))."
        case .resolveNoSession:
            return "The Mac is not advertising an active session for this device."
        case .timeout(let stage):
            return "Timed out during \(stage)."
        case .hostUnavailable:
            return "Your Mac isn't responding. Wake it, then retry; your synced threads are still available."
        case .badBootstrap(let reason):
            return "Invalid pairing code: \(reason)."
        case .badIdentity:
            return "This device's pairing identity could not be loaded."
        }
    }
}

public actor RelayTransportClient {
    /// Matches `relay/src/server.ts` `maxFrameBytes` (16 MiB). URLSession's
    /// 1 MiB default fails `receive()` on multi-hundred-thread HostSnapshots.
    public static let maxWebSocketMessageBytes = 16 * 1024 * 1024

    private let identity: Curve25519.Signing.PrivateKey
    private let identityPubKeyB64: String
    private var session: E2eeSession?
    private var bootstrap: PairingBootstrapPayload?
    private var wsTask: URLSessionWebSocketTask?
    /// Session id of the socket we last dialled. A duplicate connect() on the
    /// SAME session must not open a second socket: the relay evicts the
    /// incumbent seat pre-handshake on arrival (server.ts takeover, 4006), so a
    /// duplicate dial tore down the healthy session it meant to recover.
    private var dialledSessionId: String?
    /// The session instance the current socket dialled. scan/resolveAndScan
    /// installs a NEW E2eeSession via createSession — even for the same
    /// sessionId — so the coalescing guard keys on the instance, not just the
    /// id, and a rescan can never coalesce onto the old socket's crypto state.
    private var dialledSession: E2eeSession?
    private let urlSession: URLSession

    private var established = false
    private var establishmentError: Error?
    /// Every WebSocket frame received on the live socket, authenticated or not —
    /// proof the relay socket itself is up.
    private var inboundFrameCount: UInt64 = 0
    private var establishedWaiters: [UUID: CheckedContinuation<Void, Error>] = [:]
    /// An in-flight request, tied to the socket generation it was enqueued on.
    /// A socket teardown resolves only its own waiters as
    /// `AckErrors.disconnected` (ambiguous post-send — never auto-replay);
    /// waiters on a newer socket survive an older socket's death.
    private struct AckWaiter {
        let continuation: CheckedContinuation<AckResult, Never>
        let task: URLSessionWebSocketTask
        let generation: UInt64
    }
    private var ackWaiters: [String: AckWaiter] = [:]
    /// Bumped on every dial; recorded per waiter so a teardown can tell which
    /// link actually carried the request.
    private var dialGeneration: UInt64 = 0
    private var requestCounter = 0

    private let eventContinuation: AsyncStream<TransportEvent>.Continuation
    public nonisolated let events: AsyncStream<TransportEvent>

    /// `identitySeed` is the 32-byte Ed25519 raw representation the app persists
    /// in the Keychain (`Curve25519.Signing.PrivateKey().rawRepresentation`).
    public init(identitySeed: Data, urlSession: URLSession = .shared) throws {
        guard let key = try? Curve25519.Signing.PrivateKey(rawRepresentation: identitySeed) else {
            throw TransportError.badIdentity
        }
        self.identity = key
        self.identityPubKeyB64 = Base64.encode(key.publicKey.rawRepresentation)
        self.urlSession = urlSession
        var cont: AsyncStream<TransportEvent>.Continuation!
        self.events = AsyncStream { cont = $0 }
        self.eventContinuation = cont
    }

    public var isEstablished: Bool { established }
    public var currentSessionId: String? { bootstrap?.sessionId }
    var establishedWaiterCount: Int { establishedWaiters.count }
    var ackWaiterCountForTesting: Int { ackWaiters.count }
    var dialGenerationForTesting: UInt64 { dialGeneration }
    var receivedFrameCount: UInt64 { inboundFrameCount }
    // Test seams (internal, like the ones above): simulate a dialled socket and
    // its establishment state without standing up a relay.
    var activeSocketTaskForTesting: URLSessionWebSocketTask? { wsTask }
    func installSocketForTesting(_ task: URLSessionWebSocketTask?, established: Bool) {
        wsTask = task
        self.established = established
        if task != nil {
            dialledSession = session
            dialledSessionId = bootstrap?.sessionId
        }
    }
    public nonisolated var identityPublicKeyBase64: String { identityPubKeyB64 }

    // ── Pairing entry points ──────────────────────────────────────────────────

    /// Scan a QR bootstrap: validate, pin the Mac identity, create the session.
    public func scan(_ payload: PairingBootstrapPayload) throws {
        guard payload.v == 1, payload.protocol == TWProtocol.id else {
            throw TransportError.badBootstrap("unsupported protocol \(payload.protocol)")
        }
        // Defense-in-depth (review LOW): the Mac reaps an expired pairing
        // listener, but reject a stale QR phone-side too. resolveAndScan
        // passes .greatestFiniteMagnitude, so reconnect is unaffected.
        let nowMs = Date().timeIntervalSince1970 * 1000
        if payload.expiresAt.isFinite, payload.expiresAt > 0, payload.expiresAt < nowMs {
            throw TransportError.badBootstrap("pairing code expired")
        }
        // Reject a bootstrap whose Mac key can't be imported — otherwise
        // createSession would leave peerIdentity nil and silently degrade to
        // trust-on-first-use with no pin (review LOW).
        guard let raw = Base64.decode(payload.macIdentityPubKey),
            (try? TWKeys.importEd25519PublicKey(raw: raw)) != nil
        else {
            throw TransportError.badBootstrap("invalid Mac identity key")
        }
        createSession(from: payload)
    }

    /// Trusted reconnect: ask the relay's resolve directory where the paired
    /// Mac is now listening, then create a session on that sessionId.
    ///
    /// `timeoutMs` bounds the WHOLE resolve roundtrip — a dial to an
    /// unroutable door (cellular → a LAN-only candidate) blackholes rather
    /// than erroring, and `task.receive()` would otherwise wait on the OS
    /// timeout for minutes. The multi-door candidate walk depends on this
    /// failing fast.
    public func resolveAndScan(
        relayUrl: String, macIdentityPubKey: String, timeoutMs: Int = 10_000
    ) async throws {
        let nonce = Data((0..<16).map { _ in UInt8.random(in: 0...255) })
        let issuedAt = Int64(Date().timeIntervalSince1970 * 1000)
        let request = try TWResolve.signResolveRequest(
            identity: identity, macIdentityPubKey: macIdentityPubKey, nonce: nonce,
            issuedAt: issuedAt)
        guard let resolveUrl = URL(string: "\(Self.wsBase(relayUrl))/v1/resolve") else {
            throw TransportError.invalidRelayUrl
        }
        var urlRequest = URLRequest(url: resolveUrl)
        urlRequest.setValue(TWProtocol.id, forHTTPHeaderField: "x-taskwraith-protocol")
        let task = urlSession.webSocketTask(with: urlRequest)
        task.maximumMessageSize = Self.maxWebSocketMessageBytes
        task.resume()
        let requestData = try TWCoders.encoder.encode(request)
        guard let requestText = String(data: requestData, encoding: .utf8) else {
            task.cancel(with: .goingAway, reason: nil)
            throw TransportError.invalidRelayUrl
        }
        let message: URLSessionWebSocketTask.Message
        do {
            message = try await withTaskCancellationHandler {
                try await withThrowingTaskGroup(
                    of: URLSessionWebSocketTask.Message.self
                ) { group in
                    group.addTask {
                        try await task.send(.string(requestText))
                        return try await task.receive()
                    }
                    group.addTask {
                        try await Task.sleep(nanoseconds: UInt64(timeoutMs) * 1_000_000)
                        // A cancelled task group still waits for its receive child.
                        // Close the socket here so an unroutable door cannot hold
                        // the whole candidate walk past this deadline.
                        task.cancel(with: .goingAway, reason: nil)
                        throw TransportError.timeout("resolve")
                    }
                    let first = try await group.next()!
                    group.cancelAll()
                    return first
                }
            } onCancel: {
                task.cancel(with: .goingAway, reason: nil)
            }
        } catch {
            task.cancel(with: .goingAway, reason: nil)
            throw error
        }
        task.cancel(with: .normalClosure, reason: nil)
        let data: Data?
        switch message {
        case .string(let text): data = text.data(using: .utf8)
        case .data(let raw): data = raw
        @unknown default: data = nil
        }
        guard let data else { throw TransportError.resolveNoSession }
        struct ResolveResponse: Decodable { let ok: Bool; let sessionId: String?; let status: Int? }
        let decoded = try TWCoders.decoder.decode(ResolveResponse.self, from: data)
        if let status = decoded.status, status != 200 { throw TransportError.resolveFailed(status) }
        guard decoded.ok, let sessionId = decoded.sessionId else {
            throw TransportError.resolveNoSession
        }
        createSession(
            from: PairingBootstrapPayload(
                v: 1, protocol: TWProtocol.id, relayUrl: relayUrl, sessionId: sessionId,
                macIdentityPubKey: macIdentityPubKey, macDisplayName: "",
                expiresAt: .greatestFiniteMagnitude))
    }

    private func createSession(from payload: PairingBootstrapPayload) {
        bootstrap = payload
        let macIdentity = Base64.decode(payload.macIdentityPubKey).flatMap {
            try? TWKeys.importEd25519PublicKey(raw: $0)
        }
        session = E2eeSession(
            role: .iphone, sessionId: payload.sessionId, identity: identity,
            peerIdentity: macIdentity)
    }

    // ── Connection ────────────────────────────────────────────────────────────

    /// Single-flight dial. A connect on a live socket for the SAME session is a
    /// no-op (or a coalesce while the handshake is still in flight): a second
    /// socket on the same sessionId makes the relay evict the incumbent seat
    /// pre-handshake (server.ts takeover, close 4006), so a duplicate dial tore
    /// down the healthy session it meant to "recover" — the reconnect storm's
    /// transport-level amplifier. Re-dial only when the socket is actually gone
    /// or the session changed; use forceConnect() for an explicit re-dial.
    public func connect() throws {
        guard let bootstrap, let session else { throw TransportError.notScanned }
        if wsTask != nil, dialledSession === session, dialledSessionId == bootstrap.sessionId {
            return
        }
        try dial()
    }

    /// Explicit re-dial even when a live socket exists for the same session
    /// (e.g. after learning the seat was evicted).
    public func forceConnect() throws {
        guard bootstrap != nil, session != nil else { throw TransportError.notScanned }
        try dial()
    }

    private func dial() throws {
        guard let bootstrap, let session else { throw TransportError.notScanned }
        let base = bootstrap.relayUrl.hasSuffix("/")
            ? String(bootstrap.relayUrl.dropLast()) : bootstrap.relayUrl
        guard let sessionUrl = URL(string: "\(base)/v1/session/\(bootstrap.sessionId)") else {
            throw TransportError.invalidRelayUrl
        }
        dropConnection()
        // New link generation: ack waiters enqueued from here on belong to
        // this socket; the old generation's waiters were already released by
        // dropConnection() above.
        dialGeneration &+= 1
        // A rehandshake must not send output queued for the previous socket.
        _ = session.drainOutbox()
        _ = session.takeEstablishedEdge()
        var request = URLRequest(url: sessionUrl)
        request.setValue("iphone", forHTTPHeaderField: "x-taskwraith-role")
        request.setValue(TWProtocol.id, forHTTPHeaderField: "x-taskwraith-protocol")
        let task = urlSession.webSocketTask(with: request)
        task.maximumMessageSize = Self.maxWebSocketMessageBytes
        wsTask = task
        dialledSession = session
        dialledSessionId = bootstrap.sessionId
        task.resume()
        session.start()
        Task { await self.drainAndTransmit() }
        Task { await self.receiveLoop(task) }
    }

    public func connectAndWaitEstablished(timeoutMs: Int = 8000) async throws {
        try connect()
        try await waitForEstablished(timeoutMs: timeoutMs)
    }

    public func waitForEstablished(timeoutMs: Int = 8000) async throws {
        try Task.checkCancellation()
        if established { return }
        if let establishmentError { throw establishmentError }
        let id = UUID()
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
                if Task.isCancelled {
                    c.resume(throwing: CancellationError())
                    return
                }
                establishedWaiters[id] = c
                scheduleEstablishedTimeout(id: id, after: timeoutMs)
            }
        } onCancel: {
            Task { await self.failEstablishedWaiter(id, error: CancellationError()) }
        }
    }

    private func scheduleEstablishedTimeout(id: UUID, after ms: Int) {
        Task {
            try? await Task.sleep(nanoseconds: UInt64(ms) * 1_000_000)
            self.failEstablishedWaiter(id, error: TransportError.timeout("established"))
        }
    }

    private func failEstablishedWaiter(_ id: UUID, error: Error) {
        establishedWaiters.removeValue(forKey: id)?.resume(throwing: error)
    }

    private func failEstablishedWaiters(_ error: Error) {
        let waiters = establishedWaiters
        establishedWaiters.removeAll()
        for waiter in waiters.values { waiter.resume(throwing: error) }
    }

    /// Hard drop (no close handshake), like losing coverage. Session app state
    /// survives; reconnect() re-handshakes on the same session.
    public func dropConnection() {
        established = false
        establishmentError = nil
        if let task = wsTask {
            wsTask = nil
            task.cancel(with: .goingAway, reason: nil)
            failAckWaiters(for: task, error: AckErrors.disconnected)
        }
        failEstablishedWaiters(TransportError.hostUnavailable)
    }

    /// Explicit re-dial — preserves the old reconnect() meaning (always a fresh
    /// socket). Plain connect() is single-flight; see its doc comment.
    public func reconnect() throws { try forceConnect() }

    public func close() {
        established = false
        establishmentError = nil
        if let task = wsTask {
            wsTask = nil
            task.cancel(with: .normalClosure, reason: nil)
            failAckWaiters(for: task, error: AckErrors.disconnected)
        }
        failEstablishedWaiters(TransportError.hostUnavailable)
        eventContinuation.yield(.closed)
    }

    /// Prove the relay socket. A WebSocket pong is one proof; ANY inbound frame
    /// is another, and the second matters: while a large push is streaming in,
    /// the pong (a control frame) sits behind the data already in flight on the
    /// same TCP stream and can miss a short deadline on a perfectly healthy
    /// link. Reading that miss as "dead" tore down live sessions mid-sync, so
    /// traffic observed during the wait counts as alive.
    public func checkSocketAlive(timeoutMs: Int = 2_500) async -> Bool {
        guard let task = wsTask else { return false }
        let baseline = inboundFrameCount
        let outcome = PingOutcome()
        task.sendPing { error in outcome.set(error == nil) }
        let pollMs = 100
        var waitedMs = 0
        while waitedMs < timeoutMs {
            guard wsTask === task else { return false }
            if inboundFrameCount > baseline { return true }
            if let ponged = outcome.value { return ponged }
            guard !Task.isCancelled else { return false }
            let sleepMs = min(pollMs, timeoutMs - waitedMs)
            try? await Task.sleep(nanoseconds: UInt64(sleepMs) * 1_000_000)
            waitedMs += sleepMs
        }
        return wsTask === task && inboundFrameCount > baseline
    }

    /// Prove the authenticated computer endpoint is awake, not merely the
    /// phone's WebSocket connection to the relay. Repeated encrypted pings make
    /// this a small best-effort wake window on Macs configured for network wake;
    /// a screen-locked but awake Mac answers immediately.
    ///
    /// A pong is not the only proof. Any frame that passes the session's GCM
    /// check was sealed by the peer, so it is equally live evidence — and right
    /// after an establish the Mac streams a projection snapshot large enough
    /// that its pong queues behind it past this deadline. Counting those frames
    /// is what stops a busy-but-healthy Mac from being declared unreachable.
    public func checkPeerAlive(timeoutMs: Int = 6_000) async -> Bool {
        guard established, let session, let task = wsTask else { return false }
        let baseline = session.peerPongCount
        let frameBaseline = session.peerAuthenticatedFrameCount
        let pollMs = 100
        let pingEveryMs = 1_000
        var waitedMs = 0
        var nextPingAtMs = 0

        while waitedMs < timeoutMs {
            guard established, self.session === session, wsTask === task else { return false }
            if session.peerPongCount > baseline
                || session.peerAuthenticatedFrameCount > frameBaseline
            {
                return true
            }
            if waitedMs >= nextPingAtMs {
                session.ping()
                await drainAndTransmit()
                nextPingAtMs += pingEveryMs
            }
            guard !Task.isCancelled else { return false }
            let sleepMs = min(pollMs, timeoutMs - waitedMs)
            try? await Task.sleep(nanoseconds: UInt64(sleepMs) * 1_000_000)
            waitedMs += sleepMs
        }
        return established && wsTask === task
            && (session.peerPongCount > baseline
                || session.peerAuthenticatedFrameCount > frameBaseline)
    }

    // ── App messages ────────────────────────────────────────────────────────────

    public func sendAction(_ method: String, params: Data?) async {
        guard let session else { return }
        do { try session.sendApp(method, params: params) } catch {
            eventContinuation.yield(
                .error(TransportErrorCopy.friendlyMessage(for: error, relayUrl: bootstrap?.relayUrl)))
        }
        await drainAndTransmit()
    }

    /// Send an action on the live session and await its correlated
    /// `bridge.ack` — the ack alone decides the command's outcome.
    ///
    /// Supervision rule (one owner of the socket): once the session is
    /// established and a socket is live, the command goes straight out. No
    /// liveness preflight gates the send — a busy Mac looks like a thinking
    /// Mac, not a dead relay. Outcomes:
    /// - a `bridge.ack` resolves with the Mac's result;
    /// - no answer within `timeoutMs` resolves `AckErrors.timeout`;
    /// - the socket dying with the request in flight resolves
    ///   `AckErrors.disconnected` (see `failAckWaiters(for:error:)`).
    /// Both error outcomes are ambiguous post-send and must never be
    /// auto-replayed; only the `hostUnavailable` throw below is provably
    /// unsent, because this guard runs before anything is enqueued.
    ///
    /// `skipPeerPreflight` is retained for source compatibility with callers
    /// that used to share a peer probe; sends no longer wait on any probe.
    public func request(
        _ method: String, params: [String: Any], timeoutMs: Int = 8000,
        skipPeerPreflight: Bool = false
    ) async throws -> AckResult {
        guard established, let task = wsTask else { throw TransportError.hostUnavailable }
        requestCounter += 1
        let requestId = "ios-req-\(requestCounter)"
        var withId = params
        withId["requestId"] = requestId
        let body = try JSONSerialization.data(withJSONObject: withId)
        let generation = dialGeneration
        return await withCheckedContinuation { (c: CheckedContinuation<AckResult, Never>) in
            ackWaiters[requestId] = AckWaiter(
                continuation: c, task: task, generation: generation)
            Task {
                await self.sendOnLiveSocket(
                    method, params: body, task: task, generation: generation)
            }
            Task {
                try? await Task.sleep(nanoseconds: UInt64(timeoutMs) * 1_000_000)
                self.fireAckTimeout(requestId)
            }
        }
    }

    public func requestSerialized(
        _ method: String, paramsData: Data, timeoutMs: Int = 8000
    ) async throws -> AckResult {
        try await requestSerialized(
            method, paramsData: paramsData, timeoutMs: timeoutMs, skipPeerPreflight: false)
    }

    public func requestSerialized(
        _ method: String, paramsData: Data, timeoutMs: Int, skipPeerPreflight: Bool
    ) async throws -> AckResult {
        let object =
            (try JSONSerialization.jsonObject(with: paramsData, options: [.fragmentsAllowed])
                as? [String: Any]) ?? [:]
        return try await request(
            method, params: object, timeoutMs: timeoutMs, skipPeerPreflight: skipPeerPreflight)
    }

    private func fireAckTimeout(_ requestId: String) {
        guard let waiter = ackWaiters.removeValue(forKey: requestId) else { return }
        waiter.continuation.resume(
            returning: AckResult(ok: false, result: nil, error: AckErrors.timeout))
    }

    /// Enqueue + transmit a command only while the exact socket its waiter was
    /// registered on is still the live link (same task, same dial generation).
    /// After a re-dial the teardown has already resolved the waiter as
    /// disconnected, and this must NOT enqueue the old command onto the new
    /// link — a scheduled send re-entering after a redial would otherwise
    /// replay the command on the fresh socket.
    private func sendOnLiveSocket(
        _ method: String, params: Data, task: URLSessionWebSocketTask, generation: UInt64
    ) async {
        guard wsTask === task, dialGeneration == generation else {
            failAckWaiters(for: task, error: AckErrors.disconnected)
            return
        }
        await sendAction(method, params: params)
    }

    /// Resolve every waiter carried by `task` with the given ambiguous
    /// post-send error. Called on every socket teardown (drop, close, re-dial,
    /// receive/send failure) so a dead link never leaks a continuation and
    /// never leaves a command waiting out its full timeout. The request may
    /// have reached the Mac, so this is an AckResult error — never a thrown
    /// hostUnavailable, and never a safe auto-replay.
    private func failAckWaiters(for task: URLSessionWebSocketTask, error: String) {
        for (id, waiter) in ackWaiters where waiter.task === task {
            ackWaiters.removeValue(forKey: id)
            waiter.continuation.resume(returning: AckResult(ok: false, result: nil, error: error))
        }
    }

    public func ping() async {
        session?.ping()
        await drainAndTransmit()
    }

    // ── Internals ────────────────────────────────────────────────────────────────

    private func receiveLoop(_ task: URLSessionWebSocketTask) async {
        dbg("receiveLoop start")
        while wsTask === task {
            do {
                let message = try await task.receive()
                await processReceivedMessage(message, from: task)
            } catch {
                dbg("recv error \(error)")
                if wsTask === task {
                    established = false
                    wsTask = nil
                    failAckWaiters(for: task, error: AckErrors.disconnected)
                    failEstablishedWaiters(TransportError.hostUnavailable)
                    eventContinuation.yield(
                        .error(TransportErrorCopy.friendlyMessage(
                            for: error, relayUrl: bootstrap?.relayUrl)))
                    eventContinuation.yield(.closed)
                }
                return
            }
        }
    }

    /// The actor may be reentered while `receive()` is suspended. A frame from
    /// the socket we just replaced must not advance the new handshake.
    func processReceivedMessage(
        _ message: URLSessionWebSocketTask.Message, from task: URLSessionWebSocketTask
    ) async {
        guard wsTask === task else { return }
        // The relay forwards frames verbatim; the `ws` library re-sends a
        // received text frame as a Buffer → a BINARY WS frame. So accept
        // BOTH .string and .data and decode the UTF-8 JSON either way.
        let data: Data?
        switch message {
        case .string(let text): data = text.data(using: .utf8)
        case .data(let raw): data = raw
        @unknown default: data = nil
        }
        inboundFrameCount &+= 1
        if let data {
            dbg("recv \(String(data: data, encoding: .utf8)?.prefix(80) ?? "<binary>")")
            if let frame = try? TWCoders.decoder.decode(E2eeFrame.self, from: data) {
                session?.handleFrame(frame)
                await drainAndTransmit()
            } else {
                dbg("recv DECODE-FAIL")
            }
        }
    }

    /// Drain the session's accumulated outputs after any session call: transmit
    /// frames in order, dispatch delivered messages (+ resolve ack waiters),
    /// surface the confirm code, fulfill establishment, surface errors.
    private func drainAndTransmit() async {
        guard let session, let task = wsTask else { return }
        for frame in session.drainOutbox() {
            if let data = try? TWCoders.encoder.encode(frame),
                let text = String(data: data, encoding: .utf8)
            {
                dbg("send \(text.prefix(80))")
                do {
                    try await task.send(.string(text))
                } catch {
                    dbg("send error \(error)")
                    if wsTask === task {
                        established = false
                        wsTask = nil
                        failAckWaiters(for: task, error: AckErrors.disconnected)
                        failEstablishedWaiters(TransportError.hostUnavailable)
                        eventContinuation.yield(
                            .error(TransportErrorCopy.friendlyMessage(
                                for: error, relayUrl: bootstrap?.relayUrl)))
                        eventContinuation.yield(.closed)
                    }
                    return
                }
                guard wsTask === task, self.session === session else { return }
            }
        }
        guard wsTask === task, self.session === session else { return }
        if let code = session.takeConfirmCode() { eventContinuation.yield(.confirmCode(code)) }
        if session.takeEstablishedEdge() {
            established = true
            let waiters = establishedWaiters
            establishedWaiters.removeAll()
            for waiter in waiters.values { waiter.resume() }
            eventContinuation.yield(.established)
        }
        for message in session.drainMessages() {
            if message.method == "bridge.ack", let params = message.params,
                let obj = try? JSONSerialization.jsonObject(with: params) as? [String: Any],
                let requestId = obj["requestId"] as? String,
                let waiter = ackWaiters.removeValue(forKey: requestId)
            {
                var resultData: Data?
                if let result = obj["result"] {
                    resultData = try? JSONSerialization.data(
                        withJSONObject: result, options: [.fragmentsAllowed])
                }
                waiter.continuation.resume(
                    returning: AckResult(
                        ok: (obj["ok"] as? Bool) ?? false, result: resultData,
                        error: obj["error"] as? String))
            }
            eventContinuation.yield(.message(method: message.method, params: message.params))
        }
        if let error = session.takeError() { reportSessionError(error) }
    }

    /// Preserve authentication failures for both event consumers and the dial
    /// awaiting establishment, including a waiter registered after the error.
    func reportSessionError(_ error: Error) {
        if !established {
            establishmentError = error
            failEstablishedWaiters(error)
        }
        eventContinuation.yield(
            .error(TransportErrorCopy.friendlyMessage(for: error, relayUrl: bootstrap?.relayUrl)))
    }

    private nonisolated static let debugEnabled =
        ProcessInfo.processInfo.environment["TWK_DEBUG"] == "1"
    // @autoclosure here is load-bearing, not style. The debug gate is checked
    // INSIDE this function, so an eagerly-evaluated `String` parameter made
    // every caller build its message even in production. receiveLoop's
    // `dbg("recv \(String(data: data, encoding: .utf8)?.prefix(80) ...))"` thus
    // UTF-8-validated and allocated a String copy of the ENTIRE inbound frame —
    // every frame, every streamed token, on the phone's hottest ingest path —
    // only to throw it away because TWK_DEBUG was unset. Deferring evaluation
    // costs nothing when debug is off and prints identically when it is on.
    private nonisolated func dbg(_ line: @autoclosure () -> String) {
        if Self.debugEnabled { FileHandle.standardError.write(Data("[twk] \(line())\n".utf8)) }
    }

    static func httpBase(_ relayUrl: String) -> String {
        var s = relayUrl
        if s.hasPrefix("ws://") { s = "http://" + s.dropFirst(5) }
        else if s.hasPrefix("wss://") { s = "https://" + s.dropFirst(6) }
        if s.hasSuffix("/") { s = String(s.dropLast()) }
        return s
    }

    static func wsBase(_ relayUrl: String) -> String {
        var s = relayUrl
        if s.hasPrefix("http://") { s = "ws://" + s.dropFirst(7) }
        else if s.hasPrefix("https://") { s = "wss://" + s.dropFirst(8) }
        if s.hasSuffix("/") { s = String(s.dropLast()) }
        return s
    }
}
