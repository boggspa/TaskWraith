import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { createConnection, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTaskWraithTuiDemoState } from '../../tui/state'
import { TaskWraithControlClient } from '../../tui/client/TaskWraithControlClient'
import { TASKWRAITH_CONTROL_MAX_LINE_BYTES } from '../../shared/taskWraithControlProtocol'
import { LocalControlServer } from './LocalControlServer'

const cleanup: Array<() => Promise<void> | void> = []

function connectRaw(socketPath: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketPath)
    socket.once('connect', () => resolve(socket))
    socket.once('error', reject)
  })
}

function readRawLine(socket: Socket): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let buffer = ''
    const onData = (chunk: Buffer | string) => {
      buffer += chunk.toString()
      const newline = buffer.indexOf('\n')
      if (newline < 0) return
      socket.off('error', onError)
      socket.off('data', onData)
      try {
        resolve(JSON.parse(buffer.slice(0, newline)))
      } catch (error) {
        reject(error)
      }
    }
    const onError = (error: Error) => {
      socket.off('data', onData)
      reject(error)
    }
    socket.on('data', onData)
    socket.once('error', onError)
  })
}

function waitForRawClose(socket: Socket): Promise<void> {
  if (socket.destroyed || socket.readableEnded) return Promise.resolve()
  return new Promise((resolve) => socket.once('close', () => resolve()))
}

async function withDeadline<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await new Promise<T>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error(message)), ms)
      work.then(resolve, reject)
    })
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}

function hello(token: string): string {
  return `${JSON.stringify({
    type: 'hello',
    protocolVersion: 1,
    client: 'taskwraith-tui',
    clientVersion: '0.1.0-test',
    token,
    capabilities: []
  })}\n`
}

afterEach(async () => {
  while (cleanup.length) await cleanup.pop()?.()
})

describe('LocalControlServer', () => {
  it('authenticates a TUI client and delegates only the bounded facade methods', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    const sendPrompt = vi.fn(async () => ({
      dispatched: true,
      message: 'Prompt dispatched'
    }))
    const cancelRun = vi.fn(async () => ({
      cancelled: true,
      message: 'Run cancelled'
    }))
    const threadOffers = vi.fn(() => ({
      threadId: 'demo-thread',
      provider: demo.thread!.thread.provider,
      currentModel: 'claude-opus-4-8-1m',
      models: [
        {
          id: 'claude-opus-4-8-1m',
          label: 'Opus 4.8 1M',
          current: true,
          reasoningEfforts: [{ id: 'medium', isDefault: true }]
        }
      ],
      source: 'curated' as const
    }))
    const toggleEnsembleSeat = vi.fn(async () => ({
      updated: true,
      message: 'Seat updated'
    }))
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.8.9-test',
      pollIntervalMs: 25,
      facade: {
        snapshot: () => demo.snapshot!,
        selectThread: (threadId) => {
          if (threadId !== 'demo-thread') throw new Error('Thread not found.')
          return demo.thread!
        },
        sendPrompt,
        cancelRun,
        threadOffers,
        toggleEnsembleSeat,
        findThreads: () => ({ threads: [], total: 0 })
      }
    })
    await server.start()
    cleanup.push(() => server.stop())

    const client = new TaskWraithControlClient({
      clientVersion: '0.1.0-test',
      userDataPath
    })
    cleanup.push(() => client.close())

    const welcome = await client.connect()
    expect(welcome.hostVersion).toBe('1.8.9-test')
    expect((await client.getSnapshot()).threads[0]?.id).toBe('demo-thread')
    // The demo row count is owned by createTaskWraithTuiDemoState; the
    // tune-lens pass (76394cb1c) trimmed the demo thread from 3 rows to 2.
    // Assert against the demo itself so selectThread delegation is proven
    // without pinning a count the TUI can legitimately change.
    expect(demo.thread!.rows.length).toBeGreaterThan(0)
    expect((await client.selectThread('demo-thread')).rows).toHaveLength(demo.thread!.rows.length)
    await expect(client.sendPrompt('demo-thread', 'hello')).resolves.toMatchObject({
      dispatched: true
    })
    await expect(client.cancelRun('demo-thread')).resolves.toMatchObject({
      cancelled: true
    })
    expect(sendPrompt).toHaveBeenCalledWith(
      'demo-thread',
      'hello',
      undefined,
      expect.objectContaining({ channel: 'local-control', pid: process.pid })
    )
    expect(cancelRun).toHaveBeenCalledWith('demo-thread')

    await expect(client.threadOffers('demo-thread')).resolves.toMatchObject({
      threadId: 'demo-thread',
      models: [expect.objectContaining({ id: 'claude-opus-4-8-1m', current: true })]
    })
    expect(threadOffers).toHaveBeenCalledWith('demo-thread')
    await expect(
      client.sendPrompt('demo-thread', 'tuned', {
        model: 'claude-opus-4-8-1m',
        reasoningEffort: 'medium'
      })
    ).resolves.toMatchObject({ dispatched: true })
    expect(sendPrompt).toHaveBeenLastCalledWith(
      'demo-thread',
      'tuned',
      { model: 'claude-opus-4-8-1m', reasoningEffort: 'medium' },
      expect.objectContaining({ channel: 'local-control', pid: process.pid })
    )
    await expect(client.toggleEnsembleSeat('demo-thread', 'review', false)).resolves.toMatchObject({
      updated: true
    })
    expect(toggleEnsembleSeat).toHaveBeenCalledWith('demo-thread', 'review', false)

    const tokenMetadata = await stat(server.tokenPath)
    const discoveryMetadata = await stat(server.discoveryPath)
    // Owner-only POSIX modes are a POSIX claim. NTFS has no mode bits: Node
    // synthesises `mode` from the read-only attribute alone, so every writable
    // file reports 0o666 (438) and `toBe(0o600)` asserts the absence of a
    // feature rather than a weaker permission. Confinement on Windows comes
    // from the per-user AppData ACL, which `stat` cannot see either way.
    // The token/discovery files must still EXIST and be non-empty everywhere —
    // that part is checked below on every platform.
    if (process.platform !== 'win32') {
      const socketMetadata = await stat(server.socketPath)
      expect(socketMetadata.mode & 0o777).toBe(0o600)
      expect((await stat(dirname(server.socketPath))).mode & 0o777).toBe(0o700)
      if (typeof process.getuid === 'function') {
        expect(socketMetadata.uid).toBe(process.getuid())
      }
      expect(tokenMetadata.mode & 0o777).toBe(0o600)
      expect(discoveryMetadata.mode & 0o777).toBe(0o600)
    }
    expect(tokenMetadata.size).toBeGreaterThan(0)
    expect(discoveryMetadata.size).toBeGreaterThan(0)
    if (typeof process.getuid === 'function') {
      expect(tokenMetadata.uid).toBe(process.getuid())
      expect(discoveryMetadata.uid).toBe(process.getuid())
    }
    const discovery = JSON.parse(await readFile(server.discoveryPath, 'utf8')) as {
      tokenPath: string
      socketPath: string
    }
    expect(discovery.tokenPath).toBe(server.tokenPath)
    expect(discovery.socketPath).toBe(server.socketPath)
    expect(await readFile(server.tokenPath, 'utf8')).not.toContain('1.8.9-test')

    server.stopSync()
    await expect(stat(server.discoveryPath)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(stat(server.tokenPath)).rejects.toMatchObject({ code: 'ENOENT' })
    if (process.platform !== 'win32') {
      await expect(stat(server.socketPath)).rejects.toMatchObject({ code: 'ENOENT' })
    }
  })

  it('returns a bounded error instead of writing an oversized projection', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-large-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    const oversizedSnapshot = {
      ...demo.snapshot,
      workspaces: [
        {
          ...demo.snapshot.workspaces[0],
          name: 'x'.repeat(TASKWRAITH_CONTROL_MAX_LINE_BYTES + 1)
        }
      ]
    }
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.8.9-test',
      pollIntervalMs: 25,
      facade: {
        snapshot: () => oversizedSnapshot,
        selectThread: () => demo.thread!,
        sendPrompt: async () => ({ dispatched: true, message: 'ok' }),
        cancelRun: async () => ({ cancelled: true, message: 'ok' }),
        threadOffers: () => {
          throw new Error('offers not stubbed')
        },
        findThreads: () => ({ threads: [], total: 0 }),
        toggleEnsembleSeat: async () => ({ updated: false, message: 'not stubbed' })
      }
    })
    await server.start()
    cleanup.push(() => server.stop())

    const client = new TaskWraithControlClient({
      clientVersion: '0.1.0-test',
      userDataPath
    })
    cleanup.push(() => client.close())
    await client.connect()

    await expect(client.getSnapshot()).rejects.toThrow('projection is too large')
    await expect(client.ping()).resolves.toHaveProperty('now')
  })

  it('rejects unauthenticated, malformed, and oversized client frames', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-frames-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.9.1-test',
      facade: {
        snapshot: () => demo.snapshot!,
        selectThread: () => demo.thread!,
        sendPrompt: async () => ({ dispatched: true, message: 'ok' }),
        cancelRun: async () => ({ cancelled: true, message: 'ok' }),
        threadOffers: () => {
          throw new Error('offers not stubbed')
        },
        findThreads: () => ({ threads: [], total: 0 }),
        toggleEnsembleSeat: async () => ({ updated: false, message: 'not stubbed' })
      }
    })
    await server.start()
    cleanup.push(() => server.stop())
    const token = (await readFile(server.tokenPath, 'utf8')).trim()

    const rejected = await connectRaw(server.socketPath)
    const rejectedClose = waitForRawClose(rejected)
    rejected.write(hello('not-the-token'))
    await rejectedClose

    const invalidRequest = await connectRaw(server.socketPath)
    invalidRequest.write(hello(token))
    await expect(readRawLine(invalidRequest)).resolves.toMatchObject({ type: 'welcome' })
    invalidRequest.write(
      `${JSON.stringify({
        type: 'request',
        id: 'bad-request',
        method: 'thread.delete',
        params: {}
      })}\n`
    )
    await expect(readRawLine(invalidRequest)).resolves.toMatchObject({
      type: 'response',
      id: 'bad-request',
      ok: false,
      error: { code: 'invalid_request', message: 'unknown request method' }
    })
    invalidRequest.write(
      `${JSON.stringify({
        type: 'request',
        id: 'bad-seat-toggle',
        method: 'ensemble.seat.toggle',
        params: { threadId: 'demo-thread', participantId: 'lead', enabled: 'yes' }
      })}\n`
    )
    await expect(readRawLine(invalidRequest)).resolves.toMatchObject({
      type: 'response',
      id: 'bad-seat-toggle',
      ok: false,
      error: { code: 'invalid_request', message: 'enabled must be a boolean' }
    })
    invalidRequest.write(
      `${JSON.stringify({
        type: 'request',
        id: 'bad-selection',
        method: 'composer.send',
        params: { threadId: 'demo-thread', text: 'hi', model: 42 }
      })}\n`
    )
    await expect(readRawLine(invalidRequest)).resolves.toMatchObject({
      type: 'response',
      id: 'bad-selection',
      ok: false,
      error: { code: 'invalid_request', message: 'model must be a bounded string' }
    })
    invalidRequest.destroy()

    const malformed = await connectRaw(server.socketPath)
    const malformedClose = waitForRawClose(malformed)
    malformed.write('{ definitely-not-json\n')
    await malformedClose

    const oversized = await connectRaw(server.socketPath)
    const oversizedClose = waitForRawClose(oversized)
    oversized.write(`${'x'.repeat(TASKWRAITH_CONTROL_MAX_LINE_BYTES + 1)}\n`)
    await oversizedClose
  })

  it('lets clients time out a stalled projection while keeping the control socket responsive', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-timeout-'))
    const never = new Promise<never>(() => {})
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.9.1-test',
      facade: {
        snapshot: () => never,
        selectThread: () => never,
        sendPrompt: async () => ({ dispatched: true, message: 'ok' }),
        cancelRun: async () => ({ cancelled: true, message: 'ok' }),
        threadOffers: () => {
          throw new Error('offers not stubbed')
        },
        findThreads: () => ({ threads: [], total: 0 }),
        toggleEnsembleSeat: async () => ({ updated: false, message: 'not stubbed' })
      }
    })
    await server.start()
    cleanup.push(() => server.stop())
    const client = new TaskWraithControlClient({
      clientVersion: '0.1.0-test',
      userDataPath,
      requestTimeoutMs: 15
    })
    cleanup.push(() => client.close())
    await client.connect()

    await expect(client.getSnapshot()).rejects.toThrow('host request timed out: snapshot.get')
    await expect(client.ping()).resolves.toHaveProperty('now')
  })

  it('publishes snapshot and selected-thread changes without leaking its token', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-events-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    let snapshot = demo.snapshot
    let thread = demo.thread
    const log = vi.fn()
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.9.1-test',
      pollIntervalMs: 10,
      log,
      facade: {
        snapshot: () => snapshot,
        selectThread: () => thread,
        sendPrompt: async () => ({ dispatched: true, message: 'ok' }),
        cancelRun: async () => ({ cancelled: true, message: 'ok' }),
        threadOffers: () => {
          throw new Error('offers not stubbed')
        },
        findThreads: () => ({ threads: [], total: 0 }),
        toggleEnsembleSeat: async () => ({ updated: false, message: 'not stubbed' })
      }
    })
    await server.start()
    cleanup.push(() => server.stop())
    const token = (await readFile(server.tokenPath, 'utf8')).trim()
    const discovery = await readFile(server.discoveryPath, 'utf8')
    expect(discovery).not.toContain(token)
    expect(log.mock.calls.flat().join('\n')).not.toContain(token)
    expect(process.argv.join('\u0000')).not.toContain(token)

    const client = new TaskWraithControlClient({
      clientVersion: '0.1.0-test',
      userDataPath
    })
    cleanup.push(() => client.close())
    const snapshots: string[] = []
    const threads: string[] = []
    client.on('snapshot', (next) => snapshots.push(next.threads[0]?.title ?? ''))
    client.on('thread', (next) => threads.push(next.rows[0]?.text ?? ''))
    await client.connect()
    await client.selectThread('demo-thread')

    snapshot = {
      ...snapshot,
      threads: snapshot.threads.map((entry) =>
        entry.id === 'demo-thread' ? { ...entry, title: 'Updated thread' } : entry
      )
    }
    thread = {
      ...thread,
      rows: [{ ...thread.rows[0]!, text: 'Updated transcript row' }, ...thread.rows.slice(1)]
    }
    await vi.waitFor(() => expect(snapshots).toContain('Updated thread'), { timeout: 500 })
    await vi.waitFor(() => expect(threads).toContain('Updated transcript row'), { timeout: 500 })
  })

  it('replaces stale discovery artifacts, refuses a live host, and applies client bounds', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-discovery-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    const createServer = (maxClients?: number) =>
      new LocalControlServer({
        userDataPath,
        hostVersion: '1.9.1-test',
        maxClients,
        facade: {
          snapshot: () => demo.snapshot!,
          selectThread: () => demo.thread!,
          sendPrompt: async () => ({ dispatched: true, message: 'ok' }),
          cancelRun: async () => ({ cancelled: true, message: 'ok' }),
          threadOffers: () => {
            throw new Error('offers not stubbed')
          },
          findThreads: () => ({ threads: [], total: 0 }),
          toggleEnsembleSeat: async () => ({ updated: false, message: 'not stubbed' })
        }
      })

    const stale = createServer(1)
    if (process.platform !== 'win32') {
      await mkdir(dirname(stale.socketPath), { recursive: true })
      await writeFile(stale.socketPath, 'stale socket')
    }
    await writeFile(stale.discoveryPath, 'stale discovery')
    await writeFile(stale.tokenPath, 'stale token')
    await withDeadline(stale.start(), 1_000, 'Stale discovery replacement did not settle.')
    expect(await readFile(stale.discoveryPath, 'utf8')).not.toBe('stale discovery')
    expect(await readFile(stale.tokenPath, 'utf8')).not.toBe('stale token')

    // The contract is that a second host REFUSES while a live one owns the
    // endpoint; the mechanism is necessarily platform-specific. On POSIX the
    // server probes the existing socket and refuses by name
    // (LocalControlServer.ts:170-171). Windows has no equivalent probe — that
    // branch is explicitly `platform !== 'win32'` — so the refusal arrives from
    // `listen()` on an already-bound named pipe as EADDRINUSE. Both are a
    // refusal and neither starts a second host; asserting only the POSIX
    // sentence tests the wording, not the guarantee.
    const competing = createServer()
    await expect(
      withDeadline(competing.start(), 500, 'Live socket ownership check did not settle.')
    ).rejects.toThrow(
      process.platform === 'win32'
        ? /EADDRINUSE|already owned by a live host/
        : /already owned by a live host/
    )
    await new Promise((resolve) => setTimeout(resolve, 20))

    const first = await withDeadline(
      connectRaw(stale.socketPath),
      500,
      'First bounded client did not connect.'
    )
    first.write(hello((await readFile(stale.tokenPath, 'utf8')).trim()))
    await expect(readRawLine(first)).resolves.toMatchObject({ type: 'welcome' })
    const second = await withDeadline(
      connectRaw(stale.socketPath),
      500,
      'Second bounded client did not connect.'
    )
    const secondClose = waitForRawClose(second)
    await withDeadline(secondClose, 250, 'Bounded client connection did not close.')
    const firstClose = waitForRawClose(first)
    first.destroy()
    await firstClose
    await withDeadline(stale.stop(), 500, 'Control server shutdown did not settle.')
  })
})

function helloWith(token: string, capabilities: string[]): string {
  return `${JSON.stringify({
    type: 'hello',
    protocolVersion: 1,
    client: 'taskwraith-tui',
    clientVersion: '0.1.0-test',
    token,
    capabilities
  })}\n`
}

/** Every newline-delimited frame the host writes, for as long as the socket lives. */
function collectFrames(socket: Socket): { frames: Array<Record<string, unknown>> } {
  const frames: Array<Record<string, unknown>> = []
  let buffer = ''
  socket.on('data', (chunk: Buffer | string) => {
    buffer += chunk.toString()
    let newline = buffer.indexOf('\n')
    while (newline >= 0) {
      const line = buffer.slice(0, newline)
      buffer = buffer.slice(newline + 1)
      if (line.trim()) frames.push(JSON.parse(line) as Record<string, unknown>)
      newline = buffer.indexOf('\n')
    }
  })
  return { frames }
}

function request(id: string, method: string, params: Record<string, unknown>): string {
  return `${JSON.stringify({ type: 'request', id, method, params })}\n`
}

function eventsOf(frames: Array<Record<string, unknown>>, event: string) {
  return frames.filter((frame) => frame.type === 'event' && frame.event === event)
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const unusedFacadeStubs = {
  sendPrompt: async () => ({ dispatched: true, message: 'ok' }),
  cancelRun: async () => ({ cancelled: true, message: 'ok' }),
  threadOffers: () => {
    throw new Error('offers not stubbed')
  },
  toggleEnsembleSeat: async () => ({ updated: false, message: 'not stubbed' }),
  findThreads: () => ({ threads: [], total: 0 })
}

describe('LocalControlServer subscriber gating and push backpressure', () => {
  it('runs its poll timer only while a client is owed polls', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-timer-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    // An interval no other code here uses, so its calls are the server's own.
    const pollMs = 37
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval')
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval')
    cleanup.push(() => {
      setIntervalSpy.mockRestore()
      clearIntervalSpy.mockRestore()
    })
    const pollTimers = () =>
      setIntervalSpy.mock.results
        .filter((_, index) => setIntervalSpy.mock.calls[index]?.[1] === pollMs)
        .map((result) => result.value)
    const snapshot = vi.fn(() => demo.snapshot!)
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.9.8-test',
      pollIntervalMs: pollMs,
      facade: { ...unusedFacadeStubs, snapshot, selectThread: () => demo.thread! }
    })
    await server.start()
    cleanup.push(() => server.stop())
    const token = (await readFile(server.tokenPath, 'utf8')).trim()

    // Listening with nobody attached: no timer at all.
    expect(pollTimers()).toHaveLength(0)

    // A compose-only client is owed nothing, so it arms nothing either.
    const sender = await connectRaw(server.socketPath)
    cleanup.push(() => {
      sender.destroy()
    })
    const senderFrames = collectFrames(sender).frames
    sender.write(helloWith(token, ['compose']))
    await vi.waitFor(() =>
      expect(senderFrames).toContainEqual(expect.objectContaining({ type: 'welcome' }))
    )
    expect(pollTimers()).toHaveLength(0)

    // A snapshot subscriber arms exactly one timer, and is polled on it.
    const subscriber = await connectRaw(server.socketPath)
    const subscriberFrames = collectFrames(subscriber).frames
    subscriber.write(helloWith(token, ['snapshot']))
    await vi.waitFor(() =>
      expect(subscriberFrames).toContainEqual(expect.objectContaining({ type: 'welcome' }))
    )
    expect(pollTimers()).toHaveLength(1)
    await vi.waitFor(() => expect(snapshot).toHaveBeenCalled())

    // When it leaves, the timer goes with it; the sender alone keeps none.
    const [timer] = pollTimers()
    subscriber.destroy()
    await vi.waitFor(() => expect(clearIntervalSpy).toHaveBeenCalledWith(timer))
    const callsAfterLeave = snapshot.mock.calls.length
    await sleep(4 * pollMs)
    expect(snapshot).toHaveBeenCalledTimes(callsAfterLeave)

    // A transcript watcher is owed polls only once it has selected a thread.
    const watcher = await connectRaw(server.socketPath)
    cleanup.push(() => {
      watcher.destroy()
    })
    const watcherFrames = collectFrames(watcher).frames
    watcher.write(helloWith(token, ['transcript']))
    await vi.waitFor(() =>
      expect(watcherFrames).toContainEqual(expect.objectContaining({ type: 'welcome' }))
    )
    expect(pollTimers()).toHaveLength(1)
    watcher.write(request('select-1', 'thread.select', { threadId: 'demo-thread', limit: 5 }))
    await vi.waitFor(() =>
      expect(watcherFrames).toContainEqual(
        expect.objectContaining({ type: 'response', id: 'select-1', ok: true })
      )
    )
    expect(pollTimers()).toHaveLength(2)
  })

  it('never polls the facade for a client that did not subscribe to snapshots', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-gating-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    const snapshot = vi.fn(() => demo.snapshot!)
    const selectThread = vi.fn(() => demo.thread!)
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.9.8-test',
      pollIntervalMs: 5,
      facade: { ...unusedFacadeStubs, snapshot, selectThread }
    })
    await server.start()
    cleanup.push(() => server.stop())
    const token = (await readFile(server.tokenPath, 'utf8')).trim()

    // A sender: it will only ever compose, so the host owes it no projection work.
    const sender = await connectRaw(server.socketPath)
    cleanup.push(() => {
      sender.destroy()
    })
    const { frames } = collectFrames(sender)
    sender.write(helloWith(token, ['compose']))
    await vi.waitFor(() =>
      expect(frames).toContainEqual(expect.objectContaining({ type: 'welcome' }))
    )
    await sleep(60)
    expect(snapshot).not.toHaveBeenCalled()

    sender.write(request('send-1', 'composer.send', { threadId: 'demo-thread', text: 'hello' }))
    await vi.waitFor(() =>
      expect(frames).toContainEqual(expect.objectContaining({ type: 'response', id: 'send-1' }))
    )
    await sleep(60)
    expect(snapshot).not.toHaveBeenCalled()

    // Without the transcript capability a thread.select is a one-shot page:
    // answered once, never re-projected, never pushed.
    sender.write(request('select-1', 'thread.select', { threadId: 'demo-thread', limit: 5 }))
    await vi.waitFor(() =>
      expect(frames).toContainEqual(
        expect.objectContaining({ type: 'response', id: 'select-1', ok: true })
      )
    )
    await sleep(60)
    expect(selectThread).toHaveBeenCalledTimes(1)
    expect(snapshot).not.toHaveBeenCalled()
    expect(eventsOf(frames, 'snapshot.changed')).toHaveLength(0)
    expect(eventsOf(frames, 'thread.changed')).toHaveLength(0)
    expect(sender.destroyed).toBe(false)
  })

  it('skips a snapshot push while the previous one is unflushed, then delivers the latest', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-backpressure-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    // Each push is close to the line cap, so once the paused reader's socket
    // buffers are full every further push would queue on the host side; the
    // old server stacked them until the 2 MB drain guard destroyed the client.
    const padding = 'x'.repeat(900 * 1024)
    let calls = 0
    const snapshot = vi.fn(() => {
      calls += 1
      return {
        ...demo.snapshot!,
        workspaces: [{ ...demo.snapshot!.workspaces[0]!, name: `${padding}${calls}` }]
      }
    })
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.9.8-test',
      pollIntervalMs: 5,
      facade: { ...unusedFacadeStubs, snapshot, selectThread: () => demo.thread! }
    })
    await server.start()
    cleanup.push(() => server.stop())
    const token = (await readFile(server.tokenPath, 'utf8')).trim()

    const subscriber = await connectRaw(server.socketPath)
    cleanup.push(() => {
      subscriber.destroy()
    })
    const { frames } = collectFrames(subscriber)
    subscriber.write(helloWith(token, ['snapshot']))
    await vi.waitFor(() =>
      expect(frames).toContainEqual(expect.objectContaining({ type: 'welcome' }))
    )
    subscriber.pause()
    await sleep(250)
    const callsAtResume = calls
    expect(callsAtResume).toBeGreaterThanOrEqual(8)
    subscriber.resume()

    const sequenceOf = (frame: Record<string, unknown>): number => {
      const payload = frame.payload as { workspaces?: Array<{ name?: string }> } | undefined
      return Number(String(payload?.workspaces?.[0]?.name ?? '').slice(padding.length))
    }
    await vi.waitFor(
      () => {
        const delivered = eventsOf(frames, 'snapshot.changed').map(sequenceOf)
        expect(Math.max(...delivered)).toBeGreaterThanOrEqual(callsAtResume)
      },
      // Each delivery is ~900 KB through a socket the reader just resumed;
      // 355 ms locally, but the loaded macOS-Intel runner had delivered one
      // frame after 2 s (run 34984996288). The pin is delivery-in-order
      // after resume, not delivery speed, so it polls for up to 20 s.
      { timeout: 20_000 }
    )
    const delivered = eventsOf(frames, 'snapshot.changed').map(sequenceOf)
    // Dozens of snapshots were produced while the reader was paused, yet the
    // subscriber was never mistaken for a client that stopped draining: the
    // pushes it could not take were skipped, not queued, and once it reads
    // again delivery resumes with the newest snapshot, in order.
    expect(delivered).toEqual([...delivered].sort((a, b) => a - b))
    expect(eventsOf(frames, 'host.closing')).toHaveLength(0)
    expect(subscriber.destroyed).toBe(false)
  })

  it('answers thread.find for a compose-only client without any projection work', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-find-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    const snapshot = vi.fn(() => demo.snapshot!)
    const findThreads = vi.fn(() => ({
      threads: [
        {
          id: 'demo-thread',
          title: 'Host persistence programme',
          status: 'working' as const,
          chatKind: 'ensemble' as const,
          workspaceId: 'ws-1',
          workspaceName: 'Repo',
          workspacePath: '/repo',
          archived: false,
          updatedAt: 1_000,
          messageCount: 3,
          provider: { displayProvider: 'Codex', model: 'gpt-6-astra' }
        }
      ],
      total: 1
    }))
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.9.8-test',
      pollIntervalMs: 5,
      facade: { ...unusedFacadeStubs, snapshot, selectThread: () => demo.thread!, findThreads }
    })
    await server.start()
    cleanup.push(() => server.stop())
    const token = (await readFile(server.tokenPath, 'utf8')).trim()
    const sender = await connectRaw(server.socketPath)
    cleanup.push(() => {
      sender.destroy()
    })
    const { frames } = collectFrames(sender)
    sender.write(helloWith(token, ['compose']))
    await vi.waitFor(() =>
      expect(frames).toContainEqual(expect.objectContaining({ type: 'welcome' }))
    )
    sender.write(
      request('find-1', 'thread.find', { query: 'persistence', workspacePath: '/repo/src' })
    )
    await vi.waitFor(() =>
      expect(frames).toContainEqual(
        expect.objectContaining({
          type: 'response',
          id: 'find-1',
          ok: true,
          result: expect.objectContaining({ total: 1 })
        })
      )
    )
    expect(findThreads).toHaveBeenCalledWith({ query: 'persistence', workspacePath: '/repo/src' })
    expect(snapshot).not.toHaveBeenCalled()
  })

  it('stamps what it observed at hello onto every prompt the client sends', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'taskwraith-tui-control-origin-'))
    const demo = createTaskWraithTuiDemoState(1_000)
    if (!demo.snapshot || !demo.thread) throw new Error('Demo projection is incomplete.')
    const sendPrompt = vi.fn(async () => ({ dispatched: true, message: 'ok' }))
    const server = new LocalControlServer({
      userDataPath,
      hostVersion: '1.9.8-test',
      facade: {
        ...unusedFacadeStubs,
        sendPrompt,
        snapshot: () => demo.snapshot!,
        selectThread: () => demo.thread!
      }
    })
    await server.start()
    cleanup.push(() => server.stop())
    const token = (await readFile(server.tokenPath, 'utf8')).trim()
    const sender = await connectRaw(server.socketPath)
    cleanup.push(() => {
      sender.destroy()
    })
    const { frames } = collectFrames(sender)
    sender.write(
      `${JSON.stringify({
        type: 'hello',
        protocolVersion: 1,
        client: 'taskwraith-tui',
        clientVersion: 'claude-steer-0.1',
        clientPid: 4242,
        clientLabel: 'Claude Code',
        token,
        capabilities: ['compose']
      })}\n`
    )
    await vi.waitFor(() =>
      expect(frames).toContainEqual(expect.objectContaining({ type: 'welcome' }))
    )
    sender.write(request('send-1', 'composer.send', { threadId: 'demo-thread', text: 'hello' }))
    await vi.waitFor(() =>
      expect(frames).toContainEqual(expect.objectContaining({ type: 'response', id: 'send-1' }))
    )
    // Host-observed, never sender-asserted: the text carried no attribution.
    expect(sendPrompt).toHaveBeenCalledWith('demo-thread', 'hello', undefined, {
      channel: 'local-control',
      pid: 4242,
      label: 'Claude Code',
      clientVersion: 'claude-steer-0.1'
    })
  })
})
