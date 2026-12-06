import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { discoverAcpModels } from '../../host-shared/AcpModelDiscovery'
import { providerModelRouteId, type ProviderModelRoute } from '../../shared/providerModelRoute'
import { listProviderAccounts } from '../providers/ProviderAccounts'
import type { ProviderKeyAccounts } from '../providers/ProviderKeyAccounts'
import type { AppSettings } from '../store/types'
import { resolveDevinCredentialLaunch } from './DevinCredentialLane'
import { defaultDevinCredentialsPath } from './DevinCredentialStore'
import { buildDevinAcpCliArgs, DEVIN_API_KEY_ENV, scrubDevinCredentialEnv } from './DevinCliArgs'

interface DevinConnection extends Omit<ProviderModelRoute, 'modelId'> {
  label: string
  dataHome: string
  apiKey?: string
}

/**
 * Discovery-only Devin config disabling all external/cloud configuration
 * imports (`~/.cursor/mcp.json`, `~/.claude.json`, Windsurf, Devin Cloud, etc.)
 * so model discovery never spawns user or imported MCP servers.
 */
export const DEVIN_DISCOVERY_CONFIG = Object.freeze({
  read_config_from: Object.freeze({
    agents_standard: false,
    cursor: false,
    windsurf: false,
    claude: false,
    copilot: false,
    codex: false,
    kiro: false,
    opencode: false,
    zed: false,
    cloud: false
  })
})

export function buildDevinDiscoveryAcpArgs(configPath: string): string[] {
  return ['--config', configPath, ...buildDevinAcpCliArgs(), '--process-model', 'in-process']
}

async function withIsolatedDevinDiscoveryConfig<T>(
  run: (configHome: string, configPath: string) => Promise<T>
): Promise<T> {
  const configHome = await mkdtemp(join(tmpdir(), 'taskwraith-devin-discovery-'))
  try {
    const configDir = join(configHome, 'devin')
    const configPath = join(configDir, 'config.json')
    await mkdir(configDir, { recursive: true, mode: 0o700 })
    await writeFile(configPath, `${JSON.stringify(DEVIN_DISCOVERY_CONFIG, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600
    })
    return await run(configHome, configPath)
  } finally {
    await rm(configHome, { recursive: true, force: true }).catch(() => {})
  }
}

export function createDevinProviderRoutes(deps: {
  getSettings: () => AppSettings
  getUserDataPath: () => string
  keyAccounts: Pick<ProviderKeyAccounts, 'list' | 'getKey'>
  discoverAcpModels?: typeof discoverAcpModels
  platform?: NodeJS.Platform
}) {
  function connection(
    source: DevinConnection['source'],
    accountId: string,
    label: string,
    dataHome: string,
    apiKey?: string
  ): DevinConnection {
    return {
      provider: 'devin',
      source,
      accountId,
      label,
      dataHome,
      apiKey,
      connectionRevision: createHash('sha256')
        .update(JSON.stringify([source, accountId, dataHome, deps.getSettings().devinApiServerUrl]))
        .digest('hex')
        .slice(0, 24)
    }
  }

  function cliConnections(): DevinConnection[] {
    return [
      {
        id: 'default',
        label: 'Default',
        configDir: dirname(dirname(defaultDevinCredentialsPath()))
      },
      ...listProviderAccounts(deps.getSettings(), 'devin')
    ].map(({ id, label, configDir }) => connection('cli', id, `${label} · Devin CLI`, configDir))
  }

  function apiConnections(only?: string): DevinConnection[] {
    return deps.keyAccounts
      .list('devin')
      .filter(({ id }) => !only || id === only)
      .flatMap(({ id, label }) => {
        const key = deps.keyAccounts.getKey('devin', id)
        return key
          ? [
              connection(
                'api-key',
                id,
                `${label} · API key`,
                join(deps.getUserDataPath(), 'devin-api-accounts', id),
                key
              )
            ]
          : []
      })
  }

  function launch(connection: DevinConnection, env: Record<string, string>) {
    const { dataHome, apiKey } = connection
    const resolved = scrubDevinCredentialEnv(env)
    resolved.XDG_DATA_HOME = dataHome
    if (process.platform === 'win32') resolved.APPDATA = dataHome
    if (apiKey) resolved[DEVIN_API_KEY_ENV] = apiKey
    return resolveDevinCredentialLaunch({
      resolvedEnv: resolved,
      storedApiKeyPresent: Boolean(apiKey),
      ambientApiKeyAllowed: false,
      settingsApiServerUrl: deps.getSettings().devinApiServerUrl,
      credentialStoreOptions: { credentialsPath: join(dataHome, 'devin', 'credentials.toml') }
    })
  }

  return {
    resolve(route: ProviderModelRoute): DevinConnection {
      const candidates = route.source === 'cli' ? cliConnections() : apiConnections(route.accountId)
      const selected = candidates.find(
        (entry) =>
          entry.provider === route.provider &&
          entry.accountId === route.accountId &&
          entry.connectionRevision === route.connectionRevision
      )
      if (!selected)
        throw new Error(
          'The selected Devin connection has changed or is unavailable. Choose a connection in the model picker.'
        )
      return selected
    },
    launch,
    async discover(binary: string, clientVersion: string, env: Record<string, string>) {
      const runDiscovery = deps.discoverAcpModels ?? discoverAcpModels
      const platform = deps.platform ?? process.platform
      const api = await Promise.resolve()
        .then(() => apiConnections())
        .catch(() => [])
      const results = await Promise.allSettled(
        [...cliConnections(), ...api].map(async (connection) => {
          const credentials = launch(connection, env)
          if (credentials.missingApiKey || credentials.settingsApiServerUrlRejected) return []
          const rows = await withIsolatedDevinDiscoveryConfig((configHome, configPath) =>
            runDiscovery({
              binary,
              args: buildDevinDiscoveryAcpArgs(configPath),
              env: {
                ...credentials.childEnv,
                XDG_CONFIG_HOME: configHome,
                ...(platform === 'win32' ? { APPDATA: configHome } : {})
              },
              clientVersion
            })
          )
          return rows.map((row) => ({
            ...row,
            isDefault: false,
            connectionLabel: connection.label,
            id: providerModelRouteId({ ...connection, modelId: row.id })
          }))
        })
      )
      return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    }
  }
}
