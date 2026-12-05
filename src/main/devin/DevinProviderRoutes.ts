import { createHash } from 'node:crypto'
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

export function createDevinProviderRoutes(deps: {
  getSettings: () => AppSettings
  getUserDataPath: () => string
  keyAccounts: Pick<ProviderKeyAccounts, 'list' | 'getKey'>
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
      const api = await Promise.resolve()
        .then(() => apiConnections())
        .catch(() => [])
      const results = await Promise.allSettled(
        [...cliConnections(), ...api].map(async (connection) => {
          const credentials = launch(connection, env)
          if (credentials.missingApiKey || credentials.settingsApiServerUrlRejected) return []
          const rows = await discoverAcpModels({
            binary,
            args: buildDevinAcpCliArgs(),
            env: credentials.childEnv,
            clientVersion
          })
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
