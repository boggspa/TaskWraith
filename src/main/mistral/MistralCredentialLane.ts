import { mistralRuntimeWireModelId } from '../../shared/mistralRuntimeModelId'
import { modelRequiresApiKey } from '../../shared/apiKeyModelIndicator'
import { normalizeMistralNativeThinkingLevel } from '../../shared/mistralModels'
import {
  mistralApiModelVibeConfig,
  mistralPlanModelVibeConfig,
  VIBE_ACTIVE_MODEL_ENV
} from './MistralApiModelEnv'
import {
  MISTRAL_CREDENTIAL_ENV_VARS,
  scrubMistralCredentialEnv,
  type MistralThinkingLevel
} from './MistralCliArgs'

export type MistralCredentialLane = 'vibe-subscription' | 'byok-api-key'

export interface MistralCredentialLaunchInput {
  model: string | null | undefined
  resolvedEnv: Readonly<Record<string, string | undefined>>
  storedApiKeyPresent: boolean
  ambientApiKeyAllowed: boolean
  lane?: MistralCredentialLane
  /** The run's Vibe thinking level, already normalized; null when it names none. */
  thinkingLevel?: MistralThinkingLevel | null
}

export interface MistralCredentialLaunchResolution {
  lane: MistralCredentialLane
  childEnv: Record<string, string | undefined>
  /**
   * Env for the desktop's read-only opening turn, which runs at thinking `off`.
   * The same object as `childEnv` unless the model is pinned through
   * VIBE_MODELS, where switching thinking over ACP would write the model into
   * the user's ~/.vibe/config.toml; that opening is pinned at `off` instead.
   */
  introductionChildEnv: Record<string, string | undefined>
  /**
   * The thinking level to request for the working turn, normalized for the
   * selected model. For pinned models this is the level the session opens at,
   * so the request needs no config write.
   */
  thinkingLevel: MistralThinkingLevel | null
  credentialEnvPresent: boolean
  missingApiKey: boolean
}

/**
 * Resolve the credential lane from the model, never from credential presence.
 *
 * The picker uses `modelRequiresApiKey` to mark Mistral's API-only rows. Reusing
 * that predicate here makes the visible split executable: Vibe plan
 * models always have ambient/stored API credentials removed, while a key-marked
 * model can retain a credential only when it came from TaskWraith's encrypted
 * store or the user explicitly allowed an ambient BYOK key.
 *
 * API rows and the Large 4 and DeepSeek Vibe rows are pinned through
 * VIBE_MODELS / VIBE_ACTIVE_MODEL so ACP can select them on a cold start.
 */
export function resolveMistralCredentialLaunch(
  input: MistralCredentialLaunchInput
): MistralCredentialLaunchResolution {
  const lane =
    input.lane ??
    (modelRequiresApiKey('mistral', input.model) ? 'byok-api-key' : 'vibe-subscription')
  const credentialEnvPresent = MISTRAL_CREDENTIAL_ENV_VARS.some((name) => {
    const value = input.resolvedEnv[name]
    return typeof value === 'string' && value.trim().length > 0
  })
  const storedApiKey = input.resolvedEnv.MISTRAL_API_KEY
  const storedApiKeyAvailable =
    input.storedApiKeyPresent && typeof storedApiKey === 'string' && storedApiKey.trim().length > 0
  const ambientApiKeyAvailable = input.ambientApiKeyAllowed && credentialEnvPresent
  const missingApiKey = lane === 'byok-api-key' && !storedApiKeyAvailable && !ambientApiKeyAvailable

  let childEnv = scrubMistralCredentialEnv({ ...input.resolvedEnv })
  const discoveredVibeAlias = mistralRuntimeWireModelId(input.model, 'vibe')
  if (discoveredVibeAlias) childEnv[VIBE_ACTIVE_MODEL_ENV] = discoveredVibeAlias
  let introductionChildEnv = childEnv
  let thinkingLevel = input.thinkingLevel ?? null
  if (lane === 'byok-api-key' && !missingApiKey) {
    if (storedApiKeyAvailable) {
      // A TaskWraith-stored key is exact authority for MISTRAL_API_KEY only. Do
      // not let an unrelated ambient MISTRAL_TOKEN compete with it.
      childEnv.MISTRAL_API_KEY = storedApiKey
    } else {
      childEnv = { ...input.resolvedEnv }
    }
    introductionChildEnv = childEnv
  }
  const pinModel =
    lane === 'vibe-subscription' ? mistralPlanModelVibeConfig : mistralApiModelVibeConfig
  const working = missingApiKey ? null : pinModel(input.model, thinkingLevel)
  if (working) {
    const opening = pinModel(input.model, 'off')
    introductionChildEnv = { ...childEnv, ...opening?.env }
    childEnv = { ...childEnv, ...working.env }
    thinkingLevel = working.thinkingLevel
  } else if (lane === 'vibe-subscription' && thinkingLevel) {
    thinkingLevel = normalizeMistralNativeThinkingLevel(input.model, thinkingLevel)
  }

  return {
    lane,
    childEnv,
    introductionChildEnv,
    thinkingLevel,
    credentialEnvPresent,
    missingApiKey
  }
}
