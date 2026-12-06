import { describe, expect, it, vi } from 'vitest'
import type { ChatRecord } from '../../../main/store/types'
import { RendererChatPendingDrafts } from './RendererChatPendingDrafts'
import { RendererChatTranscriptPersistence } from './RendererChatTranscriptPersistence'
import { RendererChatConflictNotice } from '../components/RendererChatConflictNotice'
import {
  applyChatTranscriptOps,
  computeChatSubRevisions
} from '../../../shared/chatUpdateTransport'
import type {
  RendererChatTranscriptMutationRequest,
  RendererChatTranscriptMutationResult
} from '../../../shared/rendererChatTranscriptMutation'

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function baseChat(): ChatRecord {
  return {
    appChatId: 'chat-1',
    provider: 'mistral',
    scope: 'global',
    title: 'Old title',
    pinned: false,
    persistenceRevision: 3,
    updatedAt: 1,
    createdAt: 1,
    archived: false,
    providerMetadata: { selectedModelType: 'old-model' },
    messages: [
      { id: 'm1', role: 'user', content: 'Original', timestamp: '2026-09-08T10:00:00.000Z' }
    ],
    runs: [{ runId: 'r1', status: 'running', startedAt: '2026-09-08T10:00:00.000Z' }]
  }
}

function canonicalChat(base: ChatRecord): ChatRecord {
  return {
    ...structuredClone(base),
    title: 'Canonical title',
    persistenceRevision: 4,
    updatedAt: 2,
    runs: [
      {
        ...base.runs[0],
        status: 'failed',
        endedAt: '2026-09-08T11:00:00.000Z',
        staleSettlementProvenance: {
          schemaVersion: 1,
          origin: 'stale-run-reconciler',
          runId: 'r1',
          settledAt: '2026-09-08T11:00:00.000Z',
          previousStatus: 'running',
          authoredEndedAt: true,
          authoredExitCode: true
        }
      }
    ]
  }
}

function persist(chat: ChatRecord): ChatRecord {
  return {
    ...structuredClone(chat),
    persistenceRevision: (chat.persistenceRevision ?? 0) + 1,
    updatedAt: chat.updatedAt + 1
  }
}

describe('renderer canonical convergence lifecycle', () => {
  it('never renders a saved-state conflict popup', () => {
    const base = baseChat()
    const canonical = canonicalChat(base)
    const drafts = new RendererChatPendingDrafts()
    drafts.trackTarget(base)
    drafts.advance(base, canonical, { ...base, title: 'Local title' }, canonical)
    expect(
      RendererChatConflictNotice({
        chatId: 'chat-1',
        drafts,
        beforeResolve: async () => {},
        getCurrent: () => canonical,
        onResolved: () => {}
      })
    ).toBeNull()
  })

  it('converges overlapping transcript edits onto canonical without losing non-conflicting local metadata', () => {
    const base = baseChat()
    const canonical: ChatRecord = {
      ...canonicalChat(base),
      messages: [{ ...base.messages[0], content: 'Canonical edit' }]
    }
    const drafts = new RendererChatPendingDrafts()
    drafts.trackTarget(base)
    const initial = drafts.advance(
      base,
      canonical,
      {
        ...base,
        pinned: true,
        providerMetadata: { selectedModelType: 'new-model' },
        messages: [{ ...base.messages[0], content: 'Diverged local edit' }]
      },
      canonical
    )
    expect(initial?.conflicts).toEqual([])
    expect(initial?.record).toMatchObject({
      title: 'Canonical title',
      pinned: true,
      persistenceRevision: 4,
      providerMetadata: { selectedModelType: 'new-model' }
    })
    expect(initial?.record.messages).toEqual(canonical.messages)

    const remote: ChatRecord = {
      ...canonical,
      persistenceRevision: 5,
      messages: [
        { ...canonical.messages[0], content: 'Remote edit' },
        {
          id: 'remote-new',
          role: 'user',
          content: 'New canonical row',
          timestamp: '2026-09-08T12:00:00.000Z'
        }
      ]
    }
    const merged = drafts.apply(remote, remote, initial?.record)
    expect(drafts.conflicts('chat-1')).toEqual([])
    expect(merged.messages.map(({ id, content }) => [id, content])).toEqual([
      ['m1', 'Remote edit'],
      ['remote-new', 'New canonical row']
    ])
    expect(merged.pinned).toBe(true)
    expect(merged.providerMetadata?.selectedModelType).toBe('new-model')
    expect(merged.persistenceRevision).toBe(5)
  })

  it('drops pending draft state completely once canonical matches converged state', () => {
    const base = baseChat()
    const canonical: ChatRecord = {
      ...canonicalChat(base),
      messages: [{ ...base.messages[0], content: 'Canonical edit' }]
    }
    const drafts = new RendererChatPendingDrafts()
    drafts.trackTarget(base)
    const advanced = drafts.advance(
      base,
      canonical,
      {
        ...base,
        messages: [{ ...base.messages[0], content: 'Stale optimistic row' }]
      },
      canonical
    )
    expect(advanced?.pending).toBe(false)
    expect(advanced?.conflicts).toEqual([])
    expect(advanced?.record).toEqual(canonical)
    expect(drafts.has('chat-1')).toBe(false)
  })

  it('cancel stops recovery retries after a delayed conflict reply, so clear stays empty', async () => {
    const base = baseChat()
    let canonical = canonicalChat(base)
    const drafts = new RendererChatPendingDrafts()
    const target: ChatRecord = {
      ...base,
      messages: [
        ...base.messages,
        {
          id: 'm2',
          role: 'user',
          content: 'Must stay cleared',
          timestamp: '2026-09-08T12:00:00.000Z'
        }
      ]
    }
    let current: ChatRecord | undefined = target
    drafts.trackTarget(target)
    const gate = deferred<void>()
    const firstConflict: RendererChatTranscriptMutationResult = {
      version: 1,
      accepted: false,
      chatId: 'chat-1',
      reason: 'revision-conflict',
      revision: 4,
      canonical: structuredClone(canonical)
    }
    let calls = 0
    const mutate = vi.fn(
      async (
        request: RendererChatTranscriptMutationRequest
      ): Promise<RendererChatTranscriptMutationResult> => {
        if (++calls === 1) {
          await gate.promise
          return firstConflict
        }
        if (request.baseRevision !== canonical.persistenceRevision)
          return {
            version: 1,
            accepted: false,
            chatId: 'chat-1',
            reason: 'revision-conflict',
            revision: canonical.persistenceRevision ?? 0,
            canonical: structuredClone(canonical)
          }
        const messages = applyChatTranscriptOps(canonical.messages, request.transcriptOps)
        if (!messages) throw new Error('Invalid fixture operation')
        canonical = persist({ ...canonical, messages })
        return {
          version: 1,
          accepted: true,
          chatId: 'chat-1',
          revision: canonical.persistenceRevision ?? 0,
          updatedAt: canonical.updatedAt,
          messageCount: canonical.messages.length,
          recordHash: computeChatSubRevisions(canonical).recordHash
        }
      }
    )
    const onUnrecoverable = vi.fn()
    const persistence = new RendererChatTranscriptPersistence({
      mutate,
      loadCanonical: async () => canonical,
      onUnrecoverable,
      onRecovered(_id, before, next, source) {
        const result = drafts.advance(before, next, current, source)
        if (result) current = result.record
      },
      onAccepted(_id, _revision, next, _result, before, source) {
        const result = drafts.advance(before, next, current, source)
        if (result) current = result.record
      }
    })
    expect(persistence.queue(base, target)).toBe(true)
    const flushing = persistence.flush('chat-1')
    drafts.discard('chat-1')
    persistence.cancel('chat-1')
    canonical = { ...canonical, messages: [], runs: [], persistenceRevision: 5 }
    current = canonical
    gate.resolve()
    await flushing
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(onUnrecoverable).not.toHaveBeenCalled()
    expect(canonical.messages).toEqual([])
    expect(current.messages).toEqual([])
  })
})
