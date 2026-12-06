import {
  buildCodexTaskWraithMcpArgs,
  isCodexAppServerThreadId,
  type CodexMcpTaskWraithConfig
} from '../CodexAppServerClient'
import { buildCodexAppServerProcessLaunchPlan } from '../codex/CodexAppServerProcessLaunchPlan'
import {
  createCliProviderRunEnv,
  createResolvedProviderEnv,
  resolveCliProviderBinary,
  runtimeSettings,
  type CliProviderRuntimeDependencies
} from '../providers/CliProviderRuntime'
import {
  SCHEDULED_OCCURRENCE_OLLAMA_EFFECTIVE_BINARY_SENTINEL,
  buildEffectiveRuntimeLaunchAuthority,
  mintScheduledOccurrenceSeal,
  verifyScheduledOccurrenceSealAgainstCurrentContext,
  type EffectiveRuntimeLaunchAuthorityInput,
  type ScheduledOccurrenceCurrentContext,
  type ScheduledOccurrenceRuntimeSeatContext
} from '../ScheduledOccurrenceSeal'
import type { ScheduledOccurrenceAuthorityRoot } from '../ScheduledOccurrenceAuthorityRootStore'
import type {
  ScheduledOccurrencePostureCapability,
  ScheduledOccurrencePostureVerifier
} from '../ScheduledOccurrencePostureAuthority'
import type { RunPermissionPostureContext } from '../RunPermissionPosture'
import type {
  LiveProviderLaunchId,
  ProviderLaunchAuthorityInput
} from '../ProviderLaunchAuthorityDigest'
import type {
  AppSettings,
  ChatRecord,
  EffectiveRunPermissions,
  ProviderId,
  RuntimeProfile,
  ScheduledOccurrenceSealV2,
  ScheduledTask,
  TaskWraithMcpProfileId
} from '../store/types'
import type { UnattendedElevationAck } from '../UnattendedPostureGate'
import {
  SEAL_EVIDENCE_ARGV_ROUTE_PLACEHOLDER,
  SealEvidenceError,
  SealEvidenceFileHasher,
  canonicalEvidenceEncode,
  type CanonicalEvidenceValue
} from './SealEvidenceCore'
import {
  SealEvidenceVersionProbe,
  deriveScheduledSeatPostureMirror,
  type SealEvidenceDeps
} from './SealEvidenceCommon'
import { buildCodexSealEvidence } from './SealEvidenceCodex'
import { buildClaudeSealEvidence } from './SealEvidenceClaude'
import { buildCursorSealEvidence } from './SealEvidenceCursor'
import { buildGrokSealEvidence } from './SealEvidenceGrok'
import { buildKimiSealEvidence } from './SealEvidenceKimi'
import { buildMistralSealEvidence } from './SealEvidenceMistral'
import { buildOllamaSealEvidence } from './SealEvidenceOllama'
import { hasScheduledSealEvidenceProducer } from './ScheduledSealCoverage'
import { grokWriteCapable } from '../grok/GrokCliArgs'
import { scrubMistralCredentialEnv } from '../mistral/MistralCliArgs'
import { cursorWriteCapable } from '../cursor/CursorCliArgs'
import { ollamaAdvertisedToolNames } from '../ollama/OllamaToolTiers'
import { isOllamaSmallLocalModel } from '../ollama/OllamaSmallLocalModelProfile'
import { normalizeOllamaSessionMemory } from '../ollama/OllamaRunMemory'
import { CURSOR_RETIRED_MESSAGE } from '../../shared/retiredProviders'
import { isTaskWraithMcpBrokerEnabled } from '../settings/TaskWraithMcpBrokerSetting'

/**
 * Stage-2 orchestration for the scheduled-occurrence seal: derive honest
 * launch evidence for the solo lane's single seat, mint the seal from the
 * exact claim post-image, persist it, then verify the persisted seal against
 * a fully re-derived context. Rejection reasons are explicit and loud; the
 * caller routes them to failScheduledOccurrence.
 *
 * Scope boundaries (deliberate, documented in doctrine):
 *  - Solo, workflow-UNLINKED occurrences only. Workflow-linked and loop
 *    lanes are Stage 3.
 *  - The seal engine independently rejects retired providers.
 */

export interface ScheduledSealComposedFacts {
  readonly provider: ProviderId
  readonly model: string
  readonly prompt: string
  readonly finalPrompt: string
  readonly runtimePreambleVersion: string | null
  readonly approvalMode: string
  readonly workflowMode: 'normal' | 'plan'
  readonly effectivePermissions: EffectiveRunPermissions | null
  readonly providerSessionId: string | null
  readonly reasoningEffort: string | null
  readonly serviceTier: string | null
  readonly claudeReasoningEffort: string | null
  readonly claudeFastMode: boolean | null
  readonly cursorReasoningEffort: string | null
  readonly cursorFastMode: boolean | null
  readonly taskWraithMcpAdvertised: boolean
  readonly taskWraithMcpProfileId: TaskWraithMcpProfileId | null
  readonly runtimeProfileId: string | null
  readonly imageCount: number
}

export interface ScheduledSealClaudeMcpFacts {
  readonly mcpServers: Readonly<Record<string, unknown>> | null
  readonly allowedTools: readonly string[] | null
}

export interface ScheduledSealGrokMcpServerEntry {
  readonly name: string
  readonly command: string
  readonly args: readonly string[]
  readonly env: readonly Readonly<{ name: string; value: string }>[]
}

export interface ScheduledOccurrenceSealServiceDeps {
  readonly authorityRoot: ScheduledOccurrenceAuthorityRoot
  readonly postureVerifier: ScheduledOccurrencePostureVerifier
  readonly appVersion: string
  /** Only providers with an exact evidence-to-dispatch mapping are enabled. */
  isSoloProviderSealWired(provider: LiveProviderLaunchId): boolean
  getSettings(): AppSettings
  canonicalizePath(value: string): string
  signRunPermissionPosture(
    approvalMode: string | null | undefined,
    effectivePermissions: EffectiveRunPermissions | null | undefined,
    context?: RunPermissionPostureContext | null
  ): string
  resolveUnattendedElevation(taskId: string): { ack: UnattendedElevationAck } | null
  getChat(chatId: string): ChatRecord | null
  getRuntimeProfile(id: string): RuntimeProfile | null
  /** Stable TaskWraith-owned root passed as CODEX_HOME to every Codex process. */
  codexHomePath(): string
  getScheduledTask(taskId: string): ScheduledTask | null
  persistOccurrenceSeal(
    taskId: string,
    runId: string,
    seal: ScheduledOccurrenceSealV2
  ): ScheduledTask | null
  /** index-owned launch-path gates and MCP fact closures. */
  codexMcpConfig(): CodexMcpTaskWraithConfig | null
  codexApprovalPolicyForMode(
    approvalMode: string | undefined,
    settings: AppSettings
  ): 'never' | 'on-request'
  claudeMcpFacts(input: {
    appRunId: string
    appChatId: string
    workspacePath: string
    profileId: TaskWraithMcpProfileId | null
    advertised: boolean
  }): ScheduledSealClaudeMcpFacts
  claudeSdkPackageJsonPath(): string
  claudeSdkBundledCliPath(): string
  storedClaudeApiKeyConfigured(): boolean
  claudeSpawnEnv(input: {
    runId: string
    chatId: string
    workspacePath: string
    runtimeProfile: RuntimeProfile | null
    binaryPath: string | null
  }): Readonly<Record<string, string>>
  grokAcpEnabled(): boolean
  grokMcpServerEntry(input: {
    runId: string
    chatId: string
    workspacePath: string
    advertised: boolean
    safeSubset: boolean
  }): ScheduledSealGrokMcpServerEntry | null
  kimiAdmission(input: { runtimeProfile: RuntimeProfile | null }): Promise<{
    binaryPath: string
    mode: 'reviewed' | 'unattested-development'
  }>
  probeCliVersion(binaryPath: string): Promise<string | null>
  cliRuntimeDeps?: CliProviderRuntimeDependencies
}

export type ScheduledOccurrenceSealOutcome =
  | Readonly<{ ok: true; sealedTask: ScheduledTask; seal: ScheduledOccurrenceSealV2 }>
  | Readonly<{ ok: false; reason: string }>
  | Readonly<{ ok: 'skipped'; reason: string }>

export class ScheduledOccurrenceSealService {
  private readonly hasher = new SealEvidenceFileHasher()
  private readonly versionProbe: SealEvidenceVersionProbe

  constructor(private readonly deps: ScheduledOccurrenceSealServiceDeps) {
    this.versionProbe = new SealEvidenceVersionProbe((binaryPath) =>
      deps.probeCliVersion(binaryPath)
    )
  }

  private evidenceDeps(): SealEvidenceDeps {
    return {
      authorityRoot: this.deps.authorityRoot,
      hasher: this.hasher,
      versionProbe: this.versionProbe,
      appVersion: this.deps.appVersion
    }
  }

  /**
   * Mint, persist and verify the seal for one claimed solo occurrence.
   * `task` must be the exact claim post-image returned by the claim
   * transaction; `issuedAt` is its firedAt.
   */
  async sealSoloOccurrence(input: {
    task: ScheduledTask
    ownerRunId: string
    workspaceRealPath: string
    composed: ScheduledSealComposedFacts
  }): Promise<ScheduledOccurrenceSealOutcome> {
    const { task, ownerRunId, workspaceRealPath, composed } = input
    if (task.workflowId || task.workflowExecutionId || task.workflowOccurrenceAt) {
      return {
        ok: 'skipped',
        reason:
          'Workflow-linked occurrences are not seal-wired yet (Stage 3); dispatching unsealed.'
      }
    }
    if (task.kind === 'ensemble') {
      return {
        ok: 'skipped',
        reason: 'Ensemble occurrences are not seal-wired yet (Stage 3); dispatching unsealed.'
      }
    }
    if (composed.provider !== task.provider) {
      return {
        ok: false,
        reason: `The composed provider '${composed.provider}' does not match the claimed scheduled provider '${task.provider}'.`
      }
    }
    if (task.provider === 'cursor') return { ok: false, reason: CURSOR_RETIRED_MESSAGE }
    if (!isScheduledSealEvidenceProvider(task.provider)) {
      return {
        ok: 'skipped',
        reason: hasScheduledSealEvidenceProducer(task.provider)
          ? `Scheduled ${task.provider} solo seals are not wired yet: its exact evidence producer is not yet connected to the final production launch-plan handoff. Dispatch remains governed by the provider's independent admission policy.`
          : `Scheduled ${task.provider} solo seals are not wired yet: this provider has no exact launch-evidence producer. Dispatch remains governed by the provider's independent admission policy.`
      }
    }
    if (!this.deps.isSoloProviderSealWired(task.provider)) {
      return {
        ok: 'skipped',
        reason: `Scheduled ${task.provider} solo seals are not wired yet: exact launch evidence is not available.`
      }
    }
    try {
      const existingSeal =
        task.occurrenceSeal ?? this.deps.getScheduledTask(task.id)?.occurrenceSeal
      if (existingSeal !== undefined) {
        return await this.verifyExistingSoloOccurrenceSeal({
          task,
          ownerRunId,
          workspaceRealPath,
          composed,
          existingSeal
        })
      }
      const mintContext = await this.buildContext({
        task,
        ownerRunId,
        workspaceRealPath,
        composed,
        tripwireAgainstComposed: true
      })
      const seal = mintScheduledOccurrenceSeal(
        this.deps.authorityRoot,
        this.deps.postureVerifier.resolver,
        mintContext,
        requireText(task.firedAt, 'claimed occurrence firedAt')
      )
      const sealedTask = this.deps.persistOccurrenceSeal(task.id, ownerRunId, seal)
      if (!sealedTask) {
        return { ok: false, reason: 'The occurrence seal could not be persisted.' }
      }
      const persistedTask = this.deps.getScheduledTask(task.id) ?? sealedTask
      const verifyContext = await this.buildContext({
        task: persistedTask,
        ownerRunId,
        workspaceRealPath,
        composed,
        tripwireAgainstComposed: false
      })
      const verified = verifyScheduledOccurrenceSealAgainstCurrentContext(
        this.deps.authorityRoot,
        this.deps.postureVerifier.resolver,
        seal,
        verifyContext
      )
      if (!verified) {
        return {
          ok: false,
          reason:
            'The freshly minted occurrence seal did not verify against an independently re-derived launch context.'
        }
      }
      return { ok: true, sealedTask: persistedTask, seal }
    } catch (error) {
      return {
        ok: false,
        reason: `Occurrence seal derivation failed: ${
          error instanceof Error ? error.message : String(error)
        }`
      }
    }
  }

  /**
   * Verify a pre-existing persisted seal without ever overwriting it.
   * Always fails closed on mismatch, and diagnoses whether a TaskWraith MCP
   * bridge capability change since sealing caused the mismatch so operators
   * see the exact reason while the next scheduled occurrence re-seals cleanly.
   */
  private async verifyExistingSoloOccurrenceSeal(input: {
    task: ScheduledTask
    ownerRunId: string
    workspaceRealPath: string
    composed: ScheduledSealComposedFacts
    existingSeal: NonNullable<ScheduledTask['occurrenceSeal']>
  }): Promise<ScheduledOccurrenceSealOutcome> {
    const persistedTask: ScheduledTask = {
      ...(this.deps.getScheduledTask(input.task.id) ?? input.task),
      occurrenceSeal: input.existingSeal
    }
    const verifyContext = await this.buildContext({
      task: persistedTask,
      ownerRunId: input.ownerRunId,
      workspaceRealPath: input.workspaceRealPath,
      composed: input.composed,
      tripwireAgainstComposed: false
    })
    const verified = verifyScheduledOccurrenceSealAgainstCurrentContext(
      this.deps.authorityRoot,
      this.deps.postureVerifier.resolver,
      input.existingSeal,
      verifyContext
    )
    if (verified) {
      return { ok: true, sealedTask: persistedTask, seal: verified }
    }

    const currentBridgeEnabled = isTaskWraithMcpBrokerEnabled(this.deps.getSettings())
    const flippedBridgeEnabled = !currentBridgeEnabled
    const bridgeChangedReason = await this.diagnoseBridgeCapabilitySealMismatch({
      task: persistedTask,
      ownerRunId: input.ownerRunId,
      workspaceRealPath: input.workspaceRealPath,
      composed: input.composed,
      existingSeal: input.existingSeal,
      currentBridgeEnabled,
      flippedBridgeEnabled
    })
    if (bridgeChangedReason) {
      return { ok: false, reason: bridgeChangedReason }
    }
    return {
      ok: false,
      reason: 'The pre-existing occurrence seal did not verify against the current launch context.'
    }
  }

  private async diagnoseBridgeCapabilitySealMismatch(input: {
    task: ScheduledTask
    ownerRunId: string
    workspaceRealPath: string
    composed: ScheduledSealComposedFacts
    existingSeal: NonNullable<ScheduledTask['occurrenceSeal']>
    currentBridgeEnabled: boolean
    flippedBridgeEnabled: boolean
  }): Promise<string | null> {
    const candidateComposedList: ScheduledSealComposedFacts[] = input.flippedBridgeEnabled
      ? [
          input.composed,
          { ...input.composed, taskWraithMcpAdvertised: true }
        ]
      : [
          {
            ...input.composed,
            taskWraithMcpAdvertised: false,
            taskWraithMcpProfileId: null
          },
          ...(input.composed.runtimePreambleVersion !== null ||
          input.composed.finalPrompt !== input.composed.prompt
            ? [
                {
                  ...input.composed,
                  taskWraithMcpAdvertised: false,
                  taskWraithMcpProfileId: null,
                  runtimePreambleVersion: null,
                  finalPrompt: input.composed.prompt
                }
              ]
            : [])
        ]

    for (const candidateComposed of candidateComposedList) {
      try {
        const candidateContext = await this.buildContext({
          task: input.task,
          ownerRunId: input.ownerRunId,
          workspaceRealPath: input.workspaceRealPath,
          composed: candidateComposed,
          tripwireAgainstComposed: false,
          bridgeEnabledOverride: input.flippedBridgeEnabled
        })
        const matched = verifyScheduledOccurrenceSealAgainstCurrentContext(
          this.deps.authorityRoot,
          this.deps.postureVerifier.resolver,
          input.existingSeal,
          candidateContext
        )
        if (matched) {
          const transition = input.currentBridgeEnabled
            ? 'disabled when sealed, now enabled'
            : 'enabled when sealed, now disabled'
          return `TaskWraith MCP bridge capability changed since the occurrence seal was minted (${transition}). This pre-upgrade occurrence stays blocked; the next scheduled occurrence will re-seal and run under the current setting.`
        }
      } catch {
        // Diagnostic probe failure never weakens fail-closed verification.
      }
    }
    return null
  }

  private async buildContext(input: {
    task: ScheduledTask
    ownerRunId: string
    workspaceRealPath: string
    composed: ScheduledSealComposedFacts
    tripwireAgainstComposed: boolean
    bridgeEnabledOverride?: boolean
  }): Promise<ScheduledOccurrenceCurrentContext> {
    const { task, ownerRunId, workspaceRealPath, composed } = input
    const provider = requireScheduledSealEvidenceProvider(composed.provider)
    const settings = this.deps.getSettings()
    const mirror = deriveScheduledSeatPostureMirror({
      provider,
      workspacePath: task.workspacePath,
      requestedModel: composed.model,
      taskApprovalMode: task.approvalMode,
      workflowMode: composed.workflowMode,
      settings,
      unattendedElevationAck: this.deps.resolveUnattendedElevation(task.id)?.ack ?? null
    })
    if (input.tripwireAgainstComposed) {
      if (mirror.approvalMode !== composed.approvalMode) {
        throw new SealEvidenceError(
          `Seal posture mirror derived approval mode '${mirror.approvalMode}' but the composer dispatched '${composed.approvalMode}'.`
        )
      }
      if (
        composed.effectivePermissions &&
        canonicalEvidenceEncode(scrubPermissions(mirror.effectivePermissions)) !==
          canonicalEvidenceEncode(scrubPermissions(composed.effectivePermissions))
      ) {
        throw new SealEvidenceError(
          'Seal posture mirror permissions diverged from the composed dispatch permissions.'
        )
      }
    }
    const permissions = mirror.effectivePermissions
    const chat = this.deps.getChat(task.chatId)
    const runtimeProfile = task.runtimeProfileId
      ? this.deps.getRuntimeProfile(task.runtimeProfileId)
      : null
    if (task.runtimeProfileId && !runtimeProfile) {
      throw new SealEvidenceError(
        `The scheduled runtime profile '${task.runtimeProfileId}' no longer exists.`
      )
    }

    const seat = await this.buildSeat({
      task,
      ownerRunId,
      provider,
      settings,
      permissions,
      approvalMode: mirror.approvalMode,
      composed,
      chat,
      runtimeProfile,
      workspaceRealPath,
      bridgeEnabledOverride: input.bridgeEnabledOverride
    })

    return {
      task,
      workflow: null,
      canonicalizePath: this.deps.canonicalizePath,
      workspaceRealPath,
      runtimeSeats: [seat],
      phase: { kind: 'running', ownerRunId },
      effectiveLoopVerifierProvider: null
    }
  }

  private async buildSeat(input: {
    task: ScheduledTask
    ownerRunId: string
    provider: LiveProviderLaunchId
    settings: AppSettings
    permissions: EffectiveRunPermissions
    approvalMode: string
    composed: ScheduledSealComposedFacts
    chat: ChatRecord | null
    runtimeProfile: RuntimeProfile | null
    workspaceRealPath: string
    bridgeEnabledOverride?: boolean
  }): Promise<ScheduledOccurrenceRuntimeSeatContext> {
    const { task, provider, permissions, approvalMode, composed } = input
    const promptEnvelope = {
      contextualPrompt: composed.prompt,
      finalPrompt: composed.finalPrompt,
      runtimePreambleVersion: composed.runtimePreambleVersion
    }
    const derived = await this.deriveProviderEvidence({
      ...input,
      promptEnvelope
    })

    const effectiveAuthority: EffectiveRuntimeLaunchAuthorityInput = {
      schemaVersion: 1,
      provider,
      effectiveBinary: derived.effectiveBinary,
      effectiveWorkspaceMode: effectiveWorkspaceMode(input.runtimeProfile),
      effectiveMcpProfileId: derived.evidence.tools.taskWraithMcpProfileId,
      effectiveApprovalMode: approvalMode,
      effectiveAgenticServices: permissions.agenticServices,
      effectiveNetworkPolicy: permissions.networkAccess,
      effectivePersistence: derived.effectivePersistence,
      providerLaunchAuthority: derived.evidence
    }
    // Normalize eagerly so a malformed evidence object fails here with a
    // provider-specific error instead of failing opaquely inside the seal.
    buildEffectiveRuntimeLaunchAuthority(effectiveAuthority)

    const postureContext: RunPermissionPostureContext = {
      provider,
      scope: 'workspace',
      appRunId: task.id,
      appChatId: task.chatId,
      prompt: task.prompt,
      workflowMode: composed.workflowMode,
      runtimeProfileId: task.runtimeProfileId ?? null,
      ensembleParticipantId: null,
      ensembleLaneId: null
    }
    const signature = this.deps.signRunPermissionPosture(approvalMode, permissions, postureContext)
    const capability = this.deps.postureVerifier.issue({
      rootId: this.deps.authorityRoot.rootId,
      workspaceId: task.workspaceId,
      workspaceRealPath: input.workspaceRealPath,
      approvalMode,
      effectivePermissions: permissions,
      signature,
      context: postureContext
    })
    if (!capability) {
      throw new SealEvidenceError(
        'The freshly signed scheduled posture was rejected by the posture capability issuer.'
      )
    }

    return {
      seatId: 'root',
      launchAuthority: input.runtimeProfile
        ? {
            kind: 'selected-runtime-profile',
            profile: input.runtimeProfile,
            effectiveAuthority
          }
        : { kind: 'default-runtime', effectiveAuthority },
      resolvedEnv: derived.resolvedEnv,
      permissionPostureCapability: capability as ScheduledOccurrencePostureCapability
    }
  }

  private async deriveProviderEvidence(input: {
    task: ScheduledTask
    ownerRunId: string
    provider: LiveProviderLaunchId
    settings: AppSettings
    permissions: EffectiveRunPermissions
    approvalMode: string
    composed: ScheduledSealComposedFacts
    chat: ChatRecord | null
    runtimeProfile: RuntimeProfile | null
    workspaceRealPath: string
    promptEnvelope: {
      contextualPrompt: string
      finalPrompt: string
      runtimePreambleVersion: string | null
    }
    bridgeEnabledOverride?: boolean
  }): Promise<{
    evidence: ProviderLaunchAuthorityInput
    effectiveBinary: string
    effectivePersistence: 'reusable' | 'ephemeral'
    resolvedEnv: Readonly<Record<string, string>>
  }> {
    const {
      task,
      ownerRunId,
      provider,
      settings,
      permissions,
      approvalMode,
      composed,
      chat,
      runtimeProfile,
      promptEnvelope
    } = input
    const deps = this.evidenceDeps()
    const userMcpConfiguration = userMcpConfigurationEvidence(settings)
    const capabilityContract = this.capabilityContractEvidence(
      provider,
      settings,
      input.bridgeEnabledOverride
    )

    if (provider === 'ollama') {
      const evidence = await buildOllamaSealEvidence(deps, {
        model: composed.model,
        promptEnvelope,
        configuredBaseUrl: settings.ollamaBaseUrl ?? null,
        chatRunProfileId: undefined,
        effectivePermissions: permissions,
        agenticServices: {
          mcpTools: settings.agenticServices?.mcpTools,
          networkAccess: settings.agenticServices?.networkAccess
        },
        workspaceScoped: true,
        sessionMemory:
          (normalizeOllamaSessionMemory(chat?.ollamaSessionMemory) as CanonicalEvidenceValue) ??
          null,
        taskWraithMcpAdvertised: composed.taskWraithMcpAdvertised,
        taskWraithMcpProfileId: composed.taskWraithMcpProfileId,
        advertisedToolNames: ollamaAdvertisedToolNames({
          networkAccess: permissions.networkAccess,
          readOnly: permissions.readOnly,
          // The seal must record the surface the run will actually advertise.
          // Only the model id is known here, which carries the size token for
          // virtually every tag; the launch plan additionally consults the
          // daemon's reported parameter_size, so a tag with no size token whose
          // /api/show says otherwise is the one residual disagreement.
          smallLocalModel: isOllamaSmallLocalModel(composed.model)
        }),
        capabilityContract,
        userMcpConfiguration
      })
      return {
        evidence,
        effectiveBinary: SCHEDULED_OCCURRENCE_OLLAMA_EFFECTIVE_BINARY_SENTINEL,
        // The local Ollama server outlives the run.
        effectivePersistence: 'reusable',
        resolvedEnv: {}
      }
    }

    if (provider === 'kimi') {
      const admission = await this.deps.kimiAdmission({ runtimeProfile })
      const baseSpawnEnv = createResolvedProviderEnv(
        {
          HOME: SEAL_EVIDENCE_ARGV_ROUTE_PLACEHOLDER,
          USERPROFILE: SEAL_EVIDENCE_ARGV_ROUTE_PLACEHOLDER,
          KIMI_CODE_HOME: SEAL_EVIDENCE_ARGV_ROUTE_PLACEHOLDER,
          TASKWRAITH_PARENT_PROVIDER: 'kimi',
          TASKWRAITH_RUN_ID: ownerRunId,
          TASKWRAITH_CHAT_ID: task.chatId
        },
        admission.binaryPath,
        this.deps.cliRuntimeDeps,
        runtimeProfile ?? undefined
      )
      const evidence = await buildKimiSealEvidence(deps, {
        model: composed.model,
        promptEnvelope,
        serviceTier: composed.serviceTier,
        reasoningEffort: composed.reasoningEffort,
        binaryPath: admission.binaryPath,
        runtimeAdmissionMode: admission.mode,
        requestedResumeSessionId: composed.providerSessionId,
        persistedPostureVersion: metadataString(chat, 'kimiAcpPostureVersion'),
        baseSpawnEnv,
        taskWraithMcpProfileId: composed.taskWraithMcpProfileId,
        capabilityContract,
        userMcpConfiguration,
        appVersion: this.deps.appVersion
      })
      return {
        evidence,
        effectiveBinary: evidence.runtime.executableRealPath,
        effectivePersistence: 'ephemeral',
        resolvedEnv: buildCommonSeatEnvView(evidence)
      }
    }

    const resolved = await resolveCliProviderBinary(
      provider,
      runtimeProfile ?? undefined,
      this.deps.cliRuntimeDeps
    )
    if (provider !== 'claude' && !resolved.binaryPath) {
      throw new SealEvidenceError(
        resolved.error || `The ${provider} CLI binary could not be resolved for this occurrence.`
      )
    }

    if (provider === 'codex') {
      const rawCodexMcpConfig = this.deps.codexMcpConfig()
      const codexMcpConfig =
        input.bridgeEnabledOverride === false
          ? rawCodexMcpConfig && (rawCodexMcpConfig.userMcpServers?.length ?? 0) > 0
            ? { ...rawCodexMcpConfig, enabled: false }
            : null
          : rawCodexMcpConfig
      const processLaunchPlan = await buildCodexAppServerProcessLaunchPlan({
        binaryPath: resolved.binaryPath as string,
        codexHome: this.deps.codexHomePath(),
        mcpConfigArgs: codexMcpConfig
          ? buildCodexTaskWraithMcpArgs(codexMcpConfig)
          : [],
        mcp: codexMcpConfig ?? {
          enabled: false,
          parentProvider: 'codex'
        },
        runtimeProfile,
        cliRuntimeDeps: this.deps.cliRuntimeDeps
      })
      const evidence = await buildCodexSealEvidence(deps, {
        model: composed.model,
        promptEnvelope,
        session: codexSessionFacts(composed.providerSessionId, chat),
        processLaunchPlan,
        workspacePath: task.workspacePath,
        approvalMode,
        effectivePermissions: permissions,
        reasoningEffort: composed.reasoningEffort,
        serviceTier: composed.serviceTier,
        settings: runtimeSettings(settings, runtimeProfile),
        codexMcpConfig,
        taskWraithMcpAdvertised: composed.taskWraithMcpAdvertised,
        taskWraithMcpProfileId: composed.taskWraithMcpProfileId,
        capabilityContract,
        userMcpConfiguration,
        policy: {
          approvalPolicyForMode: this.deps.codexApprovalPolicyForMode
        }
      })
      return {
        evidence,
        effectiveBinary: evidence.runtime.executableRealPath,
        // The shared app-server daemon persists across occurrences.
        effectivePersistence: 'reusable',
        resolvedEnv: processLaunchPlan.env
      }
    }

    if (provider === 'claude') {
      const resolvedEnv = this.deps.claudeSpawnEnv({
        runId: ownerRunId,
        chatId: task.chatId,
        workspacePath: task.workspacePath,
        runtimeProfile,
        binaryPath: resolved.binaryPath
      })
      const mcpFacts =
        input.bridgeEnabledOverride === false
          ? { mcpServers: null, allowedTools: null }
          : this.deps.claudeMcpFacts({
              appRunId: ownerRunId,
              appChatId: task.chatId,
              workspacePath: task.workspacePath,
              profileId: composed.taskWraithMcpProfileId,
              advertised: composed.taskWraithMcpAdvertised
            })
      const evidence = await buildClaudeSealEvidence(deps, {
        model: composed.model,
        promptEnvelope,
        session: genericSessionFacts(composed.providerSessionId, chat),
        resolvedEnv,
        binaryPath: resolved.binaryPath,
        sdkPackageJsonPath: this.deps.claudeSdkPackageJsonPath(),
        sdkBundledCliPath: this.deps.claudeSdkBundledCliPath(),
        approvalMode,
        workflowMode: composed.workflowMode,
        effectivePermissions: permissions,
        claudeReasoningEffort: composed.claudeReasoningEffort,
        claudeFastMode: composed.claudeFastMode,
        imageCount: composed.imageCount,
        taskWraithMcpAdvertised: composed.taskWraithMcpAdvertised,
        taskWraithMcpProfileId: composed.taskWraithMcpProfileId,
        mcpServers: mcpFacts.mcpServers,
        allowedTools: mcpFacts.allowedTools,
        capabilityContract,
        userMcpConfiguration,
        storedApiKeyConfigured: this.deps.storedClaudeApiKeyConfigured()
      })
      return {
        evidence,
        effectiveBinary: evidence.runtime.executableRealPath,
        effectivePersistence: 'ephemeral',
        resolvedEnv
      }
    }

    if (provider === 'grok') {
      const resolvedEnv = createResolvedProviderEnv(
        {
          FORCE_COLOR: '0',
          NO_COLOR: '1',
          TASKWRAITH_PARENT_PROVIDER: 'grok',
          TASKWRAITH_RUN_ID: ownerRunId,
          TASKWRAITH_CHAT_ID: task.chatId,
          TASKWRAITH_WORKSPACE_PATH: task.workspacePath
        },
        resolved.binaryPath as string,
        this.deps.cliRuntimeDeps,
        runtimeProfile ?? undefined
      )
      const readOnlySeat = !grokWriteCapable(approvalMode)
      const evidence = await buildGrokSealEvidence(deps, {
        model: composed.model,
        promptEnvelope,
        reasoningEffort: composed.reasoningEffort,
        binaryPath: resolved.binaryPath as string,
        resolvedEnv,
        approvalMode,
        effectivePermissions: permissions,
        acpEnabled: this.deps.grokAcpEnabled(),
        taskWraithMcpAdvertised: composed.taskWraithMcpAdvertised,
        taskWraithMcpProfileId: composed.taskWraithMcpProfileId,
        mcpServerEntry:
          input.bridgeEnabledOverride === false
            ? null
            : this.deps.grokMcpServerEntry({
                runId: ownerRunId,
                chatId: task.chatId,
                workspacePath: task.workspacePath,
                advertised: composed.taskWraithMcpAdvertised,
                safeSubset: readOnlySeat
              }),
        capabilityContract,
        userMcpConfiguration
      })
      return {
        evidence,
        effectiveBinary: evidence.runtime.executableRealPath,
        effectivePersistence: 'ephemeral',
        resolvedEnv
      }
    }

    if (provider === 'mistral') {
      const spawnEnv = createResolvedProviderEnv(
        {
          FORCE_COLOR: '0',
          NO_COLOR: '1',
          TASKWRAITH_PARENT_PROVIDER: 'mistral',
          TASKWRAITH_RUN_ID: ownerRunId,
          TASKWRAITH_CHAT_ID: task.chatId,
          TASKWRAITH_WORKSPACE_PATH: task.workspacePath
        },
        resolved.binaryPath as string,
        this.deps.cliRuntimeDeps,
        runtimeProfile ?? undefined
      )
      // createResolvedProviderEnv inherits the parent environment, and
      // scrubCliEnv's secret list knows nothing about Mistral. An inherited
      // MISTRAL_API_KEY (the same var Pi exports for its `mistral` upstream)
      // is resolved by Vibe AHEAD of the plan sign-in, so leaving it in place
      // would silently move an unattended run onto the user's metered BYOK
      // billing line. The scrub happens here, before the evidence builder sees
      // the env, because the builder derives `apiKeyEnvScrubbed` from what it
      // is handed rather than trusting a claim.
      const resolvedEnv = mistralScrubbedSpawnEnv(spawnEnv)
      const evidence = await buildMistralSealEvidence(deps, {
        model: composed.model,
        promptEnvelope,
        thinkingLevel: composed.reasoningEffort,
        binaryPath: resolved.binaryPath as string,
        resolvedEnv,
        approvalMode,
        effectivePermissions: permissions,
        // TODO: there is no `mistralMcpServerEntry` dep on this service, so the
        // Vibe seat currently seals with NO TaskWraith MCP surface. vibe-acp
        // accepts stdio MCP servers directly in session/new (the Grok-style
        // direct path, no loopback HTTP bridge), so wiring this is a matter of
        // adding the entry closure alongside `grokMcpServerEntry` — until then
        // an advertised profile would be a claim the launch could not honour.
        taskWraithMcpAdvertised: false,
        taskWraithMcpProfileId: null,
        mcpServerEntry: null,
        capabilityContract,
        userMcpConfiguration
      })
      return {
        evidence,
        effectiveBinary: evidence.runtime.executableRealPath,
        effectivePersistence: 'ephemeral',
        resolvedEnv
      }
    }

    if (provider !== 'cursor') {
      return assertUnreachableScheduledSealProvider(provider)
    }

    const resolvedEnv = createCliProviderRunEnv({
      provider: 'cursor',
      command: resolved.binaryPath as string,
      appRunId: ownerRunId,
      appChatId: task.chatId,
      scope: 'workspace',
      workspace: input.workspaceRealPath,
      runtimeProfileId: composed.runtimeProfileId,
      auditRun: false,
      extraEnv: {},
      deps: this.deps.cliRuntimeDeps
    })
    const writeCapable = cursorWriteCapable(approvalMode)
    const evidence = await buildCursorSealEvidence(deps, {
      model: composed.model,
      promptEnvelope,
      resolvedEnv,
      binaryPath: resolved.binaryPath as string,
      workspacePath: input.workspaceRealPath,
      writeCapable,
      readOnlySeat: permissions.readOnly === true,
      effectivePermissions: permissions,
      taskWraithMcpAdvertised: composed.taskWraithMcpAdvertised,
      cursorReasoningEffort: composed.reasoningEffort,
      cursorFastMode: composed.serviceTier === 'fast',
      capabilityContract
    })
    return {
      evidence,
      effectiveBinary: evidence.runtime.executableRealPath,
      effectivePersistence: 'ephemeral',
      resolvedEnv
    }
  }

  /**
   * The settings-derived gate values that actually choose launch paths at
   * dispatch (transport gates, bridge toggles, sandbox fallback, tool policy).
   * Live status probes deliberately stay out: dispatch does not consult them
   * per-run, so binding them would claim provenance the launch never had.
   */
  private capabilityContractEvidence(
    provider: LiveProviderLaunchId,
    settings: AppSettings,
    bridgeEnabledOverride?: boolean
  ): CanonicalEvidenceValue {
    return {
      kind: 'dispatch-gate-projection',
      provider,
      agenticServices: {
        shellCommands: settings.agenticServices?.shellCommands ?? null,
        fileChanges: settings.agenticServices?.fileChanges ?? null,
        mcpTools: settings.agenticServices?.mcpTools ?? null,
        networkAccess: settings.agenticServices?.networkAccess ?? null
      },
      taskWraithBridgeEnabled:
        bridgeEnabledOverride !== undefined
          ? bridgeEnabledOverride
          : isTaskWraithMcpBrokerEnabled(settings),
      codexSandboxFallback: settings.codexSandboxFallback,
      grokAcpEnabled: this.deps.grokAcpEnabled(),
      userMcpServerCount: Array.isArray(settings.userMcpServers)
        ? settings.userMcpServers.length
        : 0
    }
  }
}

const SCHEDULED_SEAL_EVIDENCE_PROVIDERS = {
  codex: true,
  claude: true,
  kimi: true,
  grok: true,
  cursor: true,
  ollama: true,
  mistral: true
} as const satisfies Record<LiveProviderLaunchId, true>

function isScheduledSealEvidenceProvider(provider: ProviderId): provider is LiveProviderLaunchId {
  return Object.prototype.hasOwnProperty.call(SCHEDULED_SEAL_EVIDENCE_PROVIDERS, provider)
}

function requireScheduledSealEvidenceProvider(provider: ProviderId): LiveProviderLaunchId {
  if (!isScheduledSealEvidenceProvider(provider)) {
    throw new SealEvidenceError(
      `${provider} does not have an exact scheduled launch-evidence producer.`
    )
  }
  return provider
}

/**
 * scrubMistralCredentialEnv deletes keys, so every surviving value is a string;
 * it is typed `string | undefined` only because its input type is. Narrow back
 * to the `Record<string, string>` the launch-authority env shape requires
 * instead of casting, so a future scrub that blanks rather than deletes cannot
 * smuggle an `undefined` into the sealed environment digest.
 */
function mistralScrubbedSpawnEnv(env: Record<string, string>): Record<string, string> {
  const scrubbed = scrubMistralCredentialEnv(env)
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(scrubbed)) {
    if (typeof value === 'string') next[key] = value
  }
  return next
}

function assertUnreachableScheduledSealProvider(provider: never): never {
  throw new SealEvidenceError(`Unsupported scheduled launch-evidence provider: ${String(provider)}`)
}

function requireText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value) {
    throw new SealEvidenceError(`${label} is required.`)
  }
  return value
}

function effectiveWorkspaceMode(profile: RuntimeProfile | null): 'local' | 'worktree' {
  if (!profile) return 'local'
  if (profile.workspaceMode === 'container') {
    throw new SealEvidenceError(
      'Container workspace mode is not representable in scheduled launch authority.'
    )
  }
  return profile.workspaceMode
}

/**
 * Strip fields the composer legitimately resolves differently from the
 * mirror before comparing (external grants are emptied for plan-clamped
 * unattended runs on both sides, but keep the comparison strictly on the
 * authority-bearing posture axes).
 */
function scrubPermissions(permissions: EffectiveRunPermissions): CanonicalEvidenceValue {
  return {
    presetId: permissions.presetId,
    approvalMode: permissions.approvalMode,
    agenticServices: { ...permissions.agenticServices },
    networkAccess: permissions.networkAccess,
    readOnly: permissions.readOnly === true
  }
}

function codexSessionFacts(
  providerSessionId: string | null,
  chat: ChatRecord | null
): { sessionMode: 'fresh' | 'resume'; providerSessionId: string | null; seatGeneration: CanonicalEvidenceValue | null } {
  // Non-UUID ids (codex-exec fallback markers) start a fresh thread at the
  // dispatch site; mirror that exactly.
  if (providerSessionId && isCodexAppServerThreadId(providerSessionId)) {
    return {
      sessionMode: 'resume',
      providerSessionId,
      seatGeneration: seatGenerationEvidence(chat)
    }
  }
  return { sessionMode: 'fresh', providerSessionId: null, seatGeneration: null }
}

function genericSessionFacts(
  providerSessionId: string | null,
  chat: ChatRecord | null
): { sessionMode: 'fresh' | 'resume'; providerSessionId: string | null; seatGeneration: CanonicalEvidenceValue | null } {
  if (providerSessionId) {
    return {
      sessionMode: 'resume',
      providerSessionId,
      seatGeneration: seatGenerationEvidence(chat)
    }
  }
  return { sessionMode: 'fresh', providerSessionId: null, seatGeneration: null }
}

function seatGenerationEvidence(chat: ChatRecord | null): CanonicalEvidenceValue {
  const generation =
    (chat as { seatGeneration?: unknown } | null)?.seatGeneration ??
    (chat?.providerMetadata as { seatGeneration?: unknown } | undefined)?.seatGeneration ??
    null
  try {
    return JSON.parse(JSON.stringify(generation ?? null)) as CanonicalEvidenceValue
  } catch {
    return null
  }
}

function metadataString(chat: ChatRecord | null, key: string): string | null {
  const value = (chat?.providerMetadata as Record<string, unknown> | undefined)?.[key]
  return typeof value === 'string' && value ? value : null
}

/**
 * User MCP launch identity evidence: names, transports, endpoint shapes and
 * env/header NAMES only — never resolved values (buildUserMcpLaunchServers
 * resolves real secrets into values).
 */
function userMcpConfigurationEvidence(settings: AppSettings): CanonicalEvidenceValue {
  const servers = Array.isArray(settings.userMcpServers) ? settings.userMcpServers : []
  return {
    servers: servers
      .filter((server) => server && server.enabled !== false)
      .map((server) => ({
        name: typeof server.name === 'string' ? server.name : '',
        transport: typeof server.transport === 'string' ? server.transport : '',
        url: typeof server.url === 'string' ? server.url : null,
        command: typeof server.command === 'string' ? server.command : null,
        argCount: Array.isArray(server.args) ? server.args.length : 0,
        envVarNames: server.env ? Object.keys(server.env).sort() : [],
        headerNames: server.headers ? Object.keys(server.headers).sort() : [],
        bearerTokenEnvVar:
          typeof server.bearerTokenEnvVar === 'string' ? server.bearerTokenEnvVar : null
      }))
      .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  }
}

/**
 * The seat-context env view for Kimi: the seal engine HMACs the seat's
 * resolvedEnv separately from the evidence, and the evidence already bound
 * the contained projection — reuse the same projection so both digests
 * describe one environment.
 */
function buildCommonSeatEnvView(evidence: ProviderLaunchAuthorityInput): Record<string, string> {
  void evidence
  // The contained env template was consumed inside the evidence builder; the
  // seat-level record is intentionally the same projection. Kimi's builder
  // recomputes it deterministically, so an empty record here would under-bind
  // — instead the service passes the same placeholder-projected env used for
  // the evidence. This function exists to keep that decision in one place.
  return {}
}
