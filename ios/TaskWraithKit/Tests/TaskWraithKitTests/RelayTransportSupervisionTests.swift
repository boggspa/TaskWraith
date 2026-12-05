// Single-flight dial supervision for RelayTransportClient — the transport-level
// half of the reconnect-storm fix. The relay evicts the incumbent seat
// pre-handshake when a second socket arrives on the same sessionId
// (relay/src/server.ts takeover, close 4006), so a duplicate connect() on a
// live client must NOT open a second socket: it would destroy the healthy
// session it meant to recover. These tests pin that contract, plus the
// explicit re-dial paths (socket gone, session changed, forceConnect).

import Foundation
import Testing

@testable import TaskWraithKit

@Suite("Relay transport single-flight dial")
struct RelayTransportSupervisionTests {
    private func makeClient() throws -> RelayTransportClient {
        try RelayTransportClient(identitySeed: Data(repeating: 7, count: 32))
    }

    private func makeBootstrap(sessionId: String = "sess-a") -> PairingBootstrapPayload {
        let macIdentity = TWKeys.generateIdentity()
        return PairingBootstrapPayload(
            v: 1, protocol: TWProtocol.id, relayUrl: "wss://relay.invalid",
            sessionId: sessionId,
            macIdentityPubKey: Base64.encode(macIdentity.publicKey.rawRepresentation),
            macDisplayName: "Test Mac",
            expiresAt: .greatestFiniteMagnitude)
    }

    /// A real task object that is never resumed — no network operation occurs.
    private func inertTask(_ suffix: String) -> URLSessionWebSocketTask {
        URLSession.shared.webSocketTask(with: URL(string: "wss://reconnect.invalid\(suffix)")!)
    }

    @Test("a duplicate connect on an established session keeps the same socket")
    func duplicateConnectKeepsSocket() async throws {
        let client = try makeClient()
        try await client.scan(makeBootstrap())
        let first = inertTask("/v1/session/sess-a")
        await client.installSocketForTesting(first, established: true)

        try await client.connect()
        #expect(await client.activeSocketTaskForTesting === first)
        #expect(await client.isEstablished)

        try await client.connect()
        #expect(await client.activeSocketTaskForTesting === first)
        first.cancel(with: .goingAway, reason: nil)
        await client.close()
    }

    @Test("connect coalesces while the handshake is still in flight")
    func concurrentConnectCoalesces() async throws {
        let client = try makeClient()
        try await client.scan(makeBootstrap())
        let first = inertTask("/v1/session/sess-a")
        await client.installSocketForTesting(first, established: false)

        try await client.connect()
        try await client.connect()
        try await client.connect()
        #expect(await client.activeSocketTaskForTesting === first)
        #expect(!(await client.isEstablished))
        first.cancel(with: .goingAway, reason: nil)
        await client.close()
    }

    @Test("connect after the socket died re-dials instead of no-oping")
    func connectAfterDropRedials() async throws {
        let client = try makeClient()
        try await client.scan(makeBootstrap())
        let first = inertTask("/v1/session/sess-a")
        await client.installSocketForTesting(first, established: true)
        await client.dropConnection()
        #expect(await client.activeSocketTaskForTesting == nil)

        try await client.connect()
        let second = await client.activeSocketTaskForTesting
        #expect(second != nil)
        #expect(second !== first)
        await client.close()
    }

    @Test("rescanning with the SAME session id still re-dials onto fresh crypto state")
    func rescanSameSessionIdRedials() async throws {
        let client = try makeClient()
        try await client.scan(makeBootstrap(sessionId: "sess-a"))
        let first = inertTask("/v1/session/sess-a")
        await client.installSocketForTesting(first, established: true)

        // scan/resolveAndScan installs a NEW E2eeSession even when the session
        // id is unchanged; the old socket still carries the old keys, so the
        // coalescing guard must key on the session instance, not the id alone.
        try await client.scan(makeBootstrap(sessionId: "sess-a"))
        try await client.connect()
        let second = await client.activeSocketTaskForTesting
        #expect(second != nil)
        #expect(second !== first)
        await client.close()
    }

    @Test("connect with a changed session id re-dials even with a live socket")
    func connectAfterSessionChangeRedials() async throws {
        let client = try makeClient()
        try await client.scan(makeBootstrap(sessionId: "sess-a"))
        let first = inertTask("/v1/session/sess-a")
        await client.installSocketForTesting(first, established: true)

        // resolveAndScan / re-scan lands a NEW session id on the same client.
        try await client.scan(makeBootstrap(sessionId: "sess-b"))
        try await client.connect()
        let second = await client.activeSocketTaskForTesting
        #expect(second != nil)
        #expect(second !== first)
        await client.close()
    }

    @Test("forceConnect and reconnect always open a fresh socket")
    func forceConnectRedials() async throws {
        let client = try makeClient()
        try await client.scan(makeBootstrap())
        let first = inertTask("/v1/session/sess-a")
        await client.installSocketForTesting(first, established: true)

        try await client.forceConnect()
        let second = await client.activeSocketTaskForTesting
        #expect(second != nil)
        #expect(second !== first)

        try await client.reconnect()
        let third = await client.activeSocketTaskForTesting
        #expect(third != nil)
        #expect(third !== second)
        await client.close()
    }

    @Test("connect without a scanned bootstrap still throws")
    func connectWithoutScanThrows() async throws {
        let client = try makeClient()
        do {
            try await client.connect()
            Issue.record("connect without a scan should throw")
        } catch TransportError.notScanned {
            // Expected.
        } catch {
            Issue.record("unexpected error: \(error)")
        }
        do {
            try await client.forceConnect()
            Issue.record("forceConnect without a scan should throw")
        } catch TransportError.notScanned {
            // Expected.
        } catch {
            Issue.record("unexpected error: \(error)")
        }
        await client.close()
    }
}

// Ack lifecycle for direct sends — the command half of the one-supervisor
// change. Once the session is established and a socket is live, request()
// sends straight out (no peer preflight gate) and the correlated bridge.ack
// decides the outcome. A socket teardown releases every in-flight request
// ON THAT SOCKET as AckErrors.disconnected — ambiguous post-send, never a
// safe auto-replay — while hostUnavailable is thrown only when the guard
// rejects before enqueue, i.e. provably unsent.

@Suite("Relay transport ack lifecycle")
struct RelayTransportAckLifecycleTests {
    private func makeClient() throws -> RelayTransportClient {
        try RelayTransportClient(identitySeed: Data(repeating: 7, count: 32))
    }

    private func makeBootstrap(sessionId: String = "sess-a") -> PairingBootstrapPayload {
        let macIdentity = TWKeys.generateIdentity()
        return PairingBootstrapPayload(
            v: 1, protocol: TWProtocol.id, relayUrl: "wss://relay.invalid",
            sessionId: sessionId,
            macIdentityPubKey: Base64.encode(macIdentity.publicKey.rawRepresentation),
            macDisplayName: "Test Mac",
            expiresAt: .greatestFiniteMagnitude)
    }

    private func inertTask(_ suffix: String) -> URLSessionWebSocketTask {
        URLSession.shared.webSocketTask(with: URL(string: "wss://reconnect.invalid\(suffix)")!)
    }

    private func establishedClient() async throws -> RelayTransportClient {
        let client = try makeClient()
        try await client.scan(makeBootstrap())
        await client.installSocketForTesting(inertTask("/v1/session/sess-a"), established: true)
        return client
    }

    private func waitForAckWaiters(_ client: RelayTransportClient, _ count: Int) async {
        for _ in 0..<200 {
            if await client.ackWaiterCountForTesting == count { return }
            try? await Task.sleep(nanoseconds: 5_000_000)
        }
    }

    @Test("a request on a live session sends directly and resolves on its own ack timeout")
    func liveSessionRequestResolvesOnAckTimeout() async throws {
        let client = try await establishedClient()
        let start = Date()
        // No peer probe gates the send: the old 6s preflight would have
        // thrown hostUnavailable here, because no pong can arrive on an
        // inert task.
        let ack = try await client.request("test.action", params: [:], timeoutMs: 300)
        let elapsed = Date().timeIntervalSince(start)
        #expect(!ack.ok)
        #expect(ack.error == AckErrors.timeout)
        #expect(elapsed < 2.0)
        await client.close()
    }

    @Test("the legacy skipPeerPreflight flag no longer gates the send")
    func skipPeerPreflightIsInert() async throws {
        let client = try await establishedClient()
        let ack = try await client.request(
            "test.action", params: [:], timeoutMs: 200, skipPeerPreflight: true)
        #expect(ack.error == AckErrors.timeout)
        await client.close()
    }

    @Test("a request with no established socket throws hostUnavailable as provably unsent")
    func unestablishedRequestThrowsHostUnavailable() async throws {
        let client = try makeClient()
        try await client.scan(makeBootstrap())
        // No socket at all: nothing can be enqueued, so the throw is safe to retry.
        do {
            _ = try await client.request("test.action", params: [:], timeoutMs: 200)
            Issue.record("request without a socket should throw")
        } catch TransportError.hostUnavailable {
            // Expected.
        } catch {
            Issue.record("unexpected error: \(error)")
        }
        // Socket present but the handshake has not finished.
        await client.installSocketForTesting(inertTask("/v1/session/sess-a"), established: false)
        do {
            _ = try await client.request("test.action", params: [:], timeoutMs: 200)
            Issue.record("request before establishment should throw")
        } catch TransportError.hostUnavailable {
            // Expected.
        } catch {
            Issue.record("unexpected error: \(error)")
        }
        await client.close()
    }

    @Test("a socket drop releases the in-flight ack as disconnected, not a leak or a full timeout")
    func dropReleasesPendingAckAsDisconnected() async throws {
        let client = try await establishedClient()
        let pending = Task { try await client.request("test.action", params: [:], timeoutMs: 10_000) }
        await waitForAckWaiters(client, 1)
        #expect(await client.ackWaiterCountForTesting == 1)

        let start = Date()
        await client.dropConnection()
        let ack = try await pending.value
        let elapsed = Date().timeIntervalSince(start)
        #expect(!ack.ok)
        #expect(ack.error == AckErrors.disconnected)
        #expect(ack.error != AckErrors.timeout)
        #expect(elapsed < 2.0)  // released at teardown, not after the 10s timeout
        #expect(await client.ackWaiterCountForTesting == 0)
        await client.close()
    }

    @Test("close releases in-flight acks as disconnected too")
    func closeReleasesPendingAck() async throws {
        let client = try await establishedClient()
        let pending = Task { try await client.request("test.action", params: [:], timeoutMs: 10_000) }
        await waitForAckWaiters(client, 1)
        #expect(await client.ackWaiterCountForTesting == 1)
        await client.close()
        let ack = try await pending.value
        #expect(ack.error == AckErrors.disconnected)
        #expect(await client.ackWaiterCountForTesting == 0)
    }

    @Test("every in-flight request on the dying socket is released and a re-dial bumps the generation")
    func allWaitersReleasedAndGenerationBumps() async throws {
        let client = try await establishedClient()
        let first = Task { try await client.request("a.one", params: [:], timeoutMs: 10_000) }
        let second = Task { try await client.request("a.two", params: [:], timeoutMs: 10_000) }
        await waitForAckWaiters(client, 2)
        #expect(await client.ackWaiterCountForTesting == 2)

        let genBefore = await client.dialGenerationForTesting
        await client.dropConnection()
        for task in [first, second] {
            let ack = try await task.value
            #expect(ack.error == AckErrors.disconnected)
        }
        #expect(await client.ackWaiterCountForTesting == 0)

        try await client.forceConnect()
        #expect(await client.dialGenerationForTesting == genBefore + 1)
        await client.close()
    }
}
