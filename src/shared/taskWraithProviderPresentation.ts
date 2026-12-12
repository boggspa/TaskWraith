import {
  MISTRAL_DEEPSEEK_API_ROW,
  MISTRAL_DEEPSEEK_VIBE_ROW,
  MISTRAL_LARGE_4_VIBE_ROW
} from './mistralModels'
import { matchOllamaBrand } from './ollamaBrandTable'
import { ollamaCloudModelDisplayName } from './ollamaModelAvailability'
import { cursorGrokBaseModelId, isGrokReasoningModelId } from './grok45Models'
import { DEVIN_MODEL_LABELS } from './devinModelCatalog'
import { CODEX_63_ASTRA_MODEL } from './codexModelCatalog'
import {
  KIMI_K27_HIGHSPEED_MODEL_LABEL,
  KIMI_K28_MODEL_LABEL,
  KIMI_K3_256K_MODEL_LABEL,
  KIMI_K3_MODEL_LABEL,
  KIMI_K31_PRO_MODEL_LABEL
} from './kimiModels'
import { resolvePiModelLabel, resolvePiUpstreamBrand } from './piBrandTable'
import type { TaskWraithControlProviderPresentation } from './taskWraithControlProtocol'

/**
 * ANSI projection of TaskWraith's reviewed provider palette. These values are
 * intentionally pinned to renderer/src/styles/theme.css and iOS Theme.swift;
 * the TUI parity test fails on drift.
 */
export const TASKWRAITH_PROVIDER_ACCENTS = {
  gemini: '#346EEC',
  codex: '#705AFF',
  claude: '#B16105',
  kimi: '#0073E6',
  grok: '#757575',
  cursor: '#8C7508',
  ollama: '#976C52',
  antigravity: '#308713',
  pi: '#68768C',
  muse: '#1671EA',
  ensemble: '#986781',
  mistral: '#D44404',
  xiaomi: '#008844',
  alibaba: '#8C52EF',
  'deep-reinforce': '#BE5809',
  ibm: '#3079BC',
  liquid: '#D72D82',
  nvidia: '#538200',
  openbmb: '#E22B17',
  poolside: '#0C8194',
  meta: '#1671EA',
  cohere: '#5E7C6F',
  essential: '#8462CA',
  bespoke: '#9D5CB0',
  cloudflare: '#9C6B34',
  together: '#6D6FB1',
  deepseek: '#4E6AEE',
  zai: '#177DAA',
  minimax: '#C044A4',
  cerebras: '#BB584A',
  groq: '#088482',
  openrouter: '#E02948',
  // TaskWraith token. It was derived from Inkling's official #0155BF model-card
  // blue and shipped as #016EF6, which turned out to be CIEDE2000 dE 1.73 from
  // meta/muse above and dE 1.88 from gemini — the same colour on a chip strip.
  // The blue band is full, so Inkling wears a rose of its own, held clear of
  // liquid (dE 9.28) and of the openrouter fallback (dE 9.50) at the palette's
  // equal-contrast luminance. Thinking Machines does not publish either value
  // as a corporate brand colour.
  thinkingmachines: '#C24E68'
} as const

export const TASKWRAITH_PROVIDER_ACCENT_ALIASES = {
  qwen: 'alibaba',
  google: 'antigravity',
  openai: 'codex',
  ornith: 'deep-reinforce'
} as const

const PROVIDER_LABELS: Record<string, string> = {
  gemini: 'Gemini',
  codex: 'Codex',
  claude: 'Claude',
  kimi: 'Kimi',
  grok: 'Grok',
  cursor: 'Cursor',
  ollama: 'Ollama',
  antigravity: 'AntiGravity',
  pi: 'Pi',
  muse: 'Muse',
  mistral: 'Mistral',
  devin: 'Devin',
  ensemble: 'Ensemble',
  meta: 'Meta',
  cohere: 'Cohere',
  essential: 'Essential AI',
  bespoke: 'Bespoke Labs',
  cloudflare: 'Cloudflare',
  together: 'Together AI',
  openrouter: 'OpenRouter',
  thinkingmachines: 'Thinking Machines'
}

const PROVIDER_SHORT_CODES: Record<string, string> = {
  gemini: 'GEM',
  codex: 'CDX',
  claude: 'CLA',
  kimi: 'KIM',
  grok: 'GRK',
  cursor: 'CUR',
  ollama: 'OLL',
  antigravity: 'AGY',
  pi: 'PI',
  muse: 'MUS',
  mistral: 'MST',
  devin: 'DEV',
  ensemble: 'ENS',
  alibaba: 'QWN',
  'deep-reinforce': 'DRF',
  google: 'GGL',
  ibm: 'IBM',
  liquid: 'LQD',
  nvidia: 'NVD',
  openai: 'OAI',
  openbmb: 'BMB',
  poolside: 'PLS',
  meta: 'MTA',
  cohere: 'COH',
  essential: 'EAI',
  bespoke: 'BSP',
  cloudflare: 'CFL',
  together: 'TGR',
  deepseek: 'DSK',
  zai: 'ZAI',
  qwen: 'QWN',
  minimax: 'MMX',
  cerebras: 'CBR',
  groq: 'GRQ',
  openrouter: 'ORR',
  thinkingmachines: 'TML'
}

type ProviderAccentKey = keyof typeof TASKWRAITH_PROVIDER_ACCENTS
type ProviderAccentAlias = keyof typeof TASKWRAITH_PROVIDER_ACCENT_ALIASES

function canonicalAccentKey(value: string): ProviderAccentKey | null {
  if (value in TASKWRAITH_PROVIDER_ACCENTS) return value as ProviderAccentKey
  if (value in TASKWRAITH_PROVIDER_ACCENT_ALIASES) {
    return TASKWRAITH_PROVIDER_ACCENT_ALIASES[value as ProviderAccentAlias]
  }
  return null
}

const KNOWN_MODEL_LABELS: Record<string, string> = {
  [CODEX_63_ASTRA_MODEL.id]: CODEX_63_ASTRA_MODEL.label,
  'gpt-6.2-astra': 'GPT-6.2-Astra',
  'gpt-6.2-sol': 'GPT-6.2-Sol',
  'gpt-6.1-sol': 'GPT-6.1-Sol',
  'gpt-6.1-terra': 'GPT-6.1 Terra',
  'gpt-6-sol': 'GPT-6-Sol',
  'gpt-6-luna': 'GPT-6-Luna',
  'gpt-5.6-sol': 'GPT-5.6-Sol',
  'gpt-5.6-terra': 'GPT-5.6-Terra',
  'gpt-5.6-luna': 'GPT-5.6-Luna',
  'preview:openai:gpt-5.6:sol': 'GPT-5.6-Sol',
  'preview:openai:gpt-5.6:terra': 'GPT-5.6-Terra',
  'preview:openai:gpt-5.6:luna': 'GPT-5.6-Luna',
  'kimi-k3.1-pro': KIMI_K31_PRO_MODEL_LABEL,
  'kimi-k3': KIMI_K3_MODEL_LABEL,
  'kimi-k3-256k': KIMI_K3_256K_MODEL_LABEL,
  'kimi-k2.8-preview': KIMI_K28_MODEL_LABEL,
  'kimi-k2.7-code-highspeed': KIMI_K27_HIGHSPEED_MODEL_LABEL,
  'kimi-k2.7-code': 'K2.7 Coding',
  'kimi-k2.7-code-thinking': 'K2.7 Coding Thinking',
  'grok-4.6': 'Grok 4.6',
  'grok-4.5': 'Grok 4.5',
  'grok-build': 'Grok 4.5 Fast',
  'grok-build-0.1': 'Grok 4.5 Fast',
  'composer-2.5': 'Composer 2.5',
  'composer-2.5-fast': 'Composer 2.5 Fast',
  'mistral-medium-3.5': 'Mistral Medium 3.5',
  'mistral-vibe-cli-latest': 'Mistral Medium 3.5',
  'muse-wonder-1.0': 'Muse Wonder 1.0',
  'muse-wonder-full-1.0': 'Muse Wonder Full 1.0',
  'muse-ember-1.0': 'Muse Ember 1.0',
  'muse-spark-1.3': 'Muse Spark 1.3',
  'muse-spark-1.3-contributor': 'Muse Contributor Spark 1.3',
  'muse-spark-1.2': 'Muse Spark 1.2',
  'muse-spark-1.2-contributor': 'Muse Contributor Spark 1.2',
  'devstral-small': 'Devstral Small',
  'mistral-large-4': 'Mistral Large 4',
  [MISTRAL_LARGE_4_VIBE_ROW.id]: MISTRAL_LARGE_4_VIBE_ROW.label,
  [MISTRAL_DEEPSEEK_API_ROW.id]: MISTRAL_DEEPSEEK_API_ROW.label,
  [MISTRAL_DEEPSEEK_VIBE_ROW.id]: MISTRAL_DEEPSEEK_VIBE_ROW.label,
  'mistral-large-2512': 'Mistral Large 3',
  'zai-glm-5-2': 'GLM-5.2 (via Mistral)',
  'zai-glm-5-3': 'GLM-5.3 (via Mistral)',
  'zai-glm-5-4': 'GLM-5.4 (via Mistral)',
  'glm-5-2': 'GLM-5.2 (Mistral Hosted)',
  'codestral-2508': 'Codestral (Aug 2025)',
  'mistral-small-2603': 'Mistral Small 4',
  'devstral-2512': 'Devstral 2',
  'labs-leanstral-1-5': 'Leanstral 1.5 (Labs)',
  'mistral-medium-latest': 'Mistral Medium (Latest)',
  'mistral-medium-2508': 'Mistral Medium 3.1',
  'mistral-medium-2505': 'Mistral Medium 3',
  'ministral-14b-2512': 'Ministral 3 (14B)',
  'ministral-8b-2512': 'Ministral 3 (8B)',
  'ministral-3b-2512': 'Ministral 3 (3B)'
}

function titleWords(value: string): string {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join(' ')
}

function ollamaModelLabel(model: string): string | undefined {
  const cloudLabel = ollamaCloudModelDisplayName(model)
  if (cloudLabel) return cloudLabel
  const key = model.trim().toLowerCase()
  const known: Array<[RegExp, string]> = [
    [/^qwen3\.8-flash-next:125b-mlx(?:-|$)/, 'Qwen 3.8 Flash Next (125B-MLX)'],
    [/^qwen3\.8:27b-mlx(?:-|$)/, 'Qwen 3.8 (27B-MLX)'],
    [/^qwen3\.6:35b(?:-|$)/, 'Qwen 3.6 (35B-A3B)'],
    [/^qwen3\.5:9b(?:-|$)/, 'Qwen 3.5 (9B Param)'],
    [/^qwen3\.5:4b(?:-|$)/, 'Qwen 3.5 (4B Param)'],
    [/^qwen3\.5:2b(?:-|$)/, 'Qwen 3.5 (2B Param)'],
    [/^qwen3(?::4b)?(?:-|$)/, 'Qwen 3 (4B Param)'],
    [/^gemma3:4b(?:-|$)/, 'Gemma 3 (4B Param)'],
    [/^gemma4:12b(?:-|$)/, 'Gemma 4 (12B Param)'],
    [/^gemma4:31b-mlx(?:-|$)/, 'Gemma 4 (31B-MLX)'],
    [/^ornith-1\.5:35b(?:-|$)/, 'Ornith 1.5 (35B Param)'],
    [/^ornith(?::(?:latest|9b))?(?:-|$)/, 'Ornith 1.0 (9B Param)'],
    [/^ornith:35b(?:-|$)/, 'Ornith 1.0 (35B Param)'],
    [/^lfm2\.5-thinking:1\.2b(?:-|$)/, 'LFM 2.5 Thinking (1.2B Param)'],
    [/^lfm2\.5(?::(?:latest|8b))?(?:-|$)/, 'LFM 2.5 (8B-A1B)'],
    [/^(?:gpt-oss(?::(?:latest|20b))?|openai\/gpt-oss-20b)$/, 'GPT OSS (20B Param)'],
    [/^minicpm-v4\.5:8b(?:-|$)/, 'MiniCPM-V 4.5 (8B Param)'],
    [/^granite4\.1:3b(?:-|$)/, 'Granite 4.1 (3B Param)'],
    [/^granite4\.1:30b(?:-|$)/, 'Granite 4.1 (30B Param)'],
    [/^granite4\.2:3b(?:-|$)/, 'Granite 4.2 (3B Param)'],
    [/^granite4\.2(?::(?:latest|8b))?(?:-|$)/, 'Granite 4.2 (8B Param)'],
    [/^granite4\.2:30b(?:-|$)/, 'Granite 4.2 (30B Param)'],
    [/^tev1:0\.8b(?:-|$)/, 'Tev1 (0.8B Param)'],
    [/^tev1(?::(?:latest|4b))?(?:-|$)/, 'Tev1 (4B Param)'],
    [/^nimble(?::(?:latest|9b))?(?:-|$)/, 'Nimble (9B Param)'],
    [/^clef-flash(?::(?:latest|9b))?(?:-|$)/, 'Clef Flash (9B Param)'],
    [/^clef(?::(?:latest|27b))?(?:-|$)/, 'Clef (27B Param)'],
    [/^granite4:3b(?:-|$)/, 'Granite 4.0 (3B Param)'],
    [/^nemotron-3-nano:4b(?:-|$)/, 'Nemotron 3 Nano (4B Param)'],
    [/^nemotron3:33b(?:-|$)/, 'Nemotron 3 Nano Omni (33B Param)'],
    [/^nemotron-3\.5-lightning:30b-mlx(?:-|$)/, 'Nemotron 3.5 Lightning (30B-MLX)'],
    [/^laguna-xs-2\.1:q8_0$/, 'Laguna XS 2.1 (33B-A3B Q8)'],
    [/^devstral-small-2:24b(?:-|$)/, 'Devstral Small 2 (24B Param)'],
    [/^mistral-medium-3\.5(?::(?:latest|128b))?(?:-|$)/, 'Mistral Medium 3.5 (128B Param)'],
    [/^ministral-3:3b(?:-|$)/, 'Ministral 3 (3B Param)'],
    [/^ministral-3:14b(?:-|$)/, 'Ministral 3 (14B Param)'],
    [/^muse-glimmer:30b-mlx(?:-|$)/, 'Muse Glimmer (30B-MLX)'],
    [/^llama3\.1:8b(?:-|$)/, 'Llama 3.1 (8B Param)'],
    [/^deepseek-r1:1\.5b(?:-|$)/, 'R1 (1.5B Param)'],
    [/^deepseek-r1:8b(?:-|$)/, 'R1 (8B Param)'],
    [/^rnj-1(?::(?:latest|8b))?(?:-|$)/, 'Rnj-1 (8B Param)'],
    [/^glm-4\.7-flash:q4_k_m(?:-|$)/, 'GLM-4.7-Flash (30B-A3B Q4)'],
    [/^north-mini-code-1\.0:q4_k_m(?:-|$)/, 'North Mini Code 1.0 (30B-A3B Q4)'],
    [/^llama3\.2:3b(?:-|$)/, 'Llama 3.2 (3B Param)']
  ]
  return known.find(([pattern]) => pattern.test(key))?.[1]
}

export function taskWraithModelLabel(
  provider: string,
  model: string | null | undefined
): string | undefined {
  const raw = String(model || '').trim()
  if (!raw) return undefined
  const runtimeProvider = String(provider || '')
    .trim()
    .toLowerCase()
  if (runtimeProvider === 'pi') return resolvePiModelLabel(raw) || raw
  if (runtimeProvider === 'ollama') return ollamaModelLabel(raw) || raw
  const key = raw.toLowerCase()
  if (runtimeProvider === 'cursor') {
    const base = cursorGrokBaseModelId(key)
    if (base) return base === 'grok-4.6' ? 'Grok 4.6' : 'Grok 4.5'
  }
  if (runtimeProvider === 'grok' && isGrokReasoningModelId(key)) {
    return key === 'grok-4.6' ? 'Grok 4.6 Fast' : 'Grok 4.5 Fast'
  }
  if (runtimeProvider === 'devin') {
    // Devin ids can collide with other seats' ids in the flat table below
    // (`glm-5-2` is also Mistral's hosted GLM), so they resolve first and
    // only through their own catalogue.
    const devinLabel = DEVIN_MODEL_LABELS[key]
    if (devinLabel) return devinLabel
  }
  if (KNOWN_MODEL_LABELS[key]) return KNOWN_MODEL_LABELS[key]
  const claude = key
    .replace(/^preview:anthropic:/, '')
    .match(/^claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d+))?(-1m)?$/)
  if (claude) {
    return `${titleWords(claude[1])} ${claude[2]}${claude[3] ? `.${claude[3]}` : ''}${
      claude[4] ? ' 1M' : ''
    }`
  }
  if (/^gpt-\d/.test(key)) {
    const [version, ...suffix] = key.slice(4).split('-')
    return `GPT-${version}${suffix.length ? ` ${titleWords(suffix.join('-'))}` : ''}`
  }
  if (/^kimi-k/i.test(raw)) {
    return raw
      .replace(/^kimi-/i, '')
      .replace(/^k/i, 'K')
      .replace(/-code$/i, ' Coding')
  }
  if (/^gemini-/i.test(raw)) return titleWords(raw)
  return raw
}

export function taskWraithProviderAccent(hueKey: string): string {
  const key = canonicalAccentKey(hueKey)
  return key ? TASKWRAITH_PROVIDER_ACCENTS[key] : TASKWRAITH_PROVIDER_ACCENTS.ensemble
}

export function taskWraithProviderLabel(provider: string): string {
  const id = String(provider || '')
    .trim()
    .toLowerCase()
  return PROVIDER_LABELS[id] ?? (id ? id[0].toUpperCase() + id.slice(1) : 'TaskWraith')
}

export function taskWraithProviderShortCode(provider: string, displayLabel?: string): string {
  const id = String(provider || '')
    .trim()
    .toLowerCase()
  if (PROVIDER_SHORT_CODES[id]) return PROVIDER_SHORT_CODES[id]
  const letters = String(displayLabel || provider)
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
  return (letters.slice(0, 3) || 'TW').padEnd(3, 'W')
}

export function resolveTaskWraithProviderPresentation(
  provider: string | null | undefined,
  model?: string | null,
  modelLabel?: string | null
): TaskWraithControlProviderPresentation {
  const runtimeProvider = String(provider || 'ensemble')
    .trim()
    .toLowerCase()
  const rawModel = String(model || '').trim()
  const rawModelLabel = String(modelLabel || '').trim()
  let hueKey = runtimeProvider
  let displayProvider = taskWraithProviderLabel(runtimeProvider)
  let resolvedModelLabel = rawModelLabel || taskWraithModelLabel(runtimeProvider, rawModel)

  if (runtimeProvider === 'ollama') {
    const brand = matchOllamaBrand(rawModel, rawModelLabel)
    if (brand) {
      hueKey = brand.providerClass
      displayProvider = brand.providerLabel
      resolvedModelLabel =
        rawModelLabel || taskWraithModelLabel(runtimeProvider, rawModel) || brand.fallbackModelLabel
    }
  } else if (runtimeProvider === 'pi') {
    const brand = resolvePiUpstreamBrand(rawModel)
    if (brand) {
      hueKey = brand.hueClass
      displayProvider = brand.label
      resolvedModelLabel = rawModelLabel || resolvePiModelLabel(rawModel) || rawModel || undefined
    }
  }

  return {
    runtimeProvider,
    displayProvider,
    hueKey,
    accent: taskWraithProviderAccent(hueKey),
    ...(rawModel ? { model: rawModel } : {}),
    ...(resolvedModelLabel ? { modelLabel: resolvedModelLabel } : {}),
    shortCode: taskWraithProviderShortCode(hueKey, displayProvider)
  }
}
