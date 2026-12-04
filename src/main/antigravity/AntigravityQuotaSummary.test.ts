import { describe, expect, it, vi } from 'vitest'
import {
  fetchAntigravityCliQuotaSummary,
  parseAntigravityQuotaSummary
} from './AntigravityQuotaSummary'

describe('parseAntigravityQuotaSummary', () => {
  it('preserves the independently reported Argon weekly pool alongside shared Gemini limits', () => {
    const snapshot = parseAntigravityQuotaSummary({
      groups: [
        { buckets: [{ bucketId: 'gemini-weekly', remainingFraction: 0.9 }] },
        { buckets: [{ bucketId: '3p-weekly', remainingFraction: 0.5 }] },
        {
          name: 'Gemini 4 Argon',
          buckets: [
            {
              bucketId: 'gemini-argon-wtu-weekly',
              displayName: 'Gemini 4 Argon Weekly Limit',
              remainingFraction: 1,
              resetTime: '2026-10-22T23:23:04Z'
            }
          ]
        }
      ]
    })
    expect(snapshot?.windows?.map((window) => window.label)).toEqual([
      'Gemini Weekly',
      'Claude/GPT Weekly',
      'Gemini 4 Argon Weekly'
    ])
    expect(snapshot?.windows?.[2]).toMatchObject({
      id: 'agy-gemini-argon-wtu-weekly',
      remainingPercent: 100,
      usedPercent: 0,
      resetAt: '2026-10-22T23:23:04.000Z',
      windowKind: 'weekly',
      limitWindowSeconds: 604800
    })
    expect(snapshot?.windows).toHaveLength(3)
  })

  it('surfaces the combined Claude/GPT 5H and weekly buckets', () => {
    const snapshot = parseAntigravityQuotaSummary(
      {
        groups: [
          {
            buckets: [
              { bucketId: 'gemini-5h', remainingFraction: 1, resetTime: '2026-08-25T22:00:00Z' },
              {
                bucketId: 'gemini-weekly',
                remainingFraction: 0.97,
                resetTime: '2026-09-01T20:00:00Z'
              },
              { bucketId: '3p-5h', remainingFraction: 0.88, resetTime: '2026-08-25T22:00:00Z' },
              { bucketId: '3p-weekly', remainingFraction: 0.95, resetTime: '2026-09-01T20:00:00Z' }
            ]
          }
        ]
      },
      { planName: 'Google AI Ultra', fetchedAt: '2026-08-25T20:00:00Z' }
    )

    expect(snapshot?.planType).toBe('Google AI Ultra')
    expect(snapshot?.windows?.map((window) => window.label)).toEqual([
      'Gemini 5H',
      'Gemini Weekly',
      'Claude/GPT 5H',
      'Claude/GPT Weekly'
    ])
    expect(snapshot?.windows?.[2]).toMatchObject({
      id: 'agy-3p-5h',
      usedPercent: 12,
      remainingPercent: 88,
      windowKind: 'session'
    })
  })

  it('prefers dedicated Claude and GPT buckets over duplicate combined buckets', () => {
    const snapshot = parseAntigravityQuotaSummary({
      groups: [
        {
          buckets: [
            { bucketId: 'gemini-5h', remainingFraction: 1 },
            { bucketId: 'gemini-weekly', remainingFraction: 0.9 },
            { bucketId: '3p-5h', remainingFraction: 0.8 },
            { bucketId: 'claude-5h', remainingFraction: 0.6 },
            { bucketId: 'claude-weekly', remainingFraction: 0.3 },
            { bucketId: 'gpt-5h', remainingFraction: 0.7 },
            { bucketId: 'gpt-weekly', remainingFraction: 0.85 }
          ]
        }
      ]
    })

    expect(snapshot?.windows?.map((window) => window.label)).toEqual([
      'Gemini 5H',
      'Gemini Weekly',
      'Claude 5H',
      'Claude Weekly',
      'GPT 5H',
      'GPT Weekly'
    ])
  })

  it('fails closed when no Gemini quota family is present', () => {
    expect(
      parseAntigravityQuotaSummary({
        groups: [{ buckets: [{ bucketId: '3p-5h', remainingFraction: 1 }] }]
      })
    ).toBeNull()
  })
})

describe('fetchAntigravityCliQuotaSummary', () => {
  const resolveBinary = async () => ({ binaryPath: '/usr/local/bin/agy', source: 'path' as const })
  it('reads Gemini and third-party limits from official agy usage JSON', async () => {
    const capture = vi.fn(async () =>
      JSON.stringify({
        status: 'SUCCESS',
        command: {
          name: 'usage',
          data: {
            groups: [
              {
                buckets: [
                  { id: 'gemini-5h', remaining_fraction: 0.41, reset_time: '2026-12-04T01:50:53Z' }
                ]
              },
              { buckets: [{ id: '3p-5h', remaining_fraction: 0.79 }] }
            ]
          }
        }
      })
    )
    const snapshot = await fetchAntigravityCliQuotaSummary({
      resolveBinary,
      capture,
      env: {
        PATH: '/usr/local/bin',
        GEMINI_API_KEY: 'other-lane',
        GOOGLE_OAUTH_ACCESS_TOKEN: 'other-login'
      }
    })
    expect(capture.mock.calls[0]).toEqual(['/usr/local/bin/agy', { PATH: '/usr/local/bin' }])
    expect(snapshot?.windows?.map(({ id, remainingPercent }) => [id, remainingPercent])).toEqual([
      ['agy-gemini-5h', 41],
      ['agy-3p-5h', 79]
    ])
    expect(snapshot?.windows?.[0]?.resetAt).toBe('2026-12-04T01:50:53.000Z')
  })

  it('lets callers fall back when the official usage command is unavailable', async () => {
    const capture = vi.fn(async () => {
      throw new Error('unknown command')
    })
    await expect(fetchAntigravityCliQuotaSummary({ resolveBinary, capture })).resolves.toBeNull()
    expect(parseAntigravityQuotaSummary({ status: 'ERROR', command: { name: 'usage' } })).toBeNull()
  })
})
