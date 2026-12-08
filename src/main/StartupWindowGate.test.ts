import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { MAIN_READY_CHANNEL } from '../shared/mainReadyGate'
import { StartupWindowGate } from './StartupWindowGate'

const indexSource = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')

describe('StartupWindowGate', () => {
  it('defers a startup-time second-instance window request until IPC is ready', () => {
    const gate = new StartupWindowGate()
    const createWindow = vi.fn()

    expect(gate.requestWindow(createWindow)).toBe(false)
    expect(createWindow).not.toHaveBeenCalled()

    expect(gate.release(createWindow)).toBe(true)
    expect(createWindow).toHaveBeenCalledTimes(1)
  })

  it('opens immediately after startup and only flushes a deferred request once', () => {
    const gate = new StartupWindowGate()
    const createWindow = vi.fn()

    expect(gate.release(createWindow)).toBe(false)
    expect(gate.release(createWindow)).toBe(false)
    expect(gate.requestWindow(createWindow)).toBe(true)
    expect(createWindow).toHaveBeenCalledTimes(1)
  })

  it('keeps the second-instance path behind run IPC registration', () => {
    const deferredOpen = indexSource.indexOf('startupWindowGate.requestWindow(createWindow)')
    const runAgentHandler = indexSource.indexOf("ipcMain.handle('run-agent'")
    const ensembleHandler = indexSource.indexOf("'run-ensemble-round'")
    const gateRelease = indexSource.indexOf('startupWindowGate.release(ensureMainWindow)')

    expect(deferredOpen).toBeGreaterThanOrEqual(0)
    expect(runAgentHandler).toBeGreaterThan(deferredOpen)
    expect(ensembleHandler).toBeGreaterThan(runAgentHandler)
    expect(gateRelease).toBeGreaterThan(ensembleHandler)
  })

  it('releases an early window only after run IPC registration, and never opens a second one', () => {
    const whenReady = indexSource.indexOf('app.whenReady().then(async () => {')
    const readyHandler = indexSource.indexOf(
      // Spelled out in index.ts for the IPC schema scan; this pins it to the
      // constant the preload waits on.
      `ipcMain.handle('${MAIN_READY_CHANNEL}', () => mainReadyGate.whenReleased())`,
      whenReady
    )
    const earlyWindow = indexSource.indexOf(
      'if (isEarlyMainWindowEnabled() && !tuiHeadlessHostSession.isHeadless) createWindow()',
      whenReady
    )
    const runAgentHandler = indexSource.indexOf("ipcMain.handle('run-agent'")
    const ensembleHandler = indexSource.indexOf("'run-ensemble-round'")
    const gateRelease = indexSource.indexOf('mainReadyGate.release()')
    const windowGateRelease = indexSource.indexOf('startupWindowGate.release(ensureMainWindow)')

    // The renderer's wait must have an answer before the window that asks exists.
    expect(whenReady).toBeGreaterThanOrEqual(0)
    expect(readyHandler).toBeGreaterThan(whenReady)
    expect(earlyWindow).toBeGreaterThan(readyHandler)
    // The window exists early; its IPC is let through only once run IPC does.
    expect(runAgentHandler).toBeGreaterThan(earlyWindow)
    expect(gateRelease).toBeGreaterThan(ensembleHandler)
    expect(indexSource.indexOf('mainReadyGate.release()', gateRelease + 1)).toBe(-1)
    // Released first, so a window created at the old point is not gated.
    expect(windowGateRelease).toBeGreaterThan(gateRelease)
    expect(indexSource).toContain('if (desktopWindows.all().length === 0) createWindow()')
    // Only a window created while the gate is held is told to wait.
    expect(indexSource).toContain('...(mainReadyGate.released ? [] : [AWAIT_MAIN_READY_ARG])')
  })

  it('keeps the iOS Remote tray path behind the startup gate', () => {
    const trayAction = indexSource.indexOf("label: 'Show TaskWraith'")
    const trayActionEnd = indexSource.indexOf("label: 'Quit TaskWraith'", trayAction)
    const traySource = indexSource.slice(trayAction, trayActionEnd)

    expect(trayAction).toBeGreaterThanOrEqual(0)
    expect(trayActionEnd).toBeGreaterThan(trayAction)
    expect(traySource).toContain('startupWindowGate.requestWindow(createWindow)')
  })
})
