import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentRunPayload } from '../../../main/run/AgentRunTypes'
import { EnsembleOrchestrator } from '../../../main/services/EnsembleOrchestrator'
import type { AppSettings, ChatRecord } from '../../../main/store/types'
import { isEnsembleRosterPreset } from '../../../shared/EnsembleRosterPresetContract'
import { materializeParticipantsFromPresetWithBossman } from './ensembleRosterPresets'
import {
  buildParallelImplementationRoster,
  parallelRosterProvider
} from './parallelImplementationRoster'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('Lead + 4 workers', () => {
  it('uses only configured providers, preferring the active one', () => {
    expect(
      parallelRosterProvider({ ready: false, providerIds: ['claude'] }, 'claude')
    ).toBeUndefined()
    expect(
      parallelRosterProvider({ ready: true, providerIds: ['cursor'] }, 'cursor')
    ).toBeUndefined()
    const snapshot: Parameters<typeof parallelRosterProvider>[0] = {
      ready: true,
      providerIds: ['codex', 'claude']
    }
    expect(parallelRosterProvider(snapshot, 'claude')).toBe('claude')
    expect(parallelRosterProvider(snapshot, 'kimi')).toBe('codex')
  })

  it('round-trips one Boss and four editable worker roles without permission overrides', () => {
    const preset = buildParallelImplementationRoster('claude')
    expect(isEnsembleRosterPreset(JSON.parse(JSON.stringify(preset)))).toBe(true)
    expect(preset.participants.map((seat) => seat.role)).toEqual([
      'Lead',
      'Worker1',
      'Worker2',
      'Worker3',
      'Worker4'
    ])
    expect(preset.participants.filter((seat) => seat.isBossman)).toEqual([preset.participants[0]])
    for (const seat of preset.participants) {
      expect(seat).toMatchObject({
        enabled: true,
        provider: 'claude',
        permissionPresetId: 'default'
      })
      expect(seat.permissionOverrides).toBeUndefined()
      expect(seat.isSecondInCommand).toBeUndefined()
      expect(seat.stageRole).toBe(seat.isBossman ? undefined : 'worker')
    }
  })

  it('dispatches four scoped writers from one coordinated Panel and returns their handoffs', async () => {
    vi.stubEnv('TASKWRAITH_CONCURRENT_LANES', '1')
    vi.stubEnv('TASKWRAITH_CONCURRENT_WRITE_LANES', '1')
    const preset = buildParallelImplementationRoster('claude')
    const roster = materializeParticipantsFromPresetWithBossman(preset.participants)
    const workspacePath = '/repo'
    let chat: ChatRecord = {
      appChatId: 'implementation-panel',
      chatKind: 'ensemble',
      scope: 'workspace',
      provider: 'claude',
      title: preset.name,
      workspaceId: 'workspace',
      workspacePath,
      createdAt: 1,
      updatedAt: 1,
      archived: false,
      messages: [],
      runs: [],
      ensemble: {
        ...roster,
        enabled: true,
        maxParticipants: preset.maxParticipants,
        fanoutPolicy: preset.fanoutPolicy,
        threadPermissionPresetId: 'default',
        fanoutIsolation: 'any'
      }
    }
    const dispatched: AgentRunPayload[] = []
    let sequence = 0
    const orchestrator = new EnsembleOrchestrator({
      getChat: () => chat,
      saveChat: (updated) => {
        chat = updated
      },
      getSettings: () =>
        ({ ensembleModeEnabled: true, storeLocalChatHistory: true }) as AppSettings,
      dispatch: async (payload) => {
        dispatched.push(payload)
        return { dispatched: true, appRunId: payload.appRunId || '' }
      },
      cancelRun: async () => true,
      createRunId: () => `run-${++sequence}`,
      now: Date.now,
      nowIso: () => new Date().toISOString()
    })
    try {
      orchestrator.startRound({
        chatId: chat.appChatId,
        prompt: 'Implement four independent changes in this checkout.',
        event: { sender: {} as Electron.WebContents }
      })
      await vi.waitFor(() => expect(dispatched).toHaveLength(1))
      const lead = dispatched[0].appRunId
      expect(dispatched[0].prompt).toContain('ensemble_fanout')
      const workers = roster.participants.slice(1)
      const receipt = await orchestrator.fanoutForRun(lead, {
        targetStage: 'workers',
        prompt: 'Implement your assigned file.',
        mode: 'locked_writers',
        isolation: 'off',
        writeScopes: Object.fromEntries(workers.map(({ role }) => [role, [`src/${role}.ts`]])),
        laneBriefs: Object.fromEntries(workers.map(({ role }) => [role, `Build ${role} module.`]))
      })
      expect(receipt.ok, receipt.message).toBe(true)
      expect(receipt.laneIntents).toHaveLength(4)
      expect(receipt.laneIntents?.every(({ intent }) => intent === 'write')).toBe(true)
      await vi.waitFor(() => expect(dispatched).toHaveLength(5))
      for (const worker of workers) {
        const payload = dispatched.find((run) =>
          run.prompt.includes(`Build ${worker.role} module.`)
        )!
        expect(payload.runtimeWorktree).toBeUndefined()
        const check = (role: string) =>
          orchestrator.validateLaneWriteScopeForRun(payload.appRunId, {
            toolName: 'write_file',
            workspacePath,
            resourcePath: `${workspacePath}/src/${role}.ts`
          })
        expect(check(worker.role).ok).toBe(true)
        expect(check('Lead').ok).toBe(false)
        const route = { appChatId: chat.appChatId, appRunId: payload.appRunId }
        orchestrator.handleProviderOutput(payload.provider, route, {
          type: 'content',
          text: `Finished ${worker.role}`
        })
        orchestrator.handleProviderOutput(payload.provider, route, {
          type: 'result',
          status: 'success'
        })
      }
      const joined = await orchestrator.awaitLanesForRun(lead, {
        laneIds: receipt.laneIds,
        timeoutSeconds: 2
      })
      expect(joined).toMatchObject({
        ok: true,
        status: 'settled',
        settledCount: 4,
        pendingCount: 0
      })
      for (const laneId of receipt.laneIds!) {
        const result = orchestrator.laneResultForRun(lead, { laneId })
        const seat = workers.find((worker) => worker.id === result.participantId)!
        expect(result.laneStatus).toBe('completed')
        expect(result.content).toContain(`Finished ${seat.role}`)
      }
    } finally {
      await orchestrator.cancelRound(chat.appChatId)
    }
  })
})
