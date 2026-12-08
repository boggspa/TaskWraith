import { describe, expect, it, vi } from 'vitest'
import { AWAIT_MAIN_READY_ARG, MAIN_READY_CHANNEL } from '../shared/mainReadyGate'
import { installMainReadyIpcGate, type MainReadyIpcPort } from './mainReadyIpcGate'

function fixture() {
  const calls: string[] = []
  let settleReady: { resolve: () => void; reject: (error: Error) => void } | null = null
  const invoke = vi.fn((channel: string, ...args: unknown[]): Promise<unknown> => {
    calls.push(`invoke:${channel}`)
    if (channel === MAIN_READY_CHANNEL) {
      return new Promise<void>((resolve, reject) => {
        settleReady = { resolve, reject }
      })
    }
    return Promise.resolve({ channel, args })
  })
  const send = vi.fn((channel: string) => {
    calls.push(`send:${channel}`)
  })
  const ipc: MainReadyIpcPort = { invoke, send }
  return {
    ipc,
    calls,
    rawInvoke: invoke,
    rawSend: send,
    resolveReady: () => settleReady?.resolve(),
    rejectReady: () => settleReady?.reject(new Error("No handler registered for 'startup'"))
  }
}

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve()
}

describe('main-ready preload IPC gate', () => {
  it('leaves a window without the start-up argument untouched', () => {
    const target = fixture()
    expect(installMainReadyIpcGate(target.ipc, ['electron', '--other'])).toBe(false)
    expect(target.ipc.invoke).toBe(target.rawInvoke)
    expect(target.ipc.send).toBe(target.rawSend)
    expect(target.calls).toEqual([])
  })

  it('holds invoke and send in call order until main answers', async () => {
    const target = fixture()
    expect(installMainReadyIpcGate(target.ipc, ['electron', AWAIT_MAIN_READY_ARG])).toBe(true)
    expect(target.calls).toEqual([`invoke:${MAIN_READY_CHANNEL}`])

    const settings = target.ipc.invoke('get-settings', 1, 2)
    target.ipc.send('chat-update-interest', { ids: [] })
    const chats = target.ipc.invoke('list-chats')
    await settle()
    expect(target.calls).toEqual([`invoke:${MAIN_READY_CHANNEL}`])

    target.resolveReady()
    await expect(settings).resolves.toEqual({ channel: 'get-settings', args: [1, 2] })
    await expect(chats).resolves.toEqual({ channel: 'list-chats', args: [] })
    expect(target.calls).toEqual([
      `invoke:${MAIN_READY_CHANNEL}`,
      'invoke:get-settings',
      'send:chat-update-interest',
      'invoke:list-chats'
    ])
    expect(target.rawSend).toHaveBeenCalledWith('chat-update-interest', { ids: [] })
  })

  it('calls straight through once main has answered', async () => {
    const target = fixture()
    installMainReadyIpcGate(target.ipc, [AWAIT_MAIN_READY_ARG])
    target.resolveReady()
    await settle()

    target.ipc.send('authorize-dropped-attachment', '/tmp/a')
    // Synchronous once open: no promise turn between the call and the wire.
    expect(target.calls.at(-1)).toBe('send:authorize-dropped-attachment')
    await expect(target.ipc.invoke('get-chat', 'c1')).resolves.toEqual({
      channel: 'get-chat',
      args: ['c1']
    })
  })

  it('opens instead of hanging when the wait itself is rejected, and says so', async () => {
    const target = fixture()
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      installMainReadyIpcGate(target.ipc, [AWAIT_MAIN_READY_ARG])
      const pending = target.ipc.invoke('get-settings')
      target.rejectReady()
      await expect(pending).resolves.toEqual({ channel: 'get-settings', args: [] })
      expect(report).toHaveBeenCalledExactlyOnceWith(
        '[preload] could not wait for main to be ready; IPC is not held:',
        expect.objectContaining({ message: "No handler registered for 'startup'" })
      )
    } finally {
      report.mockRestore()
    }
  })

  it('reports a deferred send that throws instead of leaving an unhandled rejection', async () => {
    const target = fixture()
    const failure = new Error('An object could not be cloned.')
    target.rawSend.mockImplementationOnce(() => {
      throw failure
    })
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      installMainReadyIpcGate(target.ipc, [AWAIT_MAIN_READY_ARG])
      target.ipc.send('bad-payload', () => undefined)
      target.resolveReady()
      await settle()
      expect(report).toHaveBeenCalledExactlyOnceWith(
        '[preload] deferred send on bad-payload failed:',
        failure
      )
    } finally {
      report.mockRestore()
    }
  })
})
