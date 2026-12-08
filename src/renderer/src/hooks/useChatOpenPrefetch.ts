import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChatRecord } from '../../../main/store/types'
import { shouldPageTranscriptOnOpen } from '../../../shared/transcriptPage'
import { bindChatOpenIntent, ChatOpenPrefetcher } from '../lib/chatOpenPrefetch'
import { isChatSummaryRecord } from '../lib/chatRecordMerge'
import { hydratePagedChatShell } from '../lib/chatTranscriptPager'
import { isSurfaceChatHydrated } from '../lib/chatSurfacePagedHydration'
import type { ChatTranscriptStore } from '../lib/chatTranscriptStore'

export interface ChatOpenPrefetchBindings {
  /** Renderer-known record for an id (App's `chatByIdRef`). */
  resolveChat(chatId: string): ChatRecord | null | undefined
  transcriptStore: ChatTranscriptStore
  /** Live-run chats stream their own rows; a read-ahead would be stale on arrival. */
  isChatRunning(chatId: string): boolean
}

function createRendererChatOpenPrefetcher(bindingsRef: {
  readonly current: ChatOpenPrefetchBindings
}): ChatOpenPrefetcher {
  // The deps read `bindingsRef` only when called (pointer events and the open
  // path), never while rendering.
  return new ChatOpenPrefetcher({
    resolveChat: (chatId) => bindingsRef.current.resolveChat(chatId),
    needsRead: (chat) => !isSurfaceChatHydrated(chat, bindingsRef.current.transcriptStore),
    // Same narrowing as the selected-chat hydrate: only summary rows page.
    shouldPage: (chat) => isChatSummaryRecord(chat) && shouldPageTranscriptOnOpen(chat),
    fetchFull: (chatId) => window.api.getChat(chatId),
    fetchPaged: (chatId, summaryRow) => hydratePagedChatShell(chatId, summaryRow),
    skip: (chatId) => bindingsRef.current.isChatRunning(chatId),
    setTimer: (callback, delayMs) => window.setTimeout(callback, delayMs),
    clearTimer: (handle) => window.clearTimeout(handle as number)
  })
}

/**
 * One renderer-lifetime {@link ChatOpenPrefetcher}, plus delegated intent on
 * every `[data-chat-id]` row in the document (sidebar rows today). The
 * returned instance is stable; bindings are read through a ref so callers may
 * pass fresh closures each render.
 */
export function useChatOpenPrefetch(bindings: ChatOpenPrefetchBindings): ChatOpenPrefetcher {
  const bindingsRef = useRef(bindings)
  useLayoutEffect(() => {
    bindingsRef.current = bindings
  })
  const [prefetcher] = useState(() => createRendererChatOpenPrefetcher(bindingsRef))
  useEffect(() => {
    if (typeof document === 'undefined') return
    const unbind = bindChatOpenIntent(document, (chatId) => {
      prefetcher.prefetch(chatId)
    })
    return () => {
      unbind()
      prefetcher.clear()
    }
  }, [prefetcher])
  return prefetcher
}
