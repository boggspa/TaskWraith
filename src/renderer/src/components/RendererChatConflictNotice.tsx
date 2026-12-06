import type { ChatRecord } from '../../../main/store/types'
import type { RendererChatPendingDrafts } from '../lib/RendererChatPendingDrafts'

/**
 * Deprecated UI surface: overlapping chat updates now converge directly onto
 * the canonical saved record so the user never sees diverging-state prompts.
 */
export function RendererChatConflictNotice(_props: {
  chatId?: string
  drafts: RendererChatPendingDrafts
  beforeResolve(chatId: string): Promise<void>
  getCurrent(chatId: string): ChatRecord | undefined
  onResolved(chat: ChatRecord, advanced?: ChatRecord): unknown
}): React.JSX.Element | null {
  return null
}
