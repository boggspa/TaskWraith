import { describe, expect, it } from 'vitest'
import {
  GUTTER_RENDER_CONTEXT_MARKERS,
  MAX_RENDERED_GUTTER_MARKERS,
  selectRenderedGutterMarkerIndexes
} from './TranscriptUserMessageGutter'

describe('selectRenderedGutterMarkerIndexes', () => {
  it('returns all indexes unchanged for threads up to MAX_RENDERED_GUTTER_MARKERS', () => {
    expect(selectRenderedGutterMarkerIndexes(0, 0)).toEqual([])
    expect(selectRenderedGutterMarkerIndexes(60, 10)).toHaveLength(60)
    expect(selectRenderedGutterMarkerIndexes(MAX_RENDERED_GUTTER_MARKERS, 0)).toHaveLength(
      MAX_RENDERED_GUTTER_MARKERS
    )
  })

  it('caps a 1,000-user-message thread to <= MAX_RENDERED_GUTTER_MARKERS while preserving endpoints and active neighborhood', () => {
    const activeIndex = 999
    const selected = selectRenderedGutterMarkerIndexes(1000, activeIndex)
    expect(selected.length).toBeLessThanOrEqual(MAX_RENDERED_GUTTER_MARKERS)
    expect(selected.length).toBeLessThanOrEqual(120)
    expect(selected[0]).toBe(0)
    expect(selected[selected.length - 1]).toBe(999)
    // Full local resolution around the active index
    for (let i = activeIndex - GUTTER_RENDER_CONTEXT_MARKERS; i <= activeIndex; i += 1) {
      expect(selected).toContain(i)
    }
    // Strictly ascending unique indexes
    for (let i = 1; i < selected.length; i += 1) {
      expect(selected[i]).toBeGreaterThan(selected[i - 1])
    }
  })
})
