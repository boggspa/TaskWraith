/**
 * Main-process half of the early-window start-up contract described in
 * `src/shared/mainReadyGate.ts`.
 *
 * The gate starts held. While it is held, a main window may already exist and
 * be painting, but its preload forwards no IPC. `release()` is called once, at
 * the point where main used to create the window: every handler the renderer
 * can reach is registered by then.
 *
 * It is deliberately fail-closed. If start-up throws before `release()`, the
 * gate stays held and the window stays on its boot frame, which is the same
 * outcome as before this gate existed (no usable window) and never a renderer
 * talking to a half-registered main process.
 */

export const EARLY_MAIN_WINDOW_ENV = 'TASKWRAITH_EARLY_WINDOW'

/** `TASKWRAITH_EARLY_WINDOW=0` restores window creation at the end of start-up. */
export function isEarlyMainWindowEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[EARLY_MAIN_WINDOW_ENV] !== '0'
}

type GatePhase = 'held' | 'flushing' | 'released'

interface MainReadyGateOptions {
  /** Defers the queued callbacks past the caller's current task. */
  defer?: (run: () => void) => void
  /** A queued callback that throws must not stop the ones behind it. */
  onCallbackError?: (error: unknown) => void
}

export class MainReadyGate {
  private phase: GatePhase = 'held'
  private readonly queued: Array<() => void> = []
  private readonly releasedPromise: Promise<void>
  private resolveReleased: () => void = () => undefined
  private readonly defer: (run: () => void) => void
  private readonly onCallbackError: (error: unknown) => void

  constructor(options: MainReadyGateOptions = {}) {
    this.defer = options.defer ?? ((run) => void setImmediate(run))
    this.onCallbackError =
      options.onCallbackError ??
      ((error) => console.error('[startup] a main-ready callback failed:', error))
    this.releasedPromise = new Promise<void>((resolve) => {
      this.resolveReleased = resolve
    })
  }

  /** True from the moment `release()` is called. */
  get released(): boolean {
    return this.phase !== 'held'
  }

  /** Settles when main can serve the renderer. Never rejects. */
  whenReleased(): Promise<void> {
    return this.releasedPromise
  }

  /**
   * Runs `callback` once main is ready: at once when it already is, otherwise
   * in call order after `release()`. Used for work that used to assume the
   * window could only paint after start-up had finished.
   */
  runWhenReleased(callback: () => void): void {
    if (this.phase === 'released') {
      this.invoke(callback)
      return
    }
    this.queued.push(callback)
  }

  /**
   * Opens the gate. Waiting renderers are released first; queued callbacks run
   * after the caller's current task, so the rest of the start-up block that
   * called `release()` completes before they do. Returns false when the gate
   * was already released.
   */
  release(): boolean {
    if (this.phase !== 'held') return false
    this.phase = 'flushing'
    this.resolveReleased()
    this.defer(() => {
      // Callbacks queued while flushing keep their place behind earlier ones.
      while (this.queued.length > 0) {
        const callback = this.queued.shift()
        if (callback) this.invoke(callback)
      }
      this.phase = 'released'
    })
    return true
  }

  private invoke(callback: () => void): void {
    try {
      callback()
    } catch (error) {
      try {
        this.onCallbackError(error)
      } catch {
        // The reporter must not take the gate down with it.
      }
    }
  }
}

/** The single process-wide gate. */
export const mainReadyGate = new MainReadyGate()
