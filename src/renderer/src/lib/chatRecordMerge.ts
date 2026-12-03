import type { ChatListItem, ChatRecord } from '../../../main/store/types'
import { isTranscriptPagedShell } from '../../../shared/transcriptPage'
import { mergeCatalogueDisplay } from '../../../shared/threadCatalogueMerge'

export function isChatSummaryRecord(
  chat: ChatRecord | null | undefined
): chat is ChatListItem {
  return Boolean((chat as ChatListItem | null | undefined)?.summaryOnly === true)
}

export function mergeChatRecordValue(
  existing: ChatRecord | undefined,
  incoming: ChatRecord
): ChatRecord {
  // A refreshed lean list row must never clobber a hydrated record's
  // transcript/roster — nor a paged shell's full chrome (Stage 1b).
  if (
    existing &&
    isChatSummaryRecord(incoming) &&
    (!isChatSummaryRecord(existing) || isTranscriptPagedShell(existing))
  ) {
    if (incoming.catalogueProjection === true) return mergeCatalogueDisplay(existing, incoming)
    const {
      summaryOnly: _summaryOnly,
      messageCount: _messageCount,
      runCount: _runCount,
      lastRun: _lastRun,
      searchText: _searchText,
      searchPreview: _searchPreview,
      messages: _messages,
      runs: _runs,
      ensemble: _ensemble,
      ...summaryFields
    } = incoming
    return {
      ...existing,
      ...summaryFields,
      messages: existing.messages,
      runs: existing.runs
    }
  }
  return incoming
}

export function mergeChatRecord(chats: ChatRecord[], chat: ChatRecord): ChatRecord[] {
  const existing = chats.find((item) => item.appChatId === chat.appChatId)
  const merged = mergeChatRecordValue(existing, chat)
  const next = [merged, ...chats.filter((item) => item.appChatId !== chat.appChatId)]
  return next.sort((a, b) => b.updatedAt - a.updatedAt)
}

export function reconcileChatRecords(
  existing: ChatRecord[],
  incoming: ChatRecord[]
): ChatRecord[] {
  const existingById = new Map<string, ChatRecord>()
  for (const chat of existing) {
    if (!existingById.has(chat.appChatId)) existingById.set(chat.appChatId, chat)
  }
  return incoming
    .map((chat) => mergeChatRecordValue(existingById.get(chat.appChatId), chat))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}
