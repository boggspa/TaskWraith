import type { AgyModel } from './AntigravityCli'
import { ANTIGRAVITY_AGY_STATIC_MODEL_IDS as STATIC_AGY_MODEL_IDS } from '../../shared/antigravityStaticModelIds'

/**
 * These rows recover the model picker when an installed official CLI cannot
 * return its live catalogue. Binary presence is required and the official
 * runtime reports account or model availability on launch.
 *
 * Ids are the offerable rows from the verbatim `agy models` catalogue,
 * refreshed 2026-09-02 after Gemini 3.8 Flash became live and 2026-10-03 when
 * Claude Opus/Sonnet 5.5 (Low/Medium/High) replaced the Claude 4.x rows.
 * Argon's Low/Medium/High ids are present in the official CLI binary as of
 * 2026-10-13 and are offered throughout rollout, even before account discovery
 * advertises them. Unsupported accounts receive the upstream dispatch error.
 * Floor labels equal ids deliberately: the shared picker grouping derives the
 * same family label and effort ladder that the richer live labels produce.
 *
 * The full floor is returned only when live discovery yields nothing. Argon
 * also supplements admitted live lists during rollout. A
 * stale id fails at dispatch with agy's own model error rather than silently
 * hiding the provider.
 */
/**
 * Keep a narrow historical escape hatch: all model ids that pass through
 * `agy models` are now treated as offerable unless they are malformed.
 * `offerableAgyModels` remains the source-of-truth gate for this lane so any
 * future model-policy adjustments stay centralized here.
 */
export function isResoldFirstPartyAgyModelId(modelId: string): boolean {
  const trimmed = modelId.trim()
  return trimmed.length === 0
}

/** The one gate every agy model list must pass (live, cached, and floor). */
export function offerableAgyModels(models: readonly AgyModel[]): AgyModel[] {
  return models.filter((model) => !isResoldFirstPartyAgyModelId(model.id))
}

export function antigravityAgyStaticModels(): AgyModel[] {
  return STATIC_AGY_MODEL_IDS.map((id) => ({ id, label: id }))
}

export { STATIC_AGY_MODEL_IDS as ANTIGRAVITY_AGY_STATIC_MODEL_IDS }
