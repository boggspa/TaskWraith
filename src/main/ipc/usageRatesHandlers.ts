import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type {
  AppSettings,
  ChatRecord,
  ProviderCapabilityContract,
  ProviderId,
  UsageReadResult,
  UsageRecord
} from '../store/types'
import type { NormalizedProviderUsageSnapshot } from '../ProviderQuotaSnapshots'
import { buildDailyTokenSeries } from '../DailyTokenSeries'
import { buildRemoteWelcomeDashboardThrottled } from '../WelcomeDashboardRemote'
import type { ChatInventoryRow } from '../BridgeBroadcaster'
import {
  messageActivityFromChats,
  type MessageActivityProvider
} from '../../shared/messageActivityAggregate'
import {
  buildRemoteFirstLaunchState,
  type RemoteFirstLaunchWorkspaceSummary
} from '../RemoteFirstLaunchState'
import type { ProviderUsageSummary } from '../ProviderUsageStatus'
import { summarizeProviderUsage } from '../ProviderUsageStatus'
import { buildExternalUsageRollup } from '../ExternalProviderActivity'
import { projectRemoteModelUsageExtras } from '../RemoteModelUsageProjection'
import type { RemoteWorkspaceCapability } from '../RemoteWorkspaceAllowlist'
import type { TaskWraithPluginActivationSnapshot } from '../../shared/plugins/PluginTypes'
import type { QuotaSnapshotHookSnapshot } from '../../shared/quotaSnapshotHook'
import { projectBuildQuota, type CursorUsageSnapshot } from '../cursor/CursorUsage'

type UsageWorkspaceSummary = {
  id: string
  displayName: string
}

type UsageSnapshotWindowLike = {
  id?: string
  label?: string
  usedPercent?: number
  limitLabel?: string
  resetAt?: string
}

type UsageSnapshotLike = {
  windows?: UsageSnapshotWindowLike[]
  planType?: string | null
  planName?: string | null
}

type UsageSnapshotFetcher = () => Promise<UsageSnapshotLike | null>
type NormalizedUsageSnapshotFetcher = () => Promise<NormalizedProviderUsageSnapshot | null>

import { isTaskWraithOnlyProvider } from '../../shared/externalActivityScannerProviders'
import { loadDailyUsageRollup } from '../DailyUsageRollupStore'
import {
  recordCompletedScanInDailyRollup,
  runDailyUsageBackfillIfNeeded
} from '../DailyUsageBackfill'
import {
  defaultDailyUsageRollupPaths,
  setExternalScanCompletionListener
} from '../ExternalProviderActivity'
import { runDailyUsageBackfillScan } from '../ExternalActivityWorkerScan'

export type UsageRatesSenderScope =
  | { kind: 'main' }
  | { kind: 'chat'; chatId: string; chatScope: 'global'; workspaceId?: never }
  | { kind: 'chat'; chatId: string; chatScope: 'workspace'; workspaceId: string }

export interface UsageRatesHandlerDeps {
  /**
   * Resolve a renderer to main-owned usage authority. Payload workspace/chat
   * ids are filters, never proof that a secondary renderer owns that scope.
   */
  resolveSenderUsageScope: (event: IpcMainInvokeEvent) => UsageRatesSenderScope
  /** Global external-provider history is not scoped to one chat. */
  assertMainRendererSender: (event: IpcMainInvokeEvent) => void
  /**
   * Usage records require a workspace-shaped key. Global chats use this
   * synthetic ledger key, which is not a real workspace identity.
   */
  globalUsageWorkspaceId: string
  recordUsage: (usage: Omit<UsageRecord, 'id' | 'timestamp'>) => unknown
  getUsage: (workspaceId?: string, chatId?: string) => UsageRecord[]
  /**
   * The name of the history `getUsage` would return for the same scope,
   * from stats alone; `null` when main cannot vouch. Lets a renderer that
   * already holds that version skip the records clone entirely.
   */
  getUsageVersion?: (workspaceId?: string, chatId?: string) => string | null
  getExternalUsageCached: (options?: { maxAgeMs?: number }) => Promise<UsageRecord[]>
  onUsageChanged: () => void
  /** Bounded chat inventory (`AppStore.getChatList`) — never the full-history getter. */
  getChatList: () => ChatInventoryRow[]
  /** Chat message activity behind the remote welcome dashboard, answered without transcripts. */
  getMessageActivity: MessageActivityProvider
  getWorkspaces: () => UsageWorkspaceSummary[]
  getSettings: () => AppSettings
  evaluateRemoteCapability: (input: {
    workspaceId: string
    capability: RemoteWorkspaceCapability
  }) => boolean
  canonicalRemoteWorkspaceId: (workspaceId?: string | null) => string | null
  broadcastUsageRollup: (payload: {
    rollup: unknown
    taskwraithDaily: unknown
    externalDaily: unknown
  }) => void
  broadcastWelcomeDashboard: (payload: { dashboard: unknown }) => void
  hasRemoteBroadcaster: () => boolean
  broadcastModelUsage: (payload: {
    usage: {
      providers: unknown[]
      generatedAt: string
      spend?: unknown
      antigravityBudget?: unknown
      museBudget?: unknown
    }
  }) => void
  broadcastFirstLaunchState: (payload: { state: unknown }) => void
  fetchCodexUsageSnapshot: UsageSnapshotFetcher
  fetchClaudeUsageSnapshot: UsageSnapshotFetcher
  fetchKimiUsageSnapshot: UsageSnapshotFetcher
  fetchAntigravityUsageSnapshot: NormalizedUsageSnapshotFetcher
  fetchQuotaSnapshotHook: () => Promise<QuotaSnapshotHookSnapshot[]>
  fetchCursorUsageSnapshot?: () => Promise<CursorUsageSnapshot | null>
  getProviderCapabilityContract: (provider: ProviderId) => Promise<ProviderCapabilityContract>
  getPluginActivationSnapshot?: () => TaskWraithPluginActivationSnapshot
  getCurrentFxRates: () => unknown
  refreshFxRates: (force: boolean) => Promise<unknown>
  getCurrentProviderRates: () => unknown
  probeAllProviderRates: () => Promise<unknown>
  registerRemoteUsageRollupTrigger: (trigger: () => void) => void
  registerRemoteModelUsageTrigger: (trigger: () => void) => void
  registerRemoteFirstLaunchStateTrigger: (trigger: () => void) => void
}

/**
 * Interim wiring for a store without the thread catalogue: answers both chat
 * deps from the full-history getter, exactly as the broadcasts did before the
 * aggregate existed — so it still parses the corpus on the rollup and
 * first-launch timers. The catalogue backend replaces both members.
 */
export const usageRatesChatDepsFromFullRecords = (
  getChats: () => ChatRecord[]
): Pick<UsageRatesHandlerDeps, 'getChatList' | 'getMessageActivity'> => ({
  getChatList: () => getChats(),
  getMessageActivity: async (request) => messageActivityFromChats(getChats(), request)
})

/**
 * A chat with a run in flight, read off whatever the inventory row carries:
 * the catalogue's distilled running-run count, a full record's run array, or
 * the run a legacy chat-list row still keeps as `lastRun`.
 */
const inventoryRowHasRunningRun = (row: ChatInventoryRow): boolean => {
  if (row.cataloguePresentation) return row.cataloguePresentation.runningRunCount > 0
  const runs = row.runs ?? []
  if (runs.length > 0) return runs.some((run) => run?.status === 'running')
  return row.lastRun?.status === 'running'
}

const FIRST_LAUNCH_REMOTE_PROVIDERS: ProviderId[] = [
  'codex',
  'claude',
  'kimi',
  'grok',
  'ollama',
  'pi'
]

const FIRST_LAUNCH_WORKSPACE_CAPABILITIES: Array<
  keyof RemoteFirstLaunchWorkspaceSummary['capabilities']
> = [
  'monitor',
  'approve',
  'answer',
  'startTurn',
  'steer',
  'fileRead',
  'fileWrite',
  'externalPublish'
]

function assertOwnedUsageWorkspace(
  scope: Extract<UsageRatesSenderScope, { kind: 'chat' }>,
  requestedWorkspaceId: string | undefined
): void {
  if (scope.chatScope === 'global') {
    if (requestedWorkspaceId !== undefined) {
      throw new Error('Global chat renderers cannot read workspace usage.')
    }
    return
  }
  if (requestedWorkspaceId !== undefined && requestedWorkspaceId !== scope.workspaceId) {
    throw new Error('Renderer cannot access usage for another workspace.')
  }
}

function assertOwnedUsageChat(
  scope: Extract<UsageRatesSenderScope, { kind: 'chat' }>,
  requestedChatId: string | undefined
): void {
  if (requestedChatId !== undefined && requestedChatId !== scope.chatId) {
    throw new Error('Renderer cannot access usage for another chat.')
  }
}

/** The scope a sender may actually read, after its filters are checked. */
function effectiveUsageScope(
  scope: UsageRatesSenderScope,
  workspaceId?: string,
  chatId?: string
): { workspaceId?: string; chatId?: string } {
  if (scope.kind === 'main') return { workspaceId, chatId }
  assertOwnedUsageWorkspace(scope, workspaceId)
  assertOwnedUsageChat(scope, chatId)
  return {
    workspaceId: scope.chatScope === 'workspace' ? scope.workspaceId : undefined,
    chatId: scope.chatId
  }
}

function scopedUsageRead(
  deps: UsageRatesHandlerDeps,
  scope: UsageRatesSenderScope,
  workspaceId?: string,
  chatId?: string
): UsageRecord[] {
  const effective = effectiveUsageScope(scope, workspaceId, chatId)
  return deps.getUsage(effective.workspaceId, effective.chatId)
}

/**
 * The versioned form of `get-usage`. With a version the caller already
 * holds, an unchanged history answers with a stat instead of the records.
 * The version returned with records is vouched only when the stats agree
 * before and after the read; otherwise it is `null` and the next read is a
 * full one again.
 */
function scopedVersionedUsageRead(
  deps: UsageRatesHandlerDeps,
  scope: UsageRatesSenderScope,
  workspaceId: string | undefined,
  chatId: string | undefined,
  ifVersion: string | null
): UsageReadResult {
  const effective = effectiveUsageScope(scope, workspaceId, chatId)
  const versionBefore = deps.getUsageVersion?.(effective.workspaceId, effective.chatId) ?? null
  if (ifVersion !== null && versionBefore !== null && versionBefore === ifVersion) {
    return { version: versionBefore, unchanged: true }
  }
  const records = deps.getUsage(effective.workspaceId, effective.chatId)
  const versionAfter = deps.getUsageVersion?.(effective.workspaceId, effective.chatId) ?? null
  return {
    version: versionAfter !== null && versionAfter === versionBefore ? versionAfter : null,
    records
  }
}

function usageReadIfVersion(options: unknown): string | null {
  if (!options || typeof options !== 'object') return null
  const value = (options as { ifVersion?: unknown }).ifVersion
  return typeof value === 'string' && value ? value : null
}

function assertOwnedUsageWrite(
  deps: UsageRatesHandlerDeps,
  scope: UsageRatesSenderScope,
  usage: Omit<UsageRecord, 'id' | 'timestamp'>
): void {
  if (scope.kind === 'main') return
  if (usage.chatId !== scope.chatId) {
    throw new Error('Renderer cannot record usage for another chat.')
  }
  const expectedWorkspaceId =
    scope.chatScope === 'workspace' ? scope.workspaceId : deps.globalUsageWorkspaceId
  if (usage.workspaceId !== expectedWorkspaceId) {
    throw new Error('Renderer cannot record usage for another workspace.')
  }
}

/** Delay between a completed scan and forking the one-time deep backfill, so
 * the two never contend for CPU and the app has settled after the scan. */
const DAILY_USAGE_BACKFILL_AFTER_SCAN_MS = 30_000

/**
 * Fold every completed full-window scan into the daily rollup, and seed its
 * tail once.
 *
 * The backfill is triggered by the FIRST completed scan rather than a timer,
 * which proves what a fixed delay could only guess at: the app is well past
 * launch, an ordinary scan has just finished, and the worker path works.
 * `runDailyUsageBackfillIfNeeded` is idempotent per process, so later
 * completions are free.
 *
 * It does NOT guarantee the two never overlap, and it would be wrong to write
 * that down as if it did. A forced refresh or the 6h TTL expiring mid-walk can
 * start an ordinary scan alongside it: `startExternalScan` only joins its own
 * in-flight scan, and the backfill deliberately bypasses that front door, so
 * the two are mutually invisible. Both run BELOW_NORMAL in separate utility
 * processes and neither touches Electron main, so the cost is CPU and page
 * cache contention for a few minutes, once per install — acceptable, but real,
 * and worth recognising rather than being surprised by.
 */
function installDailyUsageRollupPipeline(deps: UsageRatesHandlerDeps): void {
  const paths = (() => {
    try {
      return defaultDailyUsageRollupPaths()
    } catch {
      // No electron `app` (unit tests): the rollup is simply not wired.
      return null
    }
  })()
  if (!paths) return

  const onError = (error: unknown): void => {
    console.warn('[daily-usage-rollup] fold failed:', error)
  }

  setExternalScanCompletionListener((completion) => {
    // TaskWraith's own records are carried for providers with no scanner lane
    // only. A scanned provider's CLI history already contains the TaskWraith
    // run, so adding it again would double-count the day.
    const taskwraithOnly = deps
      .getUsage()
      .filter((record) => isTaskWraithOnlyProvider(record.provider))
    void recordCompletedScanInDailyRollup(
      { ...completion, records: [...completion.records, ...taskwraithOnly] },
      { dailyRollupPath: paths.dailyRollupPath, onError }
    )

    setTimeout(() => {
      void runDailyUsageBackfillIfNeeded({
        ...paths,
        runBackfill: (options) => runDailyUsageBackfillScan(options),
        onError
      })
    }, DAILY_USAGE_BACKFILL_AFTER_SCAN_MS).unref?.()
  })
}

export function registerUsageRatesHandlers(deps: UsageRatesHandlerDeps): void {
  ipcMain.handle('record-usage', (event, usage: Omit<UsageRecord, 'id' | 'timestamp'>) => {
    const scope = deps.resolveSenderUsageScope(event)
    assertOwnedUsageWrite(deps, scope, usage)
    const result = deps.recordUsage(usage)
    deps.onUsageChanged()
    return result
  })

  ipcMain.handle(
    'get-usage',
    (event, workspaceId?: string, chatId?: string, options?: { ifVersion?: string | null }) => {
      const scope = deps.resolveSenderUsageScope(event)
      // The third argument selects the versioned reply shape; callers that
      // omit it keep receiving the bare records array.
      if (options && typeof options === 'object') {
        return scopedVersionedUsageRead(
          deps,
          scope,
          workspaceId,
          chatId,
          usageReadIfVersion(options)
        )
      }
      return scopedUsageRead(deps, scope, workspaceId, chatId)
    }
  )

  ipcMain.handle('get-external-usage', (event, options?: { force?: boolean }) => {
    deps.assertMainRendererSender(event)
    return deps.getExternalUsageCached(options?.force === true ? { maxAgeMs: 0 } : {})
  })

  ipcMain.handle('get-daily-usage-rollup', async (event) => {
    deps.assertMainRendererSender(event)
    const { dailyRollupPath } = defaultDailyUsageRollupPaths()
    const rollup = await loadDailyUsageRollup(dailyRollupPath)
    return rollup ?? { updatedAt: 0, days: {}, backfill: null }
  })

  const readQuotaSnapshots = async (): Promise<QuotaSnapshotHookSnapshot[]> => {
    const [native, build] = await Promise.all([
      deps.fetchQuotaSnapshotHook().catch(() => []),
      deps.fetchCursorUsageSnapshot?.().catch(() => null)
    ])
    return [...native, ...(build ? projectBuildQuota(build) : [])]
  }

  ipcMain.handle('quota-snapshot-hook:get', (event) => {
    deps.assertMainRendererSender(event)
    return readQuotaSnapshots()
  })

  ipcMain.handle('fx-rates:get', () => deps.getCurrentFxRates())
  ipcMain.handle('fx-rates:refresh', async (_event, force: boolean = false) =>
    deps.refreshFxRates(Boolean(force))
  )
  ipcMain.handle('providerRates:get', () => deps.getCurrentProviderRates())
  ipcMain.handle('providerRates:probe', async () => deps.probeAllProviderRates())

  const broadcastUsageRollupToRemote = (): void => {
    // Same early-bail as broadcastModelUsageToRemote/broadcastFirstLaunchState:
    // building the rollup + two 90-day daily series + the remote welcome
    // dashboard is pure waste when no device has ever paired — the result was
    // silently dropped by optional chaining at the broadcast seam.
    if (!deps.hasRemoteBroadcaster()) return
    void deps
      .getExternalUsageCached()
      .then(async (externalRecords) => {
        const now = Date.now()
        const taskwraithRecords = deps.getUsage()
        deps.broadcastUsageRollup({
          rollup: buildExternalUsageRollup(externalRecords, now),
          taskwraithDaily: buildDailyTokenSeries(taskwraithRecords, now),
          externalDaily: buildDailyTokenSeries(externalRecords, now)
        })
        try {
          const dashboard = await buildRemoteWelcomeDashboardThrottled(taskwraithRecords, now, {
            getMessageActivity: deps.getMessageActivity,
            getWorkspaces: () =>
              deps
                .getWorkspaces()
                .map((workspace) => ({ id: workspace.id, displayName: workspace.displayName })),
            getStatResetAt: () =>
              (deps.getSettings().dashboardStatPrefs as { resetAt?: number } | undefined)
                ?.resetAt ?? 0
          })
          deps.broadcastWelcomeDashboard({ dashboard })
        } catch (err) {
          console.error('[remote] welcome dashboard broadcast failed:', err)
        }
      })
      .catch(() => {})
  }

  deps.registerRemoteUsageRollupTrigger(broadcastUsageRollupToRemote)

  const broadcastModelUsageToRemote = (): void => {
    void (async () => {
      if (!deps.hasRemoteBroadcaster()) return
      const providerFetchers: ReadonlyArray<[ProviderId, UsageSnapshotFetcher]> = [
        ['codex', deps.fetchCodexUsageSnapshot],
        ['claude', deps.fetchClaudeUsageSnapshot],
        ['kimi', deps.fetchKimiUsageSnapshot],
        ['antigravity', deps.fetchAntigravityUsageSnapshot]
      ]

      const [entries, hookSnapshots] = await Promise.all([
        Promise.all(
          providerFetchers.map(async ([provider, fetcher]) => {
            try {
              const snapshot = await fetcher()
              const windows = (snapshot?.windows ?? [])
                .filter((window) => typeof window?.usedPercent === 'number')
                .slice(0, 8)
                .map((window) => ({
                  id: String(window?.id || ''),
                  label: String(window?.label || ''),
                  usedPercent: Math.max(0, Math.min(100, Math.round(window.usedPercent as number))),
                  limitLabel: window?.limitLabel,
                  ...(window?.resetAt ? { resetAt: window.resetAt } : {})
                }))
              const planName = String(snapshot?.planType || snapshot?.planName || '').trim()
              return windows.length > 0
                ? { provider, ...(planName ? { planName } : {}), windows }
                : null
            } catch {
              return null
            }
          })
        ),
        readQuotaSnapshots()
      ])

      const providers: unknown[] = entries.filter(
        (entry): entry is NonNullable<(typeof entries)[number]> => Boolean(entry)
      )
      for (const snapshot of hookSnapshots) {
        // Secondary-account meters are not projected to the phone yet: the
        // remote payload keys providers by id, and a second 'claude' row would
        // read as a duplicate or replace the primary meter on older builds.
        if (snapshot.accountId) continue
        const windows = snapshot.windows.slice(0, 8).map((window) => ({
          id: window.id,
          label: window.label,
          usedPercent: Math.max(0, Math.min(100, Math.round(window.usedPercent))),
          limitLabel: window.limitLabel,
          ...(window.valueText ? { valueText: window.valueText } : {}),
          ...(window.resetAt ? { resetAt: window.resetAt } : {})
        }))
        if (windows.length > 0) {
          providers.push({
            provider: snapshot.provider,
            ...(snapshot.planType ? { planName: snapshot.planType } : {}),
            windows
          })
        }
      }
      // Native quota windows plus TaskWraith's credential-free supplemental
      // projection form the provider list above. Spend and the AntiGravity soft
      // budget are additive companion detail: older iOS builds ignore those
      // fields and retain the quota-only view.
      const extras = projectRemoteModelUsageExtras({
        records: deps.getUsage(),
        settings: deps.getSettings(),
        providerRates: deps.getCurrentProviderRates(),
        fxRates: deps.getCurrentFxRates()
      })
      if (
        providers.length === 0 &&
        !extras.spend &&
        !extras.antigravityBudget &&
        !extras.museBudget
      )
        return
      deps.broadcastModelUsage({
        usage: { providers, generatedAt: new Date().toISOString(), ...extras }
      })
    })()
  }

  deps.registerRemoteModelUsageTrigger(broadcastModelUsageToRemote)
  setTimeout(() => broadcastModelUsageToRemote(), 6_000).unref?.()
  setInterval(() => broadcastModelUsageToRemote(), 7.5 * 60 * 1000).unref?.()

  const buildFirstLaunchWorkspaceSummary = (): RemoteFirstLaunchWorkspaceSummary => {
    const allWorkspaces = deps.getWorkspaces()
    const visibleWorkspaces = allWorkspaces.filter((workspace) =>
      deps.evaluateRemoteCapability({ workspaceId: workspace.id, capability: 'monitor' })
    )
    const visibleWorkspaceIds = new Set(visibleWorkspaces.map((workspace) => workspace.id))
    const visibleChats = deps.getChatList().filter((chat) => {
      const workspaceId = deps.canonicalRemoteWorkspaceId(chat.workspaceId)
      return workspaceId ? visibleWorkspaceIds.has(workspaceId) : false
    })
    const runningCount = visibleChats.filter(inventoryRowHasRunningRun).length
    const capability = (name: keyof RemoteFirstLaunchWorkspaceSummary['capabilities']) =>
      visibleWorkspaces.some((workspace) =>
        deps.evaluateRemoteCapability({ workspaceId: workspace.id, capability: name })
      )

    return {
      visibleCount: visibleWorkspaces.length,
      totalCount: allWorkspaces.length,
      runningCount,
      hasVisibleWorkspaces: visibleWorkspaces.length > 0,
      capabilities: Object.fromEntries(
        FIRST_LAUNCH_WORKSPACE_CAPABILITIES.map((name) => [name, capability(name)])
      ) as RemoteFirstLaunchWorkspaceSummary['capabilities']
    }
  }

  const buildFirstLaunchProviderContracts = async (): Promise<
    Partial<Record<ProviderId, ProviderCapabilityContract | null>>
  > => {
    const entries = await Promise.all(
      FIRST_LAUNCH_REMOTE_PROVIDERS.map(async (provider) => {
        try {
          return [provider, await deps.getProviderCapabilityContract(provider)] as const
        } catch {
          return [provider, null] as const
        }
      })
    )
    return Object.fromEntries(entries) as Partial<
      Record<ProviderId, ProviderCapabilityContract | null>
    >
  }

  const FIRST_LAUNCH_USAGE_FETCHERS: Partial<Record<ProviderId, NormalizedUsageSnapshotFetcher>> = {
    codex: deps.fetchCodexUsageSnapshot as NormalizedUsageSnapshotFetcher,
    claude: deps.fetchClaudeUsageSnapshot as NormalizedUsageSnapshotFetcher,
    kimi: deps.fetchKimiUsageSnapshot as NormalizedUsageSnapshotFetcher
  }

  const buildFirstLaunchProviderUsage = async (): Promise<
    Partial<Record<ProviderId, ProviderUsageSummary | null>>
  > => {
    const entries = await Promise.all(
      FIRST_LAUNCH_REMOTE_PROVIDERS.map(async (provider) => {
        const fetcher = FIRST_LAUNCH_USAGE_FETCHERS[provider]
        if (!fetcher) return [provider, null] as const
        try {
          return [provider, summarizeProviderUsage(provider, await fetcher())] as const
        } catch {
          return [provider, null] as const
        }
      })
    )
    return Object.fromEntries(entries) as Partial<Record<ProviderId, ProviderUsageSummary | null>>
  }

  const broadcastFirstLaunchStateToRemote = (): void => {
    void (async () => {
      if (!deps.hasRemoteBroadcaster()) return
      const generatedAt = new Date().toISOString()
      const [providers, usage] = await Promise.all([
        buildFirstLaunchProviderContracts(),
        buildFirstLaunchProviderUsage()
      ])
      deps.broadcastFirstLaunchState({
        state: buildRemoteFirstLaunchState({
          generatedAt,
          providers,
          usage,
          workspace: buildFirstLaunchWorkspaceSummary(),
          providerSetup: deps.getPluginActivationSnapshot?.().providerSetup ?? []
        })
      })
    })().catch((err) => {
      console.error('[remote] first-launch state broadcast failed:', err)
    })
  }

  deps.registerRemoteFirstLaunchStateTrigger(broadcastFirstLaunchStateToRemote)
  setTimeout(() => broadcastFirstLaunchStateToRemote(), 8_000).unref?.()
  setInterval(() => broadcastFirstLaunchStateToRemote(), 10 * 60 * 1000).unref?.()

  // 4s put this squarely inside launch: on a cold per-file cache this is not a
  // cache read but a full multi-GB provider log walk, and it raced window
  // creation for the main process. index.ts holds its own prewarm until after
  // first paint; this rollup broadcast has to clear launch too or it just
  // re-opens the same door. Both funnel into one in-flight scan, so whichever
  // fires first does the work and the other joins it.
  installDailyUsageRollupPipeline(deps)

  setTimeout(() => {
    void deps.getExternalUsageCached().then(() => broadcastUsageRollupToRemote())
  }, 45_000).unref?.()
  setInterval(
    () => {
      // Bounded, NON-forced refresh: rescan only when the cache is older than
      // 90 minutes, so every 2h tick refreshes (same ≤2h freshness as before)
      // but through the incremental per-file cache. The old maxAgeMs:0 forced
      // a full multi-GB reparse AND reset the Cursor incremental cache every
      // 2h, forever, even with no remote device paired.
      void deps
        .getExternalUsageCached({ maxAgeMs: 90 * 60 * 1000 })
        .then(() => broadcastUsageRollupToRemote())
    },
    2 * 60 * 60 * 1000
  ).unref?.()
}
