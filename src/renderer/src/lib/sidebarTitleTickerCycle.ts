/**
 * Timer-driven schedule for the active-row title ticker (SidebarTitleTicker).
 *
 * The ticker used to be an infinite 16 s CSS keyframe animation that held each
 * face for 42% of the cycle. A running infinite animation keeps the compositor
 * producing frames at display rate even while the value is not changing, so
 * that one sidebar label kept the GPU process busy whenever the window sat in
 * front at rest (measured on an M1 Max: ~9% of a core for the ticker plus the
 * frost glint, against ~1% with nothing animating).
 *
 * The same motion now comes from a one-shot CSS transition per slide: the
 * component holds a face, and this schedule flips it. Between slides nothing
 * animates, so nothing draws. Timings reproduce the old keyframes exactly:
 * 6.72 s hold, 1.28 s ease-in-out slide, repeated for each face.
 */

export type SidebarTitleTickerFace = 'title' | 'identity'

/** Hold on a face before the slide starts (42% of the old 16 s cycle). */
export const SIDEBAR_TITLE_TICKER_HOLD_MS = 6720
/** Slide duration; the CSS transition uses this value (8% of 16 s). */
export const SIDEBAR_TITLE_TICKER_SLIDE_MS = 1280

export interface SidebarTitleTickerCycleOptions {
  /** Called with the face to show next. */
  setFace: (face: SidebarTitleTickerFace) => void
  /**
   * When true at a flip, the ticker stays on its current face and checks again
   * one period later. Covers the window-idle pause (unfocused or hidden
   * window), which previously froze the CSS animation.
   */
  isPaused?: () => boolean
  setTimer?: (callback: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

/**
 * Starts the flip schedule from the title face. Returns a disposer that
 * cancels the pending flip; it is safe to call more than once.
 */
export function startSidebarTitleTickerCycle(options: SidebarTitleTickerCycleOptions): () => void {
  const setTimer =
    options.setTimer ?? ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms))
  const clearTimer =
    options.clearTimer ??
    ((handle: unknown) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>))
  let face: SidebarTitleTickerFace = 'title'
  let handle: unknown = null
  let stopped = false

  const schedule = (ms: number): void => {
    handle = setTimer(() => {
      handle = null
      if (stopped) return
      if (!options.isPaused?.()) {
        face = face === 'title' ? 'identity' : 'title'
        options.setFace(face)
      }
      // Each later flip starts one hold after the previous slide finished.
      schedule(SIDEBAR_TITLE_TICKER_HOLD_MS + SIDEBAR_TITLE_TICKER_SLIDE_MS)
    }, ms)
  }

  schedule(SIDEBAR_TITLE_TICKER_HOLD_MS)

  return () => {
    stopped = true
    if (handle !== null) clearTimer(handle)
    handle = null
  }
}
