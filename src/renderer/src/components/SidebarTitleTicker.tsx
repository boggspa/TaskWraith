import { useEffect, useState, type ReactNode } from 'react'
import { decodeSidebarGitIndicators } from '../lib/sidebarGitIndicators'
import {
  startSidebarTitleTickerCycle,
  type SidebarTitleTickerFace
} from '../lib/sidebarTitleTickerCycle'
import { WINDOW_IDLE_CLASS } from '../hooks/useWindowActive'
import { INPUT_IDLE_CLASS } from '../hooks/installInputIdlePause'
import { SidebarGitIndicatorStrip } from './SidebarGitIndicatorStrip'
import { branchTone } from './GitStatusChips'

function tickerPaused(): boolean {
  if (typeof document === 'undefined') return true
  const root = document.documentElement.classList
  return (
    document.visibilityState === 'hidden' ||
    root.contains(WINDOW_IDLE_CLASS) ||
    root.contains(INPUT_IDLE_CLASS)
  )
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Active-row title ticker: the selected row's label slowly slides between the
 * thread title and its workspace/branch identity ("TaskWraith/master"). Pure
 * layout in CSS (see 01-sidebar.css `.sidebar-title-ticker*`): two 100%-width
 * ellipsizing segments in an overflow-hidden strip. The slide is a one-shot
 * transition flipped by lib/sidebarTitleTickerCycle rather than an infinite
 * keyframe animation, so nothing draws while a face holds. Static under
 * prefers-reduced-motion. Rename editing bypasses the ticker at the call
 * sites so double-click-to-rename keeps working.
 */
export function SidebarTitleTicker({
  identity,
  branch,
  gitIndicators,
  className,
  children
}: {
  identity: string
  /** The branch half of `identity`, supplied separately rather than split out
   * of it: a branch may itself contain "/" ("feat/foo"), and so may a
   * folder-derived workspace name, so there is no safe place to cut the joined
   * string. Absent (no repo / detached) leaves the whole face untinted. */
  branch?: string | null
  /** Encoded git status strip (see lib/sidebarGitIndicators). Rides the
   * identity face, right-aligned, so it slides in and out with the branch
   * name rather than becoming permanent row chrome. */
  gitIndicators?: string | null
  className: string
  children: ReactNode
}): ReactNode {
  const indicators = decodeSidebarGitIndicators(gitIndicators)
  const [face, setFace] = useState<SidebarTitleTickerFace>('title')
  useEffect(() => {
    if (prefersReducedMotion()) return undefined
    return startSidebarTitleTickerCycle({ setFace, isPaused: tickerPaused })
  }, [])
  // Only the branch is tinted; the repo/workspace name stays in the row's own
  // ink. The suffix check is belt-and-braces — if the two ever disagree the
  // face renders plain rather than mis-slicing the name.
  const trimmedBranch = (branch || '').trim()
  const branchSuffix = trimmedBranch ? `/${trimmedBranch}` : ''
  const splitsCleanly = Boolean(branchSuffix) && identity.endsWith(branchSuffix)
  const repoHalf = splitsCleanly ? identity.slice(0, identity.length - trimmedBranch.length) : ''
  return (
    <span className={`sidebar-title-ticker ${className}`}>
      <span className="sidebar-title-ticker-strip" data-face={face}>
        <span className="sidebar-title-ticker-seg">{children}</span>
        <span className="sidebar-title-ticker-seg sidebar-title-ticker-identity" aria-hidden>
          <span className="sidebar-title-ticker-identity-text">
            {splitsCleanly ? (
              <>
                {repoHalf}
                <span
                  className={`sidebar-title-ticker-branch git-tone-${branchTone(
                    trimmedBranch,
                    false
                  )}`}
                >
                  {trimmedBranch}
                </span>
              </>
            ) : (
              identity
            )}
          </span>
          <SidebarGitIndicatorStrip indicators={indicators} />
        </span>
      </span>
    </span>
  )
}
