import { isKimiManagedRuntimeModelId } from '../../../shared/kimiModels'
import { isPreviewModelPlaceholder } from '../../../shared/previewModelCatalog'
import { activeCodexModelRows } from '../../../shared/codexModelLifecycle'
import { activePiModelRows } from '../../../shared/piModelLifecycle'
import {
  MISTRAL_DEEPSEEK_API_ROW,
  MISTRAL_DEEPSEEK_VIBE_ROW,
  MISTRAL_GLM_54_MODEL_ID,
  MISTRAL_LARGE_4_VIBE_ROW
} from '../../../shared/mistralModels'
import { MUSE_EMBER_MODEL_ID } from '../../../shared/museReasoning'
import type { ProviderId } from '../../../main/store/types'
import {
  GROK_45_DEFAULT_REASONING_EFFORT,
  GROK_45_MODEL_ID,
  GROK_45_REASONING_EFFORTS,
  GROK_46_DEFAULT_REASONING_EFFORT,
  GROK_46_MODEL_ID,
  GROK_46_REASONING_EFFORTS,
  GROK_47_DEFAULT_REASONING_EFFORT,
  GROK_47_FAST_MODEL_ID,
  GROK_47_MODEL_ID,
  GROK_47_REASONING_EFFORTS
} from '../../../shared/grok45Models'
import {
  KIMI_K27_HIGHSPEED_MODEL_ID,
  KIMI_K27_HIGHSPEED_MODEL_LABEL,
  KIMI_K28_MODEL_ID,
  KIMI_K28_MODEL_LABEL,
  KIMI_K31_PRO_MODEL_ID,
  KIMI_K31_PRO_MODEL_LABEL,
  KIMI_K3_REASONING_EFFORTS
} from '../../../shared/kimiModels'
import {
  DEVIN_DEFAULT_MODEL_ID,
  DEVIN_MODEL_CATALOG,
  devinModelDescription,
  devinReasoningEfforts
} from '../../../shared/devinModelCatalog'

interface CodexModelOption {
  id: string
  connectionLabel?: string
  label?: string
  description?: string
  isDefault?: boolean
  disabled?: boolean
  disabledReason?: string
  supportedReasoningEfforts?: Array<{
    reasoningEffort: string
    description?: string
    disabled?: boolean
    disabledReason?: string
  }>
  defaultReasoningEffort?: string | null
  /** Ollama `/api/show` capability names retained for model-aware controls. */
  capabilities?: string[]
  /** Ollama rows carry their source through repeated picker merges. */
  source?: 'local' | 'cloud' | 'suggested'
  additionalSpeedTiers?: string[]
  /** Provider-discovered effective context window for the current account. */
  contextWindow?: number
  ultraTaskSupported?: boolean
  /** 1.0.7-mini — ISO date (YYYY-MM-DD) when this model is retired by the
   * provider. When set, the model picker renders a small clock + ordinal-
   * date pill on the row (red, !important-styled so theme/shell rules can't
   * override the warning colour). Pre-1.0.7 this was baked into `label` as
   * "(retiring Jun 2)" which (a) flashed on first paint then resolved away
   * via `modelDisplayName.ts` and (b) wasn't machine-readable. Drop this
   * field once the model is actually removed from the list. */
  retiresAt?: string
}

/** Curated fallback rows are executable UltraTask candidates unless an exact
 * row opts out. Custom ids stay unclassified until live discovery proves
 * them; an explicit false (currently Claude Haiku) always wins. */
function withCuratedUltraTaskSupport<T extends CodexModelOption>(
  models: readonly T[]
): Array<T & { ultraTaskSupported?: boolean }> {
  return models.map((model) =>
    model.id === 'custom' ? { ...model } : { ultraTaskSupported: true, ...model }
  )
}

const CODEX_DEFAULT_MODEL_ROWS = activeCodexModelRows([
  // GPT-6.2 Astra and Sol (2026-11-17) lead the picker; GPT-6.1 Sol below
  // them is still the default.
  // GA rows with OFFICIAL metadata (2026-07-09, upstream Codex catalog +
  // developers.openai.com): hyphenated display names, Sol defaults to LOW,
  // `max` on all three, top `ultra` tier (internal token 'ultracode') on
  // Sol + Terra only. This is the pre-IPC fallback list — the authoritative
  // rows come from the main process (CODEX_STATIC_MODELS + live model/list).
  {
    // GPT-6.2 Astra (2026-11-17): the Codex models page lists it first and
    // leaves the starting effort to the client, so it takes the low..ultra
    // ladder with a Light default and Fast mode from the pricing page.
    id: 'gpt-6.2-astra',
    label: 'GPT-6.2-Astra',
    description: 'Our most capable model for demanding projects.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' },
      { reasoningEffort: 'ultracode' }
    ],
    defaultReasoningEffort: 'low',
    additionalSpeedTiers: ['fast']
  },
  {
    // GPT-6.2 Sol (2026-11-17): low..max with a Light default and Fast mode;
    // no `ultra` documented for it yet, so ultracode waits for the live catalog.
    id: 'gpt-6.2-sol',
    label: 'GPT-6.2-Sol',
    description: 'Everyday coding and editing at a lower cost.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' }
    ],
    defaultReasoningEffort: 'low',
    additionalSpeedTiers: ['fast']
  },
  {
    // GPT-6 Astra (2026-09-03). Offered ahead of live discovery — the CLI
    // bundles the catalog entry but withholds the row from `model/list` while
    // rollout is per-organisation, and `thread/start` accepts the id anyway.
    // Not the default: upstream shipped it without moving the default model.
    id: 'gpt-6-astra',
    label: 'GPT-6-Astra',
    description: 'Our most capable model for complex, demanding work.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' },
      { reasoningEffort: 'ultracode' }
    ],
    defaultReasoningEffort: 'low',
    additionalSpeedTiers: ['fast']
  },
  {
    // GPT-6.1 Sol (2026-09-29): low..max with a Medium default and Fast mode on
    // its official model page; no `ultra` documented. The Codex default.
    id: 'gpt-6.1-sol',
    label: 'GPT-6.1-Sol',
    description: 'Near-Astra performance for complex work at a lower cost.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' }
    ],
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    // GPT-6.1 Terra (2026-10-27): none..max with a Medium default on its
    // official model page and the Fast tier in Codex CLI 0.159.0's catalogue;
    // no `ultra` documented. Follows 6.1 Sol.
    id: 'gpt-6.1-terra',
    label: 'GPT-6.1 Terra',
    description: 'Fast, efficient model for visual reasoning, computer use and writing.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' }
    ],
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    // GPT-6 Sol and Luna (2026-09-22). The official model pages document a
    // none..max ladder with a Medium default and Fast mode on the pricing
    // page; no `ultra` is documented, so ultracode waits for the live catalog.
    // Neither takes the default.
    id: 'gpt-6-sol',
    label: 'GPT-6-Sol',
    description: 'Built to power complex coding and agentic workflows.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' }
    ],
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'gpt-6-luna',
    label: 'GPT-6-Luna',
    description: 'Our most efficient model for focused, high-volume tasks.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' }
    ],
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'gpt-5.6-sol',
    label: 'GPT-5.6-Sol',
    description: 'Latest frontier agentic coding model.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' },
      { reasoningEffort: 'ultracode' }
    ],
    defaultReasoningEffort: 'low',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'gpt-5.6-terra',
    label: 'GPT-5.6-Terra',
    description: 'Balanced agentic coding model for everyday work.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' },
      { reasoningEffort: 'ultracode' }
    ],
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'gpt-5.6-luna',
    label: 'GPT-5.6-Luna',
    description: 'Fast and affordable agentic coding model.',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' },
      { reasoningEffort: 'max' }
    ],
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'gpt-5.5',
    label: 'GPT-5.5',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ],
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'gpt-5.4',
    label: 'GPT-5.4',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ],
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'gpt-5.4-mini',
    label: 'GPT-5.4 Mini',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ],
    defaultReasoningEffort: 'medium'
    // No Fast tier — per product spec only 5.5 + 5.4 retain Fast.
  },
  {
    id: 'gpt-5.3-codex-spark',
    label: 'GPT-5.3 Codex Spark',
    supportedReasoningEfforts: [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ],
    defaultReasoningEffort: 'low'
    // Fast tier removed alongside 5.3 — see note above.
  }
  // gpt-5.2 and gpt-5.3-codex were HARD-retired (the API rejects requests for
  // them) and removed from the picker. The shared lifecycle policy filters this
  // renderer fallback as well as the main-process catalog; this list is only
  // shown on mount before IPC resolves / on IPC failure.
] satisfies CodexModelOption[])
const CODEX_DEFAULT_MODELS = withCuratedUltraTaskSupport(CODEX_DEFAULT_MODEL_ROWS)
// GPT-6 Astra leads CODEX_DEFAULT_MODELS, so the default can't be [0] — pin it
// to GPT-6.1 Sol (falling back to the first row only if 6.1 Sol is gone).
const CODEX_DEFAULT_MODEL =
  CODEX_DEFAULT_MODELS.find((model) => model.id === 'gpt-6.1-sol')?.id ?? CODEX_DEFAULT_MODELS[0].id
const CLAUDE_REASONING_UNAVAILABLE = 'Not available for this Claude model'
const CLAUDE_FULL_REASONING_EFFORTS = [
  { reasoningEffort: 'low' },
  { reasoningEffort: 'medium' },
  { reasoningEffort: 'high' },
  { reasoningEffort: 'xhigh' },
  { reasoningEffort: 'max' },
  { reasoningEffort: 'ultracode' }
]
const claudeReasoningEfforts = (enabled: ReadonlySet<string>) =>
  CLAUDE_FULL_REASONING_EFFORTS.map((option) =>
    enabled.has(option.reasoningEffort)
      ? option
      : { ...option, disabled: true, disabledReason: CLAUDE_REASONING_UNAVAILABLE }
  )
const CLAUDE_OPUS_REASONING_EFFORTS = claudeReasoningEfforts(
  new Set(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])
)
const CLAUDE_SONNET_REASONING_EFFORTS = claudeReasoningEfforts(
  new Set(['low', 'medium', 'high', 'max'])
)
const CLAUDE_HAIKU_REASONING_EFFORTS = claudeReasoningEfforts(new Set())
const CLAUDE_THINKING_EFFORTS = CLAUDE_OPUS_REASONING_EFFORTS
const CLAUDE_DEFAULT_REASONING_EFFORT = 'medium'
const CLAUDE_DEFAULT_MODEL = 'claude-opus-5-5'
// Labels omit the "Claude " prefix (provider header/chip already carries it —
// see StaticProviderModels.ts); Legacy cluster sits below the current models.
const CLAUDE_DEFAULT_MODEL_ROWS = [
  {
    id: CLAUDE_DEFAULT_MODEL,
    label: 'Opus 5.5',
    description: '1M context window — adaptive thinking',
    isDefault: true,
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'claude-opus-5',
    label: 'Opus 5',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    // Fable 5.2 (2026-11-09): High API default effort, Fast mode available.
    id: 'claude-fable-5-2',
    label: 'Fable 5.2',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'high',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'claude-fable-5-1',
    label: 'Fable 5.1 Legacy',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium'
  },
  {
    // Sonnet 5.5 (2026-09-28): High API default effort, no Fast mode.
    id: 'claude-sonnet-5-5',
    label: 'Sonnet 5.5',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'high'
  },
  {
    id: 'claude-sonnet-5',
    label: 'Sonnet 5',
    description: '1M context window — extended thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium'
  },
  {
    id: 'claude-fable-5',
    label: 'Fable 5 Legacy',
    description: '1M context window — legacy Fable',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium'
  },
  {
    id: 'claude-sonnet-4-6',
    label: 'Sonnet 4.6 Legacy',
    description: '200K context window — legacy Sonnet',
    supportedReasoningEfforts: CLAUDE_SONNET_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium'
  },
  {
    id: 'claude-opus-4-8-1m',
    label: 'Opus 4.8 1M Legacy',
    description: '1M context window — extended thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    id: 'claude-opus-4-7-1m',
    label: 'Opus 4.7 1M Legacy',
    description: '1M context window — extended thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast']
  },
  {
    // Haiku 5.5: Medium API default effort on the full ladder, no Fast mode.
    id: 'claude-haiku-5-5',
    label: 'Haiku 5.5',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium'
  },
  {
    id: 'claude-haiku-4-5',
    label: 'Haiku 4.5',
    description: 'Fast & efficient',
    supportedReasoningEfforts: CLAUDE_HAIKU_REASONING_EFFORTS,
    ultraTaskSupported: false
  }
] satisfies CodexModelOption[]
const CLAUDE_DEFAULT_MODELS = withCuratedUltraTaskSupport(CLAUDE_DEFAULT_MODEL_ROWS)
const KIMI_DEFAULT_MODEL_ROWS = [
  {
    // Managed `kimi-code/kimi-for-coding` alias: K2.8 Preview since 2026-09-11,
    // on the same wire id K2.7 Coding used. 1M context, Low/High/Max thinking.
    id: KIMI_K28_MODEL_ID,
    label: KIMI_K28_MODEL_LABEL,
    description: "Moonshot's newest coding model - 1M context - Low, High, or Max thinking",
    isDefault: true,
    supportedReasoningEfforts: KIMI_K3_REASONING_EFFORTS.map((reasoningEffort) => ({
      reasoningEffort
    })),
    defaultReasoningEffort: 'max'
  },
  {
    // Managed `kimi-code/kimi-for-coding-highspeed` alias. Its own row rather
    // than K2.8's Fast tier: Highspeed stayed on K2.7, so it keeps a 256K
    // window and always-on thinking with no effort axis.
    id: KIMI_K27_HIGHSPEED_MODEL_ID,
    label: KIMI_K27_HIGHSPEED_MODEL_LABEL,
    description: 'Low-latency K2.7 route - 256K context - always-on thinking, no effort axis',
    supportedReasoningEfforts: [{ reasoningEffort: 'on' }],
    defaultReasoningEffort: 'on'
  },
  {
    // Managed `kimi-code/k3.1-pro` alias (2026-10-27): 1M context with
    // Low/High/Max effort choices. It replaced both K3 routes (user decision).
    id: KIMI_K31_PRO_MODEL_ID,
    label: KIMI_K31_PRO_MODEL_LABEL,
    description: "Moonshot's flagship K3.1 Pro - 1M context - Low, High, or Max thinking",
    supportedReasoningEfforts: KIMI_K3_REASONING_EFFORTS.map((reasoningEffort) => ({
      reasoningEffort
    })),
    defaultReasoningEffort: 'max'
  }
] satisfies CodexModelOption[]
const KIMI_DEFAULT_MODELS = withCuratedUltraTaskSupport(KIMI_DEFAULT_MODEL_ROWS)
const KIMI_DEFAULT_MODEL = KIMI_DEFAULT_MODELS[0].id
// Single source of truth for Gemini's composer model list. Mirrors the
// claude/kimi constants above so `getProviderModelOptions` returns the
// same `CodexModelOption[]` shape for every provider and the composer's
// `<option>` rendering no longer needs a Gemini-only inline branch.
const GEMINI_DEFAULT_MODEL_ROWS = [
  { id: 'auto', label: 'Auto' },
  { id: 'pro', label: 'Pro' },
  { id: 'flash', label: 'Flash' },
  { id: 'flash-lite', label: 'Flash Lite', isDefault: true }
] satisfies CodexModelOption[]
const GEMINI_DEFAULT_MODELS = withCuratedUltraTaskSupport(GEMINI_DEFAULT_MODEL_ROWS)
const GEMINI_DEFAULT_MODEL = 'flash-lite'
// Grok - the live Grok Build CLI now defaults to Grok 4.7 (standard/Fast pair).
// Grok 4.6 and 4.5 remain selectable for historical/specialized runs.
const GROK_DEFAULT_MODEL = GROK_47_MODEL_ID
const GROK_DEFAULT_MODEL_ROWS = [
  {
    id: GROK_DEFAULT_MODEL,
    label: 'Grok 4.7',
    description: '500K context - low/medium/high/extra-high reasoning',
    isDefault: true,
    supportedReasoningEfforts: [...GROK_47_REASONING_EFFORTS],
    defaultReasoningEffort: GROK_47_DEFAULT_REASONING_EFFORT
  },
  {
    id: GROK_47_FAST_MODEL_ID,
    label: 'Grok 4.7 Fast',
    description: '500K context - low/medium/high/extra-high reasoning',
    supportedReasoningEfforts: [...GROK_47_REASONING_EFFORTS],
    defaultReasoningEffort: GROK_47_DEFAULT_REASONING_EFFORT
  },
  {
    id: GROK_46_MODEL_ID,
    // Direct Grok CLI models run permanently in Fast mode, so the label
    // distinguishes them from Cursor's separately toggled resale rows.
    label: 'Grok 4.6 Fast',
    description: '500K context - low/medium/high/extra-high reasoning',
    supportedReasoningEfforts: [...GROK_46_REASONING_EFFORTS],
    defaultReasoningEffort: GROK_46_DEFAULT_REASONING_EFFORT
  },
  {
    id: GROK_45_MODEL_ID,
    label: 'Grok 4.5 Fast',
    description: '500K context - low/medium/high reasoning',
    supportedReasoningEfforts: [...GROK_45_REASONING_EFFORTS],
    defaultReasoningEffort: GROK_45_DEFAULT_REASONING_EFFORT
  }
  // grok-composer-2.5-fast retired 2026-09-18. This renderer copy must track
  // main's GROK_STATIC_MODELS exactly — providerFallthroughGuards compares the
  // two, because the composer picker reads THIS list, not main's.
] satisfies CodexModelOption[]
const GROK_DEFAULT_MODELS = withCuratedUltraTaskSupport(GROK_DEFAULT_MODEL_ROWS)
// Mistral Vibe seat catalog. BARE ids only — a `mistral/<model>` id belongs to
// Pi's BYOK upstream, a DIFFERENT provider that shares the brand word, and is
// served through the `pi` group in this same picker.
//
// Medium 3.5 leads and is the default (Vibe 2.25). Hosted Devstral Small /
// Devstral 2 are sunset and omitted; glm-5-2 is the GrowthBook-injected hosted
// extra Vibe still shows. Medium 3.5 has thinking + vision.
const MISTRAL_DEFAULT_MODEL = 'mistral-medium-3.5'
const MISTRAL_DEFAULT_MODEL_ROWS = [
  {
    id: MISTRAL_DEFAULT_MODEL,
    label: 'Mistral Medium 3.5',
    description: '256K context - flagship',
    isDefault: true
  },
  {
    id: 'glm-5-2',
    label: 'GLM-5.2 (Mistral Hosted)',
    description: '1M context - coding model'
  },
  {
    // Vibe-subscription GLM-5.3 (added 2026-09-21), mirroring `glm-5-2`.
    id: 'glm-5-3',
    label: 'GLM-5.3 (Mistral Hosted)',
    description: '1M context - coding model'
  },
  {
    // API-key lane (2026-10-06). Mirrors main's MISTRAL_STATIC_MODELS.
    id: 'mistral-large-4',
    label: 'Mistral Large 4',
    description: '524K context - flagship, reasoning'
  },
  MISTRAL_LARGE_4_VIBE_ROW,
  MISTRAL_DEEPSEEK_API_ROW,
  MISTRAL_DEEPSEEK_VIBE_ROW,
  {
    // API-key lane, unlike the `glm-5-3` subscription row above. Mirrors
    // main's MISTRAL_STATIC_MODELS; renamed `via Mistral` 2026-09-21 to match
    // the 5.2 pair. The `zai-` prefix keeps it off Devin's `glm-5-3`.
    id: 'zai-glm-5-3',
    label: 'GLM-5.3 (via Mistral)',
    description: '1M context - $1.40/$4.40 per Mtok'
  },
  {
    id: MISTRAL_GLM_54_MODEL_ID,
    label: 'GLM-5.4 (via Mistral)',
    description: '1M context - image input - EU API'
  },
  {
    id: 'mistral-large-2512',
    label: 'Mistral Large 3',
    description: '262K context - flagship'
  },
  {
    id: 'zai-glm-5-2',
    label: 'GLM-5.2 (via Mistral)',
    description: '1M context - coding model'
  },
  {
    id: 'codestral-2508',
    label: 'Codestral (Aug 2025)',
    description: '131K context - coding-tuned'
  },
  {
    id: 'mistral-small-2603',
    label: 'Mistral Small 4',
    description: '256K context - reasoning'
  },
  {
    id: 'labs-leanstral-1-5',
    label: 'Leanstral 1.5 (Labs)',
    description: '262K context - free research tier'
  },
  {
    id: 'mistral-medium-latest',
    label: 'Mistral Medium (Latest)',
    description: '262K context - flagship'
  },
  {
    id: 'mistral-medium-2508',
    label: 'Mistral Medium 3.1',
    description: '262K context'
  },
  {
    id: 'mistral-medium-2505',
    label: 'Mistral Medium 3',
    description: '131K context'
  },
  {
    id: 'ministral-14b-2512',
    label: 'Ministral 3 (14B)',
    description: '262K context'
  },
  {
    id: 'ministral-8b-2512',
    label: 'Ministral 3 (8B)',
    description: '262K context'
  },
  {
    id: 'ministral-3b-2512',
    label: 'Ministral 3 (3B)',
    description: '262K context'
  }
] satisfies CodexModelOption[]
// The lifecycle dates, applied where the mirror is built: a model Mistral has
// taken offline leaves the composer's picker too, exactly as it leaves main's
// catalogue. Without it the picker would offer a model the run would refuse.
const MISTRAL_DEFAULT_MODELS = withCuratedUltraTaskSupport(
  activePiModelRows(MISTRAL_DEFAULT_MODEL_ROWS)
)
// Muse Code CLI seat catalog (opaque exec). Wonder leads in the CLI's own
// order while TaskWraith retains its existing Spark 1.2 default.
// Contributor Spark stays opt-in: its discount carries the provider catalogue's
// product-improvement data-use notice.
const MUSE_DEFAULT_MODEL = 'muse-spark-1.2'
const MUSE_DEFAULT_MODEL_ROWS = [
  {
    id: 'muse-wonder-1.0',
    label: 'Muse Wonder 1.0',
    description: '1M context - $4.00/$20.00 per Mtok'
  },
  {
    id: 'muse-wonder-full-1.0',
    label: 'Muse Wonder Full 1.0',
    description: '1M context - advanced coding and long-running agents'
  },
  {
    id: MUSE_EMBER_MODEL_ID,
    label: 'Muse Ember 1.0',
    description: '1M context - efficient coding and agent tasks'
  },
  {
    id: 'muse-spark-1.3',
    label: 'Muse Spark 1.3',
    description: 'Muse Code CLI Spark model'
  },
  {
    id: 'muse-spark-1.3-contributor',
    label: 'Muse Contributor Spark 1.3',
    description:
      'Discounted tokens; content, including inter-session messages, may be used for product improvement'
  },
  {
    id: MUSE_DEFAULT_MODEL,
    label: 'Muse Spark 1.2',
    description: 'Muse Code CLI default model',
    isDefault: true
  },
  {
    id: 'muse-spark-1.2-contributor',
    label: 'Muse Contributor Spark 1.2',
    description:
      'Discounted tokens; content, including inter-session messages, may be used for product improvement'
  }
] satisfies CodexModelOption[]
const MUSE_DEFAULT_MODELS = withCuratedUltraTaskSupport(MUSE_DEFAULT_MODEL_ROWS)
// Devin CLI seat (`devin acp`). One row per model family the CLI itself
// enumerates, curated once in the shared devinModelCatalog.ts and read here,
// by main's StaticProviderModels.ts, and by the Host catalogue —
// providerFallthroughGuards compares main and renderer and a divergence means
// the picker and the run disagree. The family's variant ladder is its
// reasoning axis (the ordinary effort slider); the run folds the chosen level
// into `--model <family>-<level>`. Every id is a real target, so the rows take
// the curated UltraTask default exactly like Mistral's and Muse's.
const DEVIN_DEFAULT_MODEL = DEVIN_DEFAULT_MODEL_ID
const DEVIN_DEFAULT_MODEL_ROWS = DEVIN_MODEL_CATALOG.map((family) => {
  const efforts = devinReasoningEfforts(family.id)
  return {
    id: family.id,
    label: family.label,
    description: devinModelDescription(family),
    ...(family.id === DEVIN_DEFAULT_MODEL_ID ? { isDefault: true } : {}),
    ...(efforts.length > 0
      ? {
          supportedReasoningEfforts: efforts.map((reasoningEffort) => ({ reasoningEffort })),
          defaultReasoningEffort: family.defaultEffort ?? efforts[0]
        }
      : {})
  }
}) satisfies CodexModelOption[]
const DEVIN_DEFAULT_MODELS = withCuratedUltraTaskSupport(DEVIN_DEFAULT_MODEL_ROWS)
// Retain the old default ID for saved selections; Cursor offers no models.
const CURSOR_DEFAULT_MODEL = 'composer-2.5-fast'
const CURSOR_DEFAULT_MODELS: CodexModelOption[] = []
const OLLAMA_DEFAULT_MODEL_ROWS = [
  {
    id: 'qwen3:4b-instruct',
    label: 'Qwen 3 (4B Param)',
    description: 'Local Ollama model · 262k context',
    isDefault: true
  },
  {
    id: 'qwen3.5:2b',
    label: 'Qwen 3.5 (2B Param)',
    description: 'Qwen 3.5 2B via Ollama · 262k context · vision/tools/thinking'
  },
  {
    id: 'qwen3.5:4b',
    label: 'Qwen 3.5 (4B Param)',
    description: 'Qwen 3.5 4B via Ollama · 262k context'
  },
  {
    id: 'qwen3.5:9b',
    label: 'Qwen 3.5 (9B Param)',
    description: 'Qwen 3.5 9B via Ollama · 262k context'
  },
  {
    id: 'qwen3.6:35b',
    label: 'Qwen 3.6 (35B-A3B)',
    description: 'Qwen 3.6 35B-A3B via Ollama · 262k context · vision/tools/thinking'
  },
  {
    id: 'qwen3.8:27b-mlx',
    label: 'Qwen 3.8 (27B-MLX)',
    description: 'Alibaba Qwen 3.8 27B-MLX via Ollama · 262k context · vision/tools/thinking'
  },
  {
    id: 'qwen3.8-flash-next:125b-mlx',
    label: 'Qwen 3.8 Flash Next (125B-MLX)',
    description:
      'Alibaba Qwen 3.8 Flash Next 125B-MLX (6B active) via Ollama · 262k context · vision/tools/thinking'
  },
  {
    id: 'gemma3:4b',
    label: 'Gemma 3 (4B Param)',
    description: 'Google Gemma 3 4B via Ollama · 131k context · vision'
  },
  {
    id: 'gemma4:12b',
    label: 'Gemma 4 (12B Param)',
    description: 'Google Gemma 4 12B via Ollama · 262k context'
  },
  {
    id: 'gemma4:31b-mlx',
    label: 'Gemma 4 (31B-MLX)',
    description: 'Google Gemma 4 31B-MLX via Ollama · 262k context'
  },
  {
    id: 'ornith:9b',
    label: 'Ornith 1.0 (9B Param)',
    description: 'Ornith 1.0 9B via Ollama · 262k context · agentic coding'
  },
  {
    id: 'ornith:35b',
    label: 'Ornith 1.0 (35B Param)',
    description: 'Ornith 1.0 35B via Ollama · 262k context · agentic coding'
  },
  {
    id: 'ornith-1.5:9b',
    label: 'Ornith 1.5 (9B Param)',
    description: 'Ornith 1.5 9B via Ollama · 262k context · agentic coding'
  },
  {
    id: 'ornith-1.5:35b',
    label: 'Ornith 1.5 (35B Param)',
    description: 'Ornith 1.5 35B via Ollama · 262k context · agentic coding'
  },
  {
    id: 'laguna-xs-2.1:q8_0',
    label: 'Laguna XS 2.1 (33B-A3B Q8)',
    description: 'Poolside Laguna XS 2.1 33B-A3B Q8 via Ollama · 262k context · tools/thinking'
  },
  {
    id: 'gpt-oss:20b',
    label: 'GPT OSS (20B Param)',
    description: 'OpenAI gpt-oss 20B via Ollama · 131k context'
  },
  {
    id: 'lfm2.5-thinking:1.2b',
    label: 'LFM 2.5 Thinking (1.2B Param)',
    description: 'Liquid LFM2.5 Thinking 1.2B via Ollama · 128k context · tools/thinking'
  },
  {
    id: 'lfm2.5:8b',
    label: 'LFM 2.5 (8B-A1B)',
    description: 'Liquid LFM2.5 8B-A1B via Ollama · 131k context · tools/thinking'
  },
  {
    id: 'minicpm-v4.5:8b',
    label: 'MiniCPM-V 4.5 (8B Param)',
    description: 'MiniCPM-V 4.5 8B via Ollama · 40k context · vision/tools/thinking'
  },
  {
    id: 'granite4:3b',
    label: 'Granite 4.0 (3B Param)',
    description: 'IBM Granite 4.0 3B via Ollama · 131k context · tools'
  },
  {
    id: 'granite4.1:3b',
    label: 'Granite 4.1 (3B Param)',
    description: 'IBM Granite 4.1 3B via Ollama · 131k context · tools'
  },
  {
    id: 'granite4.1:30b',
    label: 'Granite 4.1 (30B Param)',
    description: 'IBM Granite 4.1 30B via Ollama · 131k context · tools'
  },
  {
    id: 'granite4.2:3b',
    label: 'Granite 4.2 (3B Param)',
    description: 'IBM Granite 4.2 3B via Ollama · 131k context · tools/thinking'
  },
  {
    id: 'granite4.2:8b',
    label: 'Granite 4.2 (8B Param)',
    description: 'IBM Granite 4.2 8B via Ollama · 131k context · tools/thinking'
  },
  {
    id: 'granite4.2:30b',
    label: 'Granite 4.2 (30B Param)',
    description: 'IBM Granite 4.2 30B via Ollama · 131k context · tools/thinking'
  },
  {
    id: 'tev1:0.8b',
    label: 'Tev1 (0.8B Param)',
    description:
      'Together AI Tev1 0.8B via Ollama · 262k context · decision model (typed choices, not prose)'
  },
  {
    id: 'tev1:4b',
    label: 'Tev1 (4B Param)',
    description:
      'Together AI Tev1 4B via Ollama · 262k context · decision model (typed choices, not prose)'
  },
  {
    id: 'nimble:9b',
    label: 'Nimble (9B Param)',
    description:
      'Bespoke Labs Nimble 9B via Ollama · 262k context · decision model (typed choices, not prose)'
  },
  {
    id: 'clef-flash:9b',
    label: 'Clef Flash (9B Param)',
    description:
      'Cloudflare Clef Flash 9B via Ollama · 262k context · vision · decision model (typed choices, not prose)'
  },
  {
    id: 'clef:27b',
    label: 'Clef (27B Param)',
    description:
      'Cloudflare Clef 27B via Ollama · 262k context · vision · decision model (typed choices, not prose)'
  },
  {
    id: 'nemotron-3-nano:4b',
    label: 'Nemotron 3 Nano (4B Param)',
    description: 'NVIDIA Nemotron 3 Nano 4B via Ollama · 262k context · tools/thinking'
  },
  {
    id: 'nemotron3:33b',
    label: 'Nemotron 3 Nano Omni (33B Param)',
    description: 'NVIDIA Nemotron 3 Nano Omni 33B via Ollama · 131k context · vision/tools/thinking'
  },
  {
    id: 'nemotron-3.5-lightning:30b-mlx',
    label: 'Nemotron 3.5 Lightning (30B-MLX)',
    description:
      'NVIDIA Nemotron 3.5 Lightning 30B-MLX via Ollama · 262k context · tools/thinking · 3B active · always-on agents'
  },
  {
    id: 'devstral-small-2:24b',
    label: 'Devstral Small 2 (24B Param)',
    description:
      'Mistral Devstral Small 2 24B via Ollama · 393k context · vision/tools · agentic coding'
  },
  {
    id: 'mistral-medium-3.5:128b',
    label: 'Mistral Medium 3.5 (128B Param)',
    description:
      'Mistral Medium 3.5 128B via Ollama · 262k context · vision/tools/thinking · agentic coding'
  },
  {
    id: 'ministral-3:3b',
    label: 'Ministral 3 (3B Param)',
    description: 'Mistral Ministral 3 3B via Ollama · 262k context · vision/tools'
  },
  {
    id: 'ministral-3:14b',
    label: 'Ministral 3 (14B Param)',
    description: 'Mistral Ministral 3 14B via Ollama · 262k context · vision/tools'
  },
  {
    id: 'muse-glimmer:30b-mlx',
    label: 'Muse Glimmer (30B-MLX)',
    description:
      'Meta Muse Glimmer 30B-MLX via Ollama · 131k context · vision/tools/thinking · agentic'
  },
  {
    id: 'llama3.1:8b',
    label: 'Llama 3.1 (8B Param)',
    description: 'Meta Llama 3.1 8B via Ollama · 131k context · tools'
  },
  {
    id: 'deepseek-r1:1.5b',
    label: 'R1 (1.5B Param)',
    description: 'DeepSeek R1 Distill Qwen 1.5B via Ollama · 131k context · tools/thinking'
  },
  {
    id: 'deepseek-r1:8b',
    label: 'R1 (8B Param)',
    description: 'DeepSeek R1 0528 8B via Ollama · 131k context · tools/thinking'
  },
  {
    id: 'rnj-1',
    label: 'Rnj-1 (8B Param)',
    description: 'Essential AI Rnj-1 8B via Ollama · 33k context · tools · agentic coding'
  },
  {
    id: 'glm-4.7-flash:q4_K_M',
    label: 'GLM-4.7-Flash (30B-A3B Q4)',
    description: 'Z.ai GLM-4.7-Flash 30B-A3B Q4 via Ollama · 203k context · tools/thinking'
  },
  {
    id: 'north-mini-code-1.0:q4_K_M',
    label: 'North Mini Code 1.0 (30B-A3B Q4)',
    description: 'Cohere North Mini Code 1.0 30B-A3B Q4 via Ollama · 500k context · tools/thinking'
  },
  {
    id: 'llama3.2:3b',
    label: 'Llama 3.2 (3B Param)',
    description: 'Meta Llama 3.2 3B via Ollama · 131k context · tools'
  },
  { id: 'custom', label: 'Custom model ID' }
] satisfies CodexModelOption[]
const OLLAMA_DEFAULT_MODELS = withCuratedUltraTaskSupport(OLLAMA_DEFAULT_MODEL_ROWS)
const OLLAMA_DEFAULT_MODEL = OLLAMA_DEFAULT_MODELS[0].id

// ---------------------------------------------------------------------------
// Exhaustive static-catalogue dispatch (the composer picker's model lookups).
//
// App.tsx's `getProviderModelOptions` / `getDefaultModelForProvider` are
// `if`-chains declared INSIDE the App component, and both used to end in a
// silent terminal arm — `[]` and `GEMINI_DEFAULT_MODEL` respectively. Adding a
// ProviderId to the union compiled cleanly and the new seat quietly got an
// empty picker and, far worse, A GEMINI MODEL ID ON ITS OWN RUN. Two providers
// fell in: Pi, and then Mistral one provider later, which reached a live dev
// instance past typecheck, four guards and 16k+ tests because main's catalogue
// was correct and type-level exhaustiveness stopped at this module's boundary.
// A prose warning sat directly above the arm both times.
//
// The STATIC half of both dispatchers now lives here as a pure switch whose
// `default` arm takes a `never`, so the next ProviderId added to the union
// fails `npm run typecheck` — the error lands on the `never` in whichever
// switch below is missing the case — instead of shipping a plausible wrong
// answer. The providers in DYNAMIC_CATALOGUE_PROVIDER_IDS are absent by
// design: their catalogues come from live component state (IPC-hydrated model
// lists, the Ollama merge, the AntiGravity snapshot), so they cannot be
// resolved from module scope and stay in the App closure — where the same
// `never` check still forces them to be handled before reaching here.
const DYNAMIC_CATALOGUE_PROVIDER_IDS = [
  'codex',
  'claude',
  'ollama',
  'antigravity',
  'pi'
] as const satisfies readonly ProviderId[]

/** Providers whose picker catalogue is read from live App component state. */
type DynamicCatalogueProviderId = (typeof DYNAMIC_CATALOGUE_PROVIDER_IDS)[number]
/** Providers whose catalogue is a fixed, compile-time list in this module. */
type StaticCatalogueProviderId = Exclude<ProviderId, DynamicCatalogueProviderId>

const isDynamicCatalogueProvider = (provider: ProviderId): provider is DynamicCatalogueProviderId =>
  (DYNAMIC_CATALOGUE_PROVIDER_IDS as readonly ProviderId[]).includes(provider)

/**
 * Terminal arm for both static dispatchers. Unreachable through a typed
 * caller — that is what the `never` parameter buys — so reaching it at runtime
 * means an untyped seam handed us a provider the catalogue has never heard of.
 */
function reportUnhandledProviderCatalogue<T>(
  provider: never,
  surface: string,
  productionFallback: T
): T {
  const message =
    `[providerModelDefaults] No ${surface} for provider "${String(provider)}". ` +
    'Add a case to the static switch in providerModelDefaults.ts, or a branch to ' +
    'the state-backed dispatcher in App.tsx. Do NOT let it fall through: a ' +
    'wrong-but-plausible model id is exactly the failure this guard exists to stop.'
  // Dev and test: fail loudly and immediately. This is the entire point — the
  // bug class is defined by looking correct, so the guard must be impossible
  // to read past.
  if (import.meta.env.DEV) throw new Error(message)
  // Production: never blank the renderer over it. Both dispatchers are reached
  // through `any`-typed props (MainAppLayout.types.ts, Composer.tsx), so a
  // corrupt persisted provider string can still arrive here in a shipped
  // build. Log it, then return the honest EMPTY answer rather than another
  // provider's data.
  console.error(message)
  return productionFallback
}

/**
 * Fixed model catalogue for the providers that have one. Callers must peel off
 * the state-backed providers first; the type makes that mandatory.
 */
function getStaticProviderModelOptions(provider: StaticCatalogueProviderId): CodexModelOption[] {
  switch (provider) {
    case 'gemini':
      return GEMINI_DEFAULT_MODELS
    case 'kimi':
      return KIMI_DEFAULT_MODELS
    case 'grok':
      return GROK_DEFAULT_MODELS
    case 'cursor':
      return CURSOR_DEFAULT_MODELS
    case 'mistral':
      return MISTRAL_DEFAULT_MODELS
    case 'muse':
      return MUSE_DEFAULT_MODELS
    case 'devin':
      return DEVIN_DEFAULT_MODELS
    default:
      // NOTE the semantics: `[]` here means "this provider has no catalogue at
      // all", which is NOT the claim Pi's `[]` makes in App.tsx ("no upstream
      // keys stored yet" — a true, recoverable state). Do not collapse the two.
      return reportUnhandledProviderCatalogue<CodexModelOption[]>(
        provider,
        'static model catalogue',
        []
      )
  }
}

/** Pinned default model id for each static-catalogue provider. */
function getStaticProviderDefaultModel(provider: StaticCatalogueProviderId): string {
  switch (provider) {
    case 'gemini':
      return GEMINI_DEFAULT_MODEL
    case 'kimi':
      return KIMI_DEFAULT_MODEL
    case 'grok':
      return GROK_DEFAULT_MODEL
    case 'cursor':
      return CURSOR_DEFAULT_MODEL
    case 'mistral':
      return MISTRAL_DEFAULT_MODEL
    case 'muse':
      return MUSE_DEFAULT_MODEL
    case 'devin':
      return DEVIN_DEFAULT_MODEL
    default:
      // '' — never another provider's id, which is the precise damage this
      // whole block exists to prevent. An empty string is falsy at every
      // consumer: the ensemble path chains `|| getDefaultEnsembleParticipant-
      // Config(provider).model`, and the composer paths hand it to main, whose
      // `resolveRequestedModel` then applies THAT provider's own default. A
      // Gemini id would instead be dispatched verbatim onto the foreign seat.
      return reportUnhandledProviderCatalogue(provider, 'default model', '')
  }
}

const GEMINI_MODEL_IDS = new Set(['auto', 'pro', 'flash', 'flash-lite', 'custom'])
const CLAUDE_MODEL_IDS = new Set([
  'sonnet',
  'opus',
  'haiku',
  'fable',
  'mythos',
  'custom',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-opus-4-8-1m',
  'claude-fable-5-2',
  'claude-fable-5-1',
  'claude-fable-5',
  'claude-fable-5-1m',
  'claude-mythos-5',
  'claude-opus-4-7-1m',
  'claude-sonnet-5-5',
  'claude-sonnet-5',
  'claude-sonnet-4-6',
  'claude-haiku-5-5',
  'claude-haiku-4-5'
])
const KIMI_MODEL_IDS = new Set(KIMI_DEFAULT_MODELS.map((model) => model.id))
const OLLAMA_MODEL_IDS = new Set(OLLAMA_DEFAULT_MODELS.map((model) => model.id))
const isGeminiModelId = (modelId: string): boolean => GEMINI_MODEL_IDS.has(modelId)
const isCodexModelId = (modelId: string): boolean =>
  modelId.startsWith('gpt-') || modelId.includes('codex')
const isClaudeModelId = (modelId: string): boolean =>
  !isPreviewModelPlaceholder(modelId) &&
  // Any preview-namespaced id (catalogued or stale, e.g. a persisted
  // `preview:anthropic:claude-sonnet-5` from before Sonnet 5 went GA) is never
  // a directly-selectable Claude model — dispatch normalizes it to the default.
  !normalizeProviderModelKey(modelId).startsWith('preview:') &&
  (CLAUDE_MODEL_IDS.has(modelId) || modelId.includes('claude'))
const isKimiModelId = (modelId: string): boolean =>
  KIMI_MODEL_IDS.has(modelId) || isKimiManagedRuntimeModelId(modelId)
const isOllamaModelId = (modelId: string): boolean =>
  OLLAMA_MODEL_IDS.has(modelId) || modelId.includes(':')
const normalizeProviderModelKey = (model?: string | null): string =>
  String(model || '')
    .trim()
    .toLowerCase()

const resolveClaudeReasoningEfforts = (
  model?: CodexModelOption | null
): NonNullable<CodexModelOption['supportedReasoningEfforts']> =>
  model ? (model.supportedReasoningEfforts ?? []) : CLAUDE_THINKING_EFFORTS

const resolveClaudeDefaultReasoningEffort = (model?: CodexModelOption | null): string => {
  const efforts = resolveClaudeReasoningEfforts(model)
    .filter((option) => !option.disabled)
    .map((option) => option.reasoningEffort)
  if (efforts.length === 0) return ''
  if (model?.defaultReasoningEffort && efforts.includes(model.defaultReasoningEffort)) {
    return model.defaultReasoningEffort
  }
  if (efforts.includes(CLAUDE_DEFAULT_REASONING_EFFORT)) return CLAUDE_DEFAULT_REASONING_EFFORT
  return efforts[0]
}

export type { CodexModelOption, DynamicCatalogueProviderId, StaticCatalogueProviderId }
export {
  DYNAMIC_CATALOGUE_PROVIDER_IDS,
  isDynamicCatalogueProvider,
  getStaticProviderModelOptions,
  getStaticProviderDefaultModel,
  CURSOR_DEFAULT_MODEL,
  CODEX_DEFAULT_MODELS,
  CODEX_DEFAULT_MODEL,
  CLAUDE_THINKING_EFFORTS,
  CLAUDE_DEFAULT_REASONING_EFFORT,
  CLAUDE_DEFAULT_MODEL,
  CLAUDE_DEFAULT_MODELS,
  KIMI_DEFAULT_MODELS,
  KIMI_DEFAULT_MODEL,
  GEMINI_DEFAULT_MODELS,
  GEMINI_DEFAULT_MODEL,
  GROK_DEFAULT_MODEL,
  GROK_DEFAULT_MODELS,
  MISTRAL_DEFAULT_MODEL,
  MISTRAL_DEFAULT_MODELS,
  MUSE_DEFAULT_MODELS,
  DEVIN_DEFAULT_MODEL,
  DEVIN_DEFAULT_MODELS,
  CURSOR_DEFAULT_MODELS,
  OLLAMA_DEFAULT_MODELS,
  OLLAMA_DEFAULT_MODEL,
  GEMINI_MODEL_IDS,
  CLAUDE_MODEL_IDS,
  KIMI_MODEL_IDS,
  OLLAMA_MODEL_IDS,
  isGeminiModelId,
  isCodexModelId,
  isClaudeModelId,
  isKimiModelId,
  isOllamaModelId,
  normalizeProviderModelKey,
  resolveClaudeDefaultReasoningEffort,
  resolveClaudeReasoningEfforts
}
