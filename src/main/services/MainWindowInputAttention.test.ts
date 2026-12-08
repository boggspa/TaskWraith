import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import {
  MAIN_WINDOW_INPUT_IDLE_MS,
  MainWindowInputAttention,
  type InputAttentionWindow
} from './MainWindowInputAttention'

/** Manual clock + single-slot timer queue, so every wake is visible to the test. */
function harness(idleMs = MAIN_WINDOW_INPUT_IDLE_MS) {
  let now = 1_000_000
  const timers: Array<{ at: number; callback: () => void; cleared: boolean }> = []
  const changes: boolean[] = []
  const attention = new MainWindowInputAttention({
    idleMs,
    now: () => now,
    setTimer: (callback, delayMs) => {
      const timer = { at: now + delayMs, callback, cleared: false }
      timers.push(timer)
      return timer
    },
    clearTimer: (handle) => {
      ;(handle as { cleared: boolean }).cleared = true
    },
    onChange: (recent) => changes.push(recent)
  })
  const pending = () => timers.filter((timer) => !timer.cleared && timer.at !== -1)
  const advance = (ms: number) => {
    const target = now + ms
    for (;;) {
      const due = pending()
        .filter((timer) => timer.at <= target)
        .sort((a, b) => a.at - b.at)[0]
      if (!due) break
      now = due.at
      due.at = -1
      due.callback()
    }
    now = target
  }
  return { attention, changes, advance, pending }
}

function fakeWindow(): InputAttentionWindow & {
  emitter: EventEmitter
  contents: EventEmitter
} {
  const emitter = new EventEmitter()
  const contents = new EventEmitter()
  return {
    emitter,
    contents,
    on: (event, listener) => emitter.on(event, listener),
    removeListener: (event, listener) => emitter.removeListener(event, listener),
    webContents: {
      on: (event, listener) => contents.on(event, listener),
      removeListener: (event, listener) => contents.removeListener(event, listener)
    }
  }
}

describe('MainWindowInputAttention', () => {
  it('starts in use and goes idle after the idle window without input', () => {
    const { attention, changes, advance } = harness(20_000)
    expect(attention.hasRecentInput()).toBe(true)
    advance(19_999)
    expect(attention.hasRecentInput()).toBe(true)
    expect(changes).toEqual([])
    advance(1)
    expect(attention.hasRecentInput()).toBe(false)
    expect(changes).toEqual([false])
  })

  it('measures idle from the last input, not from when the timer was armed', () => {
    const { attention, changes, advance } = harness(20_000)
    advance(15_000)
    attention.noteInput()
    advance(5_000)
    // The first timer fired at 20 s but the last input was 5 s ago.
    expect(attention.hasRecentInput()).toBe(true)
    advance(14_999)
    expect(attention.hasRecentInput()).toBe(true)
    advance(1)
    expect(attention.hasRecentInput()).toBe(false)
    expect(changes).toEqual([false])
  })

  it('reports only transitions, and arms no timer while idle', () => {
    const { attention, changes, advance, pending } = harness(20_000)
    advance(20_000)
    expect(changes).toEqual([false])
    expect(pending()).toHaveLength(0)
    advance(600_000)
    expect(changes).toEqual([false])
    attention.noteInput()
    attention.noteInput()
    attention.noteInput()
    expect(changes).toEqual([false, true])
    expect(pending()).toHaveLength(1)
    advance(20_000)
    expect(changes).toEqual([false, true, false])
  })

  it('keeps one timer however many inputs arrive', () => {
    const { attention, pending, advance } = harness(20_000)
    for (let i = 0; i < 1_000; i += 1) {
      attention.noteInput()
      advance(10)
    }
    expect(pending()).toHaveLength(1)
    expect(attention.hasRecentInput()).toBe(true)
  })

  it('treats WebContents input events and window focus as use, and detaches cleanly', () => {
    const { attention, changes, advance } = harness(20_000)
    const window = fakeWindow()
    const detach = attention.attach(window)
    advance(20_000)
    expect(attention.hasRecentInput()).toBe(false)

    window.contents.emit('input-event', {}, { type: 'mouseMove' })
    expect(attention.hasRecentInput()).toBe(true)
    advance(20_000)
    expect(attention.hasRecentInput()).toBe(false)

    window.emitter.emit('focus')
    expect(attention.hasRecentInput()).toBe(true)
    expect(changes).toEqual([false, true, false, true])

    detach()
    advance(20_000)
    window.contents.emit('input-event', {}, { type: 'keyDown' })
    window.emitter.emit('focus')
    expect(attention.hasRecentInput()).toBe(false)
    expect(window.contents.listenerCount('input-event')).toBe(0)
    expect(window.emitter.listenerCount('focus')).toBe(0)
  })

  it('dispose cancels the pending idle timer', () => {
    const { attention, changes, advance, pending } = harness(20_000)
    attention.dispose()
    expect(pending()).toHaveLength(0)
    advance(60_000)
    expect(changes).toEqual([])
  })
})
