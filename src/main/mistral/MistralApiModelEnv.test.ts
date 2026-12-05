import { describe, expect, it } from 'vitest'
import { PI_STATIC_MODELS } from '../../host-shared/pi/PiModels'
import { modelRequiresApiKey } from '../../shared/apiKeyModelIndicator'
import {
  MISTRAL_API_MODEL_IMAGE_INPUT,
  mistralApiModelVibeConfig,
  mistralPlanModelVibeConfig,
  VIBE_ACTIVE_MODEL_ENV,
  VIBE_MODELS_ENV,
  VIBE_PROVIDERS_ENV
} from './MistralApiModelEnv'
import { MISTRAL_SEAT_MODELS } from './MistralCliArgs'
import { normalizeMistralModel, mistralVibeModelAlias } from './MistralCliArgs'
import { resolveMistralCredentialLaunch } from './MistralCredentialLane'

const KEY_MARKED_SEAT_MODELS = MISTRAL_SEAT_MODELS.filter((model) =>
  modelRequiresApiKey('mistral', model)
)

function vibeModels(model: string, thinking: Parameters<typeof mistralApiModelVibeConfig>[1]) {
  const config = mistralApiModelVibeConfig(model, thinking)
  if (!config) throw new Error(`no Vibe config for ${model}`)
  return { config, entries: JSON.parse(config.env[VIBE_MODELS_ENV]) as Record<string, unknown>[] }
}

function planModels(model: string, thinking: Parameters<typeof mistralPlanModelVibeConfig>[1]) {
  const config = mistralPlanModelVibeConfig(model, thinking)
  if (!config) throw new Error(`no Vibe plan config for ${model}`)
  return { config, entries: JSON.parse(config.env[VIBE_MODELS_ENV]) as Record<string, unknown>[] }
}

/**
 * The aliases `vibe-acp` 3.1.4 advertised for a bare `session/new` on a
 * machine whose ~/.vibe/config.toml defines its own `[[models]]` (measured
 * 2026-12-05). The list is the point of the pin: a Vibe config that names its
 * own models drops every bundled alias it does not repeat.
 */
const USER_CONFIG_ADVERTISED_ALIASES = [
  'mistral-large-4-0',
  'zai-glm-5-3',
  'zai-glm-5-3-flash',
  'deepseek-v4-1-flash-1017',
  'glm-5-2',
  'zai-glm-5-4'
]

describe("Vibe plan pins are independent of the user's Vibe config", () => {
  it('pins the subscription default so the strict model config can select it', () => {
    // The failure this guards: the seat default is absent from the list the
    // CLI advertises, so the turn aborted before the prompt was sent.
    expect(USER_CONFIG_ADVERTISED_ALIASES).not.toContain('mistral-medium-3.5')
    const { config, entries } = planModels('mistral-medium-3.5', 'medium')
    expect(config.env[VIBE_ACTIVE_MODEL_ENV]).toBe('mistral-medium-3.5')
    expect(entries).toHaveLength(1)
    // `name` is Vibe's own wire name for the model; `alias` is what ACP
    // selects, and it must equal the value the session config requests.
    expect(entries[0]).toMatchObject({
      name: 'mistral-vibe-cli-latest',
      provider: 'mistral',
      alias: 'mistral-medium-3.5',
      thinking: 'medium'
    })
    expect(mistralVibeModelAlias(normalizeMistralModel('mistral-medium-3.5'))).toBe(
      'mistral-medium-3.5'
    )
  })

  it('pins a chat that still stores the older alias for the same model', () => {
    // The launch path normalizes before it pins, so the older alias reaches
    // this pin as the display id and is selected by the same ACP value.
    const model = normalizeMistralModel('mistral-vibe-cli-latest')
    expect(model).toBe('mistral-medium-3.5')
    const { config } = planModels(model, 'medium')
    expect(config.env[VIBE_ACTIVE_MODEL_ENV]).toBe('mistral-medium-3.5')
    expect(mistralVibeModelAlias(model)).toBe('mistral-medium-3.5')
  })

  it("declares this seat's ladder on the Medium 3.5 pin so a saved effort stays selectable", () => {
    const { entries } = planModels('mistral-medium-3.5', 'max')
    expect(entries[0]?.thinking_levels).toEqual(['off', 'low', 'medium', 'high', 'max'])
    expect(entries[0]?.thinking).toBe('max')
  })

  it('leaves every other subscription row unpinned', () => {
    for (const model of MISTRAL_SEAT_MODELS) {
      if (modelRequiresApiKey('mistral', model)) continue
      const pinned =
        model === 'mistral-large-4-hosted' ||
        model === 'deepseek-v4-1-flash-1017-hosted' ||
        model === 'mistral-medium-3.5'
      expect(mistralPlanModelVibeConfig(model, 'high') !== null, model).toBe(pinned)
    }
  })

  it('does not add a ladder to pins that never declared one', () => {
    // Guards the scope of the Medium 3.5 change: an API row with a thinking
    // picker keeps its previous pin shape.
    expect(vibeModels('mistral-small-2603', 'high').entries[0]).not.toHaveProperty(
      'thinking_levels'
    )
  })
})

describe('a Large 4 Plan selection reaches the launch unchanged', () => {
  const selected = 'mistral-large-4-hosted'

  it('keeps the selection through normalization, the lane and the ACP model value', () => {
    const model = normalizeMistralModel(selected)
    expect(model).toBe(selected)
    const launch = resolveMistralCredentialLaunch({
      model,
      resolvedEnv: { PATH: '/usr/bin' },
      storedApiKeyPresent: false,
      ambientApiKeyAllowed: false,
      thinkingLevel: 'high'
    })
    expect(launch.lane).toBe('vibe-subscription')
    expect(launch.missingApiKey).toBe(false)
    expect(launch.thinkingLevel).toBe('high')
    const entries = JSON.parse(launch.childEnv.VIBE_MODELS ?? '[]') as Record<string, unknown>[]
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      name: 'mistral-large-4-0',
      alias: 'mistral-large-4',
      thinking: 'high'
    })
    // The alias the session opens on, the alias the pin declares and the value
    // the strict `model` config requests must all be the same string.
    const acpModel = mistralVibeModelAlias(model)
    expect(acpModel).toBe('mistral-large-4')
    expect(launch.childEnv[VIBE_ACTIVE_MODEL_ENV]).toBe(acpModel)
    expect(entries[0]?.alias).toBe(acpModel)
    // The selection is never replaced by the seat default.
    expect(acpModel).not.toBe('mistral-medium-3.5')
  })

  it('pins the same alias for the opening turn, at thinking off', () => {
    const launch = resolveMistralCredentialLaunch({
      model: selected,
      resolvedEnv: { PATH: '/usr/bin' },
      storedApiKeyPresent: false,
      ambientApiKeyAllowed: false,
      thinkingLevel: 'high'
    })
    const opening = JSON.parse(launch.introductionChildEnv.VIBE_MODELS ?? '[]') as Record<
      string,
      unknown
    >[]
    expect(opening).toHaveLength(1)
    expect(opening[0]).toMatchObject({ alias: 'mistral-large-4', thinking: 'off' })
    expect(launch.introductionChildEnv[VIBE_ACTIVE_MODEL_ENV]).toBe('mistral-large-4')
  })
})

describe('mistralApiModelVibeConfig', () => {
  it('pins a runtime-listed API id without changing its wire spelling', () => {
    const { config, entries } = vibeModels('mistral-api:future-coder', null)
    expect(config.env[VIBE_ACTIVE_MODEL_ENV]).toBe('future-coder')
    expect(entries[0]).toMatchObject({
      name: 'future-coder',
      alias: 'future-coder',
      provider: 'mistral'
    })
    expect(mistralApiModelVibeConfig('mistral-vibe:future-coder', null)).toBeNull()
  })

  it('pins Large 4 and maps the saved Max setting to its highest native effort', () => {
    const { config, entries } = vibeModels('mistral-large-4', 'max')
    expect(config.env[VIBE_ACTIVE_MODEL_ENV]).toBe('mistral-large-4')
    expect(config.thinkingLevel).toBe('high')
    expect(entries).toEqual([
      {
        name: 'mistral-large-4',
        provider: 'mistral',
        alias: 'mistral-large-4',
        display_name: 'Mistral Large 4',
        input_price: 0.68,
        output_price: 2.09,
        thinking: 'high',
        thinking_levels: ['low', 'medium', 'high'],
        supports_images: true
      }
    ])
  })

  it('keeps Medium available on Large 4', () => {
    expect(vibeModels('mistral-large-4', 'medium').config.thinkingLevel).toBe('medium')
  })

  it('offers native efforts and translates the legacy Medium value for API GLM-5.3', () => {
    const { config, entries } = vibeModels('zai-glm-5-3', 'medium')
    expect(config.thinkingLevel).toBe('high')
    expect(entries[0]?.thinking_levels).toEqual(['low', 'high', 'max'])
    expect(vibeModels('zai-glm-5-3', 'max').config.thinkingLevel).toBe('max')
    expect(vibeModels('zai-glm-5-3', null).config.thinkingLevel).toBe('off')
  })

  it('opens a thinking-capable model at high when the run names no level', () => {
    expect(vibeModels('mistral-large-4', null).config.thinkingLevel).toBe('high')
    expect(vibeModels('mistral-small-2603', undefined).entries[0]?.thinking).toBe('high')
  })

  it('pins DeepSeek on Mistral with its context, image input, and native thinking levels', () => {
    const { config, entries } = vibeModels('deepseek-v4-1-flash-1017', 'medium')
    expect(config.thinkingLevel).toBe('high')
    expect(entries[0]).toMatchObject({
      name: 'deepseek-v4-1-flash-1017',
      provider: 'mistral',
      thinking_levels: ['off', 'low', 'high', 'max'],
      supports_images: true,
      max_context_length: 1_048_576,
      cached_input_price: 0.007
    })
  })

  it('pins GLM-5.4 to the published EU API deployment with image input', () => {
    const { config, entries } = vibeModels('zai-glm-5-4', null)
    expect(config.env[VIBE_ACTIVE_MODEL_ENV]).toBe('zai-glm-5-4')
    expect(JSON.parse(config.env[VIBE_PROVIDERS_ENV]!)).toEqual([
      {
        name: 'mistral',
        api_base: 'https://api.eu.mistral.ai/v1',
        api_key_env_var: 'MISTRAL_API_KEY',
        backend: 'mistral',
        preserve_api_base: true
      }
    ])
    expect(entries[0]).toMatchObject({
      thinking: 'high',
      thinking_levels: ['off', 'high'],
      supports_images: true,
      max_context_length: 1_000_000
    })
    expect(vibeModels('zai-glm-5-3', 'high').config.env[VIBE_PROVIDERS_ENV]).toBeUndefined()
  })

  it('opens a model without a thinking ladder at off, whatever the run carried over', () => {
    const { config, entries } = vibeModels('mistral-large-2512', 'medium')
    expect(config.thinkingLevel).toBe('off')
    expect(entries[0]?.thinking).toBe('off')
  })

  it.each([
    'mistral-medium-3.5',
    'mistral-vibe-cli-latest',
    'glm-5-2',
    'glm-5-3',
    'mistral-large-4-hosted',
    'deepseek-v4-1-flash-1017-hosted',
    'mistral/mistral-large-2512',
    'devstral-2512',
    'not-a-mistral-model',
    '',
    null
  ])('leaves %s to Vibe', (model) => {
    expect(mistralApiModelVibeConfig(model, 'high')).toBeNull()
  })

  it.each(KEY_MARKED_SEAT_MODELS)('builds a complete entry for key-marked %s', (model) => {
    const { config, entries } = vibeModels(model, 'high')
    expect(config.env[VIBE_ACTIVE_MODEL_ENV]).toBe(model)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ name: model, provider: 'mistral', alias: model })
    expect(typeof entries[0]?.display_name).toBe('string')
    expect(entries[0]?.display_name).not.toBe(model)
    expect(MISTRAL_API_MODEL_IMAGE_INPUT).toHaveProperty(model)
  })

  it('keeps the image table to exactly the key-marked seat models', () => {
    expect(Object.keys(MISTRAL_API_MODEL_IMAGE_INPUT).sort()).toEqual(
      [...KEY_MARKED_SEAT_MODELS].sort()
    )
  })

  it('agrees with the Pi lane on image input wherever both carry the model', () => {
    for (const entry of PI_STATIC_MODELS) {
      if (entry.upstream !== 'mistral') continue
      if (!(entry.modelId in MISTRAL_API_MODEL_IMAGE_INPUT)) continue
      expect(MISTRAL_API_MODEL_IMAGE_INPUT[entry.modelId], entry.modelId).toBe(entry.images)
    }
  })
})
