import { isPiXiaomiUltraspeedWireId } from '../../shared/piXiaomiModelId'
import { isKimiManagedRuntimeModelId } from '../../shared/kimiModels'
import { claudeRuntimeWireModelId } from '../../shared/claudeRuntimeModelId'
import type { ProviderId } from '../store/types'
import { ANTIGRAVITY_GEMINI_API_MODEL_PREFIX } from '../antigravity/AntigravityGeminiApiModelDiscovery'
import { antigravityGeminiApiStaticModels } from '../antigravity/AntigravityGeminiApiStaticModels'
import {
  concreteModelForPreviewPlaceholder,
  isPreviewCatalogModelId,
  isPreviewModelPlaceholder,
  previewModelsForProvider,
  type PreviewModelCatalogEntry
} from '../../shared/previewModelCatalog'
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
  GROK_47_REASONING_EFFORTS,
  cursorGrokBaseModelId,
  isCursorGrokModelId,
  migrateRetiredCursorGrokModelId
} from '../../shared/grok45Models'
import { activeCodexModelRows, isCodexModelRetired } from '../../shared/codexModelLifecycle'
import {
  isAboveXhighReasoningEffort,
  sortByReasoningEffortLadder
} from '../../shared/reasoningEffortLadder'
import { activePiModelRows } from '../../shared/piModelLifecycle'
import { resolvePiReasoningSupport } from '../../shared/piReasoning'
import {
  MISTRAL_DEFAULT_MODEL,
  MISTRAL_MODEL_MEDIUM,
  normalizeMistralModel
} from '../mistral/MistralCliArgs'
import {
  MISTRAL_DEFAULT_REASONING_EFFORT,
  MISTRAL_DEEPSEEK_API_ROW,
  MISTRAL_DEEPSEEK_THINKING_LEVELS,
  MISTRAL_DEEPSEEK_VIBE_ROW,
  MISTRAL_GLM_54_MODEL_ID,
  MISTRAL_GLM_54_REASONING_EFFORTS,
  MISTRAL_LARGE_4_VIBE_ROW,
  MISTRAL_REASONING_EFFORTS
} from '../../shared/mistralModels'
import { MUSE_EMBER_MODEL_ID } from '../../shared/museReasoning'
import { PI_DEFAULT_MODEL_WIRE_ID, PI_STATIC_MODELS } from '../pi/PiModels'
import { PI_UPSTREAM_LABELS } from '../pi/PiModelPolicy'
import { canonicalPiWireModelId } from '../../shared/piBrandTable'
import {
  KIMI_256K_CONTEXT_WINDOW,
  KIMI_HIGHSPEED_API_MODEL,
  KIMI_HIGHSPEED_CLI_MODEL,
  KIMI_K27_HIGHSPEED_MODEL_ID,
  KIMI_K27_HIGHSPEED_MODEL_LABEL,
  KIMI_K27_MODEL_ID,
  KIMI_K28_MODEL_ID,
  KIMI_K28_MODEL_LABEL,
  KIMI_K3_256K_API_MODEL,
  KIMI_K3_256K_CLI_MODEL,
  KIMI_K3_256K_MODEL_ID,
  KIMI_K3_API_MODEL,
  KIMI_K3_CLI_MODEL,
  KIMI_K3_LONG_CONTEXT_WINDOW,
  KIMI_K3_MODEL_ID,
  KIMI_K31_PRO_API_MODEL,
  KIMI_K31_PRO_CLI_MODEL,
  KIMI_K31_PRO_MODEL_ID,
  KIMI_K31_PRO_MODEL_LABEL,
  KIMI_K3_REASONING_EFFORTS,
  KIMI_STANDARD_API_MODEL,
  KIMI_STANDARD_CLI_MODEL,
  kimiCliModelAlias,
  kimiExplicitCliModelAlias,
  kimiModelSupportsReasoningEfforts,
  type KimiK3ReasoningEffort
} from '../../shared/kimiModels'

export {
  KIMI_HIGHSPEED_CLI_MODEL,
  KIMI_K27_HIGHSPEED_MODEL_ID,
  KIMI_K28_MODEL_ID,
  KIMI_K3_256K_CLI_MODEL,
  KIMI_K3_CLI_MODEL,
  KIMI_K31_PRO_CLI_MODEL,
  KIMI_K31_PRO_MODEL_ID,
  KIMI_K3_REASONING_EFFORTS,
  KIMI_STANDARD_CLI_MODEL,
  isKimiK3Model,
  isKimiK31ProModel,
  kimiRetiredModelSuccessor,
  kimiModelSupportsReasoningEfforts
} from '../../shared/kimiModels'

export {
  activeCodexModelRows,
  codexModelRetiresAt,
  CODEX_MODEL_RETIREMENTS,
  CODEX_RETIRED_MODEL_IDS,
  hasReachedCodexRetirementDate,
  isCodexModelRetired
} from '../../shared/codexModelLifecycle'
import {
  DEVIN_DEFAULT_MODEL_ID,
  DEVIN_MODEL_CATALOG,
  devinModelDescription,
  devinReasoningEfforts,
  normalizeDevinModelId
} from '../../shared/devinModelCatalog'
import { filterDevinModelsForPlan } from '../../shared/devinPlanAccess'

export interface StaticProviderModelOptions {
  includePreviewModels?: boolean
  now?: Date
  /**
   * True only when a Devin-owned plan blob positively reported the free tier
   * (see DevinUsage). A free Devin plan may run only SWE-1.6 Slow, so the rest
   * of the catalogue is withheld. Omitted/undefined leaves the catalogue
   * whole — the gate is fail-open by design.
   */
  devinFreePlan?: boolean
}

export interface CodexModelContextConfig {
  model_context_window: number
  model_auto_compact_token_limit: number
}

export const CODEX_LONG_CONTEXT_WINDOW = 1_050_000
export const CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT = 850_000

const CODEX_MODEL_CONTEXT_CONFIGS: Readonly<Record<string, CodexModelContextConfig>> = {
  // Request the long-context policy explicitly; the native runtime may report
  // a smaller effective window, which must remain authoritative in telemetry.
  'gpt-6-astra': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  // GPT-6 Sol and Luna (rolling out from 2026-09-22): the official model pages
  // (developers.openai.com/api/docs/models/gpt-6-sol and -luna) publish the
  // same 1,050,000 raw API window and 128K max output as Astra, so both take
  // the same long-context override.
  // GPT-6.2 Astra and Sol (2026-11-17): same 1,050,000 window and 128K max
  // output on developers.openai.com/api/docs/models/gpt-6.2-astra and -sol.
  'gpt-6.2-astra': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  'gpt-6.2-sol': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  // GPT-6.1 Sol (2026-09-29): same 1,050,000 window and 128K max output on
  // developers.openai.com/api/docs/models/gpt-6.1-sol.
  'gpt-6.1-sol': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  // GPT-6.1 Terra (2026-10-27): the same 1,050,000 window and 128K max output
  // on developers.openai.com/api/docs/models/gpt-6.1-terra. Codex CLI 0.159.0
  // ships a 500K working window (872K max) for it, as it does for 6.1 Sol.
  'gpt-6.1-terra': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  'gpt-6-sol': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  'gpt-6-luna': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  'gpt-5.5': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  'gpt-5.4': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  // GPT-5.6 trio (GA 2026-07-09) — CONFIRMED against official metadata: the raw
  // API window is 1,050,000 (128K max output, cutoff 2026-02-16, per
  // developers.openai.com/api/docs/models/gpt-5.6-*), while the Codex CLI's own
  // catalog ships a smaller 372,000 default working window (same truncation it
  // applies to gpt-5.5's 272,000). TaskWraith keeps its deliberate long-context
  // override — raise the working window to the raw API window — exactly as it
  // does for gpt-5.5/5.4.
  'gpt-5.6-sol': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  'gpt-5.6-terra': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  },
  'gpt-5.6-luna': {
    model_context_window: CODEX_LONG_CONTEXT_WINDOW,
    model_auto_compact_token_limit: CODEX_LONG_CONTEXT_AUTO_COMPACT_LIMIT
  }
}

export interface CodexReasoningEffortOption {
  reasoningEffort: string
  description?: string
  disabled?: boolean
  disabledReason?: string
}

export function codexModelSupportsLightReasoning(modelId?: string | null): boolean {
  const id = String(modelId || '')
    .trim()
    .toLowerCase()
  return /^gpt-[56](?:[.-]|$)/.test(id) && !id.startsWith('preview:')
}

// The CLI's discovery row for the Spark preview has appeared with only the
// first two efforts even though the model accepts the full standard Codex
// ladder. Repair that stale live metadata at the same normalization choke
// point used for every desktop and paired-device picker.
function codexModelRequiresFullStandardReasoning(modelId?: string | null): boolean {
  return (
    String(modelId || '')
      .trim()
      .toLowerCase() === 'gpt-5.3-codex-spark'
  )
}

// Official GPT-5.6 catalog (2026-07-09): ALL THREE trio models expose the
// `max` tier ("Maximum reasoning depth for the hardest problems"). GPT-6 Sol
// and Luna (2026-09-22), GPT-6.1 Sol and GPT-6.1 Terra list `max` on their
// official model pages too, as do GPT-6.2 Astra and Sol (Codex models page,
// 2026-11-17).
export function codexModelSupportsMaxReasoning(modelId?: string | null): boolean {
  const id = String(modelId || '')
    .trim()
    .toLowerCase()
  return (
    id === 'gpt-6.2-astra' ||
    id === 'gpt-6.2-sol' ||
    id === 'gpt-6-astra' ||
    id === 'gpt-6.1-sol' ||
    id === 'gpt-6.1-terra' ||
    id === 'gpt-6-sol' ||
    id === 'gpt-6-luna' ||
    id === 'gpt-5.6-sol' ||
    id === 'gpt-5.6-terra' ||
    id === 'gpt-5.6-luna' ||
    id === 'preview:openai:gpt-5.6:sol' ||
    id === 'preview:openai:gpt-5.6:terra' ||
    id === 'preview:openai:gpt-5.6:luna'
  )
}

// Official GPT-5.6 catalog (2026-07-09): the top tier's catalog effort id is
// `ultra` ("Maximum reasoning with automatic task delegation"), on Sol AND
// Terra — NOT Luna. TaskWraith's internal token for this tier stays `ultracode`
// (shared with Claude's ladder and persisted composer state), and
// codexReasoningEffortsForModel maps an inbound `ultra` from the live
// `model/list` back onto the internal token for the PICKER.
// WIRE CAVEAT (2026-07-12): the Codex API's reasoning.effort enum tops out at
// `xhigh` and 400s on `max`/`ultra`/`ultracode` ("Codex failed · exit 1"), so
// codexWireReasoningEffort clamps all three to `xhigh` at dispatch — see its
// doc. This model-support flag now only shapes which tiers the PICKER offers
// (keep `max`/`ultra` selectable per product), NOT the wire value.
export function codexModelSupportsUltracodeReasoning(modelId?: string | null): boolean {
  const id = String(modelId || '')
    .trim()
    .toLowerCase()
  return (
    id === 'gpt-6.2-astra' ||
    id === 'gpt-6-astra' ||
    id === 'gpt-5.6-sol' ||
    id === 'gpt-5.6-terra' ||
    id === 'preview:openai:gpt-5.6:sol' ||
    id === 'preview:openai:gpt-5.6:terra'
  )
}

/**
 * Map TaskWraith's internal reasoning-effort token to the Codex API wire value.
 *
 * The Codex `reasoning.effort` enum tops out at `xhigh`; the API hard-rejects
 * anything higher with a 400 that the app-server relays and the run surfaces as
 * "Codex failed · exit 1":
 *
 *   Invalid value: 'max'. Supported values are: 'none', 'minimal', 'low',
 *   'medium', 'high', and 'xhigh'.   (param reasoning.effort, status 400)
 *
 * TaskWraith's internal ladder carries higher tiers — `max`, and the shared
 * `ultracode`/`ultra` top tier — so every above-`xhigh` tier is clamped to
 * `xhigh` (the deepest reasoning the wire actually accepts). This stops a
 * Max/Ultra seat — or a stale persisted `max` effort that leaked onto a model
 * that never listed it (e.g. gpt-5.5, captured in the durable run-event log
 * 2026-07-12) — from 400ing the turn. Internal tokens are untouched, so the
 * picker and persisted composer state keep their tiers; only the outbound wire
 * value is normalized. Mirrors ClaudeCliArgs' internal→wire mapping.
 *
 * An explicit effort is normalized onto that finite wire enum. Missing,
 * whitespace-only, and unknown values resolve to the same effective default
 * the renderer shows for an older/unseeded Codex seat: `medium` whenever the
 * selected model supports it, otherwise that model's canonical default or its
 * first accepted effort. This explicit fallback is important: omitting
 * `turn/start.effort` lets app-server inherit `model_reasoning_effort` from the
 * user's global Codex config, which may be invalid for the selected model (the
 * production failure was a global `max` inherited by gpt-5.5).
 */
export const CODEX_WIRE_REASONING_EFFORTS = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh'
] as const

export type CodexWireReasoningEffort = (typeof CODEX_WIRE_REASONING_EFFORTS)[number]

const CODEX_WIRE_REASONING_EFFORT_SET: ReadonlySet<string> = new Set(CODEX_WIRE_REASONING_EFFORTS)

function explicitCodexWireReasoningEffort(effort?: string | null): CodexWireReasoningEffort | null {
  const normalized = String(effort || '')
    .trim()
    .toLowerCase()
  if (!normalized) return null
  if (normalized === 'off') return 'none'
  if (normalized === 'light') return 'low'
  if (normalized === 'extra') return 'xhigh'
  // Above-`xhigh` internal tiers are not in the API's reasoning.effort enum.
  // 'ultratask' is TaskWraith's top-of-ladder tier; like 'ultracode'/'ultra'
  // it clamps to the API's highest wire effort instead of being dropped
  // (a dropped token falls back to the model default — a silent downgrade).
  if (isAboveXhighReasoningEffort(normalized)) {
    return 'xhigh'
  }
  return CODEX_WIRE_REASONING_EFFORT_SET.has(normalized)
    ? (normalized as CodexWireReasoningEffort)
    : null
}

function fallbackCodexWireReasoningEffort(modelId?: string | null): CodexWireReasoningEffort {
  const normalizedModel = normalizeCodexModel(modelId)
  const model = CODEX_STATIC_MODELS.find((candidate) => candidate.id === normalizedModel)
  const supported = [
    ...new Set(
      (model?.supportedReasoningEfforts || [])
        .filter((option) => !('disabled' in option) || !option.disabled)
        .map((option) => explicitCodexWireReasoningEffort(option.reasoningEffort))
        .filter((effort): effort is CodexWireReasoningEffort => effort !== null)
    )
  ]

  // Matches resolveEnsembleParticipantSettings: an older participant with no
  // stored effort displays the provider default (medium) when the model allows
  // it. Explicit model-selection paths still persist the model's own default.
  if (supported.includes('medium')) return 'medium'

  const modelDefault = explicitCodexWireReasoningEffort(model?.defaultReasoningEffort)
  if (modelDefault && (supported.length === 0 || supported.includes(modelDefault))) {
    return modelDefault
  }
  return supported[0] || 'medium'
}

export function codexWireReasoningEffort(
  effort?: string | null,
  modelId?: string | null
): CodexWireReasoningEffort {
  return explicitCodexWireReasoningEffort(effort) || fallbackCodexWireReasoningEffort(modelId)
}

export function codexReasoningEffortsForModel<T extends CodexReasoningEffortOption>(
  modelId: string,
  efforts: readonly T[] | null | undefined
): Array<T | CodexReasoningEffortOption> {
  const normalized: Array<T | CodexReasoningEffortOption> = []
  const seen = new Set<string>()
  // Inbound wire-token → internal-token aliases: the live `model/list` says
  // 'light' where TaskWraith says 'low', and (GPT-5.6) 'ultra' where
  // TaskWraith's shared internal tier token is 'ultracode' (outbound wire
  // normalization lives in codexWireReasoningEffort).
  const INBOUND_EFFORT_ALIASES: Readonly<Record<string, string>> = {
    light: 'low',
    ultra: 'ultracode'
  }
  for (const effort of efforts || []) {
    if (!effort?.reasoningEffort) continue
    const alias = INBOUND_EFFORT_ALIASES[effort.reasoningEffort.toLowerCase()]
    const key = alias ?? effort.reasoningEffort
    const normalizedKey = key.toLowerCase()
    if (seen.has(normalizedKey)) continue
    seen.add(normalizedKey)
    normalized.push(alias ? { ...effort, reasoningEffort: alias } : effort)
  }
  if (codexModelSupportsLightReasoning(modelId) && !seen.has('low')) {
    normalized.unshift({ reasoningEffort: 'low' })
    seen.add('low')
  }
  if (codexModelRequiresFullStandardReasoning(modelId)) {
    for (const reasoningEffort of ['medium', 'high', 'xhigh']) {
      if (seen.has(reasoningEffort)) continue
      normalized.push({ reasoningEffort })
      seen.add(reasoningEffort)
    }
  }
  if (codexModelSupportsMaxReasoning(modelId) && !seen.has('max')) {
    normalized.push({ reasoningEffort: 'max' })
    seen.add('max')
  }
  if (codexModelSupportsUltracodeReasoning(modelId) && !seen.has('ultracode')) {
    normalized.push({ reasoningEffort: 'ultracode' })
  }
  // Assembly above is append-ordered, which was only incidentally the ladder
  // order. A live `model/list` rung that arrives out of band — `persistent`,
  // which Codex places above `ultra` and below `ultratask` — would land
  // wherever the catalog happened to list it. Sort onto the canonical ladder
  // so every picker agrees; the sort is stable, so same-rung rows keep their
  // catalog order and the existing tiers do not move.
  return sortByReasoningEffortLadder(normalized, (option) => option.reasoningEffort)
}

// GPT-5.6 trio: GA'd upstream on 2026-07-09, but OpenAI is ramping accounts
// gradually AND the CLI catalog gates the rows behind
// minimal_client_version=0.144.0 — so a given user's live `model/list` may
// omit them for a while. `get-agent-models` appends these static rows to the
// live list when missing (the id-dedupe prefers the CLI's row the day it
// appears). This replaces the retired preview-catalog append for the trio.
export const CODEX_STAGED_ROLLOUT_MODEL_IDS: ReadonlySet<string> = new Set([
  // GPT-6 Astra (launched 2026-09-03). Codex CLI 0.153.1 bundles the catalog
  // entry, but the app-server withholds the row from `model/list` entirely
  // while rollout is per-organisation — verified 2026-09-03 against 0.153.1:
  // neither `includeHidden: false` nor `true` returns it. `thread/start`
  // nonetheless ACCEPTS the id and echoes it back, which is exactly what the
  // release note promises ("configurable ... without showing it in the model
  // picker"), so the append offers a model the seat can really select. The
  // CLI's own row wins the id-dedupe the day discovery starts returning it.
  'gpt-6-astra',
  // GPT-6 Sol and Luna (Codex changelog 2026-09-22, alongside Codex CLI
  // 0.155.0). The official model pages list both ids, but neither the account
  // catalog the installed 0.153.0 fetched that day nor upstream's bundled
  // catalog at rust-v0.155.1 carries the rows, and a ChatGPT-account turn on
  // 0.153.0 was refused with "model is not supported" — the same staged
  // rollout the 5.6 trio went through. The CLI's own row wins the id-dedupe
  // the day discovery returns it.
  'gpt-6-sol',
  'gpt-6-luna',
  // GPT-6.2 Astra and Sol (2026-11-17): the official model, pricing and Codex
  // models pages list both ids and say they are available in Codex on
  // supported plans, but the account catalog Codex CLI 0.159.0 fetched that
  // day carries neither row. The CLI's own row wins the id-dedupe the day
  // discovery returns it.
  'gpt-6.2-astra',
  'gpt-6.2-sol',
  // GPT-6.1 Sol left this set on 2026-10-07: it is GA and Codex's own default
  // model, and the private-home `models_cache.json` fetched by Codex CLI
  // 0.159.0 lists it first. A turn refused with "model is not supported" now
  // means the Codex CLI TaskWraith launched is outdated, not a rollout gap.
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.6-luna'
])

// Models the Codex CLI stopped returning from `model/list` but which still
// answer a direct request, re-appended so a discovery gap cannot silently empty
// a picker row. EMPTY since 2026-09-18: its three members — gpt-5.4,
// gpt-5.4-mini and gpt-5.3-codex-spark — were retired from the lineup by the
// user, so they are now dated rows in CODEX_MODEL_RETIREMENTS instead and
// `mergeCodexLiveModelRows` filters them out of the appends anyway. The set
// stays because the discovery-gap problem it solves is real and recurring; the
// next discovery-hidden-but-runnable model belongs here.
export const CODEX_EXPLICITLY_RUNNABLE_MODEL_IDS: ReadonlySet<string> = new Set<string>()

// Fallback default when a persisted/unknown id can't be resolved, and the row
// that carries `isDefault`. GPT-6.1 Sol by user decision (2026-10-07), replacing
// GPT-5.5 once 5.5 left the Codex picker. 6.1 Sol is GA and Codex's own default,
// so it is deliberately NOT in CODEX_STAGED_ROLLOUT_MODEL_IDS: a defaulted run
// refused upstream ("model is not supported") points at an outdated Codex CLI.
export const CODEX_DEFAULT_MODEL_ID = 'gpt-6.1-sol'

/**
 * Merge the live Codex `model/list` rows with TaskWraith-appended rows:
 * staged-rollout GA models, explicitly runnable discovery-hidden models, and
 * preview-catalog rows (behind the preview flag). The CLI's own row wins the
 * id-dedupe the day it appears.
 *
 * Returns `null` when the live list is EMPTY — an empty/malformed model/list
 * response (transient hiccup, CLI warm-up race, zero-entitled account) must
 * fall back to the FULL static catalog at the call site, not to an
 * append-rows-only list that would drop every CLI-listed row.
 */
export function mergeCodexLiveModelRows<
  TLive extends { id: string },
  TStatic extends { id: string }
>(
  liveRows: readonly TLive[],
  staticFallback: readonly TStatic[],
  options: { includePreviewAppends: boolean }
): Array<TLive | TStatic> | null {
  if (liveRows.length === 0) return null
  const appendRows = staticFallback.filter(
    (model) =>
      !isCodexModelRetired(model.id) &&
      (CODEX_STAGED_ROLLOUT_MODEL_IDS.has(model.id) ||
        CODEX_EXPLICITLY_RUNNABLE_MODEL_IDS.has(model.id) ||
        (options.includePreviewAppends && isPreviewCatalogModelId(model.id)))
  )
  return [
    ...liveRows,
    ...appendRows.filter((appended) => !liveRows.some((model) => model.id === appended.id))
  ]
}

// Fallback model list — used ONLY when the live Codex CLI `model/list` query
// fails or returns nothing (see `get-agent-models`). On the normal path the
// renderer's `codexModels` comes from the CLI-derived `normalized` list, not
// from here. Retirement metadata is sourced from CODEX_MODEL_RETIREMENTS so
// the fallback and live paths can never drift.
// GPT-5.6 trio rows carry the OFFICIAL metadata (verified 2026-07-09 against
// the upstream Codex catalog codex-rs/models-manager/models.json +
// developers.openai.com): official display names are hyphenated
// ("GPT-5.6-Sol"), Sol's official default effort is LOW, `max` exists on all
// three, and the top `ultra` tier (TaskWraith-internal token: 'ultracode')
// exists on Sol + Terra only — codexReasoningEffortsForModel appends those two
// tiers per the codexModelSupports* predicates.
export const CODEX_STATIC_MODELS = [
  {
    // GPT-6.2 Astra (2026-11-17). Official model page
    // (developers.openai.com/api/docs/models/gpt-6.2-astra): 1,050,000
    // window, 128K max output, Fast mode at 2x on the pricing page. The Codex
    // models page lists it first and leaves the starting effort to the
    // client, so it takes Astra's low..ultra ladder and Low default. Not the
    // default: GPT-6.1 Sol stays the fallback until 6.2 reaches the account
    // catalog.
    id: 'gpt-6.2-astra',
    label: 'GPT-6.2-Astra',
    description: 'Our most capable model for demanding projects.',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-6.2-astra', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'low',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    // GPT-6.2 Sol (2026-11-17). Official model page
    // (developers.openai.com/api/docs/models/gpt-6.2-sol): 1,050,000 window,
    // 128K max output, Fast mode at 2x. Codex's models page says new chats
    // start it at Light; no `ultra` tier is documented for it, so `ultracode`
    // waits for the live `model/list`, as it did for GPT-6.1 Sol.
    id: 'gpt-6.2-sol',
    label: 'GPT-6.2-Sol',
    description: 'Everyday coding and editing at a lower cost.',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-6.2-sol', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'low',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    // Official metadata from the upstream catalog (codex-rs/models-manager/
    // models.json at 0.153.1): hyphenated display name, the "most capable"
    // description verbatim, LOW default (confirmed live — a thread/start on
    // gpt-6-astra echoes effort 'low'), the `fast` service tier, and the full
    // low..ultra ladder. Deliberately NOT isDefault: upstream shipped Astra
    // "without changing the default model", and GPT-6.1 Sol is the default.
    id: 'gpt-6-astra',
    label: 'GPT-6-Astra',
    description: 'Our most capable model for complex, demanding work.',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-6-astra', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'low',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    // GPT-6.1 Sol (2026-09-29). Official model page
    // (developers.openai.com/api/docs/models/gpt-6.1-sol): low..max ladder
    // with a Medium default and Fast mode at 2x; no `ultra` tier documented,
    // so `ultracode` waits for the live `model/list`. Sits behind Astra and
    // above the 6.0 pair, and carries the Codex default (CODEX_DEFAULT_MODEL_ID).
    id: CODEX_DEFAULT_MODEL_ID,
    label: 'GPT-6.1-Sol',
    description: 'Near-Astra performance for complex work at a lower cost.',
    isDefault: true,
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-6.1-sol', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    // GPT-6.1 Terra (2026-10-27). Official model page
    // (developers.openai.com/api/docs/models/gpt-6.1-terra): a fast, efficient
    // model for visual reasoning, computer use and writing; none..max ladder
    // with a Medium default. Codex CLI 0.159.0 lists it GA (`visibility: list`)
    // with the Fast tier, so it is NOT a staged-rollout append. No `ultra`
    // tier on the official page, so `ultracode` waits for the live
    // `model/list`, as it does for 6.1 Sol. Sits behind 6.1 Sol, above GPT-6 Sol.
    id: 'gpt-6.1-terra',
    label: 'GPT-6.1 Terra',
    description: 'Fast, efficient model for visual reasoning, computer use and writing.',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-6.1-terra', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    // GPT-6 Sol and Luna (rolling out from 2026-09-22; the Codex changelog
    // pairs them with Codex CLI 0.155.0). Metadata is from the official model
    // pages (developers.openai.com/api/docs/models/gpt-6-sol and -luna): the
    // documented ladder is none..max with a Medium default, and both sit on the
    // pricing page's Fast-mode table. Neither page lists Codex's `ultra` tier
    // and no catalog row is observable yet, so `ultracode` is deliberately NOT
    // offered until the live `model/list` says so. Display names follow the
    // Codex catalog's hyphenated convention (GPT-6-Astra, GPT-5.6-Sol).
    // Neither takes the default: GPT-6.1 Sol is the fallback.
    id: 'gpt-6-sol',
    label: 'GPT-6-Sol',
    description: 'Built to power complex coding and agentic workflows.',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-6-sol', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'gpt-6-luna',
    label: 'GPT-6-Luna',
    description: 'Our most efficient model for focused, high-volume tasks.',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-6-luna', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'gpt-5.6-sol',
    label: 'GPT-5.6-Sol',
    description: 'Latest frontier agentic coding model.',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-5.6-sol', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'low',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'gpt-5.6-terra',
    label: 'GPT-5.6-Terra',
    description: 'Balanced agentic coding model for everyday work.',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-5.6-terra', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'gpt-5.6-luna',
    label: 'GPT-5.6-Luna',
    description: 'Fast and affordable agentic coding model.',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-5.6-luna', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'gpt-5.5',
    label: 'GPT-5.5',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-5.5', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'gpt-5.4',
    label: 'GPT-5.4',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-5.4', [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'gpt-5.4-mini',
    label: 'GPT-5.4 Mini',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-5.4-mini', [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'medium',
    ultraTaskSupported: true
  },
  {
    id: 'gpt-5.3-codex-spark',
    label: 'GPT-5.3 Codex Spark',
    description: 'Research preview where available',
    supportedReasoningEfforts: codexReasoningEffortsForModel('gpt-5.3-codex-spark', [
      { reasoningEffort: 'low' },
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
      { reasoningEffort: 'xhigh' }
    ]),
    defaultReasoningEffort: 'low',
    ultraTaskSupported: true
  }
  // gpt-5.2 and gpt-5.3-codex are HARD-retired (see CODEX_RETIRED_MODEL_IDS)
  // and intentionally omitted here.
  //
  // gpt-5.4, gpt-5.4-mini and gpt-5.3-codex-spark are RETIRED BY DATE, not
  // hard-retired, so their rows deliberately STAY: a dated row still resolves
  // a label and a context window for a saved transcript, and
  // `activeCodexModelRows` drops it from every offer surface. Deleting them
  // would gain nothing and would strip old chats of their model names.
]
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
export const CLAUDE_THINKING_BUDGET: Record<string, number> = {
  low: 2048,
  medium: 8000,
  high: 16000,
  xhigh: 32000,
  max: 64000,
  ultracode: 64000
}
const CLAUDE_DEFAULT_MODEL = 'claude-opus-5-5'
const CLAUDE_FAST_MODE_MODEL_IDS: ReadonlySet<string> = new Set([
  'opus',
  'claude-opus-5-5',
  'claude-opus-5',
  // Fable 5.2 (2026-11-09) is the first Fable with Fast mode ($16/$80).
  'claude-fable-5-2',
  'claude-opus-4-8',
  'claude-opus-4-7',
  'claude-opus-4-6'
])

/**
 * Canonical run-boundary guard for Claude's paid Fast mode. Picker metadata is
 * still model-specific, but persisted, remote, or forged payloads must pass
 * this allow-list before TaskWraith forwards the setting to Claude.
 */
export function claudeModelSupportsFastMode(modelId?: string | null): boolean {
  return CLAUDE_FAST_MODE_MODEL_IDS.has(
    normalizeCliProviderModel('claude', modelId).trim().toLowerCase()
  )
}

// NOTE: keep in sync with the renderer's CLAUDE_DEFAULT_MODELS (App.tsx).
// This list is served to the renderer via `getAgentModels('claude')` and
// becomes `agentModelsByProvider.claude`, which OVERRIDES the renderer's own
// fallback list — so a stale entry here is what the composer/welcome picker
// actually shows. `additionalSpeedTiers` must be carried through so the
// renderer knows which models offer the paid Fast tier.
// Labels intentionally OMIT the "Claude " prefix: the picker groups these
// under a CLAUDE section header and the composer chip prepends the provider
// name, so a prefixed label rendered as "Claude Claude Opus 5". Current
// models lead; the Legacy cluster (… Legacy) sits below them.
const CLAUDE_STATIC_MODELS = [
  {
    id: CLAUDE_DEFAULT_MODEL,
    label: 'Opus 5.5',
    description: '1M context window — adaptive thinking',
    isDefault: true,
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'claude-opus-5',
    label: 'Opus 5',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    // Fable 5.2 (2026-11-09): 1M context, 128K max output, always-on adaptive
    // thinking with a High API default, and Fast mode (platform models
    // overview, pricing and fast-mode pages). Opus 5.5 carries the default.
    id: 'claude-fable-5-2',
    label: 'Fable 5.2',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'high',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'claude-fable-5-1',
    label: 'Fable 5.1 Legacy',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    ultraTaskSupported: true
  },
  {
    // Sonnet 5.5 (2026-09-28): 1M context, adaptive thinking with a High
    // API default, no Fast mode (platform models overview and pricing page).
    // Opus 5.5 carries the default.
    id: 'claude-sonnet-5-5',
    label: 'Sonnet 5.5',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'high',
    ultraTaskSupported: true
  },
  {
    id: 'claude-sonnet-5',
    label: 'Sonnet 5',
    description: '1M context window — extended thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    ultraTaskSupported: true
  },
  {
    id: 'claude-fable-5',
    label: 'Fable 5 Legacy',
    description: '1M context window — legacy Fable',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    ultraTaskSupported: true
  },
  {
    id: 'claude-sonnet-4-6',
    label: 'Sonnet 4.6 Legacy',
    description: '200K context window — legacy Sonnet',
    supportedReasoningEfforts: CLAUDE_SONNET_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    ultraTaskSupported: true
  },
  {
    id: 'claude-opus-4-8-1m',
    label: 'Opus 4.8 1M Legacy',
    description: '1M context window — extended thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    id: 'claude-opus-4-7-1m',
    label: 'Opus 4.7 1M Legacy',
    description: '1M context window — extended thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    additionalSpeedTiers: ['fast'],
    ultraTaskSupported: true
  },
  {
    // Haiku 5.5 (current Haiku, successor to 4.5): 1M context, 128K output,
    // adaptive thinking with a Medium API default and the full effort ladder
    // (`budget_tokens` is rejected). No Fast mode — that is Opus-only. Unlike
    // Haiku 4.5 it reaches `max`, so it is an UltraTask candidate. Opus 5.5
    // carries the default.
    id: 'claude-haiku-5-5',
    label: 'Haiku 5.5',
    description: '1M context window — adaptive thinking',
    supportedReasoningEfforts: CLAUDE_OPUS_REASONING_EFFORTS,
    defaultReasoningEffort: 'medium',
    ultraTaskSupported: true
  },
  {
    id: 'claude-haiku-4-5',
    label: 'Haiku 4.5',
    description: 'Fast & efficient',
    supportedReasoningEfforts: CLAUDE_HAIKU_REASONING_EFFORTS,
    ultraTaskSupported: false // Haiku doesn't support max/ultracode
  },
  { id: 'custom', label: 'Custom model ID' }
]
const KIMI_STATIC_MODELS = [
  {
    // The standard `kimi-code/kimi-for-coding` route. Moonshot rolled K2.8
    // Preview onto it on 2026-09-11 and deliberately kept the wire id, so this
    // is the same route the retired "K2.7 Coding" row always dispatched with
    // Fast off — and it took K3's Low/High/Max axis and 1M window with it.
    id: KIMI_K28_MODEL_ID,
    label: KIMI_K28_MODEL_LABEL,
    description: "Moonshot's newest coding model - 1M context - Low, High, or Max thinking",
    isDefault: true,
    supportedReasoningEfforts: KIMI_K3_REASONING_EFFORTS.map((reasoningEffort) => ({
      reasoningEffort
    })),
    defaultReasoningEffort: 'max',
    contextWindow: KIMI_K3_LONG_CONTEXT_WINDOW,
    ultraTaskSupported: true
  },
  {
    // Highspeed stayed on K2.7 when the standard route moved to K2.8, so the
    // two no longer share a capability set: 256K, always-on thinking, and no
    // effort axis at all. That is why it is a row rather than K2.8's Fast tier.
    id: KIMI_K27_HIGHSPEED_MODEL_ID,
    label: KIMI_K27_HIGHSPEED_MODEL_LABEL,
    description: 'Low-latency K2.7 route - 256K context - always-on thinking, no effort axis',
    supportedReasoningEfforts: [{ reasoningEffort: 'on' }],
    defaultReasoningEffort: 'on',
    contextWindow: KIMI_256K_CONTEXT_WINDOW,
    ultraTaskSupported: true
  },
  {
    // Managed `kimi-code/k3.1-pro` alias (2026-10-27): the post-trained K3
    // successor, a fixed 1M window on platform.kimi.ai, Low/High/Max effort.
    // It replaced both K3 routes (`k3`, `k3-256k`), which left the pickers by
    // user decision; their saved selections resolve forward to this row. Its
    // `k3.1-pro-highspeed` sibling is deliberately not offered.
    id: KIMI_K31_PRO_MODEL_ID,
    label: KIMI_K31_PRO_MODEL_LABEL,
    description:
      "Moonshot's flagship K3.1 Pro - 1M context - Low, High, or Max thinking",
    ultraTaskSupported: true,
    supportedReasoningEfforts: KIMI_K3_REASONING_EFFORTS.map((reasoningEffort) => ({
      reasoningEffort
    })),
    defaultReasoningEffort: 'max',
    contextWindow: KIMI_K3_LONG_CONTEXT_WINDOW
  }
]
/** AntiGravity gemini-api (BYO-key) lane floor — mirrors the renderer's
 * ANTIGRAVITY_MODELS defaults and the contextWindows registrations. Live
 * discovery may widen this; it must never shrink below these rows. */
// Pi seat picker rows derive from the curated pi-side catalog (single source
// of truth for wire ids and the policy wall). Context windows live in
// shared/contextWindows.ts, matching every other provider.
function piStaticModelRows(now: Date = new Date()) {
  return activePiModelRows(
    PI_STATIC_MODELS.map((model) => {
      const reasoning = resolvePiReasoningSupport(model.wireId)
      return {
        id: model.wireId,
        label: model.label,
        description: `${PI_UPSTREAM_LABELS[model.upstream]} via the Pi CLI (bring your own key)`,
        ultraTaskSupported: true,
        supportedReasoningEfforts: reasoning.efforts.map((reasoningEffort) => ({
          reasoningEffort
        })),
        defaultReasoningEffort: reasoning.defaultEffort,
        ...(model.wireId === PI_DEFAULT_MODEL_WIRE_ID ? { isDefault: true } : {})
      }
    }),
    now
  )
}
const PI_MODEL_WIRE_IDS = new Set(PI_STATIC_MODELS.map((model) => model.wireId))

/**
 * Derived from the gemini-api lane's own floor rather than restated here. The
 * two lists were added together and only that one was corrected when the 2.5
 * family was probed dead on 2026-07-26, so this copy went on offering rows
 * that 404 at dispatch. Deriving keeps the ids in lockstep by construction;
 * only the presentation (description, default) is local.
 */
const ANTIGRAVITY_DEFAULT_MODEL_ID = `${ANTIGRAVITY_GEMINI_API_MODEL_PREFIX}gemini-3.6-flash`

const ANTIGRAVITY_GEMINI_API_STATIC_MODELS = antigravityGeminiApiStaticModels().map((model) => ({
  id: model.id,
  // Label verbatim from the shared formatter, which live discovery also uses,
  // so a fallback row is indistinguishable from a discovered one. No lane
  // marker in the text — the API lane carries its own glyph.
  label: model.label,
  description: 'Gemini API key lane · 1M context',
  ultraTaskSupported: true,
  ...(model.id === ANTIGRAVITY_DEFAULT_MODEL_ID ? { isDefault: true } : {})
}))

const OLLAMA_STATIC_MODELS = [
  {
    id: 'qwen3:4b-instruct',
    label: 'Qwen 3 (4B Param)',
    description: 'Local Ollama model · 262k context',
    isDefault: true,
    ultraTaskSupported: true
  },
  {
    id: 'qwen3.5:2b',
    label: 'Qwen 3.5 (2B Param)',
    description: 'Qwen 3.5 2B via Ollama · 262k context · vision/tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'qwen3.5:4b',
    label: 'Qwen 3.5 (4B Param)',
    description: 'Qwen 3.5 4B via Ollama · 262k context',
    ultraTaskSupported: true
  },
  {
    id: 'qwen3.5:9b',
    label: 'Qwen 3.5 (9B Param)',
    description: 'Qwen 3.5 9B via Ollama · 262k context',
    ultraTaskSupported: true
  },
  {
    id: 'qwen3.6:35b',
    label: 'Qwen 3.6 (35B-A3B)',
    description: 'Qwen 3.6 35B-A3B via Ollama · 262k context · vision/tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'qwen3.8:27b-mlx',
    label: 'Qwen 3.8 (27B-MLX)',
    description: 'Alibaba Qwen 3.8 27B-MLX via Ollama · 262k context · vision/tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'qwen3.8-flash-next:125b-mlx',
    label: 'Qwen 3.8 Flash Next (125B-MLX)',
    description:
      'Alibaba Qwen 3.8 Flash Next 125B-MLX (6B active) via Ollama · 262k context · vision/tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'gemma3:4b',
    label: 'Gemma 3 (4B Param)',
    description: 'Google Gemma 3 4B via Ollama · 131k context · vision',
    ultraTaskSupported: true
  },
  {
    id: 'gemma4:12b',
    label: 'Gemma 4 (12B Param)',
    description: 'Google Gemma 4 12B via Ollama · 262k context',
    ultraTaskSupported: true
  },
  {
    id: 'gemma4:31b-mlx',
    label: 'Gemma 4 (31B-MLX)',
    description: 'Google Gemma 4 31B-MLX via Ollama · 262k context',
    ultraTaskSupported: true
  },
  {
    id: 'ornith:9b',
    label: 'Ornith 1.0 (9B Param)',
    description: 'Ornith 1.0 9B via Ollama · 262k context · agentic coding',
    ultraTaskSupported: true
  },
  {
    id: 'ornith:35b',
    label: 'Ornith 1.0 (35B Param)',
    description: 'Ornith 1.0 35B via Ollama · 262k context · agentic coding',
    ultraTaskSupported: true
  },
  {
    id: 'ornith-1.5:9b',
    label: 'Ornith 1.5 (9B Param)',
    description: 'Ornith 1.5 9B via Ollama · 262k context · agentic coding',
    ultraTaskSupported: true
  },
  {
    id: 'ornith-1.5:35b',
    label: 'Ornith 1.5 (35B Param)',
    description: 'Ornith 1.5 35B via Ollama · 262k context · agentic coding',
    ultraTaskSupported: true
  },
  {
    id: 'laguna-xs-2.1:q8_0',
    label: 'Laguna XS 2.1 (33B-A3B Q8)',
    description: 'Poolside Laguna XS 2.1 33B-A3B Q8 via Ollama · 262k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'gpt-oss:20b',
    label: 'GPT OSS (20B Param)',
    description: 'OpenAI gpt-oss 20B via Ollama · 131k context',
    ultraTaskSupported: true
  },
  {
    id: 'lfm2.5-thinking:1.2b',
    label: 'LFM 2.5 Thinking (1.2B Param)',
    description: 'Liquid LFM2.5 Thinking 1.2B via Ollama · 128k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'lfm2.5:8b',
    label: 'LFM 2.5 (8B-A1B)',
    description: 'Liquid LFM2.5 8B-A1B via Ollama · 128k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'minicpm-v4.5:8b',
    label: 'MiniCPM-V 4.5 (8B Param)',
    description: 'MiniCPM-V 4.5 8B via Ollama · 40k context · vision/tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'granite4:3b',
    label: 'Granite 4.0 (3B Param)',
    description: 'IBM Granite 4.0 3B via Ollama · 131k context · tools',
    ultraTaskSupported: true
  },
  {
    id: 'granite4.1:3b',
    label: 'Granite 4.1 (3B Param)',
    description: 'IBM Granite 4.1 3B via Ollama · 131k context · tools',
    ultraTaskSupported: true
  },
  {
    id: 'granite4.1:30b',
    label: 'Granite 4.1 (30B Param)',
    description: 'IBM Granite 4.1 30B via Ollama · 131k context · tools',
    ultraTaskSupported: true
  },
  {
    id: 'granite4.2:3b',
    label: 'Granite 4.2 (3B Param)',
    description: 'IBM Granite 4.2 3B via Ollama · 131k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'granite4.2:8b',
    label: 'Granite 4.2 (8B Param)',
    description: 'IBM Granite 4.2 8B via Ollama · 131k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'granite4.2:30b',
    label: 'Granite 4.2 (30B Param)',
    description: 'IBM Granite 4.2 30B via Ollama · 131k context · tools/thinking',
    ultraTaskSupported: true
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
    description: 'NVIDIA Nemotron 3 Nano 4B via Ollama · 262k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'nemotron3:33b',
    label: 'Nemotron 3 Nano Omni (33B Param)',
    description: 'NVIDIA Nemotron 3 Nano Omni 33B via Ollama · 131k context · vision/tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'nemotron-3.5-lightning:30b-mlx',
    label: 'Nemotron 3.5 Lightning (30B-MLX)',
    description:
      'NVIDIA Nemotron 3.5 Lightning 30B-MLX via Ollama · 262k context · tools/thinking · 3B active · always-on agents',
    ultraTaskSupported: true
  },
  {
    id: 'devstral-small-2:24b',
    label: 'Devstral Small 2 (24B Param)',
    description:
      'Mistral Devstral Small 2 24B via Ollama · 393k context · vision/tools · agentic coding',
    ultraTaskSupported: true
  },
  {
    id: 'mistral-medium-3.5:128b',
    label: 'Mistral Medium 3.5 (128B Param)',
    description:
      'Mistral Medium 3.5 128B via Ollama · 262k context · vision/tools/thinking · agentic coding',
    ultraTaskSupported: true
  },
  {
    id: 'ministral-3:3b',
    label: 'Ministral 3 (3B Param)',
    description: 'Mistral Ministral 3 3B via Ollama · 262k context · vision/tools',
    ultraTaskSupported: true
  },
  {
    id: 'ministral-3:14b',
    label: 'Ministral 3 (14B Param)',
    description: 'Mistral Ministral 3 14B via Ollama · 262k context · vision/tools',
    ultraTaskSupported: true
  },
  {
    id: 'muse-glimmer:30b-mlx',
    label: 'Muse Glimmer (30B-MLX)',
    description:
      'Meta Muse Glimmer 30B-MLX via Ollama · 131k context · vision/tools/thinking · agentic',
    ultraTaskSupported: true
  },
  {
    id: 'llama3.1:8b',
    label: 'Llama 3.1 (8B Param)',
    description: 'Meta Llama 3.1 8B via Ollama · 131k context · tools',
    ultraTaskSupported: true
  },
  {
    id: 'deepseek-r1:1.5b',
    label: 'R1 (1.5B Param)',
    description: 'DeepSeek R1 Distill Qwen 1.5B via Ollama · 131k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'deepseek-r1:8b',
    label: 'R1 (8B Param)',
    description: 'DeepSeek R1 0528 8B via Ollama · 131k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'rnj-1',
    label: 'Rnj-1 (8B Param)',
    description: 'Essential AI Rnj-1 8B via Ollama · 33k context · tools · agentic coding',
    ultraTaskSupported: true
  },
  {
    id: 'glm-4.7-flash:q4_K_M',
    label: 'GLM-4.7-Flash (30B-A3B Q4)',
    description: 'Z.ai GLM-4.7-Flash 30B-A3B Q4 via Ollama · 203k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'north-mini-code-1.0:q4_K_M',
    label: 'North Mini Code 1.0 (30B-A3B Q4)',
    description: 'Cohere North Mini Code 1.0 30B-A3B Q4 via Ollama · 500k context · tools/thinking',
    ultraTaskSupported: true
  },
  {
    id: 'llama3.2:3b',
    label: 'Llama 3.2 (3B Param)',
    description: 'Meta Llama 3.2 3B via Ollama · 131k context · tools',
    ultraTaskSupported: true
  },
  { id: 'custom', label: 'Custom model ID' }
]
const GEMINI_STATIC_MODELS = [
  { id: 'auto', label: 'Auto', ultraTaskSupported: true },
  { id: 'pro', label: 'Pro', ultraTaskSupported: true },
  { id: 'flash', label: 'Flash', ultraTaskSupported: true },
  { id: 'flash-lite', label: 'Flash Lite', isDefault: true, ultraTaskSupported: true }
]
const GEMINI_DEFAULT_MODEL = 'flash-lite'
const GROK_DEFAULT_MODEL = GROK_47_MODEL_ID
const GROK_STATIC_MODELS = [
  {
    id: GROK_DEFAULT_MODEL,
    // Grok 4.7 ships as a standard/Fast PAIR (two wire ids), unlike 4.6's
    // single permanently-Fast row. The standard row is the seat default.
    label: 'Grok 4.7',
    description: '500K context - low/medium/high/extra-high reasoning',
    isDefault: true,
    supportedReasoningEfforts: [...GROK_47_REASONING_EFFORTS],
    defaultReasoningEffort: GROK_47_DEFAULT_REASONING_EFFORT,
    ultraTaskSupported: true
  },
  {
    id: GROK_47_FAST_MODEL_ID,
    label: 'Grok 4.7 Fast',
    description: '500K context - low/medium/high/extra-high reasoning',
    supportedReasoningEfforts: [...GROK_47_REASONING_EFFORTS],
    defaultReasoningEffort: GROK_47_DEFAULT_REASONING_EFFORT,
    ultraTaskSupported: true
  },
  {
    id: GROK_46_MODEL_ID,
    // Direct Grok CLI models run permanently in Fast mode, so the label
    // distinguishes them from Cursor's separately toggled resale rows.
    label: 'Grok 4.6 Fast',
    description: '500K context - low/medium/high/extra-high reasoning',
    supportedReasoningEfforts: [...GROK_46_REASONING_EFFORTS],
    defaultReasoningEffort: GROK_46_DEFAULT_REASONING_EFFORT,
    ultraTaskSupported: true
  },
  {
    id: GROK_45_MODEL_ID,
    label: 'Grok 4.5 Fast',
    description: '500K context - low/medium/high reasoning',
    supportedReasoningEfforts: [...GROK_45_REASONING_EFFORTS],
    defaultReasoningEffort: GROK_45_DEFAULT_REASONING_EFFORT,
    ultraTaskSupported: true
  }
  // Grok Composer 2.5 Fast was RETIRED from the lineup by the user on
  // 2026-09-18. This was xAI's resale row and says nothing about Cursor's own
  // `composer-2.5` / `composer-2.5-fast` pair, which is untouched. Persisted
  // grok seats migrate to Grok 4.7 in normalizeCliProviderModel below; the
  // context-window and display-name rows stay so saved chats keep their label.
]
// Mistral Vibe seat rows. Sourced from the CLI's own bundled catalogue
// (vibe/core/config/vibe_schema.py DEFAULT_MODELS, v2.25.0) plus the
// GrowthBook-injected hosted GLM-5.2 extra. Vibe exposes each model under an
// ALIAS over ACP; aliases are the ids `session/set_config_option` accepts.
//
// Medium 3.5 is the Vibe 2.25 default and the documented successor of hosted
// Devstral 2 / Devstral Small (retired from the API). Hosted Devstral rows are
// omitted from the picker; stale stored ids remap via normalizeMistralModel.
//
// Vibe's other bundled entry, `local` (TUI: "Devstral (local)"), is a llamacpp
// backend on 127.0.0.1:8080. It is deliberately absent: local inference is
// Ollama's lane here (`devstral-small-2:24b`).
const MISTRAL_STATIC_MODELS = [
  {
    id: MISTRAL_MODEL_MEDIUM,
    label: 'Mistral Medium 3.5',
    description: '256K context - flagship, $1.50/$7.50 per Mtok',
    isDefault: true,
    supportedReasoningEfforts: [...MISTRAL_REASONING_EFFORTS],
    defaultReasoningEffort: MISTRAL_DEFAULT_REASONING_EFFORT,
    ultraTaskSupported: true
  },
  {
    id: 'glm-5-2',
    label: 'GLM-5.2 (Mistral Hosted)',
    description: '1M context - $1.40/$4.40 per Mtok',
    supportedReasoningEfforts: [...MISTRAL_REASONING_EFFORTS],
    // GLM-5.2's Vibe-native default is `high` (not the shared `medium`), so
    // default to it. Every effort in the ladder above maps 1:1 onto Vibe's
    // `thinking` config option via normalizeMistralThinkingLevel.
    defaultReasoningEffort: 'high',
    ultraTaskSupported: true
  },
  {
    // Added 2026-09-21: the Vibe-subscription GLM-5.3, mirroring the `glm-5-2`
    // subscription extra. Listed in MISTRAL_SUBSCRIPTION_MODELS, so no key
    // glyph. Price/window carried forward from 5.2; default `high` like 5.2.
    id: 'glm-5-3',
    label: 'GLM-5.3 (Mistral Hosted)',
    description: '1M context - $1.40/$4.40 per Mtok',
    supportedReasoningEfforts: [...MISTRAL_REASONING_EFFORTS],
    defaultReasoningEffort: 'high',
    ultraTaskSupported: true
  },
  {
    // Added 2026-10-06: Mistral Large 4 ("Le Chonk"), public preview on the API
    // only, so it is absent from MISTRAL_SUBSCRIPTION_MODELS and carries the key
    // glyph. 1.05T-total / 49B-active MoE with image input. Window is the
    // 524,288 that api.mistral.ai/v1/models reports. The price is the launch
    // discount (billing name `mistral-large-4-0-launch-discount`); list is
    // $1.36/$4.18. docs.mistral.ai lists adjustable `reasoning_effort`, and
    // Vibe sends medium/high/max as `high`, so `high` is the honest default.
    id: 'mistral-large-4',
    label: 'Mistral Large 4',
    description: '524K context - "Le Chonk" flagship, $0.68/$2.09 per Mtok at launch',
    supportedReasoningEfforts: [...MISTRAL_REASONING_EFFORTS],
    defaultReasoningEffort: 'high',
    ultraTaskSupported: true
  },
  {
    ...MISTRAL_LARGE_4_VIBE_ROW,
    supportedReasoningEfforts: [...MISTRAL_REASONING_EFFORTS],
    ultraTaskSupported: true
  },
  ...[MISTRAL_DEEPSEEK_API_ROW, MISTRAL_DEEPSEEK_VIBE_ROW].map((row) => ({
    ...row,
    supportedReasoningEfforts: MISTRAL_DEEPSEEK_THINKING_LEVELS.map((reasoningEffort) => ({
      reasoningEffort
    })),
    ultraTaskSupported: true as const
  })),
  {
    // Added 2026-09-18 as the API-KEY ONLY GLM-5.3; renamed 2026-09-21 to
    // `via Mistral` when the Vibe-subscription `glm-5-3` row above landed, so
    // the two lanes mirror the 5.2 pair. Still absent from
    // MISTRAL_SUBSCRIPTION_MODELS, so the row carries the key glyph. The
    // `zai-` prefix keeps it off Devin's `glm-5-3` and the new Vibe row.
    //
    // Price and window are both CARRIED FORWARD from the 5.2 deployment and
    // are not independently verified — Mistral has published no GLM-5.3 page
    // yet. The rate row exists because providerApiRatesTable requires every
    // offered model to have one; see its note in ProviderRateService.
    id: 'zai-glm-5-3',
    label: 'GLM-5.3 (via Mistral)',
    description: '1M context - $1.40/$4.40 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: MISTRAL_GLM_54_MODEL_ID,
    label: 'GLM-5.4 (via Mistral)',
    description: '1M context - image input - EU API',
    supportedReasoningEfforts: MISTRAL_GLM_54_REASONING_EFFORTS.map((reasoningEffort) => ({
      reasoningEffort
    })),
    defaultReasoningEffort: 'high',
    ultraTaskSupported: true
  },
  {
    id: 'mistral-large-2512',
    label: 'Mistral Large 3',
    description: '262K context - flagship, $0.50/$1.50 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'zai-glm-5-2',
    label: 'GLM-5.2 (via Mistral)',
    description: '1M context - $1.40/$4.40 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'codestral-2508',
    label: 'Codestral (Aug 2025)',
    description: '131K context - coding-tuned, $0.30/$0.90 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'mistral-small-2603',
    label: 'Mistral Small 4',
    description: '256K context - $0.15/$0.60 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'labs-leanstral-1-5',
    label: 'Leanstral 1.5 (Labs)',
    description: '262K context - free research tier',
    ultraTaskSupported: true
  },
  {
    id: 'mistral-medium-latest',
    label: 'Mistral Medium (Latest)',
    description: '262K context - flagship, $1.50/$7.50 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'mistral-medium-2508',
    label: 'Mistral Medium 3.1',
    description: '262K context - $0.40/$2.00 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'mistral-medium-2505',
    label: 'Mistral Medium 3',
    description: '131K context - $0.40/$2.00 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'ministral-14b-2512',
    label: 'Ministral 3 (14B)',
    description: '262K context - $0.20/$0.20 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'ministral-8b-2512',
    label: 'Ministral 3 (8B)',
    description: '262K context - $0.15/$0.15 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'ministral-3b-2512',
    label: 'Ministral 3 (3B)',
    description: '262K context - $0.10/$0.10 per Mtok',
    ultraTaskSupported: true
  }
]
// Muse Code CLI seat. Rows mirror the visible entries in the CLI's own catalogue.
// That catalogue (~/.local/share/muse/model-catalog/<provider>__p<profile>.json)
// carries `is_current` + `visibility`, so lifecycle is PROVIDER-PUBLISHED — do not add
// a hand-kept retirement table like PI_MODEL_RETIREMENTS. Metadata comes from
// that catalogue, never the web: the true context limit is 1,007,997, not the
// widely-quoted 1,048,576.
//
// The contributor rows are selectable but deliberately not TaskWraith's default:
// their discount comes with the catalogue's product-improvement data-use notice,
// so the user must choose one rather than being opted in by a default migration.
//
// Wonder 1.0 and Wonder Full 1.0 (catalogue release_date 2026-10-12) lead the
// list in the CLI's own order. TaskWraith retains its Spark 1.2 seat default;
// moving the default is a separate, user-decided change.
// Pricing per Meta's Model API page (verified 2026-09-02) is identical for 1.2
// and 1.3.
//
// The ids must stay byte-identical to MUSE_DEFAULT_MODELS in the renderer's
// providerModelDefaults.ts — providerFallthroughGuards compares the two sides
// and a divergence means the picker and the run disagree.
const MUSE_STATIC_MODELS = [
  {
    id: 'muse-wonder-1.0',
    label: 'Muse Wonder 1.0',
    description: '1M context - $4.00/$20.00 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'muse-wonder-full-1.0',
    label: 'Muse Wonder Full 1.0',
    description: '1M context - advanced coding and long-running agents',
    ultraTaskSupported: true
  },
  {
    id: MUSE_EMBER_MODEL_ID,
    label: 'Muse Ember 1.0',
    description: '1M context - efficient coding and agent tasks',
    ultraTaskSupported: true
  },
  {
    id: 'muse-spark-1.3',
    label: 'Muse Spark 1.3',
    description: '1M context - $1.25/$4.25 per Mtok',
    ultraTaskSupported: true
  },
  {
    id: 'muse-spark-1.3-contributor',
    label: 'Muse Contributor Spark 1.3',
    description: '1M context - $0.10/$0.20 per Mtok - content may be used for product improvement',
    ultraTaskSupported: true
  },
  {
    id: 'muse-spark-1.2',
    label: 'Muse Spark 1.2',
    description: '1M context - $1.25/$4.25 per Mtok',
    isDefault: true,
    ultraTaskSupported: true
  },
  {
    id: 'muse-spark-1.2-contributor',
    label: 'Muse Contributor Spark 1.2',
    description: '1M context - $0.10/$0.20 per Mtok - content may be used for product improvement',
    ultraTaskSupported: true
  }
]
/** Read off the catalogue's own `isDefault` row so the seat default has one
 *  owner: moving the flag moves the resolution with it. */
const MUSE_DEFAULT_MODEL =
  MUSE_STATIC_MODELS.find((model) => model.isDefault)?.id ?? MUSE_STATIC_MODELS[0].id
// Devin's rows are one per model family the CLI itself enumerates
// (`devin models list --format json`), curated once in the shared
// devinModelCatalog.ts so this side, the renderer's providerModelDefaults.ts,
// and the Host catalogue read one list — providerFallthroughGuards compares
// main and renderer and a divergence means the picker and the run disagree.
// The reasoning ladder is the family's variant set; the run folds the chosen
// level into `devin acp --model <family>-<level>` (resolveDevinVariantId).
const DEVIN_STATIC_MODELS = DEVIN_MODEL_CATALOG.map((family) => {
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
})
const KIMI_DEFAULT_MODEL = KIMI_K28_MODEL_ID
// Kimi CLI's --model option resolves configured model aliases, not raw API
// model ids. OAuth-managed Kimi Code models use the stable `kimi-code/` key
// namespace in ~/.kimi-code/config.toml; passing only `kimi-for-coding` leaves the
// CLI without an LLM even though that is the correct third-party API model id.
const KIMI_CLI_MODEL_IDS = new Set([
  ...KIMI_STATIC_MODELS.map((model) => model.id),
  KIMI_STANDARD_CLI_MODEL,
  KIMI_HIGHSPEED_CLI_MODEL,
  KIMI_K31_PRO_CLI_MODEL
])
const KIMI_CLI_MODEL_ALIASES = new Map<string, string>([
  ['default', KIMI_DEFAULT_MODEL],
  ['cli-default', KIMI_DEFAULT_MODEL],
  ['custom', KIMI_DEFAULT_MODEL],
  ['best', KIMI_DEFAULT_MODEL],
  ['kimi-latest', KIMI_DEFAULT_MODEL],
  ['kimi-code', KIMI_DEFAULT_MODEL],
  [KIMI_STANDARD_API_MODEL, KIMI_K28_MODEL_ID],
  [KIMI_STANDARD_CLI_MODEL, KIMI_K28_MODEL_ID],
  // Highspeed became its own picker row on 2026-09-11. Both upstream spellings
  // resolve to it so a seat that reached it through the retired Fast tier lands
  // on the row instead of silently falling back to the standard route.
  [KIMI_HIGHSPEED_API_MODEL, KIMI_K27_HIGHSPEED_MODEL_ID],
  [KIMI_HIGHSPEED_CLI_MODEL, KIMI_K27_HIGHSPEED_MODEL_ID],
  // K3.1 Pro's raw API id and managed CLI alias resolve to the canonical
  // TaskWraith id; 'kimi-k3.1-pro' itself passes through via KIMI_CLI_MODEL_IDS.
  [KIMI_K31_PRO_API_MODEL, KIMI_K31_PRO_MODEL_ID],
  [KIMI_K31_PRO_CLI_MODEL, KIMI_K31_PRO_MODEL_ID],
  // Both K3 routes were retired for K3.1 Pro on 2026-10-27 (user decision).
  // Every spelling a saved chat, scheduled run, or Ensemble seat may carry
  // moves forward; the shared Low/High/Max axis keeps its effort valid.
  [KIMI_K3_MODEL_ID, KIMI_K31_PRO_MODEL_ID],
  [KIMI_K3_API_MODEL, KIMI_K31_PRO_MODEL_ID],
  [KIMI_K3_CLI_MODEL, KIMI_K31_PRO_MODEL_ID],
  [KIMI_K3_256K_MODEL_ID, KIMI_K31_PRO_MODEL_ID],
  [KIMI_K3_256K_API_MODEL, KIMI_K31_PRO_MODEL_ID],
  [KIMI_K3_256K_CLI_MODEL, KIMI_K31_PRO_MODEL_ID],
  ['kimi-k2.7', KIMI_DEFAULT_MODEL],
  // The retired combined row. Its standard tier is exactly today's K2.8 route.
  [KIMI_K27_MODEL_ID, KIMI_DEFAULT_MODEL],
  ['kimi-k2.7-code-thinking', KIMI_DEFAULT_MODEL],
  ['kimi-k2.7-thinking', KIMI_DEFAULT_MODEL],
  ['kimi-k2.6', KIMI_DEFAULT_MODEL],
  ['kimi-k2.6-thinking', KIMI_DEFAULT_MODEL],
  ['kimi-k2', KIMI_DEFAULT_MODEL],
  ['kimi-k2-1t', KIMI_DEFAULT_MODEL],
  ['kimi-thinking-preview', KIMI_DEFAULT_MODEL],
  ['kimi-k2.5', KIMI_DEFAULT_MODEL],
  ['kimi-k2-thinking-turbo', KIMI_DEFAULT_MODEL],
  ['kimi-k2-thinking', KIMI_DEFAULT_MODEL],
  ['kimi-k2-turbo-preview', KIMI_DEFAULT_MODEL],
  ['kimi-k2-0905-preview', KIMI_DEFAULT_MODEL],
  ['kimi-k2-0711-preview', KIMI_DEFAULT_MODEL],
  ['kimi-k2-0905', KIMI_DEFAULT_MODEL],
  ['kimi-k2-0711', KIMI_DEFAULT_MODEL],
  ['kimi-k2-turbo', KIMI_DEFAULT_MODEL]
])

/**
 * K2.8 Preview and both K3 routes share Kimi's Low/High/Max axis and default to
 * Max; K2.7 Code Highspeed has no configurable effort axis at all.
 */
export function normalizeKimiReasoningEffort(
  model?: string | null,
  effort?: string | null
): KimiK3ReasoningEffort | null {
  const runtimeModel = isKimiManagedRuntimeModelId(model)
  if (!runtimeModel && !kimiModelSupportsReasoningEfforts(model)) return null
  const normalized = String(effort || '')
    .trim()
    .toLowerCase()
  return KIMI_K3_REASONING_EFFORTS.includes(
    normalized as KimiK3ReasoningEffort
  )
    ? (normalized as KimiK3ReasoningEffort)
    : runtimeModel ? null : 'max'
}

/** Value exposed by Kimi Code's ACP `thinking` session config option. */
export function kimiAcpThinkingConfigValue(model?: string | null, effort?: string | null): string {
  return normalizeKimiReasoningEffort(model, effort) || 'on'
}

/**
 * Terminal arm for the static catalogue switch. Unreachable through a typed
 * caller — that is what the `never` parameter buys — so arriving here at
 * runtime means an untyped seam (IPC, a persisted settings string) handed us a
 * provider this catalogue has never heard of.
 *
 * This replaced a ternary chain whose terminal arm was `GEMINI_STATIC_MODELS`.
 * That shape does not fail typecheck, so three separate seats (Pi, Mistral,
 * Muse) each silently resolved GEMINI model ids on their own runs, and only
 * `providerFallthroughGuards` ever caught it. Do not reintroduce a defaulting
 * arm here: a wrong-but-plausible model id is exactly the failure this guard
 * exists to stop.
 */
function reportUnhandledStaticProviderCatalogue(provider: never): never[] {
  const message =
    `[StaticProviderModels] No static catalogue for provider "${String(provider)}". ` +
    'Add a case to the switch in StaticProviderModels.ts — do NOT add a ' +
    'defaulting arm.'
  // Dev and test: fail loudly. The bug class is defined by looking correct, so
  // the guard must be impossible to read past.
  if (process.env.NODE_ENV !== 'production') throw new Error(message)
  // Production: an empty catalogue is honest ("we have no rows for this") and
  // recoverable. Returning another provider's rows is neither.
  console.error(message)
  return []
}

function staticRowsForProvider(provider: ProviderId, options: StaticProviderModelOptions) {
  switch (provider) {
    case 'codex':
      return activeCodexModelRows(CODEX_STATIC_MODELS, options.now)
    case 'claude':
      return CLAUDE_STATIC_MODELS
    case 'kimi':
      return KIMI_STATIC_MODELS
    case 'ollama':
      return OLLAMA_STATIC_MODELS.map((row) => ({ ...row, source: 'suggested' as const }))
    case 'gemini':
      return GEMINI_STATIC_MODELS
    case 'grok':
      return GROK_STATIC_MODELS
    case 'cursor':
      return []
    case 'mistral':
      // The Mistral rows carry the same lifecycle dates as the Pi seat's, so
      // a model Mistral has taken offline leaves the picker while a model
      // with a published future date stays and shows when it goes.
      return activePiModelRows(MISTRAL_STATIC_MODELS, options.now)
    case 'muse':
      return MUSE_STATIC_MODELS
    case 'devin':
      // A free Devin plan may dispatch only SWE-1.6 Slow. Offering the other
      // 24 families would advertise rows the account cannot run; withholding
      // them on an UNKNOWN plan would strip a paying seat, so the filter acts
      // only on a positively observed free plan.
      return filterDevinModelsForPlan(DEVIN_STATIC_MODELS, { freePlan: options.devinFreePlan })
    case 'pi':
      return piStaticModelRows(options.now)
    case 'antigravity':
      // Official agy-CLI rows stay discovery-owned (S4), but the BYO-key
      // gemini-api sub-lane gets a deterministic static floor so ensemble
      // catalogs and fallbacks are never model-less. The `gemini-api:` prefix
      // is load-bearing — dispatch routes on it.
      return ANTIGRAVITY_GEMINI_API_STATIC_MODELS
    default:
      return reportUnhandledStaticProviderCatalogue(provider)
  }
}

export function getStaticProviderModels(
  provider: ProviderId,
  options: StaticProviderModelOptions = {}
) {
  const models = staticRowsForProvider(provider, options)
  if (!options.includePreviewModels) return models
  const previews = previewModelsForProvider(provider)
  if (previews.length === 0) return models
  // PREVIEW_MODEL_CATALOG is empty since the GPT-5.6 trio graduated to
  // first-class CODEX_STATIC_MODELS rows (2026-07-09), so this path is
  // currently inert — kept for the NEXT preview family: codex previews lead
  // the list; other providers append previews after their static rows.
  return provider === 'codex'
    ? [...previews.map(previewModelForPicker), ...models]
    : [...models, ...previews.map(previewModelForPicker)]
}

export function normalizeCliProviderModel(provider: ProviderId, model?: string | null): string {
  const trimmed = typeof model === 'string' ? model.trim() : ''
  const lowered = trimmed.toLowerCase()
  if (provider === 'codex') {
    return normalizeCodexModel(trimmed)
  }
  if (provider === 'kimi') {
    if (!lowered) return KIMI_DEFAULT_MODEL
    const alias = KIMI_CLI_MODEL_ALIASES.get(lowered)
    if (alias) return alias
    if (KIMI_CLI_MODEL_IDS.has(lowered) || isKimiManagedRuntimeModelId(trimmed)) return trimmed
    return KIMI_DEFAULT_MODEL
  }
  if (provider === 'ollama') {
    if (!trimmed || trimmed === 'cli-default' || trimmed === 'auto' || trimmed === 'default') {
      return OLLAMA_STATIC_MODELS[0].id
    }
    return trimmed
  }
  if (provider === 'grok') {
    if (!trimmed || lowered === 'cli-default' || lowered === 'default') return GROK_DEFAULT_MODEL
    if (lowered === 'grok-build' || lowered === 'grok-build-0.1') return GROK_DEFAULT_MODEL
    // Retired 2026-09-18. Must precede the `grok` passthrough below, which
    // would otherwise hand the retired id straight back to the seat.
    if (lowered === 'grok-composer-2.5-fast') return GROK_DEFAULT_MODEL
    if (lowered.startsWith('grok')) return trimmed
    return GROK_DEFAULT_MODEL
  }
  if (provider === 'cursor') {
    if (!trimmed || lowered === 'cli-default' || lowered === 'default') return 'composer-2.5-fast'
    if (trimmed.startsWith('composer-')) return trimmed
    // A seat still pinned to the retired Cursor Grok 4.5 row keeps its Grok
    // intent by moving to 4.6 (a superset ladder), rather than silently
    // becoming Composer.
    const migrated = migrateRetiredCursorGrokModelId(trimmed)
    if (migrated) return migrated
    if (isCursorGrokModelId(trimmed)) {
      return cursorGrokBaseModelId(trimmed) || 'composer-2.5-fast'
    }
    return 'composer-2.5-fast'
  }
  if (provider === 'gemini') {
    if (!trimmed || lowered === 'cli-default' || lowered === 'default') return GEMINI_DEFAULT_MODEL
    return trimmed
  }
  if (provider === 'mistral') {
    // Delegated so the seat has exactly ONE model normalizer. It clamps rather
    // than passing unknown ids through, which is stricter than grok/gemini for
    // two reasons: an unrecognised id is rejected by
    // `session/set_config_option` mid-turn (leaving the session silently on
    // whatever the model default was), and a `mistral/<model>` wire id
    // belonging to the Pi BYOK upstream — a DIFFERENT provider that merely
    // shares the string 'mistral' — must never be forwarded here.
    if (!trimmed || lowered === 'cli-default' || lowered === 'default') {
      return MISTRAL_DEFAULT_MODEL
    }
    return normalizeMistralModel(trimmed)
  }
  if (provider === 'pi') {
    // Unknown ids clamp to the curated default: the wall in PiModelPolicy is
    // the real gate at dispatch, but normalize should never emit an id the
    // picker would not offer (exact-case membership — pi model ids are
    // case-sensitive, e.g. MiniMax-M3).
    if (!trimmed || lowered === 'cli-default' || lowered === 'default') {
      return PI_DEFAULT_MODEL_WIRE_ID
    }
    const canonicalModel = canonicalPiWireModelId(trimmed)
    return PI_MODEL_WIRE_IDS.has(canonicalModel) || isPiXiaomiUltraspeedWireId(canonicalModel)
      ? canonicalModel : PI_DEFAULT_MODEL_WIRE_ID
  }
  if (provider === 'antigravity') {
    // S3 intentionally has no static AntiGravity model catalogue. Preserve a
    // provider-reported/model-payload value for the official CLI and use the
    // honest CLI-default sentinel until S4 owns authenticated discovery.
    if (!trimmed || lowered === 'cli-default' || lowered === 'default' || lowered === 'auto') {
      return 'cli-default'
    }
    return trimmed
  }
  if (provider === 'claude') {
    if (claudeRuntimeWireModelId(trimmed)) return trimmed
    if (
      !trimmed ||
      lowered === 'cli-default' ||
      lowered === 'default' ||
      lowered === 'custom' ||
      lowered === 'best'
    ) {
      return CLAUDE_DEFAULT_MODEL
    }
    if (isPreviewModelPlaceholder(lowered)) return CLAUDE_DEFAULT_MODEL
    // Any stale preview-namespaced id (e.g. a persisted
    // `preview:anthropic:claude-sonnet-5` from before Sonnet 5 went GA) maps
    // to the concrete default — it is never a valid CLI/SDK model name.
    if (lowered.startsWith('preview:')) return CLAUDE_DEFAULT_MODEL
    // Bare `fable` follows the current Fable release; the previous release
    // stays reachable by its concrete id (claude-fable-5-1, Legacy row).
    if (lowered === 'fable') return 'claude-fable-5-2'
    if (lowered === 'mythos') return 'claude-mythos-5'
    if (['sonnet', 'opus', 'haiku'].includes(lowered)) return lowered
    if (trimmed.startsWith('claude-')) {
      // The `-1m` suffix is an TaskWraith-internal marker for the 1M-context
      // variant — it drives the context-window meter (contextWindows.ts) and
      // the rate table, but it is NOT a real Claude CLI/SDK model name. The
      // CLI only accepts the base id (e.g. `claude-opus-4-8`), so `--model
      // claude-opus-4-8-1m` fails with "model not found". Strip it here so the
      // base model is dispatched (the 1M window is entitlement-based on the
      // base model, not a distinct model id).
      return trimmed.endsWith('-1m') ? trimmed.slice(0, -'-1m'.length) : trimmed
    }
  }
  if (provider === 'muse') {
    // Muse had no branch here, so a sentinel fell through to the generic tail
    // and became `'default'` — another sentinel, not a model. `'cli-default'`
    // is TaskWraith-internal and is not a Muse model id: the exec lane strips
    // it (`resolveModelArg` in MuseCliArgs), but the MSP lane forwarded it
    // verbatim as `session/start`'s modelId and the turn died. Resolve it to
    // the concrete catalogue default instead, so no run, record or picker ever
    // carries the sentinel where a model id belongs.
    if (!trimmed || lowered === 'cli-default' || lowered === 'default' || lowered === 'auto') {
      return MUSE_DEFAULT_MODEL
    }
    return trimmed
  }
  if (provider === 'devin') {
    // Sentinels — including a legacy 'cli-default' selection — resolve to the
    // catalogue default and catalogue ids canonicalise; anything else passes
    // through verbatim so a custom id reaches `devin acp --model <id>` exactly
    // as typed and fails visibly at the CLI rather than being substituted here.
    return normalizeDevinModelId(trimmed)
  }
  if (!trimmed || trimmed === 'cli-default' || trimmed === 'custom' || trimmed === 'best')
    return 'default'
  return trimmed || 'default'
}

export function appendKimiThinkingArgs(args: string[], kimiThinking?: boolean | null): void {
  args.push(kimiThinking === false ? '--no-thinking' : '--thinking')
}

function kimiCliModelArg(model: string, serviceTier?: string | null): string | null {
  return kimiCliModelAlias(model, serviceTier)
}

/** Exact model value understood by Kimi Code's ACP config picker. Unlike the
 * CLI argv helper, this must be explicit for the default model because a
 * resumed session's persisted model takes precedence over process defaults. */
export function kimiAcpModelConfigValue(model: string, serviceTier?: string | null): string {
  return kimiExplicitCliModelAlias(model, serviceTier)
}

export function appendKimiModelArgs(
  args: string[],
  model: string,
  serviceTier?: string | null
): void {
  const cliModel = kimiCliModelArg(model, serviceTier)
  if (cliModel) args.push('--model', cliModel)
}

export function claudePermissionModeForApproval(approvalMode?: string): string {
  if (approvalMode === 'plan') return 'plan'
  return 'acceptEdits'
}

export function normalizeCodexModel(model?: string | null): string {
  const trimmed = typeof model === 'string' ? model.trim() : ''
  // A stale preview:… placeholder id (persisted before the GPT-5.6 trio became
  // selectable) maps to its concrete slug, not to the default model.
  const placeholderConcrete = concreteModelForPreviewPlaceholder(trimmed)
  if (placeholderConcrete) return placeholderConcrete
  if (
    !trimmed ||
    ['cli-default', 'auto', 'pro', 'flash', 'flash-lite', 'custom'].includes(trimmed) ||
    isPreviewModelPlaceholder(trimmed)
  ) {
    // Explicit default, NOT [0]: the GPT-6.2 pair leads CODEX_STATIC_MODELS,
    // while the default (GPT-6.1 Sol) is carried by CODEX_DEFAULT_MODEL_ID.
    return CODEX_DEFAULT_MODEL_ID
  }
  return trimmed
}

export function codexModelContextConfig(model?: string | null): CodexModelContextConfig | null {
  const config = CODEX_MODEL_CONTEXT_CONFIGS[normalizeCodexModel(model)]
  return config ? { ...config } : null
}

function previewModelForPicker(entry: PreviewModelCatalogEntry) {
  return {
    id: entry.id,
    label: entry.label,
    description: entry.description,
    disabled: entry.disabled,
    disabledReason: entry.disabledReason,
    hidden: false,
    runnable: entry.runnable,
    accessState: entry.accessState,
    previewFamily: entry.previewFamily,
    previewRole: entry.previewRole,
    ...(entry.supportedReasoningEfforts
      ? { supportedReasoningEfforts: entry.supportedReasoningEfforts }
      : {}),
    ...(entry.defaultReasoningEffort
      ? { defaultReasoningEffort: entry.defaultReasoningEffort }
      : {}),
    ...(entry.additionalSpeedTiers ? { additionalSpeedTiers: entry.additionalSpeedTiers } : {}),
    // Spread only when set, so a preview row that is not the default keeps the
    // exact shape it had before; declaring it here is what lets the merged
    // picker list be read for the flag at all (a static row's isDefault is
    // unreadable while one member of the union omits the property).
    ...(entry.isDefault ? { isDefault: entry.isDefault } : {})
  }
}
