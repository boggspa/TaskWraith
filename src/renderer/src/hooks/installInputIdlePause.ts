/**
 * Input-idle ambient pause.
 *
 * `installWindowIdlePause` freezes ambient animation while the window is
 * unfocused or hidden. A window that stays in front while nobody touches it
 * kept compositing at display rate: any running infinite animation keeps the
 * GPU process drawing every frame (measured on an M1 Max: 12-16% of a core at
 * rest with ambient motion running, 2.9% with nothing animating; the ADEMark
 * A6 field median is about 1-2%).
 *
 * After `INPUT_IDLE_AFTER_MS` without keyboard, pointer, wheel or touch input
 * (or a window focus), this marks `document.documentElement` with
 * `is-input-idle`. 32-window-idle-pause.css freezes only AMBIENT decor under
 * that class (sky FX, ghost companion, living workspace), so
 * run-status indicators keep moving while an agent works and nobody types.
 * The next input removes the class and the decor resumes from its frozen
 * frame.
 *
 * Cost while active: one passive listener call per event (a timestamp write)
 * and at most one pending timer. While idle: no timer at all.
 */

export const INPUT_IDLE_CLASS = 'is-input-idle'
export const INPUT_IDLE_AFTER_MS = 20_000

const ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const

export interface InputIdleTrackerOptions {
  onIdleChange: (idle: boolean) => void
  idleAfterMs?: number
  now?: () => number
  setTimer?: (callback: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export interface InputIdleTracker {
  noteActivity: () => void
  isIdle: () => boolean
  dispose: () => void
}

/** Pure core: no DOM. Starts active, as if input just happened. */
export function createInputIdleTracker(options: InputIdleTrackerOptions): InputIdleTracker {
  const idleAfterMs = options.idleAfterMs ?? INPUT_IDLE_AFTER_MS
  const now = options.now ?? (() => Date.now())
  const setTimer =
    options.setTimer ?? ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms))
  const clearTimer =
    options.clearTimer ??
    ((handle: unknown) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>))
  let lastActivity = now()
  let idle = false
  let handle: unknown = null
  let disposed = false

  const check = (): void => {
    handle = null
    if (disposed) return
    const quietFor = now() - lastActivity
    if (quietFor >= idleAfterMs) {
      idle = true
      options.onIdleChange(true)
      return
    }
    handle = setTimer(check, idleAfterMs - quietFor)
  }

  handle = setTimer(check, idleAfterMs)

  return {
    noteActivity: () => {
      if (disposed) return
      lastActivity = now()
      if (idle) {
        idle = false
        options.onIdleChange(false)
      }
      if (handle === null) handle = setTimer(check, idleAfterMs)
    },
    isIdle: () => idle,
    dispose: () => {
      disposed = true
      if (handle !== null) clearTimer(handle)
      handle = null
    }
  }
}

/** Call once per window at renderer boot. Returns a disposer for tests / hot reload. */
export function installInputIdlePause(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined
  }
  const root = document.documentElement
  const tracker = createInputIdleTracker({
    onIdleChange: (idle) => root.classList.toggle(INPUT_IDLE_CLASS, idle)
  })
  const onActivity = (): void => tracker.noteActivity()
  const listenerOptions: AddEventListenerOptions = { capture: true, passive: true }
  for (const type of ACTIVITY_EVENTS) window.addEventListener(type, onActivity, listenerOptions)
  window.addEventListener('focus', onActivity)

  return () => {
    for (const type of ACTIVITY_EVENTS) {
      window.removeEventListener(type, onActivity, listenerOptions)
    }
    window.removeEventListener('focus', onActivity)
    tracker.dispose()
    root.classList.remove(INPUT_IDLE_CLASS)
  }
}
