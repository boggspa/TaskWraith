import { describe, it, expect, afterEach } from 'vitest'
import {
  RemoteTransportClient,
  type TransportSocketFactory,
  type TransportSocketHandlers
} from './RemoteTransportClient'
import { wsTransportSocketFactory } from './wsTransportSocket'
import { createRelayServer, type RelayServerHandle } from '../../../relay/src/server'
import { WebSocket } from 'ws'
import { E2eeSession } from '../../shared/e2ee/session'
import { exportRawEd25519PublicKey, generateIdentityKeyPair } from '../../shared/e2ee/keys'
import type { E2eeFrame } from '../../shared/e2ee/protocol'

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 10))

/** Build a Mac client wired to a fake-iPhone E2eeSession via an in-memory socket. */
function harness(opts: { pinPeer?: boolean } = {}) {
  const macId = generateIdentityKeyPair()
  const iphoneId = generateIdentityKeyPair()
  const macConfirmCodes: string[] = []
  const macMessages: Array<{ method: string; params: unknown }> = []
  const iphoneMessages: Array<{ method: string; params: unknown }> = []
  const iphoneCodes: string[] = []
  const established: string[] = []
  let clientHandlers: TransportSocketHandlers | null = null
  // Assigned after the Mac client exists so the fake socket can close over it.
  // eslint-disable-next-line prefer-const
  let iphone: E2eeSession

  const socketFactory: TransportSocketFactory = (_url, _headers, handlers) => {
    clientHandlers = handlers
    setTimeout(() => handlers.onOpen(), 0)
    return {
      send: (data: string) => void iphone.handleFrame(JSON.parse(data) as E2eeFrame),
      close: () => undefined
    }
  }

  const client = new RemoteTransportClient({
    identityKeyPair: macId,
    socketFactory,
    pinnedPeerIdentityRaw: opts.pinPeer
      ? exportRawEd25519PublicKey(iphoneId.publicKey)
      : undefined,
    onConfirmCode: (_sessionId, code) => macConfirmCodes.push(code),
    onMessage: (method, params) => macMessages.push({ method, params }),
    onEstablished: (sessionId) => established.push(sessionId)
  })

  iphone = new E2eeSession({
    role: 'iphone',
    sessionId: 'sess-T1',
    identityKeyPair: iphoneId,
    peerIdentityPublicKey: macId.publicKey, // from the QR bootstrap
    send: (frame: E2eeFrame) => clientHandlers?.onMessage(JSON.stringify(frame)),
    onAppMessage: (method, params) => iphoneMessages.push({ method, params }),
    onConfirmCode: (code) => iphoneCodes.push(code)
  })

  return {
    client,
    startIphone: () => iphone.start(),
    sendFromIphone: (m: string, p?: unknown) => iphone.sendApp(m, p),
    macConfirmCodes,
    macMessages,
    iphoneMessages,
    iphoneCodes,
    established
  }
}

describe('RemoteTransportClient pairing', () => {
  it('surfaces a confirm code, holds trust until finalize, then establishes', async () => {
    const h = harness()
    h.client.beginSession('ws://relay.test', 'sess-T1')
    await settle() // socket open → mac.start()
    h.startIphone()
    await settle() // handshake up to clientAuth → confirm code surfaced

    expect(h.macConfirmCodes[0]).toMatch(/^\d{6}$/)
    expect(h.macConfirmCodes[0]).toBe(h.iphoneCodes[0])
    expect(h.client.isConnected).toBe(false) // not established until finalize

    h.client.finalizePairing(true)
    await settle()
    expect(h.client.isConnected).toBe(true)
    expect(h.established).toEqual(['sess-T1'])
  })

  it('stays unestablished when the user cancels pairing', async () => {
    const h = harness()
    h.client.beginSession('ws://relay.test', 'sess-T1')
    await settle()
    h.startIphone()
    await settle()
    h.client.finalizePairing(false)
    await settle()
    expect(h.client.isConnected).toBe(false)
  })

  it('auto-trusts a pinned peer identity without surfacing a confirm code', async () => {
    const h = harness({ pinPeer: true })
    h.client.beginSession('ws://relay.test', 'sess-T1')
    await settle()
    h.startIphone()
    await settle()
    // Established with NO finalizePairing and NO prompt — trusted reconnect.
    expect(h.client.isConnected).toBe(true)
    expect(h.macConfirmCodes).toHaveLength(0)
  })
})

describe('RemoteTransportClient app channel', () => {
  it('pipes messages both directions once established', async () => {
    const h = harness()
    h.client.beginSession('ws://relay.test', 'sess-T1')
    await settle()
    h.startIphone()
    await settle()
    h.client.finalizePairing(true)
    await settle()

    h.client.send('bridge.runEvent', { n: 1 })
    h.sendFromIphone('bridge.requestActionAck', { kind: 'cancelRun' })
    await settle()

    expect(h.iphoneMessages).toContainEqual({ method: 'bridge.runEvent', params: { n: 1 } })
    expect(h.macMessages).toContainEqual({
      method: 'bridge.requestActionAck',
      params: { kind: 'cancelRun' }
    })
  })

  it('send() is a no-op before the session is established', async () => {
    const h = harness()
    h.client.beginSession('ws://relay.test', 'sess-T1')
    await settle()
    expect(() => h.client.send('bridge.runEvent', { n: 1 })).not.toThrow()
    expect(h.iphoneMessages).toHaveLength(0)
  })
})

describe('RemoteTransportClient liveness watchdog (RC6)', () => {
  function livenessHarness() {
    const macId = generateIdentityKeyPair()
    const iphoneId = generateIdentityKeyPair()
    let clock = 1000
    let dropOutbound = false
    let closeCalls = 0
    const connectionChanges: boolean[] = []
    let recoveryCount = 0
    let clientHandlers: TransportSocketHandlers | null = null
    // eslint-disable-next-line prefer-const
    let iphone: E2eeSession

    const socketFactory: TransportSocketFactory = (_url, _headers, handlers) => {
      clientHandlers = handlers
      setTimeout(() => handlers.onOpen(), 0)
      return {
        // A silently-OS-killed socket: outbound frames vanish, so the phone
        // never receives PINGs and never PONGs back.
        send: (data: string) => {
          if (dropOutbound) return
          void iphone.handleFrame(JSON.parse(data) as E2eeFrame)
        },
        close: () => {
          closeCalls += 1
        }
      }
    }

    const client = new RemoteTransportClient({
      identityKeyPair: macId,
      socketFactory,
      pinnedPeerIdentityRaw: exportRawEd25519PublicKey(iphoneId.publicKey),
      now: () => clock,
      pingIntervalMs: 5,
      pingTimeoutMs: 40,
      onConnectionChange: (c) => connectionChanges.push(c),
      onRecovered: () => {
        recoveryCount += 1
      }
    })
    iphone = new E2eeSession({
      role: 'iphone',
      sessionId: 'sess-live',
      identityKeyPair: iphoneId,
      peerIdentityPublicKey: macId.publicKey,
      send: (frame: E2eeFrame) => clientHandlers?.onMessage(JSON.stringify(frame)),
      onAppMessage: () => {},
      onConfirmCode: () => {}
    })

    return {
      client,
      establish: async () => {
        client.beginSession('ws://relay.test', 'sess-live')
        await settle()
        iphone.start()
        await settle()
      },
      // Drive the interval callback deterministically (avoids real-timer flake).
      tick: () => (client as unknown as { livenessTick: () => void }).livenessTick(),
      advance: (ms: number) => {
        clock += ms
      },
      setDrop: (v: boolean) => {
        dropOutbound = v
      },
      connectionChanges,
      recoveryCount: () => recoveryCount,
      closeCalls: () => closeCalls,
      isEstablished: () =>
        (client as unknown as { session?: { isEstablished: boolean } }).session?.isEstablished ===
        true
    }
  }

  it('never marks a healthy link down (pongs keep refreshing lastPongAt)', async () => {
    const h = livenessHarness()
    await h.establish()
    expect(h.client.isConnected).toBe(true)
    for (let i = 0; i < 10; i++) {
      h.advance(5) // < pingTimeoutMs, and each tick's pong refreshes liveness
      h.tick()
      await settle()
    }
    expect(h.client.isConnected).toBe(true)
    expect(h.connectionChanges.filter((c) => c === false)).toHaveLength(0)
  })

  it('marks a silent link down WITHOUT closing the socket or disposing the session', async () => {
    const h = livenessHarness()
    await h.establish()
    expect(h.client.isConnected).toBe(true)

    h.setDrop(true) // OS-kills the socket — no pongs return
    h.advance(100) // past pingTimeoutMs
    h.tick()

    expect(h.client.isConnected).toBe(false) // logical link down
    expect(h.connectionChanges.at(-1)).toBe(false)
    expect(h.closeCalls()).toBe(0) // NOT torn down — the dead peer is the phone
    expect(h.isEstablished()).toBe(true) // session intact for a re-handshake
  })

  it('self-heals on a resumed pong with no re-handshake', async () => {
    const h = livenessHarness()
    await h.establish()
    h.setDrop(true)
    h.advance(100)
    h.tick()
    expect(h.client.isConnected).toBe(false)

    // Pongs resume on the SAME session.
    h.setDrop(false)
    h.tick() // this ping now reaches the phone, which pongs back
    await settle()
    expect(h.client.isConnected).toBe(true)
    expect(h.recoveryCount()).toBe(1)

    // Further healthy pongs are ordinary keepalives, not repeated recoveries.
    h.tick()
    await settle()
    expect(h.recoveryCount()).toBe(1)
  })
})

describe('RemoteTransportClient authenticated handoff over relay', () => {
  const handles: RelayServerHandle[] = []
  const clients: RemoteTransportClient[] = []
  const sockets: WebSocket[] = []

  afterEach(async () => {
    for (const c of clients.splice(0)) c.dispose()
    for (const ws of sockets.splice(0)) {
      try {
        ws.terminate()
      } catch {
        /* ignore */
      }
    }
    for (const h of handles.splice(0)) await h.close()
  })

  function connectIphone(
    relayUrl: string,
    sessionId: string,
    iphoneId: ReturnType<typeof generateIdentityKeyPair>,
    macPublicKey: ReturnType<typeof generateIdentityKeyPair>['publicKey'],
    onAppMessage: (method: string, params: unknown) => void,
    onEstablished?: () => void
  ): Promise<{ ws: WebSocket; session: E2eeSession; closedCode: Promise<number> }> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${relayUrl}/v1/session/${sessionId}`, {
        headers: { 'x-taskwraith-role': 'iphone' }
      })
      sockets.push(ws)
      let resolveClose!: (code: number) => void
      const closedCode = new Promise<number>((r) => (resolveClose = r))
      ws.on('close', (code) => resolveClose(code))
      const session = new E2eeSession({
        role: 'iphone',
        sessionId,
        identityKeyPair: iphoneId,
        peerIdentityPublicKey: macPublicKey,
        send: (frame) => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame))
        },
        onAppMessage,
        onEstablished
      })
      ws.on('message', (data) => {
        try {
          void session.handleFrame(JSON.parse(data.toString()) as E2eeFrame)
        } catch {
          /* ignore */
        }
      })
      ws.on('open', () => resolve({ ws, session, closedCode }))
      ws.on('error', reject)
    })
  }

  it('rejects an unpinned/wrong-identity candidate while keeping the live incumbent untouched', async () => {
    const relay = await createRelayServer({})
    handles.push(relay)
    const relayUrl = `ws://127.0.0.1:${relay.port}`
    const macId = generateIdentityKeyPair()
    const iphoneId = generateIdentityKeyPair()
    const strangerId = generateIdentityKeyPair()
    const macMessages: Array<{ method: string; params: unknown }> = []
    const incumbentMessages: Array<{ method: string; params: unknown }> = []

    const client = new RemoteTransportClient({
      identityKeyPair: macId,
      socketFactory: wsTransportSocketFactory,
      pinnedPeerIdentityRaw: exportRawEd25519PublicKey(iphoneId.publicKey),
      onMessage: (method, params) => macMessages.push({ method, params })
    })
    clients.push(client)
    client.beginSession(relayUrl, 'sess-handoff-auth')
    await new Promise((r) => setTimeout(r, 40))

    let incumbentEst = false
    const incumbent = await connectIphone(
      relayUrl,
      'sess-handoff-auth',
      iphoneId,
      macId.publicKey,
      (method, params) => incumbentMessages.push({ method, params }),
      () => {
        incumbentEst = true
      }
    )
    incumbent.session.start()
    await new Promise((r) => setTimeout(r, 60))
    expect(incumbentEst).toBe(true)
    expect(client.isConnected).toBe(true)

    // Stranger dials the same sessionId and completes E2EE up to clientAuth -> rejected.
    const stranger = await connectIphone(
      relayUrl,
      'sess-handoff-auth',
      strangerId,
      macId.publicKey,
      () => undefined
    )
    stranger.session.start()
    expect(await stranger.closedCode).toBe(4008)

    // Incumbent session continues exchanging encrypted messages uninterrupted.
    client.send('bridge.runEvent', { stillAlive: true })
    incumbent.session.sendApp('bridge.requestActionAck', { ok: 1 })
    await new Promise((r) => setTimeout(r, 60))
    expect(incumbentMessages).toContainEqual({
      method: 'bridge.runEvent',
      params: { stillAlive: true }
    })
    expect(macMessages).toContainEqual({
      method: 'bridge.requestActionAck',
      params: { ok: 1 }
    })
  })

  it('promotes the authenticated returning iphone, evicts the old seat, and preserves replay continuity', async () => {
    const relay = await createRelayServer({})
    handles.push(relay)
    const relayUrl = `ws://127.0.0.1:${relay.port}`
    const macId = generateIdentityKeyPair()
    const iphoneId = generateIdentityKeyPair()
    const macMessages: Array<{ method: string; params: unknown }> = []
    const returningMessages: Array<{ method: string; params: unknown }> = []
    let establishCount = 0

    const client = new RemoteTransportClient({
      identityKeyPair: macId,
      socketFactory: wsTransportSocketFactory,
      pinnedPeerIdentityRaw: exportRawEd25519PublicKey(iphoneId.publicKey),
      onMessage: (method, params) => macMessages.push({ method, params }),
      onEstablished: () => {
        establishCount += 1
      }
    })
    clients.push(client)
    client.beginSession(relayUrl, 'sess-handoff-promote')
    await new Promise((r) => setTimeout(r, 40))

    const oldIphone = await connectIphone(
      relayUrl,
      'sess-handoff-promote',
      iphoneId,
      macId.publicKey,
      () => undefined
    )
    oldIphone.session.start()
    await new Promise((r) => setTimeout(r, 60))
    expect(establishCount).toBe(1)

    // Returning socket with same pinned identity connects while oldIphone is still open.
    let returningEst = false
    const newIphone = await connectIphone(
      relayUrl,
      'sess-handoff-promote',
      iphoneId,
      macId.publicKey,
      (method, params) => returningMessages.push({ method, params }),
      () => {
        returningEst = true
      }
    )
    newIphone.session.start()

    // Old socket is evicted with 4006 ONLY after authentication succeeds; new socket establishes.
    expect(await oldIphone.closedCode).toBe(4006)
    await new Promise((r) => setTimeout(r, 60))
    expect(returningEst).toBe(true)
    expect(establishCount).toBe(2)

    client.send('bridge.runEvent', { promoted: true })
    newIphone.session.sendApp('bridge.requestActionAck', { action: 'afterHandoff' })
    await new Promise((r) => setTimeout(r, 60))
    expect(returningMessages).toContainEqual({
      method: 'bridge.runEvent',
      params: { promoted: true }
    })
    expect(macMessages).toContainEqual({
      method: 'bridge.requestActionAck',
      params: { action: 'afterHandoff' }
    })
  })

  it('keeps incumbent crypto and session intact when candidate expires or relay rejects promotion mid-auth', async () => {
    const macId = generateIdentityKeyPair()
    const iphoneId = generateIdentityKeyPair()
    const macMessages: Array<{ method: string; params: unknown }> = []
    const incumbentMessages: Array<{ method: string; params: unknown }> = []
    let establishCount = 0
    let handlers: TransportSocketHandlers | null = null
    const sentToRelay: string[] = []

    const socketFactory: TransportSocketFactory = (_url, _headers, h) => {
      handlers = h
      setTimeout(() => h.onOpen(), 0)
      return {
        send: (data: string) => {
          sentToRelay.push(data)
          const parsed = JSON.parse(data) as { t?: string; candidateId?: string; frame?: E2eeFrame }
          if (parsed.t === 'relay.candidateSend' && parsed.candidateId === 'cand-race') {
            void candidateIphone.handleFrame(parsed.frame!)
            return
          }
          if (parsed.t === 'relay.promoteCandidate' && parsed.candidateId === 'cand-race') {
            // Simulate the relay rejecting promote because the candidate died/expired
            // just as clientAuth landed on the Mac.
            queueMicrotask(() => {
              handlers?.onMessage(
                JSON.stringify({ t: 'relay.candidatePromoteRejected', candidateId: 'cand-race' })
              )
            })
            return
          }
          if (!parsed.t?.startsWith('relay.')) {
            void incumbentIphone.handleFrame(parsed as E2eeFrame)
          }
        },
        close: () => undefined
      }
    }

    const incumbentIphone = new E2eeSession({
      role: 'iphone',
      sessionId: 'sess-race',
      identityKeyPair: iphoneId,
      peerIdentityPublicKey: macId.publicKey,
      send: (frame) => handlers?.onMessage(JSON.stringify(frame)),
      onAppMessage: (method, params) => incumbentMessages.push({ method, params })
    })

    const candidateIphone = new E2eeSession({
      role: 'iphone',
      sessionId: 'sess-race',
      identityKeyPair: iphoneId,
      peerIdentityPublicKey: macId.publicKey,
      send: (frame) =>
        handlers?.onMessage(
          JSON.stringify({ t: 'relay.candidateFrame', candidateId: 'cand-race', frame })
        ),
      onAppMessage: () => undefined
    })

    const client = new RemoteTransportClient({
      identityKeyPair: macId,
      socketFactory,
      pinnedPeerIdentityRaw: exportRawEd25519PublicKey(iphoneId.publicKey),
      onMessage: (method, params) => macMessages.push({ method, params }),
      onEstablished: () => {
        establishCount += 1
      }
    })
    clients.push(client)
    client.beginSession('ws://relay.test', 'sess-race')
    await new Promise((r) => setTimeout(r, 20))
    incumbentIphone.start()
    await new Promise((r) => setTimeout(r, 30))
    expect(establishCount).toBe(1)
    expect(client.isConnected).toBe(true)

    // Candidate completes handshake up to clientAuth, Mac requests promote,
    // and relay rejects because candidate expired in flight.
    candidateIphone.start()
    await new Promise((r) => setTimeout(r, 40))
    expect(
      sentToRelay.some((line) => line.includes('"t":"relay.promoteCandidate"'))
    ).toBe(true)
    expect(establishCount).toBe(1)
    expect(candidateIphone.isEstablished).toBe(false)

    // Incumbent session and keys were never abandoned and keep working.
    client.send('bridge.runEvent', { afterRejectedPromote: true })
    incumbentIphone.sendApp('bridge.requestActionAck', { stillWorking: true })
    await new Promise((r) => setTimeout(r, 30))
    expect(incumbentMessages).toContainEqual({
      method: 'bridge.runEvent',
      params: { afterRejectedPromote: true }
    })
    expect(macMessages).toContainEqual({
      method: 'bridge.requestActionAck',
      params: { stillWorking: true }
    })
  })
})
