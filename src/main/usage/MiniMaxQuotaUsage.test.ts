import { describe, expect, it, vi } from 'vitest'
import { createMiniMaxQuotaReader, parseMiniMaxQuota } from './MiniMaxQuotaUsage'

const now = Date.parse('2026-12-04T00:00:00Z')
const payload = {
  base_resp: { status_code: 0 },
  model_remains: [
    { model_name: 'MiniMax-M3', current_interval_remaining_percent: 1 },
    {
      model_name: 'general',
      current_interval_remaining_percent: 80,
      current_interval_usage_count: 50,
      current_interval_total_count: 100,
      remains_time: 60_000,
      current_weekly_remaining_percent: 0,
      weekly_end_time: now + 86_400_000
    }
  ]
}

describe('MiniMax Token Plan meter', () => {
  it('uses the shared plan percentages once for 5H and weekly', () => {
    expect(parseMiniMaxQuota(payload, now)).toMatchObject([
      { label: '5H', usedPercent: 20, resetAt: '2026-12-04T00:01:00.000Z' },
      { label: 'Weekly', usedPercent: 100, resetAt: '2026-12-05T00:00:00.000Z' }
    ])
  })

  it('uses the stored Token Plan key and clears the reading on switching to a pay-as-you-go key', async () => {
    const fetcher = vi.fn(async () => Response.json(payload))
    const read = createMiniMaxQuotaReader(fetcher, {})
    expect(await read('fixture-subscription-key')).toMatchObject({
      provider: 'minimax',
      configured: true
    })
    expect(fetcher).toHaveBeenCalledWith(
      'https://api.minimax.io/v1/token_plan/remains',
      expect.objectContaining({
        headers: { Authorization: 'Bearer fixture-subscription-key', Accept: 'application/json' }
      })
    )
    expect(await read('sk-api-fixture')).toMatchObject({
      provider: 'minimax',
      configured: false,
      windows: []
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
