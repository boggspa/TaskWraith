import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PI_MODEL_LABELS, PI_UPSTREAM_BRANDS } from '../../../shared/piBrandTable'
import {
  CombinedModelPicker,
  CombinedModelPickerConfirmButton,
  CombinedModelPickerProviderTab,
  buildLadderModel,
  buildOllamaProviderGroups,
  buildProviderTabSections,
  clampedLadderIndex,
  emptyProviderModelsLabel,
  flattenProviderTabEntries,
  getCombinedModelPickerResetSignature,
  modelPickerHueClass,
  resolveActiveProviderTab,
  resolveCombinedModelPickerEnterAction,
  resolveCombinedModelPickerResetState,
  resolveCombinedPickerPosition,
  runCombinedModelPickerConfirmAction,
  shouldScrollHighlightedRowIntoView,
  stepProviderTab
} from './CombinedModelPicker'
import type { ProviderId } from '../../../main/store/types'
import { OLLAMA_CLOUD_MODEL_CLASSIFIER_LABEL, OllamaCloudIcon } from './icons/OllamaCloudIcon'
import { ModelApiKeyIndicator } from './ModelApiKeyIndicator'
import { API_KEY_MODEL_INDICATOR_LABEL } from '../../../shared/apiKeyModelIndicator'
import { mergeOllamaModelCatalog } from '../lib/ollamaModelCatalog'
import {
  getEnsembleModelDefaults,
  getEnsembleReasoningOptions,
  resolveEnsembleParticipantSettings
} from '../lib/ensembleProviderDefaults'

describe('CombinedModelPicker', () => {
  it('keeps Astra Persistent and UltraTask on distinct selectable stops', () => {
    const options = getEnsembleReasoningOptions('codex', 'gpt-6.3-astra')
    const ladder = buildLadderModel('codex', [
      ...options,
      { value: 'ultraTask', label: 'UltraTask' }
    ])
    expect(ladder.enabledIndices).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(ladder.maxIndex).toBe(8)
    expect(ladder.valueByIndex[7]).toBe('persistent')
    expect(ladder.labelByIndex[7]).toBe('Persistent')
    expect(clampedLadderIndex('codex', 'ultraTask', ladder)).toBe(8)
  })

  it.each([
    ['cerebras/qwen-3.8-27b', 'Qwen 3.8 27B (Cerebras)', ['off', 'low', 'medium', 'high'], 'high']
  ] as const)(
    'offers %s in composer and participant pickers with Cerebras identity',
    (modelId, label, efforts, defaultEffort) => {
      const modelOptions = getEnsembleModelDefaults('pi').modelOptions
      expect(modelOptions).toContainEqual(expect.objectContaining({ id: modelId, label }))
      const reasoningOptions = getEnsembleReasoningOptions('pi', modelId)
      expect(reasoningOptions.map((option) => option.value)).toEqual(efforts)
      expect(resolveEnsembleParticipantSettings({ provider: 'pi', model: modelId })).toMatchObject({
        model: modelId,
        reasoningEffort: defaultEffort
      })

      for (const addParticipant of [false, true]) {
        const html = renderToStaticMarkup(
          <CombinedModelPicker
            provider="pi"
            composerStyle="default"
            modelOptions={modelOptions}
            providerGroups={[{ provider: 'pi', label: 'Pi', modelOptions }]}
            selectedModelId={modelId}
            onSelectModel={() => undefined}
            onSelectProviderModel={() => undefined}
            reasoningOptions={reasoningOptions}
            selectedReasoning={defaultEffort}
            onSelectReasoning={() => undefined}
            confirmAction={
              addParticipant ? { label: 'Add participant', onConfirm: () => undefined } : undefined
            }
          />
        )
        expect(html).toContain(label)
        expect(html).toContain('data-provider-hue="cerebras"')
        expect(html).toContain('data-provider-logo="cerebras"')
        expect(html).toContain('--chip-accent:var(--provider-cerebras-color, var(--accent))')
        expect(html).toContain(`data-selected-reasoning="${defaultEffort}"`)
      }
    }
  )

  it('uses shared compact primary chrome for confirmation actions', () => {
    const html = renderToStaticMarkup(
      <CombinedModelPickerConfirmButton
        action={{ label: 'Add participant', onConfirm: () => undefined }}
      />
    )

    expect(html).toContain(
      'class="segmented-control-action segmented-control-action--compact composer-combined-picker-confirm"'
    )
    expect(html).not.toContain('segmented-control-action--primary')
    expect(html).toContain('>Add participant</button>')

    const css = readFileSync(
      new URL('../assets/css/08-theme-picker-overrides.css', import.meta.url),
      'utf8'
    )
    const confirmLayoutRule = css.match(/\.composer-combined-picker-confirm\s*\{([^}]*)\}/)?.[1]
    expect(confirmLayoutRule).toBeDefined()
    expect(confirmLayoutRule).toContain('--segmented-action-foreground: var(--accent)')
    expect(confirmLayoutRule).toContain('var(--accent) 38%')
    expect(confirmLayoutRule).toContain('var(--accent) 10%')
    expect(confirmLayoutRule).toContain('var(--accent) 18%')
    expect(confirmLayoutRule).not.toMatch(/(?:^|\n)\s*(?:background|border|padding|min-height)\s*:/)
  })

  it('keeps Add open while Done is the Return-key action that closes', () => {
    const events: string[] = []
    const addAction = {
      label: 'Add',
      keepOpen: true,
      onConfirm: () => events.push('add')
    }
    const doneAction = {
      label: 'Done',
      submitOnEnter: true,
      onConfirm: () => events.push('done')
    }

    expect(resolveCombinedModelPickerEnterAction(undefined, [addAction, doneAction])).toBe(
      doneAction
    )
    expect(runCombinedModelPickerConfirmAction(addAction, false, () => events.push('close'))).toBe(
      true
    )
    expect(events).toEqual(['add'])
    expect(runCombinedModelPickerConfirmAction(doneAction, false, () => events.push('close'))).toBe(
      true
    )
    expect(events).toEqual(['add', 'done', 'close'])
  })

  // Model labels no longer spell out their lane ("Gemini API: 2.5 Flash-Lite"
  // truncated to noise in a narrow picker), so this glyph is the only remaining
  // signal that a row bills per token.
  //
  // The picker's own rows are unreachable here: the popover mounts only behind
  // internal `open` state AND a measured anchor position, so renderToStaticMarkup
  // yields the trigger alone. Hence the mark lives in ModelApiKeyIndicator and is
  // covered directly; which rows receive it is covered by the predicate's own
  // suite in shared/apiKeyModelIndicator.test.ts.
  describe('API-key indicator', () => {
    it('renders the mark with its class hook and billing tooltip', () => {
      const html = renderToStaticMarkup(<ModelApiKeyIndicator />)

      expect(html).toContain('class="composer-combined-picker-api-indicator"')
      expect(html).toContain(`title="${API_KEY_MODEL_INDICATOR_LABEL}"`)
      expect(html).toContain(`aria-label="${API_KEY_MODEL_INDICATOR_LABEL}"`)
      expect(html).toContain('class="api-key-required-icon"')
      // Inherits row colour like the Fast bolt rather than hard-coding a fill.
      expect(html).toContain('stroke="currentColor"')
      expect(html).not.toMatch(/stroke="#|fill="#/)
    })

    // A wide, short glyph: forcing the Fast bolt's preserveAspectRatio="none"
    // would squash the circular key bow into an ellipse and read as a bug.
    it('scales proportionally, unlike the deliberately warped Fast bolt', () => {
      const html = renderToStaticMarkup(<ModelApiKeyIndicator />)
      expect(html).not.toContain('preserveAspectRatio="none"')
    })

    it('keeps the artwork identical to the shipped design asset', () => {
      const asset = readFileSync(
        new URL('../../../../design-assets/api-key-required/api-key-required.svg', import.meta.url),
        'utf8'
      )
      const html = renderToStaticMarkup(<ModelApiKeyIndicator />)
      const assetPaths = [...asset.matchAll(/ d="([^"]+)"/g)].map((match) => match[1])
      expect(assetPaths.length).toBeGreaterThan(0)
      for (const path of assetPaths) {
        expect(html).toContain(path)
      }
      // The bow is a circle element, not a path — check it survived the trace.
      expect(html).toContain('cx="17.5"')
    })

    it('keeps the glyph styled in lockstep with the Fast bolt', () => {
      const css = readFileSync(
        new URL('../assets/css/08-theme-picker-overrides.css', import.meta.url),
        'utf8'
      )
      expect(css).toContain('.composer-combined-picker-api-indicator {')
      expect(css).toContain('.api-key-required-icon {')
      // Both marks must brighten on the selected/highlighted row, or the API
      // glyph would visibly fade out exactly where the Fast bolt lights up.
      for (const state of ['is-selected', 'is-highlighted']) {
        expect(css).toContain(
          `.composer-combined-picker-row.${state} .composer-combined-picker-api-indicator`
        )
      }
    })
  })

  it('exposes Ultracode reasoning hooks for Claude composer styling', () => {
    const html = renderToStaticMarkup(
      <CombinedModelPicker
        provider="claude"
        composerStyle="claude"
        modelOptions={[{ id: 'claude-opus-4-8-1m', label: 'Claude Opus 4.8 1M' }]}
        selectedModelId="claude-opus-4-8-1m"
        onSelectModel={() => undefined}
        reasoningOptions={[{ value: 'ultracode', label: 'Ultracode' }]}
        selectedReasoning="ultracode"
        onSelectReasoning={() => undefined}
        claudeReasoningEffort="ultracode"
      />
    )

    expect(html).toContain('data-provider="claude"')
    expect(html).toContain('data-selected-reasoning="ultracode"')
    expect(html).toContain('Opus 4.8 1M')
    expect(html).toContain('Ultracode')
  })

  it('does not surface stale Fast state for Fable 5', () => {
    const renderPicker = (selectedModelId: string) =>
      renderToStaticMarkup(
        <CombinedModelPicker
          provider="claude"
          composerStyle="claude"
          modelOptions={[
            { id: 'claude-opus-4-8-1m', label: 'Claude Opus 4.8 1M' },
            { id: 'claude-fable-5', label: 'Claude Fable 5' }
          ]}
          selectedModelId={selectedModelId}
          onSelectModel={() => undefined}
          reasoningOptions={[{ value: 'medium', label: 'Medium' }]}
          selectedReasoning="medium"
          onSelectReasoning={() => undefined}
          fastModeCapableModelIds={new Set(['claude-opus-4-8-1m'])}
          fastModeEnabled
          onToggleFastMode={() => undefined}
        />
      )

    expect(renderPicker('claude-fable-5')).toContain('data-fast-mode-active="false"')
    expect(renderPicker('claude-opus-4-8-1m')).toContain('data-fast-mode-active="true"')
  })

  it('places provider identity between the Fast glyph and model label', () => {
    const html = renderToStaticMarkup(
      <CombinedModelPicker
        provider="codex"
        composerStyle="default"
        modelOptions={[{ id: 'gpt-5.5', label: 'GPT-5.5' }]}
        providerGroups={[
          {
            provider: 'codex',
            label: 'Codex',
            modelOptions: [{ id: 'gpt-5.5', label: 'GPT-5.5' }],
            fastModeCapableModelIds: new Set(['gpt-5.5'])
          }
        ]}
        selectedModelId="gpt-5.5"
        onSelectModel={() => undefined}
        onSelectProviderModel={() => undefined}
        reasoningOptions={[{ value: 'medium', label: 'Medium' }]}
        selectedReasoning="medium"
        onSelectReasoning={() => undefined}
        fastModeCapableModelIds={new Set(['gpt-5.5'])}
        fastModeEnabled
        onToggleFastMode={() => undefined}
      />
    )

    const fastIndex = html.indexOf('composer-combined-picker-trigger-fast-bolt')
    const providerIndex = html.indexOf('composer-combined-picker-trigger-provider')
    const modelIndex = html.indexOf('composer-combined-picker-trigger-primary')
    expect(fastIndex).toBeGreaterThan(-1)
    expect(providerIndex).toBeGreaterThan(fastIndex)
    expect(modelIndex).toBeGreaterThan(providerIndex)
    expect(html).toContain('sidebar-provider-icon provider-brand-logo-icon provider-codex')
    expect(html).toContain('data-provider-logo="codex"')
    expect(html).toContain('<img class="provider-brand-logo-image')
    expect(html).not.toContain('provider-glyph-codex')
    expect(html).toContain('>Codex<')
  })

  it('uses the Ollama spoof hue while surfacing its selected reasoning value', () => {
    const model = { id: 'qwen3.5:9b', label: 'Qwen 3.5 (9B Param)' }
    const html = renderToStaticMarkup(
      <CombinedModelPicker
        provider="ollama"
        composerStyle="default"
        modelOptions={[model]}
        providerGroups={[{ provider: 'ollama', label: 'Ollama', modelOptions: [model] }]}
        selectedModelId={model.id}
        onSelectModel={() => undefined}
        onSelectProviderModel={() => undefined}
        reasoningOptions={[
          { value: 'off', label: 'Off' },
          { value: 'on', label: 'On' }
        ]}
        selectedReasoning="on"
        onSelectReasoning={() => undefined}
      />
    )

    expect(html).toContain('data-provider="ollama"')
    expect(html).toContain('data-provider-hue="alibaba"')
    expect(html).toContain('--chip-accent:var(--provider-alibaba-color, var(--accent))')
    expect(html).toContain('data-selected-reasoning="on"')
    expect(html).toContain('Thinking')
    expect(html).toContain('>Alibaba<')
    expect(html).toContain('data-provider-logo="ollama"')
    expect(html).toContain('<img class="provider-brand-logo-image')
    expect(html).not.toContain('provider-glyph-ollama')
    // The spoof hue remains on the surrounding chip; official artwork is not tinted.
    expect(html).not.toContain('--provider-accent:')
  })

  it('separates Ollama Cloud models from local upstream-brand groups', () => {
    const groups = buildOllamaProviderGroups([
      { id: 'glm-5.3-flash:cloud', label: 'GLM 5.3 Flash' },
      { id: 'glm-5.2:cloud', label: 'GLM 5.2' },
      { id: 'qwen3.5:cloud', label: 'Qwen 3.5' },
      { id: 'qwen3.5:9b', label: 'Qwen 3.5 (9B Param)' },
      { id: 'granite4.1:3b', label: 'Granite 4.1 (3B Param)' }
    ])

    expect(groups[0]).toMatchObject({
      id: 'ollama-cloud',
      label: 'Ollama Cloud',
      providerClass: 'ollama',
      isCloud: true
    })
    expect(groups[0]?.models.map((model) => model.id)).toEqual([
      'glm-5.3-flash:cloud',
      'glm-5.2:cloud',
      'qwen3.5:cloud'
    ])
    expect(
      groups
        .slice(1)
        .flatMap((group) => group.models)
        .map((model) => model.id)
    ).toEqual(['qwen3.5:9b', 'granite4.1:3b'])
    expect(modelPickerHueClass('ollama', 'glm-5.3-flash:cloud', 'GLM 5.3 Flash')).toBe('zai')
    expect(modelPickerHueClass('ollama', 'glm-5.2:cloud', 'GLM 5.2')).toBe('zai')
    expect(modelPickerHueClass('ollama', 'minimax-m3:cloud', 'MiniMax M3')).toBe('minimax')
    expect(modelPickerHueClass('ollama', 'kimi-k3:cloud', 'Kimi K3')).toBe('kimi')
  })

  it('renders a current-color SVG classifier for Ollama Cloud', () => {
    const html = renderToStaticMarkup(<OllamaCloudIcon />)

    expect(html).toContain(`aria-label="${OLLAMA_CLOUD_MODEL_CLASSIFIER_LABEL}"`)
    expect(html).toContain(`<title>${OLLAMA_CLOUD_MODEL_CLASSIFIER_LABEL}</title>`)
    expect(html).toContain('stroke="currentColor"')
    expect(html).not.toMatch(/stroke="#|fill="#/)
  })

  it('brands a selected Cloud model by its upstream, keeping the glyph as the source classifier', () => {
    const catalogModel = mergeOllamaModelCatalog([
      { id: 'minimax-m3:cloud', label: 'minimax-m3' }
    ]).find((option) => option.id === 'minimax-m3:cloud')!
    expect(catalogModel.label).toBe('M3')
    const model = { id: catalogModel.id, label: catalogModel.label! }
    const html = renderToStaticMarkup(
      <CombinedModelPicker
        provider="ollama"
        composerStyle="default"
        modelOptions={[model]}
        selectedModelId={model.id}
        onSelectModel={() => undefined}
        reasoningOptions={[]}
        selectedReasoning=""
        onSelectReasoning={() => undefined}
      />
    )

    // The seat is still `ollama`, but the trigger names the upstream brand, the
    // same spoof every other surface (seat changes, close-outs, transcript
    // headers, the TUI projection) has always applied to cloud rows.
    expect(html).toContain('composer-combined-picker-trigger-provider-label">MiniMax</span>')
    expect(html).not.toContain('composer-combined-picker-trigger-provider-label">Ollama Cloud<')
    // And the label must not repeat the brand: 'MiniMax M3' would read
    // 'MiniMax MiniMax M3' once the two sit side by side.
    expect(html).toContain('composer-combined-picker-trigger-primary">M3</span>')
    // Cloud-ness is carried by the glyph beside the label, not by naming the seat.
    expect(html).toContain('composer-combined-picker-trigger-cloud-indicator')
    expect(html).toContain('aria-label="Ollama Cloud model"')
    expect(html).toContain('data-provider-hue="minimax"')
    expect(html).toContain('--chip-accent:var(--provider-minimax-color, var(--accent))')
  })

  it('derives the AntiGravity reasoning hue hook from the concrete model id', () => {
    const model = { id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash' }
    const html = renderToStaticMarkup(
      <CombinedModelPicker
        provider="antigravity"
        composerStyle="gemini"
        modelOptions={[model]}
        selectedModelId={model.id}
        onSelectModel={() => undefined}
        reasoningOptions={[]}
        selectedReasoning=""
        onSelectReasoning={() => undefined}
      />
    )

    // The effort is part of the agy wire id, so it remains accurate even
    // while the picker has no separate slider selection during a refresh.
    expect(html).toContain('data-provider="antigravity"')
    expect(html).toContain('data-provider-hue="antigravity"')
    expect(html).toContain('--chip-accent:var(--provider-antigravity-color, var(--accent))')
    expect(html).toContain('data-selected-reasoning="high"')
    expect(html).toContain('composer-combined-picker-trigger-suffix">High</span>')
  })

  it('uses each Pi upstream hue and the Cerebras logo override', () => {
    for (const [upstream, brand] of Object.entries(PI_UPSTREAM_BRANDS)) {
      // Every catalogued OpenRouter route is claimed by a per-vendor override —
      // `openrouter/stealth` was the last one without, until Union Alpha took
      // that namespace on 2026-09-16 — so a startsWith search returns a model
      // belonging to a DIFFERENT brand. The bare `openrouter` brand is now
      // reachable only through a namespace no override claims.
      const id =
        upstream === 'openrouter'
          ? 'openrouter/unclaimed-lab/some-model'
          : Object.keys(PI_MODEL_LABELS).find((model) => model.startsWith(`${upstream}/`))
      expect(id, `missing representative Pi model for ${upstream}`).toBeTruthy()
      const model = { id: id!, label: PI_MODEL_LABELS[id!] ?? 'Some Model' }
      const html = renderToStaticMarkup(
        <CombinedModelPicker
          provider="pi"
          composerStyle="default"
          modelOptions={[model]}
          providerGroups={[{ provider: 'pi', label: 'Pi', modelOptions: [model] }]}
          selectedModelId={model.id}
          onSelectModel={() => undefined}
          onSelectProviderModel={() => undefined}
          reasoningOptions={[]}
          selectedReasoning=""
          onSelectReasoning={() => undefined}
        />
      )

      expect(modelPickerHueClass('pi', model.id, model.label)).toBe(brand.hueClass)
      expect(html).toContain('data-provider="pi"')
      expect(html).toContain(`data-provider-hue="${brand.hueClass}"`)
      expect(html).toContain(`--chip-accent:var(--provider-${brand.hueClass}-color, var(--accent))`)
      expect(html).toContain(`data-provider-logo="${upstream === 'cerebras' ? 'cerebras' : 'pi'}"`)
    }
  })

  it.each([
    {
      id: 'openrouter/cohere/north-mini-code:free',
      label: 'North Mini Code',
      brand: 'Cohere',
      hueClass: 'cohere'
    },
    {
      // Disambiguated the way the (Groq)/(Cerebras) rows are: the direct
      // MiniMax lane also offers M3, and the two rows sit in one flat list.
      id: 'openrouter/minimax/minimax-m3:free',
      label: 'M3 (OpenRouter)',
      brand: 'MiniMax',
      hueClass: 'minimax'
    },
    {
      id: 'openrouter/thinkingmachines/inkling:free',
      label: 'Inkling',
      brand: 'Thinking Machines',
      hueClass: 'thinkingmachines'
    },
    {
      id: 'openrouter/thinkingmachines/inkling-small:free',
      label: 'Inkling Small',
      brand: 'Thinking Machines',
      hueClass: 'thinkingmachines'
    },
    {
      // GA Mercury reuses the Inception override the Preview row minted.
      id: 'openrouter/inception/mercury-2.5',
      label: 'Mercury 2.5',
      brand: 'Inception',
      hueClass: 'inception'
    },
    {
      id: 'openrouter/nex-agi/nex-n2.5-mini:free',
      label: 'Nex-N2.5-Mini',
      brand: 'Nex AGI',
      hueClass: 'nexagi'
    },
    {
      id: 'openrouter/nex-agi/nex-n2.5-pro:free',
      label: 'Nex-N2.5-Pro',
      brand: 'Nex AGI',
      hueClass: 'nexagi'
    }
  ])('humanises and brands the $label Pi picker row', ({ id, label, brand, hueClass }) => {
    const model = { id, label: PI_MODEL_LABELS[id] }
    expect(model.label).toBe(label)
    const html = renderToStaticMarkup(
      <CombinedModelPicker
        provider="pi"
        composerStyle="default"
        modelOptions={[model]}
        providerGroups={[{ provider: 'pi', label: 'Pi', modelOptions: [model] }]}
        selectedModelId={model.id}
        onSelectModel={() => undefined}
        onSelectProviderModel={() => undefined}
        reasoningOptions={[]}
        selectedReasoning=""
        onSelectReasoning={() => undefined}
      />
    )

    expect(html).toContain(`>${brand}<`)
    expect(html).toContain(`composer-combined-picker-trigger-primary">${label}</span>`)
    expect(html).toContain(`data-provider-hue="${hueClass}"`)
    expect(html).toContain('data-provider-logo="pi"')
  })

  it('uses the model-row accent variable for row interactions and affordances', () => {
    const css = readFileSync(
      new URL('../assets/css/08-theme-picker-overrides.css', import.meta.url),
      'utf8'
    )
    const blocks = (selector: string): string[] =>
      [...css.matchAll(new RegExp(`${selector}\\s*\\{[\\s\\S]*?\\}`, 'g'))].map((match) => match[0])

    expect(css).toMatch(
      /\.composer-combined-picker-row:hover,\s*\.composer-combined-picker-row\.is-highlighted\s*\{[\s\S]*?var\(--model-row-accent, var\(--accent\)\)/
    )
    expect(
      blocks('\\.composer-combined-picker-check').some((block) =>
        block.includes('var(--model-row-accent, var(--accent))')
      )
    ).toBe(true)
    expect(
      blocks('\\.composer-combined-picker-fast-indicator').some((block) =>
        block.includes('var(--model-row-accent, var(--accent))')
      )
    ).toBe(true)
  })

  describe('provider tabs', () => {
    const groups = [
      {
        provider: 'codex' as ProviderId,
        modelOptions: [
          { id: 'shared', label: 'Codex Shared' },
          { id: 'codex-only', label: 'Codex Only' }
        ]
      },
      {
        provider: 'claude' as ProviderId,
        modelOptions: [{ id: 'shared', label: 'Claude Shared' }]
      },
      { provider: 'kimi' as ProviderId, modelOptions: [] }
    ]

    it("opens on the current model's tab, honours a browsed tab, and falls back to the first", () => {
      expect(resolveActiveProviderTab(groups, null, 'claude')).toBe('claude')
      expect(resolveActiveProviderTab(groups, 'kimi', 'claude')).toBe('kimi')
      // A browsed tab that vanished (catalogue refresh) follows the model again.
      expect(resolveActiveProviderTab(groups, 'grok', 'claude')).toBe('claude')
      // A current provider with no tab (retired / not admitted) opens the first.
      expect(resolveActiveProviderTab(groups, null, 'gemini')).toBe('codex')
      expect(resolveActiveProviderTab([], null, 'codex')).toBeNull()
    })

    it('steps the rail with arrow keys and clamps at both ends', () => {
      expect(stepProviderTab(groups, 'codex', 1)).toBe('claude')
      expect(stepProviderTab(groups, 'claude', 1)).toBe('kimi')
      expect(stepProviderTab(groups, 'kimi', 1)).toBe('kimi')
      expect(stepProviderTab(groups, 'codex', -1)).toBe('codex')
      expect(stepProviderTab(groups, 'claude', -1)).toBe('codex')
      expect(stepProviderTab([], 'codex', 1)).toBeNull()
    })

    it("navigates only the active tab's rows, keeping duplicate ids per provider", () => {
      const codex = flattenProviderTabEntries('codex', buildProviderTabSections(groups[0]!))
      const claude = flattenProviderTabEntries('claude', buildProviderTabSections(groups[1]!))
      expect(codex.map((entry) => `${entry.provider}:${entry.option.id}`)).toEqual([
        'codex:shared',
        'codex:codex-only'
      ])
      expect(claude.map((entry) => `${entry.provider}:${entry.option.id}`)).toEqual([
        'claude:shared'
      ])
      // An ordinary provider is one flat, unlabelled run in catalogue order.
      expect(buildProviderTabSections(groups[0]!)).toEqual([
        {
          id: 'all',
          label: null,
          hueClass: null,
          isCloud: false,
          options: groups[0]!.modelOptions
        }
      ])
    })

    it('splits Ollama into Cloud plus local brands and Pi into upstreams', () => {
      const ollama = buildProviderTabSections({
        provider: 'ollama',
        modelOptions: [
          { id: 'qwen3.5:9b', label: 'Qwen 3.5 (9B Param)' },
          { id: 'glm-5.2:cloud', label: 'GLM 5.2' },
          { id: 'granite4.1:3b', label: 'Granite 4.1 (3B Param)' }
        ]
      })
      expect(ollama.map((section) => [section.label, section.isCloud])).toEqual([
        ['Ollama Cloud', true],
        ['Alibaba', false],
        ['IBM', false]
      ])
      // Keyboard order follows the grouped display order, not catalogue order.
      expect(flattenProviderTabEntries('ollama', ollama).map((entry) => entry.option.id)).toEqual([
        'glm-5.2:cloud',
        'qwen3.5:9b',
        'granite4.1:3b'
      ])

      const piModels = Object.keys(PI_MODEL_LABELS)
      const firstUpstream = piModels[0]!.split('/')[0]
      const otherUpstream = piModels.find((id) => id.split('/')[0] !== firstUpstream)!
      const pi = buildProviderTabSections({
        provider: 'pi',
        modelOptions: [piModels[0]!, otherUpstream].map((id) => ({
          id,
          label: PI_MODEL_LABELS[id]!
        }))
      })
      expect(pi).toHaveLength(2)
      expect(pi.every((section) => section.label && section.hueClass)).toBe(true)
    })

    it('keeps a single-brand grouped provider as one flat list', () => {
      expect(
        buildProviderTabSections({
          provider: 'ollama',
          modelOptions: [
            { id: 'qwen3.5:9b', label: 'Qwen 3.5 (9B Param)' },
            { id: 'qwen3.6:35b', label: 'Qwen 3.6 (35B-A3B)' }
          ]
        }).map((section) => section.label)
      ).toEqual([null])
    })

    it('renders each provider as an accessible tab that never takes focus from the trigger', () => {
      const active = renderToStaticMarkup(
        <CombinedModelPickerProviderTab
          provider="kimi"
          label="Kimi"
          active
          current
          tabId="t-kimi"
          panelId="panel"
          onSelect={() => undefined}
        />
      )
      const paused = renderToStaticMarkup(
        <CombinedModelPickerProviderTab
          provider="grok"
          label="Grok"
          active={false}
          current={false}
          pauseLabel="Paused until 16:00"
          rerouteLabel="Rerouting to Codex"
          onSelect={() => undefined}
        />
      )

      expect(active).toContain('role="tab"')
      expect(active).toContain('aria-selected="true"')
      expect(active).toContain('aria-controls="panel"')
      expect(active).toContain('id="t-kimi"')
      expect(active).toContain('aria-label="Kimi · current model"')
      expect(active).toContain('class="composer-combined-picker-provider-tab is-active is-current"')
      expect(active).toContain('--provider-tab-accent:var(--provider-kimi-color, var(--accent))')
      expect(active).toContain('data-provider-logo="kimi"')
      // Keyboard stays on the trigger's column model; tabs are not Tab stops.
      expect(active).toContain('tabindex="-1"')

      expect(paused).toContain('aria-selected="false"')
      expect(paused).toContain('aria-label="Grok · paused"')
      expect(paused).toContain('class="composer-combined-picker-provider-tab is-paused"')
      expect(paused).toContain('composer-combined-picker-provider-tab-paused')
      // The tooltip stacks one line per fact; read it back as lines, not bytes.
      expect(paused.match(/ title="(Grok[^"]*)"/)?.[1].split('\n')).toEqual([
        'Grok · paused',
        'Paused until 16:00',
        'Rerouting to Codex'
      ])
    })
  })

  it('never scrolls the row the cursor is already resting on', () => {
    // Hover-scrolling moves the list under a stationary pointer. When it lands
    // between mousedown and mouseup the two events hit different rows, so the
    // browser dispatches click on their common ancestor and no row handler
    // runs: the pick is dropped and the jump reads as a refusing picker.
    expect(
      shouldScrollHighlightedRowIntoView({ highlightSource: 'pointer', modelHighlight: 4 })
    ).toBe(false)
    expect(
      shouldScrollHighlightedRowIntoView({ highlightSource: 'navigation', modelHighlight: 4 })
    ).toBe(true)
    // A tab browsed away from the current model (or an empty tab) parks the
    // highlight at -1; there is no row to reveal.
    expect(
      shouldScrollHighlightedRowIntoView({ highlightSource: 'navigation', modelHighlight: -1 })
    ).toBe(false)
  })

  it('marks every hover-driven highlight move as pointer-sourced', () => {
    const source = readFileSync(new URL('./CombinedModelPicker.tsx', import.meta.url), 'utf8')

    // The reveal effect is only as safe as its callers: a hover handler that
    // moves a highlight without stamping the source reopens the swallowed
    // click, and nothing else in the suite would notice.
    const hoverHandlers = source.match(/onMouseEnter=\{\(\) => \{[\s\S]*?\n\s*\}\}/g) || []
    expect(hoverHandlers.length).toBe(3)
    for (const handler of hoverHandlers) {
      expect(handler).toMatch(/setModelHighlight|setProviderHighlight/)
      expect(handler).toContain("highlightSourceRef.current = 'pointer'")
    }

    // ...and the effect must actually consult the guard rather than scroll
    // unconditionally.
    const revealEffect = source.match(
      /if \(!open \|\| !isUnifiedProviderPicker \|\| focusedColumn !== 'model'\) return[\s\S]*?scrollIntoView/
    )?.[0]
    expect(revealEffect).toBeDefined()
    expect(revealEffect).toContain('shouldScrollHighlightedRowIntoView')
  })

  it('titles the tab panel in the provider accent with the shared OS UI font and natural case', () => {
    const css = readFileSync(
      new URL('../assets/css/08-theme-picker-overrides.css', import.meta.url),
      'utf8'
    )
    const headerRule = css.match(/\.composer-combined-picker-tab-panel-header\s*\{([^}]*)\}/)?.[1]
    const titleRule = css.match(/\.composer-combined-picker-tab-panel-title\s*\{([^}]*)\}/)?.[1]

    expect(headerRule).toBeDefined()
    expect(headerRule).toContain('font-family: var(--font-sans)')
    expect(titleRule).toBeDefined()
    expect(titleRule).toContain('var(--model-provider-accent, var(--accent)) 78%')
    expect(titleRule).toContain('letter-spacing: 0;')
    expect(titleRule).toContain('text-transform: none;')
    // The collapsible stacks are gone, not left behind as dead selectors.
    for (const retired of [
      '.composer-combined-picker-provider-group',
      '.composer-combined-picker-provider-header',
      '.composer-combined-picker-provider-chevron',
      '.composer-combined-picker-empty-provider'
    ]) {
      expect(css).not.toContain(retired)
    }
  })

  it('lays the unified picker out as a tab rail beside a fixed-height scrolling list', () => {
    const css = readFileSync(
      new URL('../assets/css/08-theme-picker-overrides.css', import.meta.url),
      'utf8'
    )
    const popoverRule = css.match(
      /\.composer-combined-picker-popover\.is-unified-provider-picker\s*\{([^}]*)\}/
    )?.[1]
    const listRule = css.match(
      /\.is-unified-provider-picker\s+\.composer-combined-picker-models\.is-unified-model-list\s*\{([^}]*)\}/
    )?.[1]
    const rowsRule = css.match(/\.composer-combined-picker-tab-panel-rows\s*\{([^}]*)\}/)?.[1]
    const indicatorRule = css.match(
      /\.composer-combined-picker-provider-tab-indicator\s*\{([^}]*)\}/
    )?.[1]

    expect(popoverRule).toContain(
      'grid-template-columns: var(--provider-tab-rail-w) minmax(0, 1fr) 128px;'
    )
    expect(popoverRule).toContain('height: min(334px, calc(100vh - 24px));')
    // The column holds the header still; only the rows beneath it scroll.
    expect(listRule).toContain('overflow: hidden;')
    expect(rowsRule).toContain('overflow-y: auto;')
    // One pill glides between tabs, positioned declaratively from the index.
    expect(indicatorRule).toContain('var(--provider-tab-active-index, 0)')
    expect(indicatorRule).toContain('transition:')
    // A fill-mode would park the list invisible in an unfocused window.
    const enterRules = css.match(
      /\.composer-combined-picker-tab-panel-rows\[data-enter="(?:down|up)"\]\s*\{[^}]*\}/g
    )
    expect(enterRules).toHaveLength(2)
    for (const rule of enterRules ?? []) {
      expect(rule).not.toMatch(/\b(?:forwards|both|backwards)\b/)
    }
  })

  it('opens below a high trigger and above a low trigger without leaving the viewport', () => {
    expect(
      resolveCombinedPickerPosition({
        triggerRect: { right: 500, top: 96, bottom: 124 },
        popoverWidth: 420,
        popoverHeight: 322,
        viewportWidth: 800,
        viewportHeight: 800
      })
    ).toEqual({ left: 80, top: 132 })

    expect(
      resolveCombinedPickerPosition({
        triggerRect: { right: 500, top: 700, bottom: 728 },
        popoverWidth: 420,
        popoverHeight: 322,
        viewportWidth: 800,
        viewportHeight: 800
      })
    ).toEqual({ left: 80, top: 370 })
  })

  it('clamps the picker when neither side has its full fixed height', () => {
    expect(
      resolveCombinedPickerPosition({
        triggerRect: { right: 390, top: 290, bottom: 318 },
        popoverWidth: 420,
        popoverHeight: 322,
        viewportWidth: 400,
        viewportHeight: 600
      })
    ).toEqual({ left: 8, top: 8 })
  })

  it('initializes the Ollama provider column from the selected model only', () => {
    const resetState = resolveCombinedModelPickerResetState({
      isOllamaProviderPicker: true,
      ollamaProviderGroups: [
        {
          id: 'alibaba',
          label: 'Alibaba',
          providerClass: 'alibaba',
          models: [
            { id: 'qwen3:4b-instruct', label: 'Qwen 3 (4B Param)' },
            { id: 'qwen3.5:9b', label: 'Qwen 3.5 (9B Param)' }
          ]
        },
        {
          id: 'ibm',
          label: 'IBM',
          providerClass: 'ibm',
          models: [
            { id: 'granite4.1:3b', label: 'Granite 4.1 (3B Param)' },
            { id: 'granite4.1:30b', label: 'Granite 4.1 (30B Param)' }
          ]
        }
      ],
      modelOptions: [
        { id: 'qwen3:4b-instruct', label: 'Qwen 3 (4B Param)' },
        { id: 'granite4.1:3b', label: 'Granite 4.1 (3B Param)' }
      ],
      selectedModelId: 'qwen3.5:9b',
      selectedOllamaProviderId: 'alibaba',
      reasoningOptions: [
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' }
      ],
      selectedReasoning: 'medium'
    })

    expect(resetState).toEqual({
      providerIndex: 0,
      activeOllamaProviderId: 'alibaba',
      modelIndex: 1,
      reasoningIndex: 1,
      focusedColumn: 'provider'
    })
  })

  it('does not include transient Ollama browsing state in the reset signature', () => {
    const beforeBrowse = getCombinedModelPickerResetSignature({
      provider: 'ollama',
      isOllamaProviderPicker: true,
      selectedModelId: 'qwen3:4b-instruct'
    })
    const afterCatalogRefreshOrProviderHover = getCombinedModelPickerResetSignature({
      provider: 'ollama',
      isOllamaProviderPicker: true,
      selectedModelId: 'qwen3:4b-instruct'
    })
    const afterCommittedModelChange = getCombinedModelPickerResetSignature({
      provider: 'ollama',
      isOllamaProviderPicker: true,
      selectedModelId: 'granite4.1:30b'
    })

    expect(afterCatalogRefreshOrProviderHover).toBe(beforeBrowse)
    expect(afterCommittedModelChange).not.toBe(beforeBrowse)
  })
})

describe('emptyProviderModelsLabel', () => {
  it('never claims to be loading', () => {
    // The old text was "Loading models…" for every provider — the EMPTY state
    // wearing a pending one's clothes. It cost a real debugging session: an
    // empty Pi group read as "still fetching" rather than "there is nothing
    // here", so nobody looked for the missing wiring behind it.
    for (const provider of ['pi', 'ollama', 'codex', 'claude', undefined]) {
      expect(emptyProviderModelsLabel(provider)).not.toMatch(/loading/i)
    }
  })

  it('names the cause where the cause is actually knowable', () => {
    // Pi's catalog is filtered to upstreams with a stored key, so an empty
    // group means exactly one thing and the user can act on it.
    expect(emptyProviderModelsLabel('pi')).toMatch(/API key/i)
    expect(emptyProviderModelsLabel('pi')).toMatch(/Settings/)
    expect(emptyProviderModelsLabel('ollama')).toMatch(/local/i)
    expect(emptyProviderModelsLabel('ollama')).toMatch(/Cloud/i)
  })

  it('stays neutral for seats whose empty reason we do not know', () => {
    // Better a plain statement than an invented diagnosis.
    expect(emptyProviderModelsLabel('claude')).toBe('No models available')
    expect(emptyProviderModelsLabel(undefined)).toBe('No models available')
    expect(emptyProviderModelsLabel('PI')).toMatch(/API key/i)
  })
})
