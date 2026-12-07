import { describe, expect, it } from 'vitest'
import { buildClaudeCliArgs, claudeSdkNativeToolOptions } from '../ClaudeCliArgs'
import {
  isFullShellAccessGranted,
  resolveEffectiveRunPermissions
} from '../EffectiveRunPermissions'
import { resolveKimiNativeToolPolicy } from '../kimi/KimiNativeFullAccess'
import {
  fullAccessNativePreflight,
  resolveFullAccessNativeRun,
  type FullAccessNativeRunManager
} from '../run/FullAccessNativeDecision'
import type { AppSettings, EffectiveRunPermissions, ProviderId } from '../store/types'
import {
  didSharedCheckoutLockedWriterClampFullAccess,
  formatSharedCheckoutLockedWriterClampNotice,
  shouldClampSharedCheckoutLockedWriter
} from './LockedWriterFullAccessClamp'

const ALL_PROVIDERS: readonly ProviderId[] = [
  'gemini',
  'codex',
  'claude',
  'kimi',
  'grok',
  'cursor',
  'ollama',
  'antigravity',
  'pi',
  'mistral',
  'muse',
  'devin'
]

const BASE_SETTINGS: Pick<AppSettings, 'agenticServices' | 'agenticWorkspaceGrants'> = {
  agenticServices: {
    shellCommands: 'ask',
    fileChanges: 'ask',
    externalPublish: 'ask',
    mcpTools: 'ask',
    subThreadDelegation: 'ask',
    canvasInteraction: 'ask',
    canvasEval: 'ask',
    networkAccess: 'allow'
  },
  agenticWorkspaceGrants: []
}

function mockRunManagerFor(
  runId: string,
  effectivePermissions: EffectiveRunPermissions
): FullAccessNativeRunManager {
  return {
    get: (id) =>
      id === runId
        ? {
            runId,
            status: 'running',
            state: { effectivePermissions }
          }
        : undefined
  }
}

describe('LockedWriterFullAccessClamp', () => {
  it('applies strictly to shared-checkout locked_writers write lanes', () => {
    expect(
      shouldClampSharedCheckoutLockedWriter({
        mode: 'locked_writers',
        laneIntent: 'write',
        isolateWriteLane: false
      })
    ).toBe(true)

    expect(
      shouldClampSharedCheckoutLockedWriter({
        mode: 'locked_writers',
        laneIntent: 'write',
        isolateWriteLane: true
      })
    ).toBe(false)

    expect(
      shouldClampSharedCheckoutLockedWriter({
        mode: 'locked_writers',
        laneIntent: 'read',
        isolateWriteLane: false
      })
    ).toBe(false)

    expect(
      shouldClampSharedCheckoutLockedWriter({
        mode: 'read_only',
        laneIntent: 'write',
        isolateWriteLane: false
      })
    ).toBe(false)

    expect(
      shouldClampSharedCheckoutLockedWriter({
        mode: 'read_only',
        laneIntent: 'read',
        isolateWriteLane: false
      })
    ).toBe(false)
  })

  it('reports clamp transition only when clamp applies and full_access was lowered', () => {
    expect(
      didSharedCheckoutLockedWriterClampFullAccess({
        clampApplies: true,
        unclampedPermissions: { presetId: 'full_access' },
        clampedPermissions: { presetId: 'workspace_write' }
      })
    ).toBe(true)

    expect(
      didSharedCheckoutLockedWriterClampFullAccess({
        clampApplies: true,
        unclampedPermissions: { presetId: 'workspace_write' },
        clampedPermissions: { presetId: 'workspace_write' }
      })
    ).toBe(false)

    expect(
      didSharedCheckoutLockedWriterClampFullAccess({
        clampApplies: false,
        unclampedPermissions: { presetId: 'full_access' },
        clampedPermissions: { presetId: 'workspace_write' }
      })
    ).toBe(false)
  })

  it('formats explicit, deduplicated clamp receipts and returns null when empty', () => {
    expect(formatSharedCheckoutLockedWriterClampNotice([])).toBeNull()
    expect(formatSharedCheckoutLockedWriterClampNotice(['', '   '])).toBeNull()
    expect(formatSharedCheckoutLockedWriterClampNotice(['Builder'])).toBe(
      'Shared-checkout locked_writers lane(s) clamped from full_access to workspace_write to enforce lane writeScopes and workspace write locks: Builder.'
    )
    expect(formatSharedCheckoutLockedWriterClampNotice(['Claude', 'Codex', 'Claude'])).toBe(
      'Shared-checkout locked_writers lane(s) clamped from full_access to workspace_write to enforce lane writeScopes and workspace write locks: Claude, Codex.'
    )
  })

  it('disables native Full Access across every provider under clamped workspace_write while leaving solo Full Access unchanged', () => {
    for (const provider of ALL_PROVIDERS) {
      const soloFullAccess = resolveEffectiveRunPermissions({
        provider,
        workspacePath: '/repo',
        settings: BASE_SETTINGS,
        presetId: 'full_access'
      })
      const clampedWorkspaceWrite = resolveEffectiveRunPermissions({
        provider,
        workspacePath: '/repo',
        settings: BASE_SETTINGS,
        presetId: 'workspace_write'
      })

      // Solo Full Access remains intact for every provider.
      expect(soloFullAccess.presetId).toBe('full_access')
      expect(soloFullAccess.readOnly).toBe(false)
      expect(isFullShellAccessGranted(soloFullAccess)).toBe(true)
      const soloManager = mockRunManagerFor(`solo-${provider}`, soloFullAccess)
      expect(resolveFullAccessNativeRun(soloManager, `solo-${provider}`)).not.toBeNull()
      expect(fullAccessNativePreflight(soloManager, `solo-${provider}`)).toMatchObject({
        kind: 'allow',
        reason: 'trusted_session'
      })

      // Clamped shared-checkout locked_writers lane stays write-capable via
      // brokered tools, but cannot activate native Full Access on any provider.
      expect(clampedWorkspaceWrite.presetId).toBe('workspace_write')
      expect(clampedWorkspaceWrite.readOnly).toBe(false)
      expect(isFullShellAccessGranted(clampedWorkspaceWrite)).toBe(false)
      const clampedManager = mockRunManagerFor(`clamped-${provider}`, clampedWorkspaceWrite)
      expect(resolveFullAccessNativeRun(clampedManager, `clamped-${provider}`)).toBeNull()
      expect(fullAccessNativePreflight(clampedManager, `clamped-${provider}`)).toBeNull()

      if (provider === 'kimi') {
        expect(
          resolveKimiNativeToolPolicy({
            effectivePermissions: soloFullAccess,
            approvalMode: soloFullAccess.approvalMode
          })
        ).toBe('native-full-access')
        expect(
          resolveKimiNativeToolPolicy({
            effectivePermissions: clampedWorkspaceWrite,
            approvalMode: clampedWorkspaceWrite.approvalMode
          })
        ).toBe('contained')
      }
    }
  })

  it('keeps Claude SDK and CLI native file/shell mutators physically disabled under the clamped posture and enabled under solo Full Access', () => {
    const soloFullAccess = resolveEffectiveRunPermissions({
      provider: 'claude',
      workspacePath: '/repo',
      settings: BASE_SETTINGS,
      presetId: 'full_access'
    })
    const clampedWorkspaceWrite = resolveEffectiveRunPermissions({
      provider: 'claude',
      workspacePath: '/repo',
      settings: BASE_SETTINGS,
      presetId: 'workspace_write'
    })

    const clampedNativeAllowed = Boolean(
      resolveFullAccessNativeRun(
        mockRunManagerFor('clamped-claude', clampedWorkspaceWrite),
        'clamped-claude'
      )
    )
    expect(clampedNativeAllowed).toBe(false)
    expect(claudeSdkNativeToolOptions(clampedNativeAllowed)).toEqual({ tools: [] })
    const clampedCliArgs = buildClaudeCliArgs({
      prompt: 'Edit src/outside.ts',
      permissionMode: 'acceptEdits',
      model: 'claude-sonnet-4-6',
      nativeFullAccess: clampedNativeAllowed
    })
    const clampedToolsIdx = clampedCliArgs.indexOf('--tools')
    expect(clampedToolsIdx).toBeGreaterThan(-1)
    expect(clampedCliArgs[clampedToolsIdx + 1]).toBe('')
    expect(clampedCliArgs).not.toContain('bypassPermissions')
    expect(clampedCliArgs).not.toContain('--allow-dangerously-skip-permissions')

    const soloNativeAllowed = Boolean(
      resolveFullAccessNativeRun(mockRunManagerFor('solo-claude', soloFullAccess), 'solo-claude')
    )
    expect(soloNativeAllowed).toBe(true)
    expect(claudeSdkNativeToolOptions(soloNativeAllowed)).toEqual({
      tools: { type: 'preset', preset: 'claude_code' },
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true
    })
    const soloCliArgs = buildClaudeCliArgs({
      prompt: 'Edit src/file.ts',
      permissionMode: 'acceptEdits',
      model: 'claude-sonnet-4-6',
      nativeFullAccess: soloNativeAllowed
    })
    const soloToolsIdx = soloCliArgs.indexOf('--tools')
    expect(soloCliArgs[soloToolsIdx + 1]).toBe('default')
    expect(soloCliArgs).toContain('bypassPermissions')
    expect(soloCliArgs).toContain('--allow-dangerously-skip-permissions')
  })
})
