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
