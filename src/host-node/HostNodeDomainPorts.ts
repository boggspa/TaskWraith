import { CURSOR_RETIRED_MESSAGE } from '../shared/retiredProviders'
import type { HostCatalogueRunOrigin } from '../shared/threadCatalogueTypes'
/**
 * Standalone Node Host domain ports. No Electron/Bridge/desktop-store imports:
 * profile state, delivery, provider registry, inventory, and auth handoff are
 * all injected at composition time.
 */

import type {
  HostApprovalDecideDecision,
  HostAuthorityDecision,
  HostCommand,
  HostHealthProjection,
  HostQuestionAnswerDecision
} from '../shared/hostProtocol'
import {
  HOST_APPROVAL_DECIDE_DECISIONS,
  HOST_PROTOCOL_MAX_WARNING,
  HOST_QUESTION_ANSWER_DECISIONS,
  TASKWRAITH_DESKTOP_HOST_ACTOR
} from '../shared/hostProtocol'
import {
  decodeHostWorkspaceGitReadResult,
  HOST_WORKSPACE_GIT_RESULT_MAX_BYTES,
  type HostWorkspaceGitFileKind,
  type HostWorkspaceGitReadParams,
  type HostWorkspaceGitReadResult,
  type HostWorkspaceGitStatusFile
} from '../shared/hostProtocolTransport'
import type {
  HostHistorySinceRequest,
  HostHistorySinceResult,
  HostThreadHistoryPage,
  HostThreadHistoryRequest
} from '../shared/hostHistoryProtocol'
import type {
  HostProviderAuthFlowProjection,
  HostProviderAuthStatusProjection,
  HostProviderOffersProjection,
  HostProviderStatusProjection
} from '../shared/hostSetupProtocol'
import type { TaskWraithControlThreadOffers } from '../shared/taskWraithControlProtocol'
import { resolveTaskWraithProviderPresentation } from '../shared/taskWraithProviderPresentation'
import { projectHostProviderOfferCapabilities } from '../host-shared/HostProviderCatalog'
import { buildAgentWorkState, type AgentWorkGoalFacts } from '../host-shared/AgentWorkContract'
import { projectHostKimiSelection } from '../host-shared/kimi/HostKimiSelectionProjection'
import type { HostGitFileStatus } from '../host-shared/git/HostGitStatusParse'
import type { HostGitReadResult, HostGitReadService } from '../host-shared/git/HostGitReadService'
import { validateHostCommandArguments } from '../host-runtime/HostCommandArguments'
import { fingerprintHostCommand } from '../host-runtime/HostCommandFingerprint'
import { normalizeHostProviderRunPresentationText } from '../host-runtime/HostProviderRunPort'
import type { HostCommandExecutionResult } from '../host-runtime/HostCommandExecutionResult'
import {
  hostAuthorityCommandActorMatchesContext,
  isExactHostActorIdentity,
  type HostAuthorityCallContext
} from '../host-runtime/HostAuthority'
import { projectHostProfileDomainSnapshot } from '../host-runtime/HostProfileDomainProjection'
import {
  HostProfileDomainStore,
  type HostProfileThread
} from '../host-runtime/HostProfileDomainStore'
import {
  HostProfileRecordCommandExecutor,
  isHostProfileRecordMutationName
} from '../host-runtime/HostProfileRecordCommandExecutor'
import { HostSetupCommandExecutor } from '../host-runtime/HostSetupCommandExecutor'
import type { HostThreadWriteGate } from '../host-runtime/HostThreadWriteGate'
import type {
  HostPermissionConsentAuthorityPort,
  HostPermissionConsentEnvelope,
  HostPermissionConsentRequest
} from '../host-runtime/HostPermissionConsent'
import { HostFullAccessGrantRegistry } from '../host-runtime/HostPermissionConsent'
import type { HostRunEventTarget } from '../host-runtime/HostRunEventTarget'
import type { WorkSpanRecorder } from '../host-shared/perf/WorkSpanRecorder'
import {
  HostNodeInteractionRegistry,
  type HostNodeInteractionActor
} from './HostNodeInteractionRegistry'
import type { HostNodeProvider } from './HostNodeProvider'
import { HostNodeProviderRegistry } from './HostNodeProviderRegistry'
import type { HostNodeQueuedStartExecutionClaimStore } from './HostNodeQueuedStartExecutionClaimStore'
import { HostNodeProfileRunPort, type HostNodeRunEventSink } from './HostNodeProfileRunPort'
import { createHostNodeRunAdmission, type HostNodeRunAdmission } from './HostNodeRunAdmission'
import {
  createHostNodeQueuedStartLifecycle,
  type HostQueuedStartLifecycleOptions
} from './HostNodeQueuedStartLifecycle'

const LOCAL_CLIENT_CLASSES = new Set(['desktop', 'tui', 'test'])
const HOST_RESUME_FALLBACK_MAX_CHARS = 16_000

/**
 * M2 gate for the queued-start lifecycle. Default OFF.
 * Only the exact token `1` enables. Enabling is a harness decision.
 */
export const TASKWRAITH_HOST_QUEUED_START_ENV = 'TASKWRAITH_HOST_QUEUED_START'

export function isHostQueuedStartEnabled(
  env: NodeJS.ProcessEnv | NodeJS.Dict<string | undefined> = process.env
): boolean {
  return env[TASKWRAITH_HOST_QUEUED_START_ENV] === '1'
}

type HostQueuedStartLifecycle = ReturnType<typeof createHostNodeQueuedStartLifecycle>

function resolveQueuedStartLifecycle(
  options: HostNodeDomainPortsOptions
): HostQueuedStartLifecycle | null {
  const enabled = options.hostQueuedStartEnabled ?? isHostQueuedStartEnabled()
  if (!enabled) return null
  if (options.queuedStartLifecycle) return options.queuedStartLifecycle
  const factory = options.createQueuedStartLifecycle ?? createHostNodeQueuedStartLifecycle
  return factory({
    ...(options.executionClaimStore ? { executionClaimStore: options.executionClaimStore } : {}),
    ...(options.queuedStartOnStarting ? { onStarting: options.queuedStartOnStarting } : {}),
    ...(options.queuedStartOnStarted ? { onStarted: options.queuedStartOnStarted } : {})
  })
}

/**
 * Bounded grace for a provider run to durably persist its start. A single
 * microtask was not enough: providers that await session resume, auth, or
 * offer discovery before beginRun (Kimi's getOffers, ACP session config) had
 * healthy runs cancelled as run_not_started purely on event-loop timing.
 */
const HOST_PERSISTED_START_GRACE_MS = 2_000
const HOST_PERSISTED_START_POLL_MS = 5

/**
 * The default bound on each of shutdown()'s two waits, one after the other:
 * the queued dispatches, then the provider runs' completions. A wait that
 * runs out fails the shutdown. A production Host's lifetime-stop deadline is
 * summed from it (HOST_LIFETIME_STOP_DEADLINE_MS).
 */
export const HOST_NODE_DOMAIN_SHUTDOWN_TIMEOUT_MS = 30_000

/**
 * Build a bounded cold-session prompt for providers whose native session cannot
 * be resumed. The transcript is already Host-owned data; this fallback keeps a
 * follow-up useful without pretending that a new provider process has native
 * history. Only user/assistant/system messages are carried, never legacy tool
 * or error carriers.
 */
function buildResumeFallbackPrompt(
  thread: HostProfileThread,
  nextPrompt: string
): string | undefined {
  const messages = thread.messages.filter(
    (message) =>
      (message.role === 'user' ||
        message.role === 'assistant' ||
        // Run-bound system rows are Host notices ("Run failed · …", "Muse run
        // started."), not conversation; only free-standing system context rides.
        (message.role === 'system' && !message.runId)) &&
      message.content.trim().length > 0
  )
  if (messages.length === 0) return undefined

  const clean = (value: string): string =>
    // eslint-disable-next-line no-control-regex -- strips terminal control sequences
    value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim()
  const history = messages
    .slice(-32)
    .map(
      (message) => `${message.role === 'user' ? 'User' : message.role}: ${clean(message.content)}`
    )
    .join('\n\n')
  const prompt =
    'Continue the existing TaskWraith conversation using this bounded transcript context. ' +
    'Do not claim this is a new conversation.\n\n' +
    history +
    '\n\nNew user message:\n' +
    clean(nextPrompt)
  if (prompt.length <= HOST_RESUME_FALLBACK_MAX_CHARS) return prompt
  return `Continue the existing TaskWraith conversation.\n\n${prompt.slice(
    -HOST_RESUME_FALLBACK_MAX_CHARS + 44
  )}`
}

export interface HostNodeDomainPortsOptions {
  readonly hostRunOrigin?: HostCatalogueRunOrigin
  readonly runLocator?: { find(runId: string): Promise<{ chatId: string } | null> }
  /** Canonical profile directory used only for owner-bound large-record transfer artifacts. */
  readonly profilePath?: string
  readonly store: HostProfileDomainStore
  readonly events: HostNodeRunEventSink
  /** Live provider factories; the domain constructs one registry from them. */
  readonly providers: readonly HostNodeProvider[]
  /** Optional hardened read service; absence means workspace-git is not offered. */
  readonly gitReadService?: Pick<HostGitReadService, 'read'>
  readonly health: () => HostHealthProjection
  readonly now?: () => number
  /** Lease release must not proceed while a provider child may still be alive. */
  readonly shutdownTimeoutMs?: number
  /** Per-interaction timeout in milliseconds; pending cards reject after this. */
  readonly interactionTimeoutMs?: number
  /** Real reconciliation callback; the server plumbs its projector here. */
  readonly onProjectionDirty?: () => void
  /** Required for standalone Full Access; lower postures remain compatible without it. */
  readonly permissionConsentAuthority?: HostPermissionConsentAuthorityPort
  /** Host-wide concurrent provider-run cap. Tests inject a small bound. */
  readonly maxConcurrentRuns?: number
  /** Bounded waiter limit for starts that cannot admit yet. Overflow rejects. */
  readonly maxQueuedStarts?: number
  /**
   * Test seam: a pre-built run-admission instance. When present, the domain
   * uses THIS exact instance for acquire/occupancy/cancel/shutdown instead of
   * constructing one from maxConcurrentRuns/maxQueuedStarts, so an
   * out-of-process fixture can witness the same admission object the domain
   * holds. Absence preserves the existing construction and behavior exactly.
   */
  readonly runAdmission?: HostNodeRunAdmission
  /**
   * File-backed execution-claim journal supplied by the production server.
   * Consulted only while the queued-start gate is on.
   */
  readonly executionClaimStore?: HostNodeQueuedStartExecutionClaimStore
  /** Optional recorder for control_response and round_start span telemetry. Absence is safe. */
  readonly workSpanRecorder?: WorkSpanRecorder
  /**
   * M2: when true, DomainPorts consults the queued-start lifecycle on
   * composer.send admission/start and run.cancel. Default is
   * TASKWRAITH_HOST_QUEUED_START === '1' (OFF). Tests inject the boolean so
   * they do not mutate process.env. An injected lifecycle is ignored while
   * the gate is off.
   */
  readonly hostQueuedStartEnabled?: boolean
  /** Test seam: a pre-built lifecycle. Ignored unless the gate is on. */
  readonly queuedStartLifecycle?: HostQueuedStartLifecycle
  /** Test seam: factory consulted only when the gate is on and no instance was given. */
  readonly createQueuedStartLifecycle?: (
    options?: HostQueuedStartLifecycleOptions
  ) => HostQueuedStartLifecycle
  /**
   * Phase hook after the durable execution claim succeeds, before provider
   * side effects. Passed into the default lifecycle factory only while on.
   */
  readonly queuedStartOnStarting?: HostQueuedStartLifecycleOptions['onStarting']
  /**
   * Durable beginRun witness hook. It remains witness-only because beginRun
   * precedes persistence of the user prompt.
   */
  readonly queuedStartOnStarted?: HostQueuedStartLifecycleOptions['onStarted']
  /**
   * Settled result of the off-stack queued composer.send dispatch (capacity,
   * revalidation, start, persist wait). Authority routes this onto the original
   * pending receipt. Ignored while the gate is off.
   */
  readonly queuedStartOnDispatchSettled?: (
    commandId: string,
    threadId: string,
    result: HostCommandExecutionResult
  ) => void | Promise<void>
  /**
   * Asked before each of the Host's own writes to a thread's full copy: with
   * the thread log authority switch on, an app process may own the thread.
   * Absent, or answering null, while the switch is off; the Host then writes
   * as it always has.
   */
  readonly threadWriteGate?: () => Pick<HostThreadWriteGate, 'admit'> | null
}

type AuthOperation = {
  readonly providerId: string
  readonly operationId: string
  readonly startedAt: string
  cancelled: boolean
}

function isCanonicalId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 512 &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Host identifiers reject C0 controls.
    !/[\u0000-\u001f\u007f]/.test(value)
  )
}

function failed(errorCode: string, errorMessage?: string): HostCommandExecutionResult {
  return { status: 'failed', errorCode, ...(errorMessage ? { errorMessage } : {}) }
}

function localContext(context: HostAuthorityCallContext, command: HostCommand): boolean {
  return (
    isExactHostActorIdentity(context.actor) &&
    LOCAL_CLIENT_CLASSES.has(context.client.clientClass) &&
    context.actor.clientId === context.client.clientId &&
    context.actor.clientClass === context.client.clientClass &&
    hostAuthorityCommandActorMatchesContext(context, command)
  )
}

function exactDesktopRecordMutationContext(
  context: HostAuthorityCallContext,
  command: HostCommand
): boolean {
  const expected = TASKWRAITH_DESKTOP_HOST_ACTOR
  return (
    localContext(context, command) &&
    context.client.clientClass === expected.clientClass &&
    context.client.clientId === expected.clientId &&
    context.actor.clientClass === expected.clientClass &&
    context.actor.clientId === expected.clientId &&
    context.actor.actorId === expected.actorId
  )
}

function localReadContext(context: HostAuthorityCallContext): boolean {
  return (
    isExactHostActorIdentity(context.actor) &&
    LOCAL_CLIENT_CLASSES.has(context.client.clientClass) &&
    context.actor.clientId === context.client.clientId &&
    context.actor.clientClass === context.client.clientClass
  )
}

function wireGitFileKind(kind: HostGitFileStatus['kind']): HostWorkspaceGitFileKind {
  switch (kind) {
    case 'added':
    case 'copied':
      return 'created'
    case 'modified':
    case 'deleted':
    case 'renamed':
    case 'untracked':
    case 'ignored':
    case 'conflicted':
      return kind
    case 'unknown':
      throw new Error('Standalone Host git returned an unknown file status')
  }
}

function wireGitFile(file: HostGitFileStatus): HostWorkspaceGitStatusFile {
  return {
    path: file.path,
    ...(file.originalPath === undefined ? {} : { originalPath: file.originalPath }),
    index: file.index,
    workingTree: file.workingTree,
    kind: wireGitFileKind(file.kind),
    staged: file.staged,
    unstaged: file.unstaged
  }
}

function serializedGitResultFits(result: HostWorkspaceGitReadResult): boolean {
  return (
    Buffer.byteLength(JSON.stringify({ kind: 'workspace.git.read', result }), 'utf8') <=
    HOST_WORKSPACE_GIT_RESULT_MAX_BYTES
  )
}

function validateWireGitResult(result: HostWorkspaceGitReadResult): HostWorkspaceGitReadResult {
  const decoded = decodeHostWorkspaceGitReadResult(result)
  if (!decoded.ok || !serializedGitResultFits(decoded.value)) {
    throw new Error('Standalone Host git result is not wire-safe')
  }
  return decoded.value
}

function projectHostGitResult(result: HostGitReadResult): HostWorkspaceGitReadResult {
  const base = { branch: result.branch, head: result.head }
  if (result.scope === 'status') {
    if (!Array.isArray(result.files)) throw new Error('Standalone Host git status is unavailable')
    const files = result.files.map(wireGitFile)
    let low = 0
    let high = files.length
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      const candidate: HostWorkspaceGitReadResult = {
        scope: 'status',
        ...base,
        files: files.slice(0, middle),
        truncated: middle < files.length
      }
      if (serializedGitResultFits(candidate)) low = middle
      else high = middle - 1
    }
    return validateWireGitResult({
      scope: 'status',
      ...base,
      files: files.slice(0, low),
      truncated: low < files.length
    })
  }

  if (!result.text) throw new Error('Standalone Host git text is unavailable')
  const characters = Array.from(result.text.text)
  let low = 0
  let high = characters.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    const candidate: HostWorkspaceGitReadResult = {
      scope: result.scope,
      ...base,
      text: characters.slice(0, middle).join(''),
      truncated: result.text.truncated || middle < characters.length
    }
    if (serializedGitResultFits(candidate)) low = middle
    else high = middle - 1
  }
  return validateWireGitResult({
    scope: result.scope,
    ...base,
    text: characters.slice(0, low).join(''),
    truncated: result.text.truncated || low < characters.length
  })
}

interface HostNodeEnsembleParticipant extends Record<string, unknown> {
  readonly id: string
  readonly provider: string
  readonly enabled: boolean
  readonly order: number
}

interface HostNodeEnsembleRecord extends Record<string, unknown> {
  readonly participants: readonly HostNodeEnsembleParticipant[]
  readonly activeRound?: unknown
}

function ensembleForSeatControl(thread: HostProfileThread): HostNodeEnsembleRecord | null {
  if (thread.chatKind !== 'ensemble') return null
  const raw = thread.ensemble
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const participants = (raw as Record<string, unknown>).participants
  if (!Array.isArray(participants) || participants.length === 0) return null
  const seen = new Set<string>()
  const decoded: HostNodeEnsembleParticipant[] = []
  for (const participant of participants) {
    if (!participant || typeof participant !== 'object' || Array.isArray(participant)) return null
    const record = participant as Record<string, unknown>
    if (
      !isCanonicalId(record.id) ||
      !isCanonicalId(record.provider) ||
      typeof record.enabled !== 'boolean' ||
      !Number.isInteger(record.order) ||
      (record.order as number) < 0 ||
      seen.has(record.id)
    ) {
      return null
    }
    seen.add(record.id)
    decoded.push(record as HostNodeEnsembleParticipant)
  }
  return {
    ...(raw as Record<string, unknown>),
    participants: decoded
  } as HostNodeEnsembleRecord
}

function ensembleRoundIsActive(ensemble: HostNodeEnsembleRecord): boolean {
  const round = ensemble.activeRound
  return (
    Boolean(round) &&
    typeof round === 'object' &&
    !Array.isArray(round) &&
    (round as Record<string, unknown>).status === 'running'
  )
}

/**
 * Narrow an untrusted stored goal to the facts the work contract reads. Only a
 * LIVE goal qualifies: a completed or paused goal must not reach a prompt, and
 * a run on a thread with no live goal stays byte-identical to before.
 */
function liveAgentWorkGoal(value: unknown): AgentWorkGoalFacts | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (
    typeof record.id !== 'string' ||
    typeof record.objective !== 'string' ||
    typeof record.status !== 'string' ||
    typeof record.mode !== 'string'
  ) {
    return undefined
  }
  if (record.status !== 'active' && record.status !== 'blocked') return undefined
  return record as unknown as AgentWorkGoalFacts
}

function isSetupMutationName(name: HostCommand['name']): boolean {
  return (
    name === 'workspace.register' ||
    name === 'thread.create' ||
    name === 'thread.configure' ||
    name === 'thread.archive' ||
    name === 'provider.auth.begin' ||
    name === 'provider.auth.cancel'
  )
}

/**
 * An offer set a send can actually be validated against: at least one runnable
 * model. A failed dynamic refresh collapses to an empty/unavailable
 * projection, which must not be mistaken for a set worth validating against —
 * and, at the extreme, a provider genuinely reporting no runnable models fails
 * its send later at run start with the provider's own honest refusal.
 */
function offersAreRunnable(
  offers: HostProviderOffersProjection | null | undefined
): offers is HostProviderOffersProjection {
  return Boolean(offers && offers.models.some((model) => model.available))
}

export class HostNodeDomainPorts {
  readonly runPort: HostNodeProfileRunPort
  readonly registry: HostNodeProviderRegistry
  readonly interactions: HostNodeInteractionRegistry
  readonly setupExecutor: HostSetupCommandExecutor
  private readonly fullAccessGrants = new HostFullAccessGrantRegistry()
  private readonly profileRecordExecutor: HostProfileRecordCommandExecutor
  private readonly authOperations = new Map<string, AuthOperation>()
  private readonly runCompletions = new Map<string, Promise<void>>()
  private readonly runThreads = new Map<string, string>()
  private readonly queuedDispatches = new Map<string, Promise<void>>()

  hasRuntimeWorkForThread(threadId: string): boolean {
    return [...this.runThreads].some(
      ([id, thread]) => thread === threadId && this.runCompletions.has(id)
    )
  }
  private readonly runAdmission: HostNodeRunAdmission
  /** Null while TASKWRAITH_HOST_QUEUED_START is off — the shipping path. */
  private readonly queuedStartLifecycle: HostQueuedStartLifecycle | null
  /** Last offer set per provider that actually named runnable models. */
  private readonly lastKnownRunnableOffers = new Map<string, HostProviderOffersProjection>()
  /** Threads already told a send was validated against last-known offers. */
  private readonly staleOfferNotices = new Set<string>()
  private readonly now: () => number
  private shutdownPromise: Promise<{
    readonly stopped: true
    readonly alreadyStopped: boolean
    readonly cancelledRuns: number
  }> | null = null

  /**
   * The chat a command's thread belongs to, for span attribution only. The
   * profile store keys every thread record by its app chat id and refuses a
   * record whose id differs (`HostProfileDomainStore.getThread`), so the
   * thread id is the chat id. Reading the record to learn that parses the
   * whole chat file (up to MAX_CHAT_BYTES) on the Host loop, inside the very
   * control response or round start the span times.
   */
  private chatIdForCommandThread(threadId: string): string | undefined {
    if (this.options.workSpanRecorder === undefined) return undefined
    return isCanonicalId(threadId) ? threadId : undefined
  }

  private controlResponseStartedAt(): number | undefined {
    if (this.options.workSpanRecorder === undefined) return undefined
    try {
      return this.now()
    } catch {
      // An unreadable clock yields no span, never an error.
      return undefined
    }
  }

  /** Which control a response answered: the harness's control-action names, as Desktop's. */
  private recordControlResponse(
    chatId: string | undefined,
    startedAt: number | undefined,
    reason: 'cancel' | 'approval_decision' | 'question_answer' | 'seat_toggle'
  ): void {
    if (
      chatId === undefined ||
      startedAt === undefined ||
      this.options.workSpanRecorder === undefined
    )
      return
    try {
      this.options.workSpanRecorder.record({
        chatId,
        kind: 'control_response',
        reason,
        startedAt,
        durationMs: Math.max(0, this.now() - startedAt)
      })
    } catch {
      // Instrumentation must never alter a control command result.
    }
  }

  /**
   * Composer send → first actual provider dispatch (A1.2). Ends after
   * `provider.run` returns, never at admission queue insertion, never on a
   * synchronous throw from `provider.run`, and never after the persisted-start
   * wait. No dispatch → no span.
   */
  private recordRoundStart(
    chatId: string | undefined,
    startedAt: number | undefined,
    runId: string
  ): void {
    if (
      chatId === undefined ||
      startedAt === undefined ||
      this.options.workSpanRecorder === undefined
    )
      return
    try {
      this.options.workSpanRecorder.record({
        chatId,
        runId,
        kind: 'round_start',
        startedAt,
        durationMs: Math.max(0, this.now() - startedAt)
      })
    } catch {
      // Instrumentation must never alter a composer.send result.
    }
  }

  constructor(private readonly options: HostNodeDomainPortsOptions) {
    this.now = options.now ?? (() => Date.now())
    this.runAdmission =
      options.runAdmission ??
      createHostNodeRunAdmission({
        ...(options.maxConcurrentRuns !== undefined
          ? { maxConcurrentRuns: options.maxConcurrentRuns }
          : {}),
        ...(options.maxQueuedStarts !== undefined
          ? { maxQueuedStarts: options.maxQueuedStarts }
          : {})
      })
    this.queuedStartLifecycle = resolveQueuedStartLifecycle(options)
    this.profileRecordExecutor = new HostProfileRecordCommandExecutor({
      ...(options.profilePath ? { profilePath: options.profilePath } : {}),
      store: options.store,
      ...(options.workSpanRecorder
        ? { workSpanRecorder: options.workSpanRecorder, now: this.now }
        : {})
    })
    const queuedStartLifecycle = this.queuedStartLifecycle
    this.runPort = new HostNodeProfileRunPort({
      hostRunOrigin: options.hostRunOrigin,
      runIdsPreflighted: Boolean(options.runLocator),
      store: options.store,
      events: options.events,
      ...(options.permissionConsentAuthority
        ? { permissionConsentAuthority: options.permissionConsentAuthority }
        : {}),
      fullAccessGrants: this.fullAccessGrants,
      ...(queuedStartLifecycle
        ? {
            hostQueuedStartEnabled: true,
            queuedStartLifecycle
          }
        : {})
    })
    this.interactions = new HostNodeInteractionRegistry({
      timeoutMs: options.interactionTimeoutMs,
      onRegistered: () => this.notifyProjectionDirty(),
      onSettled: () => this.notifyProjectionDirty(),
      onCancelled: () => this.notifyProjectionDirty()
    })
    this.registry = new HostNodeProviderRegistry({
      providers: options.providers,
      runPort: this.runPort,
      interactions: this.interactions
    })
    this.setupExecutor = new HostSetupCommandExecutor({
      workspace: {
        register: (input) => ({ workspaceId: options.store.registerWorkspace(input).id })
      },
      thread: {
        create: (input) => {
          if (input.scope !== 'workspace')
            throw new Error('Standalone Host threads require a workspace')
          return { threadId: options.store.createThread(input).appChatId }
        },
        configure: (input) => this.configureThread(input),
        archive: (input) => {
          this.fullAccessGrants.revokeThread(input.threadId)
          this.interactions.cancelByThreadId(
            input.threadId,
            'HostNodeInteractionRegistry: thread archived'
          )
          return {
            threadId: options.store.archiveThread(input.threadId, input.archived).appChatId
          }
        }
      },
      providerAuth: {
        begin: (input) => this.beginManualAuth(input),
        cancel: (input) => this.cancelManualAuth(input)
      },
      currentOffers: { read: (providerId) => this.providerOffers(providerId) },
      currentAuthFlows: { read: (providerId) => this.providerAuthFlows(providerId) },
      threadWrites: () => this.threadWriteGate()
    })
  }

  snapshotDonor() {
    const base = projectHostProfileDomainSnapshot({
      store: this.options.store,
      health: this.options.health(),
      providers: [...this.registry.providerInventory()]
    })
    const pending = this.interactions.listPending()
    return {
      ...base,
      approvals: pending
        .filter((entry) => entry.kind === 'approval')
        .map((entry) => ({
          approvalId: entry.id,
          commandId: entry.id,
          threadId: entry.threadId,
          status: 'pending' as const,
          actionKind: 'tool_execution',
          createdAt: new Date(entry.createdAt).getTime(),
          summary: entry.summary
        })),
      questions: pending
        .filter((entry) => entry.kind === 'question')
        .map((entry) => ({
          questionId: entry.id,
          threadId: entry.threadId,
          status: 'open' as const,
          promptPreview: entry.summary.slice(0, 200),
          askedAt: new Date(entry.createdAt).getTime()
        }))
    }
  }

  async providerOffers(providerId: string): Promise<HostProviderOffersProjection> {
    const base = await this.registry.refreshOffers(providerId)
    const offers = base ? this.effectiveProviderOffers(base) : null
    if (!offers) throw new Error('Unknown standalone provider')
    return offers
  }

  private cachedProviderOffers(providerId: string): HostProviderOffersProjection | null {
    const base = this.registry.getOffers(providerId)
    // When the registry cache holds a collapsed post-failure projection, fall
    // back to the last offer set that named runnable models so the send gate
    // validates against known offers instead of a transient refresh outage.
    const usable = offersAreRunnable(base) ? base : this.lastKnownRunnableOffers.get(providerId)
    return usable ? this.effectiveProviderOffers(usable) : null
  }

  private effectiveProviderOffers(
    base: HostProviderOffersProjection
  ): HostProviderOffersProjection {
    return projectHostProviderOfferCapabilities(base, {
      fullAccessConsentAuthority: Boolean(this.options.permissionConsentAuthority)
    })
  }

  /**
   * Curated model offers for one thread, projected from the SAME catalogue the
   * composer.send gate validates against, so the tune lens can never stage a
   * selection this Host would then reject as a configuration mismatch.
   *
   * `current` is derived from the stored thread record, never from anything a
   * client sends — a client may name a selection, it may not assert the one in
   * force. A thread with no provider, or one naming a provider this Host does
   * not compose, returns an empty catalogue with `locked` set: an honest
   * refusal, never an invented list of models that could not actually run.
   */
  async threadOffers(threadId: string): Promise<TaskWraithControlThreadOffers> {
    const thread = this.options.store.getThread(threadId)
    if (!thread) throw new Error('Unknown standalone thread')
    const providerId = typeof thread.provider === 'string' ? thread.provider : undefined
    const metadata = (thread.providerMetadata ?? {}) as Record<string, unknown>
    const persistedModel =
      typeof metadata.selectedModelType === 'string' ? metadata.selectedModelType : undefined
    const persistedReasoningValue =
      metadata.reasoningEffort ??
      (providerId ? metadata[`${providerId}ReasoningEffort`] : undefined) ??
      (providerId === 'antigravity' ? metadata.geminiReasoningEffort : undefined)
    const persistedReasoning =
      typeof persistedReasoningValue === 'string' ? persistedReasoningValue : undefined
    const { modelId: currentModel, reasoningId: currentReasoning } =
      providerId === 'kimi'
        ? projectHostKimiSelection(persistedModel, persistedReasoning)
        : { modelId: persistedModel, reasoningId: persistedReasoning }
    const currentPosture =
      thread.workflowMode === 'plan' && metadata.permissionPresetId === 'read_only'
        ? 'plan'
        : typeof metadata.permissionPresetId === 'string'
          ? metadata.permissionPresetId
          : undefined
    const refreshed = providerId ? await this.registry.refreshOffers(providerId) : null
    const offers = refreshed ? this.effectiveProviderOffers(refreshed) : undefined
    const catalogue = offers?.models ?? []
    const currentLabel = catalogue.find((model) => model.modelId === currentModel)?.label
    const unavailable = 'Not available on this Host'
    const locked = !providerId
      ? 'This chat has no provider yet - use /new to choose one.'
      : !offers
        ? `This Host does not compose ${providerId}, so it offers no models for it.`
        : undefined
    return {
      threadId,
      provider: resolveTaskWraithProviderPresentation(providerId, currentModel, currentLabel),
      ...(currentModel ? { currentModel } : {}),
      ...(currentReasoning ? { currentReasoningEffort: currentReasoning } : {}),
      ...(currentPosture ? { currentPostureId: currentPosture } : {}),
      ...(offers
        ? {
            postures: offers.postures.map((posture) => ({
              id: posture.postureId,
              label: posture.label,
              ...(posture.available
                ? {}
                : { disabled: true, disabledReason: posture.detail || unavailable }),
              requiresExplicitConsent: posture.requiresExplicitConsent
            }))
          }
        : {}),
      models: catalogue.map((model) => ({
        id: model.modelId,
        ...(model.label ? { label: model.label } : {}),
        ...(model.default === true ? { isDefault: true } : {}),
        ...(currentModel && model.modelId === currentModel ? { current: true } : {}),
        ...(model.available ? {} : { disabled: true, disabledReason: unavailable }),
        reasoningEfforts: model.reasoning.map((effort) => ({
          id: effort.reasoningId,
          ...(effort.available ? {} : { disabled: true, disabledReason: unavailable })
        }))
      })),
      source: 'curated',
      ...(locked ? { locked } : {})
    }
  }

  /**
   * Prepend the App's work-state block when the thread carries a live goal.
   *
   * The App writes goals onto chat records that this Host also reads, but the
   * Host previously passed the raw prompt through — so a goal set in the App was
   * stored, shown, and then silently ignored by every run the Host started. The
   * block is built by the same host-shared builder PromptComposition uses, and
   * placed before the request exactly as injectBeforeCurrentRequest does, so a
   * Host run reads identically to an App run.
   *
   * Threads with no live goal are untouched: their prompt is byte-identical.
   */
  private promptWithActiveGoal(threadId: string, text: string): string {
    const goal = liveAgentWorkGoal(this.options.store.getThread(threadId)?.activeGoal)
    if (!goal) return text
    // Native provider goal engines retain the objective themselves; arming a
    // second steering copy is exactly what PromptComposition avoids here.
    const providerOwnsGoalSteering =
      goal.mode === 'codex_native' || goal.mode === 'claude_native' || goal.mode === 'grok_native'
    const workState = buildAgentWorkState({
      activeGoal: goal,
      providerOwnsGoalSteering,
      completionAuthority: 'root'
    })
    return `${workState}\n\n${text}`
  }

  providerStatuses(): Promise<readonly HostProviderStatusProjection[]> {
    return this.registry.providerStatuses()
  }

  async providerAuthStatus(providerId: string): Promise<HostProviderAuthStatusProjection> {
    const status = await this.registry.providerAuthStatus(providerId)
    if (!status) throw new Error('Unknown standalone provider')
    return status
  }

  async providerAuthFlows(providerId: string): Promise<readonly HostProviderAuthFlowProjection[]> {
    const flows = await this.registry.providerAuthFlows(providerId)
    if (!flows) throw new Error('Unknown standalone provider')
    return flows
  }

  threadHistory(request: HostThreadHistoryRequest): HostThreadHistoryPage {
    return this.options.store.threadHistory(request)
  }

  historySince(request: HostHistorySinceRequest): HostHistorySinceResult {
    return this.options.store.historySince(request)
  }

  get supportsWorkspaceGit(): boolean {
    return this.options.gitReadService !== undefined
  }

  get supportsEnsembleSeatControl(): boolean {
    return true
  }

  async gitRead(
    context: HostAuthorityCallContext,
    request: HostWorkspaceGitReadParams
  ): Promise<HostWorkspaceGitReadResult> {
    if (!this.options.gitReadService || !localReadContext(context)) {
      throw new Error('Standalone Host git workspace is unavailable')
    }

    let workspaceId: string
    try {
      if ('workspaceId' in request && request.workspaceId !== undefined) {
        workspaceId = request.workspaceId
      } else if ('threadId' in request && request.threadId !== undefined) {
        const thread = this.options.store.getThread(request.threadId)
        if (!thread || thread.scope !== 'workspace' || !thread.workspaceId) {
          throw new Error('thread workspace unavailable')
        }
        workspaceId = thread.workspaceId
      } else {
        throw new Error('workspace target unavailable')
      }
      const workspace = this.options.store
        .listWorkspaces()
        .find((candidate) => candidate.id === workspaceId)
      if (!workspace) throw new Error('registered workspace unavailable')
      const result = await this.options.gitReadService.read({
        workspaceRealPath: workspace.realPath,
        scope: request.scope,
        ...(request.path === undefined ? {} : { path: request.path })
      })
      return projectHostGitResult(result)
    } catch (error) {
      throw new Error('Standalone Host git workspace is unavailable', { cause: error })
    }
  }

  /** Occupancy of the Host-wide run gate: admitted starts plus bounded waiters. */
  runAdmissionOccupancy(): { readonly inflight: number; readonly queued: number } {
    return {
      inflight: this.runAdmission.inflightCount(),
      queued: this.runAdmission.queuedCount()
    }
  }

  /** Cancels and awaits active provider children before profile-lease release. */
  shutdown(): Promise<{
    readonly stopped: true
    readonly alreadyStopped: boolean
    readonly cancelledRuns: number
  }> {
    if (this.shutdownPromise) {
      return this.shutdownPromise.then((result) => ({
        ...result,
        alreadyStopped: true,
        cancelledRuns: 0
      }))
    }
    this.runAdmission.beginShutdown()
    this.queuedStartLifecycle?.beginShutdown()
    this.shutdownPromise = this.awaitShutdown()
    return this.shutdownPromise
  }

  /** Never returns ask/deferred: unsupported authority is an explicit deny. */
  evaluateAuthority(
    context: HostAuthorityCallContext,
    command: HostCommand
  ): HostAuthorityDecision {
    if (!localContext(context, command))
      return { decision: 'deny', reason: 'standalone_local_actor_required' }
    if (isSetupMutationName(command.name)) return { decision: 'allow' }
    const decoded = validateHostCommandArguments(command)
    if (!decoded.ok) return { decision: 'deny', reason: 'invalid_command' }

    if (isHostProfileRecordMutationName(command.name)) {
      if (!exactDesktopRecordMutationContext(context, command)) {
        return { decision: 'deny', reason: 'standalone_desktop_actor_required' }
      }
      if (command.name === 'thread.record.persist' && !this.options.profilePath) {
        return { decision: 'deny', reason: 'standalone_thread_record_persist_unavailable' }
      }
      return { decision: 'allow' }
    }

    if (command.name === 'approval.decide') {
      if (!this.registry.supportsApprovals) {
        return { decision: 'deny', reason: 'standalone_command_unsupported' }
      }
      const id = command.target.approvalId
      if (!isCanonicalId(id)) return { decision: 'deny', reason: 'invalid_command' }
      const decision = command.arguments.decision as HostApprovalDecideDecision
      if (!HOST_APPROVAL_DECIDE_DECISIONS.includes(decision)) {
        return { decision: 'deny', reason: 'invalid_command' }
      }
      const pending = this.interactions.listPending()
      const entry = pending.find(
        (candidate) => candidate.id === id && candidate.kind === 'approval'
      )
      if (!entry) return { decision: 'deny', reason: 'standalone_approval_not_found' }
      // Ownership: the pending card must belong to a live run/thread with a matching provider.
      const liveThread = this.runPort.getThread(entry.threadId)
      if (
        !liveThread ||
        liveThread.providerId !== entry.providerId ||
        !this.runPort.hasBegun(entry.runId, entry.threadId)
      ) {
        return { decision: 'deny', reason: 'standalone_approval_not_found' }
      }
      return { decision: 'allow' }
    }

    if (command.name === 'question.answer') {
      if (!this.registry.supportsQuestions) {
        return { decision: 'deny', reason: 'standalone_command_unsupported' }
      }
      const id = command.target.questionId
      if (!isCanonicalId(id)) return { decision: 'deny', reason: 'invalid_command' }
      const decision = command.arguments.decision as HostQuestionAnswerDecision
      if (!HOST_QUESTION_ANSWER_DECISIONS.includes(decision)) {
        return { decision: 'deny', reason: 'invalid_command' }
      }
      const pending = this.interactions.listPending()
      const entry = pending.find(
        (candidate) => candidate.id === id && candidate.kind === 'question'
      )
      if (!entry) return { decision: 'deny', reason: 'standalone_question_not_found' }
      const liveThread = this.runPort.getThread(entry.threadId)
      if (
        !liveThread ||
        liveThread.providerId !== entry.providerId ||
        !this.runPort.hasBegun(entry.runId, entry.threadId)
      ) {
        return { decision: 'deny', reason: 'standalone_question_not_found' }
      }
      return { decision: 'allow' }
    }

    if (
      command.name !== 'composer.send' &&
      command.name !== 'run.cancel' &&
      command.name !== 'ensemble.seat.toggle' &&
      command.name !== 'thread.select'
    ) {
      return { decision: 'deny', reason: 'standalone_command_unsupported' }
    }
    const profileThread = this.options.store.getThread(command.target.threadId)
    if (!profileThread || profileThread.archived || profileThread.scope !== 'workspace') {
      return { decision: 'deny', reason: 'standalone_thread_required' }
    }

    // Selecting a thread is a view acknowledgement, not a run, so it stops at the
    // profile gate above. It must NOT fall through to the runPort check below:
    // that port only knows configured threads, and the TUI opens a chat the moment
    // thread.create returns — before any provider is bound. Requiring a run-capable
    // thread here would make every freshly created chat unopenable.
    if (command.name === 'thread.select') return { decision: 'allow' }

    if (command.name === 'ensemble.seat.toggle') {
      const ensemble = ensembleForSeatControl(profileThread)
      if (!ensemble) {
        return { decision: 'deny', reason: 'standalone_ensemble_thread_required' }
      }
      if (ensembleRoundIsActive(ensemble)) {
        return { decision: 'deny', reason: 'standalone_ensemble_round_active' }
      }
      const participantId = command.arguments.participantId as string
      const participant = ensemble.participants.find((candidate) => candidate.id === participantId)
      if (!participant) {
        return { decision: 'deny', reason: 'standalone_ensemble_participant_not_found' }
      }
      if (
        participant.enabled &&
        command.arguments.enabled === false &&
        ensemble.participants.filter((candidate) => candidate.enabled).length <= 1
      ) {
        return { decision: 'deny', reason: 'standalone_ensemble_last_seat_required' }
      }
      return { decision: 'allow' }
    }

    if (command.name === 'composer.send' && profileThread.chatKind === 'ensemble') {
      return { decision: 'deny', reason: 'standalone_ensemble_round_unavailable' }
    }

    const thread = this.runPort.getThread(command.target.threadId)
    if (!thread) {
      return { decision: 'deny', reason: 'standalone_thread_required' }
    }
    if (command.name === 'composer.send') {
      if (!this.registry.hasProvider(thread.providerId)) {
        return { decision: 'deny', reason: 'standalone_provider_not_composed' }
      }
      const offers = this.cachedProviderOffers(thread.providerId)
      const metadata = (profileThread.providerMetadata ?? {}) as Record<string, unknown>
      const fullAccessOfferIsCurrent =
        metadata.permissionPresetId !== 'full_access' ||
        metadata.hostOfferRevision === offers?.offerRevision
      if (!fullAccessOfferIsCurrent) {
        this.fullAccessGrants.revokeThread(profileThread.appChatId)
      }
      if (
        !offers ||
        !fullAccessOfferIsCurrent ||
        !this.sendSelectionIsCurrent(thread, command.arguments, offers)
      ) {
        return { decision: 'deny', reason: 'standalone_configuration_mismatch' }
      }
      // Elevated-posture consent provenance pins the exact model. A per-send
      // model switch would run write-capable turns outside the consented
      // selection, so it requires an explicit reconfigure instead.
      const elevated =
        metadata.permissionPresetId === 'workspace_write' ||
        metadata.permissionPresetId === 'full_access'
      if (
        elevated &&
        typeof command.arguments.model === 'string' &&
        command.arguments.model !== thread.modelId
      ) {
        return { decision: 'deny', reason: 'standalone_configuration_mismatch' }
      }
    }
    return { decision: 'allow' }
  }

  /**
   * Queued-start ACK: reserve under the canonical fingerprint, then continue
   * admission/start OFF this call. Does not await capacity or persisted-start.
   * Flag-OFF callers must not use this; executeCommand remains the legacy path.
   */
  async acknowledgeQueuedComposerSend(
    context: HostAuthorityCallContext,
    command: HostCommand,
    target: HostRunEventTarget
  ): Promise<HostCommandExecutionResult> {
    return this.executeCommand(context, command, target, { queuedAck: true })
  }

  async executeCommand(
    context: HostAuthorityCallContext,
    command: HostCommand,
    target: HostRunEventTarget,
    sendOptions?: {
      readonly queuedAck?: boolean
      readonly skipPersistedStartWait?: boolean
      readonly persistProof?: 'running' | 'monotonic'
    }
  ): Promise<HostCommandExecutionResult> {
    if (!(await this.prepareAuthorityEvaluation(context, command))) {
      return failed('provider_offers_unavailable')
    }
    const authority = this.evaluateAuthority(context, command)
    if (authority.decision !== 'allow') return failed('authority_denied')
    if (isSetupMutationName(command.name)) return this.setupExecutor.execute(command, context)
    const decoded = validateHostCommandArguments(command)
    if (!decoded.ok) return failed('command_invalid')

    if (isHostProfileRecordMutationName(command.name)) {
      if (isCanonicalId(command.target.threadId)) {
        this.fullAccessGrants.revokeThread(command.target.threadId)
      }
      return this.profileRecordExecutor.execute(decoded.value)
    }

    if (command.name === 'run.cancel') {
      const startedAt = this.controlResponseStartedAt()
      const chatId = this.chatIdForCommandThread(command.target.threadId)
      try {
        const expectedWorkId = decoded.value.arguments.expectedWorkId
        if (this.queuedStartLifecycle) {
          this.queuedStartLifecycle.cancel({
            commandId: typeof expectedWorkId === 'string' ? expectedWorkId : command.commandId,
            threadId: command.target.threadId
          })
        }
        const cancelledQueued = this.runAdmission.cancelQueued({
          threadId: command.target.threadId,
          ...(typeof expectedWorkId === 'string' ? { commandId: expectedWorkId } : {})
        })
        if (cancelledQueued > 0) {
          return { status: 'succeeded', resultSummary: 'run_cancellation_requested' }
        }
        const outcome = this.runPort.cancelThread(
          command.target.threadId,
          typeof expectedWorkId === 'string' ? expectedWorkId : undefined
        )
        return outcome === 'cancelled'
          ? { status: 'succeeded', resultSummary: 'run_cancellation_requested' }
          : failed(
              outcome === 'identity_mismatch'
                ? 'run_identity_mismatch'
                : outcome === 'not_found'
                  ? 'run_not_found'
                  : 'run_not_cancellable'
            )
      } finally {
        this.recordControlResponse(chatId, startedAt, 'cancel')
      }
    }

    if (command.name === 'approval.decide') {
      const startedAt = this.controlResponseStartedAt()
      let chatId: string | undefined
      try {
        const id = command.target.approvalId
        const decision = command.arguments.decision as HostApprovalDecideDecision
        const result = this.interactions.decide({ id, decision, actor: actorFromContext(context) })
        if (result.settled) {
          chatId = this.chatIdForCommandThread(result.settled.threadId)
        }
        return result.settled
          ? { status: 'succeeded', resultSummary: 'approval_decided' }
          : failed('approval_not_found')
      } finally {
        this.recordControlResponse(chatId, startedAt, 'approval_decision')
      }
    }

    if (command.name === 'question.answer') {
      const startedAt = this.controlResponseStartedAt()
      let chatId: string | undefined
      try {
        const id = command.target.questionId
        const decision = command.arguments.decision as HostQuestionAnswerDecision
        const answer = command.arguments.answer as string | undefined
        const result = this.interactions.answer({
          id,
          decision,
          answer,
          actor: actorFromContext(context)
        })
        if (result.settled) {
          chatId = this.chatIdForCommandThread(result.settled.threadId)
        }
        return result.settled
          ? { status: 'succeeded', resultSummary: 'question_answered' }
          : failed('question_not_found')
      } finally {
        this.recordControlResponse(chatId, startedAt, 'question_answer')
      }
    }

    if (command.name === 'ensemble.seat.toggle') {
      const startedAt = this.controlResponseStartedAt()
      const chatId = this.chatIdForCommandThread(decoded.value.target.threadId)
      try {
        const gate = this.threadWriteGate()
        if (!gate) return this.toggleEnsembleSeat(decoded.value)
        const write = await gate.admit(decoded.value.target.threadId, 'ensemble.seat.toggle')
        if (write.kind === 'refused') return failed(write.errorCode, write.errorMessage)
        try {
          return this.toggleEnsembleSeat(decoded.value)
        } finally {
          write.release()
        }
      } finally {
        this.recordControlResponse(chatId, startedAt, 'seat_toggle')
      }
    }

    // thread.select acknowledges a client-side thread switch. Unlike the desktop
    // Host — where it maps to setWatchedThread — this Host holds no watched-thread
    // state: its projection is whole-profile and history is fetched by explicit
    // threadId. Authority above already proved the thread is live, unarchived and
    // workspace-scoped, so there is nothing left to mutate. It must stay a no-op:
    // adopting a selection here would let one client move every other client's view.
    if (command.name === 'thread.select') {
      return { status: 'succeeded', resultSummary: 'thread_selected' }
    }

    if (command.name !== 'composer.send') return failed('command_unsupported')

    const thread = this.runPort.getThread(command.target.threadId)
    if (!thread) return failed('thread_not_found')
    const provider = this.registry.getInstance(thread.providerId)
    if (!provider) {
      return failed(
        'provider_not_composed',
        thread.providerId === 'cursor' ? CURSOR_RETIRED_MESSAGE : undefined
      )
    }
    const gate = this.threadWriteGate()
    if (!gate) return this.composerSend(context, command, target, sendOptions, thread, provider)
    // The send changes the thread, and so do the run it starts and the run's
    // own writes. Once the run is live it keeps the thread from an app's
    // claim; until then, this write's hold does.
    const write = await gate.admit(command.target.threadId, 'composer.send')
    if (write.kind === 'refused') return failed(write.errorCode, write.errorMessage)
    try {
      return await this.composerSend(context, command, target, sendOptions, thread, provider)
    } finally {
      write.release()
    }
  }

  /** A send the Host may write, from the selection it carries to its run's start. */
  private async composerSend(
    context: HostAuthorityCallContext,
    command: HostCommand,
    target: HostRunEventTarget,
    sendOptions: Parameters<HostNodeDomainPorts['executeCommand']>[3],
    sentThread: NonNullable<ReturnType<HostNodeProfileRunPort['getThread']>>,
    provider: NonNullable<ReturnType<HostNodeProviderRegistry['getInstance']>>
  ): Promise<HostCommandExecutionResult> {
    let thread: ReturnType<HostNodeProfileRunPort['getThread']> = sentThread
    // Providers read the thread back from the run port, so an authority-passed
    // per-send selection must be applied to the stored configuration before
    // dispatch — otherwise the override validates and then silently never runs.
    const overrideModel =
      typeof command.arguments.model === 'string' && command.arguments.model !== thread.modelId
        ? command.arguments.model
        : undefined
    const overrideReasoning =
      typeof command.arguments.reasoningEffort === 'string' &&
      command.arguments.reasoningEffort !== thread.reasoningId
        ? command.arguments.reasoningEffort
        : undefined
    if (overrideModel !== undefined || overrideReasoning !== undefined) {
      try {
        this.configureThread({
          threadId: command.target.threadId,
          ...(overrideModel !== undefined ? { modelId: overrideModel } : {}),
          ...(overrideReasoning !== undefined ? { reasoningId: overrideReasoning } : {})
        })
      } catch {
        return failed('standalone_configuration_mismatch')
      }
      thread = this.runPort.getThread(command.target.threadId)
      if (!thread) return failed('thread_not_found')
    }

    const effectiveThread = this.effectiveThread(thread, command.arguments)
    if (!effectiveThread) return failed('standalone_configuration_mismatch')

    if (this.options.runLocator) {
      try {
        if (await this.options.runLocator.find(command.commandId))
          return failed('run_identity_conflict', 'This run identity is already present in history.')
      } catch {
        /* Derived lookup cannot withhold a fresh command. Target/receipt/admission checks remain authoritative. */
      }
    }
    const prompt = this.promptWithActiveGoal(
      command.target.threadId,
      command.arguments.text as string
    )
    const profileThread = this.options.store.getThread(command.target.threadId)

    const roundStartedAt = this.controlResponseStartedAt()
    const roundChatId = this.chatIdForCommandThread(command.target.threadId)
    if (this.queuedStartLifecycle) {
      const reserved = this.queuedStartLifecycle.reserve({
        commandId: command.commandId,
        threadId: command.target.threadId,
        fingerprint: fingerprintHostCommand(command).fingerprint
      })
      if (reserved.kind === 'refused') {
        return failed('host_shutting_down', 'Host is shutting down; the run was not started.')
      }
      if (reserved.kind === 'conflict') {
        return failed('run_identity_conflict', reserved.reason)
      }
    }
    if (sendOptions?.queuedAck && this.queuedStartLifecycle) {
      // Capacity + persist waits continue on the full executeCommand path
      // (including awaitPersistedStart: running row AND user prompt) off this
      // caller's stack. The RESULT is routed to Authority so a saturated
      // reject / cancel / revalidation deny cannot leave the original receipt
      // pending. Do not skip the persist wait: onStarted fires in beginRun
      // before providers append the user prompt.
      const commandId = command.commandId
      const threadId = command.target.threadId
      const dispatch = this.executeCommand(context, command, target, {
        persistProof: 'monotonic'
      })
        .then(
          (result) => this.options.queuedStartOnDispatchSettled?.(commandId, threadId, result),
          () =>
            this.options.queuedStartOnDispatchSettled?.(
              commandId,
              threadId,
              failed('run_not_started')
            )
        )
        .then(() => undefined)
        .finally(() => {
          this.queuedDispatches.delete(commandId)
        })
      this.queuedDispatches.set(commandId, dispatch)
      return { status: 'succeeded', resultSummary: 'run_queued' }
    }
    const admission = await this.runAdmission.acquire({
      commandId: command.commandId,
      threadId: command.target.threadId
    })
    if (admission.kind === 'rejected') {
      this.queuedStartLifecycle?.cancel({
        commandId: command.commandId,
        threadId: command.target.threadId
      })
      return failed(admission.errorCode, admission.errorMessage)
    }
    const lease = admission.lease
    if (this.queuedStartLifecycle) {
      if (!(await this.prepareAuthorityEvaluation(context, command))) {
        lease.release()
        this.queuedStartLifecycle.cancel({
          commandId: command.commandId,
          threadId: command.target.threadId
        })
        return failed('authority_denied', 'provider_offers_unavailable')
      }
      const recheck = this.evaluateAuthority(context, command)
      if (recheck.decision !== 'allow') {
        lease.release()
        this.queuedStartLifecycle.cancel({
          commandId: command.commandId,
          threadId: command.target.threadId
        })
        return failed('authority_denied', recheck.reason)
      }
      const claimed = await this.queuedStartLifecycle.claim(command.commandId, lease)
      if (claimed.kind !== 'claimed') {
        if (claimed.leaseCustody === 'caller') lease.release()
        if (claimed.reason === 'host_shutting_down') {
          return failed('host_shutting_down', 'Host is shutting down; the run was not started.')
        }
        return failed('run_not_started')
      }
    }

    let completion: ReturnType<typeof provider.run> | undefined
    try {
      if (this.queuedStartLifecycle) {
        const started = await this.queuedStartLifecycle.executeStart(command.commandId, () => {
          completion = provider.run({
            runId: command.commandId,
            threadId: command.target.threadId,
            prompt,
            ...(profileThread && (thread.providerId === 'kimi' || thread.providerId === 'mistral')
              ? { resumeFallbackPrompt: buildResumeFallbackPrompt(profileThread, prompt) }
              : {}),
            target
          })
        })
        if (started.kind === 'failed') throw started.error
        if (started.kind !== 'started') {
          throw new Error(
            started.kind === 'skipped' ? started.reason : `queued start ${started.kind}`
          )
        }
      } else {
        completion = provider.run({
          runId: command.commandId,
          threadId: command.target.threadId,
          prompt,
          ...(profileThread && (thread.providerId === 'kimi' || thread.providerId === 'mistral')
            ? { resumeFallbackPrompt: buildResumeFallbackPrompt(profileThread, prompt) }
            : {}),
          target
        })
      }
    } catch (error) {
      lease.release()
      // The provider's refusal is the only actionable fact the user gets
      // ("model X requires MISTRAL_API_KEY"); carry it on the receipt and into
      // the transcript instead of a bare run_not_started.
      const reason =
        normalizeHostProviderRunPresentationText(
          error instanceof Error ? error.message : '',
          HOST_PROTOCOL_MAX_WARNING
        ) ?? undefined
      this.terminalizeRejectedStart(command.commandId, command.target.threadId, reason)
      return failed('run_not_started', reason)
    }
    if (!completion) {
      lease.release()
      this.terminalizeRejectedStart(command.commandId, command.target.threadId)
      return failed('run_not_started')
    }
    // End at synchronous dispatch return, not queue insertion, not a throw
    // from provider.run, and not persisted-start.
    this.recordRoundStart(roundChatId, roundStartedAt, command.commandId)
    let rejection: string | undefined
    const tracked = completion
      .catch((error) => {
        rejection =
          normalizeHostProviderRunPresentationText(
            error instanceof Error ? error.message : '',
            HOST_PROTOCOL_MAX_WARNING
          ) ?? undefined
        this.terminalizeRejectedStart(command.commandId, command.target.threadId, rejection)
      })
      .then(() => {
        this.interactions.cancelByRunId(
          command.commandId,
          'HostNodeInteractionRegistry: provider run completed'
        )
      })
    this.runCompletions.set(command.commandId, tracked)
    this.runThreads.set(command.commandId, command.target.threadId)
    void tracked.finally(() => {
      this.runCompletions.delete(command.commandId)
      this.runThreads.delete(command.commandId)
      if (this.queuedStartLifecycle) {
        this.queuedStartLifecycle.providerRunEnded(command.commandId, {
          kind: 'provider_ended'
        })
      }
      lease.release()
    })
    if (
      !sendOptions?.skipPersistedStartWait &&
      !(await this.awaitPersistedStart(
        command.commandId,
        command.target.threadId,
        prompt,
        sendOptions?.persistProof ?? 'running'
      ))
    ) {
      try {
        provider.cancel(command.commandId)
      } catch {
        // Completion tracking/lease retention remains authoritative if cancel
        // signalling itself cannot be observed here.
      }
      this.terminalizeRejectedStart(command.commandId, command.target.threadId, rejection)
      return failed('run_not_started', rejection)
    }
    return { status: 'succeeded', resultSummary: 'run_started' }
  }

  /** Refresh dynamic provider offers before any composer-send authority decision. */
  async prepareAuthorityEvaluation(
    context: HostAuthorityCallContext,
    command: HostCommand
  ): Promise<boolean> {
    if (command.name !== 'composer.send' || !localContext(context, command)) return true
    const providerId = this.options.store.getThread(command.target.threadId)?.provider
    if (!isCanonicalId(providerId)) return true
    const cached = this.registry.getOffers(providerId)
    if (offersAreRunnable(cached)) this.lastKnownRunnableOffers.set(providerId, cached)
    let refreshed: HostProviderOffersProjection | undefined
    try {
      refreshed = await this.registry.refreshOffers(providerId)
    } catch {
      refreshed = undefined
    }
    if (offersAreRunnable(refreshed)) {
      this.lastKnownRunnableOffers.set(providerId, refreshed)
      for (const key of [...this.staleOfferNotices]) {
        if (key.startsWith(`${providerId} `)) this.staleOfferNotices.delete(key)
      }
      return true
    }
    // A transient refresh failure (a briefly unreachable local daemon, an auth
    // blip) must not kill a send for models this Host already knows. Validate
    // against the last-known-good offer set instead — but only when one
    // exists: with nothing cached the state is genuinely unknown and the send
    // stays fail-closed.
    if (!this.lastKnownRunnableOffers.has(providerId)) return false
    this.noteStaleOfferValidation(providerId, command.target.threadId)
    return true
  }

  private noteStaleOfferValidation(providerId: string, threadId: string): void {
    const key = `${providerId} ${threadId}`
    if (this.staleOfferNotices.has(key)) return
    if (this.staleOfferNotices.size >= 1_024) this.staleOfferNotices.clear()
    this.staleOfferNotices.add(key)
    const gate = this.threadWriteGate()
    if (!gate) {
      this.writeStaleOfferNotice(threadId)
      return
    }
    // The notice changes the thread too. The registry answers it before the
    // send that follows, and decides that send a turn later, so a notice let
    // through is still written ahead of the send's run.
    void gate.admit(threadId, 'offer.notice').then(
      (write) => {
        if (write.kind === 'refused') {
          // Not written: the next send the Host may write gives it again.
          this.staleOfferNotices.delete(key)
          return
        }
        try {
          this.writeStaleOfferNotice(threadId)
        } finally {
          write.release()
        }
      },
      () => this.staleOfferNotices.delete(key)
    )
  }

  private writeStaleOfferNotice(threadId: string): void {
    try {
      this.options.store.appendTranscript({
        threadId,
        role: 'system',
        content:
          'Provider catalogue refresh failed · this send was validated against the last known offer set.'
      })
    } catch {
      // Best effort: the gate decision does not depend on the notice.
    }
  }

  /** Null while the Host's writes ask nobody. */
  private threadWriteGate(): Pick<HostThreadWriteGate, 'admit'> | null {
    return this.options.threadWriteGate?.() ?? null
  }

  private toggleEnsembleSeat(command: HostCommand): HostCommandExecutionResult {
    try {
      const current = this.options.store.getThread(command.target.threadId)
      if (!current || current.archived || current.scope !== 'workspace') {
        return failed('ensemble_thread_not_found')
      }
      const ensemble = ensembleForSeatControl(current)
      if (!ensemble) return failed('ensemble_thread_required')
      if (ensembleRoundIsActive(ensemble)) {
        return failed('ensemble_round_active')
      }
      const participantId = command.arguments.participantId as string
      const enabled = command.arguments.enabled as boolean
      const participant = ensemble.participants.find((candidate) => candidate.id === participantId)
      if (!participant) return failed('ensemble_participant_not_found')
      if (
        participant.enabled &&
        enabled === false &&
        ensemble.participants.filter((candidate) => candidate.enabled).length <= 1
      ) {
        return failed('ensemble_last_seat_required')
      }
      if (participant.enabled === enabled) {
        return { status: 'succeeded', resultSummary: 'ensemble_seat_unchanged' }
      }

      const participants = ensemble.participants.map((candidate) =>
        candidate.id === participantId ? { ...candidate, enabled } : candidate
      )
      this.options.store.persistThreadRecord({
        threadId: current.appChatId,
        expectedRevision: current.persistenceRevision ?? 0,
        record: {
          ...current,
          ensemble: {
            ...ensemble,
            participants,
            updatedAt: new Date(this.now()).toISOString()
          }
        }
      })
      return {
        status: 'succeeded',
        resultSummary: enabled ? 'ensemble_seat_enabled' : 'ensemble_seat_disabled'
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message === 'Thread persistence revision mismatch') {
        return failed('ensemble_seat_revision_conflict')
      }
      return failed('ensemble_seat_toggle_failed')
    }
  }

  private configureThread(input: {
    readonly threadId: string
    readonly chatKind?: 'single' | 'ensemble'
    readonly canonicalProviderId?: string
    readonly providerId?: string
    readonly modelId?: string
    readonly reasoningId?: string
    readonly postureId?: string
    readonly offerRevision?: string
    readonly postureConsent?: true
    readonly postureConsentProof?: string
    readonly postureConsentProvenance?: HostPermissionConsentRequest
    readonly title?: string
  }): { readonly threadId: string } {
    // An authority-bearing reconfiguration first revokes any active elevation.
    // A failed write stays revoked; profile bytes alone can never revive a grant.
    // Title-only edits do not change the exact run selection and retain it.
    if (
      input.chatKind !== undefined ||
      input.providerId !== undefined ||
      input.modelId !== undefined ||
      input.postureId !== undefined
    ) {
      this.fullAccessGrants.revokeThread(input.threadId)
    }
    if (input.chatKind !== undefined) {
      const thread = this.options.store.setThreadKind({
        threadId: input.threadId,
        targetKind: input.chatKind,
        ...(input.canonicalProviderId ? { canonicalProviderId: input.canonicalProviderId } : {})
      })
      return { threadId: thread.appChatId }
    }
    if (input.providerId !== undefined && !this.registry.hasProvider(input.providerId)) {
      throw new Error('Standalone Host does not compose that provider')
    }
    const postureId = input.postureId
    if (postureId !== undefined) {
      const offers = input.providerId ? this.cachedProviderOffers(input.providerId) : undefined
      const posture = offers?.postures.find((p) => p.postureId === postureId && p.available)
      if (!posture) throw new Error('Unknown posture')
    }
    let storedConsent: true | HostPermissionConsentEnvelope | undefined
    let verifiedFullAccess:
      | {
          readonly envelope: HostPermissionConsentEnvelope
          readonly provenance: NonNullable<ReturnType<HostPermissionConsentAuthorityPort['verify']>>
        }
      | undefined
    if (postureId === 'workspace_write' || postureId === 'full_access') {
      if (input.postureConsent !== true) throw new Error('Elevated posture requires consent')
      const request = input.postureConsentProvenance
      const authority = this.options.permissionConsentAuthority
      const current = this.options.store.getThread(input.threadId)
      const workspace = current?.workspaceId
        ? this.options.store
            .listWorkspaces()
            .find(
              (candidate) =>
                candidate.id === current.workspaceId &&
                (candidate.path === current.workspacePath ||
                  candidate.realPath === current.workspacePath)
            )
        : undefined
      const exactRequest = Boolean(
        request &&
        request.threadId === input.threadId &&
        request.providerId === input.providerId &&
        request.modelId === input.modelId &&
        request.postureId === postureId &&
        request.offerRevision === input.offerRevision
      )
      if (authority && request && current?.scope === 'workspace' && workspace && exactRequest) {
        const { commandFingerprint: _commandFingerprint, ...proofRequest } = request
        if (
          postureId === 'full_access' &&
          !authority.verifyRequestProof(proofRequest, input.postureConsentProof)
        ) {
          throw new Error('Full-access posture requires live user-presence proof')
        }
        storedConsent = authority.issue({
          ...request,
          workspaceId: workspace.id,
          workspacePath: workspace.realPath
        })
        if (postureId === 'full_access') {
          const provenance = authority.verify(storedConsent, {
            threadId: input.threadId,
            providerId: request.providerId,
            workspaceId: workspace.id,
            workspacePath: workspace.realPath,
            modelId: request.modelId,
            postureId,
            offerRevision: request.offerRevision
          })
          if (!provenance) throw new Error('Full-access consent verification failed')
          verifiedFullAccess = { envelope: storedConsent, provenance }
        }
      } else if (postureId === 'full_access') {
        throw new Error('Full-access posture requires authenticated signed consent')
      } else {
        storedConsent = true
      }
    }
    const thread = this.options.store.configureThread({
      threadId: input.threadId,
      ...(input.providerId ? { providerId: input.providerId } : {}),
      ...(input.modelId ? { modelId: input.modelId } : {}),
      ...(input.reasoningId ? { reasoningId: input.reasoningId } : {}),
      ...(postureId
        ? {
            postureId: postureId as
              | 'read_only'
              | 'plan'
              | 'default'
              | 'workspace_write'
              | 'full_access'
          }
        : {}),
      ...(input.offerRevision ? { offerRevision: input.offerRevision } : {}),
      ...(storedConsent ? { postureConsent: storedConsent } : {}),
      ...(input.title ? { title: input.title } : {})
    })
    if (verifiedFullAccess) {
      this.fullAccessGrants.activateVerified(
        verifiedFullAccess.envelope,
        verifiedFullAccess.provenance
      )
    }
    return { threadId: thread.appChatId }
  }

  private async beginManualAuth(input: {
    readonly providerId: string
    readonly flowId: string
    readonly operationId: string
  }): Promise<{ readonly providerId: string; readonly operationId: string }> {
    if (!isCanonicalId(input.providerId) || !isCanonicalId(input.operationId)) {
      throw new Error('Manual auth input is invalid')
    }
    const flows = await this.registry.providerAuthFlows(input.providerId)
    if (!flows || !flows.some((flow) => flow.flowId === input.flowId && flow.available)) {
      throw new Error('Manual auth flow is not current')
    }
    const provider = this.registry.getInstance(input.providerId)
    if (!provider) throw new Error('Manual auth provider is not composed')
    await provider.beginAuth(input.operationId)
    this.authOperations.set(input.operationId, {
      providerId: input.providerId,
      operationId: input.operationId,
      startedAt: new Date(this.now()).toISOString(),
      cancelled: false
    })
    return { providerId: input.providerId, operationId: input.operationId }
  }

  private async cancelManualAuth(input: {
    readonly providerId: string
    readonly operationId: string
  }): Promise<{
    readonly providerId: string
    readonly operationId: string
    readonly outcome: 'cancelled' | 'not_found' | 'not_cancellable'
  }> {
    const operation = this.authOperations.get(input.operationId)
    if (!operation || operation.providerId !== input.providerId) {
      return { ...input, outcome: 'not_found' }
    }
    if (operation.cancelled) return { ...input, outcome: 'not_cancellable' }
    const provider = this.registry.getInstance(input.providerId)
    if (!provider) return { ...input, outcome: 'not_cancellable' }
    const cancelled = await provider.cancelAuth(input.operationId)
    if (!cancelled) return { ...input, outcome: 'not_cancellable' }
    operation.cancelled = true
    return { ...input, outcome: 'cancelled' }
  }

  /**
   * Poll briefly for a durably persisted start instead of trusting one
   * microtask of settle time. The fire-and-forget completion design is
   * unchanged — run completion is never awaited here — and a provider that
   * never persists still fails closed as run_not_started once the grace
   * deadline passes.
   */
  private async awaitPersistedStart(
    runId: string,
    threadId: string,
    prompt: unknown,
    persistProof: 'running' | 'monotonic' = 'running'
  ): Promise<boolean> {
    const deadline = this.now() + HOST_PERSISTED_START_GRACE_MS
    while (!this.hasPersistedStart(runId, threadId, prompt, persistProof)) {
      if (this.now() >= deadline) return false
      await new Promise((resolve) => setTimeout(resolve, HOST_PERSISTED_START_POLL_MS))
    }
    return true
  }

  private hasPersistedStart(
    runId: string,
    threadId: string,
    prompt: unknown,
    persistProof: 'running' | 'monotonic' = 'running'
  ): boolean {
    if (typeof prompt !== 'string') return false
    // `hasBegun` is an in-memory Map.get (HostNodeProfileRunPort.ts) and is
    // already a conjunct of the result, so gating the record read on it is
    // exactly equivalent -- and it keeps a whole-record read out of every poll
    // taken before the provider has begun. `getThread` is UNCACHED: it stats,
    // reads and JSON.parses the entire thread record on every call, and
    // `awaitPersistedStart` polls this predicate every
    // HOST_PERSISTED_START_POLL_MS for up to HOST_PERSISTED_START_GRACE_MS.
    // Measured on a real 27.5MB thread that is ~125ms per poll, so the grace
    // window expired after 16 polls and failed a healthy run as
    // `run_not_started` -- while holding the global serial command window
    // (AppStoreHostAuthority) for the full two seconds.
    if (!this.runPort.hasBegun(runId, threadId)) return false
    const thread = this.options.store.getThread(threadId)
    const run = thread?.runs?.find((candidate) => candidate.runId === runId)
    // Flag-OFF / legacy waits require the row to still be running. The queued
    // path keeps monotonic start evidence across fast finish/cancel: a matching
    // persisted user message plus the run row is enough even if the provider
    // already completed before the first poll.
    const runStarted = persistProof === 'monotonic' ? Boolean(run) : run?.status === 'running'
    return Boolean(
      runStarted &&
      thread?.messages.some(
        (message) =>
          message.runId === runId && message.role === 'user' && message.content === prompt
      )
    )
  }

  /** Runs whose rejected start already carries a transcript notice. */
  private readonly rejectedStartNotices = new Set<string>()

  private terminalizeRejectedStart(runId: string, threadId: string, reason?: string): void {
    const summary = reason || 'Provider run start could not be durably acknowledged.'
    try {
      const thread = this.options.store.getThread(threadId)
      const run = thread?.runs?.find(
        (candidate) => candidate.runId === runId && candidate.provider === thread.provider
      )
      // A refusal before beginRun leaves no run row, but the user still needs
      // to read why nothing ran; the transcript notice does not depend on one.
      // The rejection path and the unproven-start path can both land here for
      // one run, so the notice is written once.
      if (thread && !this.rejectedStartNotices.has(runId)) {
        if (this.rejectedStartNotices.size >= 1_024) this.rejectedStartNotices.clear()
        this.rejectedStartNotices.add(runId)
        try {
          this.options.store.appendTranscript({
            threadId,
            runId,
            role: 'system',
            content: `Run failed · ${summary}`
          })
        } catch {
          // Best effort: the terminal run write below remains the authority.
        }
      }
      if (run?.status !== 'running') return
      this.options.store.updateRun({
        threadId,
        runId,
        status: 'failed',
        endedAt: new Date(this.now()).toISOString(),
        warningSummaries: [summary],
        errorCode: 'provider_failed'
      })
      this.interactions.cancelByRunId(runId, 'HostNodeInteractionRegistry: provider run failed')
    } catch {
      // This is best effort only; the tracked provider completion remains in
      // shutdown accounting and a fresh lease performs deterministic recovery.
    } finally {
      try {
        this.runPort.clearCancel(runId)
      } catch {
        // A later fresh profile lease still recovers a durable running row.
      }
    }
  }

  private sendSelectionIsCurrent(
    thread: {
      readonly providerId: string
      readonly modelId: string
      readonly reasoningId?: string
    },
    args: Record<string, unknown>,
    offers: HostProviderOffersProjection
  ): boolean {
    if (typeof args.offerRevision === 'string' && offers.offerRevision !== args.offerRevision) {
      return false
    }
    const modelId = args.model
    const reasoningId = args.reasoningEffort
    // A per-send selection may name any currently offered model — the client
    // picks among offers, it never nominates. Requiring equality with the
    // stored thread model would make the whole staged-selection wire field
    // dead: every real override was denied as a configuration mismatch.
    const model =
      typeof modelId === 'string'
        ? offers.models.find((m) => m.modelId === modelId && m.available)
        : undefined
    if (typeof modelId === 'string' && !model) return false
    if (typeof reasoningId === 'string') {
      const effectiveModel =
        model ?? offers.models.find((m) => m.modelId === thread.modelId && m.available)
      const reasoning = effectiveModel?.reasoning.find(
        (r) => r.reasoningId === reasoningId && r.available
      )
      if (!reasoning) return false
    }
    return true
  }

  private effectiveThread(
    thread: {
      readonly threadId: string
      readonly workspace: { readonly workspaceId: string; readonly canonicalPath: string }
      readonly providerId: string
      readonly modelId: string
      readonly reasoningId?: string
      readonly providerSessionId?: string
      readonly posture: { readonly postureId: string; readonly approvalMode: string }
    },
    args: Record<string, unknown>
  ): {
    readonly threadId: string
    readonly workspace: { readonly workspaceId: string; readonly canonicalPath: string }
    readonly providerId: string
    readonly modelId: string
    readonly reasoningId?: string
    readonly providerSessionId?: string
    readonly posture: { readonly postureId: string; readonly approvalMode: string }
  } | null {
    const offers = this.cachedProviderOffers(thread.providerId)
    if (!offers) return null
    if (!this.sendSelectionIsCurrent(thread, args, offers)) return null
    const modelId = typeof args.model === 'string' ? (args.model as string) : thread.modelId
    const reasoningId =
      typeof args.reasoningEffort === 'string'
        ? (args.reasoningEffort as string)
        : thread.reasoningId
    return {
      threadId: thread.threadId,
      workspace: thread.workspace,
      providerId: thread.providerId,
      modelId,
      ...(reasoningId !== undefined ? { reasoningId } : {}),
      ...(thread.providerSessionId ? { providerSessionId: thread.providerSessionId } : {}),
      posture: thread.posture
    }
  }

  private async awaitShutdown(): Promise<{
    readonly stopped: true
    readonly alreadyStopped: boolean
    readonly cancelledRuns: number
  }> {
    this.fullAccessGrants.clear()
    this.runAdmission.beginShutdown()
    this.queuedStartLifecycle?.beginShutdown()
    const cancelledRuns = this.runPort.cancelAll()
    const completions = [...this.runCompletions.values()]
    const dispatches = [...this.queuedDispatches.values()]
    await Promise.all([this.registry.shutdown(), this.interactions.shutdown()])
    if (dispatches.length) await this.awaitWithinShutdownTimeout(Promise.all(dispatches))
    if (completions.length) await this.awaitWithinShutdownTimeout(Promise.all(completions))
    return { stopped: true, alreadyStopped: false, cancelledRuns }
  }

  private async awaitWithinShutdownTimeout(completion: Promise<unknown>): Promise<void> {
    const timeoutMs = this.options.shutdownTimeoutMs ?? HOST_NODE_DOMAIN_SHUTDOWN_TIMEOUT_MS
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
      throw new Error('Host shutdown timeout must be a positive integer')
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        completion,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Host provider shutdown timed out')), timeoutMs)
          timer.unref?.()
        })
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  private notifyProjectionDirty(): void {
    this.options.onProjectionDirty?.()
  }
}

function actorFromContext(context: HostAuthorityCallContext): HostNodeInteractionActor {
  return {
    clientId: context.client.clientId,
    clientClass: context.client.clientClass,
    actorId: context.actor.actorId
  }
}
