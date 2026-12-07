import { describe, expect, it } from 'vitest'
import {
  WELCOME_DASHBOARD_REBUILD_MIN_INTERVAL_MS,
  planWelcomeDashboardRebuildDelay
} from './useIdleWelcomeDashboardData'

describe('planWelcomeDashboardRebuildDelay', () => {
  const minIntervalMs = WELCOME_DASHBOARD_REBUILD_MIN_INTERVAL_MS

  it('builds immediately when nothing has been built yet', () => {
    expect(planWelcomeDashboardRebuildDelay({ now: 5_000, lastBuiltAt: null, minIntervalMs })).toBe(
      0
    )
  })

  it('coalesces input churn until the interval since the last build has elapsed', () => {
    expect(
      planWelcomeDashboardRebuildDelay({ now: 13_000, lastBuiltAt: 10_000, minIntervalMs })
    ).toBe(minIntervalMs - 3_000)
    expect(
      planWelcomeDashboardRebuildDelay({
        now: 10_000 + minIntervalMs + 1,
        lastBuiltAt: 10_000,
        minIntervalMs
      })
    ).toBe(0)
  })

  it('skips the throttle for an urgent (user-driven) input change', () => {
    expect(
      planWelcomeDashboardRebuildDelay({
        now: 10_001,
        lastBuiltAt: 10_000,
        minIntervalMs,
        urgent: true
      })
    ).toBe(0)
  })

  it('treats a clock that moved backwards as stale rather than waiting forever', () => {
    expect(
      planWelcomeDashboardRebuildDelay({ now: 1_000, lastBuiltAt: 50_000, minIntervalMs })
    ).toBe(0)
  })
})
