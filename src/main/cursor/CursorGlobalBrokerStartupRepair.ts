import { pathIsAppTranslocated } from '../AppTranslocation'
import { GEMINI_MCP_BRIDGE_ENV } from '../geminiMcpConstants'
import {
  createCursorGlobalBrokerRegistrationTransaction,
  type CursorGlobalBrokerTransactionFs
} from './CursorGlobalBrokerRegistrationTransaction'
import type { CursorGlobalBrokerRegistryLeaseCoordinator } from './CursorGlobalBrokerRegistryLease'
import {
  CURSOR_MCP_SERVER_NAME,
  CURSOR_SCOPED_MCP_SERVER_NAME,
  buildCursorBrokerMcpServerEntry
} from './CursorMcpBridge'

export interface RepairStaleCursorGlobalBrokerInput {
  readonly isPackaged: boolean
  readonly isIsolatedInstance?: boolean
  readonly getBridgeCommandStatus: () => {
    readonly command: string
    readonly available: boolean
    readonly error?: string
  }
  readonly getStaticRegistrationArgs: () => string[]
  readonly registryPath: string
  readonly registryDirectory: string
  readonly canonicalRegistryResourcePath?: string
  readonly fs: CursorGlobalBrokerTransactionFs
  readonly leases: Pick<CursorGlobalBrokerRegistryLeaseCoordinator, 'acquire'>
  readonly fsyncDirectory?: boolean
}

export type CursorGlobalBrokerStartupRepairSkipReason =
  | 'not-packaged'
  | 'isolated-instance'
  | 'command-unavailable'
  | 'registry-missing'
  | 'registry-unsafe'
  | 'registry-unparseable'
  | 'no-owned-entry'
  | 'already-current'

export type CursorGlobalBrokerStartupRepairResult =
  | { readonly outcome: 'skipped'; readonly reason: CursorGlobalBrokerStartupRepairSkipReason }
  | { readonly outcome: 'repaired' }

function stableJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableJsonValue)
  if (value && typeof value === 'object') {
    const sorted = Object.create(null) as Record<string, unknown>
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      Object.defineProperty(sorted, key, {
        value: stableJsonValue((value as Record<string, unknown>)[key]),
        enumerable: true
      })
    }
    return sorted
  }
  return value
}

function stableJsonEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(stableJsonValue(left)) === JSON.stringify(stableJsonValue(right))
}

function isMissingPathError(error: unknown): boolean {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * Refresh a stale TaskWraith-owned broker registration in `~/.cursor/mcp.json`
 * when the packaged production app starts.
 *
 * - Never creates `~/.cursor/mcp.json` or adds a broker if none was registered.
 * - Never overwrites the global registry from unpackaged dev runs, isolated
 *   instances, or App-Translocated bundles.
 * - Serializes through the process-wide global broker lease coordinator and
 *   uses the atomic CAS transaction so unrelated user servers stay untouched.
 */
export async function repairStaleCursorGlobalBrokerOnStartup(
  input: RepairStaleCursorGlobalBrokerInput
): Promise<CursorGlobalBrokerStartupRepairResult> {
  if (!input.isPackaged) {
    return { outcome: 'skipped', reason: 'not-packaged' }
  }
  if (input.isIsolatedInstance) {
    return { outcome: 'skipped', reason: 'isolated-instance' }
  }

  const commandStatus = input.getBridgeCommandStatus()
  if (
    !commandStatus.available ||
    !commandStatus.command.trim() ||
    pathIsAppTranslocated(commandStatus.command)
  ) {
    return { outcome: 'skipped', reason: 'command-unavailable' }
  }

  let stat: ReturnType<CursorGlobalBrokerTransactionFs['lstatSync']>
  try {
    stat = input.fs.lstatSync(input.registryPath)
  } catch (error) {
    if (isMissingPathError(error)) {
      return { outcome: 'skipped', reason: 'registry-missing' }
    }
    throw error
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { outcome: 'skipped', reason: 'registry-unsafe' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(input.fs.readFileSync(input.registryPath, 'utf8'))
  } catch {
    return { outcome: 'skipped', reason: 'registry-unparseable' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { outcome: 'skipped', reason: 'registry-unparseable' }
  }

  const servers = (parsed as Record<string, unknown>).mcpServers
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) {
    return { outcome: 'skipped', reason: 'no-owned-entry' }
  }
  const serverMap = servers as Record<string, unknown>
  const hasCanonical = Object.prototype.hasOwnProperty.call(serverMap, CURSOR_MCP_SERVER_NAME)
  const hasScoped = Object.prototype.hasOwnProperty.call(serverMap, CURSOR_SCOPED_MCP_SERVER_NAME)
  if (!hasCanonical && !hasScoped) {
    return { outcome: 'skipped', reason: 'no-owned-entry' }
  }

  const brokerEntries = buildCursorBrokerMcpServerEntry({
    command: commandStatus.command,
    args: input.getStaticRegistrationArgs(),
    env: {
      [GEMINI_MCP_BRIDGE_ENV]: '1'
    }
  })
  if (
    hasCanonical &&
    !hasScoped &&
    stableJsonEqual(serverMap[CURSOR_MCP_SERVER_NAME], brokerEntries[CURSOR_MCP_SERVER_NAME])
  ) {
    return { outcome: 'skipped', reason: 'already-current' }
  }

  const transaction = createCursorGlobalBrokerRegistrationTransaction({
    fs: input.fs,
    registryPath: input.registryPath,
    registryDirectory: input.registryDirectory,
    ...(input.fsyncDirectory !== undefined ? { fsyncDirectory: input.fsyncDirectory } : {})
  })
  const lease = await input.leases.acquire({
    registryPath: input.registryPath,
    ...(input.canonicalRegistryResourcePath
      ? { canonicalRegistryResourcePath: input.canonicalRegistryResourcePath }
      : {}),
    brokerEntries,
    removeServerNames: [CURSOR_SCOPED_MCP_SERVER_NAME],
    install: transaction.install,
    onInstallFailure: transaction.onInstallFailure
  })
  try {
    return { outcome: 'repaired' }
  } finally {
    await lease.release()
  }
}
