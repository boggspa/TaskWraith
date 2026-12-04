import { describe, expect, it, vi } from 'vitest'
import type { AppSettings } from './store/types'
import {
  ANTIGRAVITY_CONFIGURED_CATALOG_PROBE_DEADLINE_MS,
  CONFIGURED_PROVIDER_PROBE_DEADLINE_MS,
  createConfiguredProviderDetector,
  detectConfiguredProviders,
  type ConfiguredModelPublication,
  type DetectConfiguredProvidersDependencies
} from './ProviderConfiguration'

// Production dependencies touch Electron-owned state at module load. Every
// test injects deterministic seams, so keep those default modules inert here.
vi.mock('./providers/CliProviderRuntime', () => ({
  resolveCliProviderBinary: async () => ({ binaryPath: null })
}))
vi.mock('./ollama/OllamaProvider', () => ({
  getOllamaStatusSnapshot: async () => ({ available: false, modelCount: 0 })
}))

vi.mock('./antigravity/AntigravityModelDiscovery', () => ({
  discoverAuthenticatedAgyModels: async () => []
}))

function dependencies(kimi: {
  available: boolean
  authState?: string
}): DetectConfiguredProvidersDependencies {
  return {
    getKimiConfiguredStatus: async () => kimi,
    resolveProviderBinary: async () => ({ binaryPath: null }),
    getOllamaStatus: async () => ({ available: false, modelCount: 0 })
  }
}

describe('detectConfiguredProviders — Kimi roster configuration', () => {
  it('excludes binary/key presence when the roster status is unavailable', async () => {
    const settings = {
      kimiApiKey: 'encrypted-key',
      kimiBinaryPath: '/Users/test/.kimi-code/bin/kimi'
    } as AppSettings

    const configured = await detectConfiguredProviders(
      settings,
      dependencies({ available: false, authState: 'oauth' })
    )
    expect(configured.has('kimi')).toBe(false)
  })

  it('includes an authenticated OAuth-only runtime without a stored key', async () => {
    const configured = await detectConfiguredProviders(
      {} as AppSettings,
      dependencies({ available: true, authState: 'oauth' })
    )
    expect(configured.has('kimi')).toBe(true)
  })

  it('includes an admitted provider-key runtime but excludes unknown auth', async () => {
    const providerKey = await detectConfiguredProviders(
      {} as AppSettings,
      dependencies({ available: true, authState: 'api-key' })
    )
    const unknown = await detectConfiguredProviders(
      { kimiApiKey: 'encrypted-key' } as AppSettings,
      dependencies({ available: true, authState: 'unknown' })
    )

    expect(providerKey.has('kimi')).toBe(true)
    expect(unknown.has('kimi')).toBe(false)
  })

  it('excludes Kimi when no roster status dependency is wired', async () => {
    const configured = await detectConfiguredProviders(
      { kimiApiKey: 'encrypted-key', kimiBinaryPath: '/opt/kimi' } as AppSettings,
      {
        resolveProviderBinary: async () => ({ binaryPath: null }),
        getOllamaStatus: async () => ({ available: false, modelCount: 0 })
      }
    )
    expect(configured.has('kimi')).toBe(false)
  })
})

describe('detectConfiguredProviders — CLI binary probes', () => {
  it('does not let a stored Codex usage token override missing private-home auth', async () => {
    const settings = {
      codexUsageCredential: {
        encryptedAccessToken: 'usage-only-token',
        accountId: 'usage-account'
      }
    } as AppSettings
    const probe = vi.fn(async () => ({ available: true, authState: 'missing' }))

    const configured = await detectConfiguredProviders(settings, {
      getCodexConfiguredStatus: probe,
      resolveProviderBinary: async () => ({ binaryPath: null }),
      getOllamaStatus: async () => ({ available: false, modelCount: 0 })
    })

    expect(probe).toHaveBeenCalledOnce()
    expect(configured.has('codex')).toBe(false)
  })

  it('keeps the cached Codex roster probe authoritative over usage settings', async () => {
    vi.useFakeTimers()
    try {
      const settings = {
        codexUsageCredential: {
          encryptedAccessToken: 'usage-only-token',
          accountId: 'usage-account'
        }
      } as AppSettings
      const discovery = createConfiguredProviderDetector(
        {
          getCodexConfiguredStatus: async () => ({
            available: true,
            authState: 'missing'
          }),
          resolveProviderBinary: async () => ({ binaryPath: null }),
          getOllamaStatus: async () => ({ available: false, modelCount: 0 })
        },
        { staggerMs: 0 }
      )

      discovery.start(settings)
      await vi.runAllTimersAsync()
      await expect(discovery.snapshot(settings)).resolves.not.toContain('codex')
      expect(discovery.statusSnapshot(settings).configuredProviders.has('codex')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('can explicitly refresh discovery after private-home auth changes', async () => {
    vi.useFakeTimers()
    try {
      let authState = 'missing'
      const settings = {} as AppSettings
      const discovery = createConfiguredProviderDetector(
        {
          getCodexConfiguredStatus: async () => ({ available: true, authState }),
          resolveProviderBinary: async () => ({ binaryPath: null }),
          getOllamaStatus: async () => ({ available: false, modelCount: 0 })
        },
        { staggerMs: 0 }
      )

      discovery.start(settings)
      await vi.runAllTimersAsync()
      await expect(discovery.snapshot(settings)).resolves.not.toContain('codex')

      authState = 'chatgpt'
      discovery.refresh(settings)
      await vi.runAllTimersAsync()
      await expect(discovery.snapshot(settings)).resolves.toContain('codex')
    } finally {
      vi.useRealTimers()
    }
  })

  it('discovers Grok and skips Cursor even if both binaries are installed', async () => {
    const resolveProviderBinary = vi.fn(async (provider: string) => ({
      binaryPath:
        provider === 'grok'
          ? '/Users/test/.grok/bin/grok'
          : provider === 'cursor'
            ? '/usr/local/bin/cursor-agent'
            : null
    }))
    const configured = await detectConfiguredProviders({} as AppSettings, {
      resolveProviderBinary,
      getOllamaStatus: async () => ({ available: false, modelCount: 0 })
    })
    expect(configured.has('grok')).toBe(true)
    expect(configured.has('cursor')).toBe(false)
    expect(resolveProviderBinary).not.toHaveBeenCalledWith('cursor')
  })

  it('excludes Grok when the binary is unresolved or the probe throws', async () => {
    const unresolved = await detectConfiguredProviders({} as AppSettings, {
      resolveProviderBinary: async () => ({ binaryPath: null }),
      getOllamaStatus: async () => ({ available: false, modelCount: 0 })
    })
    const throwing = await detectConfiguredProviders({} as AppSettings, {
      resolveProviderBinary: async () => {
        throw new Error('probe failed')
      },
      getOllamaStatus: async () => ({ available: false, modelCount: 0 })
    })

    for (const configured of [unresolved, throwing]) {
      expect(configured.has('grok')).toBe(false)
      expect(configured.has('cursor')).toBe(false)
    }
  })

  it('runs independent probes concurrently and bounds a hung roster discovery', async () => {
    vi.useFakeTimers()
    try {
      const never = new Promise<never>(() => {})
      const result = detectConfiguredProviders({} as AppSettings, {
        getKimiConfiguredStatus: () => never,
        getOllamaStatus: () => never,
        resolveProviderBinary: () => never
      })

      await vi.advanceTimersByTimeAsync(ANTIGRAVITY_CONFIGURED_CATALOG_PROBE_DEADLINE_MS)

      await expect(result).resolves.toEqual(new Set(['kimi', 'ollama', 'grok', 'mistral']))
    } finally {
      vi.useRealTimers()
    }
  })

  it('never probes from chat creation and staggers one background check per provider', async () => {
    vi.useFakeTimers()
    try {
      const getKimiConfiguredStatus = vi.fn(async () => ({
        available: true,
        authState: 'oauth'
      }))
      const getOllamaStatus = vi.fn(async () => ({ available: true, modelCount: 1 }))
      const resolveProviderBinary = vi.fn(async () => ({ binaryPath: '/provider' }))
      const onDiscoveryComplete = vi.fn()
      const discovery = createConfiguredProviderDetector(
        {
          getKimiConfiguredStatus,
          getOllamaStatus,
          resolveProviderBinary,
          onDiscoveryComplete,
          probeDeadlineMs: 1_000
        },
        { staggerMs: 100 }
      )
      const settings = {} as AppSettings

      await expect(discovery.snapshot(settings)).resolves.toEqual(new Set())
      expect(discovery.statusSnapshot(settings)).toEqual({
        ready: false,
        configuredProviders: new Set()
      })
      expect(getKimiConfiguredStatus).not.toHaveBeenCalled()
      expect(getOllamaStatus).not.toHaveBeenCalled()
      expect(resolveProviderBinary).not.toHaveBeenCalled()

      discovery.start(settings)
      await vi.advanceTimersByTimeAsync(0)
      expect(getKimiConfiguredStatus).toHaveBeenCalledTimes(1)
      expect(getOllamaStatus).not.toHaveBeenCalled()
      expect(onDiscoveryComplete).not.toHaveBeenCalled()

      // Seven staggered probes (kimi, ollama, grok, mistral, pi, muse,
      // devin at 100ms apart); pi, muse, and devin resolve binaries but have no
      // injected credentials, so they complete the round without joining the set.
      await vi.advanceTimersByTimeAsync(700)
      await expect(discovery.snapshot(settings)).resolves.toEqual(
        new Set(['kimi', 'ollama', 'grok', 'mistral'])
      )
      expect(discovery.statusSnapshot(settings)).toEqual({
        ready: true,
        configuredProviders: new Set(['kimi', 'ollama', 'grok', 'mistral'])
      })
      expect(getOllamaStatus).toHaveBeenCalledTimes(1)
      expect(resolveProviderBinary).toHaveBeenCalledTimes(5)
      expect(onDiscoveryComplete).toHaveBeenCalledTimes(1)

      discovery.start(settings)
      await vi.runAllTimersAsync()
      expect(getKimiConfiguredStatus).toHaveBeenCalledTimes(1)
      expect(getOllamaStatus).toHaveBeenCalledTimes(1)
      expect(resolveProviderBinary).toHaveBeenCalledTimes(5)
      expect(onDiscoveryComplete).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps timeout fail-open behavior out of the strict picker snapshot', async () => {
    vi.useFakeTimers()
    try {
      const never = new Promise<never>(() => {})
      const discovery = createConfiguredProviderDetector(
        {
          getCodexConfiguredStatus: () => never,
          getClaudeConfiguredStatus: () => never,
          getKimiConfiguredStatus: () => never,
          getOllamaStatus: () => never,
          resolveProviderBinary: () => never,
          probeDeadlineMs: 1_000
        },
        { staggerMs: 0 }
      )
      const settings = {} as AppSettings

      discovery.start(settings)
      await vi.advanceTimersByTimeAsync(ANTIGRAVITY_CONFIGURED_CATALOG_PROBE_DEADLINE_MS)

      await expect(discovery.snapshot(settings)).resolves.toEqual(
        new Set(['codex', 'claude', 'kimi', 'ollama', 'grok', 'mistral'])
      )
      expect(discovery.statusSnapshot(settings)).toEqual({
        ready: true,
        configuredProviders: new Set()
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('confirms Codex and Claude only from authenticated lightweight checks', async () => {
    vi.useFakeTimers()
    try {
      const discovery = createConfiguredProviderDetector(
        {
          getCodexConfiguredStatus: async () => ({
            available: true,
            authState: 'apiKey'
          }),
          getClaudeConfiguredStatus: async () => ({
            available: true,
            authState: 'missing'
          }),
          getKimiConfiguredStatus: async () => ({
            available: false,
            authState: 'missing'
          }),
          getOllamaStatus: async () => ({ available: false, modelCount: 0 }),
          resolveProviderBinary: async () => ({ binaryPath: null })
        },
        { staggerMs: 0 }
      )
      const settings = {} as AppSettings

      discovery.start(settings)
      await vi.runAllTimersAsync()

      expect(discovery.statusSnapshot(settings)).toEqual({
        ready: true,
        configuredProviders: new Set(['codex'])
      })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('configured AntiGravity discovery', () => {
  const optedInSettings = {
    antigravityEnabled: true,
    antigravityOptInAcceptedAt: 1
  } as AppSettings

  function antigravityDependencies(
    getAntigravityConfiguredModels: DetectConfiguredProvidersDependencies['getAntigravityConfiguredModels'],
    getAntigravityGeminiApiKeyGeneration?: DetectConfiguredProvidersDependencies['getAntigravityGeminiApiKeyGeneration']
  ): DetectConfiguredProvidersDependencies {
    return {
      getAntigravityConfiguredModels,
      getAntigravityGeminiApiKeyGeneration,
      getOllamaStatus: async () => ({ available: false, modelCount: 0 }),
      resolveProviderBinary: async () => ({ binaryPath: null })
    }
  }

  it('discovers official models from a fresh profile without an API key', async () => {
    const getAntigravityConfiguredModels = vi.fn(async () => [
      { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' }
    ])

    const configured = await detectConfiguredProviders(
      {} as AppSettings,
      antigravityDependencies(getAntigravityConfiguredModels)
    )

    expect(configured.has('antigravity')).toBe(true)
    expect(getAntigravityConfiguredModels).toHaveBeenCalledOnce()
  })

  it('starts the model probe for a configured API key without opt-in', async () => {
    const getAntigravityConfiguredModels = vi.fn(async () => [
      { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' }
    ])

    const configured = await detectConfiguredProviders(
      {} as AppSettings,
      antigravityDependencies(getAntigravityConfiguredModels, () => 'configured-at-1')
    )

    expect(configured.has('antigravity')).toBe(true)
    expect(getAntigravityConfiguredModels).toHaveBeenCalledOnce()
  })

  it('requires a nonempty authenticated model result and caches only that result', async () => {
    vi.useFakeTimers()
    try {
      const getAntigravityConfiguredModels = vi.fn(async () => [
        { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' }
      ])
      const detector = createConfiguredProviderDetector(
        antigravityDependencies(getAntigravityConfiguredModels),
        { staggerMs: 0 }
      )

      detector.start(optedInSettings)
      await vi.runAllTimersAsync()

      expect(detector.statusSnapshot(optedInSettings)).toEqual({
        ready: true,
        configuredProviders: new Set(['antigravity'])
      })
      expect(detector.modelsSnapshot(optedInSettings)).toEqual(
        new Map([['antigravity', [{ id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' }]]])
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('fails closed for an empty, rejected, or timed-out AntiGravity model probe', async () => {
    vi.useFakeTimers()
    try {
      const never = new Promise<never>(() => {})
      const empty = await detectConfiguredProviders(
        optedInSettings,
        antigravityDependencies(async () => [])
      )
      const rejected = await detectConfiguredProviders(
        optedInSettings,
        antigravityDependencies(async () => Promise.reject(new Error('logged out')))
      )
      const timedOut = detectConfiguredProviders(optedInSettings, {
        ...antigravityDependencies(() => never),
        probeDeadlineMs: 1_000
      })
      await vi.advanceTimersByTimeAsync(ANTIGRAVITY_CONFIGURED_CATALOG_PROBE_DEADLINE_MS)

      expect(empty.has('antigravity')).toBe(false)
      expect(rejected.has('antigravity')).toBe(false)
      await expect(timedOut).resolves.not.toContain('antigravity')
    } finally {
      vi.useRealTimers()
    }
  })

  it('allows the nested AntiGravity fallback to settle after the generic probe deadline', async () => {
    vi.useFakeTimers()
    try {
      const lateFallback = vi.fn(
        () =>
          new Promise<{ id: string; label: string }[]>((resolve) => {
            setTimeout(
              () => resolve([{ id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash High' }]),
              CONFIGURED_PROVIDER_PROBE_DEADLINE_MS + 100
            )
          })
      )
      const detector = createConfiguredProviderDetector(
        {
          ...antigravityDependencies(lateFallback),
          probeDeadlineMs: CONFIGURED_PROVIDER_PROBE_DEADLINE_MS
        },
        { staggerMs: 0 }
      )

      detector.start(optedInSettings)
      await vi.advanceTimersByTimeAsync(CONFIGURED_PROVIDER_PROBE_DEADLINE_MS + 100)

      expect(lateFallback).toHaveBeenCalledOnce()
      expect(detector.statusSnapshot(optedInSettings)).toEqual({
        ready: true,
        configuredProviders: new Set(['antigravity'])
      })
      expect(detector.modelsSnapshot(optedInSettings).get('antigravity')).toEqual([
        { id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash High' }
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('publishes late model updates and ignores callbacks from an old generation', async () => {
    vi.useFakeTimers()
    try {
      const onDiscoveryComplete = vi.fn()
      const publications: ConfiguredModelPublication[] = []
      const detector = createConfiguredProviderDetector(
        {
          ...antigravityDependencies(async () => []),
          getAntigravityCombinedModels: async (_settings, publication) => {
            publications.push(publication!)
            return []
          },
          onDiscoveryComplete
        },
        { staggerMs: 0 }
      )
      detector.start(optedInSettings)
      await vi.runAllTimersAsync()
      const live = [{ id: 'gemini-next-high', label: 'Gemini Next' }]
      publications[0].publish(live)
      expect(detector.modelsSnapshot(optedInSettings).get('antigravity')).toEqual(live)
      expect(onDiscoveryComplete).toHaveBeenCalledTimes(2)
      detector.refresh(optedInSettings)
      await vi.runAllTimersAsync()
      expect(publications[0].isCurrent()).toBe(false)
      publications[0].publish(live)
      expect(detector.modelsSnapshot(optedInSettings).has('antigravity')).toBe(false)
      expect(onDiscoveryComplete).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it("a new settings generation clears the old one's pending probes, before launching a replacement probe", async () => {
    vi.useFakeTimers()
    try {
      const getAntigravityCombinedModels = vi.fn(async () => [
        { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro' }
      ])
      const getKimiConfiguredStatus = vi.fn(async () => ({ available: false }))
      const detector = createConfiguredProviderDetector(
        {
          getAntigravityCombinedModels,
          getKimiConfiguredStatus,
          getOllamaStatus: async () => ({ available: false, modelCount: 0 }),
          resolveProviderBinary: async () => ({ binaryPath: null })
        },
        { staggerMs: 100 }
      )

      detector.start(optedInSettings)
      // The first probe fires at once; AntiGravity's is still waiting its turn.
      await vi.advanceTimersByTimeAsync(50)
      expect(getKimiConfiguredStatus).toHaveBeenCalledTimes(1)
      const withdrawn = { ...optedInSettings, antigravityUseAcp: true } as AppSettings
      detector.start(withdrawn)
      await vi.runAllTimersAsync()

      expect(getAntigravityCombinedModels).toHaveBeenCalledOnce()
      // The new generation runs its own probes and completes.
      expect(getKimiConfiguredStatus).toHaveBeenCalledTimes(2)
      expect(detector.statusSnapshot(withdrawn).ready).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('invalidates a completed catalog when disclosure or key generation changes', async () => {
    vi.useFakeTimers()
    try {
      let keyGeneration = 'missing'
      const getAntigravityCombinedModels = vi.fn(async () => [
        { id: 'gemini-api:gemini-one', label: 'Gemini API · gemini-one · separate billing' }
      ])
      const settings = {
        ...optedInSettings,
        antigravityGeminiApiDisclosureAcceptedAt: 1
      } as AppSettings
      const detector = createConfiguredProviderDetector(
        {
          getAntigravityCombinedModels,
          getAntigravityGeminiApiKeyGeneration: () => keyGeneration,
          getOllamaStatus: async () => ({ available: false, modelCount: 0 }),
          resolveProviderBinary: async () => ({ binaryPath: null })
        },
        { staggerMs: 0 }
      )

      detector.start(settings)
      await vi.runAllTimersAsync()
      expect(detector.modelsSnapshot(settings).get('antigravity')).toHaveLength(1)
      expect(getAntigravityCombinedModels).toHaveBeenCalledTimes(1)

      keyGeneration = 'configured-at-2'
      detector.start(settings)
      await vi.runAllTimersAsync()
      expect(getAntigravityCombinedModels).toHaveBeenCalledTimes(2)

      const withdrawn = { ...settings, antigravityGeminiApiDisclosureAcceptedAt: null }
      detector.start(withdrawn)
      await vi.runAllTimersAsync()
      expect(getAntigravityCombinedModels).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('configured Ollama discovery', () => {
  // The record is written main-side after a daemon answer, not through the
  // renderer settings lane; without this key the roster stayed frozen on the
  // pre-sign-in answer until an unrelated settings change restarted discovery.
  it('starts a new discovery generation only when the remembered sign-in flag flips', async () => {
    vi.useFakeTimers()
    try {
      const getOllamaStatus = vi.fn(async () => ({ available: true, modelCount: 1 }))
      const detector = createConfiguredProviderDetector(
        { getOllamaStatus, resolveProviderBinary: async () => ({ binaryPath: null }) },
        { staggerMs: 0 }
      )
      const unknown = {} as AppSettings
      detector.start(unknown)
      await vi.runAllTimersAsync()
      expect(getOllamaStatus).toHaveBeenCalledTimes(1)
      detector.start(unknown)
      await vi.runAllTimersAsync()
      expect(getOllamaStatus).toHaveBeenCalledTimes(1)

      const signedIn = {
        ollamaCliSignIn: { signedIn: true, plan: 'pro', updatedAt: '2026-08-01T00:00:00.000Z' }
      } as AppSettings
      detector.start(signedIn)
      await vi.runAllTimersAsync()
      expect(getOllamaStatus).toHaveBeenCalledTimes(2)
      await expect(detector.snapshot(signedIn)).resolves.toContain('ollama')

      const restamped = {
        ollamaCliSignIn: { signedIn: true, plan: 'max', updatedAt: '2026-09-01T00:00:00.000Z' }
      } as AppSettings
      detector.start(restamped)
      await vi.runAllTimersAsync()
      expect(getOllamaStatus).toHaveBeenCalledTimes(2)
      await expect(detector.snapshot(restamped)).resolves.toContain('ollama')

      const signedOut = {
        ollamaCliSignIn: { signedIn: false, updatedAt: '2026-09-02T00:00:00.000Z' }
      } as AppSettings
      detector.start(signedOut)
      await vi.runAllTimersAsync()
      expect(getOllamaStatus).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
