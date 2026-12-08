import type { App } from 'electron'
import type { BridgeActionExecutor } from '../BridgeActionExecutor'
import type { LocalControlServer } from './LocalControlServer'
import {
  startTaskWraithLocalControl,
  type TaskWraithControlFacadeOptions
} from './TaskWraithControlFacade'

type TaskWraithLocalControlExecutor = Pick<
  BridgeActionExecutor,
  | 'executeComposerPrompt'
  | 'executeCancelRun'
  | 'executeEnsembleSteer'
  | 'executeEnsembleCancelRound'
  | 'executeEnsembleRosterUpdate'
>
type TaskWraithLocalControlExecutorFactory = () => TaskWraithLocalControlExecutor
type TaskWraithLocalControlApp = Pick<App, 'getPath' | 'getVersion' | 'once' | 'removeListener'>

/**
 * Where the composition root says the host can serve a client. The first
 * window used to be created only after `whenReady` had finished, so the window
 * alone marked that point. The main window is now created at the start of
 * `whenReady` (see `src/shared/mainReadyGate.ts`), possibly before this module
 * is installed, so the root supplies both halves explicitly.
 */
export interface TaskWraithLocalControlReadiness {
  /** True when the first window was created before installation. */
  hasWindow: () => boolean
  /** Runs `start` once start-up has finished: at once when it already has. */
  whenHostReady: (start: () => void) => void
}

/**
 * Owns the Electron lifecycle seam for the TUI host. Keeping this here leaves
 * main/index.ts as composition wiring while the local-control implementation,
 * shutdown guarantees, and action adaptation remain independently testable.
 *
 * The first BrowserWindow is also the startup-readiness boundary. Starting
 * before it exists publishes control discovery while Electron's large
 * `whenReady` bootstrap still owns the main event loop. A client can connect to
 * that socket but the host cannot consume even its first frame until bootstrap
 * finishes. Install the listeners synchronously, then start in a microtask
 * after `browser-window-created` so discovery describes a serviceable host.
 *
 * With `readiness`, a window is still required, and the start additionally
 * waits for `whenHostReady`: a window that exists while bootstrap is still
 * running must not publish discovery either.
 */
export function installTaskWraithLocalControl(
  app: TaskWraithLocalControlApp,
  executor: TaskWraithLocalControlExecutorFactory,
  history: Pick<TaskWraithControlFacadeOptions, 'getThreadProjection' | 'store'> = {},
  readiness?: TaskWraithLocalControlReadiness
): Promise<void> {
  let server: LocalControlServer | null = null
  let startPromise: Promise<LocalControlServer | null> | null = null
  let stopped = false

  const stopServer = (candidate: LocalControlServer) => {
    try {
      candidate.stopSync()
    } catch (error) {
      console.error('Failed to stop TaskWraith local-control sidecar host', error)
    }
  }

  const start = () => {
    if (stopped || startPromise) return
    startPromise = Promise.resolve()
      .then(() => {
        if (stopped) return null
        return startTaskWraithLocalControl({
          ...history,
          userDataPath: app.getPath('userData'),
          hostVersion: app.getVersion(),
          executeComposerPrompt: (action) => executor().executeComposerPrompt(action),
          executeCancelRun: (action) => executor().executeCancelRun(action),
          executeEnsembleSteer: (action) => executor().executeEnsembleSteer(action),
          executeEnsembleCancelRound: (action) => executor().executeEnsembleCancelRound(action),
          executeEnsembleRosterUpdate: (action) => executor().executeEnsembleRosterUpdate(action),
          log: (line) => console.log(line)
        })
      })
      .catch((error) => {
        console.error('Failed to start TaskWraith local-control sidecar host', error)
        return null
      })
      .then((startedServer) => {
        if (!startedServer) return null
        if (stopped) {
          stopServer(startedServer)
          return null
        }
        server = startedServer
        return startedServer
      })
  }

  const startWhenHostReady = () => {
    if (readiness) readiness.whenHostReady(start)
    else start()
  }

  const stop = () => {
    if (stopped) return
    stopped = true
    app.removeListener('browser-window-created', startWhenHostReady)
    process.removeListener('exit', stop)
    const startedServer = server
    server = null
    if (startedServer) stopServer(startedServer)
    if (startPromise) {
      void startPromise.then((pendingServer) => {
        if (pendingServer && pendingServer !== startedServer) stopServer(pendingServer)
      })
    }
  }

  if (readiness?.hasWindow()) startWhenHostReady()
  else app.once('browser-window-created', startWhenHostReady)
  app.once('will-quit', stop)
  process.once('exit', stop)
  return Promise.resolve()
}
