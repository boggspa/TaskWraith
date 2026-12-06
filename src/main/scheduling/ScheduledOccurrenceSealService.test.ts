import { createHmac } from 'node:crypto'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => join(tmpdir(), 'scheduled-occurrence-seal-service-test'),
    getVersion: () => 'test'
  }
}))

import { createScheduledOccurrencePostureVerifier } from '../ScheduledOccurrencePostureAuthority'
import type { ScheduledOccurrenceAuthorityRoot } from '../ScheduledOccurrenceAuthorityRootStore'
import { signRunPermissionPosture } from '../RunPermissionPosture'
import type {
  AppSettings,
  EffectiveRunPermissions,
  ProviderId,
  RuntimeProfile,
  ScheduledOccurrenceSealV2,
  ScheduledTask
} from '../store/types'
import { isLiveSelectableProvider } from '../../shared/retiredProviders'
import { TASKWRAITH_FRESH_SOLO_GATEWAY_MCP_PROFILE_ID } from '../mcp/McpSessionProfileFence'
import { deriveScheduledSeatPostureMirror } from './SealEvidenceCommon'
import {
  ScheduledOccurrenceSealService,
  type ScheduledSealComposedFacts
} from './ScheduledOccurrenceSealService'

const TEMP_ROOT = mkdtempSync(join(tmpdir(), 'scheduled-seal-service-'))
const WORKSPACE = realpathSync(TEMP_ROOT)
const BINARY = join(TEMP_ROOT, 'cursor-agent')
const CLAUDE_SDK_PKG = join(TEMP_ROOT, 'claude-sdk-package.json')
const CLAUDE_SDK_CLI = join(TEMP_ROOT, 'claude-sdk-cli.js')
const SECRET = Buffer.alloc(32, 91)

writeFileSync(BINARY, Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 1, 2, 3, 4]))
writeFileSync(
  CLAUDE_SDK_PKG,
  JSON.stringify({ name: '@anthropic-ai/claude-agent-sdk', version: '0.2.0' })
)
writeFileSync(CLAUDE_SDK_CLI, '// deterministic claude sdk cli stub\n')

afterAll(() => {
  // The OS temp reaper owns this directory; retaining it makes the fake binary
  // inspectable if a test fails before the app process exits.
})

function authorityRoot(): ScheduledOccurrenceAuthorityRoot {
  const mac = (domain: string, payload: Buffer) =>
    createHmac('sha256', SECRET).update(domain).update(payload).digest('hex')
  return Object.freeze({
    rootId: `twso-root-v1:${'a'.repeat(64)}`,
    sealPayloadMac: (payload: Buffer) => mac('seal', payload),
    verifySealPayloadMac: (payload: Buffer, value: string) => mac('seal', payload) === value,
    walPayloadMac: (payload: Buffer) => mac('wal', payload),
    verifyWalPayloadMac: (payload: Buffer, value: string) => mac('wal', payload) === value,
    runtimeProfileSetHmac: (payload: Buffer) => mac('runtime', payload),
    permissionPostureSetHmac: (payload: Buffer) => mac('posture', payload),
    providerLaunchHmac: (provider: string, payload: Buffer) => mac(`provider:${provider}`, payload),
    verifyProviderLaunchHmac: (provider: string, payload: Buffer, value: string) =>
      mac(`provider:${provider}`, payload) === value,
    dispose: () => {}
  }) as ScheduledOccurrenceAuthorityRoot
}

function scheduledTask(provider: ProviderId = 'cursor'): ScheduledTask {
  const now = new Date('2026-07-21T12:00:00.000Z').toISOString()
  return {
    id: `${provider}-occurrence`,
    provider,
    workspaceId: 'workspace-1',
    workspacePath: WORKSPACE,
    chatId: 'chat-1',
    prompt: 'Inspect the current working tree.',
    selectedModelType: 'composer-1',
    customModel: 'composer-1',
    runtimeProfileId: provider === 'cursor' ? 'cursor-profile' : undefined,
    approvalMode: 'plan',
    sessionTrust: false,
    imageAttachments: [],
    runAt: now,
    timezone: 'UTC',
    status: 'running',
    createdAt: now,
    updatedAt: now,
    firedAt: now,
    runningSince: now,
    runId: `${provider}-scheduled-run`
  } as ScheduledTask
}

function profile(): RuntimeProfile {
  return {
    id: 'cursor-profile',
    name: 'Cursor test',
    provider: 'cursor',
    scope: 'workspace',
    workspaceMode: 'local',
    binaryPath: BINARY,
    env: {},
    networkPolicy: 'inherit',
    persistence: 'ephemeral',
    createdAt: '2026-07-21T12:00:00.000Z',
    updatedAt: '2026-07-21T12:00:00.000Z'
  }
}

function composed(
  task: ScheduledTask,
  permissions: EffectiveRunPermissions
): ScheduledSealComposedFacts {
  return {
    provider: task.provider,
    model: 'composer-1',
    prompt: task.prompt,
    finalPrompt: task.prompt,
    runtimePreambleVersion: null,
    approvalMode: 'plan',
    workflowMode: 'normal',
    effectivePermissions: permissions,
    providerSessionId: null,
    reasoningEffort: null,
    serviceTier: null,
    claudeReasoningEffort: null,
    claudeFastMode: null,
    cursorReasoningEffort: null,
    cursorFastMode: false,
    taskWraithMcpAdvertised: false,
    taskWraithMcpProfileId: null,
    runtimeProfileId: task.runtimeProfileId ?? null,
    imageCount: 0
  }
}

function makeService(input: { provider?: ProviderId; sealWired?: boolean }) {
  let current = scheduledTask(input.provider)
  const settings = {} as AppSettings
  const permissions = deriveScheduledSeatPostureMirror({
    provider: current.provider,
    workspacePath: WORKSPACE,
    requestedModel: 'composer-1',
    taskApprovalMode: 'plan',
    workflowMode: 'normal',
    settings,
    unattendedElevationAck: null
  }).effectivePermissions
  const root = authorityRoot()
  const postureVerifier = createScheduledOccurrencePostureVerifier(SECRET)
  const isSoloProviderSealWired = vi.fn(() => input.sealWired ?? true)
  const persistOccurrenceSeal = vi.fn(
    (_taskId: string, _runId: string, occurrenceSeal: ScheduledOccurrenceSealV2) => {
      current = { ...current, occurrenceSeal }
      return current
    }
  )
  const service = new ScheduledOccurrenceSealService({
    authorityRoot: root,
    postureVerifier,
    appVersion: 'test',
    isSoloProviderSealWired,
    getSettings: () => settings,
    canonicalizePath: (value) => realpathSync(value),
    signRunPermissionPosture: (approvalMode, effectivePermissions, context) =>
      signRunPermissionPosture(SECRET, approvalMode, effectivePermissions, context),
    resolveUnattendedElevation: () => null,
    getChat: () => null,
    getRuntimeProfile: (id) => (id === 'cursor-profile' ? profile() : null),
    codexHomePath: () => join(TEMP_ROOT, 'codex-home'),
    getScheduledTask: () => current,
    persistOccurrenceSeal,
    codexMcpConfig: () => null,
    codexApprovalPolicyForMode: () => 'never',
    claudeMcpFacts: () => ({ mcpServers: null, allowedTools: null }),
    claudeSdkPackageJsonPath: () => '',
    claudeSdkBundledCliPath: () => '',
    storedClaudeApiKeyConfigured: () => false,
    claudeSpawnEnv: () => ({}),
    grokAcpEnabled: () => false,
    grokMcpServerEntry: () => null,
    kimiAdmission: async () => {
      throw new Error('unwired')
    },
    probeCliVersion: async () => 'test',
    cliRuntimeDeps: { env: { PATH: process.env.PATH } }
  })
  return {
    service,
    current: () => current,
    composed: composed(current, permissions),
    isSoloProviderSealWired,
    persistOccurrenceSeal
  }
}

describe('ScheduledOccurrenceSealService retired Cursor', () => {
  it.each([false, true])(
    'refuses retired Cursor with broker advertised = %s',
    async (advertised) => {
      const fixture = makeService({})
      const outcome = await fixture.service.sealSoloOccurrence({
        task: fixture.current(),
        ownerRunId: 'cursor-scheduled-run',
        workspaceRealPath: WORKSPACE,
        composed: {
          ...fixture.composed,
          taskWraithMcpAdvertised: advertised,
          taskWraithMcpProfileId: advertised ? 'taskwraith-gateway-v1' : null
        }
      })

      expect(outcome).toEqual({
        ok: false,
        reason: expect.stringMatching(/Cursor is retired.*chat history/)
      })
      expect(fixture.isSoloProviderSealWired).not.toHaveBeenCalled()
      expect(fixture.persistOccurrenceSeal).not.toHaveBeenCalled()
    }
  )

  it('rejects a composed-provider substitution before evidence derivation', async () => {
    const fixture = makeService({})
    const outcome = await fixture.service.sealSoloOccurrence({
      task: fixture.current(),
      ownerRunId: 'cursor-scheduled-run',
      workspaceRealPath: WORKSPACE,
      composed: { ...fixture.composed, provider: 'codex' }
    })

    expect(outcome).toEqual({
      ok: false,
      reason: expect.stringMatching(/does not match the claimed scheduled provider/i)
    })
    expect(fixture.isSoloProviderSealWired).not.toHaveBeenCalled()
    expect(fixture.persistOccurrenceSeal).not.toHaveBeenCalled()
  })

  it.each(['pi', 'antigravity'] as const)(
    'keeps %s dispatch-eligible when its evidence producer lacks final launch handoff',
    async (provider) => {
      const fixture = makeService({ provider, sealWired: true })
      const dispatch = vi.fn().mockResolvedValue({ dispatched: true })

      const outcome = await fixture.service.sealSoloOccurrence({
        task: fixture.current(),
        ownerRunId: `${provider}-scheduled-run`,
        workspaceRealPath: WORKSPACE,
        composed: fixture.composed
      })
      if (outcome.ok !== false) {
        await dispatch()
      }

      if (provider === 'pi') expect(isLiveSelectableProvider(provider)).toBe(true)
      expect(outcome).toEqual({
        ok: 'skipped',
        reason: expect.stringMatching(
          /exact evidence producer is not yet connected.*production launch-plan handoff/i
        )
      })
      expect(dispatch).toHaveBeenCalledOnce()
      expect(fixture.isSoloProviderSealWired).not.toHaveBeenCalled()
      expect(fixture.persistOccurrenceSeal).not.toHaveBeenCalled()
    }
  )
})

describe('ScheduledOccurrenceSealService pre-upgrade bridge capability seal mismatch', () => {
  function makeClaudeBridgeFixture() {
    let settings: AppSettings = {
      taskWraithMcpBrokerEnabled: false,
      geminiMcpBridgeEnabled: false,
      codexSandboxFallback: 'ask_rerun',
      userMcpServers: []
    } as unknown as AppSettings
    let current = scheduledTask('claude')
    const permissionsFor = (s: AppSettings) =>
      deriveScheduledSeatPostureMirror({
        provider: 'claude',
        workspacePath: WORKSPACE,
        requestedModel: 'claude-sonnet-4-6',
        taskApprovalMode: 'plan',
        workflowMode: 'normal',
        settings: s,
        unattendedElevationAck: null
      }).effectivePermissions
    const root = authorityRoot()
    const postureVerifier = createScheduledOccurrencePostureVerifier(SECRET)
    const persistOccurrenceSeal = vi.fn(
      (_taskId: string, _runId: string, occurrenceSeal: ScheduledOccurrenceSealV2) => {
        current = { ...current, occurrenceSeal }
        return current
      }
    )
    const service = new ScheduledOccurrenceSealService({
      authorityRoot: root,
      postureVerifier,
      appVersion: 'test',
      isSoloProviderSealWired: () => true,
      getSettings: () => settings,
      canonicalizePath: (value) => realpathSync(value),
      signRunPermissionPosture: (approvalMode, effectivePermissions, context) =>
        signRunPermissionPosture(SECRET, approvalMode, effectivePermissions, context),
      resolveUnattendedElevation: () => null,
      getChat: () => null,
      getRuntimeProfile: () => null,
      codexHomePath: () => join(TEMP_ROOT, 'codex-home'),
      getScheduledTask: () => current,
      persistOccurrenceSeal,
      codexMcpConfig: () => null,
      codexApprovalPolicyForMode: () => 'never',
      claudeMcpFacts: ({ advertised }) =>
        advertised
          ? {
              mcpServers: {
                TaskWraith: {
                  type: 'stdio',
                  command: '/opt/taskwraith/electron',
                  args: ['--mcp-bridge']
                }
              },
              allowedTools: ['mcp__TaskWraith__read_file']
            }
          : { mcpServers: null, allowedTools: null },
      claudeSdkPackageJsonPath: () => CLAUDE_SDK_PKG,
      claudeSdkBundledCliPath: () => CLAUDE_SDK_CLI,
      storedClaudeApiKeyConfigured: () => false,
      claudeSpawnEnv: () => ({ PATH: '/usr/bin' }),
      grokAcpEnabled: () => false,
      grokMcpServerEntry: () => null,
      kimiAdmission: async () => {
        throw new Error('unwired')
      },
      probeCliVersion: async () => 'test',
      cliRuntimeDeps: { env: { PATH: '' } }
    })

    const composedFor = (
      bridgeOn: boolean,
      taskRef: ScheduledTask
    ): ScheduledSealComposedFacts => ({
      ...composed(taskRef, permissionsFor(settings)),
      model: 'claude-sonnet-4-6',
      prompt: taskRef.prompt,
      finalPrompt: bridgeOn ? `[TaskWraith runtime preamble]\n${taskRef.prompt}` : taskRef.prompt,
      runtimePreambleVersion: bridgeOn ? 'v1' : null,
      taskWraithMcpAdvertised: bridgeOn,
      taskWraithMcpProfileId: bridgeOn ? TASKWRAITH_FRESH_SOLO_GATEWAY_MCP_PROFILE_ID : null
    })

    return {
      service,
      persistOccurrenceSeal,
      getCurrent: () => current,
      setCurrent: (next: ScheduledTask) => {
        current = next
      },
      setBrokerEnabled: (enabled: boolean) => {
        settings = { ...settings, taskWraithMcpBrokerEnabled: enabled } as AppSettings
      },
      composedFor
    }
  }

  it('fails closed naming bridge capability change on a pre-upgrade sealed occurrence, then re-seals and runs on the next occurrence', async () => {
    const fixture = makeClaudeBridgeFixture()

    // 1. Pre-upgrade: mint a genuine occurrence seal with the broker OFF.
    const preUpgradeTask = fixture.getCurrent()
    const preUpgradeSeal = await fixture.service.sealSoloOccurrence({
      task: preUpgradeTask,
      ownerRunId: preUpgradeTask.runId!,
      workspaceRealPath: WORKSPACE,
      composed: fixture.composedFor(false, preUpgradeTask)
    })
    expect(preUpgradeSeal.ok).toBe(true)
    if (preUpgradeSeal.ok !== true) throw new Error('expected pre-upgrade seal to succeed')

    // 2. Upgrade to Option B (taskWraithMcpBrokerEnabled flips false -> true).
    fixture.setBrokerEnabled(true)
    fixture.persistOccurrenceSeal.mockClear()

    // Re-verifying the pre-upgrade sealed occurrence MUST fail closed and name the bridge change.
    const postUpgradeAttempt = await fixture.service.sealSoloOccurrence({
      task: preUpgradeSeal.sealedTask,
      ownerRunId: preUpgradeTask.runId!,
      workspaceRealPath: WORKSPACE,
      composed: fixture.composedFor(true, preUpgradeSeal.sealedTask)
    })
    expect(postUpgradeAttempt.ok).toBe(false)
    if (postUpgradeAttempt.ok === false) {
      expect(postUpgradeAttempt.reason).toMatch(
        /bridge capability changed since the occurrence seal/i
      )
      expect(postUpgradeAttempt.reason).toMatch(/disabled when sealed, now enabled/i)
      expect(postUpgradeAttempt.reason).toMatch(/next scheduled occurrence will re-seal/i)
    }
    expect(fixture.persistOccurrenceSeal).not.toHaveBeenCalled()

    // 3. Next scheduled occurrence (fresh claimed task with no pre-upgrade seal) re-seals and runs cleanly!
    const nextFiredAt = new Date('2026-07-22T12:00:00.000Z').toISOString()
    const nextOccurrence: ScheduledTask = {
      ...scheduledTask('claude'),
      id: 'claude-occurrence-next',
      runId: 'claude-scheduled-run-next',
      runAt: nextFiredAt,
      updatedAt: nextFiredAt,
      firedAt: nextFiredAt,
      runningSince: nextFiredAt,
      occurrenceSeal: undefined
    }
    fixture.setCurrent(nextOccurrence)
    const nextOutcome = await fixture.service.sealSoloOccurrence({
      task: nextOccurrence,
      ownerRunId: nextOccurrence.runId!,
      workspaceRealPath: WORKSPACE,
      composed: fixture.composedFor(true, nextOccurrence)
    })
    expect(nextOutcome.ok).toBe(true)
    expect(fixture.persistOccurrenceSeal).toHaveBeenCalledOnce()
  })

  it('does not blame bridge capability when a pre-upgrade seal fails due to unrelated prompt tampering', async () => {
    const fixture = makeClaudeBridgeFixture()
    const preUpgradeTask = fixture.getCurrent()
    const preUpgradeSeal = await fixture.service.sealSoloOccurrence({
      task: preUpgradeTask,
      ownerRunId: preUpgradeTask.runId!,
      workspaceRealPath: WORKSPACE,
      composed: fixture.composedFor(false, preUpgradeTask)
    })
    expect(preUpgradeSeal.ok).toBe(true)
    if (preUpgradeSeal.ok !== true) throw new Error('expected pre-upgrade seal to succeed')

    fixture.setBrokerEnabled(true)
    const tamperedTask: ScheduledTask = {
      ...preUpgradeSeal.sealedTask,
      prompt: 'TAMPERED prompt not covered by the seal.'
    }
    fixture.setCurrent(tamperedTask)

    const outcome = await fixture.service.sealSoloOccurrence({
      task: tamperedTask,
      ownerRunId: tamperedTask.runId!,
      workspaceRealPath: WORKSPACE,
      composed: fixture.composedFor(true, tamperedTask)
    })
    expect(outcome.ok).toBe(false)
    if (outcome.ok === false) {
      expect(outcome.reason).not.toMatch(/bridge capability changed/i)
    }
  })
})
