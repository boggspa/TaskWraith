import { describe, expect, it, vi } from 'vitest'
import { createHostProjectionSerialQueue } from '../../host-runtime/HostProjectionSerialQueue'
import { createHostBridgeQueuedStartAdapter } from '../host/HostBridgeQueuedStartAdapter'
import {
  createHostBridgeQueuedRoundStartProducer,
  dispatchObservedHostBridgeRound,
  verifyHostBridgeQueuedRoundStartRecord,
  type HostBridgeQueuedRoundStartIdentity
} from '../host/HostBridgeQueuedRoundStartProducer'
import type { AgentRunPayload, RunDispatchObserver } from '../run/AgentRunTypes'
import { createWorkSpanRecorder } from '../perf/WorkSpanRecorder'
import type { AppSettings, ChatRecord, EnsembleParticipant, ProviderId } from '../store/types'
import { EnsembleOrchestrator } from './EnsembleOrchestrator'
import type { EnsembleOrchestratorDeps } from './EnsembleOrchestratorTypes'
import type { EnsembleRoundStartObserver } from './EnsembleRoundStartObserver'

function participant(
  id: string,
  provider: ProviderId,
  order: number,
  role = id
): EnsembleParticipant {
  return {
    id,
    provider,
    enabled: true,
    role,
    instructions: `${role}.`,
    order,
    model: `${provider}-model`,
    permissionPresetId: 'workspace_write',
    stageRole: 'worker'
  }
}

function chat(id: string, participants: EnsembleParticipant[]): ChatRecord {
  return {
    appChatId: id,
    chatKind: 'ensemble',
    scope: 'global',
    provider: participants[0]?.provider || 'codex',
    title: id,
    createdAt: 1,
    updatedAt: 1,
    archived: false,
    messages: [],
    runs: [],
    ensemble: {
      enabled: true,
      maxParticipants: participants.length,
      maxContinuationHops: 0,
      fanoutPolicy: 'off',
      participants
    }
  } as ChatRecord
}

function settings(): AppSettings {
  return {
    storeLocalChatHistory: true,
    storeRawEvents: false,
    ensembleModeEnabled: true,
    chatContextTurns: 8
  } as AppSettings
}

function harness(
  initialChats: ChatRecord[],
  options: {
    invokeAdapterImmediately?: boolean
    spans?: EnsembleOrchestratorDeps['spans']
    persistChatBarrier?: EnsembleOrchestratorDeps['persistChatBarrier']
    onDispatch?: () => void
    scheduleWakeupTimer?: EnsembleOrchestratorDeps['scheduleWakeupTimer']
  } = {}
): {
  orchestrator: EnsembleOrchestrator
  dispatched: AgentRunPayload[]
  getChat: (chatId: string) => ChatRecord | null
  saveChat: (next: ChatRecord) => void
  invokeAdapter: (index: number) => void
  settle: (runId: string) => void
} {
  const chats = new Map(initialChats.map((entry) => [entry.appChatId, entry]))
  const dispatched: AgentRunPayload[] = []
  const observers: Array<RunDispatchObserver | undefined> = []
  const settlements = new Map<string, (result: { dispatched: boolean; appRunId: string }) => void>()
  let sequence = 0
  const invokeAdapterImmediately = options.invokeAdapterImmediately !== false
  const orchestrator = new EnsembleOrchestrator({
    getChat: (chatId) => chats.get(chatId) || null,
    saveChat: (next) => chats.set(next.appChatId, next),
    getSettings: settings,
    ...(options.spans ? { spans: options.spans } : {}),
    ...(options.persistChatBarrier ? { persistChatBarrier: options.persistChatBarrier } : {}),
    ...(options.scheduleWakeupTimer ? { scheduleWakeupTimer: options.scheduleWakeupTimer } : {}),
    dispatch: (payload, _event, observer) => {
      options.onDispatch?.()
      dispatched.push(payload)
      observers.push(observer)
      if (invokeAdapterImmediately) {
        observer?.onAdapterInvoked?.({
          provider: payload.provider,
          appRunId: payload.appRunId || '',
          ...(payload.workspace ? { effectiveWorkspacePath: payload.workspace } : {})
        })
      }
      return new Promise((resolve) => {
        settlements.set(payload.appRunId || '', resolve)
      })
    },
    cancelRun: async () => true,
    createRunId: (provider) => `${provider}-round-start-${++sequence}`,
    now: () => sequence * 10,
    nowIso: () => `2026-09-10T19:00:${String(sequence).padStart(2, '0')}.000Z`
  })
  return {
    orchestrator,
    dispatched,
    getChat: (chatId) => chats.get(chatId) || null,
    saveChat: (next) => {
      chats.set(next.appChatId, next)
    },
    invokeAdapter: (index) => {
      const payload = dispatched[index]
      observers[index]?.onAdapterInvoked?.({
        provider: payload.provider,
        appRunId: payload.appRunId || ''
      })
    },
    settle: (runId) => {
      const resolve = settlements.get(runId)
      if (!resolve) throw new Error(`No live dispatch settlement for ${runId}.`)
      settlements.delete(runId)
      resolve({ dispatched: true, appRunId: runId })
    }
  }
}

describe('EnsembleOrchestrator round_start spans', () => {
  it('uses the configured handoff cap for a coordinated panel (no hard 48 floor)', async () => {
    const initial = chat('panel', [
      participant('peer', 'claude', 1),
      participant('lead', 'codex', 2)
    ])
    initial.ensemble!.bossmanParticipantId = 'lead'
    initial.ensemble!.threadPermissionPresetId = 'workspace_write'
    initial.ensemble!.maxContinuationHops = 2
    const h = harness([initial])
    h.orchestrator.startRound({
      chatId: 'panel',
      prompt: 'Check this plan.',
      event: { sender: {} as Electron.WebContents }
    })
    await vi.waitFor(() => expect(h.dispatched).toHaveLength(1))
    expect(h.getChat('panel')?.ensemble?.activeRound?.maxContinuationHops).toBe(2)
    const runId = h.dispatched[0].appRunId!
    h.orchestrator.handleProviderOutput(
      h.dispatched[0].provider,
      { appRunId: runId, appChatId: 'panel' },
      { type: 'content', text: 'The plan looks fine.' }
    )
    h.orchestrator.markRunExited(runId, 0)
    h.settle(runId)
    await vi.waitFor(() =>
      expect(h.getChat('panel')?.ensemble?.activeRound?.status).toBe('completed')
    )
  })
  it('lets the Panel coordinator answer a discussion request without dispatching idle members', async () => {
    const initial = chat('panel', [
      participant('peer', 'claude', 1),
      participant('lead', 'codex', 2)
    ])
    initial.ensemble!.bossmanParticipantId = 'lead'
    initial.ensemble!.threadPermissionPresetId = 'read_only'
    const h = harness([initial])
    h.orchestrator.startRound({
      chatId: 'panel',
      prompt: 'Before making changes, explain the options.',
      event: { sender: {} as Electron.WebContents }
    })
    await vi.waitFor(() => expect(h.dispatched).toHaveLength(1))
    const runId = h.dispatched[0].appRunId!
    expect(h.dispatched[0].provider).toBe('codex')
    h.orchestrator.handleProviderOutput(
      'codex',
      { appRunId: runId, appChatId: 'panel' },
      { type: 'content', text: 'Here are the options and their tradeoffs.' }
    )
    h.orchestrator.markRunExited(runId, 0)
    h.settle(runId)
    await vi.waitFor(() =>
      expect(h.getChat('panel')?.ensemble?.activeRound?.status).toBe('completed')
    )
    expect(h.dispatched).toHaveLength(1)
  })

  it('dispatches the Captain after a quota-blocked Panel coordinator', async () => {
    const initial = chat('panel', [
      participant('lead', 'codex', 1),
      participant('captain', 'claude', 2)
    ])
    initial.ensemble!.bossmanParticipantId = 'lead'
    initial.ensemble!.captainParticipantIds = ['captain']
    initial.ensemble!.threadPermissionPresetId = 'read_only'
    const h = harness([initial])
    h.orchestrator.startRound({
      chatId: 'panel',
      prompt: 'Check this plan.',
      event: { sender: {} as Electron.WebContents }
    })
    await vi.waitFor(() => expect(h.dispatched).toHaveLength(1))
    const runId = h.dispatched[0].appRunId!
    h.orchestrator.handleProviderOutput(
      'codex',
      { appRunId: runId, appChatId: 'panel' },
      {
        type: 'content',
        text: "You've hit your usage limit."
      }
    )
    h.orchestrator.markRunExited(runId, 0)
    h.settle(runId)
    await vi.waitFor(() => expect(h.dispatched).toHaveLength(2))
    expect(h.dispatched[1].provider).toBe('claude')
    h.settle(h.dispatched[1].appRunId!)
    await h.orchestrator.cancelRound('panel', 'cleanup')
  })

  it('reports a quota-blocked review once and leaves the durable gate pending', async () => {
    const initial = chat('panel', [
      participant('lead', 'codex', 1),
      participant('reviewer', 'claude', 2)
    ])
    initial.ensemble!.bossmanParticipantId = 'lead'
    initial.ensemble!.threadPermissionPresetId = 'read_only'
    // These passes are quota/review behavior, not handoff-cap behavior: give the
    // round enough continuation hops now that coordinated panels no longer get a
    // hard 48 floor.
    initial.ensemble!.maxContinuationHops = 8
    const h = harness([initial])
    const settleAnswer = async (index: number, text: string) => {
      await vi.waitFor(() => expect(h.dispatched).toHaveLength(index + 1))
      const { provider, appRunId: runId } = h.dispatched[index]!
      h.orchestrator.handleProviderOutput(
        provider,
        { appRunId: runId, appChatId: 'panel' },
        { type: 'content', text }
      )
      h.orchestrator.markRunExited(runId!, 0)
      h.settle(runId!)
    }
    h.orchestrator.startRound({
      chatId: 'panel',
      prompt: 'Implement and have the named reviewer check the fix.',
      event: { sender: {} as Electron.WebContents }
    })
    await vi.waitFor(() => expect(h.dispatched).toHaveLength(1))
    expect(
      await h.orchestrator.bossmanControlForRun(h.dispatched[0]!.appRunId, {
        action: 'set_review_gate',
        targetParticipantId: 'reviewer',
        scope: 'Export fix',
        gateId: 'review-fix'
      })
    ).toMatchObject({ ok: true })
    await settleAnswer(0, 'Implemented the fix.')
    expect(h.dispatched[0]!.approvalMode).toBe('plan')
    await settleAnswer(1, 'Claude usage limit reached')
    await settleAnswer(2, 'Implementation finished. The required reviewer cannot run yet.')
    await vi.waitFor(() => expect(h.getChat('panel')?.ensemble?.activeRound?.status).toBe('failed'))
    const closed = h.getChat('panel')!
    expect(closed.ensemble?.bossmanControlState?.reviewGates?.[0]).toMatchObject({
      id: 'review-fix',
      status: 'required'
    })
    expect(
      closed.messages.filter((message) =>
        message.content.includes('Panel blocked. Pending work: Review: Export fix')
      )
    ).toHaveLength(1)
  })

  it('parks a required review with a known quota reset and resumes only that reviewer', async () => {
    const initial = chat('panel', [
      participant('lead', 'claude', 1),
      participant('reviewer', 'codex', 2)
    ])
    initial.ensemble!.bossmanParticipantId = 'lead'
    initial.ensemble!.threadPermissionPresetId = 'workspace_write'
    // These passes are quota/review behavior, not handoff-cap behavior: give the
    // round enough continuation hops now that coordinated panels no longer get a
    // hard 48 floor.
    initial.ensemble!.maxContinuationHops = 8
    const scheduleWakeupTimer =
      vi.fn<NonNullable<EnsembleOrchestratorDeps['scheduleWakeupTimer']>>()
    const h = harness([initial], { scheduleWakeupTimer })
    const answer = async (index: number, text: string) => {
      await vi.waitFor(() => expect(h.dispatched).toHaveLength(index + 1))
      const { provider, appRunId: runId } = h.dispatched[index]!
      h.orchestrator.handleProviderOutput(
        provider,
        { appRunId: runId, appChatId: 'panel' },
        { type: 'content', text }
      )
      h.orchestrator.markRunExited(runId!, 0)
      h.settle(runId!)
    }
    h.orchestrator.startRound({
      chatId: 'panel',
      prompt: 'Verify the export fix.',
      event: { sender: {} as Electron.WebContents }
    })
    await vi.waitFor(() => expect(h.dispatched).toHaveLength(1))
    expect(
      await h.orchestrator.bossmanControlForRun(h.dispatched[0]!.appRunId, {
        action: 'set_review_gate',
        targetParticipantId: 'reviewer',
        scope: 'Export fix',
        gateId: 'review-fix'
      })
    ).toMatchObject({ ok: true })
    await answer(0, 'The implementation is ready.')
    await answer(1, "You've hit your usage limit. Please try again in 120s.")
    await answer(2, 'Required review is waiting for quota.')
    await vi.waitFor(() => expect(scheduleWakeupTimer).toHaveBeenCalledTimes(1))
    expect(h.dispatched).toHaveLength(3)
    const [wakeup] = scheduleWakeupTimer.mock.calls[0]!
    expect(wakeup).toMatchObject({ participantId: 'reviewer', panelReviewRetry: true })
    expect(h.orchestrator.handleWakeupFired(wakeup.wakeupId)).toBe(true)
    await vi.waitFor(() => expect(h.dispatched).toHaveLength(4))
    const retry = h.dispatched[3]!
    expect(retry.provider).toBe('codex')
    expect(retry.approvalMode).toBe('plan')
    expect(
      await h.orchestrator.bossmanControlForRun(retry.appRunId, {
        action: 'submit_review_verdict',
        gateId: 'review-fix',
        verdict: 'passed'
      })
    ).toMatchObject({ ok: true })
    await answer(3, 'Independent review passed.')
    await answer(
      4,
      'Round summary: Fixed.\nDecisions: Ship.\nCorrections: None.\nOpen risks: None.\nNext action: None.'
    )
    await vi.waitFor(() =>
      expect(h.getChat('panel')?.ensemble?.activeRound?.status).toBe('completed')
    )
    expect(scheduleWakeupTimer).toHaveBeenCalledTimes(1)
  })

  it('captures a pre-ledger terminal round before the next round replaces it', async () => {
    const initial = chat('ensemble-chat', [participant('codex', 'codex', 1)])
    initial.ensemble!.activeRound = {
      roundId: 'round-before-ledger',
      status: 'completed',
      prompt: 'Previous fixture round.',
      startedAt: '2026-09-10T18:57:26.000Z',
      endedAt: '2026-09-10T19:00:00.000Z',
      participants: []
    }
    const testHarness = harness([initial])

    testHarness.orchestrator.startRound({
      chatId: 'ensemble-chat',
      prompt: 'Start the next fixture round.',
      event: { sender: {} as Electron.WebContents }
    })
    await vi.waitFor(() => expect(testHarness.dispatched).toHaveLength(1))

    const saved = testHarness.getChat('ensemble-chat')
    expect(saved?.ensemble?.activeRound?.roundId).not.toBe('round-before-ledger')
    expect(saved?.ensemble?.roundWallMsById).toEqual({ 'round-before-ledger': 154_000 })

    testHarness.settle(testHarness.dispatched[0]!.appRunId || '')
    await testHarness.orchestrator.cancelRound('ensemble-chat', 'cleanup')
  })

  it('emits one round_start at first adapter invocation, not at dispatch enqueue', async () => {
    const recorder = createWorkSpanRecorder({ process: 'main', maxRetained: 16 })
    const testHarness = harness([chat('ensemble-chat', [participant('codex', 'codex', 1)])], {
      invokeAdapterImmediately: false,
      spans: recorder
    })
    testHarness.orchestrator.startRound({
      chatId: 'ensemble-chat',
      prompt: 'Go.',
      event: { sender: {} as Electron.WebContents }
    })
    await vi.waitFor(() => expect(testHarness.dispatched).toHaveLength(1))
    expect(recorder.snapshot().spans).toEqual([])

    testHarness.invokeAdapter(0)
    const snapshot = recorder.snapshot()
    expect(snapshot.spans).toHaveLength(1)
    expect(snapshot.spans[0]).toMatchObject({
      chatId: 'ensemble-chat',
      runId: testHarness.dispatched[0]!.appRunId,
      participantId: 'codex',
      kind: 'round_start',
      process: 'main'
    })
    expect(snapshot.spans[0]!.durationMs).toBeGreaterThanOrEqual(0)
    expect(snapshot.byKind.round_start?.count).toBe(1)

    testHarness.invokeAdapter(0)
    expect(recorder.snapshot().spans).toHaveLength(1)
    testHarness.settle(testHarness.dispatched[0]!.appRunId || '')
    await testHarness.orchestrator.cancelRound('ensemble-chat', 'cleanup')
  })

  it('emits no span when no recorder is attached', async () => {
    const testHarness = harness([chat('ensemble-chat', [participant('codex', 'codex', 1)])])
    testHarness.orchestrator.startRound({
      chatId: 'ensemble-chat',
      prompt: 'Go.',
      event: { sender: {} as Electron.WebContents }
    })
    await vi.waitFor(() => expect(testHarness.dispatched).toHaveLength(1))
    testHarness.settle(testHarness.dispatched[0]!.appRunId || '')
    await testHarness.orchestrator.cancelRound('ensemble-chat', 'cleanup')
  })

  it('contains a throwing recorder so dispatch still proceeds', async () => {
    const throwing = {
      record: () => {
        throw new Error('recorder must not break ensemble dispatch')
      }
    }
    const testHarness = harness([chat('ensemble-chat', [participant('codex', 'codex', 1)])], {
      spans: throwing
    })
    testHarness.orchestrator.startRound({
      chatId: 'ensemble-chat',
      prompt: 'Go.',
      event: { sender: {} as Electron.WebContents }
    })
    await vi.waitFor(() => expect(testHarness.dispatched).toHaveLength(1))
    testHarness.settle(testHarness.dispatched[0]!.appRunId || '')
    await testHarness.orchestrator.cancelRound('ensemble-chat', 'cleanup')
  })
})

function pendingRoundBarrier() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function roundObserver(): EnsembleRoundStartObserver & {
  onRoundReserved: ReturnType<typeof vi.fn<(roundId: string) => void>>
  onRoundPersistedBeforeParticipants: ReturnType<typeof vi.fn<(roundId: string) => Promise<void>>>
  onRoundStartUnproven: ReturnType<typeof vi.fn<(roundId: string) => void>>
} {
  return {
    onRoundReserved: vi.fn(),
    onRoundPersistedBeforeParticipants: vi.fn(async () => undefined),
    onRoundStartUnproven: vi.fn()
  }
}

describe('EnsembleOrchestrator durable round-start observation', () => {
  it('proves the actual saved round through the producer and adapter before dispatch', async () => {
    const hostCommandActionId = 'host:command:11111111-1111-4111-8111-111111111111'
    const journal = pendingRoundBarrier()
    const publication = pendingRoundBarrier()
    const order: string[] = []
    const h = harness([chat('ensemble-chat', [participant('codex', 'codex', 1)])], {
      persistChatBarrier: () => journal.promise,
      onDispatch: () => order.push('dispatch')
    })
    const onPrepared = vi.fn(async () => {
      await publication.promise
      order.push('prepared')
    })
    const adapter = createHostBridgeQueuedStartAdapter({
      runProjectionOperation: createHostProjectionSerialQueue(),
      onPrepared
    })
    adapter.register({
      hostCommandActionId,
      threadId: 'ensemble-chat',
      authority: {
        actorId: 'actor-a',
        clientId: 'client-a',
        clientClass: 'desktop',
        commandFingerprint: 'round-start-integration'
      }
    })
    const verify = vi.fn((identity: HostBridgeQueuedRoundStartIdentity) =>
      verifyHostBridgeQueuedRoundStartRecord(h.getChat(identity.threadId), identity)
    )
    const barrier = vi.fn(() => journal.promise)
    const abort = vi.fn()
    const producer = createHostBridgeQueuedRoundStartProducer({
      persistenceEnabled: () => true,
      awaitPromptAndRoundDurable: barrier,
      verifyPromptAndRound: verify
    })
    producer.onAdapter(adapter, abort)
    const observation = producer.observeRound({ hostCommandActionId, threadId: 'ensemble-chat' })
    const result = dispatchObservedHostBridgeRound(observation, (roundStartObserver) =>
      h.orchestrator.startRound({
        chatId: 'ensemble-chat',
        prompt: 'Prove the actual saved round.',
        event: { sender: {} as Electron.WebContents },
        roundStartObserver
      })
    )
    expect(result.status).toBe('started')
    expect(verify).toHaveReturnedWith(true)
    expect(barrier).toHaveBeenCalledExactlyOnceWith({
      hostCommandActionId,
      threadId: 'ensemble-chat',
      roundId: result.roundId
    })
    expect(onPrepared).not.toHaveBeenCalled()
    expect(h.dispatched).toEqual([])
    journal.resolve()
    await vi.waitFor(() => expect(onPrepared).toHaveBeenCalledOnce())
    expect(h.dispatched).toEqual([])
    publication.resolve()
    await vi.waitFor(() => expect(h.dispatched).toHaveLength(1))
    expect(adapter.get(hostCommandActionId)?.prepared).toMatchObject({
      start: { kind: 'ensemble', roundId: result.roundId, participantRunIds: [] },
      effectRefs: expect.arrayContaining([
        { family: 'round', entityId: result.roundId },
        { family: 'thread', entityId: 'ensemble-chat' }
      ])
    })
    expect(adapter.get(hostCommandActionId)?.prepared?.effectRefs).toHaveLength(2)
    expect(verify).toHaveBeenCalledTimes(2)
    expect(order).toEqual(['prepared', 'dispatch'])
    expect(abort).not.toHaveBeenCalled()
    producer.beginShutdown()
    await producer.drain()
    h.settle(h.dispatched[0]!.appRunId || '')
    await h.orchestrator.cancelRound('ensemble-chat', 'cleanup')
  })

  it('returns the reservation immediately and publishes after durability before participant dispatch', async () => {
    const journal = pendingRoundBarrier()
    const publication = pendingRoundBarrier()
    const order: string[] = []
    const h = harness([chat('ensemble-chat', [participant('codex', 'codex', 1)])], {
      persistChatBarrier: () => journal.promise,
      onDispatch: () => order.push('dispatch')
    })
    const observer = roundObserver()
    observer.onRoundReserved.mockImplementation((roundId) => {
      const saved = h.getChat('ensemble-chat')
      expect(saved?.ensemble?.activeRound).toMatchObject({ roundId, status: 'running' })
      expect(saved?.messages).toContainEqual(
        expect.objectContaining({
          id: `ensemble-user-${roundId}`,
          role: 'user',
          metadata: expect.objectContaining({
            kind: 'ensembleRoundPrompt',
            ensembleRoundId: roundId
          })
        })
      )
      order.push('reserved')
    })
    observer.onRoundPersistedBeforeParticipants.mockImplementation(async () => {
      await publication.promise
      order.push('prepared')
    })
    const result = h.orchestrator.startRound({
      chatId: 'ensemble-chat',
      prompt: 'Start with durable evidence.',
      event: { sender: {} as Electron.WebContents },
      roundStartObserver: observer
    })
    expect(result.status).toBe('started')
    expect(observer.onRoundReserved).toHaveBeenCalledExactlyOnceWith(result.roundId)
    expect(observer.onRoundPersistedBeforeParticipants).not.toHaveBeenCalled()
    expect(h.dispatched).toEqual([])
    journal.resolve()
    await vi.waitFor(() =>
      expect(observer.onRoundPersistedBeforeParticipants).toHaveBeenCalledExactlyOnceWith(
        result.roundId
      )
    )
    expect(h.dispatched).toEqual([])
    publication.resolve()
    await vi.waitFor(() => expect(h.dispatched).toHaveLength(1))
    expect(order).toEqual(['reserved', 'prepared', 'dispatch'])
    expect(observer.onRoundStartUnproven).not.toHaveBeenCalled()
    h.settle(h.dispatched[0]!.appRunId || '')
    await h.orchestrator.cancelRound('ensemble-chat', 'cleanup')
  })

  it('abandons observation when ownership is lost while durability is pending', async () => {
    const journal = pendingRoundBarrier()
    const h = harness([chat('ensemble-chat', [participant('codex', 'codex', 1)])], {
      persistChatBarrier: () => journal.promise
    })
    const observer = roundObserver()
    const result = h.orchestrator.startRound({
      chatId: 'ensemble-chat',
      prompt: 'Start.',
      event: { sender: {} as Electron.WebContents },
      roundStartObserver: observer
    })
    const saved = h.getChat('ensemble-chat')!
    h.saveChat({
      ...saved,
      ensemble: {
        ...saved.ensemble!,
        activeRound: { ...saved.ensemble!.activeRound!, roundId: 'replacement-round' }
      }
    })
    journal.resolve()
    await vi.waitFor(() =>
      expect(observer.onRoundStartUnproven).toHaveBeenCalledExactlyOnceWith(result.roundId)
    )
    expect(observer.onRoundPersistedBeforeParticipants).not.toHaveBeenCalled()
    expect(h.dispatched).toEqual([])
    await h.orchestrator.cancelRound('ensemble-chat', 'cleanup')
  })

  it('does not dispatch after cancellation during the observation await', async () => {
    const publication = pendingRoundBarrier()
    const h = harness([chat('ensemble-chat', [participant('codex', 'codex', 1)])])
    const observer = roundObserver()
    observer.onRoundPersistedBeforeParticipants.mockImplementation(() => publication.promise)
    h.orchestrator.startRound({
      chatId: 'ensemble-chat',
      prompt: 'Start.',
      event: { sender: {} as Electron.WebContents },
      roundStartObserver: observer
    })
    await vi.waitFor(() =>
      expect(observer.onRoundPersistedBeforeParticipants).toHaveBeenCalledOnce()
    )
    const cancellation = h.orchestrator.cancelRound('ensemble-chat', 'cancel while publishing')
    publication.resolve()
    await cancellation
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(h.dispatched).toEqual([])
  })

  it.each(['reserved', 'persisted'] as const)(
    'contains a failed %s observer and still dispatches',
    async (phase) => {
      const h = harness([chat('ensemble-chat', [participant('codex', 'codex', 1)])])
      const observer = roundObserver()
      if (phase === 'reserved') {
        observer.onRoundReserved.mockImplementation(() => {
          throw new Error('observer fault')
        })
      } else {
        observer.onRoundPersistedBeforeParticipants.mockRejectedValue(new Error('observer fault'))
      }
      h.orchestrator.startRound({
        chatId: 'ensemble-chat',
        prompt: 'Start despite observational failure.',
        event: { sender: {} as Electron.WebContents },
        roundStartObserver: observer
      })
      await vi.waitFor(() => expect(h.dispatched).toHaveLength(1))
      expect(observer.onRoundStartUnproven).toHaveBeenCalledOnce()
      h.settle(h.dispatched[0]!.appRunId || '')
      await h.orchestrator.cancelRound('ensemble-chat', 'cleanup')
    }
  )

  it('abandons observation on durability failure without dispatching participants', async () => {
    const journal = pendingRoundBarrier()
    const h = harness([chat('ensemble-chat', [participant('codex', 'codex', 1)])], {
      persistChatBarrier: () => journal.promise
    })
    const observer = roundObserver()
    const result = h.orchestrator.startRound({
      chatId: 'ensemble-chat',
      prompt: 'Start.',
      event: { sender: {} as Electron.WebContents },
      roundStartObserver: observer
    })
    journal.reject(new Error('journal unavailable'))
    await vi.waitFor(() =>
      expect(observer.onRoundStartUnproven).toHaveBeenCalledExactlyOnceWith(result.roundId)
    )
    expect(observer.onRoundPersistedBeforeParticipants).not.toHaveBeenCalled()
    expect(h.dispatched).toEqual([])
  })
})
