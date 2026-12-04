import type { AppSettings, ProviderId } from './store/types'
import { resolveCliProviderBinary } from './providers/CliProviderRuntime'
import { getOllamaStatusSnapshot } from './ollama/OllamaProvider'
import { discoverAuthenticatedAgyModels } from './antigravity/AntigravityModelDiscovery'
import type { AntigravityCombinedCatalogModel } from './antigravity/AntigravityCombinedModelCatalog'

export interface ConfiguredProviderModel {
  id: string
  label: string
}

export interface ConfiguredModelPublication {
  isCurrent: () => boolean
  publish: (models: ConfiguredProviderModel[]) => void
}

export interface DetectConfiguredProvidersDependencies {
  /** Lightweight binary + credential presence checks used only for picker/roster presentation. */
  getCodexConfiguredStatus?: (
    settings: AppSettings
  ) => Promise<{ available: boolean; authState?: string }>
  getClaudeConfiguredStatus?: (
    settings: AppSettings
  ) => Promise<{ available: boolean; authState?: string }>
  /**
   * Lightweight roster-only status. Production checks binary + auth presence;
   * full Kimi structural admission remains on the execution path.
   */
  getKimiConfiguredStatus?: () => Promise<{ available: boolean; authState?: string }>
  resolveProviderBinary?: (
    provider: ProviderId
  ) => Promise<{ binaryPath: string | null | undefined }>
  getOllamaStatus?: (settings: AppSettings) => Promise<{ available: boolean; modelCount: number }>
  /** Count of Pi upstreams with a stored BYOK key; 0 keeps pi unconfigured. */
  getPiConfiguredUpstreamCount?: () => number
  /**
   * True when a Muse Meta Model API / CLI credential is present for picker
   * admission. Binary alone must not admit an unauthenticated seat.
   */
  getMuseConfiguredCredentialPresent?: () => boolean
  /**
   * True when a Devin credential lane is present (WINDSURF_API_KEY /
   * DEVIN_API_KEY env or ~/.local/share/devin/credentials.toml). Binary alone
   * must not admit an unauthenticated seat.
   */
  getDevinConfiguredCredentialPresent?: () => boolean
  /** True when a direct Mistral API key is stored. */
  getMistralConfiguredApiKeyPresent?: () => boolean
  /** Official `agy models` probe; only called after opt-in or API-key admission. */
  getAntigravityConfiguredModels?: (settings: AppSettings) => Promise<ConfiguredProviderModel[]>
  /** Combined authenticated agy + Gemini API catalog; called only after lane admission. */
  getAntigravityCombinedModels?: (
    settings: AppSettings,
    publication?: ConfiguredModelPublication
  ) => Promise<AntigravityCombinedCatalogModel[]>
  /** Nonsecret key-generation identity used to invalidate a completed catalog. */
  getAntigravityGeminiApiKeyGeneration?: (settings: AppSettings) => string | null
  /** Called after a complete cached generation; never authorizes a provider. */
  onDiscoveryComplete?: (settings: AppSettings) => void
  /**
   * Roster discovery is advisory, never provider execution authority. Keep its
   * latency bounded so an unavailable CLI/local service cannot pin New Chat.
   */
  probeDeadlineMs?: number
}

export interface ConfiguredProviderDetectorOptions {
  staggerMs?: number
}

export interface ConfiguredProviderDiscoveryStatus {
  ready: boolean
  configuredProviders: Set<ProviderId>
}

export const CONFIGURED_PROVIDER_PROBE_DEADLINE_MS = 1_000
export const CONFIGURED_PROVIDER_PROBE_STAGGER_MS = 250
// The AntiGravity catalog has its own 900ms per-lane fallback window. Give the
// outer configured-provider probe enough scheduler headroom to receive that
// consent-and-binary-gated fallback instead of racing it at the 1s generic
// deadline and publishing a misleading ready-but-empty snapshot.
export const ANTIGRAVITY_CONFIGURED_CATALOG_PROBE_DEADLINE_MS = 1_500
export const ANTIGRAVITY_CATALOG_REFRESH_MS = 5 * 60_000

type ProviderProbeOutcome = 'configured' | 'unconfigured' | 'unknown'

interface ProviderProbe {
  provider: ProviderId
  /** A timeout must never make AntiGravity visible or eligible for a roster. */
  includeWhenUnknown?: boolean
  /** Provider-specific deadline for a nested bounded probe. */
  deadlineMs?: number
  run: () => Promise<ProviderProbeResult>
}

interface ProviderProbeResult {
  configured: boolean
  models?: ConfiguredProviderModel[]
}

function configuredStatusIsAuthenticated(status: {
  available: boolean
  authState?: string
}): boolean {
  if (!status.available) return false
  const authState = String(status.authState || '')
    .trim()
    .toLowerCase()
  return ['oauth', 'api-key', 'apikey', 'authenticated', 'chatgpt', 'not-required'].includes(
    authState
  )
}

function boundedProviderProbe(
  probe: Promise<ProviderProbeResult>,
  deadlineMs: number
): Promise<{ outcome: ProviderProbeOutcome; result?: ProviderProbeResult }> {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      settled = true
      resolve({ outcome: 'unknown' })
    }, deadlineMs)
    timer.unref?.()

    void probe.then(
      (result) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({ outcome: result.configured ? 'configured' : 'unconfigured', result })
      },
      () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({ outcome: 'unconfigured' })
      }
    )
  })
}

function settingsConfiguredProviders(settings: AppSettings): Set<ProviderId> {
  const configured = new Set<ProviderId>()
  if (settings.claudeApiKey || settings.claudeBinaryPath) configured.add('claude')
  // Codex usage imports are quota telemetry only. Runtime configuration is
  // established exclusively by the private-home auth probe below.
  if ((settings.geminiAuthProfiles?.length ?? 0) > 0 || settings.defaultGeminiAuthProfileId) {
    configured.add('gemini')
  }
  return configured
}

function configuredProviderProbes(
  settings: AppSettings,
  dependencies: DetectConfiguredProvidersDependencies,
  deadlineMs: number = CONFIGURED_PROVIDER_PROBE_DEADLINE_MS,
  publication?: ConfiguredModelPublication
): ProviderProbe[] {
  const resolveProviderBinary = dependencies.resolveProviderBinary ?? resolveCliProviderBinary
  const getOllamaStatus = dependencies.getOllamaStatus ?? getOllamaStatusSnapshot
  const probes: ProviderProbe[] = []
  if (dependencies.getCodexConfiguredStatus) {
    probes.push({
      provider: 'codex',
      run: () =>
        dependencies.getCodexConfiguredStatus!(settings).then((status) => ({
          configured: configuredStatusIsAuthenticated(status)
        }))
    })
  }
  if (dependencies.getClaudeConfiguredStatus) {
    probes.push({
      provider: 'claude',
      run: () =>
        dependencies.getClaudeConfiguredStatus!(settings).then((status) => ({
          configured: configuredStatusIsAuthenticated(status)
        }))
    })
  }
  if (dependencies.getKimiConfiguredStatus) {
    probes.push({
      provider: 'kimi',
      run: () =>
        dependencies.getKimiConfiguredStatus!().then((status) => ({
          configured: configuredStatusIsAuthenticated(status)
        }))
    })
  }
  probes.push({
    provider: 'ollama',
    run: () =>
      getOllamaStatus(settings).then((status) => ({
        configured: status.available && status.modelCount > 0
      }))
  })
  probes.push({
    provider: 'grok',
    run: () =>
      resolveProviderBinary('grok').then((resolved) => ({
        configured: Boolean(resolved.binaryPath)
      }))
  })
  probes.push({
    provider: 'mistral',
    run: () =>
      resolveProviderBinary('mistral').then((resolved) => ({
        configured:
          Boolean(resolved.binaryPath) ||
          Boolean(dependencies.getMistralConfiguredApiKeyPresent?.())
      }))
  })
  probes.push({
    provider: 'pi',
    // Configured = pi binary present AND at least one allowlisted upstream key
    // stored. Zero keys means zero models, so admitting on binary alone would
    // surface a picker entry that cannot run anything — and for the same
    // reason this probe is NOT fail-open: an unresolved probe must leave pi
    // out of the strict picker snapshot rather than optimistically admit a
    // model-less seat (the AntiGravity `includeWhenUnknown: false` rule).
    includeWhenUnknown: false,
    run: () =>
      resolveProviderBinary('pi').then((resolved) => ({
        configured:
          Boolean(resolved.binaryPath) && (dependencies.getPiConfiguredUpstreamCount?.() ?? 0) > 0
      }))
  })
  probes.push({
    provider: 'muse',
    // Configured = muse binary resolvable AND a Meta Model API / CLI credential
    // present. Binary alone would surface a picker entry that cannot run;
    // fail-closed on unresolved probes (includeWhenUnknown: false), modelled
    // on pi — not an AntiGravity consent wall.
    includeWhenUnknown: false,
    run: () =>
      resolveProviderBinary('muse').then((resolved) => ({
        configured:
          Boolean(resolved.binaryPath) &&
          Boolean(dependencies.getMuseConfiguredCredentialPresent?.())
      }))
  })
  probes.push({
    provider: 'devin',
    // Configured = devin binary resolvable AND a credential lane (env key or
    // stored credentials.toml) present. Binary alone would surface a picker
    // entry that cannot run; fail-closed on unresolved probes, modelled on
    // muse — the credentials.toml lives on the user's real home and is never
    // read here without the injected probe.
    includeWhenUnknown: false,
    run: () =>
      resolveProviderBinary('devin').then((resolved) => ({
        configured:
          Boolean(resolved.binaryPath) &&
          Boolean(dependencies.getDevinConfiguredCredentialPresent?.())
      }))
  })
  const getAntigravityConfiguredModels =
    dependencies.getAntigravityCombinedModels ??
    dependencies.getAntigravityConfiguredModels ??
    discoverAuthenticatedAgyModels
  probes.push({
    provider: 'antigravity',
    includeWhenUnknown: false,
    deadlineMs: Math.max(deadlineMs, ANTIGRAVITY_CONFIGURED_CATALOG_PROBE_DEADLINE_MS),
    run: async () => {
      const models = await getAntigravityConfiguredModels(settings, publication)
      return { configured: models.length > 0, models }
    }
  })
  return probes
}

/**
 * The set of statically offered providers the user has actually set up
 * ("logged in + activated") — used to seed a new ensemble's default roster
 * with usable providers. The official CLI or the separately configured Gemini API
 * supplies AntiGravity’s model catalogue.
 *
 *  - claude / codex: gated by their auth field in settings.
 *  - kimi: roster discovery checks an installed binary plus OAuth/provider-key
 *    authentication once after first paint. This is presentation only; the
 *    exact runtime is still structurally admitted again before execution.
 *  - grok: discover the same CLI binary the runner uses for launch.
 *
 * Async because the local-provider probes use filesystem/network I/O. The
 * production caller prewarms a staggered session snapshot after first paint;
 * chat creation only reads that snapshot and never awaits these probes.
 */
export async function detectConfiguredProviders(
  settings: AppSettings,
  dependencies: DetectConfiguredProvidersDependencies = {}
): Promise<Set<ProviderId>> {
  const configured = settingsConfiguredProviders(settings)
  const deadlineMs =
    Number.isFinite(dependencies.probeDeadlineMs) && (dependencies.probeDeadlineMs ?? 0) > 0
      ? Math.floor(dependencies.probeDeadlineMs!)
      : CONFIGURED_PROVIDER_PROBE_DEADLINE_MS
  const probes = configuredProviderProbes(settings, dependencies, deadlineMs)

  const outcomes = await Promise.all(
    probes.map(
      async ({ provider, run, includeWhenUnknown = true, deadlineMs: providerDeadlineMs }) => ({
        provider,
        includeWhenUnknown,
        ...(await boundedProviderProbe(
          Promise.resolve().then(run),
          providerDeadlineMs ?? deadlineMs
        ))
      })
    )
  )
  for (const { provider, outcome, includeWhenUnknown } of outcomes) {
    // A timeout is uncertainty, not proof that the user lacks the provider.
    // Fail open ONLY for default-roster composition: actual provider dispatch
    // still passes the normal runtime admission/authentication gates.
    if (outcome === 'configured' || (outcome === 'unknown' && includeWhenUnknown)) {
      configured.add(provider)
    }
  }

  return configured
}

function configuredProviderCacheKey(
  settings: AppSettings,
  dependencies: DetectConfiguredProvidersDependencies = {}
): string {
  return JSON.stringify({
    claudeApiKey: Boolean(settings.claudeApiKey),
    claudeBinaryPath: settings.claudeBinaryPath || '',
    geminiAuthProfileIds: (settings.geminiAuthProfiles || []).map((profile) => profile.id),
    defaultGeminiAuthProfileId: settings.defaultGeminiAuthProfileId || '',
    kimiBinaryPath: settings.kimiBinaryPath || '',
    ollamaBaseUrl: settings.ollamaBaseUrl || '',
    ollamaDefaultModel: settings.ollamaDefaultModel || '',
    // The remembered `ollama signin` decides whether Cloud rows count as
    // configured, so a sign-in or sign-out starts a new discovery generation
    // instead of leaving the snapshot frozen on the answer from before it.
    // Flag only: a re-stamped plan or timestamp is not a new generation.
    ollamaCliSignedIn: settings.ollamaCliSignIn?.signedIn === true,
    antigravityEnabled: settings.antigravityEnabled === true,
    antigravityOptInAcceptedAt: settings.antigravityOptInAcceptedAt || null,
    antigravityUseAcp: settings.antigravityUseAcp === true,
    antigravityGeminiApiDisclosureAcceptedAt:
      settings.antigravityGeminiApiDisclosureAcceptedAt || null,
    antigravityGeminiApiKeyGeneration:
      dependencies.getAntigravityGeminiApiKeyGeneration?.(settings) ?? null
  })
}

/**
 * Run each advisory provider check once per settings generation, staggered on
 * post-paint timers. Chat creation reads only the completed snapshot and never
 * starts or awaits discovery; until the background pass completes it returns
 * an empty set, which intentionally selects the full recommended default panel.
 */
export function createConfiguredProviderDetector(
  dependencies: DetectConfiguredProvidersDependencies = {},
  options: ConfiguredProviderDetectorOptions = {}
): {
  start: (settings: AppSettings) => void
  refresh: (settings: AppSettings) => void
  refreshAntigravityCatalog: (settings: AppSettings) => void
  snapshot: (settings: AppSettings) => Promise<Set<ProviderId>>
  statusSnapshot: (settings: AppSettings) => ConfiguredProviderDiscoveryStatus
  modelsSnapshot: (settings: AppSettings) => ReadonlyMap<ProviderId, ConfiguredProviderModel[]>
} {
  const staggerMs =
    Number.isFinite(options.staggerMs) && (options.staggerMs ?? -1) >= 0
      ? Math.floor(options.staggerMs!)
      : CONFIGURED_PROVIDER_PROBE_STAGGER_MS
  const deadlineMs =
    Number.isFinite(dependencies.probeDeadlineMs) && (dependencies.probeDeadlineMs ?? 0) > 0
      ? Math.floor(dependencies.probeDeadlineMs!)
      : CONFIGURED_PROVIDER_PROBE_DEADLINE_MS
  let generation = 0
  // The current generation's not-yet-fired probe timers. A new generation
  // clears them, so a probe of superseded settings never starts: after a
  // consent withdrawal, an old timer must not launch `agy models`.
  let pendingProbeTimers: Array<ReturnType<typeof setTimeout>> = []
  let startedKey: string | null = null
  let completedKey: string | null = null
  let rosterConfigured = new Set<ProviderId>()
  let confirmedConfigured = new Set<ProviderId>()
  let configuredModels = new Map<ProviderId, ConfiguredProviderModel[]>()
  let antigravityLastCheck = 0
  let antigravityRequest = 0

  const publishAntigravityModels = (settings: AppSettings, models: ConfiguredProviderModel[]) => {
    if (models.length === 0) return
    const changed = JSON.stringify(configuredModels.get('antigravity')) !== JSON.stringify(models)
    configuredModels.set('antigravity', [...models])
    rosterConfigured.add('antigravity')
    confirmedConfigured.add('antigravity')
    if (changed && completedKey !== null) dependencies.onDiscoveryComplete?.(settings)
  }

  const start = (settings: AppSettings): void => {
    const key = configuredProviderCacheKey(settings, dependencies)
    if (startedKey === key) return
    startedKey = key
    for (const timer of pendingProbeTimers) clearTimeout(timer)
    pendingProbeTimers = []
    completedKey = null
    rosterConfigured = settingsConfiguredProviders(settings)
    confirmedConfigured = new Set()
    configuredModels = new Map()
    const currentGeneration = ++generation
    let liveAntigravityModels: ConfiguredProviderModel[] | undefined
    const isCurrent = () => currentGeneration === generation
    const initialAntigravityRequest = ++antigravityRequest
    antigravityLastCheck = Date.now()
    const probes = configuredProviderProbes(settings, dependencies, deadlineMs, {
      isCurrent: () => isCurrent() && initialAntigravityRequest === antigravityRequest,
      publish: (models) => {
        if (!isCurrent() || initialAntigravityRequest !== antigravityRequest || !models.length)
          return
        liveAntigravityModels = [...models]
        publishAntigravityModels(settings, models)
      }
    })
    let remaining = probes.length
    if (remaining === 0) {
      completedKey = key
      dependencies.onDiscoveryComplete?.(settings)
      return
    }

    probes.forEach(
      ({ provider, run, includeWhenUnknown = true, deadlineMs: providerDeadlineMs }, index) => {
        const timer = setTimeout(() => {
          void boundedProviderProbe(
            Promise.resolve().then(run),
            providerDeadlineMs ?? deadlineMs
          ).then(({ outcome, result }) => {
            if (currentGeneration !== generation) return
            if (provider === 'antigravity' && liveAntigravityModels) {
              configuredModels.set(provider, liveAntigravityModels)
            } else if (outcome === 'configured') {
              rosterConfigured.add(provider)
              confirmedConfigured.add(provider)
              if (result?.models?.length) configuredModels.set(provider, [...result.models])
            } else if (outcome === 'unknown' && includeWhenUnknown) {
              rosterConfigured.add(provider)
            } else {
              confirmedConfigured.delete(provider)
              configuredModels.delete(provider)
            }
            remaining -= 1
            if (remaining === 0) {
              completedKey = key
              dependencies.onDiscoveryComplete?.(settings)
            }
          })
        }, index * staggerMs)
        timer.unref?.()
        pendingProbeTimers.push(timer)
      }
    )
  }

  return {
    refresh: (settings) => {
      startedKey = null
      start(settings)
    },
    refreshAntigravityCatalog: (settings) => {
      const discover = dependencies.getAntigravityCombinedModels
      const key = configuredProviderCacheKey(settings, dependencies)
      if (
        !discover ||
        completedKey !== key ||
        Date.now() - antigravityLastCheck < ANTIGRAVITY_CATALOG_REFRESH_MS
      )
        return
      antigravityLastCheck = Date.now()
      const request = ++antigravityRequest
      const isCurrent = () => request === antigravityRequest && completedKey === key
      const publish = (models: ConfiguredProviderModel[]) => {
        if (isCurrent()) publishAntigravityModels(settings, models)
      }
      void Promise.resolve()
        .then(() => discover(settings, { isCurrent, publish }))
        .then(publish)
        .catch(() => {})
    },
    start,
    snapshot: async (settings) => {
      const key = configuredProviderCacheKey(settings, dependencies)
      return completedKey === key ? new Set(rosterConfigured) : new Set()
    },
    statusSnapshot: (settings) => {
      const key = configuredProviderCacheKey(settings, dependencies)
      if (startedKey !== key) {
        return { ready: false, configuredProviders: new Set() }
      }
      return {
        ready: completedKey === key,
        configuredProviders: new Set(confirmedConfigured)
      }
    },
    modelsSnapshot: (settings) => {
      const key = configuredProviderCacheKey(settings, dependencies)
      return completedKey === key
        ? new Map([...configuredModels].map(([provider, models]) => [provider, [...models]]))
        : new Map()
    }
  }
}
