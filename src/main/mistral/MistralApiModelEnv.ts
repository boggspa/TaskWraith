/**
 * Pin a Mistral model into Vibe's launch environment.
 *
 * `vibe-acp` switches only to an alias in its own loaded model list
 * (`set_config_option model=` matches `config.models`). That list is Vibe's
 * built-ins, its plan extras and the user's ~/.vibe/config.toml, and none of
 * TaskWraith's API-key rows are in it. The switch was therefore never sent, and
 * the turn ran Vibe's persisted model on the user's API key. Measured
 * 2026-10-06 against Vibe's own session logs: 206 key-marked turns between
 * 2026-08-17 and 2026-09-09, none priced as the model that was requested.
 *
 * Vibe 2.25 reads VIBE_* variables above the user TOML (its EnvironmentLayer).
 * `VIBE_MODELS` adds the selected model by alias, and models deep-merge, so the
 * user's own entries survive. `VIBE_ACTIVE_MODEL` then opens the session on it.
 * Nothing is written to disk.
 *
 * Thinking travels in the same entry on purpose. The environment is not a
 * durable Vibe layer, so a later `set_config_option thinking=` on this alias
 * would materialize a full `[[models]]` entry for it in the user's real
 * config.toml. Opening the session at the run's thinking level means it
 * already reports the requested value, and TaskWraith never sends that write.
 */
import { mistralRuntimeWireModelId } from '../../shared/mistralRuntimeModelId'
import { modelRequiresApiKey } from '../../shared/apiKeyModelIndicator'
import {
  isMistralThinkingCapableModel,
  MISTRAL_DEEPSEEK_CONTEXT_WINDOW,
  MISTRAL_DEEPSEEK_MODEL_ID,
  MISTRAL_DEEPSEEK_RATE,
  MISTRAL_DEEPSEEK_VIBE_MODEL_ID,
  MISTRAL_GLM_54_MODEL_ID,
  MISTRAL_LARGE_4_VIBE_MODEL_ID,
  MISTRAL_MEDIUM_35_MODEL_ID,
  mistralNativeThinkingLevels,
  MISTRAL_REASONING_EFFORTS,
  normalizeMistralNativeThinkingLevel,
  MISTRAL_MEDIUM_35_VIBE_NAME
} from '../../shared/mistralModels'
import { taskWraithModelLabel } from '../../shared/taskWraithProviderPresentation'
import {
  MISTRAL_SEAT_MODELS,
  mistralVibeModelAlias,
  type MistralThinkingLevel
} from './MistralCliArgs'
import { mistralModelRate } from './MistralUsage'

export const VIBE_MODELS_ENV = 'VIBE_MODELS'
export const VIBE_ACTIVE_MODEL_ENV = 'VIBE_ACTIVE_MODEL'
export const VIBE_PROVIDERS_ENV = 'VIBE_PROVIDERS'

/**
 * Image input for each key-marked seat model. Vibe refuses an image turn on a
 * model without it, or reroutes the image through a separate vision model.
 * Mirrors PI_STATIC_MODELS `images` wherever the Pi lane carries the same
 * Mistral API model (a test pins the agreement); `mistral-large-4` and
 * `zai-glm-5-3` are seat-only rows, sourced from api.mistral.ai/v1/models.
 */
export const MISTRAL_API_MODEL_IMAGE_INPUT: Readonly<Record<string, boolean>> = {
  'mistral-large-4': true,
  [MISTRAL_DEEPSEEK_MODEL_ID]: true,
  'zai-glm-5-3': false,
  'zai-glm-5-4': true,
  'mistral-large-2512': true,
  'zai-glm-5-2': false,
  'codestral-2508': false,
  'mistral-small-2603': true,
  'labs-leanstral-1-5': false,
  'mistral-medium-latest': true,
  // Medium 3 (25.05) and Medium 3.1 (25.08) left the API on 2026-08-31 and
  // are no longer seat models, so they carry no image-input entry either.
  'ministral-14b-2512': true,
  'ministral-8b-2512': true,
  'ministral-3b-2512': true
}

/**
 * Starting level for a thinking-capable API model when the run names none.
 * Keep the existing high default for rows with a TaskWraith thinking picker.
 */
const MISTRAL_API_DEFAULT_THINKING: MistralThinkingLevel = 'high'

export interface MistralApiModelVibeConfig {
  env: Record<typeof VIBE_MODELS_ENV | typeof VIBE_ACTIVE_MODEL_ENV, string> &
    Partial<Record<typeof VIBE_PROVIDERS_ENV, string>>
  /** The level the session opens at, and so the only one it can be asked for. */
  thinkingLevel: MistralThinkingLevel
}

/**
 * The Vibe environment that opens a session on a key-marked seat model, or
 * null for a subscription model or an id outside this seat's catalogue.
 *
 * Only forward a requested effort when the model has a TaskWraith thinking
 * picker or a verified native ladder. Keep the existing default for both.
 */
export function mistralApiModelVibeConfig(
  model: string | null | undefined,
  requestedThinking: MistralThinkingLevel | null | undefined
): MistralApiModelVibeConfig | null {
  const alias = typeof model === 'string' ? model.trim() : ''
  const runtimeId = mistralRuntimeWireModelId(alias, 'api')
  if (!runtimeId && !(MISTRAL_SEAT_MODELS as readonly string[]).includes(alias)) return null
  if (!modelRequiresApiKey('mistral', alias)) return null
  return pinnedModelConfig(alias, runtimeId ?? alias, requestedThinking)
}

/** Supply the model before ACP opens, even when Vibe's remote catalogue is cold. */
export function mistralPlanModelVibeConfig(
  model: string | null | undefined,
  requestedThinking: MistralThinkingLevel | null | undefined
): MistralApiModelVibeConfig | null {
  if (model === MISTRAL_LARGE_4_VIBE_MODEL_ID) {
    return pinnedModelConfig(model, 'mistral-large-4-0', requestedThinking)
  }
  if (model === MISTRAL_DEEPSEEK_VIBE_MODEL_ID) {
    return pinnedModelConfig(model, MISTRAL_DEEPSEEK_MODEL_ID, requestedThinking)
  }
  // The seat default. Callers normalize first, so the older alias a chat may
  // still store for this model arrives here as the display id. It is not
  // guaranteed to be advertised: Vibe's bundled list yields to the user's own
  // ~/.vibe/config.toml, and a config that defines `[[models]]` drops every
  // bundled alias it does not repeat. The strict `model` config then aborts
  // the turn before the prompt is sent ("it is not in the advertised values").
  // Pinning supplies the alias regardless of that file, the same way the two
  // rows above already do. Measured against vibe-acp 3.1.4 on 2026-12-05.
  if (model === MISTRAL_MEDIUM_35_MODEL_ID) {
    return pinnedModelConfig(model, MISTRAL_MEDIUM_35_VIBE_NAME, requestedThinking)
  }
  return null
}

function pinnedModelConfig(
  model: string,
  name: string,
  requestedThinking: MistralThinkingLevel | null | undefined
): MistralApiModelVibeConfig {
  const alias = mistralVibeModelAlias(model)
  const nativeLevels = mistralNativeThinkingLevels(model)
  const hasThinkingPicker = isMistralThinkingCapableModel(model)
  const defaultThinking = hasThinkingPicker ? MISTRAL_API_DEFAULT_THINKING : 'off'
  // A pinned model's session advertises exactly the ladder the pin declares,
  // so Medium 3.5's pin must carry the ladder this seat offers for it. Left
  // out, the session would advertise Vibe's own two levels and a saved
  // `medium` / `max` effort could no longer be honoured (measured on
  // vibe-acp 3.1.4). Scoped to this model: no other row's pin changes here.
  // Both ladders are plain strings here: a native one, or this seat's own.
  const mediumLadder = MISTRAL_REASONING_EFFORTS.map((effort) => effort.reasoningEffort)
  const pinnedLevels =
    nativeLevels ?? (model === MISTRAL_MEDIUM_35_MODEL_ID ? mediumLadder : undefined)
  const thinkingLevel =
    nativeLevels || hasThinkingPicker
      ? normalizeMistralNativeThinkingLevel(model, requestedThinking ?? defaultThinking)
      : 'off'
  const rate = mistralModelRate(model)
  const useEuEndpoint = alias === MISTRAL_GLM_54_MODEL_ID
  const entry = {
    name,
    provider: 'mistral',
    alias,
    display_name: taskWraithModelLabel('mistral', model) ?? alias,
    input_price: rate.inputUsdPerMillion,
    output_price: rate.outputUsdPerMillion,
    thinking: thinkingLevel,
    ...(pinnedLevels ? { thinking_levels: pinnedLevels } : {}),
    supports_images: MISTRAL_API_MODEL_IMAGE_INPUT[alias] === true,
    ...(name === MISTRAL_DEEPSEEK_MODEL_ID
      ? {
          max_context_length: MISTRAL_DEEPSEEK_CONTEXT_WINDOW,
          cached_input_price: MISTRAL_DEEPSEEK_RATE.cachedInputUsdPerMillion
        }
      : {}),
    ...(useEuEndpoint ? { max_context_length: 1_000_000 } : {})
  }
  return {
    env: {
      [VIBE_MODELS_ENV]: JSON.stringify([entry]),
      [VIBE_ACTIVE_MODEL_ENV]: alias,
      // Mistral launched this deployment on its EU regional endpoint.
      ...(useEuEndpoint
        ? {
            [VIBE_PROVIDERS_ENV]: JSON.stringify([
              {
                name: 'mistral',
                api_base: 'https://api.eu.mistral.ai/v1',
                api_key_env_var: 'MISTRAL_API_KEY',
                backend: 'mistral',
                preserve_api_base: true
              }
            ])
          }
        : {})
    },
    thinkingLevel
  }
}
