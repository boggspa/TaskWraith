import { describe, expect, it } from 'vitest'
import type { ChatRecord } from '../../../main/store/types'
import { RendererChatPendingDrafts } from './RendererChatPendingDrafts'
import { mergeChatUpdatedForRender } from './chatUpdateRenderMerge'

// This isolates the ordinary broadcast after the complete persistence chain
// covered by RendererChatTranscriptPersistence.integration.test.ts.
// The canonical store is safe, but App currently has no retained conflict DTO.
describe('renderer recovery conflict draft retention', () => {
  it('reconciles a normal turn with an acknowledged prompt, streamed reply and canonical tool row', () => {
    const base: ChatRecord = {
      appChatId: 'chat-1',
      provider: 'mistral',
      scope: 'global',
      title: 'Chat',
      createdAt: 1,
      updatedAt: 1,
      archived: false,
      persistenceRevision: 3,
      messages: [],
      runs: []
    }
    const prompt = {
      id: 'prompt',
      role: 'user',
      content: 'Question',
      timestamp: '2026-12-05T00:00:00.000Z'
    } as const
    const reply = {
      id: 'reply',
      role: 'assistant',
      content: 'The full answer',
      timestamp: '2026-12-05T00:00:02.000Z',
      runId: 'run-1'
    } as const
    const local = { ...base, messages: [prompt, reply] }
    const canonical = {
      ...base,
      persistenceRevision: 4,
      messages: [
        { ...prompt },
        { ...reply, id: 'tool', role: 'tool' as const, content: 'Tool output' },
        { ...reply, content: 'The full', metadata: { providerModel: 'model' } }
      ]
    }
    const drafts = new RendererChatPendingDrafts()
    const advanced = drafts.advance(base, canonical, local)
    expect(advanced?.record.persistenceRevision).toBe(4)
    expect(advanced?.record.messages).toEqual([
      ...canonical.messages.slice(0, 2),
      { ...canonical.messages[2], content: reply.content }
    ])
    expect(drafts.conflicts(base.appChatId)).toEqual([])
    const settled = {
      ...canonical,
      persistenceRevision: 5,
      messages: structuredClone(advanced!.record.messages)
    }
    expect(drafts.apply(settled, settled, advanced?.record)).toBe(settled)
    expect(drafts.has(base.appChatId)).toBe(false)
  })

  it('converges overlapping title edits onto canonical while retaining non-conflicting local edits', () => {
    const before: ChatRecord = {
      appChatId: 'chat-1',
      provider: 'mistral',
      scope: 'global',
      title: 'Old title',
      pinned: false,
      createdAt: 1,
      updatedAt: 1,
      archived: false,
      persistenceRevision: 3,
      messages: [
        { id: 'm1', role: 'user', content: 'Original', timestamp: '2026-09-08T10:00:00.000Z' }
      ],
      runs: [{ runId: 'run-1', status: 'running', startedAt: '2026-09-08T10:00:00.000Z' }]
    }
    const optimistic: ChatRecord = {
      ...before,
      messages: [
        ...before.messages,
        { id: 'm2', role: 'user', content: 'Pending', timestamp: '2026-09-08T12:00:00.000Z' }
      ]
    }
    const recovered: ChatRecord = {
      ...optimistic,
      title: 'Canonical rename',
      updatedAt: 2,
      persistenceRevision: 4,
      runs: [
        {
          ...before.runs[0],
          status: 'failed',
          endedAt: '2026-09-08T11:00:00.000Z',
          staleSettlementProvenance: {
            schemaVersion: 1,
            origin: 'stale-run-reconciler',
            runId: 'run-1',
            settledAt: '2026-09-08T11:00:00.000Z',
            previousStatus: 'running',
            authoredEndedAt: true,
            authoredExitCode: true
          }
        }
      ]
    }
    const drafts = new RendererChatPendingDrafts()
    drafts.trackTarget(optimistic)
    const recovery = drafts.advance(optimistic, recovered, {
      ...optimistic,
      title: 'My local draft',
      pinned: true
    })
    if (!recovery) throw new Error('Unexpected stale recovery')
    expect(recovery.conflicts).toEqual([])
    expect(recovery.record.title).toBe('Canonical rename')
    expect(recovery.record.pinned).toBe(true)
    expect(recovery.record.persistenceRevision).toBe(4)

    const canonical = { ...recovered, updatedAt: 3, persistenceRevision: 5 }
    const acknowledged = drafts.advance(recovered, canonical, recovery.record)
    if (!acknowledged) throw new Error('Unexpected stale ACK')
    expect(acknowledged.record.persistenceRevision).toBe(5)
    expect(acknowledged.record.title).toBe('Canonical rename')
    expect(acknowledged.record.pinned).toBe(true)

    const rendered = mergeChatUpdatedForRender(canonical, {
      liveChat: acknowledged.record,
      messagesChanged: true,
      hasActiveRun: false,
      hadRecentRun: false
    })
    expect(rendered.runs[0].status).toBe('failed')
    const kept = drafts.apply(canonical, rendered, acknowledged.record)
    expect(kept.title).toBe('Canonical rename')
    expect(kept.pinned).toBe(true)
    expect(kept.persistenceRevision).toBe(5)
    expect(drafts.conflicts('chat-1')).toEqual([])
    expect(Object.keys(kept)).not.toContain('conflicts')
    expect(Object.keys(kept)).not.toContain('pendingDraft')

    const partial = {
      ...canonical,
      title: 'Summary rename',
      summaryOnly: true,
      runs: [],
      messages: []
    }
    expect(drafts.apply(partial, partial, kept).pinned).toBe(true)
    expect(drafts.has('chat-1')).toBe(true)

    // A full canonical acknowledgement of the remaining non-conflicting edit clears the draft.
    const accepted = { ...canonical, pinned: true, persistenceRevision: 6 }
    expect(drafts.apply(accepted, accepted, kept).persistenceRevision).toBe(6)
    expect(drafts.has('chat-1')).toBe(false)

    // Discard cancels draft retention for callbacks from an older local target.
    drafts.discard('chat-1')
    expect(drafts.advance(optimistic, recovered, kept)).toBeNull()
    expect(drafts.advance(recovered, canonical, kept)).toBeNull()
    expect(drafts.apply(canonical, canonical, kept)).toBe(canonical)
    drafts.trackTarget(kept)
    expect(drafts.advance(kept, accepted, kept)).not.toBeNull()
  })
})
