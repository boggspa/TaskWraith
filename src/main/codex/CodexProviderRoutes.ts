import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { discoverCodexRuntimeModels } from '../../host-shared/CodexModelDiscovery'
import { withModelDiscoveryProcess } from '../../host-shared/ModelDiscoveryProcess'
import { providerModelRouteId, type ProviderModelRoute } from '../../shared/providerModelRoute'
import { listProviderAccounts } from '../providers/ProviderAccounts'
import type { ProviderKeyAccounts } from '../providers/ProviderKeyAccounts'
import type { AppSettings } from '../store/types'
import { ensureTaskWraithCodexHomeForLaunch } from './CodexHome'

export interface CodexProviderConnection extends Omit<ProviderModelRoute, 'modelId'> {
  home: string
  label: string
  apiKey?: string
}

export class CodexConnectionUnavailableError extends Error {}

export function codexConnectionProcessOptions(connection: CodexProviderConnection) {
  const envOverrides: Record<string, string | undefined> = {
    CODEX_API_KEY: undefined,
    OPENAI_API_KEY: undefined,
    OPENAI_BASE_URL: undefined,
    TASKWRAITH_SELECTED_OPENAI_KEY: connection.apiKey
  }
  // The fixed Responses provider uses only the named environment slot. The key
  // never goes in argv, a Codex credential file, or a runtime profile.
  const args =
    connection.source === 'api-key'
      ? [
          '-c',
          'model_provider="taskwraith_openai_api"',
          '-c',
          'model_providers.taskwraith_openai_api.name="OpenAI API"',
          '-c',
          'model_providers.taskwraith_openai_api.base_url="https://api.openai.com/v1"',
          '-c',
          'model_providers.taskwraith_openai_api.env_key="TASKWRAITH_SELECTED_OPENAI_KEY"',
          '-c',
          'model_providers.taskwraith_openai_api.wire_api="responses"',
          '-c',
          'model_providers.taskwraith_openai_api.requires_openai_auth=false'
        ]
      : ['-c', 'model_provider="openai"']
  return { args, envOverrides }
}

export function codexConnectionEnvironment<T extends Record<string, string | undefined>>(
  env: T,
  connection: CodexProviderConnection
): Record<string, string> {
  return Object.fromEntries(
    Object.entries({
      ...env,
      ...codexConnectionProcessOptions(connection).envOverrides,
      CODEX_HOME: connection.home
    }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  )
}

export function isCodexCliLogin(response: unknown): boolean {
  if (typeof response !== 'object' || response === null || !('account' in response)) return false
  const account = response.account
  return (
    typeof account === 'object' &&
    account !== null &&
    'type' in account &&
    (account.type === 'chatgpt' || account.type === 'chatgptAuthTokens' || account.type === 'pat')
  )
}

async function apiModelIds(apiKey: string): Promise<Set<string>> {
  const response = await fetch('https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${apiKey}` },
    redirect: 'error',
    signal: AbortSignal.timeout(8_000)
  })
  if (!response.ok) return new Set()
  const body = (await response.json()) as { data?: Array<{ id?: string }> }
  return new Set(
    Array.isArray(body.data)
      ? body.data.flatMap((item) => (typeof item?.id === 'string' ? [item.id] : []))
      : []
  )
}

export function createCodexProviderRoutes(deps: {
  getSettings: () => AppSettings
  getPrimaryHome: () => string
  getUserDataPath: () => string
  keyAccounts: Pick<ProviderKeyAccounts, 'list' | 'getKey'>
}) {
  function revision(source: string, id: string, home: string): string {
    return createHash('sha256')
      .update(JSON.stringify(['codex', source, id, home]))
      .digest('hex')
      .slice(0, 24)
  }

  function cliConnections(): CodexProviderConnection[] {
    return [
      { id: 'default', label: 'Default', configDir: deps.getPrimaryHome() },
      ...listProviderAccounts(deps.getSettings(), 'codex')
    ].map(({ id, label, configDir }) => ({
      provider: 'codex',
      source: 'cli',
      accountId: id,
      home: configDir,
      label: `${label} · Codex CLI`,
      connectionRevision: revision('cli', id, configDir)
    }))
  }

  function apiConnections(only?: string): CodexProviderConnection[] {
    return deps.keyAccounts
      .list('codex')
      .filter(({ id }) => !only || id === only)
      .flatMap(({ id, label }) => {
        const apiKey = deps.keyAccounts.getKey('codex', id)
        if (!apiKey) return []
        const home = join(deps.getUserDataPath(), 'codex-api-accounts', id)
        return [
          {
            provider: 'codex',
            source: 'api-key',
            accountId: id,
            home,
            apiKey,
            label: `${label} · API key`,
            connectionRevision: revision('api-key', id, home)
          }
        ]
      })
  }

  return {
    resolve(route: ProviderModelRoute): CodexProviderConnection {
      const candidates = route.source === 'cli' ? cliConnections() : apiConnections(route.accountId)
      const selected = candidates.find(
        (entry) =>
          entry.accountId === route.accountId &&
          entry.connectionRevision === route.connectionRevision &&
          entry.provider === route.provider
      )
      if (!selected) {
        throw new CodexConnectionUnavailableError(
          'The selected Codex connection has changed or is unavailable. Choose a connection in the model picker.'
        )
      }
      return selected
    },
    async discover(binary: string, version: string, env: Record<string, string>) {
      const api = await Promise.resolve()
        .then(() => apiConnections())
        .catch(() => [])
      const results = await Promise.allSettled(
        [...cliConnections(), ...api].map(async (connection) => {
          await ensureTaskWraithCodexHomeForLaunch(connection.home)
          const allowed = connection.apiKey ? await apiModelIds(connection.apiKey) : null
          if (allowed?.size === 0) return []
          return withModelDiscoveryProcess(
            {
              binary,
              args: [...codexConnectionProcessOptions(connection).args, 'app-server'],
              env: codexConnectionEnvironment(env, connection),
              protocol: 'codex',
              clientVersion: version
            },
            async (request) => {
              if (
                connection.source === 'cli' &&
                !isCodexCliLogin(await request('account/read', {}))
              )
                return []
              const models = await discoverCodexRuntimeModels(request)
              return (models ?? [])
                .filter(({ id }) => !allowed || allowed.has(id))
                .map((model) => ({
                  ...model,
                  id: providerModelRouteId({ ...connection, modelId: model.id }),
                  isDefault: false,
                  connectionLabel: connection.label
                }))
            }
          )
        })
      )
      return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    }
  }
}
