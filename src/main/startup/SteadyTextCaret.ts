/**
 * Steady (non-blinking) text caret on macOS.
 *
 * Chromium on macOS takes the caret blink period from NSUserDefaults
 * (`NSTextInsertionPointBlinkPeriodOn` / `...Off`, in milliseconds). Each
 * blink invalidates the caret, and the renderer and GPU process produce a
 * whole frame twice a second for as long as a text field is focused. That
 * includes a window left at rest with the composer focused, which is ADEMark
 * A6 (Idle Burn). Measured 2026-12-08 on M1 Max: about 1.2% of a core at rest
 * (GPU ~0.85, renderer ~0.3). With a steady caret the same focused window
 * measured like one with nothing focused (GPU 0.13, renderer 0.23).
 *
 * Chromium reads the period once while the browser process starts, before
 * any app JavaScript runs. Measured: `registerDefaults` (registration domain),
 * whether from `app.whenReady` or before ready, still blinked. A value in the
 * app's own persistent domain is read at the next launch. So this writes the
 * two keys there once, only when neither is set in any domain. A blink rate
 * someone already chose (system-wide or for this app) is never overwritten,
 * and an earlier launch's write is never repeated. The first launch after
 * install still blinks; every launch after that is steady.
 *
 * Packaged builds only. A development run shares `com.github.Electron` with
 * every other app launched through the stock Electron binary, so writing
 * there would change their caret and skew peers' idle measurements.
 *
 * To get blinking back for this app, set any other rate, e.g.
 * `defaults write <bundle id> NSTextInsertionPointBlinkPeriodOn -int 530`
 * (deleting the keys alone just lets the next launch write them again).
 */

export const STEADY_CARET_ON_KEY = 'NSTextInsertionPointBlinkPeriodOn'
export const STEADY_CARET_OFF_KEY = 'NSTextInsertionPointBlinkPeriodOff'
/** Long enough that the caret never reaches its "off" phase in practice. */
export const STEADY_CARET_ON_MS = 100_000_000
export const STEADY_CARET_OFF_MS = 1

export interface SteadyTextCaretDeps {
  platform: NodeJS.Platform
  packaged: boolean
  /** Integer value read through every NSUserDefaults domain; 0 when unset. */
  getUserDefault: (key: string) => number
  /** Writes an integer to the app's own persistent domain. */
  setUserDefault: (key: string, value: number) => void
  log?: (line: string) => void
}

export type SteadyTextCaretOutcome =
  | 'written'
  | 'already-set'
  | 'not-macos'
  | 'development-build'
  | 'failed'

export function ensureSteadyTextCaret(deps: SteadyTextCaretDeps): SteadyTextCaretOutcome {
  if (deps.platform !== 'darwin') return 'not-macos'
  if (!deps.packaged) return 'development-build'
  try {
    const on = Number(deps.getUserDefault(STEADY_CARET_ON_KEY)) || 0
    const off = Number(deps.getUserDefault(STEADY_CARET_OFF_KEY)) || 0
    if (on !== 0 || off !== 0) return 'already-set'
    deps.setUserDefault(STEADY_CARET_ON_KEY, STEADY_CARET_ON_MS)
    deps.setUserDefault(STEADY_CARET_OFF_KEY, STEADY_CARET_OFF_MS)
    return 'written'
  } catch (error) {
    deps.log?.(
      `[steady-caret] could not set the caret blink period: ${error instanceof Error ? error.message : String(error)}`
    )
    return 'failed'
  }
}
