import { useEffect, useRef, useState } from 'react'

/**
 * Welcome usage dashboard data, built OFF the render path.
 *
 * The builder walks every usage record plus every message of every hydrated
 * transcript: ~20-50ms at production scale (11.6k records, several 10k-turn
 * threads open). Built inside a render `useMemo`, that cost landed in the same
 * frame that mounts a freshly created thread, and again on every message any
 * running agent appended (the memo keys on per-chat message counts), so a
 * welcome screen over 100+ streaming agents blocked composer input in
 * back-to-back slices.
 *
 * Instead:
 * - the last result is cached at module scope, so a new thread paints the
 *   previous stats immediately with zero build work on its first frame;
 * - rebuilds run in an idle callback (bounded by a timeout so they still land
 *   under sustained load), never inside a render;
 * - after a build, further input churn is coalesced for `minIntervalMs`.
 */
export interface WelcomeDashboardRebuildPlanInput {
  now: number
  lastBuiltAt: number | null
  minIntervalMs: number
  /** A user-visible input changed (e.g. "reset stats"): skip the throttle. */
  urgent?: boolean
}

/** Milliseconds to wait before scheduling the idle rebuild. */
export function planWelcomeDashboardRebuildDelay({
  now,
  lastBuiltAt,
  minIntervalMs,
  urgent = false
}: WelcomeDashboardRebuildPlanInput): number {
  if (urgent || lastBuiltAt === null) return 0
  const elapsed = now - lastBuiltAt
  if (!Number.isFinite(elapsed) || elapsed < 0) return 0
  return Math.max(0, minIntervalMs - elapsed)
}

export const WELCOME_DASHBOARD_REBUILD_MIN_INTERVAL_MS = 10_000
export const WELCOME_DASHBOARD_IDLE_TIMEOUT_MS = 1_000

interface CachedWelcomeDashboard<T> {
  value: T
  builtAt: number
  urgentKey: string
}

let cachedWelcomeDashboard: CachedWelcomeDashboard<unknown> | null = null

/** Test seam: drop the cross-thread cache. */
export function resetWelcomeDashboardCacheForTests(): void {
  cachedWelcomeDashboard = null
}

type IdleHandle = { cancel: () => void }

function scheduleIdle(callback: () => void, timeoutMs: number): IdleHandle {
  const w = typeof window === 'undefined' ? null : (window as Window & typeof globalThis)
  if (w && typeof w.requestIdleCallback === 'function') {
    const handle = w.requestIdleCallback(callback, { timeout: timeoutMs })
    return { cancel: () => w.cancelIdleCallback(handle) }
  }
  const handle = setTimeout(callback, 0)
  return { cancel: () => clearTimeout(handle) }
}

export function useIdleWelcomeDashboardData<T>(options: {
  enabled: boolean
  build: () => T
  /** Identity/primitive inputs; any change schedules a (throttled) rebuild. */
  inputs: readonly unknown[]
  /** Serialised user-driven inputs (stat reset, workspace names): a change
   * rebuilds without waiting out the throttle. */
  urgentKey?: string
  minIntervalMs?: number
}): T | undefined {
  const { enabled, build, inputs } = options
  const urgentKey = options.urgentKey ?? ''
  const minIntervalMs = options.minIntervalMs ?? WELCOME_DASHBOARD_REBUILD_MIN_INTERVAL_MS
  const [value, setValue] = useState<T | undefined>(
    () => (cachedWelcomeDashboard?.value as T | undefined) ?? undefined
  )
  const buildRef = useRef(build)
  buildRef.current = build

  useEffect(() => {
    if (!enabled) return
    let idle: IdleHandle | null = null
    const delay = planWelcomeDashboardRebuildDelay({
      now: Date.now(),
      lastBuiltAt: cachedWelcomeDashboard?.builtAt ?? null,
      minIntervalMs,
      urgent: cachedWelcomeDashboard !== null && cachedWelcomeDashboard.urgentKey !== urgentKey
    })
    const timer = setTimeout(() => {
      idle = scheduleIdle(() => {
        idle = null
        const next = buildRef.current()
        cachedWelcomeDashboard = { value: next, builtAt: Date.now(), urgentKey }
        setValue(next)
      }, WELCOME_DASHBOARD_IDLE_TIMEOUT_MS)
    }, delay)
    return () => {
      clearTimeout(timer)
      idle?.cancel()
    }
    // `inputs` is the dependency list by contract; `build` is read via ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, minIntervalMs, urgentKey, ...inputs])

  if (!enabled) return undefined
  return value ?? (cachedWelcomeDashboard?.value as T | undefined)
}
