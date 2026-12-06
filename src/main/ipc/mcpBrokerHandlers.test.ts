import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockedHandle } = vi.hoisted(() => ({
  mockedHandle: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: mockedHandle
  }
}))

import {
  registerTaskWraithMcpBrokerHandlers,
  type TaskWraithMcpBrokerHandlersDeps
} from './mcpBrokerHandlers'

const EVENT = { sender: { id: 42 } } as never

function handlerFor(channel: string): (...args: unknown[]) => unknown {
  const match = mockedHandle.mock.calls.find(([registered]) => registered === channel)
  if (!match) throw new Error(`Missing handler for ${channel}`)
  return match[1] as (...args: unknown[]) => unknown
}

describe('registerTaskWraithMcpBrokerHandlers', () => {
  beforeEach(() => {
    mockedHandle.mockReset()
  })

  it('registers set-taskwraith-mcp-broker-enabled and enforces main-renderer sender checks', async () => {
    const deps: TaskWraithMcpBrokerHandlersDeps = {
      assertMainRendererSender: vi.fn(),
      setTaskWraithMcpBrokerEnabled: vi.fn(async (enabled) => ({ enabled }) as never)
    }

    registerTaskWraithMcpBrokerHandlers(deps)

    expect(mockedHandle.mock.calls.map(([channel]) => channel)).toEqual([
      'set-taskwraith-mcp-broker-enabled'
    ])

    await expect(handlerFor('set-taskwraith-mcp-broker-enabled')(EVENT, 1)).resolves.toEqual({
      enabled: true
    })
    expect(deps.assertMainRendererSender).toHaveBeenCalledWith(EVENT)
    expect(deps.setTaskWraithMcpBrokerEnabled).toHaveBeenCalledWith(true)

    await expect(
      handlerFor('set-taskwraith-mcp-broker-enabled')(EVENT, undefined)
    ).resolves.toEqual({
      enabled: false
    })
    expect(deps.setTaskWraithMcpBrokerEnabled).toHaveBeenLastCalledWith(false)
  })

  it('blocks non-main renderers before calling setTaskWraithMcpBrokerEnabled', async () => {
    const deps: TaskWraithMcpBrokerHandlersDeps = {
      assertMainRendererSender: vi.fn(() => {
        throw new Error('main window only')
      }),
      setTaskWraithMcpBrokerEnabled: vi.fn(async () => ({ enabled: true }) as never)
    }

    registerTaskWraithMcpBrokerHandlers(deps)

    await expect(handlerFor('set-taskwraith-mcp-broker-enabled')(EVENT, true)).rejects.toThrow(
      'main window only'
    )
    expect(deps.setTaskWraithMcpBrokerEnabled).not.toHaveBeenCalled()
  })
})
