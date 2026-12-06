import { describe, expect, it, vi } from 'vitest'
import type { ChatRecord } from '../../../main/store/types'
import { RendererChatPendingDrafts } from './RendererChatPendingDrafts'
import { saveWholeChatRecord } from './wholeRecordChatSave'

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function makeChat(overrides: Partial<ChatRecord> = {}): ChatRecord {
  return {
    appChatId: 'chat-1',
    provider: 'claude',
    scope: 'global',
    title: 'Thread',
    pinned: false,
    persistenceRevision: 2,
    updatedAt: 10,
    createdAt: 1,
    archived: false,
    messages: [{ id: 'm1', role: 'user', content: 'Hello', timestamp: '2026-12-06T00:00:00.000Z' }],
    runs: [],
    ...overrides
  }
}

describe('saveWholeChatRecord', () => {
  it('does not republish or resurrect a chat that was discarded while saveChat was in flight', async () => {
    const drafts = new RendererChatPendingDrafts()
    const edited = makeChat({ pinned: true })
    drafts.trackTarget(edited)
    const cache = new Map<string, ChatRecord>([['chat-1', edited]])

    const reply = deferred<ChatRecord>()
    const saveChat = vi.fn(() => reply.promise)
    const publish = vi.fn((record: ChatRecord) => {
      cache.set(record.appChatId, record)
    })

    const saving = saveWholeChatRecord({
      chatId: 'chat-1',
      fallbackTarget: edited,
      drafts,
      getCurrent: (id) => cache.get(id),
      saveChat,
      publish
    })

    // User deletes, resets, or rewinds the chat before saveChat resolves.
    drafts.discard('chat-1')
    cache.delete('chat-1')

    reply.resolve({ ...edited, persistenceRevision: 3, updatedAt: 20 })
    await saving

    expect(publish).not.toHaveBeenCalled()
    expect(cache.has('chat-1')).toBe(false)
  })

  it('skips saving altogether if the target was already discarded during the debounce window', async () => {
    const drafts = new RendererChatPendingDrafts()
    const edited = makeChat({ pinned: true })
    drafts.trackTarget(edited)
    const cache = new Map<string, ChatRecord>([['chat-1', edited]])

    // Discarded before the debounced timer fires.
    drafts.discard('chat-1')
    cache.delete('chat-1')

    const saveChat = vi.fn(async (record: ChatRecord) => ({
      ...record,
      persistenceRevision: 3,
      updatedAt: 20
    }))
    const publish = vi.fn()

    const result = await saveWholeChatRecord({
      chatId: 'chat-1',
      fallbackTarget: edited,
      drafts,
      getCurrent: (id) => cache.get(id),
      saveChat,
      publish
    })

    expect(result).toBeUndefined()
    expect(saveChat).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it('advances persistenceRevision and preserves newer local edits made while saveChat was in flight', async () => {
    const drafts = new RendererChatPendingDrafts()
    const edited = makeChat({ pinned: true })
    drafts.trackTarget(edited)
    const cache = new Map<string, ChatRecord>([['chat-1', edited]])

    const reply = deferred<ChatRecord>()
    const saveChat = vi.fn(() => reply.promise)
    const publish = vi.fn((record: ChatRecord) => {
      cache.set(record.appChatId, record)
    })

    const saving = saveWholeChatRecord({
      chatId: 'chat-1',
      fallbackTarget: edited,
      drafts,
      getCurrent: (id) => cache.get(id),
      saveChat,
      publish
    })

    // User makes another edit while the first save is still awaiting IPC.
    const newerLocal = {
      ...edited,
      providerMetadata: { selectedModelType: 'claude-opus-5-5' }
    }
    drafts.trackTarget(newerLocal)
    cache.set('chat-1', newerLocal)

    reply.resolve({ ...edited, persistenceRevision: 3, updatedAt: 20 })
    await saving

    expect(publish).toHaveBeenCalledTimes(1)
    expect(cache.get('chat-1')).toMatchObject({
      pinned: true,
      persistenceRevision: 3,
      providerMetadata: { selectedModelType: 'claude-opus-5-5' }
    })
  })
})
