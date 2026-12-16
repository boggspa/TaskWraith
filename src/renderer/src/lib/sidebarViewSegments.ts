import type { SidebarActiveTab } from './startupNewChatTarget'

/**
 * The sidebar's three-way view picker: Code | Terminal | Home.
 *
 * Code ('threads') and Terminal are sidebar tabs — they choose what the
 * sidebar lists. Home is not a tab: it opens the main pane's Thread Home (the
 * same destination as the top-right close X) and leaves the sidebar list
 * alone. The picker still reads as one control, so exactly one segment is
 * selected: Home while Thread Home is showing, otherwise the active tab.
 */
export type SidebarViewSegment = 'threads' | 'terminal' | 'home'

export const SIDEBAR_VIEW_SEGMENTS: readonly SidebarViewSegment[] = ['threads', 'terminal', 'home']

export const SIDEBAR_VIEW_SEGMENT_LABELS: Record<SidebarViewSegment, string> = {
  threads: 'Code',
  terminal: 'Terminal',
  home: 'Home'
}

export function selectedSidebarViewSegment(
  activeTab: SidebarActiveTab,
  homeOpen: boolean
): SidebarViewSegment {
  if (homeOpen) return 'home'
  return activeTab === 'terminal' ? 'terminal' : 'threads'
}

export interface SidebarViewSegmentPlan {
  /** Ask the host to open Thread Home. */
  openHome: boolean
  /** Ask the host to leave Thread Home back to the thread it was opened from. */
  closeHome: boolean
  /** Sidebar tab to switch to, or null to leave the tab as it is. */
  tab: SidebarActiveTab | null
}

/**
 * What picking a segment should do. Leaving Home through Code or Terminal
 * closes Home as well as (if needed) switching the tab — otherwise picking
 * the tab that is already active would do nothing and Home would stay lit.
 */
export function planSidebarViewSegmentSelect(
  segment: SidebarViewSegment,
  activeTab: SidebarActiveTab,
  homeOpen: boolean
): SidebarViewSegmentPlan {
  if (segment === 'home') {
    return { openHome: !homeOpen, closeHome: false, tab: null }
  }
  return {
    openHome: false,
    closeHome: homeOpen,
    tab: segment === activeTab ? null : segment
  }
}
