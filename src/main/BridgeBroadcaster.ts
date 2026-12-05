import { randomUUID } from 'node:crypto'
import type { ChatRecord, ChatRun, ProviderId, WorkspaceRecord } from './store/types'
import { normalizeThreadTitle } from '../shared/threadTitles'
import type { BannerTemplateMessage } from '../shared/bannerTemplate'
import type { AllowlistDecision, PrepareStartTurnEvaluation } from './RemoteWorkspaceAllowlist'
import {
  capabilitiesForRemoteWorkspaceEntry,
  GLOBAL_REMOTE_SCOPE
} from './RemoteWorkspaceAllowlist'
import type { RemoteProjectionEnvelope, RemoteTaskCapabilities, RemoteTaskStatus } from './RemoteTaskProjection'
import {
  deriveRemoteTaskStatusForChat,
  latestChatRun,
  projectChatKind,
  projectGithubMergePrCapability
} from './RemoteTaskProjection'

const DEFAULT_REMOTE_PROJECTION_SNAPSHOT_MAX_BYTES = 700_000
const DEFAULT_REMOTE_PROJECTION_ENVELOPE_MAX_BYTES = 700_000

/**
 * BridgeBroadcaster — pushes workspace + thread summaries from the
 * Electron main process to the TaskWraithBridge daemon over JSON-RPC,
 * which then forwards them to paired iOS companion clients.
 *
 * Why this exists
 * ---------------
 * The iOS companion previously had nothing to render: the daemon
 * forwarded raw run events (`bridge.runEvent`) and pairing acks, but
 * never told iOS *which workspaces exist* or *which chats are open*.
 * Without that data the companion shows empty states on first connect
 * and stays empty until a desktop user happens to start a run.
 *
 * This class fills that gap. It owns four notifications — list+update
 * for both workspaces and threads — and a `broadcastSnapshot()` helper
 * the main process calls when the daemon reports a new iOS subscriber.
 * Each notification carries a minimal, version-tolerant summary
 * (additive fields only — older clients silently drop unknown keys).
 *
 * Coordination
 * ------------
 * The daemon-side handler for these methods + the iOS-side consumer
 * land in parallel commits. Until both land this side is a no-op:
 * the daemon receives the notifications and routes them to zero
 * subscribers. Adding the broadcaster early lets the other two slices
 * land independently and verify the wire shape in isolation.
 *
 * Throttling
 * ----------
 * Run events fire fast (often several per second during an active
 * run). Without throttling we'd re-send the entire workspace+thread
 * lists on every single message. The broadcaster coalesces calls per
 * method name within a configurable window (default 1s). Single
 * `broadcastWorkspaceUpdated(id)` / `broadcastThreadUpdated(id)` calls
 * each have their own throttle slot so two updates for different
 * chats in the same tick both fire — only redundant calls for the
 * *same* method+id collapse.
 */

/** Minimal projection of `WorkspaceRecord` for iOS rendering. */
export interface WorkspaceSummary {
  workspaceId: string
  displayName: string
  path: string
  chatCount: number
  runningChatCount: number
  /** ISO8601. Omitted when AppStore has no timestamp for the row. */
  lastActivityAt?: string
  pinned?: boolean
  /** Whether paired iOS companions currently have a live outer workspace grant.
   * Ungranted registered workspaces are still projected so iOS can request the
   * first-thread grant without learning any of their chat contents. */
  remoteAccessGranted?: boolean
  remoteAccessMode?: 'read-only' | 'read-write'
  capabilities?: RemoteTaskCapabilities
}

export type ThreadSummaryStatus = 'idle' | 'running' | 'failed' | 'success'

/** Minimal projection of `ChatRecord` for iOS rendering. */
export interface ThreadSummary {
  chatId: string
  title: string
  /** Null for global (non-workspace) chats. */
  workspaceId: string | null
  provider: ProviderId
  /** Solo vs Ensemble classification — mirrors desktop `chatKind`. */
  chatKind: 'single' | 'ensemble'
  status: ThreadSummaryStatus
  /** ISO8601. Omitted when AppStore has no timestamp. */
  lastMessageAt?: string
  parentChatId?: string
  pinned?: boolean
  runId?: string
  runStartedAt?: string
}

/** Status and latest-run facts the thread-catalogue decoder distils from a
 * chat's full canonical record (`ChatListItem.cataloguePresentation`). The
 * shape is mirrored structurally so this module carries no dependency on the
 * catalogue's own type surface. */
export interface CatalogueRunPresentation {
  status: RemoteTaskStatus
  runId?: string
  startedAt?: string
  runningRunCount: number
}

/** One chat as the inventory sees it: a full record, or a chat-list row. A
 * list row has no run array; a catalogue row carries the decoder's
 * presentation instead, and a legacy index row keeps only `lastRun`. */
export type ChatInventoryRow = ChatRecord & {
  summaryOnly?: true
  cataloguePresentation?: CatalogueRunPresentation
  lastRun?: ChatRun
}

/** Narrowed view of `AppStore` the broadcaster needs. Using an
 * interface instead of `typeof AppStore` lets tests pass an in-memory
 * fixture without mocking the electron module.
 *
 * The port is metadata-only by construction: inventory comes from the
 * bounded chat-list projection (`AppStore.getChatList`), never from the
 * full-history `getChats()`, which parses the whole profile — and the list
 * broadcasts fire on every inventory tick. Full records are read one at a
 * time through `getChat`, for per-thread updates only. */
export interface BridgeBroadcasterAppStore {
  getWorkspaces(): WorkspaceRecord[]
  getChatList(workspaceId?: string): ChatInventoryRow[]
  getChat(chatId: string): ChatRecord | null
}

export interface BridgeBroadcasterDaemon {
  notify(method: string, params?: unknown): void
}

export interface BridgeBroadcasterAllowlist {
  evaluate(check: PrepareStartTurnEvaluation): AllowlistDecision
}

export interface BridgeBroadcasterProjectionSource {
  listRemoteProjectionEnvelopes(): RemoteProjectionEnvelope[]
}

export interface BridgeBroadcasterOptions {
  daemon: BridgeBroadcasterDaemon
  appStore: BridgeBroadcasterAppStore
  allowlist?: BridgeBroadcasterAllowlist
  projectionSource?: BridgeBroadcasterProjectionSource
  log?: (line: string) => void
  /** Throttle: at most one broadcast per method-name within this window.
   * Per-id updates throttle separately (method + ":" + id). Default 1000ms. */
  throttleMs?: number
  /** Throttle window for full remote projection snapshots. Defaults to
   * `throttleMs`; callers may return a longer window while runs are streaming. */
  remoteProjectionSnapshotThrottleMs?: number | (() => number)
  /** Injectable clock for deterministic tests. Defaults to `Date.now`. */
  now?: () => number
  /**
   * Resolver for legacy chat workspace ids (see WorkspaceIdentity.ts):
   * chat records may carry display-name ids ("Test 3") instead of the
   * workspace uuid. When provided, every chat read is canonicalized
   * before visibility checks / counts / summaries — otherwise those
   * chats silently vanish from allowlisted workspaces. Returns null
   * when unresolvable (the chat keeps its raw id and stays invisible).
   */
  canonicalChatWorkspaceId?: (workspaceId: string | null | undefined) => string | null
  /**
   * Maximum UTF-8 JSON bytes for one bulk remote projection snapshot.
   * Larger snapshots are fanned out as single projection envelopes so
   * mobile clients still hydrate when the full workspace projection is
   * near the relay frame budget.
   */
  remoteProjectionSnapshotMaxBytes?: number
  /** Maximum UTF-8 JSON bytes for one single-envelope remote projection. */
  remoteProjectionEnvelopeMaxBytes?: number
  /** Injectable batch id factory for deterministic oversized-snapshot tests. */
  snapshotBatchIdFactory?: () => string
  /**
   * Host merge callbacks. Bound from index.ts with the same assignment
   * pattern as `injectedCreateSubThreadFn` — live functions, never a hardcoded
   * true. Workspace-summary projection reads these; absence fail-closes the bit.
   */
  githubMergePrFn?: unknown
  requestGithubMergePrApprovalFn?: unknown
}

interface RemoteProjectionSnapshotBatchParams {
  envelope: RemoteProjectionEnvelope
  snapshotBatchId: string
  snapshotIndex: number
  snapshotCount: number
}

export interface ProviderModelOption {
  id: string
  connectionLabel?: string
  label: string
  isDefault?: boolean
  disabled?: boolean
  disabledReason?: string
  supportedReasoningEfforts?: Array<{
    reasoningEffort: string
    description?: string
    disabled?: boolean
    disabledReason?: string
  }>
  defaultReasoningEffort?: string | null
  contextWindow?: number
}

/** Per-provider model catalogs — drives the remote client's hierarchical
 * provider→model picker. Assembled by the caller (live CLI/daemon queries
 * + static fallbacks); the broadcaster only ships it. */
export interface ProviderModelsMessage {
  providers: Array<{ provider: string; models: ProviderModelOption[] }>
}

export const BRIDGE_BROADCAST_METHODS = {
  providerModels: 'bridge.broadcastProviderModels',
  workspaceList: 'bridge.broadcastWorkspaceList',
  threadList: 'bridge.broadcastThreadList',
  workspaceUpdated: 'bridge.broadcastWorkspaceUpdated',
  threadUpdated: 'bridge.broadcastThreadUpdated',
  remoteProjection: 'bridge.broadcastRemoteProjection',
  remoteProjectionSnapshot: 'bridge.broadcastRemoteProjectionSnapshot',
  usageRollup: 'bridge.broadcastUsageRollup',
  modelUsage: 'bridge.broadcastModelUsage',
  welcomeDashboard: 'bridge.broadcastWelcomeDashboard',
  firstLaunchState: 'bridge.broadcastFirstLaunchState',
  bannerTemplate: 'bridge.broadcastBannerTemplate'
} as const

/** Convert a `WorkspaceRecord` plus the chats living inside it to the
 * minimal summary shape. Pure — exported separately so tests don't
 * need to instantiate the broadcaster to verify the projection. */
export function workspaceRecordToSummary(
  workspace: WorkspaceRecord,
  chats: ChatInventoryRow[],
  capabilities?: RemoteTaskCapabilities,
  remoteAccessGranted?: boolean,
  remoteAccessMode?: 'read-only' | 'read-write'
): WorkspaceSummary {
  const isConsentStub = remoteAccessGranted === false
  const scopedChats = chats.filter((chat) => chat.workspaceId === workspace.id)
  const runningChatCount = scopedChats.filter(isChatRunning).length
  // `lastOpenedAt` is the closest proxy AppStore exposes to "last
  // activity in this workspace". `updatedAt` on chats also moves but
  // is per-chat; the workspace row's own number wins for display.
  const lastActivityAt = msToIsoOrUndefined(workspace.lastOpenedAt)
  const summary: WorkspaceSummary = {
    workspaceId: workspace.id,
    displayName: workspace.displayName || (isConsentStub ? 'Workspace' : workspace.path),
    // An authenticated pairing may learn that a registered workspace exists so
    // it can ask for consent, but host-local paths remain behind the grant.
    path: isConsentStub ? '' : workspace.path,
    chatCount: scopedChats.length,
    runningChatCount
  }
  if (!isConsentStub) summary.pinned = Boolean(workspace.pinned)
  if (capabilities !== undefined) {
    summary.capabilities = capabilities
  }
  if (remoteAccessGranted !== undefined) {
    summary.remoteAccessGranted = remoteAccessGranted
  }
  if (remoteAccessMode !== undefined) {
    summary.remoteAccessMode = remoteAccessMode
  }
  if (!isConsentStub && lastActivityAt !== undefined) {
    summary.lastActivityAt = lastActivityAt
  }
  return summary
}

/** Convert a `ChatRecord` to the iOS-facing summary. Defaults
 * (`provider: 'gemini'` when missing, `status: 'idle'` when no runs)
 * mirror the desktop sidebar's behavior for legacy records. */
export function chatRecordToSummary(chat: ChatInventoryRow): ThreadSummary {
  // A catalogue row carries `provider: ''` for a record that never had one.
  const provider: ProviderId = chat.provider || 'gemini'
  const run = threadRunFacts(chat)
  const lastMessageAt = msToIsoOrUndefined(chat.updatedAt)
  // `scope: 'global'` is the canonical signal but for the iOS contract
  // we collapse "no workspace id" → null regardless, which catches both
  // explicit global chats and any legacy record missing `workspaceId`.
  const workspaceId = chat.workspaceId && chat.workspaceId.length > 0 ? chat.workspaceId : null
  const summary: ThreadSummary = {
    chatId: chat.appChatId,
    title: normalizeThreadTitle(chat.title, 'Untitled chat'),
    workspaceId,
    provider,
    chatKind: projectChatKind(chat),
    status: run.status,
    pinned: Boolean(chat.pinned)
  }
  if (chat.parentChatId) {
    summary.parentChatId = chat.parentChatId
  }
  if (run.runId !== undefined) {
    summary.runId = run.runId
    if (run.runStartedAt !== undefined) {
      summary.runStartedAt = run.runStartedAt
    }
  }
  if (lastMessageAt !== undefined) {
    summary.lastMessageAt = lastMessageAt
  }
  return summary
}

/** The run-derived half of a summary: status plus the run to surface while running. */
interface ThreadRunFacts {
  status: ThreadSummaryStatus
  runId?: string
  runStartedAt?: string
}

/**
 * Catalogue rows arrive with `runs: []`; the decoder already applied the
 * status and latest-run rules below to the full canonical record and left the
 * answer in `cataloguePresentation`, which is therefore authoritative for them.
 * Full records derive from `runs` exactly as before. A legacy chat-list row
 * carries neither, so its `lastRun` stands in for the run array.
 */
function threadRunFacts(chat: ChatInventoryRow): ThreadRunFacts {
  const presentation = chat.cataloguePresentation
  if (presentation) {
    const status = threadSummaryStatusFromRemoteTaskStatus(presentation.status)
    if (status !== 'running' || !presentation.runId) return { status }
    return withRunStart({ status, runId: presentation.runId }, presentation.startedAt)
  }
  const record = withInventoryRuns(chat)
  const status = deriveThreadStatus(record)
  const runningRun =
    status === 'running' ? (latestRunningRun(record) ?? latestChatRun(record)) : undefined
  if (!runningRun?.runId) return { status }
  return withRunStart({ status, runId: runningRun.runId }, runningRun.startedAt)
}

function withRunStart(facts: ThreadRunFacts, startedAt: string | undefined): ThreadRunFacts {
  const runStartedAt = isoOrUndefined(startedAt)
  return runStartedAt === undefined ? facts : { ...facts, runStartedAt }
}

/** A chat-list row without a presentation knows only its `lastRun`. */
function withInventoryRuns(chat: ChatInventoryRow): ChatRecord {
  if ((chat.runs ?? []).length > 0 || !chat.lastRun) return chat
  return { ...chat, runs: [chat.lastRun] }
}

/** Mirrors `deriveRemoteTaskStatusForChat` / task-card projection so thread-list
 * summaries and fallback cards agree with authoritative remote task cards. */
function deriveThreadStatus(chat: ChatRecord): ThreadSummaryStatus {
  return threadSummaryStatusFromRemoteTaskStatus(deriveRemoteTaskStatusForChat(chat))
}

function threadSummaryStatusFromRemoteTaskStatus(status: RemoteTaskStatus): ThreadSummaryStatus {
  switch (status) {
    case 'running':
    case 'queued':
    case 'awaitingApproval':
    case 'awaitingQuestion':
      return 'running'
    case 'failed':
    case 'cancelled':
      return 'failed'
    case 'success':
      return 'success'
    default:
      return 'idle'
  }
}

function isChatRunning(chat: ChatInventoryRow): boolean {
  return threadRunFacts(chat).status === 'running'
}

function latestRunningRun(chat: ChatRecord): ChatRecord['runs'][number] | undefined {
  return (chat.runs ?? [])
    .filter((run) => run.status === 'running')
    .slice()
    .sort((a, b) => {
      const aTime = Date.parse(a.startedAt || '') || 0
      const bTime = Date.parse(b.startedAt || '') || 0
      return bTime - aTime
    })[0]
}

function isoOrUndefined(value: string | undefined): string | undefined {
  if (!value) return undefined
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp) || timestamp <= 0) return undefined
  return new Date(timestamp).toISOString()
}

function msToIsoOrUndefined(ms: number | undefined): string | undefined {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return undefined
  try {
    return new Date(ms).toISOString()
  } catch {
    return undefined
  }
}

export class BridgeBroadcaster {
  private readonly daemon: BridgeBroadcasterDaemon
  private readonly appStore: BridgeBroadcasterAppStore
  private readonly allowlist?: BridgeBroadcasterAllowlist
  private readonly projectionSource?: BridgeBroadcasterProjectionSource
  private readonly log?: (line: string) => void
  private readonly throttleMs: number
  private readonly remoteProjectionSnapshotThrottleMs: number | (() => number)
  private readonly now: () => number
  private readonly remoteProjectionSnapshotMaxBytes: number
  private readonly remoteProjectionEnvelopeMaxBytes: number
  private readonly snapshotBatchIdFactory: () => string
  private readonly canonicalChatWorkspaceId?: (
    workspaceId: string | null | undefined
  ) => string | null
  /** Live host merge callback. Assigned after construction; not a capability grant. */
  githubMergePrFn: unknown
  /** Live host-approval callback for merge. Assigned after construction. */
  requestGithubMergePrApprovalFn: unknown
  /** Per-throttle-key timestamp of the last successful emit. List
   * methods key on the bare method name; updated methods key on
   * `method:id` so two different chats can update in the same tick. */
  private readonly lastEmitMs = new Map<string, number>()
  private remoteProjectionSnapshotTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: BridgeBroadcasterOptions) {
    this.daemon = options.daemon
    this.appStore = options.appStore
    this.allowlist = options.allowlist
    this.projectionSource = options.projectionSource
    this.log = options.log
    this.throttleMs = options.throttleMs ?? 1000
    this.remoteProjectionSnapshotThrottleMs =
      options.remoteProjectionSnapshotThrottleMs ?? this.throttleMs
    this.now = options.now ?? Date.now
    this.remoteProjectionSnapshotMaxBytes =
      options.remoteProjectionSnapshotMaxBytes ?? DEFAULT_REMOTE_PROJECTION_SNAPSHOT_MAX_BYTES
    this.remoteProjectionEnvelopeMaxBytes =
      options.remoteProjectionEnvelopeMaxBytes ?? DEFAULT_REMOTE_PROJECTION_ENVELOPE_MAX_BYTES
    this.snapshotBatchIdFactory = options.snapshotBatchIdFactory ?? (() => randomUUID())
    this.canonicalChatWorkspaceId = options.canonicalChatWorkspaceId
    this.githubMergePrFn = options.githubMergePrFn
    this.requestGithubMergePrApprovalFn = options.requestGithubMergePrApprovalFn
  }

  private canonicalizeChat<T extends ChatRecord>(chat: T): T {
    const resolve = this.canonicalChatWorkspaceId
    if (!resolve || !chat.workspaceId) return chat
    const canonical = resolve(chat.workspaceId)
    if (!canonical || canonical === chat.workspaceId) return chat
    return { ...chat, workspaceId: canonical }
  }

  private canonicalizeChats<T extends ChatRecord>(chats: T[]): T[] {
    if (!this.canonicalChatWorkspaceId) return chats
    return chats.map((chat) => this.canonicalizeChat(chat))
  }

  /** Per-provider quota windows for the remote Usage tab (Model Usage
   * sidebar parity). Bounded at source — a few KB, well under the relay
   * frame cap. */
  broadcastModelUsage(message: Record<string, unknown>): void {
    const method = BRIDGE_BROADCAST_METHODS.modelUsage
    if (!this.shouldEmit(method)) return
    this.sendNotify(method, message)
  }

  /** Token totals for the remote heatmap chips (24h/7d/90d, per provider). */
  broadcastUsageRollup(message: Record<string, unknown>): void {
    const method = BRIDGE_BROADCAST_METHODS.usageRollup
    if (!this.shouldEmit(method)) return
    this.sendNotify(method, message)
  }

  /** The Electron welcome stats dashboard, projected for paired devices
   * (see RemoteWelcomeDashboard / Swift WelcomeDashboard). */
  broadcastWelcomeDashboard(message: Record<string, unknown>): void {
    const method = BRIDGE_BROADCAST_METHODS.welcomeDashboard
    if (!this.shouldEmit(method)) return
    this.sendNotify(method, message)
  }

  /** Redacted first-launch orientation state for paired iOS clients. */
  broadcastFirstLaunchState(message: Record<string, unknown>): void {
    const method = BRIDGE_BROADCAST_METHODS.firstLaunchState
    if (!this.shouldEmit(method)) return
    this.sendNotify(method, message)
  }

  /** Ship the user's notification banner template to paired devices.
   *
   * DELIBERATELY NOT THROTTLED. `shouldEmit` DROPS rather than coalesces, and
   * this is a rare, user-initiated, last-write-wins config push with no retry
   * behind it — a throttled save would leave the phone rendering a stale
   * template indefinitely with nothing to correct it. The other broadcasters are
   * high-frequency projections where dropping one is harmless because another
   * follows; this one has no follow-up.
   *
   * The payload is the template ONLY — never user content. Mirrors the Swift
   * `TWBannerTemplate`; the phone re-validates and falls back to its own default
   * on any mismatch, so a version skew degrades wording rather than breaking. */
  broadcastBannerTemplate(message: BannerTemplateMessage): void {
    this.sendNotify(BRIDGE_BROADCAST_METHODS.bannerTemplate, message)
  }

  /** Ship the per-provider model catalogs (see ProviderModelsMessage).
   *
   * Deliberately unthrottled: credential/discovery transitions can emit an
   * empty pending catalog followed immediately by the completed one. The
   * generic throttle drops rather than coalesces, which would strand iOS on
   * the empty generation with no guaranteed retry. */
  broadcastProviderModels(message: ProviderModelsMessage): void {
    this.sendNotify(BRIDGE_BROADCAST_METHODS.providerModels, message)
  }

  /** Build a current snapshot from AppStore + emit
   * `bridge.broadcastWorkspaceList`. */
  broadcastWorkspaceList(): void {
    const method = BRIDGE_BROADCAST_METHODS.workspaceList
    // shouldEmit STAMPS lastEmitMs first (throttle) — then build; a build that
    // returns null on a load failure leaves the stamp in place, preserving the
    // throttle-stamped-even-on-load-failure behavior.
    if (!this.shouldEmit(method)) return
    const params = this.buildWorkspaceListParams()
    if (!params) return
    this.sendNotify(method, params)
  }

  /** Build a current snapshot from AppStore + emit
   * `bridge.broadcastThreadList`. */
  broadcastThreadList(): void {
    const method = BRIDGE_BROADCAST_METHODS.threadList
    if (!this.shouldEmit(method)) return
    const params = this.buildThreadListParams()
    if (!params) return
    this.sendNotify(method, params)
  }

  /** Pure builder for the workspace-list broadcast payload. Returns null on a
   * load failure (the caller already stamped the throttle). Shared by the
   * throttled broadcast and the targeted `emitSnapshotTo` resync. */
  private buildWorkspaceListParams(): { workspaces: WorkspaceSummary[] } | null {
    const method = BRIDGE_BROADCAST_METHODS.workspaceList
    let chats: ChatInventoryRow[]
    let workspaces: WorkspaceRecord[]
    try {
      workspaces = this.appStore.getWorkspaces()
      chats = this.canonicalizeChats(this.appStore.getChatList())
    } catch (err) {
      this.logErr(`failed to load workspaces/chats for ${method}`, err)
      return null
    }
    const visibleWorkspaceIds = new Set(
      workspaces.filter((workspace) => this.isWorkspaceVisible(workspace.id)).map((ws) => ws.id)
    )
    const visibleChats = this.visibleChats(chats, visibleWorkspaceIds)
    const summaries = workspaces.map((ws) => this.workspaceRecordToSummary(ws, visibleChats))
    return { workspaces: summaries }
  }

  /** Pure builder for the thread-list broadcast payload. Returns null on load
   * failure. Shared by the throttled broadcast and `emitSnapshotTo`. */
  private buildThreadListParams(): { threads: ReturnType<typeof chatRecordToSummary>[] } | null {
    const method = BRIDGE_BROADCAST_METHODS.threadList
    let chats: ChatInventoryRow[]
    try {
      chats = this.canonicalizeChats(this.appStore.getChatList())
    } catch (err) {
      this.logErr(`failed to load chats for ${method}`, err)
      return null
    }
    const visibleWorkspaceIds = this.visibleWorkspaceIdsFromChats(chats)
    const threads = this.visibleChats(chats, visibleWorkspaceIds).map(chatRecordToSummary)
    return { threads }
  }

  /** Emit `bridge.broadcastWorkspaceUpdated` for a single workspace.
   * Silently no-ops when the workspace isn't found (it may have just
   * been deleted — the deletion path triggers a list broadcast). */
  broadcastWorkspaceUpdated(workspaceId: string): void {
    const method = BRIDGE_BROADCAST_METHODS.workspaceUpdated
    const throttleKey = `${method}:${workspaceId}`
    if (!this.shouldEmit(throttleKey)) return
    let workspaces: WorkspaceRecord[]
    let chats: ChatInventoryRow[]
    try {
      workspaces = this.appStore.getWorkspaces()
      chats = this.canonicalizeChats(this.appStore.getChatList())
    } catch (err) {
      this.logErr(`failed to load workspace ${workspaceId} for ${method}`, err)
      return
    }
    const workspace = workspaces.find((w) => w.id === workspaceId)
    if (!workspace) {
      this.log?.(`[BridgeBroadcaster] ${method} skipped — workspace ${workspaceId} not found`)
      return
    }
    const visibleWorkspaceIds = new Set(
      workspaces.filter((entry) => this.isWorkspaceVisible(entry.id)).map((entry) => entry.id)
    )
    const summary = this.workspaceRecordToSummary(
      workspace,
      this.visibleChats(chats, visibleWorkspaceIds)
    )
    this.sendNotify(method, { workspace: summary })
  }

  /** Emit `bridge.broadcastThreadUpdated` for a single chat. */
  broadcastThreadUpdated(chatId: string): void {
    const method = BRIDGE_BROADCAST_METHODS.threadUpdated
    const throttleKey = `${method}:${chatId}`
    if (!this.shouldEmit(throttleKey)) return
    let chat: ChatRecord | null
    try {
      chat = this.appStore.getChat(chatId)
    } catch (err) {
      this.logErr(`failed to load chat ${chatId} for ${method}`, err)
      return
    }
    if (!chat) {
      this.log?.(`[BridgeBroadcaster] ${method} skipped — chat ${chatId} not found`)
      return
    }
    chat = this.canonicalizeChat(chat)
    if (!this.isChatVisible(chat)) {
      this.log?.(`[BridgeBroadcaster] ${method} skipped — chat ${chatId} not allowed`)
      return
    }
    const summary = chatRecordToSummary(chat)
    this.sendNotify(method, { thread: summary })
  }

  /** Emit one Mac-authored remote projection envelope. This is used for
   * low-latency question/approval card changes without requiring the
   * daemon to infer state from raw run events. */
  broadcastRemoteProjection(envelope: RemoteProjectionEnvelope): boolean {
    const method = BRIDGE_BROADCAST_METHODS.remoteProjection
    const params = { envelope }
    const bytes = Buffer.byteLength(JSON.stringify(params), 'utf8')
    if (bytes > this.remoteProjectionEnvelopeMaxBytes) {
      this.log?.(
        `[BridgeBroadcaster] ${method} ${bytes}B exceeds ${this.remoteProjectionEnvelopeMaxBytes}B; skipped ${envelope.kind} envelope ${envelope.envelopeId}`
      )
      return false
    }
    this.sendNotify(method, params)
    return true
  }

  /** Emit a current set of remote projection envelopes. Called on
   * subscribe so a new iOS client receives task-feed/question state
   * immediately, and by main-process hooks after task-affecting
   * mutations. */
  broadcastRemoteProjectionSnapshot(): void {
    const method = BRIDGE_BROADCAST_METHODS.remoteProjectionSnapshot
    if (!this.projectionSource) return
    const remaining = this.remoteProjectionSnapshotThrottleRemaining(method)
    if (remaining > 0) {
      this.scheduleRemoteProjectionSnapshotTrailing(method, remaining)
      return
    }
    this.lastEmitMs.set(method, this.now())
    this.sendRemoteProjectionSnapshot(method)
  }

  private sendRemoteProjectionSnapshot(method: string): void {
    const built = this.buildRemoteProjectionSnapshotParams()
    if (!built) return
    const params = { projections: built.projections }
    const maxBytes = this.remoteProjectionSnapshotMaxBytes
    const bytes = Buffer.byteLength(JSON.stringify(params), 'utf8')
    if (bytes <= maxBytes) {
      this.sendNotify(method, params)
      return
    }

    const batch = this.buildRemoteProjectionSnapshotBatch(built.projections)
    this.log?.(
      `[BridgeBroadcaster] ${method} ${bytes}B exceeds ${maxBytes}B; sending ${batch.length} single projection envelopes`
    )
    for (const batchParams of batch) {
      this.sendNotify(BRIDGE_BROADCAST_METHODS.remoteProjection, batchParams)
    }
  }

  /** Build ordered single-envelope frames for an oversized full snapshot.
   * Filtering happens before indices/count are assigned so every emitted frame
   * describes only envelopes that pass the existing per-envelope budget. */
  private buildRemoteProjectionSnapshotBatch(
    projections: RemoteProjectionEnvelope[]
  ): RemoteProjectionSnapshotBatchParams[] {
    if (projections.length === 0) return []
    const snapshotBatchId = this.snapshotBatchIdFactory()
    // Use the original length/index as a conservative metadata-size probe.
    // Filtering can only reduce their digit counts, so every final frame stays
    // under the same per-envelope wire budget after indices are compacted.
    const sendable = projections.filter((envelope) => {
      const params: RemoteProjectionSnapshotBatchParams = {
        envelope,
        snapshotBatchId,
        snapshotIndex: projections.length - 1,
        snapshotCount: projections.length
      }
      const bytes = Buffer.byteLength(JSON.stringify(params), 'utf8')
      if (bytes <= this.remoteProjectionEnvelopeMaxBytes) return true
      this.log?.(
        `[BridgeBroadcaster] ${BRIDGE_BROADCAST_METHODS.remoteProjection} ${bytes}B exceeds ${this.remoteProjectionEnvelopeMaxBytes}B; skipped ${envelope.kind} envelope ${envelope.envelopeId}`
      )
      return false
    })
    if (sendable.length === 0) return []

    const snapshotCount = sendable.length
    return sendable.map((envelope, snapshotIndex) => ({
      envelope,
      snapshotBatchId,
      snapshotIndex,
      snapshotCount
    }))
  }

  /** Pure builder for the remote-projection-snapshot payload. Returns null
   * when no projection source is wired or the load fails. Does NOT touch the
   * throttle (the throttled entry `broadcastRemoteProjectionSnapshot` owns
   * that). Shared by the throttled broadcast and `emitSnapshotTo`. */
  private buildRemoteProjectionSnapshotParams(): { projections: RemoteProjectionEnvelope[] } | null {
    const projectionSource = this.projectionSource
    if (!projectionSource) return null
    let projections: RemoteProjectionEnvelope[]
    try {
      projections = projectionSource.listRemoteProjectionEnvelopes()
    } catch (err) {
      this.logErr(
        `failed to load remote projections for ${BRIDGE_BROADCAST_METHODS.remoteProjectionSnapshot}`,
        err
      )
      return null
    }
    return { projections }
  }

  /** Fire both full-list broadcasts. Called when a new iOS client
   * subscribes (so it sees the current world rather than waiting for
   * the next mutation). */
  broadcastSnapshot(): void {
    this.resetThrottle()
    this.broadcastWorkspaceList()
    this.broadcastThreadList()
    this.broadcastRemoteProjectionSnapshot()
  }

  /** Targeted, un-throttled full-projection re-push to a SINGLE device sink.
   * Reuses the same visibility-filtered builders as the periodic broadcasts,
   * but never touches the shared throttle (`lastEmitMs`), never calls
   * `resetThrottle`, and never hits `this.daemon` — the sink targets exactly
   * one device's session. Used by the client-initiated `fullProjectionResync`
   * (Slice 1) and the replay-gap resync (Slice 7). Snapshots are idempotent by
   * envelopeId, so a redundant push is harmless. Returns the number of frames
   * sent. */
  emitSnapshotTo(sink: (method: string, params: unknown) => void): { sentEnvelopes: number } {
    let sentEnvelopes = 0
    const workspaceParams = this.buildWorkspaceListParams()
    if (workspaceParams) {
      sink(BRIDGE_BROADCAST_METHODS.workspaceList, workspaceParams)
      sentEnvelopes += 1
    }
    const threadParams = this.buildThreadListParams()
    if (threadParams) {
      sink(BRIDGE_BROADCAST_METHODS.threadList, threadParams)
      sentEnvelopes += 1
    }
    const projectionBuilt = this.buildRemoteProjectionSnapshotParams()
    if (projectionBuilt) {
      const method = BRIDGE_BROADCAST_METHODS.remoteProjectionSnapshot
      const params = { projections: projectionBuilt.projections }
      const bytes = Buffer.byteLength(JSON.stringify(params), 'utf8')
      if (bytes <= this.remoteProjectionSnapshotMaxBytes) {
        sink(method, params)
        sentEnvelopes += 1
      } else {
        // Oversized: fan EACH envelope to the SINK (never the daemon).
        const remoteMethod = BRIDGE_BROADCAST_METHODS.remoteProjection
        for (const batchParams of this.buildRemoteProjectionSnapshotBatch(
          projectionBuilt.projections
        )) {
          sink(remoteMethod, batchParams)
          sentEnvelopes += 1
        }
      }
    }
    return { sentEnvelopes }
  }

  /** Reset throttle state. Useful for tests or when the daemon
   * reconnects and we want a fresh snapshot to land immediately. */
  resetThrottle(): void {
    this.lastEmitMs.clear()
    this.clearRemoteProjectionSnapshotTrailing()
  }

  private remoteProjectionSnapshotThrottleWindow(): number {
    const raw =
      typeof this.remoteProjectionSnapshotThrottleMs === 'function'
        ? this.remoteProjectionSnapshotThrottleMs()
        : this.remoteProjectionSnapshotThrottleMs
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : this.throttleMs
  }

  private remoteProjectionSnapshotThrottleRemaining(throttleKey: string): number {
    const last = this.lastEmitMs.get(throttleKey)
    if (last === undefined) return 0
    const now = this.now()
    const throttleMs = this.remoteProjectionSnapshotThrottleWindow()
    const elapsed = now - last
    if (elapsed >= throttleMs) return 0
    this.log?.(
      `[BridgeBroadcaster] throttled ${throttleKey} (${elapsed}ms < ${throttleMs}ms); scheduling trailing flush`
    )
    return throttleMs - elapsed
  }

  private scheduleRemoteProjectionSnapshotTrailing(method: string, delayMs: number): void {
    if (this.remoteProjectionSnapshotTimer) return
    this.remoteProjectionSnapshotTimer = setTimeout(() => {
      this.remoteProjectionSnapshotTimer = null
      if (!this.projectionSource) return
      this.lastEmitMs.set(method, this.now())
      this.sendRemoteProjectionSnapshot(method)
    }, Math.max(0, delayMs))
    this.remoteProjectionSnapshotTimer.unref?.()
  }

  private clearRemoteProjectionSnapshotTrailing(): void {
    if (!this.remoteProjectionSnapshotTimer) return
    clearTimeout(this.remoteProjectionSnapshotTimer)
    this.remoteProjectionSnapshotTimer = null
  }

  private shouldEmit(throttleKey: string): boolean {
    const last = this.lastEmitMs.get(throttleKey)
    const now = this.now()
    if (last !== undefined && now - last < this.throttleMs) {
      this.log?.(
        `[BridgeBroadcaster] throttled ${throttleKey} (${now - last}ms < ${this.throttleMs}ms)`
      )
      return false
    }
    this.lastEmitMs.set(throttleKey, now)
    return true
  }

  private visibleWorkspaceIdsFromChats(chats: ChatRecord[]): Set<string> {
    if (!this.allowlist) {
      return new Set(
        chats
          .map((chat) => chat.workspaceId)
          .filter((workspaceId): workspaceId is string => Boolean(workspaceId))
      )
    }
    return new Set(
      chats
        .map((chat) => chat.workspaceId)
        .filter((workspaceId): workspaceId is string => Boolean(workspaceId))
        .filter((workspaceId) => this.isWorkspaceVisible(workspaceId))
    )
  }

  private visibleChats<T extends ChatRecord>(chats: T[], visibleWorkspaceIds: Set<string>): T[] {
    if (!this.allowlist) return chats
    // T71 — scope-global chats (no workspaceId) pass through READ-ONLY when
    // the synthetic global scope is live (≥1 real workspace allowlisted).
    // The allowlist's virtual entry grants conversation capabilities only;
    // file, diff, and admin actions remain denied at the router.
    const globalVisible = this.isWorkspaceVisible(GLOBAL_REMOTE_SCOPE)
    return chats.filter((chat) =>
      chat.workspaceId && chat.workspaceId.length > 0
        ? visibleWorkspaceIds.has(chat.workspaceId)
        : globalVisible
    )
  }

  private isChatVisible(chat: ChatRecord): boolean {
    if (!this.allowlist) return true
    return chat.workspaceId && chat.workspaceId.length > 0
      ? this.isWorkspaceVisible(chat.workspaceId)
      : this.isWorkspaceVisible(GLOBAL_REMOTE_SCOPE)
  }

  private isWorkspaceVisible(workspaceId: string): boolean {
    return this.allowlist?.evaluate({ workspaceId }).allowed ?? true
  }

  private workspaceRecordToSummary(
    workspace: WorkspaceRecord,
    chats: ChatInventoryRow[]
  ): WorkspaceSummary {
    const decision = this.allowlist?.evaluate({ workspaceId: workspace.id })
    const granted = decision?.allowed ?? true
    return workspaceRecordToSummary(
      workspace,
      chats,
      this.remoteCapabilitiesForWorkspace(workspace.id),
      granted,
      decision?.allowed ? decision.entry.mode : undefined
    )
  }

  private remoteCapabilitiesForWorkspace(workspaceId: string): RemoteTaskCapabilities | undefined {
    if (!this.allowlist) return undefined
    const decision = this.allowlist.evaluate({ workspaceId, capability: 'monitor' })
    if (!decision.allowed) return undefined
    const capabilities = new Set(capabilitiesForRemoteWorkspaceEntry(decision.entry))
    return {
      monitor: capabilities.has('monitor'),
      approve: capabilities.has('approve'),
      answer: capabilities.has('answer'),
      cancel: capabilities.has('cancel'),
      startTurn: capabilities.has('startTurn'),
      diffReview: capabilities.has('diffReview'),
      steer: capabilities.has('steer'),
      fileBrowse: capabilities.has('fileBrowse'),
      fileRead: capabilities.has('fileRead'),
      fileWrite: capabilities.has('fileWrite'),
      externalPublish: capabilities.has('externalPublish'),
      pin: capabilities.has('pin'),
      yolo: capabilities.has('yolo'),
      githubMergePr: projectGithubMergePrCapability(
        this.githubMergePrFn,
        this.requestGithubMergePrApprovalFn,
        capabilities.has('externalPublish')
      )
    }
  }

  private sendNotify(method: string, params: unknown): void {
    try {
      this.daemon.notify(method, params)
    } catch (err) {
      // Best-effort delivery — a dead daemon shouldn't crash the host.
      // Roll back the throttle stamp so the next attempt isn't gated.
      const throttleKeys = Array.from(this.lastEmitMs.keys()).filter(
        (key) => key === method || key.startsWith(`${method}:`)
      )
      for (const key of throttleKeys) {
        this.lastEmitMs.delete(key)
      }
      this.logErr(`notify failed for ${method}`, err)
    }
  }

  private logErr(message: string, err: unknown): void {
    const detail = err instanceof Error ? err.message : String(err)
    this.log?.(`[BridgeBroadcaster] ${message}: ${detail}`)
  }
}
