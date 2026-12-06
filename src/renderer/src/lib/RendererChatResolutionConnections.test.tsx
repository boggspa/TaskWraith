import { describe, expect, it, vi } from 'vitest'
import type { ChatRecord } from '../../../main/store/types'
import { RendererChatPendingDrafts } from './RendererChatPendingDrafts'
import { RendererChatTranscriptPersistence } from './RendererChatTranscriptPersistence'
import { planConflictGatedChatSave } from './conflictGatedChatSave'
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
    providerMetadata: { selectedModelType: 'old-model', sharedKey: 'old' },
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

describe('renderer conflict resolution lifecycle', () => {
  it('retains unsaved local transcript edits on overlap, keeps canonical additions, and gates whole-record saves', () => {
    const base = baseChat()
    const canonical: ChatRecord = {
      ...canonicalChat(base),
      messages: [
        { ...base.messages[0], content: 'Canonical edit' },
        {
          id: 'remote-new',
          role: 'assistant',
          content: 'New canonical row',
          timestamp: '2026-09-08T11:30:00.000Z'
        }
      ]
    }
    const local: ChatRecord = {
      ...base,
      title: 'Conflicting local title',
      pinned: true,
      messages: [
        { ...base.messages[0], content: 'Local edit' },
        {
          id: 'local-unsaved',
          role: 'user',
          content: 'Unsaved local follow-up',
          timestamp: '2026-09-08T11:45:00.000Z'
        }
      ]
    }

    const drafts = new RendererChatPendingDrafts()
    drafts.trackTarget(local)
    const advanced = drafts.advance(base, canonical, local, canonical)
    if (!advanced) throw new Error('Unexpected cancelled draft')

    // Small field (`title`) takes canonical, non-conflicting `pinned` stays local,
    // and unsaved local transcript edits are retained rather than thrown away.
    expect(advanced.record.title).toBe('Canonical title')
    expect(advanced.record.pinned).toBe(true)
    expect(advanced.record.messages.map(({ id, content }) => [id, content])).toEqual([
      ['m1', 'Local edit'],
      ['local-unsaved', 'Unsaved local follow-up'],
      ['remote-new', 'New canonical row']
    ])
    expect(advanced.conflicts).toEqual(['messages'])
    expect(drafts.conflicts('chat-1')).toEqual(['messages'])
    expect(advanced.record.persistenceRevision).toBe(3)
    expect(
      planConflictGatedChatSave({
        draftConflicts: drafts.conflicts('chat-1'),
        ensembleSliceEdit: false
      })
    ).toBe('skip')

    // Subsequent canonical deliveries keep local transcript edits while appending new canonical rows.
    const nextRemote: ChatRecord = {
      ...canonical,
      persistenceRevision: 5,
      messages: [
        ...canonical.messages,
        {
          id: 'remote-new-2',
          role: 'assistant',
          content: 'Second canonical row',
          timestamp: '2026-09-08T12:00:00.000Z'
        }
      ]
    }
    const applied = drafts.apply(nextRemote, nextRemote, advanced.record)
    expect(applied.messages.map(({ id, content }) => [id, content])).toEqual([
      ['m1', 'Local edit'],
      ['local-unsaved', 'Unsaved local follow-up'],
      ['remote-new', 'New canonical row'],
      ['remote-new-2', 'Second canonical row']
    ])
    expect(drafts.conflicts('chat-1')).toEqual(['messages'])
  })

  it('resolves run and nested metadata conflicts at the exact path without dropping non-conflicting runs or sibling keys', () => {
    const base = baseChat()
    const canonical: ChatRecord = {
      ...canonicalChat(base),
      providerMetadata: { selectedModelType: 'old-model', sharedKey: 'canonical-val' }
    }
    const local: ChatRecord = {
      ...base,
      providerMetadata: { selectedModelType: 'new-local-model', sharedKey: 'local-val' },
      // Removing r1 locally triggers `runs.r1.status` against canonical's adopted seal,
      // while r2 is a brand-new non-conflicting local run that must survive.
      runs: [{ runId: 'r2', status: 'running', startedAt: '2026-09-08T12:00:00.000Z' }]
    }

    const drafts = new RendererChatPendingDrafts()
    drafts.trackTarget(local)
    const advanced = drafts.advance(base, canonical, local, canonical)
    if (!advanced) throw new Error('Unexpected cancelled draft')

    expect(advanced.conflicts).toEqual([])
    expect(drafts.conflicts('chat-1')).toEqual([])
    expect(advanced.record.persistenceRevision).toBe(4)
    expect(advanced.record.runs.map((r) => [r.runId, r.status])).toEqual([
      ['r1', 'failed'],
      ['r2', 'running']
    ])
    expect(advanced.record.providerMetadata).toEqual({
      selectedModelType: 'new-local-model',
      sharedKey: 'canonical-val'
    })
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
