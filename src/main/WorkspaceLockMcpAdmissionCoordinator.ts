import { isTeamOrderingTool, isTeamRoundId } from './team/TeamRound'
import { resolve } from 'node:path'
import { waitForWorkspaceLockStateChange } from './WorkspaceLockAvailability'
import { bindSharedWorkspaceActor, sharedWorkspaceOperationActive } from './sharedWorkspace/SharedWorkspaceSession'

import { resolveToolDispatchContractStrict } from '../shared/providerActionTaxonomy'
import type { ChatScope, EnsembleRunIdentity, ProviderId } from './store/types'
import {
  deriveGitLaneWritePaths,
  deriveWorkspaceMutationClaims,
  WorkspaceMutationClaimDerivationError
} from './WorkspaceMutationClaims'
import type { WorkspaceMutationCall } from './WorkspaceMutationClaims'
import type { ProviderNativeActionContext } from '../shared/providerActionTaxonomy'
import type {
  WorkspaceExternalMutationAuthorityReceipt,
  WorkspaceLockRuntime,
  WorkspaceLockRuntimeAcquireResult,
  WorkspaceLockRuntimeAcquireInput
} from './WorkspaceLockRuntime'
import type {
  CanonicalWorkspaceLockClaim,
  WorkspaceLockClaimRequest,
  WorkspaceLockOwner
} from './workLocks/WorkspaceLockTypes'

export interface WorkspaceLockMcpAdmissionContext {
  scope: ChatScope
  cwd: string
  workspacePath?: string
  appRunId?: string
  appChatId?: string
  ensembleRun?: EnsembleRunIdentity
}

export interface WorkspaceLockMcpAdmissionChat {
  ensemble?: { collaborationMode?: string }
  workspacePath?: string
  title?: string
}

export interface WorkspaceLockMcpOwnerIdentityQuery {
  runId: string
  provider: ProviderId
  chatId?: string
  laneId?: string
  participantId?: string
}

export interface WorkspaceLockMcpLaneScopeQuery {
  toolName: string
  workspacePath: string
  /**
   * Executor-derived targets. An empty array proves no workspace mutation;
   * undefined means derivation failed and must not be guessed.
   */
  resourcePaths?: readonly string[]
  /** Legacy single-target fallback used to reject an escaped external path. */
  resourcePath: string | undefined
}

export type WorkspaceLockMcpLaneScopeDecision = { ok: true } | { ok: false; reason: string }

export interface WorkspaceLockMcpProviderScopeAdmission {
  runId: string
  owner: WorkspaceLockOwner
  transitionId: string
  workspacePath: string
  worktreePath: string
}

export interface WorkspaceLockMcpProviderSubleaseInput {
  admission: WorkspaceLockMcpProviderScopeAdmission
  runtimeInput: WorkspaceLockRuntimeAcquireInput
}

export interface WorkspaceLockMcpAdmissionCoordinatorDependencies {
  getRuntime: () =>
    | (Pick<WorkspaceLockRuntime, 'acquire'> & Partial<Pick<WorkspaceLockRuntime, 'subscribe'>>)
    | null
  getRuntimeUnavailableReason?: () => string | null | undefined
  getChat: (chatId: string) => WorkspaceLockMcpAdmissionChat | null | undefined
  getOpaqueOwnerId: (query: WorkspaceLockMcpOwnerIdentityQuery) => string | null | undefined
  getProviderScopeAdmission: (
    query: WorkspaceLockMcpOwnerIdentityQuery
  ) => WorkspaceLockMcpProviderScopeAdmission | null | undefined
  acquireProviderScopeSublease: (
    input: WorkspaceLockMcpProviderSubleaseInput
  ) => Promise<WorkspaceLockRuntimeAcquireResult>
  validateLaneWriteScope: (
    runId: string,
    query: WorkspaceLockMcpLaneScopeQuery
  ) => WorkspaceLockMcpLaneScopeDecision | undefined
  markLaneBlocked: (runId: string, reason: string) => void
  encode: (payload: Readonly<Record<string, unknown>>) => string
  providerDisplayName: (provider: ProviderId) => string
}

export interface WorkspaceLockMcpAdmissionInput<
  Context extends WorkspaceLockMcpAdmissionContext = WorkspaceLockMcpAdmissionContext
> {
  context: Context
  provider: ProviderId
  toolName: string
  args: Record<string, unknown>
  /**
   * Pre-resolved exact executor resource. The coordinator passes these bytes to
   * lane validation unchanged and never guesses a target from another field.
   */
  resourcePath?: string
  externalMutationAuthority?: WorkspaceExternalMutationAuthorityReceipt
  executionPid?: number
  /**
   * Subprocess-capable broker operations persist a launching-child owner before
   * raw spawn. POSIX may additionally use an inert gate, but Windows safety
   * relies on this durable pre-spawn lifecycle.
   */
  ownerLifecycle?: 'run' | 'launching-child'
  /** Checked while a contended exact target is queued. */
  acquisitionStillWanted?: () => boolean
  /**
   * Audited approval authority for a shell command that cannot express a
   * lockable edit set. This admits no workspace claim; the caller must bind it
   * to the approved command/cwd arguments and retain the exact command receipt.
   */
  allowApprovedUnscopedShell?: boolean
  /**
   * A user-authored, HMAC-verified exact direct-argv rule. It is intentionally
   * separate from broad shell policy and one-shot approval. V1 admits its
   * opaque host process without claims only outside path-scoped Ensemble lanes.
   */
  exactCommandRuleAuthority?: boolean
  /**
   * Which authority produced `allowApprovedUnscopedShell`.
   *
   * `resolved-policy` is the run's standing tier/grant (broad-write presets
   * resolve `shellCommands: 'allow'`). `explicit-one-shot` is a user decision
   * on this exact invocation.
   *
   * They are NOT interchangeable for an opaque background process: a standing
   * tier cannot authorize starting one from inside a path-scoped writer lane,
   * because the process can write outside that lane's FILE scope. Only a
   * direct user approval can. Absent means `resolved-policy`.
   */
  unscopedProcessAuthority?: 'resolved-policy' | 'explicit-one-shot'
  /**
   * Provider-native provenance. Present when the mutation will be performed by
   * the provider's OWN tool and TaskWraith is admitting it at the permission
   * seam rather than executing it in the brokered critical section.
   *
   * `toolName` stays the CANONICAL catalog tool the native action resolved to,
   * so contract, lane validation, owner identity and acquisition all behave
   * exactly as they do for a brokered write -- that reuse is the point, because
   * a parallel native admission path would be a second place for lane scope to
   * silently stop binding. Only claim derivation differs: it resolves through
   * the provider's closed adapter, and promoteNativeHunkClaims demotes hunk
   * claims to whole-file ones, since TaskWraith cannot hold a hunk's
   * coordinates across a write it does not perform.
   */
  nativeMutation?: {
    /** The native action as the provider reported it, for strict resolution. */
    action: string
    nativeContext?: ProviderNativeActionContext
  }
}

export type WorkspaceLockMcpAdmission =
  | {
      ok: true
      owner?: WorkspaceLockOwner
      claims: WorkspaceLockClaimRequest[]
      canonicalClaims: CanonicalWorkspaceLockClaim[]
      claimsHeld: boolean
      acquiredTransitionId?: string
      releaseAfterOperation: boolean
      runtimeInput?: WorkspaceLockRuntimeAcquireInput
    }
  | {
      ok: false
      text: string
      reason: string
      code?: string
      laneId?: string
    }

/**
 * Main-process MCP admission adapter. Strict taxonomy, exact run/owner
 * identity, lane envelope validation and durable acquisition converge here;
 * executors receive only the structured result.
 */
export class WorkspaceLockMcpAdmissionCoordinator {
  constructor(private readonly deps: WorkspaceLockMcpAdmissionCoordinatorDependencies) {}

  /**
   * Generic in the CALLER's context, not in the class. Callers routinely pass a
   * context richer than the base — `WorkspaceLockMcpExecutionContext` adds
   * lifecycle and owner fields, and a caller may carry its own payload beyond
   * that. This method reads only base fields (scope, cwd, workspacePath,
   * appRunId, appChatId, ensembleRun) and neither stores the context nor
   * returns it, so the extra fields are opaque pass-through and the class has
   * no reason to carry a type parameter. Without the parameter here the input
   * silently resolves to its DEFAULT argument and excess-property checking
   * rejects every extended context at the call site.
   */
  async admit<Context extends WorkspaceLockMcpAdmissionContext = WorkspaceLockMcpAdmissionContext>(
    input: WorkspaceLockMcpAdmissionInput<Context>
  ): Promise<WorkspaceLockMcpAdmission> {
    let evidenceOwner: string | undefined
    if (sharedWorkspaceOperationActive() && input.toolName === 'read_file' && input.context.scope === 'workspace' && input.context.appRunId) {
      try { evidenceOwner = this.deps.getOpaqueOwnerId(this.ownerQuery(input, input.context.appRunId)) || undefined }
      catch { /* Missing bookkeeping identity does not deny a read. Mutation admission remains authoritative below. */ }
    }
    bindSharedWorkspaceActor(input.context, input.provider, input.toolName, evidenceOwner)
    const contract = resolveToolDispatchContractStrict(input.toolName, input.args)
    if (!contract.ok) {
      return this.denied(input.toolName, contract.reason, {
        code: contract.code
      })
    }
    if (isTeamOrderingTool(contract.effectiveToolName, input.args) &&
        (isTeamRoundId(input.context.ensembleRun?.roundId) ||
          (input.context.appChatId &&
            this.deps.getChat(input.context.appChatId)?.ensemble?.collaborationMode === 'team'))) {
      return this.denied(input.toolName, 'Team peers cannot direct or await Ensemble lanes.')
    }
    if (
      contract.lock !== 'workspace-paths' &&
      contract.lock !== 'workspace-repository' &&
      contract.lock !== 'workspace-runtime'
    ) {
      return {
        ok: true,
        claims: [],
        canonicalClaims: [],
        claimsHeld: false,
        releaseAfterOperation: false
      }
    }
    if (input.context.scope === 'global') {
      // A global chat is host-scoped BY DESIGN, not a broken workspace one:
      // `resolveGeminiMcpScopedPath` resolves absolute host paths for this scope
      // and its own error text asks for "a host path". There is therefore no
      // workspace for this authority to protect, and refusing here removed a
      // capability that shipped in 1.9.1 — a global chat could not run
      // `run_shell_command` at all.
      //
      // Admit with NO claims rather than denying. The mutation is still gated:
      // `mcpToolAlwaysPrompts` returns true for every global-scope tool
      // (McpRouteGuards.ts:64), so the approval at the gateway is raised with
      // `forcePrompt`, which is precisely the flag that suppresses session-YOLO,
      // standing workspace/session grants and bossman auto-approval. The human
      // sees every one of these, which is the trade for their being unlocked.
      return {
        ok: true,
        claims: [],
        canonicalClaims: [],
        claimsHeld: false,
        releaseAfterOperation: false
      }
    }

    const runId = exactRunId(input.context.appRunId)
    if (!runId) {
      const reason = `Workspace mutation ${input.toolName} has no exact run identity.`
      return this.denied(input.toolName, reason)
    }

    if (
      input.exactCommandRuleAuthority &&
      input.toolName === 'run_shell_command' &&
      !input.context.ensembleRun?.laneId
    ) {
      return {
        ok: true,
        claims: [],
        canonicalClaims: [],
        claimsHeld: false,
        releaseAfterOperation: false
      }
    }

    if (input.allowApprovedUnscopedShell && input.toolName === 'run_shell_command') {
      return {
        ok: true,
        claims: [],
        canonicalClaims: [],
        claimsHeld: false,
        releaseAfterOperation: false
      }
    }

    // A managed background process is opaque in the same way a shell command
    // is: claim derivation can only ever refuse it. Admitting with NO claims is
    // therefore the honest answer, but ONLY where an authority already covers
    // opaque effects.
    //
    // The lane carve-out is the load-bearing part. A standing tier authorizes
    // opaque effects across the whole workspace, which is strictly wider than a
    // path-scoped writer lane — so inside a lane, a tier alone must NOT admit,
    // or the lane's FILE scope silently stops binding. Falling through reaches
    // claim derivation, whose refusal now carries an async-access retry offer,
    // routing that seat to an explicit user approval instead of a dead end.
    if (input.allowApprovedUnscopedShell && input.toolName === 'start_background_process') {
      const laneScoped = Boolean(input.context.ensembleRun?.laneId)
      const explicitOneShot = input.unscopedProcessAuthority === 'explicit-one-shot'
      if (!laneScoped || explicitOneShot) {
        return {
          ok: true,
          claims: [],
          canonicalClaims: [],
          claimsHeld: false,
          releaseAfterOperation: false
        }
      }
    }

    const runtime = this.deps.getRuntime()
    if (!runtime) {
      const reason =
        this.deps.getRuntimeUnavailableReason?.() ||
        'Workspace-lock authority is not available; mutation was not started.'
      return this.denied(input.toolName, reason)
    }

    const effectiveWorkspacePath = resolve(input.context.workspacePath || input.context.cwd)
    const chat = input.context.appChatId ? this.deps.getChat(input.context.appChatId) : null
    const baseWorkspacePath = resolve(chat?.workspacePath || effectiveWorkspacePath)
    const laneId = input.context.ensembleRun?.laneId
    const mutation: WorkspaceMutationCall = input.nativeMutation
      ? {
          source: 'provider-native' as const,
          provider: input.provider,
          workspacePath: baseWorkspacePath,
          worktreePath: effectiveWorkspacePath,
          action: input.nativeMutation.action,
          ...(input.nativeMutation.nativeContext
            ? { nativeContext: input.nativeMutation.nativeContext }
            : {}),
          args: input.args
        }
      : {
          source: 'taskwraith-catalog' as const,
          provider: input.provider,
          workspacePath: baseWorkspacePath,
          worktreePath: effectiveWorkspacePath,
          action: input.toolName,
          args: input.args
        }
    let resourcePaths: readonly string[] | undefined
    try {
      resourcePaths =
        laneId && (input.toolName === 'git_stage' || input.toolName === 'git_commit')
          ? deriveGitLaneWritePaths(mutation)
          : (await deriveWorkspaceMutationClaims(mutation)).flatMap((claim) =>
              claim.targetPath ? [claim.targetPath] : []
            )
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : 'Workspace mutation scope derivation failed before admission.'
      return this.denied(input.toolName, reason, {
        code:
          error instanceof WorkspaceMutationClaimDerivationError
            ? error.code
            : 'claim_derivation_failed',
        laneId
      })
    }
    const scopeCheck = this.deps.validateLaneWriteScope(runId, {
      toolName: input.toolName,
      workspacePath: effectiveWorkspacePath,
      resourcePaths,
      resourcePath: input.resourcePath
    })
    if (scopeCheck && !scopeCheck.ok) {
      return this.denied(input.toolName, scopeCheck.reason, { laneId })
    }

    const ownerQuery = this.ownerQuery(input, runId)
    const providerScopeAdmission = this.deps.getProviderScopeAdmission(ownerQuery) || null
    const ownerInput = providerScopeAdmission
      ? exactProviderScopeOwner(
          providerScopeAdmission,
          ownerQuery,
          baseWorkspacePath,
          effectiveWorkspacePath,
          input.toolName,
          input.executionPid
        )
      : this.ownerInput(input, runId, chat, ownerQuery)
    if (!ownerInput.ok) {
      return this.denied(input.toolName, ownerInput.reason, {
        code: ownerInput.code,
        laneId
      })
    }
    const runtimeInput: WorkspaceLockRuntimeAcquireInput = {
      owner: ownerInput.owner,
      mutation: {
        ...mutation
      },
      externalMutationAuthority: input.externalMutationAuthority
    }
    const acquire = (): Promise<WorkspaceLockRuntimeAcquireResult> =>
      providerScopeAdmission
        ? this.deps.acquireProviderScopeSublease({
            admission: providerScopeAdmission,
            runtimeInput
          })
        : runtime.acquire(runtimeInput)
    const acquired = await acquireWorkspaceMutationWhenAvailable({
      runtime,
      acquire,
      stillWanted: input.acquisitionStillWanted || (() => true)
    })
    if (!acquired) {
      return this.denied(
        input.toolName,
        'Workspace mutation was cancelled while waiting for its exact edit scope.',
        { code: 'workspace_lock_cancelled', laneId }
      )
    }
    if (!acquired.ok) {
      return this.denied(input.toolName, acquired.message, {
        code: acquired.code,
        laneId
      })
    }
    if (providerScopeAdmission && !sameExactOwner(acquired.owner, providerScopeAdmission.owner)) {
      const reason = 'Provider-scope workspace-lock sublease returned a different exact owner.'
      return this.denied(input.toolName, reason, {
        code: 'owner_identity_unavailable',
        laneId
      })
    }

    bindSharedWorkspaceActor(
      input.context,
      input.provider,
      input.toolName,
      acquired.owner.lockOwnerId,
      input.nativeMutation ? 'provider-native' : 'broker'
    )
    return {
      ok: true,
      owner: acquired.claims.length ? acquired.owner : undefined,
      claims: acquired.claims,
      canonicalClaims: acquired.authority.leases.map((lease) => lease.claim),
      claimsHeld: acquired.claims.length > 0,
      ...(acquired.claims.length ? { acquiredTransitionId: acquired.authority.transitionId } : {}),
      releaseAfterOperation: true,
      runtimeInput
    }
  }

  private ownerInput(
    input: WorkspaceLockMcpAdmissionInput,
    runId: string,
    chat: WorkspaceLockMcpAdmissionChat | null | undefined,
    ownerQuery: WorkspaceLockMcpOwnerIdentityQuery
  ):
    | { ok: true; owner: WorkspaceLockRuntimeAcquireInput['owner'] }
    | { ok: false; code: string; reason: string } {
    const laneId = input.context.ensembleRun?.laneId
    const participantId = input.context.ensembleRun?.participantId
    if (
      input.executionPid !== undefined &&
      (!Number.isSafeInteger(input.executionPid) || input.executionPid <= 0)
    ) {
      return {
        ok: false,
        code: 'owner_identity_unavailable',
        reason: 'Workspace-lock execution PID must be a positive safe integer.'
      }
    }
    let lockOwnerId: string | null
    try {
      lockOwnerId = exactOpaqueOwnerId(this.deps.getOpaqueOwnerId(ownerQuery), runId)
    } catch (error) {
      return {
        ok: false,
        code: 'owner_identity_unavailable',
        reason:
          error instanceof Error
            ? error.message
            : 'Workspace-lock opaque owner identity is unavailable.'
      }
    }
    if (!lockOwnerId) {
      return {
        ok: false,
        code: 'owner_identity_unavailable',
        reason: `Workspace mutation ${input.toolName} has no exact opaque lock-owner identity.`
      }
    }
    return {
      ok: true,
      owner: {
        lockOwnerId,
        runId,
        ...(input.ownerLifecycle ? { lifecycle: input.ownerLifecycle } : {}),
        ...(laneId ? { laneId } : {}),
        ...(input.context.appChatId ? { chatId: input.context.appChatId } : {}),
        provider: input.provider,
        ...(participantId ? { participantId } : {}),
        displayName:
          input.context.ensembleRun?.role || this.deps.providerDisplayName(input.provider),
        ...(chat?.title ? { chatTitle: chat.title } : {}),
        ...(input.executionPid ? { executionPid: input.executionPid } : {})
      }
    }
  }

  private ownerQuery(
    input: WorkspaceLockMcpAdmissionInput,
    runId: string
  ): WorkspaceLockMcpOwnerIdentityQuery {
    return {
      runId,
      provider: input.provider,
      ...(input.context.appChatId ? { chatId: input.context.appChatId } : {}),
      ...(input.context.ensembleRun?.laneId ? { laneId: input.context.ensembleRun.laneId } : {}),
      ...(input.context.ensembleRun?.participantId
        ? { participantId: input.context.ensembleRun.participantId }
        : {})
    }
  }

  private denied(
    toolName: string,
    reason: string,
    details: { code?: string; laneId?: string } = {}
  ): WorkspaceLockMcpAdmission {
    return {
      ok: false,
      text: this.deps.encode({
        ok: false,
        tool: toolName,
        ...(details.code ? { code: details.code } : {}),
        error: reason,
        ...(details.laneId ? { laneId: details.laneId } : {})
      }),
      reason,
      ...(details.code ? { code: details.code } : {}),
      ...(details.laneId ? { laneId: details.laneId } : {})
    }
  }
}

export async function acquireWorkspaceMutationWhenAvailable(input: {
  runtime: Partial<Pick<WorkspaceLockRuntime, 'subscribe'>>
  acquire: () => Promise<WorkspaceLockRuntimeAcquireResult>
  stillWanted: () => boolean
}): Promise<WorkspaceLockRuntimeAcquireResult | null> {
  let result = await input.acquire()
  while (!result.ok && (result.code === 'conflict' || result.code === 'authority_busy')) {
    if (!input.stillWanted()) return null
    await waitForWorkspaceLockStateChange(input.runtime, input.stillWanted)
    if (!input.stillWanted()) return null
    result = await input.acquire()
  }
  return result
}

function exactRunId(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  return value.trim()
}

function exactOpaqueOwnerId(value: string | null | undefined, runId: string): string | null {
  if (value === null || value === undefined || value === '') return null
  if (value !== value.trim() || value.includes('\u0000') || value.length > 256 || value === runId) {
    throw new Error('Workspace-lock opaque owner identity is malformed.')
  }
  return value
}

function exactProviderScopeOwner(
  admission: WorkspaceLockMcpProviderScopeAdmission,
  query: WorkspaceLockMcpOwnerIdentityQuery,
  workspacePath: string,
  worktreePath: string,
  toolName: string,
  executionPid: number | undefined
):
  | { ok: true; owner: WorkspaceLockRuntimeAcquireInput['owner'] }
  | { ok: false; code: string; reason: string } {
  const owner = admission.owner
  if (
    admission.runId !== query.runId ||
    owner.runId !== query.runId ||
    owner.provider !== query.provider ||
    (owner.chatId || undefined) !== query.chatId ||
    (owner.laneId || undefined) !== query.laneId ||
    (owner.participantId || undefined) !== query.participantId ||
    owner.lifecycle !== 'child' ||
    !owner.lockOwnerId ||
    owner.lockOwnerId !== owner.lockOwnerId.trim() ||
    owner.lockOwnerId.includes('\u0000') ||
    owner.lockOwnerId.length > 256 ||
    owner.lockOwnerId === query.runId ||
    !Number.isSafeInteger(owner.pid) ||
    owner.pid <= 0 ||
    !owner.processBirthIdentity ||
    !admission.transitionId ||
    (executionPid !== undefined && executionPid !== owner.pid) ||
    resolve(admission.workspacePath) !== workspacePath ||
    resolve(admission.worktreePath) !== worktreePath
  ) {
    return {
      ok: false,
      code: 'owner_identity_unavailable',
      reason: `Workspace mutation ${toolName} does not match its exact provider-scope lock admission.`
    }
  }
  return {
    ok: true,
    owner: {
      lockOwnerId: owner.lockOwnerId,
      runId: owner.runId,
      ...(owner.laneId ? { laneId: owner.laneId } : {}),
      ...(owner.chatId ? { chatId: owner.chatId } : {}),
      ...(owner.provider ? { provider: owner.provider } : {}),
      ...(owner.participantId ? { participantId: owner.participantId } : {}),
      ...(owner.displayName ? { displayName: owner.displayName } : {}),
      ...(owner.chatTitle ? { chatTitle: owner.chatTitle } : {}),
      executionPid: owner.pid
    }
  }
}

function sameExactOwner(left: WorkspaceLockOwner, right: WorkspaceLockOwner): boolean {
  return (
    left.lockOwnerId === right.lockOwnerId &&
    left.runId === right.runId &&
    (left.lifecycle || 'run') === (right.lifecycle || 'run') &&
    left.pid === right.pid &&
    left.processBirthIdentity === right.processBirthIdentity
  )
}
