import type { ChatRecord } from '../../../main/store/types'
import type { PagedChatHydration } from './chatTranscriptPager'

/**
 * Thread-open intent prefetch.
 *
 * Opening a summary-row thread used to run strictly in series: click → summary
 * render → next paint → `getChat` / tail-page IPC → commit. The first read of a
 * thread in an app session is also the expensive one (the history catalogue
 * imports the record/page view on demand), measured at ~45–95 ms for a
 * 400-message thread and ~500 ms for a 2,000-message thread, against ~5 ms and
 * ~66 ms once warm.
 *
 * This module starts that SAME read as soon as the user signals intent — a
 * short hover dwell or pointer-down on a sidebar row, and at the top of the
 * select handler — and hands the in-flight promise to the open path, so the
 * read overlaps hover, pointer travel and the summary render instead of
 * following them.
 *
 * It never commits anything. A prefetched result is only handed out while the
 * renderer's local row for that chat is unchanged (same revision token) and
 * the entry is fresh; otherwise it is dropped and the caller performs its
 * normal read, exactly as before. A failed prefetch resolves to `null` and is
 * likewise ignored, so prefetching can only remove latency, never change what
 * the open path commits.
 */

export type ChatOpenPrefetchKind = 'full' | 'paged'

export interface ChatOpenPrefetchDeps {
  /** Current renderer-known record for the id (summary row, shell, or full). */
  resolveChat(chatId: string): ChatRecord | null | undefined
  /** True when opening this record would perform a read (not already presentable). */
  needsRead(chat: ChatRecord): boolean
  /** Mirrors the open path's paged-vs-full policy (`shouldPageTranscriptOnOpen`). */
  shouldPage(chat: ChatRecord): boolean
  fetchFull(chatId: string): Promise<ChatRecord | null>
  fetchPaged(chatId: string, summaryRow: ChatRecord): Promise<PagedChatHydration | null>
  /** Optional veto, e.g. chats with a live run whose rows are still streaming. */
  skip?(chatId: string): boolean
  now?(): number
  setTimer?(callback: () => void, delayMs: number): unknown
  clearTimer?(handle: unknown): void
}

export interface ChatOpenPrefetchOptions {
  /** How long an unconsumed result may be handed to an open. */
  ttlMs?: number
  /** Upper bound on retained/in-flight prefetches (oldest is dropped). */
  maxEntries?: number
}

export const CHAT_OPEN_PREFETCH_TTL_MS = 4_000
export const CHAT_OPEN_PREFETCH_MAX_ENTRIES = 3

interface PrefetchEntry {
  chatId: string
  kind: ChatOpenPrefetchKind
  token: string
  startedAt: number
  promise: Promise<ChatRecord | PagedChatHydration | null>
  timer: unknown
}

/**
 * Identity of the local row a read was started against. Any delivery, merge,
 * rename or save that could make the read stale replaces the row with a new
 * revision/updatedAt/count, so token equality means "a read started now would
 * have observed the same local state".
 */
export function chatOpenPrefetchToken(chat: ChatRecord): string {
  const row = chat as ChatRecord & {
    summaryOnly?: boolean
    messageCount?: number
    transcriptPaged?: boolean
  }
  return [
    row.summaryOnly === true ? 's' : 'f',
    row.transcriptPaged === true ? 'p' : '',
    Number(row.persistenceRevision || 0),
    Number(row.updatedAt || 0),
    typeof row.messageCount === 'number'
      ? row.messageCount
      : Array.isArray(row.messages)
        ? row.messages.length
        : 0
  ].join('|')
}

export class ChatOpenPrefetcher {
  private readonly entries = new Map<string, PrefetchEntry>()
  private readonly ttlMs: number
  private readonly maxEntries: number
  private stats = { started: 0, consumed: 0, discarded: 0 }

  constructor(
    private readonly deps: ChatOpenPrefetchDeps,
    options: ChatOpenPrefetchOptions = {}
  ) {
    this.ttlMs = Math.max(0, options.ttlMs ?? CHAT_OPEN_PREFETCH_TTL_MS)
    this.maxEntries = Math.max(1, options.maxEntries ?? CHAT_OPEN_PREFETCH_MAX_ENTRIES)
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now()
  }

  /** Start the open-path read for `chatId` if one would be needed. */
  prefetch(chatId: string | null | undefined): boolean {
    if (!chatId) return false
    if (this.deps.skip?.(chatId)) return false
    const chat = this.deps.resolveChat(chatId)
    if (!chat || !this.deps.needsRead(chat)) return false
    const token = chatOpenPrefetchToken(chat)
    const existing = this.entries.get(chatId)
    if (existing && existing.token === token && this.isFresh(existing)) return false
    if (existing) this.drop(existing, true)
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.values().next().value as PrefetchEntry | undefined
      if (!oldest) break
      this.drop(oldest, true)
    }
    const kind: ChatOpenPrefetchKind = this.deps.shouldPage(chat) ? 'paged' : 'full'
    let started: Promise<ChatRecord | PagedChatHydration | null>
    try {
      started = kind === 'paged' ? this.deps.fetchPaged(chatId, chat) : this.deps.fetchFull(chatId)
    } catch {
      return false
    }
    const promise = Promise.resolve(started).catch(() => null)
    const entry: PrefetchEntry = {
      chatId,
      kind,
      token,
      startedAt: this.now(),
      promise,
      timer: null
    }
    entry.timer = this.deps.setTimer?.(() => {
      if (this.entries.get(chatId) === entry) this.drop(entry, true)
    }, this.ttlMs)
    this.entries.set(chatId, entry)
    this.stats.started += 1
    return true
  }

  /** Hand out a valid prefetched full-record read, or null to read normally. */
  takeFull(chatId: string): Promise<ChatRecord | null> | null {
    return this.take(chatId, 'full') as Promise<ChatRecord | null> | null
  }

  /** Hand out a valid prefetched paged open (shell + tail page), or null. */
  takePaged(chatId: string): Promise<PagedChatHydration | null> | null {
    return this.take(chatId, 'paged') as Promise<PagedChatHydration | null> | null
  }

  /** Drop every retained result (e.g. history erasure, window teardown). */
  clear(): void {
    for (const entry of [...this.entries.values()]) this.drop(entry, true)
  }

  snapshot(): { retained: number; started: number; consumed: number; discarded: number } {
    return { retained: this.entries.size, ...this.stats }
  }

  private take(
    chatId: string,
    kind: ChatOpenPrefetchKind
  ): Promise<ChatRecord | PagedChatHydration | null> | null {
    const entry = this.entries.get(chatId)
    if (!entry) return null
    const chat = this.deps.resolveChat(chatId)
    if (
      entry.kind !== kind ||
      !this.isFresh(entry) ||
      !chat ||
      chatOpenPrefetchToken(chat) !== entry.token
    ) {
      this.drop(entry, true)
      return null
    }
    this.drop(entry, false)
    this.stats.consumed += 1
    return entry.promise
  }

  private isFresh(entry: PrefetchEntry): boolean {
    return this.now() - entry.startedAt <= this.ttlMs
  }

  private drop(entry: PrefetchEntry, discarded: boolean): void {
    if (this.entries.get(entry.chatId) === entry) this.entries.delete(entry.chatId)
    if (entry.timer !== null && entry.timer !== undefined) this.deps.clearTimer?.(entry.timer)
    entry.timer = null
    if (discarded) this.stats.discarded += 1
  }
}

/** Minimal DOM surface used by {@link bindChatOpenIntent} (testable without a DOM). */
export interface ChatOpenIntentElement {
  closest(selector: string): ChatOpenIntentElement | null
  contains?(other: unknown): boolean
  getAttribute(name: string): string | null
}

export interface ChatOpenIntentEvent {
  target: unknown
  relatedTarget?: unknown
  button?: number
}

export interface ChatOpenIntentRoot {
  addEventListener(
    type: string,
    listener: (event: ChatOpenIntentEvent) => void,
    options?: boolean | { capture?: boolean; passive?: boolean }
  ): void
  removeEventListener(
    type: string,
    listener: (event: ChatOpenIntentEvent) => void,
    options?: boolean | { capture?: boolean }
  ): void
}

export const CHAT_OPEN_INTENT_SELECTOR = '[data-chat-id]'
export const CHAT_OPEN_INTENT_DWELL_MS = 90

function intentRow(target: unknown, selector: string): ChatOpenIntentElement | null {
  const element = target as ChatOpenIntentElement | null
  if (!element || typeof element.closest !== 'function') return null
  return element.closest(selector)
}

/**
 * Delegated hover-dwell / pointer-down intent on rows carrying `data-chat-id`.
 * A row the pointer merely sweeps across (less than `dwellMs`) is ignored, so
 * scrolling or crossing the sidebar never fans out reads.
 */
export function bindChatOpenIntent(
  root: ChatOpenIntentRoot,
  onIntent: (chatId: string) => void,
  options: {
    dwellMs?: number
    selector?: string
    setTimer?: (callback: () => void, delayMs: number) => unknown
    clearTimer?: (handle: unknown) => void
  } = {}
): () => void {
  const dwellMs = Math.max(0, options.dwellMs ?? CHAT_OPEN_INTENT_DWELL_MS)
  const selector = options.selector ?? CHAT_OPEN_INTENT_SELECTOR
  const setTimer =
    options.setTimer ?? ((callback: () => void, delayMs: number) => setTimeout(callback, delayMs))
  const clearTimer =
    options.clearTimer ??
    ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  let hovered: ChatOpenIntentElement | null = null
  let timer: unknown = null

  const cancel = (): void => {
    if (timer !== null) clearTimer(timer)
    timer = null
    hovered = null
  }
  const fire = (row: ChatOpenIntentElement): void => {
    const chatId = row.getAttribute('data-chat-id')
    if (chatId) onIntent(chatId)
  }
  const onOver = (event: ChatOpenIntentEvent): void => {
    const row = intentRow(event.target, selector)
    if (row === hovered) return
    cancel()
    if (!row) return
    hovered = row
    timer = setTimer(() => {
      timer = null
      if (hovered === row) fire(row)
    }, dwellMs)
  }
  const onOut = (event: ChatOpenIntentEvent): void => {
    if (!hovered) return
    const next = event.relatedTarget
    if (next && typeof hovered.contains === 'function' && hovered.contains(next)) return
    cancel()
  }
  const onDown = (event: ChatOpenIntentEvent): void => {
    if (typeof event.button === 'number' && event.button !== 0) return
    const row = intentRow(event.target, selector)
    if (row) fire(row)
  }
  root.addEventListener('pointerover', onOver, { passive: true })
  root.addEventListener('pointerout', onOut, { passive: true })
  root.addEventListener('pointerdown', onDown, { capture: true, passive: true })
  return () => {
    cancel()
    root.removeEventListener('pointerover', onOver)
    root.removeEventListener('pointerout', onOut)
    root.removeEventListener('pointerdown', onDown, { capture: true })
  }
}
