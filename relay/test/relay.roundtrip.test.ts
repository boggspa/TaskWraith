import { describe, it, expect, afterEach } from 'vitest'
import { WebSocket } from 'ws'
import { createRelayServer, type RelayServerHandle } from '../src/server'
import { E2eeSession, type E2eeSessionOptions } from '../../src/shared/e2ee/session'
import { generateIdentityKeyPair } from '../../src/shared/e2ee/keys'
import type { E2eeFrame } from '../../src/shared/e2ee/protocol'

const SESSION_ID = 'sess-relay'

let relay: RelayServerHandle | null = null
const openSockets: WebSocket[] = []

afterEach(async () => {
  for (const ws of openSockets.splice(0)) {
    try {
      ws.terminate()
    } catch {
      /* ignore */
    }
  }
  if (relay) {
    await relay.close()
    relay = null
  }
})

function connectEndpoint(
  url: string,
  role: 'mac' | 'iphone',
  makeOptions: (send: (f: E2eeFrame) => void) => E2eeSessionOptions
): Promise<{ ws: WebSocket; session: E2eeSession }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { 'x-taskwraith-role': role } })
    openSockets.push(ws)
    const session = new E2eeSession(makeOptions((f) => ws.send(JSON.stringify(f))))
    ws.on('open', () => resolve({ ws, session }))
    ws.on('error', reject)
    ws.on('message', (data) => {
      try {
        void session.handleFrame(JSON.parse(data.toString()) as E2eeFrame)
      } catch {
        /* ignore non-JSON */
      }
    })
  })
}

function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

describe('taskwraith-relay round-trip', () => {
  it('two endpoints complete the e2ee handshake + exchange an app message through the relay', async () => {
    relay = await createRelayServer({})
    const url = `ws://127.0.0.1:${relay.port}/v1/session/${SESSION_ID}`
    const macId = generateIdentityKeyPair()
    const iphoneId = generateIdentityKeyPair()

    const macEstablished = deferred<void>()
    const iphoneEstablished = deferred<void>()
    const iphoneGotApp = deferred<{ method: string; params: unknown }>()

    const mac = await connectEndpoint(url, 'mac', (send) => ({
      role: 'mac',
      sessionId: SESSION_ID,
      identityKeyPair: macId,
      send,
      onAppMessage: () => undefined,
      onEstablished: () => macEstablished.resolve(),
      trustPeer: () => true
    }))
    const iphone = await connectEndpoint(url, 'iphone', (send) => ({
      role: 'iphone',
      sessionId: SESSION_ID,
      identityKeyPair: iphoneId,
      peerIdentityPublicKey: macId.publicKey,
      send,
      onAppMessage: (method, params) => iphoneGotApp.resolve({ method, params }),
      onEstablished: () => iphoneEstablished.resolve()
    }))

    mac.session.start()
    iphone.session.start()
    await Promise.all([macEstablished.promise, iphoneEstablished.promise])

    expect(relay.roomCount()).toBe(1)
    mac.session.sendApp('bridge.runEvent', { hello: 1 })
    const received = await iphoneGotApp.promise
    expect(received).toEqual({ method: 'bridge.runEvent', params: { hello: 1 } })
  })

  it('a newer connection takes over an occupied seat (zombie eviction)', async () => {
    // The old behavior rejected the newcomer (4002) — which deadlocked
    // trusted reconnect when an app killed behind a proxy left a no-FIN
    // zombie holding the seat. The seat is only a forwarding slot (trust is
    // the e2ee handshake), so the newcomer wins and the incumbent is closed.
    relay = await createRelayServer({})
    const url = `ws://127.0.0.1:${relay.port}/v1/session/${SESSION_ID}`
    const id = generateIdentityKeyPair()
    const first = await connectEndpoint(url, 'iphone', (send) => ({
      role: 'iphone',
      sessionId: SESSION_ID,
      identityKeyPair: id,
      send,
      onAppMessage: () => undefined
    }))
    const firstClosed = deferred<number>()
    first.ws.on('close', (code) => firstClosed.resolve(code))

    const macGotFrame = deferred<string>()
    const mac = new WebSocket(url, { headers: { 'x-taskwraith-role': 'mac' } })
    openSockets.push(mac)
    await new Promise<void>((resolve, reject) => {
      mac.on('open', () => resolve())
      mac.on('error', reject)
    })
    mac.on('message', (data) => macGotFrame.resolve(data.toString()))

    const second = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    openSockets.push(second)
    await new Promise<void>((resolve, reject) => {
      second.on('open', () => resolve())
      second.on('error', reject)
    })

    // Incumbent evicted with the takeover code; newcomer owns the seat and
    // its frames forward to the mac.
    expect(await firstClosed.promise).toBe(4006)
    second.send('{"t":"probe"}')
    expect(await macGotFrame.promise).toBe('{"t":"probe"}')
  })

  it('terminates a socket that stops ponging while its peer keeps the room alive', async () => {
    // Per-socket liveness: lastActivity is room-wide, so a live mac's pongs
    // used to keep a dead iphone socket unswept forever. autoPong:false
    // simulates the no-FIN zombie (kernel ACKs, application never pongs).
    relay = await createRelayServer({ heartbeatMs: 300 })
    const url = `ws://127.0.0.1:${relay.port}/v1/session/${SESSION_ID}`
    const mac = new WebSocket(url, { headers: { 'x-taskwraith-role': 'mac' } })
    openSockets.push(mac)
    const zombie = new WebSocket(url, {
      headers: { 'x-taskwraith-role': 'iphone' },
      autoPong: false
    })
    openSockets.push(zombie)
    const zombieClosed = deferred<number>()
    zombie.on('close', (code) => zombieClosed.resolve(code))
    await Promise.all(
      [mac, zombie].map(
        (ws) =>
          new Promise<void>((resolve, reject) => {
            ws.on('open', () => resolve())
            ws.on('error', reject)
          })
      )
    )
    // Two heartbeat ticks: first marks not-alive + pings, second terminates.
    expect(await zombieClosed.promise).toBe(1006)
    expect(mac.readyState).toBe(WebSocket.OPEN)
  })

  it('does not create an empty room for a per-IP rejected connection', async () => {
    relay = await createRelayServer({ maxConnectionsPerIp: 1 })
    const first = new WebSocket(`ws://127.0.0.1:${relay.port}/v1/session/sess-a`, {
      headers: { 'x-taskwraith-role': 'mac' }
    })
    openSockets.push(first)
    await new Promise<void>((resolve, reject) => {
      first.on('open', () => resolve())
      first.on('error', reject)
    })
    expect(relay.roomCount()).toBe(1)

    const rejected = new WebSocket(`ws://127.0.0.1:${relay.port}/v1/session/sess-b`, {
      headers: { 'x-taskwraith-role': 'iphone' }
    })
    openSockets.push(rejected)
    const closed = deferred<number>()
    rejected.on('close', (code) => closed.resolve(code))

    expect(await closed.promise).toBe(4004)
    expect(relay.roomCount()).toBe(1)
  })

  it('applies the per-IP connection cap to resolve sockets too', async () => {
    relay = await createRelayServer({ maxConnectionsPerIp: 1 })
    const resolveSocket = new WebSocket(`ws://127.0.0.1:${relay.port}/v1/resolve`)
    openSockets.push(resolveSocket)
    await new Promise<void>((resolve, reject) => {
      resolveSocket.on('open', () => resolve())
      resolveSocket.on('error', reject)
    })
    expect(relay.roomCount()).toBe(0)

    const rejected = new WebSocket(`ws://127.0.0.1:${relay.port}/v1/session/sess-b`, {
      headers: { 'x-taskwraith-role': 'iphone' }
    })
    openSockets.push(rejected)
    const closed = deferred<number>()
    rejected.on('close', (code) => closed.resolve(code))

    expect(await closed.promise).toBe(4004)
    expect(relay.roomCount()).toBe(0)
  })

  it('closes a connection with a bad role header', async () => {
    relay = await createRelayServer({})
    const url = `ws://127.0.0.1:${relay.port}/v1/session/${SESSION_ID}`
    const closed = deferred<number>()
    const ws = new WebSocket(url, { headers: { 'x-taskwraith-role': 'bogus' } })
    openSockets.push(ws)
    ws.on('close', (code) => closed.resolve(code))
    expect(await closed.promise).toBe(4001)
  })
})

describe('taskwraith-relay authenticated handoff', () => {
  it('keeps an incumbent iphone alive when a silent or unpromoted candidate arrives', async () => {
    relay = await createRelayServer({ handoffTimeoutMs: 120 })
    const url = `ws://127.0.0.1:${relay.port}/v1/session/${SESSION_ID}`

    const mac = new WebSocket(url, {
      headers: {
        'x-taskwraith-role': 'mac',
        'x-taskwraith-handoff': 'authenticated'
      }
    })
    openSockets.push(mac)
    const macClosed = deferred<number>()
    const macMessages: string[] = []
    mac.on('message', (d) => macMessages.push(d.toString()))
    mac.on('close', (code) => macClosed.resolve(code))
    await new Promise<void>((resolve, reject) => {
      mac.on('open', () => resolve())
      mac.on('error', reject)
    })

    const incumbent = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    openSockets.push(incumbent)
    let incumbentClosed = false
    incumbent.on('close', () => {
      incumbentClosed = true
    })
    await new Promise<void>((resolve, reject) => {
      incumbent.on('open', () => resolve())
      incumbent.on('error', reject)
    })

    // Silent newcomer opens and never promotes -> expires with 4008, incumbent untouched.
    const newcomer = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    openSockets.push(newcomer)
    const newcomerClosed = deferred<number>()
    newcomer.on('close', (code) => newcomerClosed.resolve(code))
    await new Promise<void>((resolve, reject) => {
      newcomer.on('open', () => resolve())
      newcomer.on('error', reject)
    })

    expect(await newcomerClosed.promise).toBe(4008)
    expect(incumbentClosed).toBe(false)
    expect(incumbent.readyState).toBe(WebSocket.OPEN)

    incumbent.send('{"t":"incumbent-still-live"}')
    await new Promise((r) => setTimeout(r, 30))
    expect(macMessages).toContain('{"t":"incumbent-still-live"}')
  })

  it('promotes a candidate only on relay.promoteCandidate and isolates incumbent traffic until then', async () => {
    relay = await createRelayServer({})
    const url = `ws://127.0.0.1:${relay.port}/v1/session/${SESSION_ID}`

    const mac = new WebSocket(url, {
      headers: {
        'x-taskwraith-role': 'mac',
        'x-taskwraith-handoff': 'authenticated'
      }
    })
    openSockets.push(mac)
    const candidateFramePromise = deferred<{ candidateId: string; frame: unknown }>()
    const macRawMessages: string[] = []
    mac.on('message', (data) => {
      const text = data.toString()
      macRawMessages.push(text)
      const parsed = JSON.parse(text) as { t?: string; candidateId?: string; frame?: unknown }
      if (parsed.t === 'relay.candidateFrame' && parsed.candidateId) {
        candidateFramePromise.resolve({ candidateId: parsed.candidateId, frame: parsed.frame })
      }
    })
    await new Promise<void>((resolve, reject) => {
      mac.on('open', () => resolve())
      mac.on('error', reject)
    })

    const incumbent = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    openSockets.push(incumbent)
    const incumbentClosed = deferred<number>()
    const incumbentMessages: string[] = []
    incumbent.on('message', (d) => incumbentMessages.push(d.toString()))
    incumbent.on('close', (code) => incumbentClosed.resolve(code))
    await new Promise<void>((resolve, reject) => {
      incumbent.on('open', () => resolve())
      incumbent.on('error', reject)
    })

    const newcomer = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    openSockets.push(newcomer)
    const newcomerMessages: string[] = []
    newcomer.on('message', (d) => newcomerMessages.push(d.toString()))
    await new Promise<void>((resolve, reject) => {
      newcomer.on('open', () => resolve())
      newcomer.on('error', reject)
    })

    // Newcomer's frame arrives wrapped as a candidate frame; incumbent stays open.
    newcomer.send('{"t":"clientHello","probe":1}')
    const { candidateId, frame } = await candidateFramePromise.promise
    expect(frame).toEqual({ t: 'clientHello', probe: 1 })
    expect(incumbent.readyState).toBe(WebSocket.OPEN)

    // Unknown candidate promotion is ignored and never evicts incumbent.
    mac.send(JSON.stringify({ t: 'relay.promoteCandidate', candidateId: 'bogus-id' }))
    await new Promise((r) => setTimeout(r, 30))
    expect(incumbent.readyState).toBe(WebSocket.OPEN)

    // Mac replies to candidate directly; incumbent does not receive candidate traffic.
    mac.send(
      JSON.stringify({ t: 'relay.candidateSend', candidateId, frame: { t: 'serverHello', ok: 1 } })
    )
    await new Promise((r) => setTimeout(r, 30))
    expect(newcomerMessages).toContain('{"t":"serverHello","ok":1}')
    expect(incumbentMessages).toEqual([])

    // Promoting the verified candidate evicts incumbent with 4006, emits exact
    // relay.candidatePromoted receipt to Mac, and routes newcomer raw.
    mac.send(JSON.stringify({ t: 'relay.promoteCandidate', candidateId }))
    expect(await incumbentClosed.promise).toBe(4006)
    expect(macRawMessages).toContain(JSON.stringify({ t: 'relay.candidatePromoted', candidateId }))

    newcomer.send('{"t":"after-promote"}')
    await new Promise((r) => setTimeout(r, 30))
    expect(macRawMessages).toContain('{"t":"after-promote"}')
  })

  it('bounds pending candidates per room without touching the incumbent', async () => {
    relay = await createRelayServer({ maxPendingCandidates: 2 })
    const url = `ws://127.0.0.1:${relay.port}/v1/session/${SESSION_ID}`

    const mac = new WebSocket(url, {
      headers: {
        'x-taskwraith-role': 'mac',
        'x-taskwraith-handoff': 'authenticated'
      }
    })
    openSockets.push(mac)
    const closedNotifications: string[] = []
    mac.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as { t?: string; candidateId?: string }
      if (parsed.t === 'relay.candidateClosed' && parsed.candidateId) {
        closedNotifications.push(parsed.candidateId)
      }
    })
    await new Promise<void>((resolve, reject) => {
      mac.on('open', () => resolve())
      mac.on('error', reject)
    })

    const incumbent = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    openSockets.push(incumbent)
    let incumbentClosed = false
    incumbent.on('close', () => {
      incumbentClosed = true
    })
    await new Promise<void>((resolve, reject) => {
      incumbent.on('open', () => resolve())
      incumbent.on('error', reject)
    })

    const c1 = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    const c2 = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    const c3 = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    openSockets.push(c1, c2, c3)
    const c1Closed = deferred<number>()
    c1.on('close', (code) => c1Closed.resolve(code))
    await Promise.all(
      [c1, c2, c3].map(
        (ws) =>
          new Promise<void>((resolve, reject) => {
            ws.on('open', () => resolve())
            ws.on('error', reject)
          })
      )
    )

    expect(await c1Closed.promise).toBe(4008)
    expect(closedNotifications.length).toBeGreaterThanOrEqual(1)
    expect(incumbentClosed).toBe(false)
    expect(incumbent.readyState).toBe(WebSocket.OPEN)
  })

  it('ignores promoteCandidate from a displaced non-seat mac socket and fails closed after candidate close', async () => {
    relay = await createRelayServer({})
    const url = `ws://127.0.0.1:${relay.port}/v1/session/${SESSION_ID}`

    const oldMac = new WebSocket(url, {
      headers: {
        'x-taskwraith-role': 'mac',
        'x-taskwraith-handoff': 'authenticated'
      }
    })
    openSockets.push(oldMac)
    const oldMacClosed = deferred<number>()
    oldMac.on('close', (code) => oldMacClosed.resolve(code))
    await new Promise<void>((resolve, reject) => {
      oldMac.on('open', () => resolve())
      oldMac.on('error', reject)
    })

    // A new mac seat replaces oldMac.
    const mac = new WebSocket(url, {
      headers: {
        'x-taskwraith-role': 'mac',
        'x-taskwraith-handoff': 'authenticated'
      }
    })
    openSockets.push(mac)
    const candidateFramePromise = deferred<{ candidateId: string }>()
    const macMessages: string[] = []
    mac.on('message', (data) => {
      const text = data.toString()
      macMessages.push(text)
      const parsed = JSON.parse(text) as { t?: string; candidateId?: string }
      if (parsed.t === 'relay.candidateFrame' && parsed.candidateId) {
        candidateFramePromise.resolve({ candidateId: parsed.candidateId })
      }
    })
    await new Promise<void>((resolve, reject) => {
      mac.on('open', () => resolve())
      mac.on('error', reject)
    })
    expect(await oldMacClosed.promise).toBe(4006)

    const incumbent = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    openSockets.push(incumbent)
    let incumbentClosed = false
    incumbent.on('close', () => {
      incumbentClosed = true
    })
    await new Promise<void>((resolve, reject) => {
      incumbent.on('open', () => resolve())
      incumbent.on('error', reject)
    })

    const candidate = new WebSocket(url, { headers: { 'x-taskwraith-role': 'iphone' } })
    openSockets.push(candidate)
    await new Promise<void>((resolve, reject) => {
      candidate.on('open', () => resolve())
      candidate.on('error', reject)
    })
    candidate.send('{"t":"clientHello"}')
    const { candidateId } = await candidateFramePromise.promise

    // Displaced mac attempting promote is ignored (even before close settles).
    oldMac.send(JSON.stringify({ t: 'relay.promoteCandidate', candidateId }))
    await new Promise((r) => setTimeout(r, 30))
    expect(incumbentClosed).toBe(false)
    expect(incumbent.readyState).toBe(WebSocket.OPEN)

    // Candidate disconnects before promotion -> promoting that dead id fails closed.
    candidate.close()
    await new Promise((r) => setTimeout(r, 40))
    mac.send(JSON.stringify({ t: 'relay.promoteCandidate', candidateId }))
    await new Promise((r) => setTimeout(r, 30))
    expect(incumbentClosed).toBe(false)
    expect(incumbent.readyState).toBe(WebSocket.OPEN)
    expect(macMessages).toContain(
      JSON.stringify({ t: 'relay.candidatePromoteRejected', candidateId })
    )

    incumbent.send('{"t":"still-seated"}')
    await new Promise((r) => setTimeout(r, 30))
    expect(macMessages).toContain('{"t":"still-seated"}')
  })

  it('forwards multi-megabyte snapshot frames and closes iphone seat when mac disconnects', async () => {
    relay = await createRelayServer({})
    const url = `ws://127.0.0.1:${relay.port}/v1/session/${SESSION_ID}`
    const macId = generateIdentityKeyPair()
    const iphoneId = generateIdentityKeyPair()

    const macEstablished = deferred<void>()
    const iphoneEstablished = deferred<void>()
    const iphoneGotSnapshot = deferred<{ method: string; params: unknown }>()

    const mac = await connectEndpoint(url, 'mac', (send) => ({
      role: 'mac',
      sessionId: SESSION_ID,
      identityKeyPair: macId,
      send,
      onAppMessage: () => undefined,
      onEstablished: () => macEstablished.resolve(),
      trustPeer: () => true
    }))
    const iphone = await connectEndpoint(url, 'iphone', (send) => ({
      role: 'iphone',
      sessionId: SESSION_ID,
      identityKeyPair: iphoneId,
      peerIdentityPublicKey: macId.publicKey,
      send,
      onAppMessage: (method, params) => {
        if (method === 'bridge.hostSnapshot') iphoneGotSnapshot.resolve({ method, params })
      },
      onEstablished: () => iphoneEstablished.resolve()
    }))

    mac.session.start()
    iphone.session.start()
    await Promise.all([macEstablished.promise, iphoneEstablished.promise])

    // > 1.2 MiB plaintext (~1.6 MiB base64 encrypted frame) exceeds the old 1 MiB cap.
    const largeBlob = 'x'.repeat(1_250_000)
    mac.session.sendApp('bridge.hostSnapshot', { blob: largeBlob })
    const snapshot = await iphoneGotSnapshot.promise
    expect((snapshot.params as { blob: string }).blob.length).toBe(1_250_000)

    const iphoneClosed = deferred<number>()
    iphone.ws.on('close', (code) => iphoneClosed.resolve(code))
    mac.ws.close()
    expect(await iphoneClosed.promise).toBe(4008)
  })
})
