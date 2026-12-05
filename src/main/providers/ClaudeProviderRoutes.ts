import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ClaudeRuntimeModel } from '../../host-shared/ClaudeModelDiscovery'
import { providerModelRouteId, type ProviderModelRoute } from '../../shared/providerModelRoute'
import type { AppSettings } from '../store/types'
import { defaultClaudeConfigDir, listProviderAccounts } from './ProviderAccounts'
import type { ProviderKeyAccounts } from './ProviderKeyAccounts'
import { ClaudeEnvironmentAuthorityError } from './ClaudeRuntimeEnvironment'

const DEFAULT_ACCOUNT = 'default'

interface ClaudeConnection extends Omit<ProviderModelRoute, 'modelId'> {
  label: string
  accountConfigDir: string
  apiKey: string | null
}

export function createClaudeProviderRoutes(deps: {
  getSettings: () => AppSettings
  getUserDataPath: () => string
  getDefaultKey: () => string | null
  keyAccounts: Pick<ProviderKeyAccounts, 'list' | 'getKey'>
}) {
  function connectionRevision(source: string, accountId: string, identity: string): string {
    return createHash('sha256')
      .update(JSON.stringify(['claude', source, accountId, identity]))
      .digest('hex')
      .slice(0, 24)
  }

  function cliConnections(settings: AppSettings): ClaudeConnection[] {
    return [
      { id: DEFAULT_ACCOUNT, label: 'Default', configDir: defaultClaudeConfigDir() },
      ...listProviderAccounts(settings, 'claude')
    ].map(
      ({ id, label, configDir }): ClaudeConnection => ({
        provider: 'claude',
        source: 'cli',
        accountId: id,
        connectionRevision: connectionRevision('cli', id, configDir),
        label: `${label} · Claude Code`,
        accountConfigDir: configDir,
        apiKey: null
      })
    )
  }

  function apiConnections(settings: AppSettings, only?: string): ClaudeConnection[] {
    const named = only === DEFAULT_ACCOUNT ? [] : deps.keyAccounts.list('claude')
    return [{ id: DEFAULT_ACCOUNT, label: 'Default' }, ...named]
      .filter(({ id }) => !only || id === only)
      .flatMap(({ id, label }): ClaudeConnection[] => {
        const apiKey =
          id === DEFAULT_ACCOUNT ? deps.getDefaultKey() : deps.keyAccounts.getKey('claude', id)
        if (!apiKey) return []
        const revision = connectionRevision(
          'api-key',
          id,
          id === DEFAULT_ACCOUNT ? (settings.claudeApiKey ?? '') : id
        )
        return [
          {
            provider: 'claude',
            source: 'api-key',
            accountId: id,
            connectionRevision: revision,
            label: `${label} · API key`,
            accountConfigDir: join(deps.getUserDataPath(), 'claude-api-accounts', id, revision),
            apiKey
          }
        ]
      })
  }

  function prepare(connection: ClaudeConnection): ClaudeConnection {
    if (connection.source === 'api-key') {
      mkdirSync(connection.accountConfigDir, { recursive: true, mode: 0o700 })
    }
    return connection
  }

  return {
    resolve(route: ProviderModelRoute): ClaudeConnection {
      const settings = deps.getSettings()
      const connections =
        route.source === 'cli'
          ? cliConnections(settings)
          : apiConnections(settings, route.accountId)
      const selected = connections.find(
        (row) =>
          row.provider === route.provider &&
          row.source === route.source &&
          row.accountId === route.accountId &&
          row.connectionRevision === route.connectionRevision
      )
      if (!selected) {
        throw new ClaudeEnvironmentAuthorityError(
          'The selected Claude connection has changed or is unavailable. Choose a connection in the model picker.'
        )
      }
      return prepare(selected)
    },
    async discover(
      load: (connection: ClaudeConnection) => Promise<readonly ClaudeRuntimeModel[] | undefined>
    ): Promise<Array<ClaudeRuntimeModel & { connectionLabel: string }>> {
      const settings = deps.getSettings()
      const api = await Promise.resolve()
        .then(() => apiConnections(settings))
        .catch(() => [])
      const results = await Promise.allSettled(
        [...cliConnections(settings), ...api].map(async (connection) => {
          const models = await load(prepare(connection))
          return (models ?? []).map((model) => ({
            ...model,
            id: providerModelRouteId({ ...connection, modelId: model.id }),
            isDefault: false,
            connectionLabel: connection.label,
            additionalSpeedTiers: model.supportsFastMode ? ['fast'] : []
          }))
        })
      )
      return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    }
  }
}
