import { describe, expect, it } from 'vitest'
import {
  SIDEBAR_VIEW_SEGMENTS,
  SIDEBAR_VIEW_SEGMENT_LABELS,
  planSidebarViewSegmentSelect,
  selectedSidebarViewSegment
} from './sidebarViewSegments'

describe('sidebar view segments', () => {
  it('orders the picker Code | Terminal | Home', () => {
    expect(SIDEBAR_VIEW_SEGMENTS.map((segment) => SIDEBAR_VIEW_SEGMENT_LABELS[segment])).toEqual([
      'Code',
      'Terminal',
      'Home'
    ])
  })

  it('selects Home while Thread Home is open, whatever the sidebar tab', () => {
    expect(selectedSidebarViewSegment('threads', true)).toBe('home')
    expect(selectedSidebarViewSegment('terminal', true)).toBe('home')
  })

  it('selects the active tab when Home is closed, mapping retired tabs onto Code', () => {
    expect(selectedSidebarViewSegment('threads', false)).toBe('threads')
    expect(selectedSidebarViewSegment('terminal', false)).toBe('terminal')
    expect(selectedSidebarViewSegment('chat', false)).toBe('threads')
    expect(selectedSidebarViewSegment('projects', false)).toBe('threads')
  })

  it('opens Home without touching the sidebar tab', () => {
    expect(planSidebarViewSegmentSelect('home', 'threads', false)).toEqual({
      openHome: true,
      closeHome: false,
      tab: null
    })
    expect(planSidebarViewSegmentSelect('home', 'terminal', false)).toEqual({
      openHome: true,
      closeHome: false,
      tab: null
    })
  })

  it('does nothing when Home is picked while already open', () => {
    expect(planSidebarViewSegmentSelect('home', 'threads', true)).toEqual({
      openHome: false,
      closeHome: false,
      tab: null
    })
  })

  it('leaves Home through the already-active tab', () => {
    expect(planSidebarViewSegmentSelect('threads', 'threads', true)).toEqual({
      openHome: false,
      closeHome: true,
      tab: null
    })
  })

  it('leaves Home and switches tab through the other tab', () => {
    expect(planSidebarViewSegmentSelect('terminal', 'threads', true)).toEqual({
      openHome: false,
      closeHome: true,
      tab: 'terminal'
    })
  })

  it('switches tabs without closing Home when Home is not open', () => {
    expect(planSidebarViewSegmentSelect('terminal', 'threads', false)).toEqual({
      openHome: false,
      closeHome: false,
      tab: 'terminal'
    })
    expect(planSidebarViewSegmentSelect('threads', 'threads', false)).toEqual({
      openHome: false,
      closeHome: false,
      tab: null
    })
  })
})
