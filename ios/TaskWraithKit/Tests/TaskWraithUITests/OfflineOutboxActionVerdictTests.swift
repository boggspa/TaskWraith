import Foundation
import TaskWraithKit
import Testing

@testable import TaskWraithUI

/// What one completed action attempt means for the durable outbox.
///
/// The classification decides whether a prompt may be replayed without asking.
/// It used to live only in the model as `if !ack.ok { return .unreachable }`,
/// which quietly made an ACK TIMEOUT a safe replay — the Mac can execute the
/// command and lose the answer, so the next drain ran it twice. The rule now
/// lives in one pure function, tested here, and the model delegates to it.
@Suite("Offline outbox action verdict")
struct OfflineOutboxActionVerdictTests {
    private func ack(ok: Bool, json: String? = nil, error: String? = nil) -> AckResult {
        AckResult(ok: ok, result: json.map { Data($0.utf8) }, error: error)
    }

    @Test("an ack timeout is UNCONFIRMED, never a safe replay")
    func timeoutIsUnconfirmed() throws {
        let timedOut = ack(ok: false, error: "timeout")
        guard case let .unconfirmed(reason) = OfflineOutboxDelivery.verdict(forAck: timedOut)
        else {
            Issue.record("an ack timeout was classified as safe to replay")
            return
        }
        #expect(reason.contains("timeout"))
        // The distinction the outbox depends on: only a request the transport
        // proves it never enqueued may be replayed automatically.
        #expect(OfflineOutboxDelivery.verdict(forAck: timedOut, provablyUnsent: true) == .unreachable)
    }

    @Test("an outer failure with no Mac verdict is not called a refusal")
    func outerFailureIsNotARefusal() {
        guard
            case .unconfirmed = OfflineOutboxDelivery.verdict(
                forAck: ack(ok: false, error: nil))
        else {
            Issue.record("an unanswered attempt was reported as a Mac refusal")
            return
        }
    }

    @Test("a Mac-authored action refusal stays rejected")
    func actionRefusalIsRejected() {
        let refused = ack(
            ok: true, json: #"{"accepted":false,"executed":false,"message":"Denied"}"#)
        #expect(OfflineOutboxDelivery.verdict(forAck: refused) == .rejected("your Mac declined it"))
    }

    @Test("an accepted and executed action is delivered")
    func acceptedActionIsDelivered() {
        let accepted = ack(ok: true, json: #"{"accepted":true,"executed":true}"#)
        #expect(OfflineOutboxDelivery.verdict(forAck: accepted) == .delivered)
    }

    /// The delegation itself, so the rule cannot be forked back into the model:
    /// a timeout reaching `remoteSessionModel.actionDeliveryVerdict` must be
    /// exactly what the pure classifier says it is.
    @Test("the model delegates its verdict instead of keeping a second rule")
    func modelDelegatesToTheClassifier() {
        let timedOut = ack(ok: false, error: "timeout")
        #expect(
            RemoteSessionModel.actionDeliveryVerdict(timedOut)
                == OfflineOutboxDelivery.verdict(forAck: timedOut))
    }
}
