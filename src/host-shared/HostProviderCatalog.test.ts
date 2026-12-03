import { describe, expect, it } from 'vitest'

import {
  hasHostProviderCatalogEntry,
  hostKimiManagedFallbackRows,
  hostProviderAuthFlows,
  hostProviderCatalogEntry,
  hostProviderCatalogIds,
  hostProviderKimiOffers,
  hostProviderMistralOffers,
  hostProviderOffers,
  hostProviderStatus,
  projectDevinOffersForPlan,
  projectHostProviderOfferCapabilities
} from './HostProviderCatalog'
import { PI_STATIC_MODELS } from './pi/PiModels'
import { isPiModelRetired } from '../shared/piModelLifecycle'

describe('derived reasoning offers', () => {
  const efforts = (providerId: string, modelId: string): string[] =>
    (hostProviderCatalogEntry(providerId)?.models ?? [])
      .find((offer) => offer.modelId === modelId)
      ?.reasoning.map((option) => option.reasoningId) ?? []

  it('offers native Mistral Off and Max thinking while retaining the legacy xhigh alias', () => {
    for (const modelId of [
      'mistral-medium-3.5',
      'glm-5-2',
      'mistral-large-4',
      'mistral-small-2603',
      'mistral-medium-latest'
    ]) {
      expect(efforts('mistral', modelId), modelId).toEqual([
        'off',
        'low',
        'medium',
        'high',
        'max',
        'xhigh'
      ])
    }
  })

  // This surface feeds the Host and the iOS remote picker, so drift from the
  // desktop tables was invisible to every desktop test. Both providers now
  // derive from the same resolvers the desktop uses.
  it('never offers Ollama an effort its daemon rejects', () => {
    const offered = new Set(
      (hostProviderCatalogEntry('ollama')?.models ?? []).flatMap((offer) =>
        offer.reasoning.map((option) => option.reasoningId)
      )
    )
    // `think` accepts high/medium/low/max, true, or false — never `xhigh`.
    expect(offered.has('xhigh')).toBe(false)
    expect([...offered].sort()).toEqual(['high', 'low', 'medium', 'off', 'on'])
  })

  it('offers no reasoning at all for models that cannot think', () => {
    for (const modelId of ['gemma3:4b', 'granite4:3b', 'granite4.1:30b', 'granite4.2:8b']) {
      expect(efforts('ollama', modelId), modelId).toEqual([])
    }
    for (const wireId of ['mistral/mistral-large-2512', 'mistral/ministral-8b-2512']) {
      expect(efforts('pi', wireId), wireId).toEqual([])
    }
  })

  it('keeps each Pi route on its own upstream ladder', () => {
    // The two DeepSeek routes split on Low: pi maps Pro's `low` to null but
    // Flash's to a real `low`, so the Host catalogue must not offer it on Pro.
    expect(efforts('pi', 'deepseek/deepseek-v4-pro')).toEqual(['off', 'high', 'max'])
    expect(efforts('pi', 'deepseek/deepseek-v4-flash')).toEqual(['off', 'low', 'high', 'max'])
    expect(efforts('pi', 'zai/glm-5.2')).toEqual(['off', 'high', 'max'])
    expect(efforts('pi', 'openrouter/z-ai/glm-5.2')).toEqual(['off', 'high', 'xhigh'])
    // GPT-OSS cannot be switched off on either host.
    expect(efforts('pi', 'groq/openai/gpt-oss-120b')).toEqual(['low', 'medium', 'high'])
    // Space Bunny Alpha's reasoning is mandatory on OpenRouter: five stops, no Off.
    expect(efforts('pi', 'openrouter/stealth/space-bunny-alpha')).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max'
    ])
    // The 2026-10 trio: no axis on Pareto 26.10 Preview, on/off on the others.
    expect(efforts('pi', 'openrouter/unbiased/pareto-26.10-preview')).toEqual([])
    expect(efforts('pi', 'openrouter/inclusionai/ling-3.1-flash')).toEqual(['off', 'high'])
    expect(efforts('pi', 'openrouter/apodex/apodex-1.1-mini:free')).toEqual(['off', 'high'])
  })

  it('gives GPT-OSS the level ladder Ollama documents for it', () => {
    expect(efforts('ollama', 'gpt-oss:20b')).toEqual(['low', 'medium', 'high'])
    expect(efforts('ollama', 'qwen3.5:9b')).toEqual(['off', 'on'])
  })
})

describe('HostProviderCatalog', () => {
  it('exposes entries for all ten live providers', () => {
    const ids = hostProviderCatalogIds()
    expect(ids).toEqual([
      'codex',
      'claude',
      'kimi',
      'cursor',
      'grok',
      'ollama',
      'pi',
      'mistral',
      'muse',
      'devin'
    ])
    for (const id of ids) {
      expect(hasHostProviderCatalogEntry(id)).toBe(true)
      const entry = hostProviderCatalogEntry(id)
      expect(entry).not.toBeNull()
      expect(entry!.providerId).toBe(id)
      expect(entry!.models.length).toBeGreaterThan(0)
      expect(entry!.postures.map((posture) => posture.label)).toEqual([
        'Plan',
        'Ask',
        'Accept Edits',
        'Full WS Access',
        'Full Access (YOLO)'
      ])
    }
  })

  it('rejects unknown providers without fabricating rows', () => {
    expect(hasHostProviderCatalogEntry('gemini')).toBe(false)
    expect(hostProviderCatalogEntry('gemini')).toBeNull()
    expect(hostProviderOffers('gemini', true)).toBeNull()
    expect(hostProviderStatus('gemini', true, true)).toBeNull()
    expect(hostProviderAuthFlows('gemini')).toEqual([])
  })

  it('does not catalog AntiGravity; standalone Host never fabricates that row', () => {
    expect(hasHostProviderCatalogEntry('antigravity')).toBe(false)
    expect(hostProviderCatalogEntry('antigravity')).toBeNull()
    expect(hostProviderOffers('antigravity', true)).toBeNull()
    expect(hostProviderStatus('antigravity', true, true)).toBeNull()
    expect(hostProviderAuthFlows('antigravity')).toEqual([])
    expect(hostProviderCatalogIds()).not.toContain('antigravity')
  })

  it('derives offers with deterministic revision and availability gating', () => {
    const muse = hostProviderOffers('muse', true)
    expect(muse).not.toBeNull()
    expect(muse!.providerId).toBe('muse')
    expect(typeof muse!.offerRevision).toBe('string')
    expect(muse!.offerRevision.length).toBe(64)
    expect(muse!.models[0].modelId).toBe('muse-wonder-1.0')
    expect(muse!.models[0].default).toBeUndefined()
    expect(muse!.models.find((model) => model.default === true)?.modelId).toBe('muse-spark-1.2')
    expect(muse!.models[0].available).toBe(true)
    expect(muse!.models[0].reasoning.map((reasoning) => reasoning.reasoningId)).toEqual([
      'minimal',
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultra'
    ])
    expect(muse!.postures.slice(0, 4).every((p) => p.available)).toBe(true)
    expect(muse!.postures[4]).toMatchObject({
      postureId: 'full_access',
      available: false,
      requiresExplicitConsent: true,
      ceiling: 'full_access'
    })

    const offline = hostProviderOffers('muse', false)
    expect(offline).not.toBeNull()
    expect(offline!.models[0].available).toBe(false)
    expect(offline!.models[0].reasoning.every((r) => !r.available)).toBe(true)
    expect(offline!.postures.every((p) => !p.available)).toBe(true)
  })

  it('flags the requested default model for each provider without fabricating availability', () => {
    expect(hostProviderCatalogEntry('codex')?.models.filter((model) => model.default)).toHaveLength(
      1
    )
    expect(hostProviderCatalogEntry('codex')?.models.find((model) => model.default)?.modelId).toBe(
      'gpt-6.1-sol'
    )
    expect(
      hostProviderCatalogEntry('claude')?.models.filter((model) => model.default)
    ).toHaveLength(1)
    expect(hostProviderCatalogEntry('claude')?.models.find((model) => model.default)?.modelId).toBe(
      'claude-opus-5-5'
    )
    expect(
      hostProviderCatalogEntry('mistral')?.models.find((model) => model.default)?.modelId
    ).toBe('mistral-medium-3.5')
    expect(hostProviderCatalogEntry('pi')?.models.find((model) => model.default)?.modelId).toBe(
      'deepseek/deepseek-v4-flash'
    )
  })

  it('offers Opus 5.5 as the leading, default Claude row on the full Claude ladder', () => {
    const claude = hostProviderCatalogEntry('claude')
    expect(claude?.models.map((model) => model.modelId).slice(0, 4)).toEqual([
      'claude-opus-5-5',
      'claude-opus-5',
      'claude-fable-5-2',
      'claude-fable-5-1'
    ])
    // Fable 5.2 (2026-11-09) leads the Fable rows; Fable 5.1 is Legacy.
    expect(claude?.models.find((model) => model.modelId === 'claude-fable-5-2')?.label).toBe(
      'Fable 5.2'
    )
    expect(claude?.models.find((model) => model.modelId === 'claude-fable-5-1')?.label).toBe(
      'Fable 5.1 Legacy'
    )
    const opus55 = claude?.models.find((model) => model.modelId === 'claude-opus-5-5')
    expect(opus55).toMatchObject({ label: 'Opus 5.5', available: true, default: true })
    expect(
      claude?.models.find((model) => model.modelId === 'claude-opus-5')?.default
    ).toBeUndefined()
    expect(opus55?.reasoning.map((entry) => entry.reasoningId)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultracode'
    ])
    expect(opus55?.reasoning.every((entry) => entry.available)).toBe(true)
  })

  it('offers Haiku 5.5 directly above Haiku 4.5 on the full Claude ladder without the default', () => {
    const claude = hostProviderCatalogEntry('claude')
    const ids = claude?.models.map((model) => model.modelId) ?? []
    expect(ids.indexOf('claude-haiku-5-5')).toBeGreaterThan(ids.indexOf('claude-sonnet-5'))
    expect(ids.indexOf('claude-haiku-5-5') + 1).toBe(ids.indexOf('claude-haiku-4-5'))
    const haiku55 = claude?.models.find((model) => model.modelId === 'claude-haiku-5-5')
    expect(haiku55).toMatchObject({ label: 'Haiku 5.5', available: true })
    expect(haiku55?.default).toBeUndefined()
    expect(haiku55?.reasoning.map((entry) => entry.reasoningId)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultracode'
    ])
    expect(haiku55?.reasoning.every((entry) => entry.available)).toBe(true)
    // Haiku 4.5 keeps its reduced Low..High ladder.
    expect(
      claude?.models
        .find((model) => model.modelId === 'claude-haiku-4-5')
        ?.reasoning.map((entry) => entry.reasoningId)
    ).toEqual(['low', 'medium', 'high'])
  })

  it('offers the GPT-6.2 pair, GPT-6.1 Sol (the default), Terra, GPT-6 Sol and Luna as the leading Codex rows on the standard ladder', () => {
    const codex = hostProviderCatalogEntry('codex')
    expect(codex?.models.map((model) => model.modelId).slice(0, 7)).toEqual([
      'gpt-6.2-astra',
      'gpt-6.2-sol',
      'gpt-6.1-sol',
      'gpt-6.1-terra',
      'gpt-6-sol',
      'gpt-6-luna',
      'gpt-5.6-sol'
    ])
    for (const [modelId, label] of [
      ['gpt-6.1-sol', 'GPT-6.1-Sol'],
      ['gpt-6.1-terra', 'GPT-6.1 Terra'],
      ['gpt-6-sol', 'GPT-6-Sol'],
      ['gpt-6-luna', 'GPT-6-Luna']
    ] as const) {
      const row = codex?.models.find((model) => model.modelId === modelId)
      expect(row).toMatchObject({ label, available: true })
      expect(row?.default).toBe(modelId === 'gpt-6.1-sol' ? true : undefined)
      expect(row?.reasoning.map((entry) => entry.reasoningId)).toEqual([
        'low',
        'medium',
        'high',
        'xhigh'
      ])
      expect(row?.reasoning.every((entry) => entry.available)).toBe(true)
    }
    expect(codex?.models.find((model) => model.default)?.modelId).toBe('gpt-6.1-sol')
    expect(
      codex?.models.find((model) => model.modelId === 'gpt-5.6-terra')?.default
    ).toBeUndefined()
  })

  it('offers Full Access only for transports with an exact verified mapping', () => {
    for (const providerId of hostProviderCatalogIds()) {
      const withoutAuthority = hostProviderCatalogEntry(providerId)?.postures.find(
        (posture) => posture.postureId === 'full_access'
      )
      expect(withoutAuthority?.available).toBe(false)
      const fullAccess = hostProviderCatalogEntry(providerId, {
        fullAccessConsentAuthority: true
      })?.postures.find((posture) => posture.postureId === 'full_access')
      expect(fullAccess).toMatchObject({
        label: 'Full Access (YOLO)',
        requiresExplicitConsent: true,
        ceiling: 'full_access',
        available: providerId === 'codex' || providerId === 'claude'
      })
    }
  })

  it('overlays consent capability onto the exact dynamic offer and revision', () => {
    const base = hostProviderOffers('codex', true)!
    const dynamic = {
      ...base,
      offerRevision: 'dynamic-runtime-revision',
      models: [
        ...base.models,
        { modelId: 'runtime-model', label: 'Runtime model', available: true, reasoning: [] }
      ]
    }
    const disabled = projectHostProviderOfferCapabilities(dynamic)
    expect(disabled.offerRevision).toBe('dynamic-runtime-revision')
    expect(disabled.models).toEqual(dynamic.models)
    expect(
      disabled.postures.find((posture) => posture.postureId === 'full_access')?.available
    ).toBe(false)

    const enabled = projectHostProviderOfferCapabilities(dynamic, {
      fullAccessConsentAuthority: true
    })
    expect(enabled.models).toEqual(dynamic.models)
    expect(enabled.postures.filter((posture) => posture.postureId !== 'full_access')).toEqual(
      dynamic.postures.filter((posture) => posture.postureId !== 'full_access')
    )
    expect(enabled.offerRevision).not.toBe(dynamic.offerRevision)
    expect(enabled.postures.find((posture) => posture.postureId === 'full_access')).toMatchObject({
      available: true,
      ceiling: 'full_access'
    })
  })

  it('matches HostNodeMuseCatalog for Muse', () => {
    const entry = hostProviderCatalogEntry('muse')
    expect(entry).not.toBeNull()
    expect(
      entry!.models.map(({ modelId, label, default: isDefault }) => ({
        modelId,
        label,
        isDefault: Boolean(isDefault)
      }))
    ).toEqual([
      { modelId: 'muse-wonder-1.0', label: 'Muse Wonder 1.0', isDefault: false },
      { modelId: 'muse-wonder-full-1.0', label: 'Muse Wonder Full 1.0', isDefault: false },
      { modelId: 'muse-spark-1.3', label: 'Muse Spark 1.3', isDefault: false },
      {
        modelId: 'muse-spark-1.3-contributor',
        label: 'Muse Contributor Spark 1.3',
        isDefault: false
      },
      { modelId: 'muse-spark-1.2', label: 'Muse Spark 1.2', isDefault: true },
      {
        modelId: 'muse-spark-1.2-contributor',
        label: 'Muse Contributor Spark 1.2',
        isDefault: false
      }
    ])
    expect(entry!.models[0]?.detail).toBeUndefined()
    expect(entry!.models[1]?.detail).toBeUndefined()
    expect(entry!.models[2]?.detail).toBeUndefined()
    expect(entry!.models[3]?.detail).toMatch(/content.*product improvement/i)
    expect(entry!.models[4]?.detail).toBeUndefined()
    expect(entry!.models[5]?.detail).toMatch(/content.*product improvement/i)
    for (const model of entry!.models.slice(0, 3)) {
      expect(model.reasoning.map((r) => r.reasoningId)).toEqual([
        'minimal',
        'low',
        'medium',
        'high',
        'xhigh',
        'max',
        'ultra'
      ])
    }
    for (const model of entry!.models.slice(3)) {
      expect(model.reasoning.map((r) => r.reasoningId)).toEqual([
        'minimal',
        'low',
        'medium',
        'high',
        'xhigh',
        'ultra'
      ])
    }
  })

  it('offers every laddered route the full effort ladder, Highspeed alone fixed', () => {
    const entry = hostProviderCatalogEntry('kimi')
    expect(entry).not.toBeNull()
    expect(entry!.models.map((model) => model.modelId)).toEqual([
      'kimi-k2.8-preview',
      'kimi-k2.7-code-highspeed',
      'kimi-k3.1-pro'
    ])
    expect(entry!.models.map((model) => model.label)).toEqual([
      'K2.8 Preview',
      'K2.7 Code Highspeed',
      'K3.1 Pro'
    ])
    // Highspeed stayed on K2.7 and is the one managed route with no axis.
    expect(
      entry!.models.find((model) => model.modelId === 'kimi-k2.7-code-highspeed')?.reasoning
    ).toEqual([{ reasoningId: 'on', label: 'On', available: true }])
    // K2.8 took K3's axis when it replaced K2.7 on the standard route, and
    // K3.1 Pro keeps it after replacing both K3 routes.
    for (const modelId of ['kimi-k2.8-preview', 'kimi-k3.1-pro']) {
      expect(entry!.models.find((model) => model.modelId === modelId)?.reasoning).toEqual([
        { reasoningId: 'low', label: 'Low', available: true },
        { reasoningId: 'high', label: 'High', available: true },
        { reasoningId: 'max', label: 'Max', available: true }
      ])
    }
  })

  it('keeps the static Kimi picker when managed discovery is unavailable', () => {
    const fallback = hostProviderOffers('kimi', true)
    const gated = hostProviderKimiOffers(true, null)
    expect(gated).toEqual(fallback)
    expect(hostKimiManagedFallbackRows().map((row) => row.id)).toEqual([
      'kimi-k2.8-preview',
      'kimi-k2.7-code-highspeed',
      'kimi-k3.1-pro'
    ])
    // Upstream defaults, not a shared guess: K2.8 defaults to Max, K3.1 Pro to
    // High, and Highspeed has only its fixed On.
    expect(
      Object.fromEntries(
        hostKimiManagedFallbackRows().map((row) => [row.id, row.defaultReasoningEffort])
      )
    ).toEqual({
      'kimi-k2.8-preview': 'max',
      'kimi-k2.7-code-highspeed': 'on',
      'kimi-k3.1-pro': 'high'
    })
  })

  it('no longer offers either retired K3 route on the Host', () => {
    const offered = hostProviderOffers('kimi', true)?.models.map((model) => model.modelId)
    expect(offered).not.toContain('kimi-k3')
    expect(offered).not.toContain('kimi-k3-256k')
  })

  it('gates Host Kimi offers to verified managed rows without remapping aliases', () => {
    const gated = hostProviderKimiOffers(true, [
      {
        id: 'kimi-k3.1-pro',
        label: 'K3.1 Pro',
        description: 'K3.1 Pro route - Low, High, or Max thinking',
        supportedReasoningEfforts: [
          { reasoningEffort: 'low' },
          { reasoningEffort: 'max' },
          { reasoningEffort: 'invented' }
        ]
      },
      {
        id: 'kimi-k2.8-preview',
        label: 'K2.8 Preview',
        disabled: true
      }
    ])
    expect(gated?.models.map((model) => model.modelId)).toEqual(['kimi-k3.1-pro'])
    expect(gated?.models[0]).toMatchObject({
      label: 'K3.1 Pro',
      default: true,
      reasoning: [
        { reasoningId: 'low', label: 'Low', available: true },
        { reasoningId: 'max', label: 'Max', available: true }
      ]
    })
    expect(gated?.models.some((model) => model.modelId === 'kimi-k2.8-preview')).toBe(false)
    expect(gated?.offerRevision).not.toBe(hostProviderOffers('kimi', true)?.offerRevision)
  })

  it('adds the Vibe-plan row for Large 4 only when the user config carries the alias', () => {
    const withRow = hostProviderMistralOffers(true, ['mistral-large-4'])!
    const ids = withRow.models.map((model) => model.modelId)
    expect(ids.indexOf('mistral-large-4-hosted')).toBe(ids.indexOf('mistral-large-4') + 1)
    expect(withRow.models.some((model) => model.modelId === 'mistral-large-4-hosted')).toBe(true)
    expect(
      withRow.models
        .find((model) => model.modelId === 'mistral-large-4-hosted')
        ?.reasoning.map((entry) => entry.reasoningId)
    ).toEqual(expect.arrayContaining(['off', 'low', 'medium', 'high', 'max']))

    const withoutRow = hostProviderMistralOffers(true, ['mistral-medium-3.5'])
    expect(withoutRow?.models.some((model) => model.modelId === 'mistral-large-4-hosted')).toBe(
      false
    )
    expect(withoutRow?.offerRevision).toBe(hostProviderOffers('mistral', true)?.offerRevision)

    const discoveryDown = hostProviderMistralOffers(true, null)
    expect(discoveryDown?.models.some((model) => model.modelId === 'mistral-large-4-hosted')).toBe(
      false
    )
  })

  it('does not change Grok, Mistral, Codex, Claude, or Cursor offers', () => {
    for (const providerId of ['grok', 'mistral', 'codex', 'claude', 'cursor']) {
      const offers = hostProviderOffers(providerId, true)
      expect(offers?.providerId).toBe(providerId)
      expect(offers?.models.length).toBeGreaterThan(0)
      expect(offers?.models.every((model) => model.available)).toBe(true)
    }
  })

  it('advertises Grok interactive login plus env-key alternative', () => {
    const flows = hostProviderAuthFlows('grok')
    expect(flows).toEqual([
      {
        flowId: 'grok:login',
        kind: 'manual',
        label: 'Sign in',
        available: true,
        detail:
          'Interactive `grok login`, or set XAI_API_KEY / GROK_API_KEY in the Host environment.'
      }
    ])
  })

  it('keeps Pi env-only with no begin-able manual flow', () => {
    expect(hostProviderAuthFlows('pi')).toEqual([])
  })

  it('keeps Ollama daemon-only with no begin-able manual flow', () => {
    expect(hostProviderAuthFlows('ollama')).toEqual([])
    expect(hostProviderCatalogEntry('ollama')?.authFlows).toEqual([])
  })

  it('offers the newest curated local Ollama families', () => {
    expect(hostProviderCatalogEntry('ollama')?.models.map((model) => model.modelId)).toEqual(
      expect.arrayContaining([
        'mistral-medium-3.5:128b',
        'qwen3.8-flash-next:125b-mlx',
        'granite4.2:3b',
        'granite4.2:8b',
        'granite4.2:30b',
        'tev1:0.8b',
        'tev1:4b',
        'nimble:9b',
        'clef-flash:9b',
        'clef:27b'
      ])
    )
  })

  it('marks providers with manual login flows', () => {
    for (const id of ['codex', 'claude', 'kimi', 'cursor', 'grok', 'mistral', 'muse', 'devin']) {
      const flows = hostProviderAuthFlows(id)
      expect(flows.length).toBe(1)
      expect(flows[0].kind).toBe('manual')
      expect(flows[0].flowId).toBe(`${id}:login`)
      expect(flows[0].available).toBe(true)
    }
  })

  it('every Pi offer id is upstream-qualified (<upstream>/<model>)', () => {
    const offers = hostProviderOffers('pi', true)
    expect(offers).not.toBeNull()
    expect(offers!.models.length).toBeGreaterThan(0)
    for (const model of offers!.models) {
      expect(model.modelId).toMatch(/^[a-z0-9-]+\//)
    }
  })

  it('derives the complete active Pi offer catalog from the shared static authority', () => {
    const offers = hostProviderOffers('pi', true)
    const activeStaticIds = PI_STATIC_MODELS.filter((model) => !isPiModelRetired(model.wireId)).map(
      (model) => model.wireId
    )

    expect(offers?.models.map((model) => model.modelId)).toEqual(activeStaticIds)
    expect(offers?.models.map((model) => model.modelId)).toEqual(
      expect.arrayContaining([
        'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free',
        'openrouter/cohere/north-mini-code:free',
        'openrouter/minimax/minimax-m3:free',
        'openrouter/thinkingmachines/inkling:free',
        'openrouter/thinkingmachines/inkling-small:free'
      ])
    )
  })

  it('does not include retired Ox Alpha in the current Pi offer catalog', () => {
    const offers = hostProviderOffers('pi', true)
    expect(offers).not.toBeNull()
    expect(offers!.models.map((model) => model.modelId)).not.toContain(
      'openrouter/stealth/ox-alpha'
    )
    expect(offers!.models.map((model) => model.modelId)).toEqual(
      expect.arrayContaining(['openrouter/z-ai/glm-5.2', 'openrouter/poolside/laguna-s-2.1'])
    )
  })
})

describe('Devin subscription-plan offer gate', () => {
  const devinOffers = () => {
    const offers = hostProviderOffers('devin', true)
    expect(offers).not.toBeNull()
    return offers!
  }

  it('offers a free plan the one family it can dispatch, on a fresh revision', () => {
    const base = devinOffers()
    expect(base.models.length).toBeGreaterThan(1)

    const gated = projectDevinOffersForPlan(base, { freePlan: true })
    expect(gated.models.map((model) => model.modelId)).toEqual(['swe-1-6-slow'])
    // The survivor is still the default row, so a free seat has a selection.
    expect(gated.models[0]?.default).toBe(true)
    expect(gated.models[0]?.available).toBe(true)
    // A client caching by revision must not keep serving the full catalogue.
    expect(gated.offerRevision).not.toBe(base.offerRevision)
    // Narrowing models is not narrowing postures.
    expect(gated.postures).toEqual(base.postures)
  })

  it('leaves the catalogue alone unless a free plan was positively observed', () => {
    const base = devinOffers()
    // Unknown plan (unreadable state DB, a non-macOS Host, a signed-out CLI),
    // an explicitly paid plan, and no access record at all are all ungated.
    expect(projectDevinOffersForPlan(base, { freePlan: undefined })).toBe(base)
    expect(projectDevinOffersForPlan(base, { freePlan: false })).toBe(base)
    expect(projectDevinOffersForPlan(base, null)).toBe(base)
    expect(projectDevinOffersForPlan(base)).toBe(base)
  })

  it('never narrows another provider that happens to be passed through it', () => {
    // Devin's own rows under a foreign provider id. Passing a genuinely
    // unrelated catalogue would prove nothing: nothing in it can match the free
    // family, so the empty-result fail-open would return it whole even if the
    // provider-id guard were gone.
    const foreign = { ...devinOffers(), providerId: 'kimi' }
    expect(projectDevinOffersForPlan(foreign, { freePlan: true })).toBe(foreign)
  })

  it('keeps the full catalogue rather than offering nothing when no row survives', () => {
    // Fail-open: a catalogue that no longer carries the free family must not
    // present Devin as a provider with no models at all.
    const base = devinOffers()
    const withoutFreeFamily = {
      ...base,
      models: base.models.filter((model) => model.modelId !== 'swe-1-6-slow')
    }
    expect(projectDevinOffersForPlan(withoutFreeFamily, { freePlan: true })).toBe(withoutFreeFamily)
  })
})

describe('providers that cannot honour an editing posture say so', () => {
  const postures = (providerId: string) => hostProviderCatalogEntry(providerId)?.postures ?? []
  const posture = (providerId: string, postureId: string) =>
    postures(providerId).find((entry) => entry.postureId === postureId)

  it('withholds Pi editing tiers, because a Host Pi run is read-only by construction', () => {
    // Advertising an editing tier a provider pins to writeCapable:false is the
    // Host lying about itself: the user picks it, asks for a change, and gets
    // only a failure.
    expect(posture('pi', 'default')?.available).toBe(false)
    expect(posture('pi', 'workspace_write')?.available).toBe(false)
    expect(posture('pi', 'default')?.detail).toContain('read-only by construction')
  })

  it('keeps Pi read tiers available, because those genuinely work', () => {
    // Withholding everything would be its own dishonesty — Pi runs fine
    // read-only, and a provider with no usable tier is effectively hidden.
    expect(posture('pi', 'plan')?.available).toBe(true)
    expect(posture('pi', 'read_only')?.available).toBe(true)
  })

  it('withholds every Cursor tier, because no Cursor run can start at all', () => {
    expect(postures('cursor').every((entry) => !entry.available)).toBe(true)
    expect(posture('cursor', 'plan')?.detail).toContain('not supported yet')
  })

  it('still lists both providers — disclose, never hide', () => {
    // A missing provider reads as a missing feature and generates a bug
    // report; a withheld tier with a reason is an informed choice.
    expect(hasHostProviderCatalogEntry('pi')).toBe(true)
    expect(hasHostProviderCatalogEntry('cursor')).toBe(true)
    expect(postures('pi').length).toBeGreaterThan(0)
    expect(postures('cursor').length).toBeGreaterThan(0)
  })

  it('gives every withheld tier a reason rather than a bare refusal', () => {
    for (const providerId of ['pi', 'cursor']) {
      for (const entry of postures(providerId)) {
        if (!entry.available) expect(entry.detail ?? '').not.toBe('')
      }
    }
  })

  it('satisfies the exact predicate the TUI read-only disclosure derives from', () => {
    // The TUI marks a provider read-only when NO available posture has a
    // ceiling above `read` (tuiProviderWriteDisclosure). Stated here without
    // importing the TUI, so the coupling is explicit and this file fails if the
    // catalogue ever stops carrying the evidence that disclosure depends on.
    const canEdit = (providerId: string) =>
      postures(providerId).some((entry) => entry.available && entry.ceiling !== 'read')

    expect(canEdit('pi')).toBe(false)
    expect(canEdit('cursor')).toBe(false)
    expect(canEdit('claude')).toBe(true)
    expect(canEdit('codex')).toBe(true)
  })

  it('leaves a write-capable provider untouched', () => {
    expect(posture('claude', 'default')?.available).toBe(true)
    expect(posture('claude', 'workspace_write')?.available).toBe(true)
    expect(posture('claude', 'default')?.detail).toBeUndefined()
  })
})
