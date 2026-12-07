import { describe, expect, it } from 'vitest'

import {
  applyManualProviderRateOverrides,
  BAKED_IN_RATES,
  findDollarRateNearTokenPhrase,
  getCurrentProviderRates,
  parsePersistedProviderRateProbe,
  shouldRefreshProviderRateProbe,
  RATE_TABLE_VERSION
} from './ProviderRateService'
import { PI_DEFAULT_MODEL_WIRE_ID, PI_STATIC_MODELS } from '../pi/PiModels'

/**
 * 1.0.5-EW38 — Tests for the pure helpers + the baseline shape.
 *
 * The probe orchestrator (`probeAllProviderRates`,
 * `probeOneProvider`) hits the real network so it's deliberately
 * NOT exercised here; its behaviour is verified manually in dev.
 * The helpers it depends on (`findDollarRateNearTokenPhrase`) are
 * fully testable and bear the regex weight.
 */

describe('findDollarRateNearTokenPhrase', () => {
  it('matches a clean "$15.00 / 1M tokens" pattern', () => {
    const out = findDollarRateNearTokenPhrase('Opus rate: $15.00 / 1M tokens (output)', 15)
    expect(out).not.toBeNull()
    expect(out).toContain('$15')
  })

  it('matches "$3.00 per 1M tokens"', () => {
    const out = findDollarRateNearTokenPhrase('Sonnet input is $3.00 per 1M tokens', 3)
    expect(out).not.toBeNull()
  })

  it('matches "$0.25/M tokens"', () => {
    const out = findDollarRateNearTokenPhrase('Mini tier: $0.25/M tokens input', 0.25)
    expect(out).not.toBeNull()
    expect(out).toContain('$0.25')
  })

  it('matches the integer form without decimals', () => {
    const out = findDollarRateNearTokenPhrase('Pricing: $5 / 1M tokens output', 5)
    expect(out).not.toBeNull()
  })

  it('matches even when the price has no decimal in the page text', () => {
    const out = findDollarRateNearTokenPhrase('Cost is $10 per 1M tokens', 10)
    expect(out).not.toBeNull()
  })

  it('returns null when the dollar value is present but not near a token phrase', () => {
    // Same page, but the $15 is in an unrelated sentence about
    // monthly subscription cost.
    const out = findDollarRateNearTokenPhrase(
      'Subscription costs $15 monthly. Pricing for tokens is in the API docs.',
      15
    )
    expect(out).toBeNull()
  })

  it('returns null when the dollar amount differs', () => {
    const out = findDollarRateNearTokenPhrase('Opus is $15.00 per 1M tokens', 3)
    expect(out).toBeNull()
  })

  it('matches commas in the million-token phrasing', () => {
    const out = findDollarRateNearTokenPhrase('$2.50 / 1,000,000 tokens', 2.5)
    expect(out).not.toBeNull()
  })

  it('matches "million tokens" spelled out', () => {
    const out = findDollarRateNearTokenPhrase('$0.50 per million tokens', 0.5)
    expect(out).not.toBeNull()
  })

  it('returns null for empty input', () => {
    expect(findDollarRateNearTokenPhrase('', 5)).toBeNull()
    expect(findDollarRateNearTokenPhrase('some text', 0)).toBeNull()
    expect(findDollarRateNearTokenPhrase('some text', -1)).toBeNull()
    expect(findDollarRateNearTokenPhrase('some text', Number.NaN)).toBeNull()
  })

  it('is case-insensitive for the token phrase', () => {
    const out = findDollarRateNearTokenPhrase('$1.25 / 1M TOKENS (input)', 1.25)
    expect(out).not.toBeNull()
  })
})

describe('BAKED_IN_RATES', () => {
  it('prices Argon API explicitly and distinguishes its subscription transports', () => {
    const rates = BAKED_IN_RATES.antigravity.models
    expect(rates.find((row) => row.modelId === 'gemini-api:gemini-4-argon')).toMatchObject({
      inputUsdPerMillion: 4,
      outputUsdPerMillion: 20,
      cachedInputUsdPerMillion: 0.2,
      lastVerified: '2026-12-04'
    })
    for (const modelId of ['gemini-4-argon', 'antigravity-acp:gemini-4-argon']) {
      expect(rates.find((row) => row.modelId === modelId)).toMatchObject({
        inputUsdPerMillion: 0,
        outputUsdPerMillion: 0,
        subscriptionLane: true
      })
    }
    expect(rates.find((row) => row.isFallback)?.modelId).toBe('gemini-api:gemini-2.5-flash')
  })

  it.each([
    ['neon', 3, 15, 0.15],
    ['carbon', 4, 20, 0.2],
    ['hydrogen', 1.5, 7.5, 0.075]
  ])('prices Gemini 4 %s API separately from AGY and ACP plan quota', (name, input, output, cached) => {
    const rates = BAKED_IN_RATES.antigravity.models
    const family = `gemini-4-${name}`
    expect(rates.find((row) => row.modelId === `gemini-api:${family}`)).toMatchObject({
      inputUsdPerMillion: input,
      outputUsdPerMillion: output,
      cachedInputUsdPerMillion: cached
    })
    for (const id of [family, `antigravity-acp:${family}`]) {
      expect(rates.find((row) => row.modelId === id)).toMatchObject({
        subscriptionLane: true
      })
    }
  })

  it('has an entry for every provider', () => {
    expect(BAKED_IN_RATES.codex).toBeDefined()
    expect(BAKED_IN_RATES.claude).toBeDefined()
    expect(BAKED_IN_RATES.gemini).toBeDefined()
    expect(BAKED_IN_RATES.kimi).toBeDefined()
    expect(BAKED_IN_RATES.cursor).toBeDefined()
    expect(BAKED_IN_RATES.ollama).toBeDefined()
  })

  it('every priced entry carries a pricingUrl + at least one model', () => {
    for (const table of Object.values(BAKED_IN_RATES)) {
      // Retained guard: a gated provider with no published rates may ship an
      // empty models list + empty pricingUrl (the empty-models signal also keeps
      // probeAllProviderRates from fetching). No provider does so today — Grok
      // now carries projected xAI API rates — but the invariant stays defensive.
      if (table.models.length === 0) {
        expect(table.pricingUrl).toBe('')
        continue
      }
      expect(table.pricingUrl).toMatch(/^(https?:\/\/|local:\/\/)/)
      expect(table.models.length).toBeGreaterThan(0)
    }
  })

  describe('pi — one row per surfaced BYOK model', () => {
    const piRows = BAKED_IN_RATES.pi.models

    // `resolveModelRate` falls back to models[0] when nothing matches exactly
    // or by prefix. Pi wire ids share no prefix across upstreams, so a missing
    // row does not degrade to "no estimate" — it silently bills that model at
    // row 0's rate. An exact row for every OFFERED model is what makes the
    // fallback unreachable in practice.
    it.each(PI_STATIC_MODELS.map((model) => model.wireId))(
      'prices %s with its own row rather than another upstream',
      (wireId) => {
        const row = piRows.find((entry) => entry.modelId === wireId)
        expect(row, `no rate row for ${wireId}`).toBeDefined()
        expect(row?.sourceUrl).toMatch(/^https?:\/\//)
        expect(row?.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(Date.parse(row!.lastVerified)).toBeGreaterThanOrEqual(Date.parse(RATE_TABLE_VERSION))
      }
    )

    it('uses the independently verified highspeed input/output and cache-read rates', () => {
      const highspeed = piRows.find((row) => row.modelId === 'minimax/MiniMax-M2.7-highspeed')
      expect(highspeed).toMatchObject({
        inputUsdPerMillion: 0.6,
        outputUsdPerMillion: 2.4,
        cachedInputUsdPerMillion: 0.06,
        lastVerified: '2026-10-06',
        sourceUrl: 'https://platform.minimax.io/docs/guides/pricing-paygo'
      })
    })

    it('flags the pi default model as the table fallback', () => {
      // Pinned by the FLAG, not by position: `resolveModelRate` prefers the
      // flagged row, so reordering this table can no longer silently reprice
      // every unmatched pi model.
      const flagged = piRows.filter((entry) => entry.isFallback)
      expect(flagged.map((entry) => entry.modelId)).toEqual([PI_DEFAULT_MODEL_WIRE_ID])
      expect(flagged[0]?.notes).toMatch(/fallback/i)
    })

    it('prices the subscription lanes at zero rather than a foreign rate', () => {
      // Z.ai and Qwen publish no per-token price. Zero renders as a neutral
      // placeholder; the row exists purely so these ids never hit models[0].
      for (const row of piRows.filter((r) => /^(zai|qwen-token-plan)\//.test(r.modelId))) {
        expect(row.inputUsdPerMillion).toBe(0)
        expect(row.outputUsdPerMillion).toBe(0)
        expect(row.notes).toMatch(/subscription|prepaid/i)
      }
    })

    it('carries the Groq two-slash wire id verbatim as the rate key', () => {
      expect(piRows.some((r) => r.modelId === 'groq/openai/gpt-oss-120b')).toBe(true)
    })

    it('records every new OpenRouter free route at zero cost', () => {
      for (const modelId of [
        'openrouter/cohere/north-mini-code:free',
        'openrouter/minimax/minimax-m3:free',
        'openrouter/thinkingmachines/inkling:free',
        'openrouter/thinkingmachines/inkling-small:free'
      ]) {
        expect(
          piRows.find((row) => row.modelId === modelId),
          modelId
        ).toMatchObject({
          inputUsdPerMillion: 0,
          outputUsdPerMillion: 0,
          freeModel: true
        })
      }
    })

    it('records the Tinsel Alpha stealth preview at zero cost', () => {
      expect(
        piRows.find((row) => row.modelId === 'openrouter/stealth/tinsel-alpha'),
        'openrouter/stealth/tinsel-alpha'
      ).toMatchObject({
        inputUsdPerMillion: 0,
        outputUsdPerMillion: 0,
        freeModel: true
      })
    })

    it('has no duplicate model ids', () => {
      const ids = piRows.map((r) => r.modelId)
      expect(new Set(ids).size).toBe(ids.length)
    })
  })

  it('keeps Grok Composer priced as a Grok-provider projection, distinct from Cursor', () => {
    const grokComposer = BAKED_IN_RATES.grok.models.find(
      (model) => model.modelId === 'grok-composer-2.5-fast'
    )
    const cursorComposer = BAKED_IN_RATES.cursor.models.find(
      (model) => model.modelId === 'composer-2.5-fast'
    )

    expect(grokComposer).toMatchObject({
      inputUsdPerMillion: 3,
      outputUsdPerMillion: 15
    })
    expect(cursorComposer).toBeDefined()
  })

  it('records GPT-6 Sol and Luna at their launch-day rates with the published long-context tier', () => {
    const codexRows = BAKED_IN_RATES.codex.models
    expect(codexRows.find((model) => model.modelId === 'gpt-6-sol')).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.2,
      outputUsdPerMillion: 10,
      longContextThresholdTokens: 272_000,
      longContextInputUsdPerMillion: 4,
      longContextCachedInputUsdPerMillion: 0.4,
      longContextOutputUsdPerMillion: 15,
      sourceUrl: 'https://developers.openai.com/api/docs/pricing'
    })
    expect(codexRows.find((model) => model.modelId === 'gpt-6-luna')).toMatchObject({
      inputUsdPerMillion: 0.1,
      cachedInputUsdPerMillion: 0.01,
      outputUsdPerMillion: 0.5,
      longContextThresholdTokens: 272_000,
      longContextInputUsdPerMillion: 0.2,
      longContextCachedInputUsdPerMillion: 0.02,
      longContextOutputUsdPerMillion: 0.75,
      sourceUrl: 'https://developers.openai.com/api/docs/pricing'
    })
    // Astra keeps its own $10/$50 row: the three GPT-6 ids never share a rate
    // by prefix.
    expect(codexRows.find((model) => model.modelId === 'gpt-6-astra')).toMatchObject({
      inputUsdPerMillion: 10,
      outputUsdPerMillion: 50
    })
  })

  it('records GPT-6.1 Sol at its launch-day rate with the halved cached-input price', () => {
    const codexRows = BAKED_IN_RATES.codex.models
    expect(codexRows.find((model) => model.modelId === 'gpt-6.1-sol')).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.1,
      outputUsdPerMillion: 10,
      longContextThresholdTokens: 272_000,
      longContextInputUsdPerMillion: 4,
      longContextCachedInputUsdPerMillion: 0.2,
      longContextOutputUsdPerMillion: 15,
      sourceUrl: 'https://developers.openai.com/api/docs/pricing'
    })
  })

  it('records the GPT-6.2 pair at their launch-day rates with the published long-context tier', () => {
    const codexRows = BAKED_IN_RATES.codex.models
    expect(codexRows.find((model) => model.modelId === 'gpt-6.2-sol')).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.1,
      outputUsdPerMillion: 10,
      longContextThresholdTokens: 272_000,
      longContextInputUsdPerMillion: 4,
      longContextCachedInputUsdPerMillion: 0.2,
      longContextOutputUsdPerMillion: 15,
      sourceUrl: 'https://developers.openai.com/api/docs/pricing'
    })
    expect(codexRows.find((model) => model.modelId === 'gpt-6.2-astra')).toMatchObject({
      inputUsdPerMillion: 8,
      cachedInputUsdPerMillion: 0.4,
      outputUsdPerMillion: 40,
      longContextThresholdTokens: 272_000,
      longContextInputUsdPerMillion: 16,
      longContextCachedInputUsdPerMillion: 0.8,
      longContextOutputUsdPerMillion: 60,
      sourceUrl: 'https://developers.openai.com/api/docs/pricing'
    })
  })

  it('records Claude Fable 5.2 at its launch-day $8/$40 rate with $0.20 cache reads', () => {
    expect(
      BAKED_IN_RATES.claude.models.find((model) => model.modelId === 'claude-fable-5-2')
    ).toMatchObject({
      inputUsdPerMillion: 8,
      cachedInputUsdPerMillion: 0.2,
      outputUsdPerMillion: 40,
      sourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing'
    })
  })

  it('records Claude Sonnet 5.5 at its launch-day $2/$10 rate with $0.20 cache reads', () => {
    const claudeRows = BAKED_IN_RATES.claude.models
    expect(claudeRows.find((model) => model.modelId === 'claude-sonnet-5-5')).toMatchObject({
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cachedInputUsdPerMillion: 0.2,
      sourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing'
    })
  })

  it('records Claude Haiku 5.5 at $0.10/$0.50 with its over-100K prompt tier at $0.50/$2.50', () => {
    const claudeRows = BAKED_IN_RATES.claude.models
    expect(claudeRows.find((model) => model.modelId === 'claude-haiku-5-5')).toMatchObject({
      inputUsdPerMillion: 0.1,
      outputUsdPerMillion: 0.5,
      cachedInputUsdPerMillion: 0.005,
      longContextThresholdTokens: 100_001,
      longContextInputUsdPerMillion: 0.5,
      longContextOutputUsdPerMillion: 2.5,
      longContextCachedInputUsdPerMillion: 0.025,
      sourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing'
    })
    // Haiku 4.5 keeps its own row and rate.
    expect(claudeRows.find((model) => model.modelId === 'claude-haiku-4-5')).toMatchObject({
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 5
    })
  })

  it('records Claude Sonnet 5 at its now-standard $2/$10 rate, not the cancelled $3/$15', () => {
    const claudeRows = BAKED_IN_RATES.claude.models
    expect(claudeRows.find((model) => model.modelId === 'claude-sonnet-5')).toMatchObject({
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 10,
      cachedInputUsdPerMillion: 0.2,
      sourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing'
    })
  })

  it('records Claude Opus 5.5 at its launch-day $4/$20 rate with $0.20 cache reads', () => {
    const claudeRows = BAKED_IN_RATES.claude.models
    expect(claudeRows.find((model) => model.modelId === 'claude-opus-5-5')).toMatchObject({
      inputUsdPerMillion: 4,
      outputUsdPerMillion: 20,
      cachedInputUsdPerMillion: 0.2,
      sourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing'
    })
    // Opus 5 keeps its own $5/$25 row: the two ids must never share a rate by prefix.
    expect(claudeRows.find((model) => model.modelId === 'claude-opus-5')).toMatchObject({
      inputUsdPerMillion: 5,
      outputUsdPerMillion: 25
    })
  })

  it('records exact Grok 4.7 direct and Cursor API-equivalent tiers', () => {
    const direct = BAKED_IN_RATES.grok.models.find((model) => model.modelId === 'grok-4.6')
    expect(RATE_TABLE_VERSION).toBe('2026-09-02')
    expect(BAKED_IN_RATES.grok.models.filter((model) => model.isFallback)).toHaveLength(1)
    expect(BAKED_IN_RATES.grok.models.find((model) => model.isFallback)?.modelId).toBe('grok-4.7')
    expect(
      BAKED_IN_RATES.grok.models.find((model) => model.modelId === 'grok-4.7')
    ).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 6,
      longContextThresholdTokens: 200_000,
      longContextInputUsdPerMillion: 4,
      longContextCachedInputUsdPerMillion: 1,
      longContextOutputUsdPerMillion: 12,
      sourceUrl: 'https://docs.x.ai/developers/models/grok-4.6',
      lastVerified: RATE_TABLE_VERSION
    })
    expect(direct).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 6,
      longContextThresholdTokens: 200_000,
      longContextInputUsdPerMillion: 4,
      longContextCachedInputUsdPerMillion: 1,
      longContextOutputUsdPerMillion: 12,
      sourceUrl: 'https://docs.x.ai/developers/models/grok-4.6',
      lastVerified: RATE_TABLE_VERSION
    })

    expect(
      BAKED_IN_RATES.cursor.models.find((model) => model.modelId === 'grok-4.6')
    ).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 6,
      sourceUrl: 'https://cursor.com/docs/models/grok-4-6',
      lastVerified: RATE_TABLE_VERSION
    })
    expect(
      BAKED_IN_RATES.cursor.models.find((model) => model.modelId === 'grok-4.6-fast')
    ).toMatchObject({
      inputUsdPerMillion: 4,
      cachedInputUsdPerMillion: 1,
      outputUsdPerMillion: 12,
      sourceUrl: 'https://cursor.com/docs/models/grok-4-6',
      lastVerified: RATE_TABLE_VERSION
    })
  })

  it('prices Wonder at its own API rates and keeps Full unpriced instead of using Spark rates', () => {
    expect(
      BAKED_IN_RATES.muse.models.find((model) => model.modelId === 'muse-wonder-1.0')
    ).toMatchObject({
      inputUsdPerMillion: 4,
      outputUsdPerMillion: 20,
      cachedInputUsdPerMillion: 0.2,
      sourceUrl: 'https://dev.meta.ai/models/muse-wonder',
      lastVerified: '2026-10-13'
    })
    const full = BAKED_IN_RATES.muse.models.find(
      (model) => model.modelId === 'muse-wonder-full-1.0'
    )
    expect(full).toMatchObject({
      inputUsdPerMillion: 0,
      outputUsdPerMillion: 0,
      pricingPending: true,
      lastVerified: '2026-10-13'
    })
    expect(full?.freeModel).not.toBe(true)
    expect(BAKED_IN_RATES.muse.models.find((model) => model.isFallback)?.modelId).toBe(
      'muse-spark-1.2'
    )
  })

  it('prices both Muse Spark 1.3 routes exactly, leaving 1.2 flagged as the fallback', () => {
    expect(BAKED_IN_RATES.muse.models.filter((model) => model.isFallback)).toHaveLength(1)
    expect(BAKED_IN_RATES.muse.models.find((model) => model.isFallback)?.modelId).toBe(
      'muse-spark-1.2'
    )
    expect(
      BAKED_IN_RATES.muse.models.find((model) => model.modelId === 'muse-spark-1.3')
    ).toMatchObject({
      inputUsdPerMillion: 1.25,
      outputUsdPerMillion: 4.25,
      cachedInputUsdPerMillion: 0.15,
      sourceUrl: 'https://developer.meta.com/ai/products/meta-model-api/',
      lastVerified: RATE_TABLE_VERSION
    })
    expect(
      BAKED_IN_RATES.muse.models.find((model) => model.modelId === 'muse-spark-1.3-contributor')
    ).toMatchObject({
      inputUsdPerMillion: 0.1,
      outputUsdPerMillion: 0.2,
      cachedInputUsdPerMillion: 0.002,
      sourceUrl: 'https://developer.meta.com/ai/products/meta-model-api/',
      lastVerified: RATE_TABLE_VERSION
    })
    expect(
      BAKED_IN_RATES.muse.models.find((model) => model.modelId === 'muse-spark-1.3-contributor')
        ?.notes
    ).toMatch(/content.*product improvement/i)
  })

  it('records Muse Contributor Spark discounted rates without changing the standard fallback', () => {
    expect(BAKED_IN_RATES.muse.models.find((model) => model.isFallback)?.modelId).toBe(
      'muse-spark-1.2'
    )
    expect(
      BAKED_IN_RATES.muse.models.find((model) => model.modelId === 'muse-spark-1.2-contributor')
    ).toMatchObject({
      inputUsdPerMillion: 0.1,
      outputUsdPerMillion: 0.2,
      cachedInputUsdPerMillion: 0.002,
      lastVerified: RATE_TABLE_VERSION
    })
    expect(
      BAKED_IN_RATES.muse.models.find((model) => model.modelId === 'muse-spark-1.2-contributor')
        ?.notes
    ).toMatch(/content.*product improvement/i)
  })

  it('does not change the existing Grok 4.5 pricing row', () => {
    const grok45 = BAKED_IN_RATES.grok.models.find((model) => model.modelId === 'grok-4.5')
    expect(grok45).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 6,
      sourceUrl: 'https://docs.x.ai/developers/models/grok-4.5'
    })
    expect(grok45?.longContextThresholdTokens).toBeUndefined()
  })

  it('prices Mistral cache reads at the published cached-input rate, not the input rate', () => {
    // Every cost consumer bills cached prompt tokens at
    // `cachedInputUsdPerMillion ?? inputUsdPerMillion`, so a row without a
    // cache rate bills each cache read at the full input price — and Vibe
    // sessions are mostly cache reads. The seat figures are the ones Vibe's
    // own bundled catalogue bills its sessions at.
    const seatRows = BAKED_IN_RATES.mistral.models
    for (const modelId of ['mistral-medium-3.5', 'mistral-vibe-cli-latest']) {
      expect(
        seatRows.find((model) => model.modelId === modelId),
        modelId
      ).toMatchObject({
        inputUsdPerMillion: 1.5,
        cachedInputUsdPerMillion: 0.15,
        outputUsdPerMillion: 7.5
      })
    }
    expect(seatRows.find((model) => model.modelId === 'devstral-small')).toMatchObject({
      inputUsdPerMillion: 0.1,
      cachedInputUsdPerMillion: 0.01,
      outputUsdPerMillion: 0.3
    })
    // Pi's BYOK Medium 3.5 row agrees with its floating `-latest` alias.
    const piRows = BAKED_IN_RATES.pi.models
    for (const modelId of ['mistral/mistral-medium-3.5', 'mistral/mistral-medium-latest']) {
      expect(
        piRows.find((model) => model.modelId === modelId),
        modelId
      ).toMatchObject({
        inputUsdPerMillion: 1.5,
        cachedInputUsdPerMillion: 0.15,
        outputUsdPerMillion: 7.5
      })
    }
  })

  it('gives every priced Mistral-served row a cache-read rate', () => {
    // Mistral publishes a cached-input price for every model it serves
    // (docs.mistral.ai/inference/pricing), so a row without one is an
    // omission that silently bills cache reads at the input rate.
    const priced = [
      ...BAKED_IN_RATES.mistral.models,
      ...BAKED_IN_RATES.pi.models.filter((model) => model.modelId.startsWith('mistral/'))
    ].filter((model) => model.inputUsdPerMillion > 0)
    expect(priced.map((model) => model.modelId)).toEqual(
      expect.arrayContaining([
        'mistral-medium-3.5',
        'mistral-vibe-cli-latest',
        'devstral-small',
        'mistral/mistral-medium-3.5'
      ])
    )
    expect(
      priced
        .filter((model) => model.cachedInputUsdPerMillion === undefined)
        .map((model) => model.modelId)
    ).toEqual([])
  })

  it('tracks current published API-equivalent rates for visible model defaults', () => {
    // GPT-5.6 trio — official model pages (developers.openai.com), 2026-07-10.
    expect(
      BAKED_IN_RATES.codex.models.find((model) => model.modelId === 'gpt-5.6-sol')
    ).toMatchObject({
      inputUsdPerMillion: 5,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 30
    })
    expect(
      BAKED_IN_RATES.codex.models.find((model) => model.modelId === 'gpt-5.6-terra')
    ).toMatchObject({
      inputUsdPerMillion: 2.5,
      cachedInputUsdPerMillion: 0.25,
      outputUsdPerMillion: 15
    })
    expect(
      BAKED_IN_RATES.codex.models.find((model) => model.modelId === 'gpt-5.6-luna')
    ).toMatchObject({
      inputUsdPerMillion: 1,
      cachedInputUsdPerMillion: 0.1,
      outputUsdPerMillion: 6
    })
    expect(BAKED_IN_RATES.codex.models.find((model) => model.modelId === 'gpt-5.5')).toMatchObject({
      inputUsdPerMillion: 5,
      cachedInputUsdPerMillion: 0.5,
      outputUsdPerMillion: 30
    })
    expect(BAKED_IN_RATES.codex.models.find((model) => model.modelId === 'gpt-5.4')).toMatchObject({
      inputUsdPerMillion: 2.5,
      cachedInputUsdPerMillion: 0.25,
      outputUsdPerMillion: 15
    })
    expect(
      BAKED_IN_RATES.codex.models.find((model) => model.modelId === 'gpt-5.4-mini')
    ).toMatchObject({
      inputUsdPerMillion: 0.75,
      cachedInputUsdPerMillion: 0.075,
      outputUsdPerMillion: 4.5
    })
    expect(
      BAKED_IN_RATES.cursor.models.find((model) => model.modelId === 'composer-2.5')
    ).toMatchObject({
      inputUsdPerMillion: 0.5,
      outputUsdPerMillion: 2.5
    })
    expect(
      BAKED_IN_RATES.kimi.models.find((model) => model.modelId === 'kimi-k2.7-code')
    ).toMatchObject({
      inputUsdPerMillion: 0.95,
      cachedInputUsdPerMillion: 0.19,
      outputUsdPerMillion: 4
    })
    expect(
      BAKED_IN_RATES.kimi.models.find((model) => model.modelId === 'kimi-k2.7-code-highspeed')
    ).toMatchObject({
      inputUsdPerMillion: 1.9,
      cachedInputUsdPerMillion: 0.38,
      outputUsdPerMillion: 8
    })
    expect(BAKED_IN_RATES.kimi.models.find((model) => model.modelId === 'kimi-k3')).toMatchObject({
      inputUsdPerMillion: 3,
      cachedInputUsdPerMillion: 0.3,
      outputUsdPerMillion: 15
    })
    expect(
      BAKED_IN_RATES.kimi.models.find((model) => model.modelId === 'kimi-k3-256k')
    ).toMatchObject({
      inputUsdPerMillion: 3,
      cachedInputUsdPerMillion: 0.3,
      outputUsdPerMillion: 15
    })
    expect(BAKED_IN_RATES.kimi.models.find((model) => model.modelId === 'kimi-k2.6')).toMatchObject(
      {
        inputUsdPerMillion: 0.95,
        cachedInputUsdPerMillion: 0.16,
        outputUsdPerMillion: 4
      }
    )
    for (const modelId of ['claude-fable-5', 'claude-mythos-5']) {
      expect(BAKED_IN_RATES.claude.models.find((model) => model.modelId === modelId)).toMatchObject(
        {
          inputUsdPerMillion: 10,
          cachedInputUsdPerMillion: 1,
          outputUsdPerMillion: 50
        }
      )
    }
    // Fable 5.1: same per-token rate as Fable 5, cache reads a quarter of it.
    expect(
      BAKED_IN_RATES.claude.models.find((model) => model.modelId === 'claude-fable-5-1')
    ).toMatchObject({
      inputUsdPerMillion: 10,
      cachedInputUsdPerMillion: 0.25,
      outputUsdPerMillion: 50
    })
    expect(
      BAKED_IN_RATES.gemini.models.find((model) => model.modelId === 'gemini-3.1-pro-preview')
    ).toMatchObject({
      inputUsdPerMillion: 2,
      cachedInputUsdPerMillion: 0.2,
      outputUsdPerMillion: 12
    })
    expect(
      BAKED_IN_RATES.gemini.models.find((model) => model.modelId === 'gemini-3-flash-preview')
    ).toMatchObject({
      inputUsdPerMillion: 0.5,
      cachedInputUsdPerMillion: 0.05,
      outputUsdPerMillion: 3
    })
    expect(
      BAKED_IN_RATES.gemini.models.find((model) => model.modelId === 'gemini-3.1-flash-lite')
    ).toMatchObject({
      inputUsdPerMillion: 0.25,
      cachedInputUsdPerMillion: 0.025,
      outputUsdPerMillion: 1.5
    })
  })

  it('every model entry has positive input/output rates + a sourceUrl', () => {
    for (const table of Object.values(BAKED_IN_RATES)) {
      for (const model of table.models) {
        expect(model.modelId).toBeTruthy()
        if (table.provider === 'ollama') {
          expect(model.inputUsdPerMillion).toBe(0)
          expect(model.outputUsdPerMillion).toBe(0)
        } else if (model.subscriptionLane) {
          // Upstream bills by subscription/prepaid allowance and publishes no
          // per-token price. Zero is deliberate and must be EXACT — the row
          // exists so the id never falls back to another model's rate.
          expect(model.inputUsdPerMillion).toBe(0)
          expect(model.outputUsdPerMillion).toBe(0)
          expect(model.notes, `${model.modelId} must document why it is zero`).toBeTruthy()
        } else if (model.freeModel) {
          expect(model.inputUsdPerMillion).toBe(0)
          expect(model.outputUsdPerMillion).toBe(0)
          expect(model.notes, `${model.modelId} must document why it is free`).toMatch(/free/i)
        } else if (model.pricingPending) {
          // A "coming soon" route with no published price. Zero is a neutral
          // placeholder, not a free-route claim — and the row must say where
          // the real price gets verified at launch.
          expect(model.inputUsdPerMillion).toBe(0)
          expect(model.outputUsdPerMillion).toBe(0)
          expect(model.notes, `${model.modelId} must document the pending price`).toMatch(
            /re-verify/i
          )
        } else {
          expect(model.inputUsdPerMillion).toBeGreaterThan(0)
          expect(model.outputUsdPerMillion).toBeGreaterThan(0)
        }
        expect(model.sourceUrl).toMatch(/^(https?:\/\/|local:\/\/)/)
        expect(model.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(Date.parse(model.lastVerified)).toBeGreaterThanOrEqual(Date.parse(RATE_TABLE_VERSION))
      }
    }
  })

  it('output rates are >= input rates (typical industry pattern)', () => {
    // This is a soft invariant — most providers charge more for
    // output tokens. The test would only fail if a baked-in rate
    // got entered upside-down.
    for (const table of Object.values(BAKED_IN_RATES)) {
      for (const model of table.models) {
        expect(model.outputUsdPerMillion).toBeGreaterThanOrEqual(model.inputUsdPerMillion)
      }
    }
  })

  it('cached-input rates (when present) are < input rates', () => {
    for (const table of Object.values(BAKED_IN_RATES)) {
      for (const model of table.models) {
        if (model.cachedInputUsdPerMillion !== undefined) {
          expect(model.cachedInputUsdPerMillion).toBeLessThan(model.inputUsdPerMillion)
        }
      }
    }
  })

  it('long-context tiers are complete and internally ordered', () => {
    for (const table of Object.values(BAKED_IN_RATES)) {
      for (const model of table.models) {
        const tier = [
          model.longContextThresholdTokens,
          model.longContextInputUsdPerMillion,
          model.longContextCachedInputUsdPerMillion,
          model.longContextOutputUsdPerMillion
        ]
        if (tier.every((value) => value === undefined)) continue

        expect(
          tier.every((value) => value !== undefined),
          model.modelId
        ).toBe(true)
        expect(Number.isInteger(model.longContextThresholdTokens), model.modelId).toBe(true)
        expect(model.longContextThresholdTokens, model.modelId).toBeGreaterThan(0)
        expect(model.longContextInputUsdPerMillion, model.modelId).toBeGreaterThan(0)
        expect(model.longContextCachedInputUsdPerMillion, model.modelId).toBeGreaterThan(0)
        expect(model.longContextOutputUsdPerMillion, model.modelId).toBeGreaterThanOrEqual(
          model.longContextInputUsdPerMillion!
        )
        expect(model.longContextCachedInputUsdPerMillion, model.modelId).toBeLessThan(
          model.longContextInputUsdPerMillion!
        )
      }
    }
  })

  it('has zero-cost local entries for curated Ollama tags', () => {
    expect(BAKED_IN_RATES.ollama.models.map((model) => model.modelId)).toEqual(
      expect.arrayContaining([
        'qwen3.5:2b',
        'gemma3:4b',
        'lfm2.5-thinking:1.2b',
        'granite4:3b',
        'nemotron-3-nano:4b',
        'ministral-3:3b',
        'deepseek-r1:1.5b',
        'qwen3.6:35b',
        'qwen3.8:27b-mlx',
        'qwen3.8-flash-next:125b-mlx',
        'ornith',
        'ornith:latest',
        'ornith:9b',
        'ornith:35b',
        'ornith-1.5:9b',
        'ornith-1.5:35b',
        'laguna-xs-2.1:q8_0',
        'minicpm-v4.5:8b',
        'granite4.1:3b',
        'granite4.1:30b',
        'granite4.2:3b',
        'granite4.2:8b',
        'granite4.2:30b',
        'tev1:0.8b',
        'tev1:4b',
        'nimble:9b',
        'clef-flash:9b',
        'clef:27b',
        'nemotron3:33b',
        'nemotron-3.5-lightning:30b-mlx',
        'qwen3.5:4b',
        'devstral-small-2:24b',
        'mistral-medium-3.5:128b',
        'ministral-3:14b',
        'muse-glimmer:30b-mlx',
        'llama3.1:8b',
        'deepseek-r1:8b',
        'rnj-1',
        'glm-4.7-flash:q4_K_M',
        'north-mini-code-1.0:q4_K_M',
        'llama3.2:3b'
      ])
    )
  })
})

describe('getCurrentProviderRates', () => {
  it('returns the baseline immediately (no probe required)', () => {
    const snapshot = getCurrentProviderRates()
    expect(snapshot.rateTableVersion).toBe(RATE_TABLE_VERSION)
    expect(snapshot.baseline).toBe(BAKED_IN_RATES)
  })

  it('does not require the probe to have run', () => {
    // If no probe has been triggered yet, `probe` is undefined.
    // Callers must treat baseline as authoritative regardless.
    const snapshot = getCurrentProviderRates()
    expect(snapshot.baseline.claude.models.length).toBeGreaterThan(0)
  })
})

describe('applyManualProviderRateOverrides', () => {
  it('applies valid manual overrides with an explicit confidence label', () => {
    const out = applyManualProviderRateOverrides(
      BAKED_IN_RATES,
      {
        overrides: [
          {
            provider: 'gemini',
            modelId: 'gemini-3-flash-preview',
            inputUsdPerMillion: 0.31,
            outputUsdPerMillion: 2.55,
            cachedInputUsdPerMillion: 0.08,
            sourceUrl: 'https://example.com/pricing',
            lastVerified: '2026-05-31',
            notes: 'checked by release owner'
          }
        ]
      },
      '2026-05-31T12:00:00.000Z'
    )

    expect(out.summary.applied).toEqual([{ provider: 'gemini', modelId: 'gemini-3-flash-preview' }])
    expect(out.summary.rejected).toEqual([])
    const model = out.baseline.gemini.models.find(
      (entry) => entry.modelId === 'gemini-3-flash-preview'
    )
    expect(model?.inputUsdPerMillion).toBe(0.31)
    expect(model?.outputUsdPerMillion).toBe(2.55)
    expect(model?.cachedInputUsdPerMillion).toBe(0.08)
    expect(model?.sourceUrl).toBe('https://example.com/pricing')
    expect(model?.confidence).toBe('manual-override')
    expect(model?.notes).toContain('Manual override:')

    const bakedModel = BAKED_IN_RATES.gemini.models.find(
      (entry) => entry.modelId === 'gemini-3-flash-preview'
    )
    expect(bakedModel?.inputUsdPerMillion).toBe(0.5)
    expect(bakedModel?.confidence).toBeUndefined()
  })

  it('rejects invalid manual rates without changing the baseline', () => {
    const out = applyManualProviderRateOverrides(
      BAKED_IN_RATES,
      [
        {
          provider: 'gemini',
          modelId: 'gemini-3-flash-preview',
          inputUsdPerMillion: 100_000,
          outputUsdPerMillion: 2.55
        },
        {
          provider: 'claude',
          modelId: 'claude-sonnet-4-6',
          inputUsdPerMillion: 3,
          outputUsdPerMillion: 2
        },
        {
          provider: 'kimi',
          modelId: 'kimi-k2.6',
          inputUsdPerMillion: 0.6,
          outputUsdPerMillion: 2.5,
          cachedInputUsdPerMillion: 9
        }
      ],
      '2026-05-31T12:00:00.000Z'
    )

    expect(out.summary.applied).toEqual([])
    expect(out.summary.rejected.map((entry) => entry.reason)).toEqual([
      'invalid-rate',
      'output-below-input',
      'invalid-cached-input-rate'
    ])
    expect(
      out.baseline.gemini.models.find((entry) => entry.modelId === 'gemini-3-flash-preview')
    ).toMatchObject({ inputUsdPerMillion: 0.5, outputUsdPerMillion: 3 })
  })
})

describe('shouldRefreshProviderRateProbe', () => {
  it('refreshes missing, malformed, or stale probes only', () => {
    const now = Date.parse('2026-05-31T12:00:00.000Z')

    expect(
      shouldRefreshProviderRateProbe(
        { rateTableVersion: RATE_TABLE_VERSION, baseline: BAKED_IN_RATES },
        now
      )
    ).toBe(true)
    expect(
      shouldRefreshProviderRateProbe(
        {
          rateTableVersion: RATE_TABLE_VERSION,
          baseline: BAKED_IN_RATES,
          probe: { runAt: 'not-a-date', results: {} as never }
        },
        now
      )
    ).toBe(true)
    expect(
      shouldRefreshProviderRateProbe(
        {
          rateTableVersion: RATE_TABLE_VERSION,
          baseline: BAKED_IN_RATES,
          probe: { runAt: '2026-05-30T12:00:00.000Z', results: {} as never }
        },
        now
      )
    ).toBe(false)
    expect(
      shouldRefreshProviderRateProbe(
        {
          rateTableVersion: RATE_TABLE_VERSION,
          baseline: BAKED_IN_RATES,
          probe: { runAt: '2026-05-20T12:00:00.000Z', results: {} as never }
        },
        now
      )
    ).toBe(true)
  })
})

describe('parsePersistedProviderRateProbe', () => {
  it('keeps explicit confidence labels and defaults old cache entries to baked-in', () => {
    const parsed = parsePersistedProviderRateProbe(
      JSON.stringify({
        runAt: '2026-05-31T12:00:00.000Z',
        results: {
          gemini: {
            provider: 'gemini',
            pricingUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
            fetchedAt: '2026-05-31T12:01:00.000Z',
            models: [
              {
                modelId: 'gemini-3-flash-preview',
                status: 'verified',
                baseline: {
                  inputUsdPerMillion: 0.31,
                  outputUsdPerMillion: 2.55,
                  confidence: 'manual-override'
                },
                matchedDollarStrings: ['$0.31 / 1M tokens']
              },
              {
                modelId: 'gemini-3.1-pro',
                status: 'not-verified',
                baseline: {
                  inputUsdPerMillion: 1.25,
                  outputUsdPerMillion: 10
                }
              }
            ]
          }
        }
      })
    )

    expect(parsed?.results.gemini.models[0]?.baseline.confidence).toBe('manual-override')
    expect(parsed?.results.gemini.models[1]?.baseline.confidence).toBe('baked-in')
  })

  it('preserves a complete long-context tier in persisted probe baselines', () => {
    const parsed = parsePersistedProviderRateProbe(
      JSON.stringify({
        runAt: '2026-08-12T12:00:00.000Z',
        results: {
          grok: {
            provider: 'grok',
            pricingUrl: 'https://docs.x.ai/developers/pricing',
            models: [
              {
                modelId: 'grok-4.6',
                status: 'verified',
                baseline: {
                  inputUsdPerMillion: 2,
                  outputUsdPerMillion: 6,
                  longContextThresholdTokens: 200_000,
                  longContextInputUsdPerMillion: 4,
                  longContextCachedInputUsdPerMillion: 1,
                  longContextOutputUsdPerMillion: 12,
                  confidence: 'baked-in'
                }
              }
            ]
          }
        }
      })
    )

    expect(parsed?.results.grok.models[0]?.baseline).toMatchObject({
      inputUsdPerMillion: 2,
      outputUsdPerMillion: 6,
      longContextThresholdTokens: 200_000,
      longContextInputUsdPerMillion: 4,
      longContextCachedInputUsdPerMillion: 1,
      longContextOutputUsdPerMillion: 12,
      confidence: 'baked-in'
    })
  })

  it('rejects incomplete persisted long-context rate metadata', () => {
    expect(
      parsePersistedProviderRateProbe(
        JSON.stringify({
          runAt: '2026-08-12T12:00:00.000Z',
          results: {
            grok: {
              provider: 'grok',
              pricingUrl: 'https://docs.x.ai/developers/pricing',
              models: [
                {
                  modelId: 'grok-4.6',
                  status: 'verified',
                  baseline: {
                    inputUsdPerMillion: 2,
                    outputUsdPerMillion: 6,
                    longContextThresholdTokens: 200_000,
                    longContextInputUsdPerMillion: 4
                  }
                }
              ]
            }
          }
        })
      )
    ).toBeNull()
  })

  it('rejects malformed persisted probe data instead of trusting bad scrape output', () => {
    expect(parsePersistedProviderRateProbe('{')).toBeNull()
    expect(
      parsePersistedProviderRateProbe(
        JSON.stringify({
          runAt: '2026-05-31T12:00:00.000Z',
          results: {
            gemini: {
              provider: 'gemini',
              pricingUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
              models: [
                {
                  modelId: 'gemini-3-flash-preview',
                  status: 'verified',
                  baseline: {
                    inputUsdPerMillion: 0,
                    outputUsdPerMillion: 2.55,
                    confidence: 'manual-override'
                  }
                }
              ]
            }
          }
        })
      )
    ).toBeNull()
    expect(
      parsePersistedProviderRateProbe(
        JSON.stringify({
          runAt: '2026-05-31T12:00:00.000Z',
          results: {
            gemini: {
              provider: 'gemini',
              pricingUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
              models: [
                {
                  modelId: 'gemini-3-flash-preview',
                  status: 'verified',
                  baseline: {
                    inputUsdPerMillion: 0.31,
                    outputUsdPerMillion: 2.55,
                    confidence: 'scraped'
                  }
                }
              ]
            }
          }
        })
      )
    ).toBeNull()
    expect(
      parsePersistedProviderRateProbe(
        JSON.stringify({
          runAt: '2026-05-31T12:00:00.000Z',
          results: {
            unknown: {
              provider: 'unknown',
              pricingUrl: '',
              models: []
            }
          }
        })
      )
    ).toBeNull()
  })
})
