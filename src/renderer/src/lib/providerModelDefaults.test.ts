import { describe, expect, it } from 'vitest'
import { resolveOllamaReasoningSupport } from '../../../shared/ollamaReasoning'
import {
  CODEX_DEFAULT_MODELS,
  CODEX_DEFAULT_MODEL,
  CLAUDE_DEFAULT_MODELS,
  resolveClaudeDefaultReasoningEffort,
  resolveClaudeReasoningEfforts,
  GEMINI_DEFAULT_MODELS,
  GROK_DEFAULT_MODELS,
  KIMI_DEFAULT_MODELS,
  CURSOR_DEFAULT_MODELS,
  OLLAMA_DEFAULT_MODELS,
  MISTRAL_DEFAULT_MODELS,
  MUSE_DEFAULT_MODELS,
  isClaudeModelId
} from './providerModelDefaults'

describe('UltraTask fallback capability metadata', () => {
  it('marks every curated concrete row explicitly and leaves custom ids unknown', () => {
    const catalogs = [
      CODEX_DEFAULT_MODELS,
      CLAUDE_DEFAULT_MODELS,
      GEMINI_DEFAULT_MODELS,
      GROK_DEFAULT_MODELS,
      KIMI_DEFAULT_MODELS,
      CURSOR_DEFAULT_MODELS,
      MISTRAL_DEFAULT_MODELS,
      MUSE_DEFAULT_MODELS,
      OLLAMA_DEFAULT_MODELS
    ]
    for (const model of catalogs.flat()) {
      if (model.id === 'custom') {
        expect(model.ultraTaskSupported).toBeUndefined()
      } else if (model.id === 'claude-haiku-4-5') {
        expect(model.ultraTaskSupported).toBe(false)
      } else {
        expect(model.ultraTaskSupported, model.id).toBe(true)
      }
    }
  })
})

describe('Codex provider model defaults', () => {
  it('offers Light/low reasoning on every fallback Codex model row', () => {
    for (const model of CODEX_DEFAULT_MODELS) {
      expect(model.supportedReasoningEfforts?.map((option) => option.reasoningEffort)).toContain(
        'low'
      )
    }
  })

  it('offers the full ladder in the provider/model/reasoning popover fallback', () => {
    const flagship = CODEX_DEFAULT_MODELS.find((model) => model.id === 'gpt-5.5')
    expect(flagship?.supportedReasoningEfforts?.map((option) => option.reasoningEffort)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh'
    ])
  })

  it('keeps the user-retired Codex rows out of the pre-IPC fallback', () => {
    // This list is what the picker renders BEFORE the live model/list lands,
    // so a retired row surviving here flashes a model the user cannot run.
    expect(CODEX_DEFAULT_MODELS.length).toBeGreaterThan(0)
    for (const modelId of ['gpt-5.4', 'gpt-5.4-mini', 'gpt-5.3-codex-spark']) {
      expect(CODEX_DEFAULT_MODELS.find((model) => model.id === modelId)).toBeUndefined()
    }
    expect(CODEX_DEFAULT_MODELS.find((model) => model.id === 'gpt-5.5')).toBeDefined()
  })

  it('exposes GPT-5.6 rows with official GA metadata (tiers, names, defaults)', () => {
    // Official (2026-07-09): hyphenated names; Sol defaults LOW; max on all
    // three; ultra('ultracode') on Sol + Terra only.
    const byId = new Map(CODEX_DEFAULT_MODELS.map((model) => [model.id, model]))
    expect(byId.get('gpt-5.6-sol')).toMatchObject({
      label: 'GPT-5.6-Sol',
      defaultReasoningEffort: 'low'
    })
    expect(
      byId.get('gpt-5.6-sol')?.supportedReasoningEfforts?.map((option) => option.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])
    expect(byId.get('gpt-5.6-terra')).toMatchObject({
      label: 'GPT-5.6-Terra',
      defaultReasoningEffort: 'medium'
    })
    expect(
      byId.get('gpt-5.6-terra')?.supportedReasoningEfforts?.map((option) => option.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])
    expect(byId.get('gpt-5.6-luna')).toMatchObject({
      label: 'GPT-5.6-Luna',
      defaultReasoningEffort: 'medium'
    })
    expect(
      byId.get('gpt-5.6-luna')?.supportedReasoningEfforts?.map((option) => option.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
  })

  it('leads the picker with the GPT-6.2 pair, Astra, GPT-6.1 Sol and Terra, GPT-6 Sol and Luna, then the GPT-5.6 trio, with 6.1 Sol the default', () => {
    const ids = CODEX_DEFAULT_MODELS.map((model) => model.id)
    // The GPT-6.2 pair leads from 2026-11-17; Astra (2026-09-03), GPT-6.1 Sol
    // and Terra then GPT-6 Sol and Luna (2026-09-22) follow it, above the
    // 5.6 trio in Sol → Terra → Luna order.
    expect(ids.slice(0, 10)).toEqual([
      'gpt-6.2-astra',
      'gpt-6.2-sol',
      'gpt-6-astra',
      'gpt-6.1-sol',
      'gpt-6.1-terra',
      'gpt-6-sol',
      'gpt-6-luna',
      'gpt-5.6-sol',
      'gpt-5.6-terra',
      'gpt-5.6-luna'
    ])
    expect(ids.indexOf('gpt-6-astra')).toBeLessThan(ids.indexOf('gpt-5.5'))
    expect(ids.indexOf('gpt-5.6-sol')).toBeLessThan(ids.indexOf('gpt-5.5'))
    // The default must NOT follow the reorder to position 0 — it is 6.1 Sol.
    expect(CODEX_DEFAULT_MODEL).toBe('gpt-6.1-sol')
  })

  it('offers the GPT-6.2 pair with a Light default and Fast mode', () => {
    const byId = new Map(CODEX_DEFAULT_MODELS.map((model) => [model.id, model]))
    expect(byId.get('gpt-6.2-astra')).toMatchObject({
      label: 'GPT-6.2-Astra',
      defaultReasoningEffort: 'low',
      additionalSpeedTiers: ['fast']
    })
    expect(
      byId.get('gpt-6.2-astra')?.supportedReasoningEfforts?.map((o) => o.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])
    expect(byId.get('gpt-6.2-sol')).toMatchObject({
      label: 'GPT-6.2-Sol',
      defaultReasoningEffort: 'low',
      additionalSpeedTiers: ['fast']
    })
    expect(
      byId.get('gpt-6.2-sol')?.supportedReasoningEfforts?.map((o) => o.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
  })

  it('offers Astra the full low..ultracode ladder in the pre-IPC fallback', () => {
    const byId = new Map(CODEX_DEFAULT_MODELS.map((model) => [model.id, model]))
    expect(
      byId.get('gpt-6-astra')?.supportedReasoningEfforts?.map((o) => o.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])
    expect(byId.get('gpt-6-astra')?.defaultReasoningEffort).toBe('low')
  })

  it.each([
    ['gpt-6.1-sol', 'GPT-6.1-Sol', 'Near-Astra performance for complex work at a lower cost.'],
    [
      'gpt-6.1-terra',
      'GPT-6.1 Terra',
      'Fast, efficient model for visual reasoning, computer use and writing.'
    ],
    ['gpt-6-sol', 'GPT-6-Sol', 'Built to power complex coding and agentic workflows.'],
    ['gpt-6-luna', 'GPT-6-Luna', 'Our most efficient model for focused, high-volume tasks.']
  ])(
    'offers %s the documented low..max ladder with a Medium default and Fast mode',
    (id, label, description) => {
      const byId = new Map(CODEX_DEFAULT_MODELS.map((model) => [model.id, model]))
      expect(byId.get(id)).toMatchObject({ label, description, defaultReasoningEffort: 'medium' })
      // The official model pages document none..max and no `ultra`, so the
      // internal `ultracode` tier is withheld until the live catalog lists it.
      expect(byId.get(id)?.supportedReasoningEfforts?.map((o) => o.reasoningEffort)).toEqual([
        'low',
        'medium',
        'high',
        'xhigh',
        'max'
      ])
      expect(byId.get(id)?.additionalSpeedTiers).toContain('fast')
      expect(byId.get(id)).not.toMatchObject({ isDefault: true })
    }
  )

  it('keeps active GPT-5.4 fallbacks without a retirement warning', () => {
    const byId = new Map(CODEX_DEFAULT_MODELS.map((model) => [model.id, model]))
    expect(byId.get('gpt-5.4')?.retiresAt).toBeUndefined()
    expect(byId.get('gpt-5.4-mini')?.retiresAt).toBeUndefined()
  })
})

describe('Cursor provider model defaults', () => {
  it('prefixes resold Grok rows so they cannot be confused with Grok-provider rows', () => {
    // Resold Cursor rows carry the host prefix in a flat picker scan. Chips
    // remain short because the composer formatter resolves them by model id.
    expect(CURSOR_DEFAULT_MODELS.find((model) => model.id === 'grok-4.6')).toMatchObject({
      label: 'Cursor Grok 4.6',
      description: 'First-party Cursor model pool - 256K context',
      supportedReasoningEfforts: [
        { reasoningEffort: 'low' },
        { reasoningEffort: 'medium' },
        { reasoningEffort: 'high' },
        { reasoningEffort: 'xhigh' }
      ],
      defaultReasoningEffort: 'high',
      additionalSpeedTiers: ['fast']
    })
    // Cursor retired the Grok 4.5 family upstream; offering it would fail the
    // run outright ("Cannot use this model", exit 1).
    expect(CURSOR_DEFAULT_MODELS.find((model) => model.id === 'grok-4.5')).toBeUndefined()
  })
})

describe('Claude provider model defaults', () => {
  it('exposes Sonnet 5 and Fable 5 as real rows while keeping Mythos out of the picker', () => {
    const ids = CLAUDE_DEFAULT_MODELS.map((model) => model.id)
    expect(ids).not.toContain('default')
    expect(ids).toContain('claude-fable-5-2')
    expect(ids).toContain('claude-fable-5-1')
    expect(ids).toContain('claude-fable-5')
    expect(ids).not.toContain('claude-mythos-5')
    expect(ids).not.toContain('claude-fable-5-1m')
    expect(ids).toContain('claude-sonnet-5')
    expect(ids).toContain('claude-sonnet-4-6')
    expect(ids).not.toContain('preview:anthropic:claude-sonnet-5')
    expect(ids).not.toContain('preview:anthropic:claude-fable-5')
    expect(ids).not.toContain('preview:anthropic:claude-mythos-5')
  })

  it('uses Opus 5.5 as the concrete Claude fallback model', () => {
    expect(
      CLAUDE_DEFAULT_MODELS.filter((model) => model.isDefault).map((model) => model.id)
    ).toEqual(['claude-opus-5-5'])
    expect(
      CLAUDE_DEFAULT_MODELS.find((model) => model.id === 'claude-haiku-4-5')?.ultraTaskSupported
    ).toBe(false)
  })

  it('accepts returned Fable / Mythos selections while rejecting preview placeholders', () => {
    expect(isClaudeModelId('default')).toBe(false)
    expect(isClaudeModelId('cli-default')).toBe(false)
    expect(isClaudeModelId('fable')).toBe(true)
    expect(isClaudeModelId('mythos')).toBe(true)
    expect(isClaudeModelId('claude-sonnet-5')).toBe(true)
    expect(isClaudeModelId('claude-fable-5-2')).toBe(true)
    expect(isClaudeModelId('claude-fable-5-1')).toBe(true)
    expect(isClaudeModelId('claude-fable-5')).toBe(true)
    expect(isClaudeModelId('claude-fable-5-1m')).toBe(true)
    expect(isClaudeModelId('claude-mythos-5')).toBe(true)
    expect(isClaudeModelId('preview:anthropic:claude-sonnet-5')).toBe(false)
    expect(isClaudeModelId('preview:anthropic:claude-fable-5')).toBe(false)
    expect(isClaudeModelId('preview:anthropic:claude-mythos-5')).toBe(false)
    expect(isClaudeModelId('claude-opus-4-8')).toBe(true)
    expect(isClaudeModelId('claude-opus-5')).toBe(true)
    expect(isClaudeModelId('claude-opus-5-5')).toBe(true)
    expect(isClaudeModelId('claude-sonnet-5-5')).toBe(true)
    expect(isClaudeModelId('claude-haiku-5-5')).toBe(true)
  })

  it('exposes only 1M Opus defaults while keeping Sonnet as the default model', () => {
    const ids = CLAUDE_DEFAULT_MODELS.map((model) => model.id)
    // Opus 5 is 1M by default, so its base id IS the 1M row (no -1m variant).
    expect(ids).toContain('claude-opus-5')
    expect(ids).not.toContain('claude-opus-5-1m')
    expect(ids).toContain('claude-opus-5-5')
    expect(ids).not.toContain('claude-opus-4-8')
    expect(ids).not.toContain('claude-opus-4-7')
    expect(ids).not.toContain('claude-opus-4-6')
    expect(ids).toContain('claude-opus-4-8-1m')
    expect(ids).toContain('claude-opus-4-7-1m')
    expect(ids).toContain('claude-fable-5')
    expect(ids).not.toContain('claude-mythos-5')
  })

  it('offers Fast mode on supported Opus rows and Fable 5.2, but not Fable 5 or 5.1', () => {
    const byId = new Map(CLAUDE_DEFAULT_MODELS.map((model) => [model.id, model]))
    expect(byId.get('claude-opus-5-5')?.additionalSpeedTiers).toContain('fast')
    expect(byId.get('claude-opus-5')?.additionalSpeedTiers).toContain('fast')
    expect(byId.get('claude-opus-4-8-1m')?.additionalSpeedTiers).toContain('fast')
    expect(byId.get('claude-opus-4-7-1m')?.additionalSpeedTiers).toContain('fast')
    // Fable 5.2 (2026-11-09) is the first Fable with a paid Fast tier.
    expect(byId.get('claude-fable-5-2')?.additionalSpeedTiers).toContain('fast')
    expect(byId.get('claude-fable-5')?.additionalSpeedTiers ?? []).not.toContain('fast')
    expect(byId.get('claude-fable-5-1')?.additionalSpeedTiers ?? []).not.toContain('fast')
    expect(byId.get('claude-sonnet-5-5')?.additionalSpeedTiers ?? []).not.toContain('fast')
  })

  it('offers Sonnet 5.5 on the full ladder with a High default without taking the default', () => {
    const byId = new Map(CLAUDE_DEFAULT_MODELS.map((model) => [model.id, model]))
    expect(byId.get('claude-sonnet-5-5')).toMatchObject({
      label: 'Sonnet 5.5',
      description: '1M context window — adaptive thinking',
      defaultReasoningEffort: 'high'
    })
    expect(byId.get('claude-sonnet-5-5')).not.toMatchObject({ isDefault: true })
    expect(
      (byId.get('claude-sonnet-5-5')?.supportedReasoningEfforts ?? [])
        .filter((option: { reasoningEffort: string; disabled?: boolean }) => !option.disabled)
        .map((option) => option.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])
  })

  it('offers Haiku 5.5 above Haiku 4.5 on the full ladder with a Medium default and no Fast tier', () => {
    const byId = new Map(CLAUDE_DEFAULT_MODELS.map((model) => [model.id, model]))
    const ids = CLAUDE_DEFAULT_MODELS.map((model) => model.id)
    expect(ids.indexOf('claude-haiku-5-5') + 1).toBe(ids.indexOf('claude-haiku-4-5'))
    expect(byId.get('claude-haiku-5-5')).toMatchObject({
      label: 'Haiku 5.5',
      description: '1M context window — adaptive thinking',
      defaultReasoningEffort: 'medium',
      ultraTaskSupported: true
    })
    expect(byId.get('claude-haiku-5-5')).not.toMatchObject({ isDefault: true })
    expect(byId.get('claude-haiku-5-5')?.additionalSpeedTiers ?? []).not.toContain('fast')
    expect(
      (byId.get('claude-haiku-5-5')?.supportedReasoningEfforts ?? [])
        .filter((option: { reasoningEffort: string; disabled?: boolean }) => !option.disabled)
        .map((option) => option.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])
    expect(resolveClaudeDefaultReasoningEffort(byId.get('claude-haiku-5-5'))).toBe('medium')
  })

  it('offers Opus 5.5 as the leading Claude row on the full Opus ladder with a Medium default', () => {
    const byId = new Map(CLAUDE_DEFAULT_MODELS.map((model) => [model.id, model]))
    expect(CLAUDE_DEFAULT_MODELS[0]?.id).toBe('claude-opus-5-5')
    expect(byId.get('claude-opus-5-5')).toMatchObject({
      label: 'Opus 5.5',
      description: '1M context window — adaptive thinking',
      defaultReasoningEffort: 'medium'
    })
    expect(byId.get('claude-opus-5-5')).toMatchObject({ isDefault: true })
    expect(
      (byId.get('claude-opus-5-5')?.supportedReasoningEfforts ?? [])
        .filter((option: { reasoningEffort: string; disabled?: boolean }) => !option.disabled)
        .map((option) => option.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])
  })

  it('offers Fable 5.2 as the current Fable row and relabels Fable 5.1 as Legacy', () => {
    const byId = new Map(CLAUDE_DEFAULT_MODELS.map((model) => [model.id, model]))
    expect(byId.get('claude-fable-5-2')).toMatchObject({
      label: 'Fable 5.2',
      defaultReasoningEffort: 'high'
    })
    expect(byId.get('claude-fable-5-1')).toMatchObject({ label: 'Fable 5.1 Legacy' })
    expect(byId.get('claude-fable-5')).toMatchObject({
      label: 'Fable 5 Legacy',
      description: '1M context window — legacy Fable'
    })
    expect(CLAUDE_DEFAULT_MODELS.map((model) => model.id)).toEqual([
      'claude-opus-5-5',
      'claude-opus-5',
      'claude-fable-5-2',
      'claude-fable-5-1',
      'claude-sonnet-5-5',
      'claude-sonnet-5',
      'claude-fable-5',
      'claude-sonnet-4-6',
      'claude-opus-4-8-1m',
      'claude-opus-4-7-1m',
      'claude-haiku-5-5',
      'claude-haiku-4-5'
    ])
  })

  it('resolves family-specific Claude reasoning defaults', () => {
    const byId = new Map(CLAUDE_DEFAULT_MODELS.map((model) => [model.id, model]))
    const sonnet5Reasoning = resolveClaudeReasoningEfforts(byId.get('claude-sonnet-5'))
    const legacySonnetReasoning = resolveClaudeReasoningEfforts(byId.get('claude-sonnet-4-6'))
    const opusReasoning = resolveClaudeReasoningEfforts(byId.get('claude-opus-4-8-1m'))
    const fableReasoning = resolveClaudeReasoningEfforts(byId.get('claude-fable-5'))
    const haikuReasoning = resolveClaudeReasoningEfforts(byId.get('claude-haiku-4-5'))
    // Sonnet 5 shares the full Opus ladder with every effort enabled; legacy
    // Sonnet 4.6 still caps xhigh/ultracode.
    expect(sonnet5Reasoning.map((option) => option.reasoningEffort)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultracode'
    ])
    expect(sonnet5Reasoning.filter((option) => option.disabled)).toEqual([])
    expect(
      legacySonnetReasoning
        .filter((option) => option.disabled)
        .map((option) => option.reasoningEffort)
    ).toEqual(['xhigh', 'ultracode'])
    expect(opusReasoning.map((option) => option.reasoningEffort)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultracode'
    ])
    expect(opusReasoning.every((option) => !option.disabled)).toBe(true)
    expect(fableReasoning.every((option) => !option.disabled)).toBe(true)
    expect(haikuReasoning.map((option) => option.reasoningEffort)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'ultracode'
    ])
    expect(haikuReasoning.every((option) => option.disabled)).toBe(true)
    expect(resolveClaudeDefaultReasoningEffort(byId.get('claude-haiku-4-5'))).toBe('')
  })
})

describe('Ollama provider model defaults', () => {
  it('includes the optional curated local model tags without changing the default', () => {
    expect(OLLAMA_DEFAULT_MODELS[0].id).toBe('qwen3:4b-instruct')
    expect(OLLAMA_DEFAULT_MODELS.map((model) => model.id)).toEqual([
      'qwen3:4b-instruct',
      'qwen3.5:2b',
      'qwen3.5:4b',
      'qwen3.5:9b',
      'qwen3.6:35b',
      'qwen3.8:27b-mlx',
      'qwen3.8-flash-next:125b-mlx',
      'gemma3:4b',
      'gemma4:12b',
      'gemma4:31b-mlx',
      'ornith:9b',
      'ornith:35b',
      'ornith-1.5:9b',
      'ornith-1.5:35b',
      'laguna-xs-2.1:q8_0',
      'gpt-oss:20b',
      'lfm2.5-thinking:1.2b',
      'lfm2.5:8b',
      'minicpm-v4.5:8b',
      'granite4:3b',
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
      'nemotron-3-nano:4b',
      'nemotron3:33b',
      'nemotron-3.5-lightning:30b-mlx',
      'devstral-small-2:24b',
      'mistral-medium-3.5:128b',
      'ministral-3:3b',
      'ministral-3:14b',
      'muse-glimmer:30b-mlx',
      'llama3.1:8b',
      'deepseek-r1:1.5b',
      'deepseek-r1:8b',
      'rnj-1',
      'glm-4.7-flash:q4_K_M',
      'north-mini-code-1.0:q4_K_M',
      'llama3.2:3b',
      'custom'
    ])
  })

  it('classifies every curated Ollama row without an unknown reasoning state', () => {
    const classifications = OLLAMA_DEFAULT_MODELS.filter((model) => model.id !== 'custom').map(
      (model) => [model.id, resolveOllamaReasoningSupport({ modelId: model.id }).kind] as const
    )
    expect(classifications.filter(([, kind]) => kind === 'toggle')).toHaveLength(21)
    expect(classifications.filter(([, kind]) => kind === 'levels')).toEqual([
      ['gpt-oss:20b', 'levels'],
      ['mistral-medium-3.5:128b', 'levels']
    ])
    expect(classifications.filter(([, kind]) => kind === 'unsupported')).toHaveLength(22)
    // The invariant that actually matters: an `unknown` row renders as
    // "Reasoning is not configurable for this model", so a curated row must
    // never land there.
    expect(classifications.filter(([, kind]) => kind === 'unknown')).toEqual([])
  })
})

describe('Grok provider model defaults', () => {
  it('uses Grok 4.7 as the default with a Fast pair, retaining 4.6 and 4.5', () => {
    expect(GROK_DEFAULT_MODELS[0]).toMatchObject({
      id: 'grok-4.7',
      label: 'Grok 4.7',
      description: '500K context - low/medium/high/extra-high reasoning',
      isDefault: true
    })
    expect(
      GROK_DEFAULT_MODELS[0].supportedReasoningEfforts?.map((option) => option.reasoningEffort)
    ).toEqual(['low', 'medium', 'high', 'xhigh'])
    // grok-composer-2.5-fast retired 2026-09-18. This renderer list is what
    // the composer picker renders, so it must match main's exactly —
    // providerFallthroughGuards compares the two.
    expect(GROK_DEFAULT_MODELS.map((model) => model.id)).toEqual([
      'grok-4.7',
      'grok-4.7-fast',
      'grok-4.6',
      'grok-4.5'
    ])
    expect(GROK_DEFAULT_MODELS[1]).toMatchObject({
      id: 'grok-4.7-fast',
      label: 'Grok 4.7 Fast'
    })
    expect(GROK_DEFAULT_MODELS[3]).toMatchObject({
      id: 'grok-4.5',
      label: 'Grok 4.5 Fast'
    })
    expect(GROK_DEFAULT_MODELS[3].supportedReasoningEfforts?.length).toBeGreaterThan(0)
  })
})

describe('provider model picker sentinels', () => {
  it('keeps K2.8 Preview as the default row with Highspeed and K3.1 Pro after it', () => {
    // K3.1 Pro replaced both K3 routes on 2026-10-27 (user decision).
    expect(KIMI_DEFAULT_MODELS.map((model) => model.id)).toEqual([
      'kimi-k2.8-preview',
      'kimi-k2.7-code-highspeed',
      'kimi-k3.1-pro'
    ])
    // The standard `kimi-for-coding` route is K2.8 Preview since 2026-09-11 and
    // carries the same Low/High/Max axis as K3, defaulting to Max.
    expect(KIMI_DEFAULT_MODELS[0]).toMatchObject({
      id: 'kimi-k2.8-preview',
      label: 'K2.8 Preview',
      isDefault: true,
      supportedReasoningEfforts: [
        { reasoningEffort: 'low' },
        { reasoningEffort: 'high' },
        { reasoningEffort: 'max' }
      ],
      defaultReasoningEffort: 'max'
    })
    // Highspeed is its own row now, not K2.8's Fast tier: it stayed on K2.7 and
    // has always-on thinking with no effort axis.
    expect(KIMI_DEFAULT_MODELS[1]).toMatchObject({
      id: 'kimi-k2.7-code-highspeed',
      label: 'K2.7 Code Highspeed',
      supportedReasoningEfforts: [{ reasoningEffort: 'on' }],
      defaultReasoningEffort: 'on'
    })
    // No Kimi row carries a Fast/Highspeed speed tier any more — Highspeed is a
    // row, so a toggle here would silently re-route the row the picker shows.
    expect(KIMI_DEFAULT_MODELS.length).toBeGreaterThan(0)
    for (const model of KIMI_DEFAULT_MODELS as unknown as readonly Record<string, unknown>[]) {
      expect(model.additionalSpeedTiers).toBeUndefined()
    }
    // K3.1 Pro is not the default and keeps K3's effort choices.
    const k31Pro = KIMI_DEFAULT_MODELS.find((model) => model.id === 'kimi-k3.1-pro')
    expect(k31Pro?.label).toBe('K3.1 Pro')
    expect(k31Pro?.defaultReasoningEffort).toBe('max')
    expect(k31Pro?.supportedReasoningEfforts?.map((option) => option.reasoningEffort)).toEqual([
      'low',
      'high',
      'max'
    ])
    expect(k31Pro?.isDefault).toBeUndefined()
  })

  it('does not expose Default or CLI Default as selectable model rows', () => {
    const catalogs = [
      CODEX_DEFAULT_MODELS,
      CLAUDE_DEFAULT_MODELS,
      GEMINI_DEFAULT_MODELS,
      KIMI_DEFAULT_MODELS,
      GROK_DEFAULT_MODELS,
      CURSOR_DEFAULT_MODELS,
      OLLAMA_DEFAULT_MODELS
    ]
    for (const models of catalogs) {
      expect(models.map((model) => model.id)).not.toEqual(
        expect.arrayContaining(['default', 'cli-default'])
      )
      expect(models.map((model) => model.label)).not.toEqual(
        expect.arrayContaining(['Default', 'CLI Default'])
      )
    }
  })
})
