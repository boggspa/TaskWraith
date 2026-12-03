import type { MistralThinkingLevel } from './MistralCliArgs'

const LARGE_4_LEVELS = ['low', 'medium', 'high'] as const
const GLM_53_LEVELS = ['low', 'high', 'max'] as const

const NATIVE_LEVELS_BY_MODEL = new Map<string, readonly MistralThinkingLevel[]>([
  ['mistral-large-4', LARGE_4_LEVELS],
  ['mistral-large-4-hosted', LARGE_4_LEVELS],
  ['glm-5-3', GLM_53_LEVELS],
  ['zai-glm-5-3', GLM_53_LEVELS]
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
