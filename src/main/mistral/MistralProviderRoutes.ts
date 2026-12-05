import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { mistralVibeHome } from '../../host-shared/mistral/MistralVibeConfigModels'
import { createMistralRuntimeModelCatalog } from '../../host-shared/mistral/MistralRuntimeModelCatalog'
import { modelRequiresApiKey } from '../../shared/apiKeyModelIndicator'
import { providerModelRouteId, type ProviderModelRoute } from '../../shared/providerModelRoute'
import { listProviderAccounts } from '../providers/ProviderAccounts'
import type { ProviderKeyAccounts } from '../providers/ProviderKeyAccounts'
import type { AppSettings } from '../store/types'
import { probeMistralVibeAuthStatus } from './MistralAuthStatusProbe'
import { scrubMistralCredentialEnv } from './MistralCliArgs'

interface MistralConnection extends Omit<ProviderModelRoute, 'modelId'> {
  home: string
  label: string
  apiKey: string | null
}

export function createMistralProviderRoutes(deps: {
  getSettings: () => AppSettings
  getUserDataPath: () => string
  getDefaultKey: () => { key: string; revision: string } | null
  keyAccounts: Pick<ProviderKeyAccounts, 'list' | 'getKey'>
}) {
  function revision(value: string): string {
    return createHash('sha256').update(value).digest('hex').slice(0, 24)
  }

  function cliConnections(primaryHome: string): MistralConnection[] {
    return [
      { id: 'default', label: 'Default', configDir: primaryHome },
      ...listProviderAccounts(deps.getSettings(), 'mistral')
    ].map(({ id, label, configDir }) => ({
      provider: 'mistral',
      source: 'cli',
      accountId: id,
      home: configDir,
      apiKey: null,
      label: `${label} · Vibe login`,
      connectionRevision: revision(configDir)
    }))
  }

  function apiConnections(only?: string): MistralConnection[] {
    const named = only === 'default' ? [] : deps.keyAccounts.list('mistral')
    return [{ id: 'default', label: 'Default' }, ...named]
      .filter(({ id }) => !only || id === only)
      .flatMap(({ id, label }) => {
        const primary = id === 'default' ? deps.getDefaultKey() : null
        const apiKey = id === 'default' ? primary?.key : deps.keyAccounts.getKey('mistral', id)
        if (!apiKey) return []
        const connectionRevision = revision(primary?.revision ?? id)
        const home = join(deps.getUserDataPath(), 'mistral-api-accounts', id, connectionRevision)
        return [
          {
            provider: 'mistral',
            source: 'api-key',
            accountId: id,
            home,
            apiKey,
            label: `${label} · API key`,
            connectionRevision
          }
        ]
      })
  }

  const catalogs = new Map<string, ReturnType<typeof createMistralRuntimeModelCatalog>>()
  return {
    resolve(
      route: ProviderModelRoute,
      primaryHome = mistralVibeHome(process.env)
    ): MistralConnection {
      const connections =
        route.source === 'cli' ? cliConnections(primaryHome) : apiConnections(route.accountId)
      const selected = connections.find(
        (entry) =>
          entry.provider === route.provider &&
          entry.accountId === route.accountId &&
          entry.connectionRevision === route.connectionRevision
      )
      if (!selected) {
        throw new Error(
          'The selected Mistral connection has changed or is unavailable. Choose a connection in the model picker.'
        )
      }
      return selected
    },
    async discover(binary: string, clientVersion: string, baseEnv: Record<string, string>) {
      const api = await Promise.resolve()
        .then(() => apiConnections())
        .catch(() => [])
      const results = await Promise.allSettled(
        [...cliConnections(mistralVibeHome(baseEnv)), ...api].map(async (connection) => {
          const env = scrubMistralCredentialEnv({ ...baseEnv, VIBE_HOME: connection.home })
          if (connection.source === 'cli') {
            const status = await probeMistralVibeAuthStatus({ binaryPath: binary, env })
            if (status.authState !== 'authenticated') return []
          } else {
            mkdirSync(connection.home, { recursive: true, mode: 0o700 })
          }
          const identity = `${connection.source}:${connection.accountId}`
          let read = catalogs.get(identity)
          if (!read) {
            if (catalogs.size >= 32) {
              const oldest = catalogs.keys().next()
              if (!oldest.done) catalogs.delete(oldest.value)
            }
            read = createMistralRuntimeModelCatalog()
            catalogs.set(identity, read)
          }
          const models = await read({
            binary,
            env,
            clientVersion,
            apiKey: connection.apiKey,
            curatedApiIds: []
          })
          return models
            .filter(
              ({ id }) => modelRequiresApiKey('mistral', id) === (connection.source === 'api-key')
            )
            .map((model) => ({
              ...model,
              connectionLabel: connection.label,
              id: providerModelRouteId({ ...connection, modelId: model.id })
            }))
        })
      )
      return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    }
  }
}
