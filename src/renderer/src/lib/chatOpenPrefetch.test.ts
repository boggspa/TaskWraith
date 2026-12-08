import { describe, expect, it, vi } from 'vitest'
import type { ChatRecord } from '../../../main/store/types'
import type { PagedChatHydration } from './chatTranscriptPager'
import {
  bindChatOpenIntent,
  ChatOpenPrefetcher,
  chatOpenPrefetchToken,
  type ChatOpenIntentElement,
  type ChatOpenIntentEvent,
  type ChatOpenPrefetchDeps
} from './chatOpenPrefetch'

const summary = (id: string, overrides: Record<string, unknown> = {}): ChatRecord =>
  ({
    appChatId: id,
    title: id,
    createdAt: 1,
    updatedAt: 10,
    persistenceRevision: 3,
    messages: [],
    runs: [],
    summaryOnly: true,
    messageCount: 40,
    ...overrides
  }) as unknown as ChatRecord

const full = (id: string): ChatRecord =>
  ({
    appChatId: id,
    title: id,
    createdAt: 1,
    updatedAt: 10,
    persistenceRevision: 3,
    messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: '' }],
    runs: []
  }) as unknown as ChatRecord

function harness(rows: Map<string, ChatRecord>, overrides: Partial<ChatOpenPrefetchDeps> = {}) {
  let clock = 1_000
  const timers: Array<{ callback: () => void; at: number; cleared: boolean }> = []
  const fetchFull = vi.fn(async (chatId: string) => full(chatId))
  const fetchPaged = vi.fn(
    async (chatId: string, row: ChatRecord) =>
      ({
        shell: { ...row, transcriptPaged: true },
        page: { chatId }
      }) as unknown as PagedChatHydration
  )
  const deps: ChatOpenPrefetchDeps = {
    resolveChat: (id) => rows.get(id),
    needsRead: (chat) => (chat as { summaryOnly?: boolean }).summaryOnly === true,
    shouldPage: (chat) => ((chat as { messageCount?: number }).messageCount ?? 0) > 1500,
    fetchFull,
    fetchPaged,
    now: () => clock,
    setTimer: (callback, delayMs) => {
      const timer = { callback, at: clock + delayMs, cleared: false }
      timers.push(timer)
      return timer
    },
    clearTimer: (handle) => {
      ;(handle as { cleared: boolean }).cleared = true
    },
    ...overrides
  }
  const advance = (ms: number) => {
    clock += ms
    for (const timer of timers) {
      if (!timer.cleared && timer.at <= clock) {
        timer.cleared = true
        timer.callback()
      }
    }
  }
  return { deps, fetchFull, fetchPaged, advance }
}

describe('ChatOpenPrefetcher', () => {
  it('starts the full read once and hands the same in-flight promise to the open path', async () => {
    const rows = new Map([['a', summary('a')]])
    const { deps, fetchFull } = harness(rows)
    const prefetcher = new ChatOpenPrefetcher(deps)
    expect(prefetcher.prefetch('a')).toBe(true)
    expect(prefetcher.prefetch('a')).toBe(false)
    expect(fetchFull).toHaveBeenCalledTimes(1)
    const taken = prefetcher.takeFull('a')
    expect(taken).not.toBeNull()
    await expect(taken).resolves.toMatchObject({ appChatId: 'a' })
    // Consumed exactly once: the next open reads normally.
    expect(prefetcher.takeFull('a')).toBeNull()
    expect(prefetcher.snapshot()).toMatchObject({ started: 1, consumed: 1, retained: 0 })
  })

  it('uses the paged read for chats the open path would page', async () => {
    const rows = new Map([['big', summary('big', { messageCount: 2000 })]])
    const { deps, fetchFull, fetchPaged } = harness(rows)
    const prefetcher = new ChatOpenPrefetcher(deps)
    prefetcher.prefetch('big')
    expect(fetchPaged).toHaveBeenCalledTimes(1)
    expect(fetchFull).not.toHaveBeenCalled()
    expect(prefetcher.takeFull('big')).toBeNull()
    // A kind mismatch discards rather than leaking a stale entry.
    expect(prefetcher.takePaged('big')).toBeNull()
    prefetcher.prefetch('big')
    await expect(prefetcher.takePaged('big')).resolves.toMatchObject({ page: { chatId: 'big' } })
  })

  it('never prefetches presentable, missing, or vetoed chats', () => {
    const rows = new Map<string, ChatRecord>([
      ['hydrated', full('hydrated')],
      ['running', summary('running')]
    ])
    const { deps, fetchFull } = harness(rows, { skip: (id) => id === 'running' })
    const prefetcher = new ChatOpenPrefetcher(deps)
    expect(prefetcher.prefetch('hydrated')).toBe(false)
    expect(prefetcher.prefetch('missing')).toBe(false)
    expect(prefetcher.prefetch('running')).toBe(false)
    expect(prefetcher.prefetch(null)).toBe(false)
    expect(fetchFull).not.toHaveBeenCalled()
  })

  it('drops the result when the local row changed after the read began', () => {
    const rows = new Map([['a', summary('a')]])
    const { deps } = harness(rows)
    const prefetcher = new ChatOpenPrefetcher(deps)
    prefetcher.prefetch('a')
    rows.set('a', summary('a', { updatedAt: 11, persistenceRevision: 4 }))
    expect(prefetcher.takeFull('a')).toBeNull()
    expect(prefetcher.snapshot()).toMatchObject({ consumed: 0, discarded: 1, retained: 0 })
  })

  it('expires unconsumed results after the TTL', () => {
    const rows = new Map([['a', summary('a')]])
    const { deps, advance } = harness(rows)
    const prefetcher = new ChatOpenPrefetcher(deps, { ttlMs: 500 })
    prefetcher.prefetch('a')
    advance(501)
    expect(prefetcher.snapshot().retained).toBe(0)
    expect(prefetcher.takeFull('a')).toBeNull()
  })

  it('bounds retained prefetches, dropping the oldest', () => {
    const rows = new Map(['a', 'b', 'c'].map((id) => [id, summary(id)] as const))
    const { deps } = harness(rows)
    const prefetcher = new ChatOpenPrefetcher(deps, { maxEntries: 2 })
    prefetcher.prefetch('a')
    prefetcher.prefetch('b')
    prefetcher.prefetch('c')
    expect(prefetcher.snapshot().retained).toBe(2)
    expect(prefetcher.takeFull('a')).toBeNull()
    expect(prefetcher.takeFull('c')).not.toBeNull()
  })

  it('turns a failed read into null instead of an unhandled rejection', async () => {
    const rows = new Map([['a', summary('a')]])
    const { deps } = harness(rows, {
      fetchFull: () => Promise.reject(new Error('history unavailable'))
    })
    const prefetcher = new ChatOpenPrefetcher(deps)
    prefetcher.prefetch('a')
    await expect(prefetcher.takeFull('a')).resolves.toBeNull()
  })

  it('derives the token from revision, recency, count and shape', () => {
    const base = summary('a')
    expect(chatOpenPrefetchToken(base)).toBe(chatOpenPrefetchToken({ ...base }))
    expect(chatOpenPrefetchToken(base)).not.toBe(
      chatOpenPrefetchToken(summary('a', { messageCount: 41 }))
    )
    expect(chatOpenPrefetchToken(base)).not.toBe(chatOpenPrefetchToken(full('a')))
  })
})

class FakeRow implements ChatOpenIntentElement {
  constructor(
    readonly chatId: string | null,
    readonly children: unknown[] = []
  ) {}
  closest(): ChatOpenIntentElement | null {
    return this.chatId === null ? null : this
  }
  contains(other: unknown): boolean {
    return other === this || this.children.includes(other)
  }
  getAttribute(name: string): string | null {
    return name === 'data-chat-id' ? this.chatId : null
  }
}

function fakeRoot() {
  const listeners = new Map<string, (event: ChatOpenIntentEvent) => void>()
  return {
    listeners,
    addEventListener: (type: string, listener: (event: ChatOpenIntentEvent) => void) => {
      listeners.set(type, listener)
    },
    removeEventListener: (type: string) => {
      listeners.delete(type)
    },
    emit: (type: string, event: ChatOpenIntentEvent) => listeners.get(type)?.(event)
  }
}

describe('bindChatOpenIntent', () => {
  function timers() {
    const pending: Array<{ callback: () => void; cleared: boolean }> = []
    return {
      pending,
      setTimer: (callback: () => void) => {
        const timer = { callback, cleared: false }
        pending.push(timer)
        return timer
      },
      clearTimer: (handle: unknown) => {
        ;(handle as { cleared: boolean }).cleared = true
      },
      flush: () => {
        for (const timer of pending.splice(0)) if (!timer.cleared) timer.callback()
      }
    }
  }

  it('fires after a hover dwell, not for a row merely swept across', () => {
    const root = fakeRoot()
    const t = timers()
    const onIntent = vi.fn()
    bindChatOpenIntent(root, onIntent, t)
    const a = new FakeRow('a')
    const b = new FakeRow('b')
    root.emit('pointerover', { target: a })
    root.emit('pointerout', { target: a, relatedTarget: b })
    root.emit('pointerover', { target: b })
    t.flush()
    expect(onIntent).toHaveBeenCalledTimes(1)
    expect(onIntent).toHaveBeenCalledWith('b')
  })

  it('keeps the dwell while moving between children of the same row', () => {
    const root = fakeRoot()
    const t = timers()
    const onIntent = vi.fn()
    const child = {}
    const row = new FakeRow('a', [child])
    bindChatOpenIntent(root, onIntent, t)
    root.emit('pointerover', { target: row })
    root.emit('pointerout', { target: row, relatedTarget: child })
    root.emit('pointerover', { target: row })
    t.flush()
    expect(onIntent).toHaveBeenCalledTimes(1)
  })

  it('fires immediately on primary pointer-down, ignores other buttons and non-rows', () => {
    const root = fakeRoot()
    const onIntent = vi.fn()
    bindChatOpenIntent(root, onIntent, timers())
    root.emit('pointerdown', { target: new FakeRow('a'), button: 0 })
    root.emit('pointerdown', { target: new FakeRow('b'), button: 2 })
    root.emit('pointerdown', { target: new FakeRow(null), button: 0 })
    root.emit('pointerdown', { target: null, button: 0 })
    expect(onIntent).toHaveBeenCalledTimes(1)
    expect(onIntent).toHaveBeenCalledWith('a')
  })

  it('unbinds every listener and cancels a pending dwell', () => {
    const root = fakeRoot()
    const t = timers()
    const onIntent = vi.fn()
    const unbind = bindChatOpenIntent(root, onIntent, t)
    root.emit('pointerover', { target: new FakeRow('a') })
    unbind()
    t.flush()
    expect(onIntent).not.toHaveBeenCalled()
    expect(root.listeners.size).toBe(0)
  })
})
