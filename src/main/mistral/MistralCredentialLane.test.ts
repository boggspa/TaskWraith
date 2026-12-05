import { describe, expect, it } from 'vitest'
import { resolveMistralCredentialLaunch } from './MistralCredentialLane'
import { normalizeMistralModel } from './MistralCliArgs'

const credentialEnv = {
  PATH: '/usr/bin',
  MISTRAL_API_KEY: 'studio-key',
  MISTRAL_TOKEN: 'mistral-token'
}

describe('resolveMistralCredentialLaunch', () => {
  it.each(['devstral-small', 'devstral-small-latest', 'glm-5-2'])(
    'routes the Vibe model %s through the subscription and scrubs every API credential',
    (model) => {
      const result = resolveMistralCredentialLaunch({
        model,
        resolvedEnv: credentialEnv,
        storedApiKeyPresent: true,
        ambientApiKeyAllowed: true
      })

      expect(result).toMatchObject({
        lane: 'vibe-subscription',
        credentialEnvPresent: true,
        missingApiKey: false
      })
      // @portability-ok: asserts the fixture PATH passes through the credential lane unchanged — the code under test pins no literal
      expect(result.childEnv.PATH).toBe('/usr/bin')
      expect(result.childEnv.MISTRAL_API_KEY).toBeUndefined()
      expect(result.childEnv.MISTRAL_TOKEN).toBeUndefined()
      expect(result.childEnv.VIBE_MODELS).toBeUndefined()
      expect(result.childEnv.VIBE_ACTIVE_MODEL).toBeUndefined()
      expect(result.introductionChildEnv).toBe(result.childEnv)
    }
  )

  // The seat default must not depend on the user's ~/.vibe/config.toml. A
  // config that defines its own `[[models]]` drops bundled aliases it does not
  // repeat, and Vibe then never advertises `mistral-medium-3.5`; the strict
  // `model` config aborted the turn before the prompt was sent (vibe-acp
  // 3.1.4, measured 2026-12-05). The pin supplies the alias instead.
  it.each(['mistral-medium-3.5', 'mistral-vibe-cli-latest'])(
    'routes the Vibe default %s through the subscription, pins it and scrubs every API credential',
    (storedModel) => {
      // Both callers normalize the stored id before resolving the lane, which
      // folds the older alias onto the display id the pin is keyed on.
      const model = normalizeMistralModel(storedModel)
      const result = resolveMistralCredentialLaunch({
        model,
        resolvedEnv: credentialEnv,
        storedApiKeyPresent: true,
        ambientApiKeyAllowed: true
      })

      expect(result).toMatchObject({
        lane: 'vibe-subscription',
        credentialEnvPresent: true,
        missingApiKey: false
      })
      expect(result.childEnv.MISTRAL_API_KEY).toBeUndefined()
      expect(result.childEnv.MISTRAL_TOKEN).toBeUndefined()
      expect(result.childEnv.VIBE_ACTIVE_MODEL).toBe('mistral-medium-3.5')
      const entries = JSON.parse(String(result.childEnv.VIBE_MODELS)) as Record<string, unknown>[]
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({
        name: 'mistral-vibe-cli-latest',
        alias: 'mistral-medium-3.5'
      })
    }
  )

  it('passes the subscription thinking level through unchanged', () => {
    const result = resolveMistralCredentialLaunch({
      model: 'mistral-medium-3.5',
      resolvedEnv: credentialEnv,
      storedApiKeyPresent: false,
      ambientApiKeyAllowed: false,
      thinkingLevel: 'max'
    })
    expect(result.thinkingLevel).toBe('max')
    expect(
      resolveMistralCredentialLaunch({
        model: 'glm-5-2',
        resolvedEnv: credentialEnv,
        storedApiKeyPresent: false,
        ambientApiKeyAllowed: false
      }).thinkingLevel
    ).toBeNull()
  })

  it('maps legacy Medium to High on Vibe GLM-5.3 and keeps the run on quota', () => {
    const result = resolveMistralCredentialLaunch({
      model: 'glm-5-3',
      resolvedEnv: credentialEnv,
      storedApiKeyPresent: true,
      ambientApiKeyAllowed: true,
      thinkingLevel: 'medium'
    })
    expect(result.lane).toBe('vibe-subscription')
    expect(result.thinkingLevel).toBe('high')
    expect(result.childEnv.MISTRAL_API_KEY).toBeUndefined()
    expect(result.childEnv.VIBE_MODELS).toBeUndefined()
  })

  it.each([
    'mistral-large-2512',
    'deepseek-v4-1-flash-1017',
    'zai-glm-5-2',
    'codestral-2508',
    'mistral-small-2603',
    'ministral-8b-2512'
  ])('routes the key-marked model %s through BYOK', (model) => {
    const result = resolveMistralCredentialLaunch({
      model,
      resolvedEnv: credentialEnv,
      storedApiKeyPresent: true,
      ambientApiKeyAllowed: false
    })

    expect(result).toMatchObject({
      lane: 'byok-api-key',
      credentialEnvPresent: true,
      missingApiKey: false
    })
    expect(result.childEnv.MISTRAL_API_KEY).toBe('studio-key')
    expect(result.childEnv.MISTRAL_TOKEN).toBeUndefined()
    expect(result.childEnv.VIBE_ACTIVE_MODEL).toBe(model)
    expect(result.introductionChildEnv.VIBE_ACTIVE_MODEL).toBe(model)
    expect(result.introductionChildEnv.MISTRAL_API_KEY).toBe('studio-key')
    expect(result.introductionChildEnv.MISTRAL_TOKEN).toBeUndefined()
  })

  it.each([
    ['mistral-large-4-hosted', 'mistral-large-4', 'high'],
    ['deepseek-v4-1-flash-1017-hosted', 'deepseek-v4-1-flash-1017', 'max']
  ])('pins %s on the subscription without API credentials', (model, alias, thinking) => {
    const result = resolveMistralCredentialLaunch({
      model,
      resolvedEnv: credentialEnv,
      storedApiKeyPresent: true,
      ambientApiKeyAllowed: true,
      thinkingLevel: 'max'
    })
    expect(result.lane).toBe('vibe-subscription')
    expect(result.missingApiKey).toBe(false)
    expect(result.thinkingLevel).toBe(thinking)
    for (const env of [result.childEnv, result.introductionChildEnv]) {
      expect(env.MISTRAL_API_KEY).toBeUndefined()
      expect(env.MISTRAL_TOKEN).toBeUndefined()
      expect(env.VIBE_ACTIVE_MODEL).toBe(alias)
    }
    expect(JSON.parse(String(result.childEnv.VIBE_MODELS))[0]).toMatchObject({ alias, thinking })
    expect(JSON.parse(String(result.introductionChildEnv.VIBE_MODELS))[0]).toMatchObject({
      alias,
      thinking: 'off'
    })
  })

  it('opens a newly discovered Vibe model on its native alias without a key', () => {
    const launch = resolveMistralCredentialLaunch({
      model: 'mistral-vibe:zai-glm-5-4',
      resolvedEnv: credentialEnv,
      storedApiKeyPresent: true,
      ambientApiKeyAllowed: true
    })
    expect(launch.lane).toBe('vibe-subscription')
    expect(launch.childEnv.VIBE_ACTIVE_MODEL).toBe('zai-glm-5-4')
    expect(launch.childEnv.MISTRAL_API_KEY).toBeUndefined()
    expect(launch.childEnv.VIBE_MODELS).toBeUndefined()
  })

  it('pins Large 4 for the working turn and pins the opening at thinking off', () => {
    const result = resolveMistralCredentialLaunch({
      model: 'mistral-large-4',
      resolvedEnv: credentialEnv,
      storedApiKeyPresent: true,
      ambientApiKeyAllowed: false,
      thinkingLevel: 'max'
    })
    const working = JSON.parse(String(result.childEnv.VIBE_MODELS))
    const opening = JSON.parse(String(result.introductionChildEnv.VIBE_MODELS))
    expect(working).toEqual([
      expect.objectContaining({ alias: 'mistral-large-4', thinking: 'high' })
    ])
    expect(opening).toEqual([
      expect.objectContaining({ alias: 'mistral-large-4', thinking: 'off' })
    ])
    expect(result.thinkingLevel).toBe('high')
  })

  it('pins an ambient-key launch too', () => {
    const result = resolveMistralCredentialLaunch({
      model: 'zai-glm-5-3',
      resolvedEnv: credentialEnv,
      storedApiKeyPresent: false,
      ambientApiKeyAllowed: true,
      thinkingLevel: 'high'
    })
    expect(result.childEnv.MISTRAL_API_KEY).toBe('studio-key')
    expect(result.childEnv.VIBE_ACTIVE_MODEL).toBe('zai-glm-5-3')
    expect(result.thinkingLevel).toBe('high')
    expect(JSON.parse(String(result.childEnv.VIBE_MODELS))[0]?.thinking_levels).toEqual([
      'low',
      'high',
      'max'
    ])
    expect(JSON.parse(String(result.introductionChildEnv.VIBE_MODELS))[0]?.thinking).toBe('off')
  })

  it('fails closed when an API-only model has no authorized key', () => {
    const result = resolveMistralCredentialLaunch({
      model: 'mistral-large-2512',
      resolvedEnv: credentialEnv,
      storedApiKeyPresent: false,
      ambientApiKeyAllowed: false
    })

    expect(result).toMatchObject({
      lane: 'byok-api-key',
      credentialEnvPresent: true,
      missingApiKey: true
    })
    expect(result.childEnv.MISTRAL_API_KEY).toBeUndefined()
    expect(result.childEnv.MISTRAL_TOKEN).toBeUndefined()
    expect(result.childEnv.VIBE_MODELS).toBeUndefined()
    expect(result.childEnv.VIBE_ACTIVE_MODEL).toBeUndefined()
  })

  it('accepts an ambient key only behind the explicit environment opt-in', () => {
    const result = resolveMistralCredentialLaunch({
      model: 'mistral-large-2512',
      resolvedEnv: credentialEnv,
      storedApiKeyPresent: false,
      ambientApiKeyAllowed: true
    })

    expect(result.missingApiKey).toBe(false)
    expect(result.childEnv.MISTRAL_API_KEY).toBe('studio-key')
  })

  it('still rejects an explicitly enabled ambient lane when no credential exists', () => {
    const result = resolveMistralCredentialLaunch({
      model: 'mistral-large-2512',
      resolvedEnv: { PATH: '/usr/bin' },
      storedApiKeyPresent: false,
      ambientApiKeyAllowed: true
    })

    expect(result).toMatchObject({
      lane: 'byok-api-key',
      credentialEnvPresent: false,
      missingApiKey: true
    })
  })
})
