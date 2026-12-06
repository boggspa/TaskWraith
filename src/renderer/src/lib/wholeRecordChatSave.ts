import type { ChatRecord } from '../../../main/store/types'
import type { RendererChatPendingDrafts } from './RendererChatPendingDrafts'

export interface WholeRecordChatSaveInput {
  chatId: string
  fallbackTarget: ChatRecord
  drafts: RendererChatPendingDrafts
  getCurrent: (chatId: string) => ChatRecord | undefined
  saveChat: (record: ChatRecord) => Promise<ChatRecord>
  publish: (record: ChatRecord) => void
}

/**
 * Persists a whole-record chat update and advances `RendererChatPendingDrafts`
 * when main returns the saved record. Aborts before or after the IPC call if
 * the chat's draft epoch was discarded (rewind, reset, or delete) so a late
 * save reply can never resurrect or overwrite a cleared chat.
 */
export async function saveWholeChatRecord(
  input: WholeRecordChatSaveInput
): Promise<ChatRecord | undefined> {
  const current = input.getCurrent(input.chatId)
  const latest =
    current ??
    (input.drafts.hasTrackedTarget(input.fallbackTarget) &&
    input.drafts.isCurrentTarget(input.fallbackTarget)
      ? input.fallbackTarget
      : undefined)
  if (!latest) return undefined

  if (input.drafts.hasTrackedTarget(latest)) {
    if (!input.drafts.isCurrentTarget(latest)) return undefined
  } else {
    input.drafts.trackTarget(latest)
  }

  const saved = await input.saveChat(latest)
  if (!saved) return saved
  const advanced = input.drafts.advance(latest, saved, input.getCurrent(input.chatId), saved)
  if (!advanced) return saved
  input.publish(advanced.record)
  return saved
}
