/**
 * Whether someone has used the main window recently: a keyboard, mouse,
 * wheel or touch event reached its WebContents, or the window gained focus,
 * within the last `idleMs`.
 *
 * Main's "window active" pollers (Local Servers, every 5 s: two `lsof` plus a
 * full `ps`; App Shell Stats, every 2 s: `app.getAppMetrics()`) used to stay
 * on their fast cadence for as long as the window was focused, including a
 * window left in front with nobody at the keyboard. That rest state is
 * exactly what ADEMark A6 (Idle Burn) samples, and the spawned children count
 * against the app there. Gating the fast cadence on recent input as well as
 * focus drops those pollers to their existing inactive cadence when nobody is
 * looking, and the first input or focus switches them straight back (Local
 * Servers refreshes immediately on that transition).
 *
 * 20 s matches the renderer's input-idle pause (installInputIdlePause), so the
 * app has one notion of idle.
 *
 * Cost while in use: one timestamp write per input event and at most one
 * timer wake per idle window. Once idle, no timer is armed at all.
 */

export const MAIN_WINDOW_INPUT_IDLE_MS = 20_000

type Listener = () => void

/** The two Electron emitters this module listens to (BrowserWindow + its WebContents). */
export interface InputAttentionWindow {
  on(event: 'focus', listener: Listener): unknown
  removeListener(event: 'focus', listener: Listener): unknown
  webContents: {
    on(event: 'input-event', listener: Listener): unknown
    removeListener(event: 'input-event', listener: Listener): unknown
  }
}

export interface MainWindowInputAttentionOptions {
  /** Called on every recent <-> idle transition (never for repeated inputs). */
  onChange: (recent: boolean) => void
  idleMs?: number
  now?: () => number
  setTimer?: (callback: () => void, delayMs: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export class MainWindowInputAttention {
  private readonly onChange: (recent: boolean) => void
  private readonly idleMs: number
  private readonly now: () => number
  private readonly setTimer: (callback: () => void, delayMs: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  /** A window that has just opened counts as in use until it has been idle once. */
  private recent = true
  private lastInputAt: number
  private timer: unknown = null

  constructor(options: MainWindowInputAttentionOptions) {
    this.onChange = options.onChange
    this.idleMs =
      Number.isFinite(options.idleMs) && Number(options.idleMs) > 0
        ? Number(options.idleMs)
        : MAIN_WINDOW_INPUT_IDLE_MS
    this.now = options.now ?? Date.now
    this.setTimer =
      options.setTimer ??
      ((callback, delayMs) => {
        const handle = setTimeout(callback, delayMs)
        // Never keep the process alive on this timer's account.
        handle.unref?.()
        return handle
      })
    this.clearTimer =
      options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
    this.lastInputAt = this.now()
    this.armIdleTimer(this.idleMs)
  }

  /** True while the window has had input or focus within the idle window. */
  hasRecentInput(): boolean {
    return this.recent
  }

  /** Record user input now. Cheap enough to call for every mouse move. */
  noteInput(): void {
    this.lastInputAt = this.now()
    if (this.recent) return
    this.recent = true
    this.armIdleTimer(this.idleMs)
    this.onChange(true)
  }

  /**
   * Listen to a window's input and focus. Returns a detach function; a window
   * that is destroyed simply stops emitting, so detaching is optional.
   */
  attach(window: InputAttentionWindow): () => void {
    const onInput: Listener = () => this.noteInput()
    window.webContents.on('input-event', onInput)
    window.on('focus', onInput)
    // A newly attached window is in front and about to be used.
    this.noteInput()
    return () => {
      window.webContents.removeListener('input-event', onInput)
      window.removeListener('focus', onInput)
    }
  }

  dispose(): void {
    if (this.timer !== null) this.clearTimer(this.timer)
    this.timer = null
  }

  private armIdleTimer(delayMs: number): void {
    if (this.timer !== null) return
    this.timer = this.setTimer(() => {
      this.timer = null
      this.checkIdle()
    }, delayMs)
  }

  /** Inputs only move the timestamp; the timer re-arms for whatever is left. */
  private checkIdle(): void {
    if (!this.recent) return
    const elapsed = this.now() - this.lastInputAt
    if (elapsed < this.idleMs) {
      this.armIdleTimer(this.idleMs - elapsed)
      return
    }
    this.recent = false
    this.onChange(false)
  }
}
