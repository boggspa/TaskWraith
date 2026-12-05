import Foundation
import Testing

@testable import TaskWraithKit
@testable import TaskWraithUI

/// The supervisor is the single owner of dialling, pacing and flight state.
///
/// These tests pin the parts the model cannot prove on its own: that a second
/// dial supersedes the first instead of running beside it, that a successful
/// handshake does NOT reset pacing (a flapping link must not return at the first
/// rung every time), and that the unexpected-close fast redial is a one-off so an
/// authenticate→close loop backs off instead of spinning.
@Suite("Remote connection supervisor")
@MainActor
struct RemoteConnectionSupervisorTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    @Test("a second dial supersedes the first and cancels its retry timer")
    func secondDialSupersedesTheFirst() async {
        let supervisor = RemoteConnectionSupervisor()
        var firstAttempt: Int?
        supervisor.startDial(budgetSeconds: 34, resetBackoff: true) { attempt in
            firstAttempt = attempt
        }
        // Let the body run; the supervisor records the attempt synchronously.
        for _ in 0..<50 where firstAttempt == nil { await Task.yield() }
        #expect(firstAttempt == supervisor.generation)
        #expect(supervisor.inFlight)

        let attemptBefore = supervisor.generation
        var secondAttempt: Int?
        supervisor.startDial(budgetSeconds: 34, resetBackoff: false) { attempt in
            secondAttempt = attempt
        }
        for _ in 0..<50 where secondAttempt == nil { await Task.yield() }
        #expect(secondAttempt == attemptBefore + 1)
        #expect(supervisor.generation == attemptBefore + 1)
        // The first attempt id is now stale, which is what its steps check.
        #expect(firstAttempt != supervisor.generation)
    }

    @Test("a successful handshake keeps the ladder rung")
    func establishedKeepsPacing() {
        let supervisor = RemoteConnectionSupervisor()
        supervisor.retryAttempt = 2
        supervisor.markEstablished(at: now)
        #expect(!supervisor.inFlight)
        #expect(supervisor.retryAttempt == 2, "a win must not hand the next flap a fresh ladder")
    }

    @Test("the unexpected-close fast redial is one-off, then the ladder takes over")
    func closeGraceIsOneOff() {
        let supervisor = RemoteConnectionSupervisor()
        // Established a moment ago: this close is a flap.
        supervisor.markEstablished(at: now.addingTimeInterval(-1))
        let first = supervisor.nextDelay(initialCloseDelayMs: 1_200, now: now)
        #expect(first == 1.2)
        let second = supervisor.nextDelay(initialCloseDelayMs: 1_200, now: now)
        #expect(second == 3.0, "a repeating authenticate→close loop must back off")
        let third = supervisor.nextDelay(initialCloseDelayMs: 1_200, now: now)
        #expect(third == 6.0)
    }

    @Test("a close after a healthy stretch earns the fast redial again")
    func healthyCloseResetsPacing() {
        let supervisor = RemoteConnectionSupervisor()
        supervisor.retryAttempt = 4
        supervisor.markEstablished(at: now.addingTimeInterval(-(supervisorHealthy + 1)))
        let delay = supervisor.nextDelay(initialCloseDelayMs: 1_200, now: now)
        #expect(delay == 1.2, "a blip after minutes of health is not a flap")
    }

    @Test("a retry with no explicit close delay always takes the ladder")
    func plainRetryTakesTheLadder() {
        let supervisor = RemoteConnectionSupervisor()
        #expect(supervisor.nextDelay(initialCloseDelayMs: nil, now: now) == 1.5)
        #expect(supervisor.nextDelay(initialCloseDelayMs: nil, now: now) == 3.0)
    }

    @Test("invalidate drops flight state, pacing and the generation")
    func invalidateResetsEverything() {
        let supervisor = RemoteConnectionSupervisor()
        supervisor.retryAttempt = 3
        supervisor.startDial(budgetSeconds: 34, resetBackoff: false) { _ in }
        let before = supervisor.generation
        supervisor.invalidate()
        #expect(!supervisor.inFlight)
        #expect(supervisor.retryAttempt == 0)
        #expect(supervisor.generation > before)
    }

    @Test("an explicit user retry is the only thing that resets pacing")
    func userRetryResetsPacing() {
        let supervisor = RemoteConnectionSupervisor()
        supervisor.retryAttempt = 3
        supervisor.startDial(budgetSeconds: 34, resetBackoff: true) { _ in }
        #expect(supervisor.retryAttempt == 0)
    }

    @Test("a queued automatic wake cannot bypass an armed retry")
    func automaticWakesDeferToArmedRetry() {
        let supervisor = RemoteConnectionSupervisor()
        supervisor.scheduleRetry(initialCloseDelayMs: 1_200, now: now) {}
        #expect(supervisor.retryArmed)

        // The exact regression: a prompt's unsent path probes `.health` right
        // after the ladder timer is armed, and the backlog of pushes lands with
        // it. Each of these used to answer `.start` and dial in front of the
        // armed rung, so the ladder never climbed.
        for reason in [
            ReconnectWakeReason.health, .apns, .foreground, .timeout, .resume,
        ] {
            #expect(
                supervisor.evaluate(reason: reason, phase: .error("offline")) == .ignore,
                "\(reason) preempted the armed retry")
        }

        // The two that may legitimately preempt: the user asked, or the network
        // path really changed (the armed timer would dial a dead door). Each is
        // checked on its own supervisor — the first dial makes the next one a
        // `.supersede`, which would hide whether it preempted at all.
        let pathOnly = RemoteConnectionSupervisor()
        pathOnly.scheduleRetry(initialCloseDelayMs: 1_200, now: now) {}
        #expect(pathOnly.evaluate(reason: .path, phase: .error("offline")) == .start)
        pathOnly.invalidate()

        #expect(supervisor.evaluate(reason: .user, phase: .error("offline")) == .start)

        supervisor.invalidate()
        #expect(!supervisor.retryArmed)
    }

    @Test("the timer clears the armed flag before its own resume, so the resume is not gated")
    func timerResumeRunsAfterTheFlagIsCleared() async {
        let supervisor = RemoteConnectionSupervisor()
        // Zero delay so the timer fires without the test waiting a rung.
        supervisor.scheduleRetry(initialCloseDelayMs: 0, now: now) {}
        #expect(supervisor.retryArmed)
        for _ in 0..<200 where supervisor.retryArmed { await Task.yield() }
        #expect(!supervisor.retryArmed)
        // The timer's own wake is a `.resume`; gating it would silence the ladder.
        #expect(supervisor.evaluate(reason: .resume, phase: .error("offline")) == .start)
    }

    @Test("a wake is answered by the same decision table the model used before")
    func evaluateForwardsTheWakeTable() {
        let supervisor = RemoteConnectionSupervisor()
        #expect(supervisor.evaluate(reason: .user, phase: .error("x")) == .start)
        #expect(supervisor.evaluate(reason: .foreground, phase: .connecting) == .ignore)
        #expect(supervisor.evaluate(reason: .foreground, phase: .connected) == .probeHealth)
    }

    private var supervisorHealthy: TimeInterval { RemoteConnectionSupervisor.healthyInterval }
}
