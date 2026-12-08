import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  INPUT_IDLE_AFTER_MS,
  INPUT_IDLE_CLASS,
  createInputIdleTracker
} from './installInputIdlePause'

describe('createInputIdleTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('goes idle 20 s after the last input and wakes on the next one', () => {
    expect(INPUT_IDLE_AFTER_MS).toBe(20_000)
    const changes: boolean[] = []
    const tracker = createInputIdleTracker({ onIdleChange: (idle) => changes.push(idle) })

    vi.advanceTimersByTime(INPUT_IDLE_AFTER_MS - 1)
    expect(changes).toEqual([])
    vi.advanceTimersByTime(1)
    expect(changes).toEqual([true])
    expect(tracker.isIdle()).toBe(true)

    tracker.noteActivity()
    expect(changes).toEqual([true, false])
    expect(tracker.isIdle()).toBe(false)
    tracker.dispose()
  })

  it('measures the quiet period from the LAST input, not the first', () => {
    const changes: boolean[] = []
    const tracker = createInputIdleTracker({ onIdleChange: (idle) => changes.push(idle) })

    vi.advanceTimersByTime(15_000)
    tracker.noteActivity()
    vi.advanceTimersByTime(15_000)
    expect(changes).toEqual([])
    vi.advanceTimersByTime(5_000)
    expect(changes).toEqual([true])
    tracker.dispose()
  })

  it('keeps at most one timer while active, none while idle or disposed', () => {
    const tracker = createInputIdleTracker({ onIdleChange: () => undefined })
    for (let i = 0; i < 50; i++) tracker.noteActivity()
    expect(vi.getTimerCount()).toBe(1)

    vi.advanceTimersByTime(INPUT_IDLE_AFTER_MS)
    expect(tracker.isIdle()).toBe(true)
    expect(vi.getTimerCount()).toBe(0)

    tracker.noteActivity()
    expect(vi.getTimerCount()).toBe(1)
    tracker.dispose()
    expect(vi.getTimerCount()).toBe(0)
    tracker.noteActivity()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('input-idle ambient pause CSS', () => {
  const css = readFileSync(
    join(process.cwd(), 'src/renderer/src/assets/css/32-window-idle-pause.css'),
    'utf8'
  )
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  const pausedSelectors = blocks
    .filter((block) => /animation-play-state\s*:\s*paused/.test(block[2]))
    .flatMap((block) => block[1].split(',').map((selector) => selector.trim()))
    .filter((selector) => selector.startsWith(`.${INPUT_IDLE_CLASS} `))

  it('freezes the ambient decor layers and their descendants', () => {
    for (const layer of ['.sky-visual-fx', '.ghost-companion', '.living-workspace-layer']) {
      expect(pausedSelectors).toContain(`.${INPUT_IDLE_CLASS} ${layer}`)
      expect(pausedSelectors).toContain(`.${INPUT_IDLE_CLASS} ${layer} *`)
      expect(pausedSelectors).toContain(`.${INPUT_IDLE_CLASS} ${layer} *::before`)
      expect(pausedSelectors).toContain(`.${INPUT_IDLE_CLASS} ${layer} *::after`)
    }
  })

  // Watching an agent work without typing must never look like a stall.
  it('never freezes the whole app or run-status motion', () => {
    expect(pausedSelectors).not.toContain(`.${INPUT_IDLE_CLASS} *`)
    expect(pausedSelectors).not.toContain(`.${INPUT_IDLE_CLASS}`)
    for (const selector of pausedSelectors) {
      expect(selector).not.toMatch(/agent-aura|run-data-viz|activity|spinner|shimmer/)
    }
  })
})
