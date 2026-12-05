/**
 * Mistral Vibe model constants and reasoning effort configuration.
 *
 * This file mirrors the structure of grok45Models.ts and provides
 * constants for Mistral's Thinking levels (off, low, medium, high, max)
 * which are now configurable for Devstral Small and Mistral 3.5 Medium models.
 */

export const MISTRAL_DEVSTRAL_SMALL_MODEL_ID = 'devstral-small'
export const MISTRAL_MEDIUM_35_MODEL_ID = 'mistral-medium-3.5'
/**
 * The `name` Vibe gives Medium 3.5 in its own model list, as distinct from the
 * `mistral-medium-3.5` alias a session selects it by. A pin must send both.
 */
export const MISTRAL_MEDIUM_35_VIBE_NAME = 'mistral-vibe-cli-latest'
export const MISTRAL_GLM_54_MODEL_ID = 'zai-glm-5-4'
export const MISTRAL_GLM_54_REASONING_EFFORTS = ['off', 'high'] as const

/**
 * Mistral Large 4 on the API-key lane — the row that existed before the Vibe
 * plan lane, billed per token on the user's own Mistral key.
 */
export const MISTRAL_LARGE_4_MODEL_ID = 'mistral-large-4'

// Saved picker ids distinguish credential lanes even when Vibe uses the same alias.
export const MISTRAL_LARGE_4_VIBE_MODEL_ID = 'mistral-large-4-hosted'
export const MISTRAL_LARGE_4_VIBE_ROW = {
  id: MISTRAL_LARGE_4_VIBE_MODEL_ID,
  label: 'Mistral Large 4 (Vibe Plan)',
  description: '1M context - Vibe plan quota',
  defaultReasoningEffort: 'high'
} as const

export const MISTRAL_DEEPSEEK_MODEL_ID = 'deepseek-v4-1-flash-1017'
export const MISTRAL_DEEPSEEK_VIBE_MODEL_ID = 'deepseek-v4-1-flash-1017-hosted'
export const MISTRAL_DEEPSEEK_CONTEXT_WINDOW = 1_048_576
export const MISTRAL_DEEPSEEK_RATE = {
  inputUsdPerMillion: 0.3,
  cachedInputUsdPerMillion: 0.007,
  outputUsdPerMillion: 1.2
} as const
export const MISTRAL_DEEPSEEK_API_ROW = {
  id: MISTRAL_DEEPSEEK_MODEL_ID,
  label: 'DeepSeek V4.1 Flash 1017 (via Mistral)',
  description: '1M context - $0.30/$1.20 per Mtok',
  defaultReasoningEffort: 'high'
} as const
export const MISTRAL_DEEPSEEK_VIBE_ROW = {
  id: MISTRAL_DEEPSEEK_VIBE_MODEL_ID,
  label: 'DeepSeek V4.1 Flash 1017 (Vibe Plan)',
  description: '1M context - Vibe plan quota',
  defaultReasoningEffort: 'high'
} as const

/**
 * Mistral Thinking levels as reasoning effort options.
 * These match the Vibe CLI's ThinkingLevel enum (off, low, medium, high, max).
 */
export const MISTRAL_REASONING_EFFORTS = [
  { reasoningEffort: 'off' },
  { reasoningEffort: 'low' },
  { reasoningEffort: 'medium' },
  { reasoningEffort: 'high' },
  { reasoningEffort: 'max' }
] as const

/**
 * Default reasoning effort for Mistral models that support configurable
 * thinking.
 */
export const MISTRAL_DEFAULT_REASONING_EFFORT = 'medium'

/**
 * Set of Mistral model IDs that support configurable Thinking levels.
 * Includes current aliases and legacy IDs so existing chats/presets keep
 * their picker semantics.
 */
export const MISTRAL_THINKING_CAPABLE_MODEL_IDS = new Set<string>([
  MISTRAL_DEVSTRAL_SMALL_MODEL_ID,
  MISTRAL_MEDIUM_35_MODEL_ID,
  // Hosted GLM-5.2 (Vibe subscription) exposes the same off/low/medium/high/max ladder.
  'glm-5-2',
  // Hosted GLM-5.3 (Vibe subscription, added 2026-09-21) — same ladder as 5.2.
  'glm-5-3',
  MISTRAL_GLM_54_MODEL_ID,
  // Mistral Large 4 (API key, added 2026-10-06). docs.mistral.ai lists it with
  // adjustable `reasoning_effort`; Vibe maps this ladder onto its none/high.
  MISTRAL_LARGE_4_MODEL_ID,
  // The same model on the Vibe plan: same ladder, different lane.
  MISTRAL_LARGE_4_VIBE_MODEL_ID,
  MISTRAL_DEEPSEEK_MODEL_ID,
  MISTRAL_DEEPSEEK_VIBE_MODEL_ID,
  'devstral-small-latest',
  'mistral-vibe-cli-latest',
  'mistral-small-2603',
  'mistral-medium-latest'
] as const)

/**
 * Check if a given Mistral seat model ID supports configurable Thinking
 * levels.
 */
export function isMistralThinkingCapableModel(modelId: string | null | undefined): boolean {
  const id = String(modelId || '')
    .trim()
    .toLowerCase()
  return MISTRAL_THINKING_CAPABLE_MODEL_IDS.has(id)
}

/**
 * Check if a Pi namespace model ID is a Mistral model that supports
 * configurable Thinking levels when routed through the Pi BYOK lane.
 */
export function isPiMistralThinkingCapableModel(modelId: string | null | undefined): boolean {
  const id = String(modelId || '')
    .trim()
    .toLowerCase()
  if (!id.startsWith('mistral/')) return false
  return isMistralThinkingCapableModel(id.slice('mistral/'.length))
}

/**
 * Normalize a reasoning effort value to a valid Mistral Thinking level.
 * Clamps unknown values to the default rather than passing them through.
 */
export function normalizeMistralReasoningEffort(
  value: string | null | undefined,
  fallback: string = MISTRAL_DEFAULT_REASONING_EFFORT
): string {
  const effort = String(value || '')
    .trim()
    .toLowerCase()
  const validEfforts = MISTRAL_REASONING_EFFORTS.map((effortOption) => effortOption.reasoningEffort)
  return validEfforts.includes(effort as any) ? effort : fallback
}

type MistralThinkingLevel = (typeof MISTRAL_REASONING_EFFORTS)[number]['reasoningEffort']

const LARGE_4_LEVELS = ['low', 'medium', 'high'] as const
const GLM_53_LEVELS = ['low', 'high', 'max'] as const
// These levels work with both the legacy and current Vibe ACP vocabularies.
export const MISTRAL_DEEPSEEK_THINKING_LEVELS = ['off', 'low', 'high', 'max'] as const

const NATIVE_LEVELS_BY_MODEL = new Map<string, readonly MistralThinkingLevel[]>([
  [MISTRAL_LARGE_4_MODEL_ID, LARGE_4_LEVELS],
  [MISTRAL_LARGE_4_VIBE_MODEL_ID, LARGE_4_LEVELS],
  [MISTRAL_DEEPSEEK_MODEL_ID, MISTRAL_DEEPSEEK_THINKING_LEVELS],
  [MISTRAL_DEEPSEEK_VIBE_MODEL_ID, MISTRAL_DEEPSEEK_THINKING_LEVELS],
  ['glm-5-3', GLM_53_LEVELS],
  ['zai-glm-5-3', GLM_53_LEVELS],
  [MISTRAL_GLM_54_MODEL_ID, MISTRAL_GLM_54_REASONING_EFFORTS]
])

export function mistralNativeThinkingLevels(
  model: string | null | undefined
): readonly MistralThinkingLevel[] | undefined {
  return NATIVE_LEVELS_BY_MODEL.get(model?.trim().toLowerCase() ?? '')
}

/**
 * Keep legacy saved options usable. The older Vibe mapping already treated
 * `medium` on GLM as high; Large 4's highest native effort is high.
 *
 * Preserve Vibe's off sentinel, including the desktop's introduction. Modern
 * Vibe sends the lowest supported effort when a model cannot disable thinking.
 */
export function normalizeMistralNativeThinkingLevel(
  model: string | null | undefined,
  level: MistralThinkingLevel
): MistralThinkingLevel {
  const nativeLevels = mistralNativeThinkingLevels(model)
  if (!nativeLevels || level === 'off' || nativeLevels.includes(level)) return level
  return 'high'
}
