import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SIDEBAR_TITLE_TICKER_HOLD_MS,
  SIDEBAR_TITLE_TICKER_SLIDE_MS,
  startSidebarTitleTickerCycle,
  type SidebarTitleTickerFace
} from './sidebarTitleTickerCycle'

describe('startSidebarTitleTickerCycle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reproduces the old 16 s keyframe cycle: hold 6.72 s, slide 1.28 s, per face', () => {
    expect(2 * (SIDEBAR_TITLE_TICKER_HOLD_MS + SIDEBAR_TITLE_TICKER_SLIDE_MS)).toBe(16000)
    const faces: SidebarTitleTickerFace[] = []
    const stop = startSidebarTitleTickerCycle({ setFace: (face) => faces.push(face) })

    vi.advanceTimersByTime(SIDEBAR_TITLE_TICKER_HOLD_MS - 1)
    expect(faces).toEqual([])
    vi.advanceTimersByTime(1)
    expect(faces).toEqual(['identity'])

    // The next flip waits for the slide to finish plus a full hold.
    vi.advanceTimersByTime(SIDEBAR_TITLE_TICKER_HOLD_MS + SIDEBAR_TITLE_TICKER_SLIDE_MS - 1)
    expect(faces).toEqual(['identity'])
    vi.advanceTimersByTime(1)
    expect(faces).toEqual(['identity', 'title'])

    vi.advanceTimersByTime(16000)
    expect(faces).toEqual(['identity', 'title', 'identity', 'title'])
    stop()
  })

  it('holds the current face while paused and resumes on a later flip', () => {
    const faces: SidebarTitleTickerFace[] = []
    let paused = true
    const stop = startSidebarTitleTickerCycle({
      setFace: (face) => faces.push(face),
      isPaused: () => paused
    })

    vi.advanceTimersByTime(SIDEBAR_TITLE_TICKER_HOLD_MS + 8000 * 3)
    expect(faces).toEqual([])

    paused = false
    vi.advanceTimersByTime(8000)
    expect(faces).toEqual(['identity'])
    stop()
  })

  it('keeps exactly one pending timer and none after the disposer runs', () => {
    const faces: SidebarTitleTickerFace[] = []
    const stop = startSidebarTitleTickerCycle({ setFace: (face) => faces.push(face) })
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(SIDEBAR_TITLE_TICKER_HOLD_MS)
    expect(vi.getTimerCount()).toBe(1)

    stop()
    stop()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60000)
    expect(faces).toEqual(['identity'])
  })
})
