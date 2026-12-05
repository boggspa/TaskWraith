import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, sep } from 'node:path'
import { antigravityGeminiApiModelLabel } from '../../shared/antigravityGeminiApiModelNaming'
import { providerModelRouteId, type ProviderModelRoute } from '../../shared/providerModelRoute'
import { listProviderAccounts } from '../providers/ProviderAccounts'
import type { ProviderKeyAccounts } from '../providers/ProviderKeyAccounts'
import type { AppSettings } from '../store/types'
import { offerableAgyModels } from './AntigravityAgyStaticModels'
import { probeAgyModels, resolveAgyCliBinary } from './AntigravityCli'
import { discoverAuthenticatedAntigravityGeminiApiModels } from './AntigravityGeminiApiModelDiscovery'
import { captureAgyModelDiscoveryOutput } from './AntigravityModelDiscovery'

interface AntigravityConnection extends Omit<ProviderModelRoute, 'modelId'> {
  label: string
  home?: string
  apiKey?: string
}

export function antigravityAccountEnvironment(home: string): Record<string, string> {
  return {
    HOME: home,
    GEMINI_CLI_HOME: home,
    GEMINI_HOME: join(home, '.gemini'),
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_CACHE_HOME: join(home, '.cache'),
    XDG_STATE_HOME: join(home, '.local', 'state'),
    XDG_RUNTIME_DIR: join(home, '.run'),
    AGY_CLI_DISABLE_AUTO_UPDATE: '1',
    // agy owns the login and uses its native file-backed auth in this home.
    SSH_CLIENT: '127.0.0.1 0 0'
  }
}

export function prepareAntigravityAccountHome(userData: string, home: string): void {
  const root = join(userData, 'antigravity-account-homes')
  if (!isAbsolute(home) || dirname(home) !== root) {
    throw new Error('Choose a TaskWraith-managed AntiGravity account home.')
  }
  function ensureDirectory(path: string): void {
    try {
      mkdirSync(path, { mode: 0o700 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    if (!lstatSync(path).isDirectory())
      throw new Error('The AntiGravity account home must be a private directory.')
  }
  ensureDirectory(root)
  ensureDirectory(home)
  ensureDirectory(join(home, '.run'))
  const canonicalHome = realpathSync(home)
  for (const directory of [
    '.gemini',
    '.gemini/antigravity-cli',
    '.gemini/config',
    '.config',
    '.local',
    '.cache',
    '.run'
  ]) {
    let target: string
    try {
      target = realpathSync(join(home, directory))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    if (!target.startsWith(canonicalHome + sep)) {
      throw new Error('An AntiGravity account state directory points outside its account home.')
    }
  }
}

export function createAntigravityProviderRoutes(deps: {
  getSettings: () => AppSettings
  getUserDataPath: () => string
  getDefaultKey: () => { key: string; revision: string } | null
  keyAccounts: Pick<ProviderKeyAccounts, 'list' | 'getKey'>
}) {
  const revision = (identity: string): string =>
    createHash('sha256').update(identity).digest('hex').slice(0, 24)

  function cliConnections(settings: AppSettings): AntigravityConnection[] {
    if (!settings.antigravityEnabled || !settings.antigravityOptInAcceptedAt) return []
    const accounts = listProviderAccounts(settings, 'antigravity')
    return [{ id: 'default', label: 'Default', configDir: undefined }, ...accounts].map(
      ({ id, label, configDir }) => ({
        provider: 'antigravity',
        source: 'cli',
        accountId: id,
        home: configDir,
        label: `${label} · AntiGravity CLI`,
        connectionRevision: revision(
          `${configDir ?? 'default'}:${settings.antigravityUseAcp === true}`
        )
      })
    )
  }

  function apiConnections(settings: AppSettings, only?: string): AntigravityConnection[] {
    if (!settings.antigravityGeminiApiDisclosureAcceptedAt) return []
    return [
      { id: 'default', label: 'Default' },
      ...(only === 'default' ? [] : deps.keyAccounts.list('antigravity'))
    ]
      .filter(({ id }) => !only || id === only)
      .flatMap(({ id, label }) => {
        const primary = id === 'default' ? deps.getDefaultKey() : null
        const apiKey = id === 'default' ? primary?.key : deps.keyAccounts.getKey('antigravity', id)
        return apiKey
          ? [
              {
                provider: 'antigravity',
                source: 'api-key' as const,
                accountId: id,
                apiKey,
                label: `${label} · Gemini API key`,
                connectionRevision: revision(primary?.revision ?? id)
              }
            ]
          : []
      })
  }

  return {
    resolve(route: ProviderModelRoute): AntigravityConnection {
      const settings = deps.getSettings()
      const candidates =
        route.source === 'cli'
          ? cliConnections(settings)
          : apiConnections(settings, route.accountId)
      const selected = candidates.find(
        (candidate) =>
          candidate.provider === route.provider &&
          candidate.accountId === route.accountId &&
          candidate.connectionRevision === route.connectionRevision
      )
      if (!selected || (route.source === 'api-key') !== route.modelId.startsWith('gemini-api:')) {
        throw new Error(
          'The selected AntiGravity connection has changed or is unavailable. Choose a connection in the model picker.'
        )
      }
      if (selected.home) prepareAntigravityAccountHome(deps.getUserDataPath(), selected.home)
      return selected
    },
    async discover() {
      const settings = deps.getSettings()
      const api = await Promise.resolve()
        .then(() => apiConnections(settings))
        .catch(() => [])
      const results = await Promise.allSettled(
        [...cliConnections(settings), ...api].map(async (connection) => {
          let rows: readonly { id: string; label: string }[]
          if (connection.apiKey) {
            const key = connection.apiKey
            const result = await discoverAuthenticatedAntigravityGeminiApiModels(settings, {
              secretStore: { loadApiKey: () => ({ status: 'ok', value: key }) },
              abortSignal: AbortSignal.timeout(8_000)
            })
            rows = result.models.map(({ id, modelId }) => ({
              id,
              label: antigravityGeminiApiModelLabel(modelId)
            }))
          } else {
            if (connection.home)
              prepareAntigravityAccountHome(deps.getUserDataPath(), connection.home)
            const env = connection.home
              ? { ...process.env, ...antigravityAccountEnvironment(connection.home) }
              : process.env
            const result = await probeAgyModels({
              resolveBinary: resolveAgyCliBinary,
              env,
              capture: captureAgyModelDiscoveryOutput
            })
            rows = result.error
              ? []
              : offerableAgyModels(result.models).map((row) => ({
                  ...row,
                  id: settings.antigravityUseAcp ? `antigravity-acp:${row.id}` : row.id
                }))
          }
          return rows.map((row) => ({
            ...row,
            connectionLabel: connection.label,
            id: providerModelRouteId({ ...connection, modelId: row.id })
          }))
        })
      )
      return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    }
  }
}
