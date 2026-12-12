import {
  MISTRAL_DEEPSEEK_API_ROW,
  MISTRAL_DEEPSEEK_VIBE_ROW,
  MISTRAL_LARGE_4_VIBE_ROW
} from '../../../shared/mistralModels'
import type { ProviderId } from '../../../main/store/types'
import { CODEX_63_ASTRA_MODEL } from '../../../shared/codexModelCatalog'
import {
  antigravityDisplayName,
  antigravityEffortForModelId
} from '../../../shared/antigravityAgyModelGrouping'
import { antigravityGeminiApiModelDisplayLabel } from '../../../shared/antigravityGeminiApiModelNaming'
import {
  CURSOR_GROK_46_BASE_MODEL_ID,
  GROK_46_MODEL_ID,
  GROK_47_FAST_MODEL_ID,
  GROK_47_MODEL_ID,
  cursorGrokBaseModelId
} from '../../../shared/grok45Models'
import { ollamaCloudModelDisplayName } from '../../../shared/ollamaModelAvailability'
import { resolvePiModelLabel } from '../../../shared/piBrandTable'
import {
  KIMI_K27_HIGHSPEED_MODEL_LABEL,
  KIMI_K27_MODEL_ID,
  KIMI_K28_MODEL_LABEL,
  KIMI_K3_256K_MODEL_LABEL,
  KIMI_K3_MODEL_LABEL,
  KIMI_K31_PRO_MODEL_LABEL,
  canonicalKimiTaskWraithModelId
} from '../../../shared/kimiModels'
import {
  DEVIN_DEFAULT_MODEL_ID,
  DEVIN_MODEL_LABELS,
  normalizeDevinModelId
} from '../../../shared/devinModelCatalog'

/**
 * 1.0.5-EW50 — Shared model-id → human-readable display name
 * resolver. Pre-EW50 only `welcomeUsageDashboard.ts` had a
 * humaniser, and it only mapped Kimi ids — every other provider
 * fell through to the raw CLI/API id (`gemini-3-flash-preview`,
 * `claude-opus-4-7`, `gpt-5.5`). The Favorite Model chip on the
 * dashboard and the Model Comparisons + Settings Model Usage
 * lists all surfaced these raw ids, which read as developer-y
 * noise. EW50 extracts the resolver into this module so both
 * surfaces share one mapping table.
 *
 * Mapping table is hand-built rather than algorithmic because:
 *   - Capitalisation is not derivable from the id alone (GPT vs
 *     Gemini vs Claude vs Kimi all have different conventions).
 *   - Preview / numeric suffixes vary across providers
 *     (`-preview`, `-1m`, `-thinking`, dated `-0711-preview`).
 *   - A wrong heuristic-derived label is worse than the raw id;
 *     a missing mapping just falls back to the id and reads as
 *     "unknown but readable".
 *
 * To add a new model: append to `KNOWN_MODEL_LABELS` with the
 * exact lower-cased id key. The `humaniseModelId` lookup is
 * case-insensitive on the key side.
 */

const KNOWN_MODEL_LABELS: Record<string, string> = {
  // ── Gemini ────────────────────────────────────────────────
  // Full API/CLI ids
  'gemini-3-flash-preview': 'Gemini 3 Flash Preview',
  'gemini-3-flash': 'Gemini 3 Flash',
  'gemini-3.1-pro-preview': 'Gemini 3.1 Pro Preview',
  'gemini-3.1-pro': 'Gemini 3.1 Pro',
  'gemini-3.1-flash-lite-preview': 'Gemini 3.1 Flash Lite Preview',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash Lite',
  'gemini-2.5-pro': 'Gemini 2.5 Pro',
  'gemini-2.5-flash': 'Gemini 2.5 Flash',
  'gemini-2.0-flash': 'Gemini 2.0 Flash',
  // Composer-side short ids (from `GEMINI_DEFAULT_MODELS`)
  auto: 'Gemini Auto',
  pro: 'Gemini Pro',
  flash: 'Gemini Flash',
  'flash-lite': 'Gemini Flash Lite',

  // ── Codex (GPT) ───────────────────────────────────────────
  [CODEX_63_ASTRA_MODEL.id]: CODEX_63_ASTRA_MODEL.label,
  'gpt-6.2-astra': 'GPT-6.2-Astra',
  'gpt-6.2-sol': 'GPT-6.2-Sol',
  'gpt-6-astra': 'GPT-6-Astra',
  'gpt-6.1-sol': 'GPT-6.1-Sol',
  'gpt-6.1-terra': 'GPT-6.1 Terra',
  'gpt-6-sol': 'GPT-6-Sol',
  'gpt-6-luna': 'GPT-6-Luna',
  'gpt-5.5': 'GPT-5.5',
  'gpt-5.4': 'GPT-5.4',
  'gpt-5.4-mini': 'GPT-5.4 Mini',
  'gpt-5.3-codex': 'GPT-5.3 Codex',
  'gpt-5.3-codex-spark': 'GPT-5.3 Codex Spark',
  'gpt-5.2': 'GPT-5.2',
  // Official hyphenated display names (GA 2026-07-09, upstream Codex catalog).
  'gpt-5.6-sol': 'GPT-5.6-Sol',
  'gpt-5.6-terra': 'GPT-5.6-Terra',
  'gpt-5.6-luna': 'GPT-5.6-Luna',
  // Stale pre-un-gate placeholder ids — kept so historical runs still render.
  'preview:openai:gpt-5.6:sol': 'GPT-5.6-Sol',
  'preview:openai:gpt-5.6:terra': 'GPT-5.6-Terra',
  'preview:openai:gpt-5.6:luna': 'GPT-5.6-Luna',

  // ── Claude ────────────────────────────────────────────────
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-sonnet-5': 'Claude Sonnet 5',
  'preview:anthropic:claude-sonnet-5': 'Claude Sonnet 5',
  'claude-fable-5-2': 'Claude Fable 5.2',
  'claude-fable-5-1': 'Claude Fable 5.1',
  'claude-fable-5': 'Claude Fable 5',
  'claude-fable-5-1m': 'Claude Fable 5 (1M)',
  'claude-mythos-5': 'Claude Mythos 5',
  'preview:anthropic:claude-fable-5': 'Claude Fable 5',
  'preview:anthropic:claude-mythos-5': 'Claude Mythos 5',
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-opus-5': 'Claude Opus 5',
  'claude-opus-4-8': 'Claude Opus 4.8',
  'claude-opus-4-8-1m': 'Claude Opus 4.8 (1M)',
  'claude-opus-4-7': 'Claude Opus 4.7',
  'claude-opus-4-7-1m': 'Claude Opus 4.7 (1M)',
  'claude-sonnet-4-6': 'Claude Sonnet 4.6',
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-haiku-4-5': 'Claude Haiku 4.5',
  'claude-opus-4-6': 'Claude Opus 4.6',
  // Composer-side short ids
  sonnet: 'Claude Sonnet',
  opus: 'Claude Opus',
  haiku: 'Claude Haiku',
  fable: 'Claude Fable',
  mythos: 'Claude Mythos',

  // ── Kimi (extends the original welcomeUsageDashboard.ts
  // mappings; includes the variants visible in the user's
  // Settings → Model usage list). The legacy K2.6 aliases remain
  // readable for historical usage rows; new dispatch defaults to
  // K2.8 Preview, with K3.1 Pro and Highspeed selectable alongside it. The two
  // K3 rows retired for K3.1 Pro on 2026-10-27 keep their labels for history.
  'kimi-k3.1-pro': KIMI_K31_PRO_MODEL_LABEL,
  'kimi-k3': KIMI_K3_MODEL_LABEL,
  'kimi-k3-256k': KIMI_K3_256K_MODEL_LABEL,
  'kimi-k2.8-preview': KIMI_K28_MODEL_LABEL,
  'kimi-k2.7-code-highspeed': KIMI_K27_HIGHSPEED_MODEL_LABEL,
  'kimi-k2.7-code': 'K2.7 Coding',
  'kimi-k2.7-code-thinking': 'K2.7 Coding Thinking',
  'kimi-k2.7-thinking': 'K2.7 Coding Thinking',
  'kimi-k2.6': 'Kimi K2.6',
  'kimi-k2.6-thinking': 'Kimi K2.6 Thinking',
  'kimi-k2-thinking': 'Kimi K2.6 Thinking',
  'kimi-k2.5': 'Kimi K2.5',
  'kimi-k2': 'Kimi K2',
  'kimi-latest': 'Kimi (Latest)',
  'kimi-k2-turbo-preview': 'Kimi K2 Turbo Preview',
  'kimi-k2-0711-preview': 'Kimi K2 (0711 Preview)',
  'kimi-k2-0905-preview': 'Kimi K2 (0905 Preview)',

  // ── Grok ─────────────────────────────────────────────────
  // Grok's CLI models are permanently Fast-mode; the Grok-only ids read
  // "Grok 4.x Fast". The bare reasoning-model keys omit "Fast" because they
  // are SHARED with Cursor's base Grok rows (Fast is a toggle there);
  // `humaniseModelId` adds it only when the provider is Grok.
  'grok-composer-2.5-fast': 'Grok Composer 2.5 Fast',
  'grok-4.7': 'Grok 4.7',
  'grok-4.7-fast': 'Grok 4.7 Fast',
  'grok-4.6': 'Grok 4.6',
  'grok-4.5': 'Grok 4.5',
  'grok-4.5-latest': 'Grok 4.5 Fast',
  'grok-build-latest': 'Grok 4.5 Fast',
  'grok-build': 'Grok 4.5 Fast',
  'grok-build-0.1': 'Grok 4.5 Fast',

  // ── Cursor ────────────────────────────────────────────────
  'composer-2.5': 'Composer 2.5',
  'composer-2.5-fast': 'Composer 2.5 Fast',
  'cursor-grok-4.6-low': 'Grok 4.6',
  'cursor-grok-4.6-low-fast': 'Grok 4.6 Fast',
  'cursor-grok-4.6-medium': 'Grok 4.6',
  'cursor-grok-4.6-medium-fast': 'Grok 4.6 Fast',
  'cursor-grok-4.6-high': 'Grok 4.6',
  'cursor-grok-4.6-high-fast': 'Grok 4.6 Fast',
  'cursor-grok-4.6-xhigh': 'Grok 4.6',
  'cursor-grok-4.6-xhigh-fast': 'Grok 4.6 Fast',
  'cursor-grok-4.5': 'Grok 4.5',
  'grok-4.5-medium': 'Grok 4.5',
  'grok-4.5-fast-medium': 'Grok 4.5 Fast',
  'grok-4.5-high': 'Grok 4.5',
  'grok-4.5-fast-high': 'Grok 4.5 Fast',
  'grok-4.5-xhigh': 'Grok 4.5',
  'grok-4.5-fast-xhigh': 'Grok 4.5 Fast',

  // ── Mistral (Vibe CLI seat) ───────────────────────────────
  // Bare ids — Pi's BYOK `mistral/<model>` upstream rows are a DIFFERENT
  // identity and resolve through `resolvePiModelLabel`, not this table.
  'devstral-small': 'Devstral Small',
  'mistral-medium-3.5': 'Mistral Medium 3.5',
  'mistral-vibe-cli-latest': 'Mistral Medium 3.5',
  'mistral-large-4': 'Mistral Large 4',
  [MISTRAL_LARGE_4_VIBE_ROW.id]: MISTRAL_LARGE_4_VIBE_ROW.label,
  [MISTRAL_DEEPSEEK_API_ROW.id]: MISTRAL_DEEPSEEK_API_ROW.label,
  [MISTRAL_DEEPSEEK_VIBE_ROW.id]: MISTRAL_DEEPSEEK_VIBE_ROW.label,
  'mistral-large-2512': 'Mistral Large 3',
  'zai-glm-5-2': 'GLM-5.2 (via Mistral)',
  'glm-5-2': 'GLM-5.2 (Mistral Hosted)',
  'glm-5-3': 'GLM-5.3 (Mistral Hosted)',
  'zai-glm-5-3': 'GLM-5.3 (via Mistral)',
  'zai-glm-5-4': 'GLM-5.4 (via Mistral)',
  'codestral-2508': 'Codestral (Aug 2025)',
  'mistral-small-2603': 'Mistral Small 4',
  'devstral-2512': 'Devstral 2',
  'labs-leanstral-1-5': 'Leanstral 1.5 (Labs)',
  'mistral-medium-latest': 'Mistral Medium (Latest)',
  'mistral-medium-2508': 'Mistral Medium 3.1',
  'mistral-medium-2505': 'Mistral Medium 3',
  'ministral-14b-2512': 'Ministral 3 (14B)',
  'ministral-8b-2512': 'Ministral 3 (8B)',
  'ministral-3b-2512': 'Ministral 3 (3B)',

  // ── Muse (Meta Muse Code CLI) ─────────────────────────────
  'muse-wonder-1.0': 'Muse Wonder 1.0',
  'muse-ember-1.0': 'Muse Ember 1.0',
  'muse-wonder-full-1.0': 'Muse Wonder Full 1.0',
  'muse-spark-1.3': 'Muse Spark 1.3',
  'muse-spark-1.3-contributor': 'Muse Contributor Spark 1.3',
  'muse-spark-1.2': 'Muse Spark 1.2',
  'muse-spark-1.2-contributor': 'Muse Contributor Spark 1.2',

  // ── Ollama ────────────────────────────────────────────────
  'qwen3:4b-instruct': 'Qwen 3 (4B Param)',
  'qwen3.5:2b': 'Qwen 3.5 (2B Param)',
  'qwen3.5:4b': 'Qwen 3.5 (4B Param)',
  'qwen3.5:9b': 'Qwen 3.5 (9B Param)',
  'qwen3.6:35b': 'Qwen 3.6 (35B-A3B)',
  'qwen3.8:27b-mlx': 'Qwen 3.8 (27B-MLX)',
  'qwen3.8-flash-next:125b-mlx': 'Qwen 3.8 Flash Next (125B-MLX)',
  'gemma3:4b': 'Gemma 3 (4B Param)',
  'gemma4:12b': 'Gemma 4 (12B Param)',
  'gemma4:12b-it-qat': 'Gemma 4 (12B Param)',
  'gemma4:12b-it-q4_k_m': 'Gemma 4 (12B Param)',
  'gemma4:12b-it-q8_0': 'Gemma 4 (12B Param)',
  'gemma4:12b-it-bf16': 'Gemma 4 (12B Param)',
  'gemma4:12b-mlx': 'Gemma 4 (12B Param)',
  'gemma4:12b-mlx-bf16': 'Gemma 4 (12B Param)',
  'gemma4:12b-mxfp8': 'Gemma 4 (12B Param)',
  'gemma4:12b-nvfp4': 'Gemma 4 (12B Param)',
  'gemma4:31b-mlx': 'Gemma 4 (31B-MLX)',
  ornith: 'Ornith 1.0 (9B Param)',
  'ornith:latest': 'Ornith 1.0 (9B Param)',
  'ornith:9b': 'Ornith 1.0 (9B Param)',
  'ornith:35b': 'Ornith 1.0 (35B Param)',
  'ornith-1.5:9b': 'Ornith 1.5 (9B Param)',
  'ornith-1.5:35b': 'Ornith 1.5 (35B Param)',
  'laguna-xs-2.1:q8_0': 'Laguna XS 2.1 (33B-A3B Q8)',
  'gpt-oss': 'GPT OSS (20B Param)',
  'gpt-oss:20b': 'GPT OSS (20B Param)',
  'gpt-oss:latest': 'GPT OSS (20B Param)',
  'openai/gpt-oss-20b': 'GPT OSS (20B Param)',
  'lfm2.5-thinking:1.2b': 'LFM 2.5 Thinking (1.2B Param)',
  'lfm2.5:8b': 'LFM 2.5 (8B-A1B)',
  'lfm2.5:latest': 'LFM 2.5 (8B-A1B)',
  'minicpm-v4.5:8b': 'MiniCPM-V 4.5 (8B Param)',
  'granite4:3b': 'Granite 4.0 (3B Param)',
  'granite4.1:3b': 'Granite 4.1 (3B Param)',
  'granite4.1:30b': 'Granite 4.1 (30B Param)',
  'granite4.2:3b': 'Granite 4.2 (3B Param)',
  'granite4.2:8b': 'Granite 4.2 (8B Param)',
  'granite4.2:30b': 'Granite 4.2 (30B Param)',
  'tev1:0.8b': 'Tev1 (0.8B Param)',
  'tev1:4b': 'Tev1 (4B Param)',
  'nimble:9b': 'Nimble (9B Param)',
  'clef-flash:9b': 'Clef Flash (9B Param)',
  'clef:27b': 'Clef (27B Param)',
  'nemotron-3-nano:4b': 'Nemotron 3 Nano (4B Param)',
  'nemotron3:33b': 'Nemotron 3 Nano Omni (33B Param)',
  'nemotron-3.5-lightning:30b-mlx': 'Nemotron 3.5 Lightning (30B-MLX)',
  // Ollama-hosted Mistral tags. Distinct ids from the Mistral Vibe seat's own
  // `devstral-small` row above — same brand, different runtime.
  'devstral-small-2:24b': 'Devstral Small 2 (24B Param)',
  'mistral-medium-3.5:128b': 'Mistral Medium 3.5 (128B Param)',
  'ministral-3:3b': 'Ministral 3 (3B Param)',
  'ministral-3:14b': 'Ministral 3 (14B Param)',
  'muse-glimmer:30b-mlx': 'Muse Glimmer (30B-MLX)',
  'llama3.1:8b': 'Llama 3.1 (8B Param)',
  'deepseek-r1:1.5b': 'R1 (1.5B Param)',
  'deepseek-r1:8b': 'R1 (8B Param)',
  'rnj-1': 'Rnj-1 (8B Param)',
  'rnj-1:latest': 'Rnj-1 (8B Param)',
  'rnj-1:8b': 'Rnj-1 (8B Param)',
  'glm-4.7-flash:q4_k_m': 'GLM-4.7-Flash (30B-A3B Q4)',
  'north-mini-code-1.0:q4_k_m': 'North Mini Code 1.0 (30B-A3B Q4)',
  'llama3.2:3b': 'Llama 3.2 (3B Param)'
}

const STALE_GEMINI_PLACEHOLDER_MODEL_IDS = new Set([
  'flash-lite',
  'gemini-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview'
])

/**
 * Normalise provider/model pairs before grouping usage rows.
 *
 * During the 1.0.6 Grok/Cursor bring-up, a few usage records were
 * persisted with the right provider but Gemini's default `flash-lite`
 * model id. Without this provider-aware repair the dashboard shows
 * black/yellow duplicate "Gemini Flash Lite" rows. Collapse those
 * placeholders to each provider's real default so historical samples
 * merge into the correct model row.
 */
export function canonicalModelIdForProvider(
  provider: ProviderId | undefined,
  modelId: string | undefined | null
): string {
  const trimmed = String(modelId || '').trim()
  if (!trimmed) return ''
  const key = trimmed.toLowerCase()
  if (key === 'default' || key === 'cli-default') {
    if (provider === 'codex') return 'gpt-6.1-sol'
    if (provider === 'claude') return 'claude-opus-5-5'
    if (provider === 'gemini') return 'flash-lite'
    if (provider === 'kimi') return 'kimi-k2.8-preview'
    if (provider === 'grok') return GROK_47_MODEL_ID
    if (provider === 'cursor') return 'composer-2.5-fast'
    if (provider === 'ollama') return 'qwen3:4b-instruct'
    // The three newest seats had no branch here, so a run recorded with the
    // sentinel id surfaced a model row literally labelled "default". Each maps
    // to that seat's own default — Medium 3.5 for Mistral (Vibe 2.25).
    if (provider === 'antigravity') return 'gemini-api:gemini-2.5-flash'
    if (provider === 'pi') return 'deepseek/deepseek-v4-flash'
    if (provider === 'mistral') return 'mistral-medium-3.5'
    if (provider === 'muse') return 'muse-spark-1.2'
    // Devin's legacy 'cli-default' sentinel was an ambiguous target; it now
    // resolves to the explicit catalogue default like every other sentinel.
    if (provider === 'devin') return DEVIN_DEFAULT_MODEL_ID
  }
  if (provider === 'kimi') {
    return canonicalKimiTaskWraithModelId(key) || trimmed
  }
  if (provider === 'devin') {
    // A run records the exact dispatched variant (`claude-opus-5-high`); the
    // picker and usage rows speak the family (`claude-opus-5`), so collapse
    // variants onto their family here. Custom ids pass through untouched.
    return normalizeDevinModelId(trimmed)
  }
  if (provider === 'mistral') {
    // Vibe speaks aliases on the ACP surface but its own config stores the
    // canonical names; `normalizeMistralModel` collapses each pair on the
    // dispatch side, so collapse them here too rather than splitting one model
    // across two usage rows.
    if (key === 'mistral-vibe-cli-latest') return 'mistral-medium-3.5'
    if (key === 'devstral-small-latest') return 'devstral-small'
  }
  if (provider === 'antigravity') {
    // Official agy exposes one bare wire id per effort level. The picker
    // groups that same family behind one model row, so usage reporting must do
    // the same rather than presenting three accidental variants of one model.
    // `gemini-api:` is a separate paid transport with no effort suffix contract.
    const effort = antigravityEffortForModelId(key)
    if (effort && !key.startsWith('gemini-api:')) {
      return key.slice(0, -(effort.length + 1))
    }
  }
  if (provider === 'grok') {
    if (STALE_GEMINI_PLACEHOLDER_MODEL_IDS.has(key)) return GROK_47_MODEL_ID
    if (!key || key === 'grok') {
      return GROK_47_MODEL_ID
    }
    if (
      key === 'grok composer 2.5 fast' ||
      key === 'grok-composer-2.5-fast' ||
      key === 'composer 2.5 fast' ||
      key === 'composer-2.5-fast'
    ) {
      return 'grok-composer-2.5-fast'
    }
    if (key === 'grok 4.7' || key === GROK_47_MODEL_ID) {
      return GROK_47_MODEL_ID
    }
    if (key === 'grok 4.7 fast' || key === GROK_47_FAST_MODEL_ID) {
      return GROK_47_FAST_MODEL_ID
    }
    if (key === 'grok 4.6' || key === 'grok 4.6 fast' || key === GROK_46_MODEL_ID) {
      return GROK_46_MODEL_ID
    }
    if (
      key === 'grok 4.5' ||
      key === 'grok 4.5 fast' ||
      key === 'grok-4.5' ||
      key === 'grok-4.5-latest' ||
      key === 'grok-build-latest' ||
      key === 'grok build' ||
      key === 'grok build 0.1' ||
      key === 'grok-build-0.1' ||
      key === 'grok-build'
    ) {
      return 'grok-4.5'
    }
  }
  if (provider === 'cursor') {
    if (STALE_GEMINI_PLACEHOLDER_MODEL_IDS.has(key)) return 'composer-2.5-fast'
    if (!key || key === 'cursor' || key === 'composer') return 'composer-2.5-fast'
    const cursorGrokBase = cursorGrokBaseModelId(key)
    if (cursorGrokBase) return cursorGrokBase
    const cursorGrokLabel = key.match(
      /^(?:cursor )?grok 4\.(5|6)(?: (?:low|medium|high|xhigh|extra high))?(?: fast)?$/
    )
    if (cursorGrokLabel) {
      return cursorGrokLabel[1] === '6' ? CURSOR_GROK_46_BASE_MODEL_ID : 'grok-4.5'
    }
    if (
      key === 'cursor-grok-4.5' ||
      key === 'grok 4.5' ||
      key === 'grok-4.5' ||
      key.startsWith('grok-4.5-')
    ) {
      return 'grok-4.5'
    }
    if (key === 'composer 2.5 fast' || key === 'composer-2.5-fast') return 'composer-2.5-fast'
    if (key === 'composer 2.5' || key === 'composer-2.5') return 'composer-2.5'
    if (key.startsWith('composer-')) return key
    if (key.includes('fast')) return 'composer-2.5-fast'
    if (key.includes('composer')) return 'composer-2.5'
    return 'composer-2.5-fast'
  }
  if (provider === 'ollama') {
    if (
      key === 'gpt-oss' ||
      key === 'gpt-oss:latest' ||
      key === 'gpt-oss:20b' ||
      key === 'openai/gpt-oss-20b'
    ) {
      return 'gpt-oss:20b'
    }
    if (key === 'qwen3.6:35b-a3b') {
      return 'qwen3.6:35b'
    }
    if (key === 'mistral-medium-3.5' || key === 'mistral-medium-3.5:latest') {
      return 'mistral-medium-3.5:128b'
    }
    if (key === 'granite4.2' || key === 'granite4.2:latest') {
      return 'granite4.2:8b'
    }
    if (key === 'tev1' || key === 'tev1:latest') {
      return 'tev1:4b'
    }
    if (key === 'nimble' || key === 'nimble:latest') {
      return 'nimble:9b'
    }
    if (key === 'clef-flash' || key === 'clef-flash:latest') {
      return 'clef-flash:9b'
    }
    if (key === 'clef' || key === 'clef:latest') {
      return 'clef:27b'
    }
    if (key === 'ornith' || key === 'ornith:latest') {
      return 'ornith:9b'
    }
    if (key === 'lfm2.5' || key === 'lfm2.5:latest') {
      return 'lfm2.5:8b'
    }
    if (key === 'rnj-1:latest' || key === 'rnj-1:8b') {
      return 'rnj-1'
    }
  }
  return trimmed
}

/**
 * Resolve a model id to a human-readable display name. Falls
 * back to the input id when no mapping exists, so unfamiliar
 * models stay readable (vs. returning a placeholder like
 * "Unknown model" which would lose information).
 *
 * The `provider` argument is used for ambiguous legacy ids such as
 * `flash-lite`, which can be a real Gemini short id or stale
 * Grok/Cursor bootstrap metadata.
 */
export function humaniseModelId(
  provider: ProviderId | undefined,
  modelId: string | undefined | null
): string {
  const canonical = canonicalModelIdForProvider(provider, modelId)
  if (!canonical) return ''
  const key = canonical.trim().toLowerCase()
  // Devin rows carry the CLI's own labels (shared devinModelCatalog.ts); a
  // custom id the catalogue does not know falls through to the generic
  // humanisers below rather than being renamed here.
  if (provider === 'devin') {
    const devinLabel = DEVIN_MODEL_LABELS[key]
    if (devinLabel) return devinLabel
  }
  if (provider === 'ollama') {
    const cloudDisplayName = ollamaCloudModelDisplayName(canonical)
    if (cloudDisplayName) return cloudDisplayName
  }
  if (provider === 'ollama' && key.startsWith('qwen3.5:9b-')) {
    return 'Qwen 3.5 (9B Param)'
  }
  if (provider === 'ollama' && key.startsWith('qwen3.5:2b-')) {
    return 'Qwen 3.5 (2B Param)'
  }
  if (provider === 'ollama' && key.startsWith('qwen3.5:4b-')) {
    return 'Qwen 3.5 (4B Param)'
  }
  if (provider === 'ollama' && key.startsWith('qwen3.6:35b-')) {
    return 'Qwen 3.6 (35B-A3B)'
  }
  if (provider === 'ollama' && key.startsWith('qwen3.8:27b-mlx-')) {
    return 'Qwen 3.8 (27B-MLX)'
  }
  if (provider === 'ollama' && key.startsWith('qwen3.8-flash-next:125b-mlx-')) {
    return 'Qwen 3.8 Flash Next (125B-MLX)'
  }
  if (provider === 'ollama' && key.startsWith('minicpm-v4.5:8b-')) {
    return 'MiniCPM-V 4.5 (8B Param)'
  }
  if (provider === 'ollama' && key.startsWith('gemma3:4b-')) {
    return 'Gemma 3 (4B Param)'
  }
  if (provider === 'ollama' && key.startsWith('lfm2.5-thinking:1.2b-')) {
    return 'LFM 2.5 Thinking (1.2B Param)'
  }
  if (provider === 'ollama' && key.startsWith('granite4:3b-')) {
    return 'Granite 4.0 (3B Param)'
  }
  if (
    provider === 'ollama' &&
    (key === 'ornith' || key === 'ornith:latest' || key.startsWith('ornith:9b-'))
  ) {
    return 'Ornith 1.0 (9B Param)'
  }
  if (provider === 'ollama' && key.startsWith('ornith:35b-')) {
    return 'Ornith 1.0 (35B Param)'
  }
  if (provider === 'ollama' && key.startsWith('ornith-1.5:9b-')) {
    return 'Ornith 1.5 (9B Param)'
  }
  if (provider === 'ollama' && key.startsWith('ornith-1.5:35b-')) {
    return 'Ornith 1.5 (35B Param)'
  }
  if (provider === 'ollama' && key.startsWith('lfm2.5:8b-')) {
    return 'LFM 2.5 (8B-A1B)'
  }
  if (provider === 'ollama' && key.startsWith('granite4.1:3b-')) {
    return 'Granite 4.1 (3B Param)'
  }
  if (provider === 'ollama' && key.startsWith('granite4.1:30b-')) {
    return 'Granite 4.1 (30B Param)'
  }
  if (provider === 'ollama' && key.startsWith('granite4.2:3b-')) {
    return 'Granite 4.2 (3B Param)'
  }
  if (provider === 'ollama' && key.startsWith('granite4.2:8b-')) {
    return 'Granite 4.2 (8B Param)'
  }
  if (provider === 'ollama' && key.startsWith('granite4.2:30b-')) {
    return 'Granite 4.2 (30B Param)'
  }
  if (provider === 'ollama' && key.startsWith('tev1:0.8b-')) {
    return 'Tev1 (0.8B Param)'
  }
  if (provider === 'ollama' && key.startsWith('tev1:4b-')) {
    return 'Tev1 (4B Param)'
  }
  if (provider === 'ollama' && key.startsWith('nimble:9b-')) {
    return 'Nimble (9B Param)'
  }
  if (provider === 'ollama' && key.startsWith('clef-flash:9b-')) {
    return 'Clef Flash (9B Param)'
  }
  if (provider === 'ollama' && key.startsWith('clef:27b-')) {
    return 'Clef (27B Param)'
  }
  if (provider === 'ollama' && key.startsWith('nemotron3:33b-')) {
    return 'Nemotron 3 Nano Omni (33B Param)'
  }
  if (provider === 'ollama' && key.startsWith('nemotron-3-nano:4b-')) {
    return 'Nemotron 3 Nano (4B Param)'
  }
  if (provider === 'ollama' && key.startsWith('nemotron-3.5-lightning:30b-mlx-')) {
    return 'Nemotron 3.5 Lightning (30B-MLX)'
  }
  if (provider === 'ollama' && key.startsWith('devstral-small-2:24b-')) {
    return 'Devstral Small 2 (24B Param)'
  }
  if (provider === 'ollama' && key.startsWith('mistral-medium-3.5:128b-')) {
    return 'Mistral Medium 3.5 (128B Param)'
  }
  if (provider === 'ollama' && key.startsWith('ministral-3:14b-')) {
    return 'Ministral 3 (14B Param)'
  }
  if (provider === 'ollama' && key.startsWith('ministral-3:3b-')) {
    return 'Ministral 3 (3B Param)'
  }
  if (provider === 'ollama' && key.startsWith('muse-glimmer:30b-mlx-')) {
    return 'Muse Glimmer (30B-MLX)'
  }
  if (provider === 'ollama' && key.startsWith('llama3.1:8b-')) {
    return 'Llama 3.1 (8B Param)'
  }
  if (provider === 'ollama' && key.startsWith('deepseek-r1:8b-')) {
    return 'R1 (8B Param)'
  }
  if (provider === 'ollama' && key.startsWith('deepseek-r1:1.5b-')) {
    return 'R1 (1.5B Param)'
  }
  if (provider === 'ollama' && key.startsWith('glm-4.7-flash:q4_k_m-')) {
    return 'GLM-4.7-Flash (30B-A3B Q4)'
  }
  if (provider === 'ollama' && key.startsWith('north-mini-code-1.0:q4_k_m-')) {
    return 'North Mini Code 1.0 (30B-A3B Q4)'
  }
  if (provider === 'ollama' && key.startsWith('llama3.2:3b-')) {
    return 'Llama 3.2 (3B Param)'
  }
  // Grok CLI reasoning models run permanently in Fast mode. Cursor shares
  // these base ids but owns a separate Fast toggle, so only the Grok provider
  // receives the suffix here.
  if (provider === 'grok' && (key === GROK_46_MODEL_ID || key === 'grok-4.5')) {
    return `${KNOWN_MODEL_LABELS[key]} Fast`
  }
  // AntiGravity has two deliberately distinct lanes. Key-lane ids derive their
  // curated catalog label (`gemini-api:gemini-2.5-flash` → `2.5 Flash`), while
  // official agy ids are grouped on their effort-less family and retain a
  // readable Gemini name (`gemini-3.6-flash-high` → `Gemini 3.6 Flash`).
  if (provider === 'antigravity') {
    const apiLabel = antigravityGeminiApiModelDisplayLabel(key)
    if (apiLabel) return apiLabel
    if (
      key.startsWith('gemini-') ||
      key.startsWith('claude-') ||
      key.startsWith('gpt-oss') ||
      key.startsWith('flash-')
    ) {
      return antigravityDisplayName(key)
    }
  }
  // Pi wire ids are `<upstream>/<modelId>` and are matched CASE-SENSITIVELY
  // against the curated catalog — `minimax/MiniMax-M3` is mixed-case on the
  // wire, so the lowercased `key` used for the flat table would never hit.
  if (provider === 'pi') {
    const piLabel = resolvePiModelLabel(canonical)
    if (piLabel) return piLabel
  }
  return KNOWN_MODEL_LABELS[key] || canonical
}

/** Brand prefix stripped when a model name is shown under its provider header. */
const PROVIDER_MODEL_LABEL_PREFIX: Partial<Record<ProviderId, RegExp>> = {
  gemini: /^Gemini\s+/i,
  claude: /^Claude\s+/i,
  kimi: /^Kimi\s+/i,
  grok: /^Grok\s+/i,
  antigravity: /^Gemini\s+/i
  // Mistral is deliberately ABSENT. Its product names canonically carry the
  // vendor word — 'Mistral Large 3', 'Mistral Medium 3.5' — so stripping it
  // yields 'Large 3' / 'Medium 3.5', and the model tables then disagreed with
  // every brand-spoofed surface, which keeps the word for the same reason.
}

/**
 * Human-readable model label for grouped surfaces (e.g. Settings → Model usage)
 * where the provider is already shown on the parent row. Drops the redundant
 * brand prefix (`Claude Opus 4.8` → `Opus 4.8`) while preserving labels that
 * do not repeat the provider (`GPT-5.5`, `CLI Default`).
 */
export function humaniseModelIdCompact(
  provider: ProviderId | undefined,
  modelId: string | undefined | null
): string {
  const full = humaniseModelId(provider, modelId)
  if (!full || !provider) return full
  const pattern = PROVIDER_MODEL_LABEL_PREFIX[provider]
  if (!pattern) return full
  const stripped = full.replace(pattern, '').trim()
  return stripped || full
}

/**
 * Humanise an immutable run/snapshot model without rewriting the one retired
 * Kimi identity whose upstream route later changed names.
 *
 * Current selection and usage surfaces must keep using
 * {@link humaniseModelIdCompact}: there, `kimi-k2.7-code` intentionally folds
 * into K2.8 Preview. A completed transcript/close-out instead records what the
 * run or seat called itself at the time, so the exact retired id keeps its
 * historical label. Every other id delegates to the canonical humaniser.
 */
export function humaniseRecordedModelIdCompact(
  provider: ProviderId | undefined,
  modelId: string | undefined | null
): string {
  const key = String(modelId || '')
    .trim()
    .toLowerCase()
  if (provider === 'kimi' && key === KIMI_K27_MODEL_ID) {
    return KNOWN_MODEL_LABELS[KIMI_K27_MODEL_ID] || 'K2.7 Coding'
  }
  return humaniseModelIdCompact(provider, modelId)
}

const DATED_CLAUDE_MODEL_ID = /^claude-(haiku|sonnet|opus|fable|mythos)-(\d+)-(\d+)(?:-\d{8})?$/i

/**
 * Ultra-compact model label for narrow table cells (Settings → Model usage).
 * Applies the compact humaniser, simplifies dated Claude API ids, then hard-
 * truncates with an ellipsis. Callers should keep the full
 * {@link humaniseModelIdCompact} string on the cell `title`.
 */
export function humaniseModelIdTableCell(
  provider: ProviderId | undefined,
  modelId: string | undefined | null,
  maxLength = 25
): string {
  const canonical = canonicalModelIdForProvider(provider, modelId).trim()
  let label = humaniseModelIdCompact(provider, modelId)
  if (provider === 'claude' && label === canonical) {
    const match = canonical.match(DATED_CLAUDE_MODEL_ID)
    if (match) {
      label = `${match[1]} ${match[2]}.${match[3]}`
    }
  }
  if (label.length <= maxLength) return label
  return `${label.slice(0, Math.max(1, maxLength - 1))}\u2026`
}

/**
 * Read-only accessor for tests + tooling that need to enumerate
 * the known mappings (e.g. a future "show every known model"
 * preview surface). Returns a fresh shallow clone so callers
 * can't mutate the source-of-truth table.
 */
export function getKnownModelLabels(): Record<string, string> {
  return { ...KNOWN_MODEL_LABELS }
}
