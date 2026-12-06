import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { GeminiMcpBridgeStatus } from '../store/types'

type RendererSenderEvent = Pick<IpcMainInvokeEvent, 'sender'>

export interface TaskWraithMcpBrokerHandlersDeps {
  assertMainRendererSender: (event: RendererSenderEvent) => void
  setTaskWraithMcpBrokerEnabled: (enabled: boolean) => Promise<GeminiMcpBridgeStatus>
}

export function registerTaskWraithMcpBrokerHandlers(deps: TaskWraithMcpBrokerHandlersDeps): void {
  ipcMain.handle('set-taskwraith-mcp-broker-enabled', async (event, enabled: boolean) => {
    deps.assertMainRendererSender(event)
    return deps.setTaskWraithMcpBrokerEnabled(Boolean(enabled))
  })
}
