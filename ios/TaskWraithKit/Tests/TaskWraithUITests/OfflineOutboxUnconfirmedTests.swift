import Foundation
import Testing

@testable import TaskWraithKit
@testable import TaskWraithUI

/// An outbox entry whose outcome is UNKNOWN is the one case the queue had no
/// honest answer for.
///
/// `requeue` was the only failure path (`.rejected` and `.unreachable` both used
/// it), so an ack timeout — the Mac may well have run the command and lost the
/// answer — went back into the drainable pool and was replayed automatically on
/// the next connect. For a "delete the workspace" prompt that is not a retry, it
/// is a second execution. These tests pin the replacement: a distinct
/// `.unconfirmed` outcome that HOLDS the prompt — kept locally, visible,
/// reportable, and excluded from every later drain, across a relaunch too.
@Suite("Offline outbox unconfirmed outcomes")
@MainActor
struct OfflineOutboxUnconfirmedTests {
    private func scratchSuite() -> String { "tw.tests.unconfirmed.\(UUID().uuidString)" }

    private func clean(_ suite: String) {
        UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite)
    }

    private func entry(_ id: String, _ text: String = "prompt") -> QueuedComposerSend {
        QueuedComposerSend(id: id, threadId: "T", text: text, queuedAt: Date())
    }

    @Test("an ack timeout holds the prompt and stops the drain instead of replaying it")
    func ackTimeoutHoldsInsteadOfRequeueing() async {
        var queue = OfflineComposerQueue()
        _ = queue.enqueue(id: "a", threadId: "T", text: "delete the branch", now: Date())
        _ = queue.enqueue(id: "b", threadId: "T", text: "and send this too", now: Date())
        let drainer = OfflineOutboxDrainer(queue: queue)

        let report = await drainer.drain { entry in
            entry.id == "a"
                ? .unconfirmed("the Mac never confirmed it (timeout)")
                : .delivered
        }

        #expect(report.unconfirmed.map(\.entry.id) == ["a"])
        // Stopped, not delivered: the link that swallowed this answer would
        // swallow the next one, so the remainder stays drainable for later.
        #expect(report.delivered.isEmpty)
        #expect(report.deferred.map(\.id) == ["b"])
        // Nothing left the queue — a hold is not a discard.
        #expect(drainer.queue.count == 2)
        #expect(drainer.queue.held.map(\.id) == ["a"])
        #expect(drainer.queue.held.first?.heldReason == "the Mac never confirmed it (timeout)")

        // The regression itself: the next drain must not offer the held prompt.
        let second = await drainer.drain { _ in .delivered }
        #expect(second.delivered.map(\.id) == ["b"])
        #expect(second.handledCount == 1)
        #expect(drainer.queue.held.map(\.id) == ["a"])
    }

    @Test("a held prompt is not even reported as pending, and a relaunch does not revive it")
    func heldPromptSurvivesRelaunchAndStaysExcluded() {
        let suite = scratchSuite()
        defer { clean(suite) }
        let store = OfflineComposerQueueStore(suiteName: suite, key: "tw.tests.outbox")

        var queue = OfflineComposerQueue()
        _ = queue.enqueue(id: "a", threadId: "T", text: "ship it", now: Date())
        #expect(queue.pending.map(\.id) == ["a"])
        let held = queue.hold(id: "a", reason: "the Mac never confirmed it (timeout)")
        #expect(held)
        #expect(queue.pending.isEmpty, "a held prompt is not waiting to be sent")
        #expect(queue.heldCount == 1)
        store.save(queue)

        // Simulate the relaunch: the hold is persisted state, not session state.
        var restored = store.load()
        #expect(restored.held.map(\.id) == ["a"])
        #expect(restored.held.first?.heldReason == "the Mac never confirmed it (timeout)")
        let offered = restored.flush()
        #expect(offered.isEmpty, "a relaunch must not resurrect a possibly-run command")
    }

    @Test("a blob written before holds existed restores as drainable")
    func legacyBlobRestoresDrainable() throws {
        // Exactly what an older build persisted: no `heldReason` key at all.
        let legacy = #"[{"id":"a","threadId":"T","text":"hi","queuedAt":0,"attempts":1,"inFlight":false}]"#
        let decoded = try JSONDecoder().decode(
            [QueuedComposerSend].self, from: Data(legacy.utf8))
        #expect(decoded.count == 1)
        #expect(!decoded[0].isHeld)
        var queue = OfflineComposerQueue(entries: decoded)
        let offered = queue.flush()
        #expect(offered.map(\.id) == ["a"])
    }

    @Test("a held prompt is never the victim of eviction or of shedding")
    func heldPromptsAreNeverDroppedForRoom() {
        var queue = OfflineComposerQueue(capacity: 1)
        _ = queue.enqueue(id: "a", threadId: "T", text: "maybe ran", now: Date())
        _ = queue.hold(id: "a", reason: "unconfirmed")

        // Capacity is full of one held entry: refuse rather than trade the only
        // record of a command the Mac may have executed.
        let outcome = queue.enqueue(id: "b", threadId: "T", text: "next", now: Date())
        #expect(outcome == .rejectedFull(capacity: 1))
        #expect(queue.held.map(\.id) == ["a"])

        // Same rule for the explicit way down from an over-capacity restore.
        var over = OfflineComposerQueue(
            entries: [entry("a"), entry("b"), entry("c")], capacity: 1)
        _ = over.hold(id: "a", reason: "unconfirmed")
        let shed = over.shedToCapacity()
        #expect(!shed.contains { $0.id == "a" })
        #expect(over.held.map(\.id) == ["a"])
    }

    @Test("release returns a held prompt to the drain; discard is the only way out without an ack")
    func releaseAndDiscard() {
        var queue = OfflineComposerQueue()
        _ = queue.enqueue(id: "a", threadId: "T", text: "p", now: Date())
        _ = queue.hold(id: "a", reason: "unconfirmed")
        let released = queue.release(id: "a")
        #expect(released)
        #expect(!queue.held.contains { $0.id == "a" })
        let offered = queue.flush()
        #expect(offered.map(\.id) == ["a"])

        _ = queue.hold(id: "a", reason: "unconfirmed")
        let discarded = queue.discard(id: "a")
        #expect(discarded)
        #expect(queue.isEmpty)
    }

    @Test("an attempt is classified from the evidence, never from optimism")
    func verdictClassification() {
        let accepted = AckResult(
            ok: true, result: Data(#"{"accepted":true,"executed":true}"#.utf8), error: nil)
        #expect(OfflineOutboxDelivery.verdict(forAck: accepted) == .delivered)

        let declined = AckResult(
            ok: true, result: Data(#"{"accepted":false,"executed":false}"#.utf8), error: nil)
        #expect(OfflineOutboxDelivery.verdict(forAck: declined) == .rejected("your Mac declined it"))

        // The bug: this used to be `.unreachable`, which requeued and replayed.
        let timedOut = AckResult(ok: false, result: nil, error: "timeout")
        guard case let .unconfirmed(reason) = OfflineOutboxDelivery.verdict(forAck: timedOut)
        else {
            Issue.record("an ack timeout was classified as a safe replay")
            return
        }
        #expect(reason.contains("timeout"))

        // Only a request the transport proves it never enqueued may replay.
        #expect(OfflineOutboxDelivery.verdict(forAck: timedOut, provablyUnsent: true) == .unreachable)
        // No answer at all is not a refusal either.
        guard
            case .unconfirmed = OfflineOutboxDelivery.verdict(
                forAck: AckResult(ok: false, result: nil, error: nil))
        else {
            Issue.record("an outer failure with no error was treated as a Mac verdict")
            return
        }
    }

    @Test("the recovery surface's send-again and discard persist across a relaunch")
    func drainerReleaseAndDiscardPersist() {
        let suite = scratchSuite()
        defer { clean(suite) }
        let store = OfflineComposerQueueStore(suiteName: suite, key: "tw.tests.outbox")

        var queue = OfflineComposerQueue()
        _ = queue.enqueue(id: "a", threadId: "T", text: "first", now: Date())
        _ = queue.enqueue(id: "b", threadId: "T", text: "second", now: Date())
        _ = queue.hold(id: "a", reason: "unconfirmed")
        _ = queue.hold(id: "b", reason: "unconfirmed")

        let drainer = OfflineOutboxDrainer(queue: queue, store: store)
        #expect(drainer.queue.heldCount == 2)

        // SEND AGAIN: released and persisted, so a relaunch does not re-hold it.
        // The prompt is drainable again; it is not delivered by this call.
        #expect(drainer.release(id: "a"))
        #expect(!drainer.release(id: "missing"))
        let restored = store.load()
        #expect(restored.held.map(\.id) == ["b"])
        #expect(restored.pending.map(\.id) == ["a"])

        // DISCARD: the only ack-free removal, and it persists too.
        let discarder = OfflineOutboxDrainer(queue: restored, store: store)
        #expect(discarder.discard(id: "b"))
        #expect(!discarder.discard(id: "missing"))
        let afterDiscard = store.load()
        #expect(!afterDiscard.entries.contains { $0.id == "b" }, "a discard must not linger on disk")
        #expect(afterDiscard.held.isEmpty)
        // Only "b" left: "a" was released, not discarded.
        #expect(afterDiscard.pending.map(\.id) == ["a"])
    }

    @Test("the drain report carries an actionable line, and none when nothing was held")
    func unconfirmedNoticeIsActionable() {
        var report = OfflineOutboxDrainReport()
        #expect(report.unconfirmedNotice == nil)

        report.unconfirmed.append(
            OfflineOutboxUnconfirmed(entry: entry("a"), reason: "the Mac never confirmed it"))
        let notice = report.unconfirmedNotice ?? ""
        #expect(notice.contains("may already have reached your Mac"))
        #expect(notice.contains("won't be sent again automatically"))
        #expect(notice.contains("Check the thread"))
        #expect(report.handledCount == 1)
        #expect(!report.isEmpty)
    }
}
