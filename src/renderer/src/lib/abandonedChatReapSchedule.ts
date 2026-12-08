/**
 * When the abandoned-chat reap runs, relative to the "New thread" that asked
 * for it.
 *
 * The reap used to be sent in the same turn that showed the new thread. Main
 * then scanned the catalogue and, for every abandoned draft it found, ran the
 * durable erasure sequence, which is a chain of synchronous `fsync` calls.
 * Measured 2026-12-08 on a 400-chat profile: 458–667 ms of main-thread stall
 * per click, the longest single stretch about 250 ms, landing exactly while
 * the new thread was painting and the first keystroke was arriving.
 *
 * The reap is housekeeping; nothing the user is looking at depends on it. This
 * scheduler holds the request for a quiet period and runs it once. It decides
 * only *when*: what may be reaped is still decided by `run`, which must read
 * its protections at the moment it is called, not when the request was made.
 */

/** Quiet period after the last request before the reap is sent. */
export const ABANDONED_CHAT_REAP_QUIET_MS = 4_000

type TimerHandle = unknown

export interface AbandonedChatReapSchedulerOptions {
  /**
   * Send the reap, keeping `keepChatId`. Called at most once per quiet period,
   * with the newest requested id.
   */
  run: (keepChatId: string) => void
  quietMs?: number
  setTimer?: (callback: () => void, delayMs: number) => TimerHandle
  clearTimer?: (handle: TimerHandle) => void
}

export interface AbandonedChatReapScheduler {
  /** Ask for a reap that keeps `keepChatId`; restarts the quiet period. */
  request: (keepChatId: string) => void
  /** Send a pending reap now. Does nothing when none is pending. */
  flush: () => void
  /** Drop a pending reap without sending it. */
  dispose: () => void
  /** True while a request is waiting out its quiet period. */
  readonly pending: boolean
}

export function createAbandonedChatReapScheduler(
  options: AbandonedChatReapSchedulerOptions
): AbandonedChatReapScheduler {
  const quietMs = Math.max(0, options.quietMs ?? ABANDONED_CHAT_REAP_QUIET_MS)
  const setTimer =
    options.setTimer ?? ((callback, delayMs) => globalThis.setTimeout(callback, delayMs))
  const clearTimer =
    options.clearTimer ??
    ((handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>))

  let timer: TimerHandle | null = null
  let keepChatId: string | null = null

  const cancelTimer = (): void => {
    if (timer === null) return
    clearTimer(timer)
    timer = null
  }

  const fire = (): void => {
    cancelTimer()
    const keep = keepChatId
    keepChatId = null
    if (keep === null) return
    try {
      options.run(keep)
    } catch {
      // Best-effort housekeeping: the next "New thread" asks again.
    }
  }

  return {
    request: (nextKeepChatId) => {
      // The newest thread is the one the user is in; an earlier one that was
      // asked for inside the same quiet period is protected, if it deserves
      // to be, by what `run` reads when it is called.
      keepChatId = nextKeepChatId
      cancelTimer()
      timer = setTimer(fire, quietMs)
    },
    flush: fire,
    dispose: () => {
      cancelTimer()
      keepChatId = null
    },
    get pending() {
      return keepChatId !== null
    }
  }
}
