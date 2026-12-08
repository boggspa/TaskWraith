import { AWAIT_MAIN_READY_ARG, MAIN_READY_CHANNEL } from '../shared/mainReadyGate'

/** The two outbound `ipcRenderer` entry points a renderer can reach main through. */
export interface MainReadyIpcPort {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  send(channel: string, ...args: unknown[]): void
}

/**
 * Renderer half of the early-window start-up contract described in
 * `src/shared/mainReadyGate.ts`.
 *
 * A window that main created before its IPC handlers were registered carries
 * {@link AWAIT_MAIN_READY_ARG}. For that window every outbound call is held,
 * in call order, until main answers {@link MAIN_READY_CHANNEL}; after that the
 * original methods are called directly, with no added hop. A window without
 * the argument is left untouched.
 *
 * A rejected wait opens the gate rather than leaving it shut: with no handler
 * to wait on, each call then succeeds or fails exactly as it would have
 * without the gate. Main keeping the wait pending is what holds the renderer.
 * The rejection is reported, because calls that then fail look like missing
 * handlers rather than like a gate that could not wait.
 *
 * Must run before anything in the preload can call `invoke` or `send`.
 * Returns whether the gate was installed.
 */
export function installMainReadyIpcGate(ipc: MainReadyIpcPort, argv: readonly string[]): boolean {
  if (!argv.includes(AWAIT_MAIN_READY_ARG)) return false
  const invoke = ipc.invoke.bind(ipc)
  const send = ipc.send.bind(ipc)
  let open = false
  const opened = invoke(MAIN_READY_CHANNEL)
    .then(
      () => undefined,
      (error) =>
        console.error('[preload] could not wait for main to be ready; IPC is not held:', error)
    )
    .then(() => {
      open = true
    })
  ipc.invoke = (channel, ...args) =>
    open ? invoke(channel, ...args) : opened.then(() => invoke(channel, ...args))
  ipc.send = (channel, ...args) => {
    if (open) {
      send(channel, ...args)
      return
    }
    void opened
      .then(() => send(channel, ...args))
      .catch((error) => console.error(`[preload] deferred send on ${channel} failed:`, error))
  }
  return true
}
