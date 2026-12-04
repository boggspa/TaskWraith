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
import { resolveCliProviderBinary, type CliProviderRuntimeDependencies } from './CliProviderRuntime'
import {
  prepareClaudeEnvironmentAuthority,
  resolveClaudeRuntimeProfile
} from './ClaudeRuntimeEnvironment'

export function createClaudeRuntimeCatalog(deps: CliProviderRuntimeDependencies) {
  const catalog = new RuntimeModelCatalog<ClaudeRuntimeModel[]>()
  return async (input: {
    profiles: readonly RuntimeProfile[]
    accountConfigDir?: string | null
    apiKey: string | null
  }): Promise<ClaudeRuntimeModel[] | undefined> => {
    try {
      const profile = resolveClaudeRuntimeProfile({ scope: 'global', profiles: input.profiles })
      const { binaryPath } = await resolveCliProviderBinary('claude', profile, deps)
      if (!binaryPath) return undefined
      const { env } = prepareClaudeEnvironmentAuthority(
        {
          runtimeProfile: profile,
          binaryPath,
          scope: 'global',
          accountConfigDir: input.accountConfigDir,
          apiKey: input.apiKey
        },
        deps
      )
      const home = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
      const identities = await Promise.all(
        [binaryPath, join(home, '.credentials.json')].map(runtimeModelCatalogFileIdentity)
      )
      const keyIdentity = createHash('sha256')
        .update(env.ANTHROPIC_API_KEY || '')
        .digest('hex')
      return catalog.read(JSON.stringify([home, identities, keyIdentity]), () =>
        discoverClaudeRuntimeModels({ binaryPath, env })
      )
    } catch {
      return undefined
    }
  }
}
