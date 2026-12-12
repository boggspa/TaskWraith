import { describe, expect, it } from 'vitest'
import { buildProviderApiRateGroups } from './providerApiRatesTable'
import {
  applyManualProviderRateOverrides,
  BAKED_IN_RATES,
  RATE_TABLE_VERSION
} from '../../../main/services/ProviderRateService'
import type { ProviderId } from '../../../main/store/types'
import { isRetiredProvider } from '../../../shared/retiredProviders'
import { getEnsembleModelDefaults } from './ensembleProviderDefaults'
import { MODEL_USAGE_PROVIDER_ORDER } from './modelUsageTable'
import {
  estimateRunCostUsd,
  normalizeProviderRates,
  resolveModelRate
} from './providerRateEstimate'

describe('buildProviderApiRateGroups', () => {
  it('shows verified GPT-6.3 Astra pricing without changing Codex fallback rates', () => {
    const snapshot = { rateTableVersion: RATE_TABLE_VERSION, baseline: BAKED_IN_RATES }
    const group = buildProviderApiRateGroups(snapshot).find((entry) => entry.provider === 'codex')!
    const astra = group.rows.find((row) => row.modelId === 'gpt-6.3-astra')!

    expect(astra).toMatchObject({
      inputUsdPerMillion: 8,
      cachedInputUsdPerMillion: 0.4,
      outputUsdPerMillion: 40,
      longContextThresholdTokens: 272_001,
      longContextInputUsdPerMillion: 16,
      longContextCachedInputUsdPerMillion: 0.8,
      longContextOutputUsdPerMillion: 60,
      sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-6.3-astra',
      lastVerified: '2026-12-12',
      status: 'baseline'
    })
    expect(astra.pricingPending).not.toBe(true)
    const rates = normalizeProviderRates(snapshot)
    for (const model of ['gpt-6.3-astra', 'GPT-6.3-ASTRA', 'gpt-6.3-astra-2026-12-12']) {
      expect(resolveModelRate(rates, 'codex', model)?.modelId).toBe('gpt-6.3-astra')
    }
    expect(resolveModelRate(rates, 'codex', 'unknown-model')?.modelId).toBe('gpt-5.6-sol')
    expect(resolveModelRate(rates, 'codex', 'auto')?.modelId).toBe('gpt-6.1-sol')
  })

  it('keeps unpublished Wonder Full pricing distinct from Wonder and a free API route', () => {
    const snapshot = { rateTableVersion: RATE_TABLE_VERSION, baseline: BAKED_IN_RATES }
    const group = buildProviderApiRateGroups(snapshot).find((entry) => entry.provider === 'muse')!
    const full = group.rows.find((row) => row.modelId === 'muse-wonder-full-1.0')!

    expect(full.pricingPending).toBe(true)
    expect(full.sourceUrl).toBe('https://dev.meta.ai/models/muse-wonder')
    expect(group.rows.find((row) => row.modelId === 'muse-wonder-1.0')).toMatchObject({
      inputUsdPerMillion: 4,
      cachedInputUsdPerMillion: 0.2,
      outputUsdPerMillion: 20
    })
    const rates = normalizeProviderRates(snapshot)
    expect(resolveModelRate(rates, 'muse', full.modelId)?.modelId).toBe(full.modelId)
    expect(estimateRunCostUsd(rates, 'muse', full.modelId, 1_000_000, 1_000_000)).toBe(0)
    expect(estimateRunCostUsd(rates, 'muse', 'muse-wonder-1.0', 1_000_000, 1_000_000)).toBe(24)
  })

  it('never marks unpublished placeholder prices as verified by a page probe', () => {
    const groups = buildProviderApiRateGroups({
      rateTableVersion: RATE_TABLE_VERSION,
      baseline: BAKED_IN_RATES,
      probe: {
        runAt: '2026-10-14T10:00:00.000Z',
        results: {
          muse: {
            models: [
              {
                modelId: 'muse-wonder-full-1.0',
                status: 'verified',
                baseline: {
                  inputUsdPerMillion: 0,
                  outputUsdPerMillion: 0,
                  confidence: 'baked-in'
                }
              }
            ]
          }
        }
      }
    })
    const full = groups
      .find((group) => group.provider === 'muse')!
      .rows.find((row) => row.modelId === 'muse-wonder-full-1.0')!

    expect(full.pricingPending).toBe(true)
    expect(full.status).toBe('baseline')
    expect(full.statusMessage).toMatch(/not.*published/i)
  })

  it('shows explicit manual prices even when the baked-in row is still pricing pending', () => {
    const { baseline, summary } = applyManualProviderRateOverrides(
      BAKED_IN_RATES,
      [
        {
          provider: 'muse',
          modelId: 'muse-wonder-full-1.0',
          inputUsdPerMillion: 6,
          outputUsdPerMillion: 30
        }
      ],
      '2026-10-14T10:00:00.000Z'
    )
    expect(summary.rejected).toEqual([])
    const full = buildProviderApiRateGroups({ rateTableVersion: RATE_TABLE_VERSION, baseline })
      .find((group) => group.provider === 'muse')!
      .rows.find((row) => row.modelId === 'muse-wonder-full-1.0')!

    expect(full.pricingPending).not.toBe(true)
    expect(full).toMatchObject({
      inputUsdPerMillion: 6,
      outputUsdPerMillion: 30,
      confidence: 'manual-override',
      status: 'manual-override'
    })
  })

  it('preserves provider/model rate provenance from the raw snapshot', () => {
    const groups = buildProviderApiRateGroups({
      rateTableVersion: '2026-06-23',
      baseline: {
        codex: {
          provider: 'codex',
          pricingUrl: 'https://openai.com/api/pricing',
          models: [
            {
              modelId: 'gpt-5.5',
              inputUsdPerMillion: 5,
              cachedInputUsdPerMillion: 0.5,
              outputUsdPerMillion: 30,
              longContextThresholdTokens: 200_000,
              longContextInputUsdPerMillion: 10,
              longContextCachedInputUsdPerMillion: 1,
              longContextOutputUsdPerMillion: 60,
              sourceUrl: 'https://openai.com/api/pricing',
              lastVerified: '2026-06-23',
              notes: 'Codex CLI projection.'
            }
          ]
        }
      },
      probe: {
        runAt: '2026-06-23T10:00:00.000Z',
        results: {
          codex: {
            provider: 'codex',
            pricingUrl: 'https://openai.com/api/pricing',
            models: [
              {
                modelId: 'gpt-5.5',
                status: 'verified',
                baseline: {
                  inputUsdPerMillion: 5,
                  outputUsdPerMillion: 30,
                  longContextThresholdTokens: 200_000,
                  longContextInputUsdPerMillion: 10,
                  longContextCachedInputUsdPerMillion: 1,
                  longContextOutputUsdPerMillion: 60,
                  confidence: 'baked-in'
                }
              }
            ]
          }
        }
      }
    })

    expect(groups).toHaveLength(1)
    expect(groups[0].rateTableVersion).toBe('2026-06-23')
    expect(groups[0].rows[0]).toMatchObject({
      provider: 'codex',
      modelId: 'gpt-5.5',
      inputUsdPerMillion: 5,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 30,
      longContextThresholdTokens: 200_000,
      longContextInputUsdPerMillion: 10,
      longContextCachedInputUsdPerMillion: 1,
      longContextOutputUsdPerMillion: 60,
      sourceUrl: 'https://openai.com/api/pricing',
      lastVerified: '2026-06-23',
      notes: 'Codex CLI projection.',
      confidence: 'baked-in',
      status: 'verified'
    })
  })

  it('marks manual overrides and stale probe baselines distinctly', () => {
    const groups = buildProviderApiRateGroups({
      rateTableVersion: '2026-06-23',
      baseline: {
        kimi: {
          provider: 'kimi',
          pricingUrl: 'https://platform.kimi.ai/docs/pricing/chat-k27-code',
          models: [
            {
              modelId: 'kimi-k2.7-code',
              inputUsdPerMillion: 0.95,
              cachedInputUsdPerMillion: 0.19,
              outputUsdPerMillion: 4,
              sourceUrl: 'https://platform.kimi.ai/docs/pricing/chat-k27-code',
              lastVerified: '2026-06-23',
              confidence: 'manual-override'
            },
            {
              modelId: 'kimi-k2.6',
              inputUsdPerMillion: 0.95,
              outputUsdPerMillion: 4,
              sourceUrl: 'https://platform.kimi.ai/docs/pricing/chat-k26',
              lastVerified: '2026-06-23'
            }
          ]
        }
      },
      probe: {
        runAt: '2026-06-23T10:00:00.000Z',
        results: {
          kimi: {
            provider: 'kimi',
            pricingUrl: 'https://platform.kimi.ai/docs/pricing/chat',
            models: [
              {
                modelId: 'kimi-k2.6',
                status: 'verified',
                baseline: {
                  inputUsdPerMillion: 0.6,
                  outputUsdPerMillion: 2.5,
                  confidence: 'baked-in'
                }
              }
            ]
          }
        }
      }
    })

    const [group] = groups
    expect(group.rows[0].status).toBe('manual-override')
    expect(group.rows[1].status).toBe('stale-probe')
  })

  it('ignores probe results that predate the current rate table', () => {
    const groups = buildProviderApiRateGroups({
      rateTableVersion: '2026-06-23',
      baseline: {
        codex: {
          provider: 'codex',
          pricingUrl: 'https://openai.com/api/pricing',
          models: [
            {
              modelId: 'gpt-5.5',
              inputUsdPerMillion: 5,
              cachedInputUsdPerMillion: 0.5,
              outputUsdPerMillion: 30,
              sourceUrl: 'https://openai.com/api/pricing',
              lastVerified: '2026-06-23'
            }
          ]
        }
      },
      probe: {
        runAt: '2026-06-22T10:00:00.000Z',
        results: {
          codex: {
            provider: 'codex',
            pricingUrl: 'https://openai.com/api/pricing',
            models: [
              {
                modelId: 'gpt-5.5',
                status: 'fetch-failed',
                baseline: {
                  inputUsdPerMillion: 5,
                  outputUsdPerMillion: 30,
                  confidence: 'baked-in'
                },
                errorMessage: 'Pricing page did not respond.'
              }
            ]
          }
        }
      }
    })

    expect(groups[0].rows[0].status).toBe('baseline')
    expect(groups[0].rows[0].statusMessage).toContain('predates this rate table')
  })

  it('omits incomplete long-context metadata instead of exposing a partial tier', () => {
    const groups = buildProviderApiRateGroups({
      rateTableVersion: '2026-08-12',
      baseline: {
        grok: {
          provider: 'grok',
          pricingUrl: 'https://docs.x.ai/developers/pricing',
          models: [
            {
              modelId: 'grok-4.6',
              inputUsdPerMillion: 2,
              cachedInputUsdPerMillion: 0.5,
              outputUsdPerMillion: 6,
              longContextThresholdTokens: 200_000,
              longContextInputUsdPerMillion: 4,
              sourceUrl: 'https://docs.x.ai/developers/models/grok-4.6',
              lastVerified: '2026-08-12'
            }
          ]
        }
      }
    })

    expect(groups[0].rows[0]).not.toHaveProperty('longContextThresholdTokens')
    expect(groups[0].rows[0]).not.toHaveProperty('longContextInputUsdPerMillion')
    expect(groups[0].rows[0]).not.toHaveProperty('longContextCachedInputUsdPerMillion')
    expect(groups[0].rows[0]).not.toHaveProperty('longContextOutputUsdPerMillion')
  })

  it('omits local Ollama rows from the API rates list', () => {
    const groups = buildProviderApiRateGroups({
      rateTableVersion: '2026-06-23',
      baseline: {
        ollama: {
          provider: 'ollama',
          pricingUrl: 'local://ollama',
          models: [
            {
              modelId: 'qwen3:4b-instruct',
              inputUsdPerMillion: 0,
              outputUsdPerMillion: 0,
              sourceUrl: 'local://ollama',
              lastVerified: '2026-06-23'
            }
          ]
        }
      }
    })

    expect(groups).toEqual([])
  })

  it('keeps Gemini in the historical API rates roster', () => {
    const groups = buildProviderApiRateGroups({
      rateTableVersion: '2026-06-23',
      baseline: {
        gemini: {
          provider: 'gemini',
          pricingUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
          models: [
            {
              modelId: 'gemini-3.1-pro',
              inputUsdPerMillion: 1.25,
              outputUsdPerMillion: 10,
              sourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
              lastVerified: '2026-06-23'
            }
          ]
        }
      }
    })

    expect(groups[0].provider).toBe('gemini')
  })

  it('projects the baked-in Grok 4.6 direct and Cursor rows without losing tiers', () => {
    const groups = buildProviderApiRateGroups({
      rateTableVersion: RATE_TABLE_VERSION,
      baseline: BAKED_IN_RATES
    })
    const direct = groups
      .find((group) => group.provider === 'grok')
      ?.rows.find((row) => row.modelId === 'grok-4.6')
    const cursor = groups.find((group) => group.provider === 'cursor')

    expect(direct).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 6,
      longContextThresholdTokens: 200_000,
      longContextInputUsdPerMillion: 4,
      longContextCachedInputUsdPerMillion: 1,
      longContextOutputUsdPerMillion: 12,
      lastVerified: RATE_TABLE_VERSION,
      status: 'baseline'
    })
    expect(cursor?.rows.find((row) => row.modelId === 'grok-4.6')).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 6,
      sourceUrl: 'https://cursor.com/docs/models/grok-4-6'
    })
    expect(cursor?.rows.find((row) => row.modelId === 'grok-4.6-fast')).toMatchObject({
      inputUsdPerMillion: 4,
      cachedInputUsdPerMillion: 1,
      outputUsdPerMillion: 12,
      sourceUrl: 'https://cursor.com/docs/models/grok-4-6'
    })
  })
})

/**
 * Catalogue-vs-rate-table coverage guard.
 *
 * The Settings → Model Usage tables are only as complete as the tables behind
 * them. A model the picker OFFERS but the rate table omits is invisible in
 * Provider/Model API Rates, and — worse — `resolveModelRate` silently prices it
 * off `models[0]`, so its projected cost is another model's. That is exactly
 * how `gemini-api:gemini-2.0-flash` shipped priced at 2.5 Flash rates.
 *
 * Retired providers are excluded: Gemini's catalogue holds selection aliases
 * (`pro`, `flash`) rather than wire ids, and nothing new can be dispatched to
 * it anyway.
 */
describe('offered-model rate coverage', () => {
  // A provider whose baked-in table has NO models is plan-billed (Devin bills in
  // ACUs, not per token): there is no `models[0]` for resolveModelRate to price
  // a stray model off, so the coverage guard has nothing to protect and would
  // only ever demand an invented rate row. That exemption is pinned below so a
  // future provider cannot dodge the guard by shipping an empty table.
  const PLAN_BILLED_PROVIDERS: ProviderId[] = MODEL_USAGE_PROVIDER_ORDER.filter(
    (provider) => !isRetiredProvider(provider) && BAKED_IN_RATES[provider].models.length === 0
  )
  const PRICED_PROVIDERS: ProviderId[] = MODEL_USAGE_PROVIDER_ORDER.filter(
    (provider) => !isRetiredProvider(provider) && !PLAN_BILLED_PROVIDERS.includes(provider)
  ).concat('ollama')

  const rates = normalizeProviderRates({
    rateTableVersion: RATE_TABLE_VERSION,
    baseline: BAKED_IN_RATES
  })

  it('exempts exactly the plan-billed providers, and never prices their picker rows off another model', () => {
    expect(PLAN_BILLED_PROVIDERS).toEqual(['devin'])
    for (const provider of PLAN_BILLED_PROVIDERS) {
      const offered = getEnsembleModelDefaults(provider).modelOptions.map((option) => option.id)
      expect(offered.length).toBeGreaterThan(0)
      for (const modelId of offered) {
        expect(resolveModelRate(rates, provider, modelId), `${provider}/${modelId}`).toBeNull()
      }
    }
  })

  for (const provider of PRICED_PROVIDERS) {
    it(`prices every model the ${provider} picker offers with that model's own rate row`, () => {
      const offered = getEnsembleModelDefaults(provider)
        .modelOptions.map((option) => option.id)
        .filter((id) => id !== 'auto')
      expect(offered.length).toBeGreaterThan(0)

      const unpriced = offered.filter((modelId) => {
        const resolved = resolveModelRate(rates, provider, modelId)
        return resolved?.modelId.toLowerCase() !== modelId.toLowerCase()
      })
      expect(unpriced).toEqual([])
    })
  }
})
