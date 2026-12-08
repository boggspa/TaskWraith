import { describe, expect, it, vi } from 'vitest'
import {
  ensureSteadyTextCaret,
  STEADY_CARET_OFF_KEY,
  STEADY_CARET_OFF_MS,
  STEADY_CARET_ON_KEY,
  STEADY_CARET_ON_MS,
  type SteadyTextCaretDeps
} from './SteadyTextCaret'

function deps(overrides: Partial<SteadyTextCaretDeps> = {}) {
  const store = new Map<string, number>()
  const setUserDefault = vi.fn((key: string, value: number) => {
    store.set(key, value)
  })
  return {
    store,
    setUserDefault,
    deps: {
      platform: 'darwin' as NodeJS.Platform,
      packaged: true,
      getUserDefault: (key: string) => store.get(key) ?? 0,
      setUserDefault,
      ...overrides
    }
  }
}

describe('ensureSteadyTextCaret', () => {
  it('writes both keys once when no blink rate is set anywhere', () => {
    const harness = deps()
    expect(ensureSteadyTextCaret(harness.deps)).toBe('written')
    expect(harness.store.get(STEADY_CARET_ON_KEY)).toBe(STEADY_CARET_ON_MS)
    expect(harness.store.get(STEADY_CARET_OFF_KEY)).toBe(STEADY_CARET_OFF_MS)
    // The next launch finds them and leaves them alone.
    expect(ensureSteadyTextCaret(harness.deps)).toBe('already-set')
    expect(harness.setUserDefault).toHaveBeenCalledTimes(2)
  })

  it('never overwrites a blink rate someone already chose', () => {
    for (const key of [STEADY_CARET_ON_KEY, STEADY_CARET_OFF_KEY]) {
      const harness = deps()
      harness.store.set(key, 530)
      expect(ensureSteadyTextCaret(harness.deps)).toBe('already-set')
      expect(harness.setUserDefault).not.toHaveBeenCalled()
      expect(harness.store.get(key)).toBe(530)
    }
  })

  it('keeps the caret in its "on" phase for longer than any session', () => {
    expect(STEADY_CARET_ON_MS).toBeGreaterThan(24 * 60 * 60 * 1000)
    expect(STEADY_CARET_OFF_MS).toBeGreaterThan(0)
  })

  it('does nothing on other platforms or in a development build', () => {
    for (const platform of ['win32', 'linux'] as const) {
      const harness = deps({ platform })
      expect(ensureSteadyTextCaret(harness.deps)).toBe('not-macos')
      expect(harness.setUserDefault).not.toHaveBeenCalled()
    }
    const dev = deps({ packaged: false })
    expect(ensureSteadyTextCaret(dev.deps)).toBe('development-build')
    expect(dev.setUserDefault).not.toHaveBeenCalled()
  })

  it('reports a failure instead of throwing into start-up', () => {
    const log = vi.fn()
    const harness = deps({
      getUserDefault: () => {
        throw new Error('defaults unavailable')
      },
      log
    })
    expect(ensureSteadyTextCaret(harness.deps)).toBe('failed')
    expect(harness.setUserDefault).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith(
      '[steady-caret] could not set the caret blink period: defaults unavailable'
    )
  })
})
