import { claudeRuntimePickerModelId } from '../../shared/claudeRuntimeModelId'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  discoverClaudeRuntimeModels,
  type ClaudeRuntimeModel
} from '../../host-shared/ClaudeModelDiscovery'
import {
  RuntimeModelCatalog,
  runtimeModelCatalogFileIdentity
} from '../../host-shared/RuntimeModelCatalog'
import type { RuntimeProfile } from '../store/types'
import type { ProviderModelRoute } from '../../shared/providerModelRoute'
import {
  readClaudeAuthState,
  resolveCliProviderBinary,
  type CliProviderRuntimeDependencies
} from './CliProviderRuntime'
import {
  prepareClaudeEnvironmentAuthority,
  resolveClaudeRuntimeProfile
} from './ClaudeRuntimeEnvironment'

async function discoverClaudeApiModels(apiKey: string): Promise<ClaudeRuntimeModel[] | undefined> {
  const models = new Map<string, ClaudeRuntimeModel>()
  let after: string | undefined
  const signal = AbortSignal.timeout(8_000)
  do {
    const url = new URL('https://api.anthropic.com/v1/models')
    url.searchParams.set('limit', '100')
    if (after) url.searchParams.set('after_id', after)
    const response = await fetch(url, {
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      redirect: 'error',
      signal
    })
    // A rejected credential is an empty catalogue, replacing stale offers.
    if (response.status === 401 || response.status === 403) return []
    if (!response.ok) return undefined
    const page = (await response.json()) as {
      data?: Array<{ id?: string; display_name?: string }>
      has_more?: boolean
      last_id?: string
    }
    if (!Array.isArray(page.data)) return undefined
    for (const record of page.data) {
      const id = claudeRuntimePickerModelId(record?.id)
      if (!id || !id.startsWith('claude-')) continue
      models.set(id, {
        id,
        label: typeof record.display_name === 'string' ? record.display_name.slice(0, 160) : id
      })
    }
    const next = page.has_more && page.last_id !== after ? page.last_id : undefined
    after = typeof next === 'string' && next.length <= 256 ? next : undefined
  } while (after && models.size < 128)
  return [...models.values()].slice(0, 128)
}

export function createClaudeRuntimeCatalog(deps: CliProviderRuntimeDependencies) {
  const catalogs = new Map<string, RuntimeModelCatalog<ClaudeRuntimeModel[]>>()
  return async (input: {
    profiles: readonly RuntimeProfile[]
    accountConfigDir?: string | null
    apiKey: string | null
    credentialSource?: ProviderModelRoute['source']
  }): Promise<ClaudeRuntimeModel[] | undefined> => {
    try {
      const profile = resolveClaudeRuntimeProfile({ scope: 'global', profiles: input.profiles })
      const resolved = await resolveCliProviderBinary('claude', profile, deps)
      const { binaryPath } = resolved
      if (!binaryPath) return undefined
      const { env } = prepareClaudeEnvironmentAuthority(
        {
          runtimeProfile: profile,
          binaryPath,
          scope: 'global',
          accountConfigDir: input.accountConfigDir,
          apiKey: input.apiKey,
          credentialSource: input.credentialSource
        },
        deps
      )
      const home = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
      const identities = await Promise.all(
        [binaryPath, join(home, '.credentials.json')].map(runtimeModelCatalogFileIdentity)
      )
      const scope = JSON.stringify([home, input.credentialSource])
      let catalog = catalogs.get(scope)
      if (!catalog) {
        if (catalogs.size >= 32) {
          const oldest = catalogs.keys().next()
          if (!oldest.done) catalogs.delete(oldest.value)
        }
        catalog = new RuntimeModelCatalog<ClaudeRuntimeModel[]>()
        catalogs.set(scope, catalog)
      }
      const keyIdentity = createHash('sha256')
        .update(env.ANTHROPIC_API_KEY || '')
        .digest('hex')
      if (
        input.credentialSource === 'cli' &&
        (await readClaudeAuthState(resolved, deps, {}, env)) !== 'authenticated'
      ) {
        catalog.invalidate()
        return undefined
      }
      return catalog.read(
        JSON.stringify([home, identities, keyIdentity, input.credentialSource]),
        async () => {
          if (input.credentialSource === 'api-key' && input.apiKey) {
            const models = await discoverClaudeApiModels(input.apiKey)
            if (!models?.length) return models
            const runtime = await discoverClaudeRuntimeModels({ binaryPath, env }).catch(
              () => undefined
            )
            const metadata = new Map((runtime ?? []).map((row) => [row.id, row]))
            return models.map((model) => ({ ...metadata.get(model.id), ...model }))
          }
          return discoverClaudeRuntimeModels({ binaryPath, env })
        }
      )
    } catch {
      return undefined
    }
  }
}
