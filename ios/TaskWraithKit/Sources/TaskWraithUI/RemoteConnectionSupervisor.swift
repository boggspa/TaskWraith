import Foundation
import TaskWraithKit

/// The single owner of dialling, retry pacing and the established/failed
/// bookkeeping for one session.
///
/// ## Why this type exists
///
/// Before it, the same decisions were reachable from several places: a policy
/// value (`ReconnectCoordinator`) held the wake table, three separate timers
/// armed redials, and every caller that wanted a dial bumped its own counter.
/// Correctness then depended on every future caller choosing the sanctioned
/// door. This type is that door, and it is the only one: the session model asks
/// it what to do, asks it to start a dial, tells it when the dial succeeded or
/// failed, and asks it when to retry. It never inspects socket state to decide.
///
/// ## The invariants it holds
///
/// * **One dial at a time.** `startDial` bumps `generation`, cancels the
///   previous dial task and hands the new attempt id to the body. A superseded
///   walk stops, and its resolve socket is cancelled instead of running to its
///   own timeout while a newer attempt is already in flight.
/// * **One retry timer.** `scheduleRetry` cancels the previous one, and any new
///   dial cancels it too. Two timers racing is how a ladder never climbs.
/// * **An armed retry owns the next dial.** `evaluate` answers `.ignore` for
///   every automatic wake while one is armed, so a health probe or a queued
///   push cannot dial beside it. Only `.user` and a genuinely changed `.path`
///   preempt; the timer clears the flag before it fires its own `.resume`.
/// * **The ladder only climbs when the LADDER says so.** Retry pacing comes from
///   `ReconnectBackoffLadder`; nothing else derives a delay, and only an
///   explicit user retry (`resetBackoff`) returns it to the first rung.
/// * **A failure arms a floor; a success clears it.** `markFailed` arms the
///   coordinator's redial cooldown so a backlog of wakes defers to the armed
///   retry instead of each buying its own walk. `markEstablished` clears it, so
///   a healthy connection never leaves a cooldown behind for the next wake.
/// * **A flap backs off.** The fast unexpected-close redial is a one-off: it is
///   honoured on the ladder's first rung, and every close that follows a recent
///   establish takes the ladder instead, so authenticate→close cannot spin.
///
/// Not `Sendable`: it is main-actor state, exactly like the session model that
/// owns it. Making it an actor would put the dial decision behind an `await`
/// and reintroduce the race the type exists to remove.
@MainActor
public final class RemoteConnectionSupervisor {
    /// Wake policy and flight bookkeeping. Kept as a value type so the decision
    /// table stays unit-testable without a model, a socket or a clock.
    private var coordinator: ReconnectCoordinator
    /// Retry pacing. Only `resetBackoff` and `invalidate` return it to rung 0.
    private var ladder: ReconnectBackoffLadder
    private var retryTask: Task<Void, Never>?
    private var dialTask: Task<Void, Never>?
    /// When the current link last reached an authenticated session. Drives the
    /// flap rule: a close shortly after this is a flap, not a blip.
    private var lastEstablishedAt: Date?

    /// How long a link must stay healthy before an unexpected close earns the
    /// fast redial again. Below it, the close is a flap and takes the ladder.
    public static let healthyInterval: TimeInterval = 30

    /// `ladder` is injectable so a test can start at a known rung instead of
    /// waiting for one to climb.
    public init(
        coordinator: ReconnectCoordinator = ReconnectCoordinator(),
        ladder: ReconnectBackoffLadder = ReconnectBackoffLadder()
    ) {
        self.coordinator = coordinator
        self.ladder = ladder
    }

    /// Monotonic identity of the CURRENT dial attempt. A dial body must capture
    /// this and abandon its own work when it no longer matches.
    public var generation: Int { coordinator.generation }

    /// True while a dial is running. Reads the same bookkeeping the wake table
    /// uses, so `inFlight` and `evaluate` can never disagree.
    public var inFlight: Bool { coordinator.inFlight }

    /// How many retries have been armed. Exposed for diagnostics and for the
    /// regression tests that pin the ladder's rung across a storm.
    public var retryAttempt: Int {
        get { ladder.attempt }
        set { ladder = ReconnectBackoffLadder(attempt: newValue) }
    }

    /// True while a retry timer is armed and therefore owns the next dial.
    public var retryArmed: Bool { retryTask != nil }

    /// Ask what a wake should do. Pure decision — this never dials, never
    /// probes and never suspends.
    ///
    /// An armed retry OWNS the next dial. Without this gate a single prompt's
    /// unsent path calls an immediate health probe right after `scheduleRetry`,
    /// and the coordinator — which only knows about cooldowns, not the armed
    /// timer — answers `.start`, so the wake dials 1.2s later and the ladder
    /// timer is cancelled before its rung is reached. The ladder then never
    /// climbs, which is the storm under a different name.
    ///
    /// Two reasons may still preempt: `.user` (an explicit retry must never
    /// wait) and `.path` (the network genuinely changed, so the armed timer is
    /// about to dial a door that no longer exists). Everything else defers.
    public func evaluate(
        reason: ReconnectWakeReason,
        phase: SessionPhase,
        socketAlive: Bool? = nil,
        now: Date = Date()
    ) -> ReconnectAction {
        if retryArmed, !Self.preemptsArmedRetry(reason) {
            return .ignore
        }
        return coordinator.evaluate(
            reason: reason, phase: phase, now: now, socketAlive: socketAlive)
    }

    /// Wake sources allowed to dial while a retry is armed.
    private static func preemptsArmedRetry(_ reason: ReconnectWakeReason) -> Bool {
        switch reason {
        case .user, .path: return true
        case .apns, .foreground, .health, .timeout, .resume: return false
        }
    }

    /// Begin a dial: bump the generation, cancel the superseded walk and any
    /// armed retry, record the walk's real budget, and hand the body the attempt
    /// id it must check.
    ///
    /// `budgetSeconds` is the attempt's worst-case duration, not a single dial's
    /// — a trusted reconnect walks every relay door, so a budget shorter than the
    /// walk makes every wake past it look like a timeout and restart the walk.
    ///
    /// The body runs in its own Task rather than inline: a door walk suspends for
    /// tens of seconds, and `startDial` is called from a synchronous main-actor
    /// context that must record the attempt before the walk begins.
    public func startDial(
        budgetSeconds: TimeInterval,
        resetBackoff: Bool,
        body: @escaping @MainActor (Int) async -> Void
    ) {
        cancelRetry()
        cancelDial()
        if resetBackoff { ladder.reset() }
        coordinator.bumpGeneration()
        coordinator.markAttemptStarted(budgetSeconds: budgetSeconds)
        let attempt = coordinator.generation
        dialTask = Task { await body(attempt) }
    }

    /// The dial reached an authenticated session.
    ///
    /// Does NOT reset the ladder: only an explicit user retry does. Leaving the
    /// rung alone is what keeps a flapping link from coming back at 1.5 s on
    /// every cycle, which is the storm this pacing exists to prevent.
    public func markEstablished(at now: Date = Date()) {
        cancelRetry()
        lastEstablishedAt = now
        coordinator.markAttemptFinished(at: now)
    }

    /// The dial exhausted every door, or a live socket died underneath us.
    /// Arms the redial floor; the caller normally follows with `scheduleRetry`.
    public func markFailed(at now: Date = Date()) {
        coordinator.markAttemptFailed(at: now)
    }

    /// Arm the one retry timer.
    ///
    /// `initialCloseDelayMs` is the unexpected-close fast redial. It is a
    /// ONE-OFF: see `nextDelay` for why a repeating authenticate→close loop must
    /// not keep receiving it.
    public func scheduleRetry(
        initialCloseDelayMs: Int? = nil,
        now: Date = Date(),
        body: @escaping @MainActor () -> Void
    ) {
        cancelRetry()
        let delay = nextDelay(initialCloseDelayMs: initialCloseDelayMs, now: now)
        let attempt = coordinator.generation
        retryTask = Task { [weak self] in
            await TWRetryDelay.sleep(
                nanoseconds: UInt64(max(0, delay) * 1_000_000_000))
            // Cancelled by a newer dial, a success, or an explicit disconnect —
            // and a retry whose attempt has been superseded must never dial.
            guard !Task.isCancelled, let self, self.coordinator.generation == attempt
            else { return }
            self.retryTask = nil
            body()
        }
    }

    /// The delay the next retry will use. Pure, so the pacing rule is asserted
    /// without a clock.
    ///
    /// The fast unexpected-close delay is only honoured while the ladder is at
    /// its first rung, and honouring it advances the rung. A link that
    /// authenticates and closes again therefore backs off (1.5 s, 3 s, 6 s…)
    /// instead of redialling every 1.2 s forever — the loop the relay's
    /// take-then-reap cycle produces when a Mac keeps dropping a socket.
    ///
    /// A close after a genuinely healthy stretch (`healthyInterval`) resets
    /// pacing first: that is a blip, not a flap, and it has earned the fast path.
    func nextDelay(initialCloseDelayMs: Int?, now: Date) -> TimeInterval {
        guard let initialCloseDelayMs else { return ladder.nextDelay() }
        let explicit = Double(max(0, initialCloseDelayMs)) / 1000
        if let established = lastEstablishedAt,
            now.timeIntervalSince(established) >= Self.healthyInterval
        {
            ladder.reset()
        }
        guard ladder.attempt == 0 else { return ladder.nextDelay() }
        _ = ladder.nextDelay()
        return explicit
    }

    /// Explicit disconnect, host switch, forget: drop flight bookkeeping so a
    /// late walk cannot piggy-back on an old attempt, cancel anything still
    /// running, and return pacing to the first rung so the NEXT pairing starts
    /// optimistic.
    public func invalidate() {
        cancelRetry()
        cancelDial()
        lastEstablishedAt = nil
        coordinator.invalidate()
        ladder.reset()
    }

    private func cancelRetry() {
        retryTask?.cancel()
        retryTask = nil
    }

    private func cancelDial() {
        dialTask?.cancel()
        dialTask = nil
    }
}
