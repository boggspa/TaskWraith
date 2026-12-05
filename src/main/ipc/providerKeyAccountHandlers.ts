import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { ProviderKeyAccountError, type ProviderKeyAccounts } from '../providers/ProviderKeyAccounts'

export function registerProviderKeyAccountHandlers(deps: {
  accounts: ProviderKeyAccounts
  isMainRendererSender: (event: IpcMainInvokeEvent) => boolean
  onChanged: () => void
}): void {
  function authorize(event: IpcMainInvokeEvent, provider: unknown): string {
    if (
      !deps.isMainRendererSender(event) ||
      (provider !== 'claude' &&
        provider !== 'codex' &&
        provider !== 'mistral' &&
        provider !== 'antigravity' &&
        provider !== 'devin')
    ) {
      throw new Error('API key accounts are managed from the main Settings window.')
    }
    return provider
  }

  ipcMain.handle('provider-key-accounts:list', (event, provider: unknown) =>
    deps.accounts.list(authorize(event, provider))
  )
  ipcMain.handle(
    'provider-key-accounts:add',
    (event, provider: unknown, label: unknown, key: unknown) => {
      const id = authorize(event, provider)
      try {
        const value = deps.accounts.add(id, label, key)
        deps.onChanged()
        return { ok: true, value }
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof ProviderKeyAccountError ? error.message : 'Could not save the API key.'
        }
      }
    }
  )
  ipcMain.handle('provider-key-accounts:remove', (event, provider: unknown, accountId: unknown) => {
    const removed = deps.accounts.remove(
      authorize(event, provider),
      typeof accountId === 'string' ? accountId : ''
    )
    if (removed) deps.onChanged()
    return removed
  })
}
