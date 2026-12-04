import type { ChatRecord, PermissionPresetId } from '../main/store/types'

export function collaborationPermissionPreset(chat: ChatRecord): PermissionPresetId | undefined {
  if (!chat.ensemble) return undefined
  const choice = chat.providerMetadata?.threadPermissionPresetId
  if (
    choice === 'read_only' ||
    choice === 'default' ||
    choice === 'workspace_write' ||
    choice === 'full_access'
  ) {
    return choice
  }
  return chat.ensemble.threadPermissionPresetId
}
