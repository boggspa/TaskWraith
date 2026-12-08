import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ipcMain } from 'electron'
import { ChatDurabilityTickets } from '../store/ChatDurabilityTickets'
import { DurableMomentGate, installDurableMomentGate } from '../run/DurableMomentGate'
import {
  CHAT_KIND_PERSIST_BARRIER_TIMEOUT_MS,
  ENSEMBLE_CREATE_PERSIST_BARRIER_TIMEOUT_MS,
  registerChatHandlers
} from './chatHandlers'
import type { AppSettings, ChatListItem, ChatRecord, EnsembleParticipant } from '../store/types'
import type {
  RebindChatWorkspaceInput,
  RebindChatWorkspaceOptions,
  SetChatKindInput
} from '../services/ChatService'
import { queuePendingWorkspaceRebind } from '../pendingWorkspaceRebind'

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/taskwraith-chat-handler-test'),
    getVersion: vi.fn(() => 'test')
  },
  ipcMain: {
    handle: vi.fn()
  }
}))

const mockedHandle = vi.mocked(ipcMain.handle)

beforeEach(() => {
  mockedHandle.mockReset()
})

function chat(id: string, overrides: Partial<ChatRecord> = {}): ChatRecord {
  return {
    appChatId: id,
    provider: 'codex',
    title: id,
    scope: 'global',
    createdAt: 1,
    updatedAt: 1,
    archived: false,
    messages: [],
    runs: [],
    ...overrides
  }
}

function chatListItem(record: ChatRecord): ChatListItem {
  return {
    ...record,
    summaryOnly: true,
    messageCount: record.messages.length,
    runCount: record.runs.length
  }
}

function createDeps(overrides: Partial<Parameters<typeof registerChatHandlers>[0]> = {}) {
  const settings = { ensembleModeEnabled: true } as AppSettings
  return {
    // Required rather than optional: the title repair pass defers a busy chat,
    // and a missing liveness source must be a compile error rather than a
    // silent "nothing is running".
    isChatBusy: vi.fn(() => false),
    chatService: {
      getChats: vi.fn(() => [chat('chat-1')]),
      // The reaper's narrow source. `parentChatIds` is deliberately non-empty:
      // it is derived from the WHOLE corpus (including chats the prefilter
      // skipped), so the handler must thread it through rather than let the
      // reaper re-derive parentage from the narrowed list.
      getAbandonedReapCandidates: vi.fn(() => ({
        chats: [chat('chat-1')],
        parentChatIds: new Set<string>(['parent-1'])
      })),
      getWorkspaceCommitAttributionProjections: vi.fn(() => [chat('chat-1')]),
      getChatList: vi.fn(() => []),
      getPinnedMessages: vi.fn(() => []),
      getChat: vi.fn((chatId: string) => chat(chatId)),
      saveChat: vi.fn((record: ChatRecord) => record),
      patchChatComposerSelection: vi.fn(async (request) => ({
        chat: chat(request.chatId),
        changed: true
      })),
      deleteChat: vi.fn(),
      truncateChatHistory: vi.fn((chatId: string) => chat(chatId, { messages: [], runs: [] })),
      clearChats: vi.fn(),
      prepareClearChats: vi.fn(async () => undefined),
      commitClearChats: vi.fn(),
      finishClearChats: vi.fn(),
      createChat: vi.fn(() => chat('created')),
      createGlobalChat: vi.fn(() => chat('global')),
      createEnsembleChat: vi.fn(() => chat('ensemble', { chatKind: 'ensemble' })),
      createSubThread: vi.fn(() => chat('sub-thread')),
      getSubThreads: vi.fn(() => [chat('sub-thread')]),
      createSideChat: vi.fn(() => chat('side-chat', { parentChatRelation: 'sideChat' })),
      getSideChats: vi.fn(() => [chat('side-chat')]),
      setChatKind: vi.fn((args: SetChatKindInput) =>
        chat(args.chatId, { chatKind: args.targetKind })
      ),
      rebindChatWorkspace: vi.fn(
        (args: RebindChatWorkspaceInput | undefined, options?: RebindChatWorkspaceOptions) => {
          if (!args) throw new Error('Missing rebind args')
          const current = chat(args.chatId, {
            scope: 'workspace',
            workspaceId: 'test-1',
            workspacePath: '/Users/chrisizatt/Documents/Test 1'
          })
          options?.assertIdle?.(current)
          return chat(args.chatId, {
            scope: args.scope,
            workspaceId: args.scope === 'workspace' ? args.workspaceId : undefined,
            workspacePath: args.scope === 'workspace' ? args.workspacePath : undefined
          })
        }
      ),
      queueChatWorkspaceRebind: vi.fn((args: RebindChatWorkspaceInput | undefined) => {
        if (!args) throw new Error('Missing rebind args')
        const current = chat(args.chatId, {
          scope: 'workspace',
          workspaceId: 'test-1',
          workspacePath: '/Users/chrisizatt/Documents/Test 1'
        })
        return queuePendingWorkspaceRebind(
          current,
          args.scope === 'global'
            ? {
                schemaVersion: 1,
                scope: 'global',
                queuedAt: '2026-07-29T00:00:00.000Z'
              }
            : {
                schemaVersion: 1,
                scope: 'workspace',
                workspaceId: args.workspaceId,
                workspacePath: args.workspacePath,
                queuedAt: '2026-07-29T00:00:00.000Z'
              }
        )
      })
    },
    deleteExecutionGraphHistoryForChat: vi.fn(async () => undefined),
    revokeApprovalsForChat: vi.fn(),
    beginChatHistoryMutation: vi.fn(),
    finishChatHistoryMutation: vi.fn(),
    deleteChatWithLifecycle: vi.fn(async () => undefined),
    truncateChatWithLifecycle: vi.fn(async (chatId: string) =>
      chat(chatId, { messages: [], runs: [], persistenceRevision: 4 })
    ),
    assertParentChatCreationAllowed: vi.fn(),
    clearExecutionGraphHistory: vi.fn(async () => undefined),
    getSettings: vi.fn(() => settings),
    detectConfiguredProviders: vi.fn(async () => new Set(['codex'] as const)),
    normalizeTranscriptMarkdownMediaForChat: vi.fn((record: ChatRecord) => record),
    maybeScheduleCodexNativeGoalSync: vi.fn(),
    observeSoloSteerTranscriptRows: vi.fn(),
    persistChatGitWorkflow: vi.fn(async (chatId: string) => chat(chatId, {})),
    broadcastThreadUpdate: vi.fn(),
    broadcastThreadList: vi.fn(),
    broadcastChatUpdated: vi.fn(),
    adoptRendererChatMutation: vi.fn(() => true),
    broadcastChatUpdatedExcept: vi.fn(),
    broadcastChatPopoutUpdate: vi.fn(),
    pushRemoteTaskCardDelta: vi.fn(),
    pushRemoteThreadSnapshot: vi.fn(),
    canonicalRemoteWorkspaceId: vi.fn((workspaceId?: string | null) => workspaceId ?? null),
    globalRemoteScope: 'global',
    reapAbandonedChats: vi.fn(() => []),
    getWorkflowChatIds: vi.fn(() => new Set(['workflow-chat'])),
    getScheduledChatIds: vi.fn(() => new Set(['scheduled-chat'])),
    getSharedChatIds: vi.fn(() => new Set(['shared-chat'])),
    getOpenChatPopoutIds: vi.fn(() => new Set<string>()),
    getOpenCanvasChatIds: vi.fn(() => new Set<string>()),
    isHistoryErasureInFlight: vi.fn(() => false),
    resolveSenderChatReadScope: vi.fn(() => ({ kind: 'all' as const })),
    assertSenderCanManageChatCollection: vi.fn(),
    assertSenderChatScope: vi.fn(),
    assertSenderCanRebindChatWorkspace: vi.fn(),
    getChatWorkspaceRebindBlocker: vi.fn(() => null),
    awaitChatRecordPersisted: vi.fn(async () => undefined),
    ...overrides
  }
}

type RegisteredHandler = (event: unknown, ...args: unknown[]) => unknown

function handlerFor(channel: string): RegisteredHandler {
  const handler = mockedHandle.mock.calls.find(([registered]) => registered === channel)?.[1] as
    | RegisteredHandler
    | undefined
  expect(handler).toBeTypeOf('function')
  if (!handler) throw new Error(`Handler not registered: ${channel}`)
  return handler
}

describe('registerChatHandlers', () => {
  it('waits on the migration inventory for creation and rechecks the canonical save after its handoff', async () => {
    let release!: () => void
    let held = true
    const pending = new Promise<void>((resolve) => {
      release = () => {
        held = false
        resolve()
      }
    })
    const deps = createDeps({
      beforeChatInventoryWrite: () => (held ? pending : undefined),
      beforeSaveChat: () => (held ? pending : undefined)
    })
    registerChatHandlers(deps)
    const create = handlerFor('create-global-chat')({})
    const save = handlerFor('save-chat')({}, chat('chat-1', { title: 'After migration' }))
    expect(deps.chatService.createGlobalChat).not.toHaveBeenCalled()
    expect(deps.chatService.saveChat).not.toHaveBeenCalled()
    expect(deps.chatService.getChat).not.toHaveBeenCalled()
    release()
    await Promise.all([create, save])
    expect(deps.chatService.createGlobalChat).toHaveBeenCalledOnce()
    expect(deps.chatService.saveChat).toHaveBeenCalledOnce()
    expect(deps.chatService.getChat).toHaveBeenCalledWith('chat-1')
  })

  it('registers residual chat CRUD handlers', () => {
    registerChatHandlers(createDeps())

    expect(handlerFor('save-chat')).toBeTypeOf('function')
    expect(handlerFor('patch-chat-composer-selection')).toBeTypeOf('function')
    expect(handlerFor('mutate-chat-transcript')).toBeTypeOf('function')
    expect(handlerFor('rebind-chat-workspace')).toBeTypeOf('function')
    expect(handlerFor('delete-chat')).toBeTypeOf('function')
    expect(handlerFor('reap-abandoned-chats')).toBeTypeOf('function')
    expect(handlerFor('truncate-chat')).toBeTypeOf('function')
    expect(handlerFor('clear-chats')).toBeTypeOf('function')
  })

  it('patches composer metadata without a renderer chat-record payload', async () => {
    const messages = [
      {
        id: 'message-1',
        role: 'user' as const,
        content: 'large transcript stays main-owned',
        timestamp: '2026-08-26T12:00:00.000Z'
      }
    ]
    const canonical = chat('chat-1', {
      provider: 'claude',
      messages,
      persistenceRevision: 4,
      providerMetadata: { selectedModelType: 'claude-sonnet-5' }
    })
    const saved = {
      ...canonical,
      providerMetadata: { selectedModelType: 'claude-opus-5' },
      persistenceRevision: 5,
      updatedAt: 5
    }
    const deps = createDeps({
      chatService: {
        ...createDeps().chatService,
        getChat: vi.fn(() => canonical),
        patchChatComposerSelection: vi.fn(async () => ({ chat: saved, changed: true }))
      }
    })
    registerChatHandlers(deps)

    const result = await handlerFor('patch-chat-composer-selection')({} as any, {
      chatId: canonical.appChatId,
      provider: 'claude',
      deferProviderScoped: false,
      patch: { selectedModelType: 'claude-opus-5' }
    })

    expect(result).toEqual({
      ok: true,
      changed: true,
      chatId: canonical.appChatId,
      revision: 5,
      updatedAt: 5
    })
    expect(deps.chatService.patchChatComposerSelection).toHaveBeenCalledWith({
      chatId: canonical.appChatId,
      provider: 'claude',
      deferProviderScoped: false,
      patch: { selectedModelType: 'claude-opus-5' }
    })
    expect(deps.chatService.saveChat).not.toHaveBeenCalled()
    expect(deps.assertSenderChatScope).toHaveBeenCalledWith(
      expect.anything(),
      canonical.appChatId,
      'patch-chat-composer-selection'
    )
    expect(deps.broadcastChatUpdated).toHaveBeenCalledWith(saved)
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith(canonical.appChatId)
  })

  it('skips broadcast for an exact composer selection no-op', async () => {
    const canonical = chat('chat-1', {
      provider: 'claude',
      persistenceRevision: 4,
      providerMetadata: { selectedModelType: 'claude-opus-5' }
    })
    const deps = createDeps({
      chatService: {
        ...createDeps().chatService,
        getChat: vi.fn(() => canonical),
        patchChatComposerSelection: vi.fn(async () => ({ chat: canonical, changed: false }))
      }
    })
    registerChatHandlers(deps)

    await expect(
      handlerFor('patch-chat-composer-selection')({} as any, {
        chatId: canonical.appChatId,
        provider: 'claude',
        patch: { selectedModelType: 'claude-opus-5' }
      }) as Promise<unknown>
    ).resolves.toEqual({
      ok: true,
      changed: false,
      chatId: canonical.appChatId,
      revision: 4,
      updatedAt: canonical.updatedAt
    })
    expect(deps.chatService.patchChatComposerSelection).toHaveBeenCalledTimes(1)
    expect(deps.broadcastChatUpdated).not.toHaveBeenCalled()
  })

  it('rejects malformed or unsafe composer selection patch payloads', async () => {
    const deps = createDeps()
    registerChatHandlers(deps)

    await expect(
      handlerFor('patch-chat-composer-selection')({} as any, {
        chatId: 'chat-1',
        provider: 'claude',
        patch: { messages: [] }
      }) as Promise<unknown>
    ).rejects.toThrow(/Invalid chat composer selection patch/)
    await expect(
      handlerFor('patch-chat-composer-selection')({} as any, {
        chatId: '../settings',
        provider: 'claude',
        patch: { selectedModelType: 'claude-opus-5' }
      }) as Promise<unknown>
    ).rejects.toThrow(/safe chat id/i)
  })

  it('registers chat read handlers against the injected chat service', () => {
    const deps = createDeps()
    registerChatHandlers(deps)

    expect(handlerFor('get-chats')({} as any, 'workspace-1')).toEqual([chat('chat-1')])
    expect(deps.chatService.getChats).toHaveBeenCalledWith('workspace-1')

    expect(handlerFor('get-chat')({} as any, 'chat-1')).toEqual(chat('chat-1'))
    expect(deps.chatService.getChat).toHaveBeenCalledWith('chat-1')
  })

  it('filters a chat popout to its exact Test1 chat and excludes Test3 records', () => {
    const test1 = chat('test-1-chat', {
      scope: 'workspace',
      workspaceId: 'test-1',
      workspacePath: '/Users/chrisizatt/Documents/Test 1'
    })
    const test3 = chat('test-3-chat', {
      scope: 'workspace',
      workspaceId: 'test-3',
      workspacePath: '/Users/chrisizatt/Documents/Test 3'
    })
    const test1ListItem = chatListItem(test1)
    const test3ListItem = chatListItem(test3)
    const getChat = vi.fn((chatId: string) =>
      chatId === test1.appChatId ? test1 : chatId === test3.appChatId ? test3 : null
    )
    const deps = createDeps({
      chatService: {
        ...createDeps().chatService,
        getChats: vi.fn(() => [test1, test3]),
        getChatList: vi.fn(() => [test1ListItem, test3ListItem]),
        getPinnedMessages: vi.fn(() => [
          {
            workspaceId: 'test-1',
            workspaceDisplayName: 'Test 1',
            chats: [
              {
                chatId: test1.appChatId,
                chatTitle: 'Test 1 chat',
                updatedAt: 1,
                workspaceId: 'test-1',
                workspaceDisplayName: 'Test 1',
                messages: []
              },
              {
                chatId: test3.appChatId,
                chatTitle: 'Test 3 chat',
                updatedAt: 1,
                workspaceId: 'test-3',
                workspaceDisplayName: 'Test 3',
                messages: []
              }
            ]
          }
        ]),
        getChat
      },
      resolveSenderChatReadScope: vi.fn(() => ({
        kind: 'chat' as const,
        chatId: test1.appChatId,
        workspaceId: 'test-1'
      }))
    })
    registerChatHandlers(deps)
    const event = { sender: { id: 41 } }

    expect(handlerFor('get-chats')(event)).toEqual([test1])
    expect(handlerFor('get-chat-list')(event)).toEqual([test1ListItem])
    expect(handlerFor('get-pinned-messages')(event)).toEqual([
      expect.objectContaining({
        chats: [expect.objectContaining({ chatId: test1.appChatId })]
      })
    ])
    expect(handlerFor('get-chat')(event, test1.appChatId)).toEqual(test1)
    expect(handlerFor('get-sub-threads')(event, test1.appChatId)).toEqual([])
    expect(handlerFor('get-side-chats')(event, test1.appChatId)).toEqual([])
    expect(deps.chatService.getSubThreads).not.toHaveBeenCalled()
    expect(deps.chatService.getSideChats).not.toHaveBeenCalled()
  })

  it('denies a Test1 chat popout before reading a Test3 chat or collection', () => {
    const deps = createDeps({
      resolveSenderChatReadScope: vi.fn(() => ({
        kind: 'chat' as const,
        chatId: 'test-1-chat',
        workspaceId: 'test-1'
      }))
    })
    registerChatHandlers(deps)
    const event = { sender: { id: 41 } }

    expect(() => handlerFor('get-chat')(event, 'test-3-chat')).toThrow(
      'Renderer does not own this chat read.'
    )
    expect(() => handlerFor('get-chats')(event, 'test-3')).toThrow(
      'Renderer does not own this workspace chat collection.'
    )
    expect(deps.chatService.getChat).not.toHaveBeenCalled()
    expect(deps.chatService.getChats).not.toHaveBeenCalled()
  })

  it('denies non-chat secondary renderers before reading any chat record', () => {
    const deps = createDeps({
      resolveSenderChatReadScope: vi.fn(() => {
        throw new Error('Only chat popouts may read chat records.')
      })
    })
    registerChatHandlers(deps)

    expect(() => handlerFor('get-chat')({ sender: { id: 52 } }, 'test-1-chat')).toThrow(
      'Only chat popouts may read chat records.'
    )
    expect(deps.chatService.getChat).not.toHaveBeenCalled()
  })

  it('broadcasts thread updates for created chat records', async () => {
    const deps = createDeps()
    registerChatHandlers(deps)

    expect(handlerFor('create-chat')({} as any, 'workspace-1', '/repo')).toEqual(chat('created'))
    expect(deps.chatService.createChat).toHaveBeenCalledWith('workspace-1', '/repo')
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('created')

    await expect(handlerFor('create-ensemble-chat')({} as any, undefined)).resolves.toEqual(
      chat('ensemble', { chatKind: 'ensemble' })
    )
    expect(deps.detectConfiguredProviders).toHaveBeenCalledWith(deps.getSettings())
    expect(deps.chatService.createEnsembleChat).toHaveBeenCalledWith(undefined, new Set(['codex']))
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('ensemble')
  })

  it('keeps a created ensemble chat when the Host record persist fails', async () => {
    // Regression: a failed Host persist rejected the whole IPC, so the renderer's
    // discarded create promise turned a Host fault into a dead "New Workspace
    // Chat" menu item. Creation must survive; EnsembleOrchestrator's
    // persistChatBarrier is the hard durability gate before a round dispatches.
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = createDeps({
      awaitChatRecordPersisted: vi.fn(async () => {
        throw new Error('Host persistence failed.')
      })
    })
    registerChatHandlers(deps)

    try {
      await expect(handlerFor('create-ensemble-chat')({} as any, undefined)).resolves.toEqual(
        chat('ensemble', { chatKind: 'ensemble' })
      )
      expect(deps.awaitChatRecordPersisted).toHaveBeenCalledWith('ensemble')
      expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('ensemble')
      // The failure is still reported, after the reply rather than before it.
      await vi.waitFor(() =>
        expect(reported).toHaveBeenCalledWith(
          expect.stringContaining('Host record persist failed for chat ensemble'),
          expect.any(Error)
        )
      )
    } finally {
      reported.mockRestore()
    }
  })

  it('returns a created ensemble chat without waiting for the Host to confirm it', async () => {
    // The reply used to wait for the barrier, whose outcome nothing read: every
    // Team "New thread" paid a Host round trip before the renderer could show
    // it. No timer is advanced here, so a handler that still waits cannot pass.
    vi.useFakeTimers()
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const deps = createDeps({
        awaitChatRecordPersisted: vi.fn(() => new Promise<void>(() => {}))
      })
      registerChatHandlers(deps)

      await expect(handlerFor('create-ensemble-chat')({} as any, undefined)).resolves.toEqual(
        chat('ensemble', { chatKind: 'ensemble' })
      )
      expect(deps.awaitChatRecordPersisted).toHaveBeenCalledWith('ensemble')
      expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('ensemble')
      expect(reported).not.toHaveBeenCalled()

      // A Host that never confirms is still named once the watch expires.
      await vi.advanceTimersByTimeAsync(ENSEMBLE_CREATE_PERSIST_BARRIER_TIMEOUT_MS + 1)
      expect(reported).toHaveBeenCalledWith(
        expect.stringContaining('Host record persist did not confirm chat ensemble')
      )
    } finally {
      reported.mockRestore()
      vi.useRealTimers()
    }
  })

  it('keeps a created ensemble chat when the persist barrier throws before it starts', async () => {
    // The barrier promise is no longer awaited, so a synchronous throw would
    // otherwise surface as an unhandled rejection in main.
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = createDeps({
      awaitChatRecordPersisted: vi.fn(() => {
        throw new Error('Host client unavailable.')
      })
    })
    registerChatHandlers(deps)

    try {
      await expect(handlerFor('create-ensemble-chat')({} as any, undefined)).resolves.toEqual(
        chat('ensemble', { chatKind: 'ensemble' })
      )
      await vi.waitFor(() =>
        expect(reported).toHaveBeenCalledWith(
          expect.stringContaining('Host record persist could not start for chat ensemble'),
          expect.any(Error)
        )
      )
    } finally {
      reported.mockRestore()
    }
  })

  it('preserves the ensemble disabled guard before provider detection', async () => {
    const deps = createDeps({
      getSettings: vi.fn(() => ({ ensembleModeEnabled: false }) as AppSettings)
    })
    registerChatHandlers(deps)

    await expect(handlerFor('create-ensemble-chat')({} as any, undefined)).rejects.toThrow(
      'Ensemble Mode is disabled.'
    )
    expect(deps.detectConfiguredProviders).not.toHaveBeenCalled()
  })

  it.each([
    {
      channel: 'create-chat',
      args: ['workspace-1', '/repo'],
      capability: 'create-chat',
      service: 'createChat'
    },
    {
      channel: 'create-global-chat',
      args: [],
      capability: 'create-global-chat',
      service: 'createGlobalChat'
    },
    {
      channel: 'create-ensemble-chat',
      args: [undefined],
      capability: 'create-ensemble-chat',
      service: 'createEnsembleChat'
    },
    {
      channel: 'clear-chats',
      args: ['workspace-1'],
      capability: 'clear-chats',
      service: 'clearChats'
    },
    {
      channel: 'reap-abandoned-chats',
      args: [{}],
      capability: 'reap-abandoned-chats',
      service: null
    }
  ] as const)(
    'rejects a secondary renderer attempting collection mutation $capability before effects',
    async ({ channel, args, capability, service }) => {
      const assertSenderCanManageChatCollection = vi.fn(() => {
        throw new Error('Only the main renderer may manage the chat collection.')
      })
      const deps = createDeps({ assertSenderCanManageChatCollection })
      registerChatHandlers(deps)
      const event = { sender: { id: 99 } }

      await expect(
        Promise.resolve().then(() => handlerFor(channel)(event, ...args))
      ).rejects.toThrow('Only the main renderer may manage the chat collection.')

      expect(assertSenderCanManageChatCollection).toHaveBeenCalledWith(event, capability)
      if (service) {
        expect(deps.chatService[service]).not.toHaveBeenCalled()
      }
      expect(deps.reapAbandonedChats).not.toHaveBeenCalled()
      expect(deps.detectConfiguredProviders).not.toHaveBeenCalled()
      expect(deps.broadcastThreadUpdate).not.toHaveBeenCalled()
      expect(deps.broadcastThreadList).not.toHaveBeenCalled()
    }
  )

  it('routes the complete set-chat-kind request through canonical ChatService and broadcasts', async () => {
    const deps = createDeps()
    registerChatHandlers(deps)

    const seedParticipant = {
      id: 'seed-1',
      provider: 'codex' as const,
      enabled: true,
      role: 'Boss',
      instructions: '',
      order: 1
    }
    const args: SetChatKindInput = {
      chatId: 'chat-1',
      targetKind: 'ensemble',
      seedParticipant
    }
    const result = await handlerFor('set-chat-kind')({} as any, args)
    expect(result).toEqual(chat('chat-1', { chatKind: 'ensemble' }))
    expect(deps.chatService.setChatKind).toHaveBeenCalledWith(args)
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('chat-1')
  })

  it('blocks a solo→ensemble conversion when ensemble mode is disabled', async () => {
    const deps = createDeps({
      getSettings: vi.fn(() => ({ ensembleModeEnabled: false }) as AppSettings)
    })
    registerChatHandlers(deps)

    await expect(
      handlerFor('set-chat-kind')({} as any, { chatId: 'chat-1', targetKind: 'ensemble' })
    ).rejects.toThrow('Ensemble Mode is disabled.')
    expect(deps.chatService.setChatKind).not.toHaveBeenCalled()
  })

  it('allows an ensemble→solo conversion even when ensemble mode is disabled', async () => {
    const deps = createDeps({
      getSettings: vi.fn(() => ({ ensembleModeEnabled: false }) as AppSettings)
    })
    registerChatHandlers(deps)

    const args: SetChatKindInput = {
      chatId: 'chat-1',
      targetKind: 'single',
      canonicalProvider: 'kimi',
      canonicalProviderMetadata: { selectedModelType: 'kimi-k2.7-code' }
    }
    const result = await handlerFor('set-chat-kind')({} as any, args)
    expect(result).toEqual(chat('chat-1', { chatKind: 'single' }))
    expect(deps.chatService.setChatKind).toHaveBeenCalledWith(args)
  })

  it('fails loudly when the mode switch never reached the durable Host record', async () => {
    // 2026-08-30 wedge: a mode change that silently misses the durable record
    // reverts the user's choice on the next stale delivery (ensemble forced
    // back on mid-session). The handler must throw — and must not broadcast the
    // optimistic record — instead of reporting a success the Host never stored.
    const deps = createDeps({
      awaitChatRecordPersisted: vi.fn(async () => undefined),
      readDurableChatRecord: vi.fn(() => chat('chat-1', { chatKind: 'ensemble' })),
      // Zero so this does not sleep through the post-barrier re-read window.
      chatKindPersistVerifyWindowMs: 0
    })
    registerChatHandlers(deps)

    await expect(
      handlerFor('set-chat-kind')({} as any, { chatId: 'chat-1', targetKind: 'single' })
    ).rejects.toThrow('could not be persisted')
    expect(deps.awaitChatRecordPersisted).toHaveBeenCalledWith('chat-1')
    expect(deps.broadcastThreadUpdate).not.toHaveBeenCalled()
  })

  it('confirms a mode switch once the durable Host record carries it', async () => {
    const deps = createDeps({
      awaitChatRecordPersisted: vi.fn(async () => undefined),
      readDurableChatRecord: vi.fn(() => chat('chat-1', { chatKind: 'ensemble' }))
    })
    registerChatHandlers(deps)

    const result = await handlerFor('set-chat-kind')({} as any, {
      chatId: 'chat-1',
      targetKind: 'ensemble',
      seedParticipant: {
        id: 'seed-1',
        provider: 'codex' as const,
        enabled: true,
        role: 'Boss',
        instructions: '',
        order: 1
      }
    })
    expect(result).toEqual(chat('chat-1', { chatKind: 'ensemble' }))
    expect(deps.awaitChatRecordPersisted).toHaveBeenCalledWith('chat-1')
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('chat-1')
  })

  it('skips durable verification when no Host record exists (history disabled)', async () => {
    const deps = createDeps({
      awaitChatRecordPersisted: vi.fn(async () => undefined),
      readDurableChatRecord: vi.fn(() => null)
    })
    registerChatHandlers(deps)

    await expect(
      handlerFor('set-chat-kind')({} as any, { chatId: 'chat-1', targetKind: 'single' })
    ).resolves.toEqual(chat('chat-1', { chatKind: 'single' }))
  })

  // 2026-09-11 — "Not allowing me to enable Ensemble". The barrier bound is not
  // a failure signal, it only stops waiting, and the Host client's own ceiling
  // is six times longer. Asserting the instant it expires read a record that was
  // merely still in flight and reported a failure the renderer then buried in
  // the thread log, so the toggle looked inert.
  it('confirms a switch whose durable write lands just after the barrier', async () => {
    let reads = 0
    const deps = createDeps({
      awaitChatRecordPersisted: vi.fn(async () => undefined),
      readDurableChatRecord: vi.fn(() => {
        reads += 1
        // Stale for the first two reads, then the Host write lands.
        return chat('chat-1', { chatKind: reads > 2 ? 'ensemble' : 'single' })
      })
    })
    registerChatHandlers(deps)

    await expect(
      handlerFor('set-chat-kind')({} as any, {
        chatId: 'chat-1',
        targetKind: 'ensemble',
        seedParticipant: { id: 'seat-1', provider: 'codex' } as EnsembleParticipant
      })
    ).resolves.toBeDefined()
    expect(reads).toBeGreaterThan(1)
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('chat-1')
  })

  // Turning local history off stops the write entirely but never purges
  // chats/<id>.json, so verifying against that file failed EVERY mode toggle on
  // any profile that once had history on.
  it('skips durable verification entirely when local history is disabled', async () => {
    const readDurableChatRecord = vi.fn(() => chat('chat-1', { chatKind: 'single' }))
    const deps = createDeps({
      awaitChatRecordPersisted: vi.fn(async () => undefined),
      readDurableChatRecord,
      chatKindPersistVerifyWindowMs: 0,
      getSettings: vi.fn(() => ({ storeLocalChatHistory: false }) as AppSettings)
    })
    registerChatHandlers(deps)

    await expect(
      handlerFor('set-chat-kind')({} as any, {
        chatId: 'chat-1',
        targetKind: 'ensemble',
        seedParticipant: { id: 'seat-1', provider: 'codex' } as EnsembleParticipant
      })
    ).resolves.toBeDefined()
    expect(readDurableChatRecord).not.toHaveBeenCalled()
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('chat-1')
  })

  it('does not surface an unreadable durable record as a mode-change failure', async () => {
    const deps = createDeps({
      awaitChatRecordPersisted: vi.fn(async () => undefined),
      readDurableChatRecord: vi.fn(() => {
        throw new SyntaxError('Unexpected end of JSON input')
      }),
      chatKindPersistVerifyWindowMs: 0
    })
    registerChatHandlers(deps)

    await expect(
      handlerFor('set-chat-kind')({} as any, {
        chatId: 'chat-1',
        targetKind: 'ensemble',
        seedParticipant: { id: 'seat-1', provider: 'codex' } as EnsembleParticipant
      })
    ).resolves.toBeDefined()
  })

  it('does not wait forever on a set-chat-kind barrier that never settles', async () => {
    vi.useFakeTimers()
    try {
      const deps = createDeps({
        awaitChatRecordPersisted: vi.fn(() => new Promise<void>(() => {})),
        readDurableChatRecord: vi.fn(() => chat('chat-1', { chatKind: 'single' }))
      })
      registerChatHandlers(deps)

      const pending = handlerFor('set-chat-kind')({} as any, {
        chatId: 'chat-1',
        targetKind: 'single'
      })
      await vi.advanceTimersByTimeAsync(CHAT_KIND_PERSIST_BARRIER_TIMEOUT_MS + 1)
      await expect(pending).resolves.toEqual(chat('chat-1', { chatKind: 'single' }))
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    {
      channel: 'set-chat-kind',
      args: [{ chatId: 'other-chat', targetKind: 'single' }],
      capability: 'set-chat-kind',
      service: null
    },
    {
      channel: 'create-side-chat',
      args: [{ parentChatId: 'other-chat', title: 'Hostile side chat' }],
      capability: 'create-side-chat',
      service: 'createSideChat'
    },
    {
      channel: 'delete-chat',
      args: ['other-chat'],
      capability: 'delete-chat',
      service: 'deleteChat'
    }
  ] as const)(
    'rejects a secondary renderer attempting cross-chat $capability before service or broadcast effects',
    async ({ channel, args, capability, service }) => {
      const assertSenderChatScope = vi.fn(() => {
        throw new Error('Renderer chat ownership does not match this request.')
      })
      const deps = createDeps({ assertSenderChatScope })
      registerChatHandlers(deps)
      const event = { sender: { id: 99 } }

      await expect(
        Promise.resolve().then(() => handlerFor(channel)(event, ...args))
      ).rejects.toThrow('Renderer chat ownership does not match this request.')

      expect(assertSenderChatScope).toHaveBeenCalledWith(event, 'other-chat', capability)
      if (service) expect(deps.chatService[service]).not.toHaveBeenCalled()
      expect(deps.chatService.setChatKind).not.toHaveBeenCalled()
      expect(deps.broadcastThreadUpdate).not.toHaveBeenCalled()
      expect(deps.broadcastThreadList).not.toHaveBeenCalled()
      expect(deps.broadcastChatUpdated).not.toHaveBeenCalled()
    }
  )

  it('atomically rebinds a canonical chat and broadcasts its new workspace grouping', () => {
    const deps = createDeps()
    registerChatHandlers(deps)
    const event = { sender: { id: 42 } }

    const result = handlerFor('rebind-chat-workspace')(event, {
      chatId: 'chat-1',
      scope: 'workspace',
      workspaceId: 'test-3',
      workspacePath: '/Users/chrisizatt/Documents/Test 3'
    })

    expect(deps.assertSenderCanRebindChatWorkspace).toHaveBeenCalledWith(event, 'chat-1')
    expect(result).toMatchObject({
      changed: true,
      chat: {
        appChatId: 'chat-1',
        scope: 'workspace',
        workspaceId: 'test-3',
        workspacePath: '/Users/chrisizatt/Documents/Test 3'
      }
    })
    expect(deps.getChatWorkspaceRebindBlocker).toHaveBeenCalledWith('chat-1')
    expect(deps.broadcastChatUpdated).toHaveBeenCalledWith((result as any).chat)
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('chat-1')
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(1)
  })

  it('rejects an unauthorized secondary renderer before any workspace rebind side effect', () => {
    const deps = createDeps({
      assertSenderCanRebindChatWorkspace: vi.fn(() => {
        throw new Error('Renderer chat ownership does not match this request.')
      })
    })
    registerChatHandlers(deps)
    const event = { sender: { id: 99 } }

    expect(() =>
      handlerFor('rebind-chat-workspace')(event, {
        chatId: 'other-chat',
        scope: 'workspace',
        workspaceId: 'test-3',
        workspacePath: '/Users/chrisizatt/Documents/Test 3'
      })
    ).toThrow('Renderer chat ownership does not match this request.')

    expect(deps.assertSenderCanRebindChatWorkspace).toHaveBeenCalledWith(event, 'other-chat')
    expect(deps.chatService.getChat).not.toHaveBeenCalled()
    expect(deps.chatService.rebindChatWorkspace).not.toHaveBeenCalled()
    expect(deps.getChatWorkspaceRebindBlocker).not.toHaveBeenCalled()
    expect(deps.broadcastChatUpdated).not.toHaveBeenCalled()
    expect(deps.broadcastThreadUpdate).not.toHaveBeenCalled()
    expect(deps.broadcastThreadList).not.toHaveBeenCalled()
  })

  it('returns a canonical no-op without broadcasting workspace churn', () => {
    const canonical = chat('chat-1', {
      scope: 'workspace',
      workspaceId: 'test-3',
      workspacePath: '/Users/chrisizatt/Documents/Test 3'
    })
    const deps = createDeps({
      chatService: {
        ...createDeps().chatService,
        getChat: vi.fn(() => canonical),
        rebindChatWorkspace: vi.fn(() => canonical)
      }
    })
    registerChatHandlers(deps)

    expect(
      handlerFor('rebind-chat-workspace')({} as any, {
        chatId: 'chat-1',
        scope: 'workspace',
        workspaceId: 'test-3',
        workspacePath: '/Users/chrisizatt/Documents/Test 3'
      })
    ).toEqual({ chat: canonical, changed: false })
    expect(deps.broadcastChatUpdated).not.toHaveBeenCalled()
    expect(deps.broadcastThreadUpdate).not.toHaveBeenCalled()
    expect(deps.broadcastThreadList).not.toHaveBeenCalled()
  })

  it.each(['active', 'queued'] as const)(
    'rejects a workspace rebind while main reports %s turn ownership',
    (blocker) => {
      const deps = createDeps({
        getChatWorkspaceRebindBlocker: vi.fn(() => blocker)
      })
      registerChatHandlers(deps)

      expect(() =>
        handlerFor('rebind-chat-workspace')({} as any, {
          chatId: 'chat-1',
          scope: 'workspace',
          workspaceId: 'test-3',
          workspacePath: '/Users/chrisizatt/Documents/Test 3'
        })
      ).toThrow(`turn is ${blocker}`)
      expect(deps.broadcastChatUpdated).not.toHaveBeenCalled()
      expect(deps.broadcastThreadUpdate).not.toHaveBeenCalled()
      expect(deps.broadcastThreadList).not.toHaveBeenCalled()
    }
  )

  it.each(['active', 'queued'] as const)(
    'queues a visible workspace rebind while main reports %s turn ownership',
    (blocker) => {
      const deps = createDeps({
        getChatWorkspaceRebindBlocker: vi.fn(() => blocker)
      })
      registerChatHandlers(deps)

      const result = handlerFor('rebind-chat-workspace')({} as any, {
        chatId: 'chat-1',
        scope: 'workspace',
        workspaceId: 'test-3',
        workspacePath: '/Users/chrisizatt/Documents/Test 3',
        deferIfBusy: true
      })

      expect(result).toMatchObject({
        changed: false,
        deferred: true,
        chat: {
          workspaceId: 'test-1',
          providerMetadata: {
            pendingWorkspaceRebind: {
              workspaceId: 'test-3',
              workspacePath: '/Users/chrisizatt/Documents/Test 3'
            }
          }
        }
      })
      expect(deps.chatService.queueChatWorkspaceRebind).toHaveBeenCalledTimes(1)
      expect(deps.chatService.rebindChatWorkspace).not.toHaveBeenCalled()
      expect(deps.broadcastChatUpdated).toHaveBeenCalledTimes(1)
      expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('chat-1')
      expect(deps.broadcastThreadList).not.toHaveBeenCalled()
    }
  )

  it('fails closed when the main lifecycle ownership guard is not wired', () => {
    const deps = createDeps({ getChatWorkspaceRebindBlocker: undefined })
    registerChatHandlers(deps)

    expect(() =>
      handlerFor('rebind-chat-workspace')({} as any, {
        chatId: 'chat-1',
        scope: 'global'
      })
    ).toThrow('lifecycle guard is unavailable')
    expect(deps.broadcastChatUpdated).not.toHaveBeenCalled()
  })

  it('saves chats with the renderer-save side effects preserved', () => {
    const previous = chat('chat-1', {
      title: 'Old title',
      workspaceId: 'workspace-1',
      runs: [{ runId: 'run-1', provider: 'codex', startedAt: '2026-01-01T00:00:00.000Z' }]
    })
    const next = chat('chat-1', {
      title: 'New title',
      workspaceId: 'workspace-1',
      runs: [
        {
          runId: 'run-1',
          provider: 'codex',
          startedAt: '2026-01-01T00:00:00.000Z',
          endedAt: '2026-01-01T00:00:01.000Z',
          runDiffByPath: { 'src/file.ts': { filePath: 'src/file.ts' } as any }
        }
      ]
    })
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(previous)
    vi.mocked(deps.chatService.saveChat).mockImplementation((record: ChatRecord) => ({
      ...record,
      title: 'New title',
      persistenceRevision: 8
    }))
    registerChatHandlers(deps)

    const saved = handlerFor('save-chat')({} as any, next)

    expect(saved).toMatchObject({
      accepted: true,
      previous,
      chat: {
        appChatId: 'chat-1',
        title: 'New title',
        persistenceRevision: 8
      }
    })

    expect(deps.normalizeTranscriptMarkdownMediaForChat).toHaveBeenCalledWith(next)
    expect(deps.chatService.saveChat).toHaveBeenCalledWith(next, { removalAskedByUser: true })
    expect(deps.observeSoloSteerTranscriptRows).not.toHaveBeenCalled()
    expect(deps.broadcastChatUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        appChatId: 'chat-1',
        title: 'New title'
      })
    )
    expect(deps.maybeScheduleCodexNativeGoalSync).toHaveBeenCalledWith(
      previous,
      expect.objectContaining({ appChatId: 'chat-1' }),
      'renderer-save-chat'
    )
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('chat-1')
    expect(deps.pushRemoteTaskCardDelta).toHaveBeenCalledWith('chat-1')
    expect(deps.pushRemoteThreadSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ appChatId: 'chat-1' }),
      'workspace-1'
    )
  })

  it('records a main-observed steer row only when local chat history is disabled', () => {
    const next = chat('chat-1', {
      messages: [
        {
          id: 'midrun-queued-user-private-steer',
          role: 'user',
          content: 'Keep this row ephemeral.',
          timestamp: '2026-01-01T00:00:00.000Z',
          metadata: {
            kind: 'midRunSteering',
            midRunQueueRunId: 'private-steer',
            midRunQueueSource: 'soloSteer'
          }
        }
      ]
    })
    const deps = createDeps({
      getSettings: vi.fn(
        () => ({ ensembleModeEnabled: true, storeLocalChatHistory: false }) as AppSettings
      )
    })
    registerChatHandlers(deps)

    handlerFor('save-chat')({} as any, next)

    expect(deps.observeSoloSteerTranscriptRows).toHaveBeenCalledWith(next)
  })

  it('records fresh no-history chat identity at the main-owned creation boundary', () => {
    const deps = createDeps({
      getSettings: vi.fn(
        () => ({ ensembleModeEnabled: true, storeLocalChatHistory: false }) as AppSettings
      )
    })
    registerChatHandlers(deps)

    const created = handlerFor('create-chat')({} as any, 'workspace-1', '/repo')

    expect(deps.observeSoloSteerTranscriptRows).toHaveBeenCalledWith(created)
  })

  it('reports a stale save rejection without lending the canonical revision to queued writes', () => {
    const canonical = chat('chat-1', {
      title: 'Main-process mutation',
      persistenceRevision: 8
    })
    const stale = chat('chat-1', {
      title: 'Stale renderer mutation',
      persistenceRevision: 7
    })
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(canonical)
    vi.mocked(deps.chatService.saveChat).mockReturnValue(canonical)
    registerChatHandlers(deps)

    expect(handlerFor('save-chat')({} as any, stale)).toEqual({
      chat: canonical,
      previous: canonical,
      accepted: false
    })
    expect(deps.broadcastChatUpdated).toHaveBeenCalledWith(canonical)
  })

  it('applies compact transcript operations and ACKs without echoing to the sender', () => {
    const previous = chat('chat-1', {
      persistenceRevision: 3,
      messages: [
        {
          id: 'stream',
          role: 'assistant',
          content: 'hel',
          timestamp: 'now'
        }
      ]
    })
    const nextMessage = { ...previous.messages[0], content: 'hello' }
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(previous)
    vi.mocked(deps.chatService.saveChat).mockImplementation((record: ChatRecord) => ({
      ...record,
      persistenceRevision: 4,
      updatedAt: 2
    }))
    registerChatHandlers(deps)
    const event = { sender: { id: 41 } }

    const result = handlerFor('mutate-chat-transcript')(event, {
      version: 1,
      chatId: 'chat-1',
      baseRevision: 3,
      transcriptOps: [{ op: 'update', id: 'stream', message: nextMessage }]
    })

    expect(result).toEqual({
      version: 1,
      accepted: true,
      chatId: 'chat-1',
      revision: 4,
      updatedAt: 2,
      messageCount: 1,
      recordHash: expect.any(String)
    })
    expect(deps.chatService.saveChat).toHaveBeenCalledWith(
      expect.objectContaining({ messages: [nextMessage] }),
      expect.objectContaining({
        authoredTranscript: expect.objectContaining({
          transcriptOps: [{ op: 'update', id: 'stream', message: nextMessage }],
          changedMessageCount: 1
        })
      })
    )
    expect(deps.broadcastChatUpdatedExcept).toHaveBeenCalledWith(
      expect.objectContaining({ persistenceRevision: 4 }),
      41
    )
    expect(deps.adoptRendererChatMutation).toHaveBeenCalledWith(
      41,
      expect.objectContaining({ persistenceRevision: 4 }),
      3
    )
    expect(deps.broadcastChatUpdated).not.toHaveBeenCalled()
  })

  it('returns a full canonical record only for compact mutation recovery', () => {
    const canonical = chat('chat-1', { persistenceRevision: 5 })
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(canonical)
    registerChatHandlers(deps)

    expect(
      handlerFor('mutate-chat-transcript')(
        { sender: { id: 41 } },
        {
          version: 1,
          chatId: 'chat-1',
          baseRevision: 4,
          transcriptOps: [
            {
              op: 'append',
              messages: [
                {
                  id: 'stream',
                  role: 'assistant',
                  content: 'hello',
                  timestamp: 'now'
                }
              ]
            }
          ]
        }
      )
    ).toEqual({
      version: 1,
      accepted: false,
      chatId: 'chat-1',
      revision: 5,
      reason: 'revision-conflict',
      canonical
    })
    expect(deps.chatService.saveChat).not.toHaveBeenCalled()
    expect(deps.broadcastChatUpdatedExcept).not.toHaveBeenCalled()
  })

  it('preserves main-owned graph transcript evidence across renderer saves', () => {
    const durable = chat('chat-1', {
      messages: [
        {
          id: 'graph-output',
          role: 'assistant',
          content: 'Durable result',
          timestamp: 'now',
          runId: 'graph-run',
          metadata: { kind: 'executionGraphAttemptOutput' }
        }
      ],
      runs: [
        {
          runId: 'graph-run',
          provider: 'codex',
          startedAt: '2026-01-01T00:00:00.000Z',
          providerMetadata: { executionGraphAttempt: { schemaVersion: 1 } }
        }
      ]
    })
    const renderer = chat('chat-1', { messages: [], runs: [] })
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(durable)
    vi.mocked(deps.chatService.saveChat).mockImplementation((record) => record)
    registerChatHandlers(deps)

    handlerFor('save-chat')({} as any, renderer)

    expect(deps.chatService.saveChat).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: [expect.objectContaining({ id: 'graph-output', content: 'Durable result' })],
        runs: [expect.objectContaining({ runId: 'graph-run' })]
      }),
      { removalAskedByUser: true }
    )
  })

  it('drops renderer-forged graph transcript rows when no durable graph run owns them', () => {
    const durable = chat('chat-1', { messages: [], runs: [] })
    const renderer = chat('chat-1', {
      messages: [
        {
          id: 'forged-output',
          role: 'assistant',
          content: 'Counterfeit result',
          timestamp: 'now',
          runId: 'forged-run',
          metadata: { kind: 'executionGraphAttemptOutput' }
        }
      ],
      runs: [
        {
          runId: 'forged-run',
          provider: 'codex',
          startedAt: '2026-01-01T00:00:00.000Z',
          providerMetadata: { executionGraphAttempt: { schemaVersion: 1 } }
        }
      ]
    })
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(durable)
    vi.mocked(deps.chatService.saveChat).mockImplementation((record) => record)
    registerChatHandlers(deps)

    handlerFor('save-chat')({} as any, renderer)

    expect(deps.chatService.saveChat).toHaveBeenCalledWith(
      expect.objectContaining({ messages: [], runs: [] }),
      { removalAskedByUser: true }
    )
  })

  it('authorizes save-chat from the payload appChatId before normalization or service effects', () => {
    const assertSenderChatScope = vi.fn(() => {
      throw new Error('Renderer chat ownership does not match this request.')
    })
    const deps = createDeps({ assertSenderChatScope })
    registerChatHandlers(deps)
    const event = { sender: { id: 99 } }
    const hostileRecord = chat('other-chat', { title: 'Cross-chat overwrite' })

    expect(() => handlerFor('save-chat')(event, hostileRecord)).toThrow(
      'Renderer chat ownership does not match this request.'
    )

    expect(assertSenderChatScope).toHaveBeenCalledWith(event, 'other-chat', 'save-chat')
    expect(deps.normalizeTranscriptMarkdownMediaForChat).not.toHaveBeenCalled()
    expect(deps.chatService.getChat).not.toHaveBeenCalled()
    expect(deps.chatService.saveChat).not.toHaveBeenCalled()
    expect(deps.broadcastChatUpdated).not.toHaveBeenCalled()
    expect(deps.maybeScheduleCodexNativeGoalSync).not.toHaveBeenCalled()
    expect(deps.broadcastThreadUpdate).not.toHaveBeenCalled()
    expect(deps.pushRemoteTaskCardDelta).not.toHaveBeenCalled()
    expect(deps.pushRemoteThreadSnapshot).not.toHaveBeenCalled()
  })

  it('routes delete, truncate, and clear chat channels through the injected service', async () => {
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(
      chat('chat-1', {
        messages: [{ id: 'message-1', role: 'user', content: 'hello', timestamp: 'now' }],
        runs: [{ runId: 'run-1', provider: 'codex', startedAt: '2026-01-01T00:00:00.000Z' }]
      })
    )
    vi.mocked(deps.chatService.saveChat).mockImplementation((record: ChatRecord) => ({
      ...record,
      persistenceRevision: 4
    }))
    registerChatHandlers(deps)

    await handlerFor('delete-chat')({} as any, 'chat-1')
    expect(deps.deleteChatWithLifecycle).toHaveBeenCalledWith('chat-1')
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(1)

    const truncated = await handlerFor('truncate-chat')({} as any, 'chat-1')
    expect(deps.truncateChatWithLifecycle).toHaveBeenCalledWith('chat-1')
    expect(truncated).toMatchObject({
      appChatId: 'chat-1',
      messages: [],
      runs: [],
      persistenceRevision: 4
    })
    expect(deps.broadcastChatUpdated).toHaveBeenCalledWith(
      expect.objectContaining({ appChatId: 'chat-1', persistenceRevision: 4 })
    )
    expect(deps.broadcastThreadUpdate).toHaveBeenCalledWith('chat-1')

    await handlerFor('clear-chats')({} as any, 'workspace-1')
    expect(deps.chatService.clearChats).toHaveBeenCalledWith('workspace-1')
    expect(deps.chatService.prepareClearChats).not.toHaveBeenCalled()
    expect(deps.clearExecutionGraphHistory).not.toHaveBeenCalled()
    expect(deps.chatService.commitClearChats).not.toHaveBeenCalled()
    expect(deps.chatService.finishClearChats).not.toHaveBeenCalled()
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(2)
  })

  it('propagates failures from each shared history lifecycle without broadcasting', async () => {
    const baseline = createDeps()
    const deps = createDeps({
      chatService: {
        ...baseline.chatService,
        clearChats: vi.fn(async () => {
          throw new Error('graph clear unresolved')
        })
      },
      deleteChatWithLifecycle: vi.fn(async () => {
        throw new Error('graph cleanup unresolved')
      }),
      truncateChatWithLifecycle: vi.fn(async () => {
        throw new Error('graph cleanup unresolved')
      })
    })
    registerChatHandlers(deps)

    await expect(handlerFor('delete-chat')({} as any, 'chat-1')).rejects.toThrow(
      'graph cleanup unresolved'
    )
    expect(deps.chatService.deleteChat).not.toHaveBeenCalled()
    expect(deps.broadcastThreadList).not.toHaveBeenCalled()

    vi.mocked(deps.chatService.getChat).mockReturnValue(chat('chat-1'))
    await expect(handlerFor('truncate-chat')({} as any, 'chat-1')).rejects.toThrow(
      'graph cleanup unresolved'
    )
    expect(deps.chatService.saveChat).not.toHaveBeenCalled()

    await expect(handlerFor('clear-chats')({} as any)).rejects.toThrow('graph clear unresolved')
    expect(deps.chatService.clearChats).toHaveBeenCalledWith(undefined)
    expect(deps.chatService.prepareClearChats).not.toHaveBeenCalled()
    expect(deps.clearExecutionGraphHistory).not.toHaveBeenCalled()
    expect(deps.chatService.commitClearChats).not.toHaveBeenCalled()
    expect(deps.chatService.finishClearChats).not.toHaveBeenCalled()
    expect(deps.broadcastThreadList).not.toHaveBeenCalled()
  })

  it('passes strict shared-clear failures through without attempting local cleanup', async () => {
    const baseline = createDeps()
    const deps = createDeps({
      chatService: {
        ...baseline.chatService,
        clearChats: vi.fn(async () => {
          throw new Error('strict bridge purge fsync failed')
        })
      }
    })
    registerChatHandlers(deps)

    await expect(handlerFor('clear-chats')({} as any)).rejects.toThrow(
      'strict bridge purge fsync failed'
    )
    expect(deps.chatService.clearChats).toHaveBeenCalledWith(undefined)
    expect(deps.chatService.prepareClearChats).not.toHaveBeenCalled()
    expect(deps.clearExecutionGraphHistory).not.toHaveBeenCalled()
    expect(deps.chatService.commitClearChats).not.toHaveBeenCalled()
    expect(deps.chatService.finishClearChats).not.toHaveBeenCalled()
    expect(deps.broadcastThreadList).not.toHaveBeenCalled()
  })

  it('awaits the shared clear lifecycle before broadcasting completion', async () => {
    let releaseClear!: () => void
    const clear = new Promise<void>((resolve) => {
      releaseClear = resolve
    })
    const baseline = createDeps()
    const deps = createDeps({
      chatService: {
        ...baseline.chatService,
        clearChats: vi.fn(() => clear)
      }
    })
    registerChatHandlers(deps)

    const clearing = handlerFor('clear-chats')({} as any, 'workspace-a')
    await Promise.resolve()

    expect(deps.chatService.clearChats).toHaveBeenCalledWith('workspace-a')
    expect(deps.broadcastThreadList).not.toHaveBeenCalled()

    releaseClear()
    await clearing
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(1)
  })

  it('delete-chat awaits the shared lifecycle choke before broadcasting', async () => {
    let releaseDelete!: () => void
    const deleting = new Promise<void>((resolve) => {
      releaseDelete = resolve
    })
    const deps = createDeps({
      deleteChatWithLifecycle: vi.fn(() => deleting)
    })
    registerChatHandlers(deps)

    const request = handlerFor('delete-chat')({} as any, 'chat-1')
    await Promise.resolve()
    expect(deps.deleteChatWithLifecycle).toHaveBeenCalledWith('chat-1')
    expect(deps.broadcastThreadList).not.toHaveBeenCalled()

    releaseDelete()
    await request
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(1)
  })

  it('reaps abandoned chats with delete-only store guards and broadcasts only on changes', async () => {
    const reapAbandonedChats = vi.fn<
      Parameters<typeof registerChatHandlers>[0]['reapAbandonedChats']
    >((reaperDeps) => {
      reaperDeps.deleteChat('old-chat')
      return ['old-chat']
    })
    const deps = createDeps({
      reapAbandonedChats
    })
    registerChatHandlers(deps)

    await expect(
      handlerFor('reap-abandoned-chats')({} as any, {
        protectedChatIds: ['active-chat'],
        draftChatIds: ['draft-chat'],
        keepChatId: 'created-chat'
      })
    ).resolves.toEqual({ ok: true, reaped: ['old-chat'] })

    expect(reapAbandonedChats).toHaveBeenCalledWith(
      expect.objectContaining({
        getChats: expect.any(Function),
        getWorkflowChatIds: deps.getWorkflowChatIds,
        getScheduledChatIds: deps.getScheduledChatIds,
        getSharedChatIds: deps.getSharedChatIds,
        deleteChat: expect.any(Function)
      }),
      {
        protectedChatIds: ['active-chat'],
        draftChatIds: ['draft-chat'],
        keepChatId: 'created-chat'
      }
    )
    const reaperDeps = reapAbandonedChats.mock.calls[0]![0]
    expect(reaperDeps.getChats()).toEqual([chat('chat-1')])
    // Whole-corpus parentage reaches the reaper. Without it the reaper falls
    // back to deriving parents from the narrowed list, which no longer holds
    // the started children that prove a shell is a parent.
    expect(reaperDeps.getParentChatIds?.()).toEqual(new Set(['parent-1']))
    expect(deps.deleteChatWithLifecycle).toHaveBeenCalledWith('old-chat')
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(1)

    reapAbandonedChats.mockReturnValueOnce([])
    await expect(handlerFor('reap-abandoned-chats')({} as any, {})).resolves.toEqual({
      ok: true,
      reaped: []
    })
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(1)
  })

  it('does not re-scan the corpus for a candidate it just selected (no await occurred yet)', async () => {
    // MEASURED (scratchpad/measure_chats.js against live userData, 2026-08-07):
    // a full AppStore.getChats() corpus scan cold-parses every chats/*.json
    // file. The loop used to call selectCandidates() -> reapAbandonedChats()
    // once to build the candidate list and then AGAIN for every candidate
    // inside the delete loop, including the very first one -- a re-check
    // across a ZERO-WIDTH window where nothing could have changed, because no
    // `await` happens between building the list and checking candidate #1.
    // For the common real-world case (a single standing abandoned draft) that
    // paid for the full scan twice for no reason. This test does not touch
    // the freshness re-check for a candidate that follows an awaited
    // deleteChatWithLifecycle -- that path stays covered by
    // 're-validates each candidate against live records before its own
    // deletion' above, which still requires (and gets) a fresh
    // reapAbandonedChats call per such candidate.
    const reapAbandonedChats = vi.fn<
      Parameters<typeof registerChatHandlers>[0]['reapAbandonedChats']
    >((reaperDeps) => {
      reaperDeps.deleteChat('old-chat')
      return ['old-chat']
    })
    const deps = createDeps({ reapAbandonedChats })
    registerChatHandlers(deps)

    await expect(handlerFor('reap-abandoned-chats')({} as any, {})).resolves.toEqual({
      ok: true,
      reaped: ['old-chat']
    })

    expect(reapAbandonedChats).toHaveBeenCalledTimes(1)
  })

  it('authoritatively protects live chat popouts after their handoff payload is consumed', async () => {
    const reapAbandonedChats = vi.fn<
      Parameters<typeof registerChatHandlers>[0]['reapAbandonedChats']
    >(() => [])
    const deps = createDeps({
      reapAbandonedChats,
      getOpenChatPopoutIds: vi.fn(() => new Set(['open-popout', 'already-protected']))
    })
    registerChatHandlers(deps)

    await expect(
      handlerFor('reap-abandoned-chats')({} as any, {
        protectedChatIds: ['active-chat', 'already-protected'],
        draftChatIds: ['draft-chat'],
        keepChatId: 'created-chat'
      })
    ).resolves.toEqual({ ok: true, reaped: [] })

    expect(reapAbandonedChats).toHaveBeenCalledWith(expect.any(Object), {
      protectedChatIds: ['active-chat', 'already-protected', 'open-popout'],
      draftChatIds: ['draft-chat'],
      keepChatId: 'created-chat'
    })
  })

  it('reaps multiple candidates strictly sequentially — the store admits one intent at a time', async () => {
    const available = ['stale-1', 'stale-2', 'stale-3']
    const reapAbandonedChats = vi.fn<
      Parameters<typeof registerChatHandlers>[0]['reapAbandonedChats']
    >((reaperDeps) => {
      for (const id of available) reaperDeps.deleteChat(id)
      return [...available]
    })
    let inFlight = 0
    let maxInFlight = 0
    const deleteChatWithLifecycle = vi.fn(async (chatId: string) => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await Promise.resolve()
      available.splice(available.indexOf(chatId), 1)
      inFlight -= 1
    })
    const deps = createDeps({ reapAbandonedChats, deleteChatWithLifecycle })
    registerChatHandlers(deps)

    await expect(handlerFor('reap-abandoned-chats')({} as any, {})).resolves.toEqual({
      ok: true,
      reaped: ['stale-1', 'stale-2', 'stale-3']
    })
    expect(maxInFlight).toBe(1)
    expect(deleteChatWithLifecycle).toHaveBeenCalledTimes(3)
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(1)
  })

  it('defers entirely while a durable history erasure is in flight', async () => {
    const reapAbandonedChats = vi.fn<
      Parameters<typeof registerChatHandlers>[0]['reapAbandonedChats']
    >((reaperDeps) => {
      reaperDeps.deleteChat('stale-1')
      return ['stale-1']
    })
    const deps = createDeps({
      reapAbandonedChats,
      isHistoryErasureInFlight: vi.fn(() => true)
    })
    registerChatHandlers(deps)

    await expect(handlerFor('reap-abandoned-chats')({} as any, {})).resolves.toEqual({
      ok: true,
      reaped: []
    })
    expect(reapAbandonedChats).not.toHaveBeenCalled()
    expect(deps.deleteChatWithLifecycle).not.toHaveBeenCalled()
    expect(deps.broadcastThreadList).not.toHaveBeenCalled()
  })

  it('stops mid-loop when an erasure starts, keeping the already-reaped ids honest', async () => {
    const available = ['stale-1', 'stale-2']
    const reapAbandonedChats = vi.fn<
      Parameters<typeof registerChatHandlers>[0]['reapAbandonedChats']
    >((reaperDeps) => {
      for (const id of available) reaperDeps.deleteChat(id)
      return [...available]
    })
    let erasing = false
    const deleteChatWithLifecycle = vi.fn(async (chatId: string) => {
      available.splice(available.indexOf(chatId), 1)
      // A user-initiated delete/clear lands right after the first reap.
      erasing = true
    })
    const deps = createDeps({
      reapAbandonedChats,
      deleteChatWithLifecycle,
      isHistoryErasureInFlight: vi.fn(() => erasing)
    })
    registerChatHandlers(deps)

    await expect(handlerFor('reap-abandoned-chats')({} as any, {})).resolves.toEqual({
      ok: true,
      reaped: ['stale-1']
    })
    expect(deleteChatWithLifecycle).toHaveBeenCalledTimes(1)
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(1)
  })

  it('re-validates each candidate against live records before its own deletion', async () => {
    const available = ['stale-1', 'stale-2']
    const reapAbandonedChats = vi.fn<
      Parameters<typeof registerChatHandlers>[0]['reapAbandonedChats']
    >((reaperDeps) => {
      for (const id of available) reaperDeps.deleteChat(id)
      return [...available]
    })
    const deleteChatWithLifecycle = vi.fn(async (chatId: string) => {
      available.splice(available.indexOf(chatId), 1)
      // While stale-1 deletes, stale-2 gains protection (message/draft/link).
      const index = available.indexOf('stale-2')
      if (index >= 0) available.splice(index, 1)
    })
    const deps = createDeps({ reapAbandonedChats, deleteChatWithLifecycle })
    registerChatHandlers(deps)

    await expect(handlerFor('reap-abandoned-chats')({} as any, {})).resolves.toEqual({
      ok: true,
      reaped: ['stale-1']
    })
    expect(deleteChatWithLifecycle).toHaveBeenCalledTimes(1)
    expect(deleteChatWithLifecycle).not.toHaveBeenCalledWith('stale-2')
  })

  it('reports the partially-reaped ids when a lifecycle deletion rejects', async () => {
    const available = ['stale-1', 'stale-2']
    const reapAbandonedChats = vi.fn<
      Parameters<typeof registerChatHandlers>[0]['reapAbandonedChats']
    >((reaperDeps) => {
      for (const id of available) reaperDeps.deleteChat(id)
      return [...available]
    })
    const deleteChatWithLifecycle = vi.fn(async (chatId: string) => {
      if (chatId === 'stale-2') throw new Error('History deletion is still pending.')
      available.splice(available.indexOf(chatId), 1)
    })
    const deps = createDeps({ reapAbandonedChats, deleteChatWithLifecycle })
    registerChatHandlers(deps)

    await expect(handlerFor('reap-abandoned-chats')({} as any, {})).resolves.toEqual({
      ok: false,
      reaped: ['stale-1']
    })
    expect(deps.broadcastThreadList).toHaveBeenCalledTimes(1)
  })
})

describe('the replies that report a message accepted, under barrier durability', () => {
  afterEach(() => installDurableMomentGate(null))

  const turn = () => new Promise((resolve) => setImmediate(resolve))

  /**
   * The gate the store installs while the switch is on, over tickets the test
   * takes as the store's save would, with its clock and bound in the test's hands.
   */
  function gated() {
    const clock = { now: 0 }
    const tickets = new ChatDurabilityTickets({ now: () => clock.now })
    const timers: Array<() => void> = []
    const gate = new DurableMomentGate({
      source: tickets,
      now: () => clock.now,
      setTimer: (callback) => {
        timers.push(callback)
        return callback
      },
      clearTimer: () => {}
    })
    installDurableMomentGate(gate)
    return { clock, tickets, gate, expire: () => timers.splice(0).forEach((fire) => fire()) }
  }

  /** A save of a user message whose ticket waits for a barrier the test settles. */
  function messageSavedOnHeldBarrier(
    tickets: ChatDurabilityTickets,
    deps: ReturnType<typeof createDeps>
  ) {
    let settle!: { resolve(): void; reject(reason: unknown): void }
    const barrier = new Promise<void>((resolve, reject) => (settle = { resolve, reject }))
    vi.mocked(deps.chatService.saveChat).mockImplementation((record: ChatRecord) => {
      tickets.note(record.appChatId, 8, 'user_message', barrier)
      return { ...record, persistenceRevision: 8 }
    })
    return settle
  }

  const sent = chat('chat-1', {
    persistenceRevision: 7,
    messages: [{ id: 'user-1', role: 'user', content: 'Ship it', timestamp: 'now' }]
  })

  it('save-chat replies only once the message the save accepted is on the disk', async () => {
    const { clock, tickets } = gated()
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(chat('chat-1', { persistenceRevision: 7 }))
    const settle = messageSavedOnHeldBarrier(tickets, deps)
    registerChatHandlers(deps)

    const reply = handlerFor('save-chat')({} as any, sent)
    expect(reply).toBeInstanceOf(Promise)
    let replied = false
    void (reply as Promise<unknown>).then(() => (replied = true))
    await turn()
    expect(replied).toBe(false)

    settle.resolve()
    await expect(reply).resolves.toMatchObject({ accepted: true, chat: { persistenceRevision: 8 } })
    // Covered: once its grace has passed, it is no missing gate.
    clock.now += 60_000
    expect(tickets.snapshot()).toMatchObject({
      missingGates: 0,
      moments: { user_message: { covered: 1 } }
    })
  })

  it('save-chat replies at the bound when the disk hangs, and counts the wait as overdue', async () => {
    const { tickets, gate, expire } = gated()
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(chat('chat-1', { persistenceRevision: 7 }))
    messageSavedOnHeldBarrier(tickets, deps)
    registerChatHandlers(deps)

    const reply = handlerFor('save-chat')({} as any, sent)
    expect(reply).toBeInstanceOf(Promise)
    expire()

    await expect(reply).resolves.toMatchObject({ accepted: true })
    expect(gate.snapshot()).toMatchObject({ waits: 1, overdue: 1 })
  })

  it('save-chat fails its reply when the disk refused the sync, as a save that throws does', async () => {
    const { tickets } = gated()
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(chat('chat-1', { persistenceRevision: 7 }))
    const settle = messageSavedOnHeldBarrier(tickets, deps)
    registerChatHandlers(deps)
    const refusal = new Error('EIO: the disk refused')

    const reply = handlerFor('save-chat')({} as any, sent)
    settle.reject(refusal)

    await expect(reply).rejects.toBe(refusal)
  })

  it('save-chat replies at once, and synchronously, to a save with no moment', () => {
    gated()
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(chat('chat-1', { persistenceRevision: 7 }))
    registerChatHandlers(deps)

    const reply = handlerFor('save-chat')({} as any, chat('chat-1', { title: 'Renamed' }))

    expect(reply).not.toBeInstanceOf(Promise)
    expect(reply).toMatchObject({ chat: { title: 'Renamed' } })
  })

  it('mutate-chat-transcript replies only once the message it appended is on the disk, or at the bound', async () => {
    const { tickets, gate, expire } = gated()
    const previous = chat('chat-1', { persistenceRevision: 3, messages: [] })
    const appended = { id: 'user-2', role: 'user' as const, content: 'And this', timestamp: 'now' }
    for (const hang of [false, true]) {
      const deps = createDeps()
      vi.mocked(deps.chatService.getChat).mockReturnValue(previous)
      const settle = messageSavedOnHeldBarrier(tickets, deps)
      mockedHandle.mockReset()
      registerChatHandlers(deps)

      const reply = handlerFor('mutate-chat-transcript')(
        { sender: { id: 41 } },
        {
          version: 1,
          chatId: 'chat-1',
          baseRevision: 3,
          transcriptOps: [{ op: 'append', messages: [appended] }]
        }
      )
      expect(reply).toBeInstanceOf(Promise)
      let replied = false
      void (reply as Promise<unknown>).then(() => (replied = true))
      await turn()
      expect(replied).toBe(false)

      if (hang) expire()
      else settle.resolve()
      await expect(reply).resolves.toMatchObject({ accepted: true, revision: 8 })
    }
    expect(gate.snapshot()).toMatchObject({ waits: 2, overdue: 1 })
  })
})

describe('the removals the user asks for, as the routes say', () => {
  const previous = chat('chat-1', {
    persistenceRevision: 3,
    messages: [
      { id: 'user-1', role: 'user', content: 'First question', timestamp: 'now' },
      { id: 'reply-1', role: 'assistant', content: 'An answer', timestamp: 'now' },
      { id: 'user-2', role: 'user', content: 'Second question', timestamp: 'now' },
      { id: 'reply-2', role: 'assistant', content: 'Another answer', timestamp: 'now' }
    ]
  })

  it("saves a renderer's whole record as one whose removals the user asked for", () => {
    const deps = createDeps()
    vi.mocked(deps.chatService.getChat).mockReturnValue(previous)
    registerChatHandlers(deps)
    // The user deleted a message: the renderer saves the record without it.
    const deleted = {
      ...previous,
      messages: previous.messages.filter((row) => row.id !== 'reply-1')
    }

    handlerFor('save-chat')({} as any, deleted)

    expect(deps.chatService.saveChat).toHaveBeenCalledWith(deleted, { removalAskedByUser: true })
  })

  it("saves an edit and resend as cutting rows at the user's asking, and no other transcript mutation", () => {
    const mutations: Record<string, unknown[]> = {
      'an edit and resend': [
        {
          op: 'update',
          id: 'user-2',
          message: { ...previous.messages[2], content: 'Second question, again' }
        },
        { op: 'truncateFrom', id: 'user-2' }
      ],
      // The solo stream's tail lane: what it deletes is the run's own output.
      "the stream's tail": [{ op: 'delete', id: 'reply-2' }],
      'a message appended': [
        {
          op: 'append',
          messages: [{ id: 'user-3', role: 'user', content: 'Third', timestamp: 'now' }]
        }
      ]
    }
    const asked: Record<string, boolean> = {}
    for (const [name, transcriptOps] of Object.entries(mutations)) {
      const deps = createDeps()
      vi.mocked(deps.chatService.getChat).mockReturnValue(previous)
      vi.mocked(deps.chatService.saveChat).mockImplementation((record: ChatRecord) => ({
        ...record,
        persistenceRevision: 4
      }))
      mockedHandle.mockReset()
      registerChatHandlers(deps)

      const result = handlerFor('mutate-chat-transcript')(
        { sender: { id: 41 } },
        { version: 1, chatId: 'chat-1', baseRevision: 3, transcriptOps }
      )

      expect(result, name).toMatchObject({ accepted: true })
      expect(deps.chatService.saveChat, name).toHaveBeenCalledWith(
        expect.objectContaining({ appChatId: 'chat-1' }),
        expect.objectContaining({ authoredTranscript: expect.anything() })
      )
      asked[name] = vi
        .mocked(deps.chatService.saveChat)
        .mock.calls.some((call) => JSON.stringify(call).includes('"removalAskedByUser":true'))
    }
    expect(asked).toEqual({
      'an edit and resend': true,
      "the stream's tail": false,
      'a message appended': false
    })
  })
})
