import { describe, expect, it, vi } from 'vitest'
import {
  ABANDONED_CHAT_REAP_QUIET_MS,
  createAbandonedChatReapScheduler
} from './abandonedChatReapSchedule'

/** Manual clock: timers fire only when the test advances it. */
function manualTimers() {
  let now = 0
  let nextHandle = 1
  const timers = new Map<number, { at: number; callback: () => void }>()
  return {
    setTimer: (callback: () => void, delayMs: number) => {
      const handle = nextHandle++
      timers.set(handle, { at: now + delayMs, callback })
      return handle
    },
    clearTimer: (handle: unknown) => {
      timers.delete(handle as number)
    },
    advance: (ms: number) => {
      now += ms
      for (const [handle, timer] of [...timers]) {
        if (timer.at > now) continue
        timers.delete(handle)
        timer.callback()
      }
    },
    get armed() {
      return timers.size
    }
  }
}

describe('createAbandonedChatReapScheduler', () => {
  it('does not send the reap in the turn that asked for it', () => {
    const clock = manualTimers()
    const run = vi.fn()
    const scheduler = createAbandonedChatReapScheduler({ run, ...clock })

    scheduler.request('chat-new')

    expect(run).not.toHaveBeenCalled()
    expect(scheduler.pending).toBe(true)
    clock.advance(ABANDONED_CHAT_REAP_QUIET_MS - 1)
    expect(run).not.toHaveBeenCalled()
    clock.advance(1)
    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith('chat-new')
    expect(scheduler.pending).toBe(false)
  })

  it('sends one reap for a burst, keeping the newest thread, after the last request settles', () => {
    const clock = manualTimers()
    const run = vi.fn()
    const scheduler = createAbandonedChatReapScheduler({ run, quietMs: 1_000, ...clock })

    scheduler.request('chat-a')
    clock.advance(900)
    scheduler.request('chat-b')
    clock.advance(900)
    scheduler.request('chat-c')
    expect(clock.armed).toBe(1)
    clock.advance(999)
    expect(run).not.toHaveBeenCalled()

    clock.advance(1)
    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith('chat-c')

    // The burst is spent: nothing further is sent without a new request.
    clock.advance(10_000)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('flushes a pending reap once and leaves no timer behind', () => {
    const clock = manualTimers()
    const run = vi.fn()
    const scheduler = createAbandonedChatReapScheduler({ run, ...clock })

    scheduler.flush()
    expect(run).not.toHaveBeenCalled()

    scheduler.request('chat-new')
    scheduler.flush()
    expect(run).toHaveBeenCalledTimes(1)
    expect(clock.armed).toBe(0)
    clock.advance(ABANDONED_CHAT_REAP_QUIET_MS)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('drops a pending reap on dispose', () => {
    const clock = manualTimers()
    const run = vi.fn()
    const scheduler = createAbandonedChatReapScheduler({ run, ...clock })

    scheduler.request('chat-new')
    scheduler.dispose()

    expect(scheduler.pending).toBe(false)
    expect(clock.armed).toBe(0)
    clock.advance(ABANDONED_CHAT_REAP_QUIET_MS)
    expect(run).not.toHaveBeenCalled()
  })

  it('keeps scheduling after a reap that throws', () => {
    const clock = manualTimers()
    const run = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('bridge unavailable')
      })
      .mockImplementation(() => {})
    const scheduler = createAbandonedChatReapScheduler({ run, quietMs: 50, ...clock })

    scheduler.request('chat-a')
    expect(() => clock.advance(50)).not.toThrow()
    scheduler.request('chat-b')
    clock.advance(50)

    expect(run).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenLastCalledWith('chat-b')
  })

  it('uses real timers when none are injected', () => {
    vi.useFakeTimers()
    try {
      const run = vi.fn()
      createAbandonedChatReapScheduler({ run, quietMs: 25 }).request('chat-new')
      vi.advanceTimersByTime(24)
      expect(run).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(run).toHaveBeenCalledWith('chat-new')
    } finally {
      vi.useRealTimers()
    }
  })
})
