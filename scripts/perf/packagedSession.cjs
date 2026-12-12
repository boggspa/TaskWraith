'use strict'

const { execFileSync, spawn } = require('node:child_process')
const { createHash, randomBytes } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { pathToFileURL } = require('node:url')
const asar = require('@electron/asar')
const { openCdpWebSocketSession } = require('./cdpWebSocketSession.cjs')
const { hostDiscoveryPath, readHostDiscovery } = require('./hostWelcomeProbe.cjs')
const { isolatedHomeEnvironment } = require('./isolatedHome.cjs')
const { removeOwnTempDir } = require('./ownTempDir.cjs')
const { listListeningPidsForPort } = require('./portGuard.cjs')

const PREFIX = 'tw-input-'

function inspectBundle(bundle) {
  if (process.platform !== 'darwin') throw new Error('Requires a packaged macOS desktop')
  const contents = path.join(fs.realpathSync(bundle), 'Contents')
  const executable = path.join(contents, 'MacOS', 'TaskWraith')
  const host = path.join(contents, 'Resources', 'host-bin', 'taskwraith-host')
  const archive = path.join(contents, 'Resources', 'app.asar')
  fs.accessSync(executable, fs.constants.X_OK)
  fs.accessSync(host, fs.constants.X_OK)
  const metadata = JSON.parse(asar.extractFile(archive, 'package.json'))
  const privateProfiles = asar.listPackage(archive).some((entry) => {
    if (!entry.startsWith('/out/main/') || !entry.endsWith('.js')) return false
    const source = asar.extractFile(archive, entry.slice(1))
    return (
      source.includes('--taskwraith-isolated-instance=') && source.includes('TaskWraith Instances')
    )
  })
  if (metadata.name !== 'taskwraith' || !privateProfiles) {
    throw new Error('Refusing bundle without TaskWraith packaged isolation')
  }
  return {
    executable,
    host,
    renderer: pathToFileURL(path.join(archive, 'out', 'renderer', 'index.html')).href,
    version: metadata.version,
    asarSha256: createHash('sha256').update(fs.readFileSync(archive)).digest('hex')
  }
}

async function until(label, probe, timeoutMs = 15000) {
  const deadline = performance.now() + timeoutMs
  do {
    const value = await probe()
    if (value) return value
    await wait(15)
  } while (performance.now() < deadline)
  throw new Error(`Timed out: ${label}`)
}

function makeProfile() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX))
  const home = fs.realpathSync(temp)
  const id = randomBytes(16).toString('hex')
  const profile = path.join(home, 'Library', 'Application Support', 'TaskWraith Instances', id)
  fs.mkdirSync(profile, { recursive: true, mode: 0o700 })
  const env = {
    ...isolatedHomeEnvironment({ home }),
    CFFIXED_USER_HOME: home,
    TMPDIR: os.tmpdir(),
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    LANG: 'en_US.UTF-8'
  }
  const dispose = () => {
    if (fs.existsSync(hostDiscoveryPath(profile))) throw new Error('Private Host still active')
    removeOwnTempDir(temp, PREFIX)
  }
  return { id, profile, env, home, dispose }
}

function rendererSocket(targets, renderer, port) {
  const pages = targets.filter((target) => target.type === 'page' && target.url === renderer)
  if (!pages.length) return null
  const address = new URL(pages[0].webSocketDebuggerUrl)
  if (
    pages.length !== 1 ||
    address.origin !== `ws://127.0.0.1:${port}` ||
    !address.pathname.startsWith('/devtools/page/')
  ) {
    throw new Error('Unexpected packaged renderer debugger target')
  }
  return address.href
}

async function attach(child, app, profile, getPort) {
  const assertRunning = () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error('Packaged child exited before private profile admission')
    }
  }
  const port = await until('private Electron debugger', () => {
    assertRunning()
    return getPort()
  })
  const owners = await listListeningPidsForPort(port)
  if (owners.length !== 1 || owners[0] !== child.pid) {
    throw new Error('Debugger is not owned exclusively by the launched child')
  }
  const url = await until('isolated Host and packaged renderer', async () => {
    assertRunning()
    if (!readHostDiscovery(profile).ok) return null
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
      redirect: 'error',
      signal: AbortSignal.timeout(12000)
    })
    return rendererSocket(await response.json(), app.renderer, port)
  })
  assertRunning()
  const socket = await openCdpWebSocketSession({ url })
  const send = (method, params) => socket.send(method, params, { timeoutMs: 45000 })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    })
    if (result.exceptionDetails) throw new Error('Renderer probe failed')
    return result.result.value
  }
  return { send, evaluate, onEvent: socket.onEvent, close: socket.close }
}

async function withDesktop(app, sandbox, measure) {
  const { env, home, id, profile } = sandbox
  const options = { env, cwd: home, stdio: ['ignore', 'ignore', 'pipe'] }
  const args = [
    `--taskwraith-isolated-instance=${id}`,
    `--user-data-dir=${profile}`,
    '--use-mock-keychain',
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0'
  ]
  const started = performance.now()
  const child = spawn(app.executable, args, options)
  let port
  let desktop
  child.stderr.on('data', (chunk) => {
    const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(chunk.toString())
    if (match) port = Number(match[1])
  })
  const exited = new Promise((resolve) => child.once('exit', () => resolve(true)))
  let result
  let stopped
  try {
    await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject))
    desktop = await attach(child, app, profile, () => port)
    result = await measure({ ...desktop, started, pid: child.pid })
  } finally {
    if (desktop) void desktop.evaluate('void window.api.quitApp()').catch(() => {})
    stopped = await Promise.race([exited, wait(desktop ? 5000 : 0, false, { ref: false })])
    desktop?.close()
    if (child.pid && !stopped) {
      child.kill('SIGTERM')
      if (!(await Promise.race([exited, wait(3000, false, { ref: false })]))) {
        child.kill('SIGKILL')
        await exited
      }
    }
    if (fs.existsSync(hostDiscoveryPath(profile))) {
      execFileSync(app.host, ['stop', '--profile', profile], {
        env,
        cwd: home,
        timeout: 15000,
        stdio: 'ignore'
      })
      await until('private Host shutdown', () => !fs.existsSync(hostDiscoveryPath(profile)))
    }
  }
  if (!stopped || child.exitCode !== 0) throw new Error('Private desktop did not quit normally')
  return result
}

async function captureFrames(desktop, viewport, drive) {
  const frames = []
  let bytes = 0
  let failure
  const unsubscribe = desktop.onEvent(({ method, params }) => {
    if (method !== 'Page.screencastFrame') return
    const { sessionId, data, metadata } = params
    desktop.send('Page.screencastFrameAck', { sessionId }).catch((error) => {
      failure = error
    })
    if (failure) return
    const at = metadata?.timestamp * 1000 - performance.timeOrigin
    bytes += data?.length || 0
    if (!data || !Number.isFinite(at) || at < desktop.started || at > performance.now() + 5) {
      failure = new Error('Invalid compositor frame or clock')
    } else if (bytes > 384 * 1024 * 1024) {
      failure = new Error('Frame buffer limit exceeded')
    } else {
      frames.push({ at, data })
    }
  })
  try {
    await desktop.send('Page.startScreencast', {
      format: 'png',
      everyNthFrame: 1,
      maxWidth: viewport.width,
      maxHeight: viewport.height
    })
    let measurement
    try {
      await until('baseline compositor frame', () => {
        if (failure) throw failure
        return frames.length
      })
      measurement = await drive()
    } finally {
      await desktop.send('Page.stopScreencast')
    }
    if (failure) throw failure
    return { ...measurement, frames: frames.sort((left, right) => left.at - right.at) }
  } finally {
    unsubscribe()
  }
}

module.exports = { captureFrames, inspectBundle, makeProfile, rendererSocket, until, withDesktop }
