/*
 * taskwraith-relay — a dumb, ciphertext-only WebSocket forwarder.
 *
 * Self-hostable (Tailscale / VPS / reverse-proxy). It knows NOTHING about the
 * taskwraith-e2ee-v1 payloads: it keeps one room per sessionId with at most one
 * `mac` and one `iphone` socket, and forwards every frame from one role to the
 * other VERBATIM. Plaintext handshake metadata + ciphertext both pass through
 * opaquely; the relay holds no key material. See src/shared/e2ee for the
 * protocol the endpoints speak across this pipe.
 */

import { randomUUID } from 'crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'http'
import { WebSocket, WebSocketServer, type RawData } from 'ws'
import { createResolveDirectory, type ResolveDirectoryOptions } from './resolve'
import type { ApnsGateway } from './apnsGatewayTypes'

type Role = 'mac' | 'iphone'

interface PendingCandidate {
  id: string
  ws: WebSocket
  timer: ReturnType<typeof setTimeout>
  promoted: boolean
}

interface Room {
  mac?: WebSocket
  iphone?: WebSocket
  authenticatedHandoff?: boolean
  pendingIphones?: Map<string, PendingCandidate>
  lastActivity: number
}

export interface RelayOptions {
  port?: number
  /** Optional listen host. Omit to preserve the standalone/LAN default. */
  host?: string
  /** Max frame size; a frame larger than this closes the socket. */
  maxFrameBytes?: number
  /** Drop an idle room after this long with no traffic. */
  idleTtlMs?: number
  /** WS ping cadence; a socket that misses a whole interval is terminated. */
  heartbeatMs?: number
  /** Cap on concurrent rooms (resource-exhaustion bound; review MED). */
  maxRooms?: number
  /** Cap on concurrent sockets from one remote address. */
  maxConnectionsPerIp?: number
  /** Cap on concurrent unpromoted iPhone handoff candidates per room. */
  maxPendingCandidates?: number
  /** Handshake TTL for a pending iPhone candidate awaiting Mac promotion. */
  handoffTimeoutMs?: number
  /** Trusted-reconnect directory tuning (freshness window, max TTL). */
  resolve?: ResolveDirectoryOptions
  /**
   * Read-only host advertisement for QR-optional multi-host discovery. When set
   * (the per-host embedded relay), GET /v1/hostinfo returns this object so another
   * tailnet peer can learn whether the machine runs TaskWraith and fetch its
   * PUBLIC bootstrap material (identity pubkey + relay URLs). Returns null to
   * advertise nothing; absent on a shared relay that fronts many hosts (→ 404).
   * The relay stays dumb: it serializes whatever the provider returns and holds
   * no opinion on the shape. Trust is still the 6-digit SAS — nothing here is
   * secret.
   */
  hostInfo?: () => Record<string, unknown> | null
  /**
   * On-demand pairing trigger for QR-optional discovery (POST /v1/beginpair).
   * A discovered (never-paired) phone has no live session to dial, so it asks
   * the target host to OPEN one: this callback mints a fresh pairing session via
   * the bridge and returns its PUBLIC bootstrap ({sessionId, …}). The user still
   * confirms the 6-digit SAS on THIS host, so an unauthenticated tailnet POST
   * only opens a window the user must approve — it cannot pair on its own.
   * Returns null when pairing can't be opened (→503). Absent on a shared relay
   * (→404).
   */
  beginPair?: () => Promise<Record<string, unknown> | null>
  /**
   * Tier-2 APNs push gateway (project-operated standalone relay ONLY). When
   * injected, the relay owns /v1/apns/* (phone-signed device-token register /
   * deregister) and /v1/push/trigger (a Mac's signed, routing-only finish-turn
   * push request) and calls Apple on the phone's behalf with a project-held
   * .p8 — so a user with no Apple key of their own still gets a closed-app
   * banner.
   *
   * Inverse polarity to hostInfo/beginPair and ABSENT by construction on the
   * embedded relay (src/main/index.ts passes none) and on self-host relays:
   * those 404 every gateway path and stay blind forwarders. This is a TYPE-ONLY
   * import, so the implementation (relay/src/apnsGateway.ts) and the .p8 it
   * loads never bundle into Electron main. Enforced by
   * scripts/guard-no-bundled-secrets.cjs + the APNs gateway design §4.
   */
  apnsGateway?: ApnsGateway
}

export interface RelayServerHandle {
  port: number
  roomCount: () => number
  registrationCount: () => number
  close: () => Promise<void>
}

const ROLE_HEADER = 'x-taskwraith-role'
const HANDOFF_HEADER = 'x-taskwraith-handoff'
const AUTHENTICATED_HANDOFF_MODE = 'authenticated'
const SESSION_PATH = /^\/v1\/session\/([A-Za-z0-9._-]+)$/

function rawDataToBuffer(data: RawData): Buffer {
  if (typeof data === 'string') return Buffer.from(data, 'utf8')
  if (Buffer.isBuffer(data)) return data
  if (Array.isArray(data)) return Buffer.concat(data)
  return Buffer.from(data)
}

function evictWithGrace(ws: WebSocket, code: number, reason: string): void {
  ws.close(code, reason)
  const evict = setTimeout(() => ws.terminate(), 2_000)
  evict.unref?.()
  ws.once('close', () => clearTimeout(evict))
}

function clearPendingCandidates(room: Room, code = 4008, reason = 'host disconnected'): void {
  if (!room.pendingIphones || room.pendingIphones.size === 0) return
  for (const cand of room.pendingIphones.values()) {
    clearTimeout(cand.timer)
    if (cand.ws.readyState === WebSocket.OPEN || cand.ws.readyState === WebSocket.CONNECTING) {
      evictWithGrace(cand.ws, code, reason)
    }
  }
  room.pendingIphones.clear()
}

export function createRelayServer(options: RelayOptions = {}): Promise<RelayServerHandle> {
  // Host v2 snapshot frames and large workspace/thread inventories (500+
  // threads, base64-encoded ciphertext) routinely exceed 1 MiB; 16 MiB keeps
  // legitimate snapshots well clear of ws's 1009 connection-kill threshold.
  const maxFrameBytes = options.maxFrameBytes ?? 16 * 1024 * 1024
  const idleTtlMs = options.idleTtlMs ?? 5 * 60 * 1000
  const heartbeatMs = options.heartbeatMs ?? 30_000
  // Resource-exhaustion bounds (security review): an attacker that opens many
  // sockets on unique session ids — kept alive by ws auto-pong — would
  // otherwise grow `rooms` without limit. Cap total rooms + per-IP sockets.
  const maxRooms = options.maxRooms ?? 4096
  const maxConnectionsPerIp = options.maxConnectionsPerIp ?? 64
  const maxPendingCandidates = Math.max(1, options.maxPendingCandidates ?? 4)
  // Shorter than the phone's 5s LAN dial timeout so a stalled candidate is
  // reaped before the phone advances to the next candidate door.
  const handoffTimeoutMs = Math.max(50, options.handoffTimeoutMs ?? 4_000)
  const rooms = new Map<string, Room>()
  const connectionsPerIp = new Map<string, number>()
  const resolveDirectory = createResolveDirectory(options.resolve)

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    if ((req.url || '').startsWith('/v1/resolve')) {
      resolveDirectory.handle(req, res)
      return
    }
    if ((req.url || '').split('?')[0] === '/v1/hostinfo') {
      // Read-only discovery advertisement (see RelayOptions.hostInfo). GET/HEAD
      // only; 404 when no provider is configured or it advertises nothing.
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405
        res.end('method not allowed')
        return
      }
      const info = options.hostInfo?.() ?? null
      if (!info) {
        res.statusCode = 404
        res.end('not found')
        return
      }
      res.statusCode = 200
      res.setHeader('content-type', 'application/json')
      res.setHeader('cache-control', 'no-store')
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(info))
      return
    }
    if ((req.url || '').split('?')[0] === '/v1/beginpair') {
      // On-demand pairing trigger (see RelayOptions.beginPair). POST only; 404
      // when unsupported, 503 when a window couldn't be opened. No request body
      // is needed — the SAS confirm on the target host is the real gate.
      if (req.method !== 'POST') {
        res.statusCode = 405
        res.end('method not allowed')
        return
      }
      const beginPair = options.beginPair
      if (!beginPair) {
        res.statusCode = 404
        res.end('not found')
        return
      }
      req.resume() // drain+discard any body so the socket frees
      beginPair()
        .then((info) => {
          if (!info) {
            res.statusCode = 503
            res.end('pairing unavailable')
            return
          }
          res.statusCode = 200
          res.setHeader('content-type', 'application/json')
          res.setHeader('cache-control', 'no-store')
          res.end(JSON.stringify(info))
        })
        .catch(() => {
          res.statusCode = 503
          res.end('pairing failed')
        })
      return
    }
    if (options.apnsGateway && options.apnsGateway.handle(req, res)) {
      // Tier-2 gateway owned this path (apns register/deregister, push trigger).
      // Absent on the embedded + self-host relay → falls through to the 404.
      return
    }
    res.statusCode = 404
    res.end('not found')
  })

  const wss = new WebSocketServer({ server: http, maxPayload: maxFrameBytes })

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const remoteIp =
      (req.socket && req.socket.remoteAddress) || String(req.headers['x-forwarded-for'] || '?')
    const ipCount = connectionsPerIp.get(remoteIp) ?? 0
    if (ipCount >= maxConnectionsPerIp) {
      ws.close(4004, 'too many connections')
      return
    }
    connectionsPerIp.set(remoteIp, ipCount + 1)
    let releasedIpSlot = false
    const releaseIpSlot = (): void => {
      if (releasedIpSlot) return
      releasedIpSlot = true
      const remaining = (connectionsPerIp.get(remoteIp) ?? 1) - 1
      if (remaining <= 0) connectionsPerIp.delete(remoteIp)
      else connectionsPerIp.set(remoteIp, remaining)
    }
    ws.on('close', releaseIpSlot)
    ws.on('error', releaseIpSlot)

    const path = (req.url || '').split('?')[0]
    if (path === '/v1/resolve') {
      let handled = false
      const timer = setTimeout(() => {
        if (!handled && ws.readyState === WebSocket.OPEN) ws.close(4005, 'resolve timeout')
      }, 10_000)
      timer.unref?.()
      ws.once('message', (data: RawData) => {
        handled = true
        clearTimeout(timer)
        let body: unknown
        try {
          body = JSON.parse(data.toString())
        } catch {
          body = null
        }
        const result = resolveDirectory.resolveJson(body)
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ ...(result.body as Record<string, unknown>), status: result.status }))
          ws.close(result.status === 200 ? 1000 : 4000, 'resolve complete')
        }
      })
      ws.on('close', () => clearTimeout(timer))
      ws.on('error', () => clearTimeout(timer))
      return
    }
    const match = SESSION_PATH.exec(path)
    const role = String(req.headers[ROLE_HEADER] || '') as Role
    if (!match || (role !== 'mac' && role !== 'iphone')) {
      ws.close(4001, 'bad session or role')
      return
    }
    const sessionId = match[1]
    let room = rooms.get(sessionId)
    if (!room) {
      if (rooms.size >= maxRooms) {
        ws.close(4003, 'relay at capacity')
        return
      }
      room = { lastActivity: Date.now() }
      rooms.set(sessionId, room)
    }
    const wantsAuthenticatedHandoff =
      role === 'mac' && req.headers[HANDOFF_HEADER] === AUTHENTICATED_HANDOFF_MODE
    const incumbent = room[role]
    let pendingCandidate: PendingCandidate | null = null

    if (
      role === 'iphone' &&
      room.authenticatedHandoff &&
      incumbent &&
      incumbent.readyState === WebSocket.OPEN
    ) {
      // Authenticated handoff: keep the live incumbent iPhone seat untouched
      // while the newcomer completes E2EE authentication through the Mac.
      if (!room.pendingIphones) room.pendingIphones = new Map()
      while (room.pendingIphones.size >= maxPendingCandidates) {
        const oldest = room.pendingIphones.values().next().value
        if (!oldest) break
        clearTimeout(oldest.timer)
        room.pendingIphones.delete(oldest.id)
        evictWithGrace(oldest.ws, 4008, 'superseded pending candidate')
        if (room.mac && room.mac.readyState === WebSocket.OPEN) {
          room.mac.send(JSON.stringify({ t: 'relay.candidateClosed', candidateId: oldest.id }))
        }
      }
      const candidateId = randomUUID()
      const timer = setTimeout(() => {
        const r = rooms.get(sessionId)
        const cand = r?.pendingIphones?.get(candidateId)
        if (!r || !cand || cand.promoted) return
        r.pendingIphones?.delete(candidateId)
        evictWithGrace(ws, 4008, 'handoff timeout')
        if (r.mac && r.mac.readyState === WebSocket.OPEN) {
          r.mac.send(JSON.stringify({ t: 'relay.candidateClosed', candidateId }))
        }
      }, handoffTimeoutMs)
      timer.unref?.()
      pendingCandidate = { id: candidateId, ws, timer, promoted: false }
      room.pendingIphones.set(candidateId, pendingCandidate)
    } else {
      if (incumbent) {
        // Legacy / Mac takeover: evict incumbent before seating newcomer.
        evictWithGrace(incumbent, 4006, 'replaced by a newer connection')
      }
      if (role === 'mac') {
        clearPendingCandidates(room, 4008, 'host replaced')
        if (incumbent && room.iphone) {
          // A new Mac socket brings a fresh unestablished E2eeSession; drop the
          // phone's old socket so it re-handshakes instead of sending under dead keys.
          evictWithGrace(room.iphone, 4008, 'host replaced')
          room.iphone = undefined
        }
        room.authenticatedHandoff = wantsAuthenticatedHandoff
      }
      room[role] = ws
    }
    const peerRole: Role = role === 'mac' ? 'iphone' : 'mac'

    ws.on('message', (data: RawData) => {
      const r = rooms.get(sessionId)
      if (!r) return
      if (pendingCandidate && !pendingCandidate.promoted) {
        if (r.pendingIphones?.get(pendingCandidate.id)?.ws !== ws) return
        r.lastActivity = Date.now()
        let parsed: unknown
        try {
          parsed = JSON.parse(rawDataToBuffer(data).toString('utf8'))
        } catch {
          evictWithGrace(ws, 4008, 'bad candidate frame')
          return
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          evictWithGrace(ws, 4008, 'bad candidate frame')
          return
        }
        if (r.mac && r.mac.readyState === WebSocket.OPEN) {
          r.mac.send(
            JSON.stringify({
              t: 'relay.candidateFrame',
              candidateId: pendingCandidate.id,
              frame: parsed
            })
          )
        }
        return
      }
      // Only the current seat-holder forwards — an evicted incumbent may
      // linger up to its terminate grace, but its frames are dead.
      if (r[role] !== ws) return
      r.lastActivity = Date.now()
      if (role === 'mac' && r.authenticatedHandoff) {
        const raw = rawDataToBuffer(data)
        if (raw.includes('"relay.')) {
          let control: Record<string, unknown> | null = null
          try {
            const parsed = JSON.parse(raw.toString('utf8')) as unknown
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              const obj = parsed as Record<string, unknown>
              if (typeof obj.t === 'string' && obj.t.startsWith('relay.')) {
                control = obj
              }
            }
          } catch {
            control = null
          }
          if (control) {
            const candidateId = typeof control.candidateId === 'string' ? control.candidateId : null
            if (!candidateId) return
            const cand = r.pendingIphones?.get(candidateId)
            if (control.t === 'relay.candidateSend') {
              if (cand && cand.ws.readyState === WebSocket.OPEN && control.frame !== undefined) {
                cand.ws.send(JSON.stringify(control.frame))
              }
              return
            }
            if (control.t === 'relay.promoteCandidate') {
              if (!cand || cand.ws.readyState !== WebSocket.OPEN) {
                ws.send(JSON.stringify({ t: 'relay.candidatePromoteRejected', candidateId }))
                return
              }
              clearTimeout(cand.timer)
              r.pendingIphones?.delete(candidateId)
              cand.promoted = true
              const prior = r.iphone
              r.iphone = cand.ws
              if (prior && prior !== cand.ws) {
                evictWithGrace(prior, 4006, 'replaced by authenticated connection')
              }
              ws.send(JSON.stringify({ t: 'relay.candidatePromoted', candidateId }))
              return
            }
            if (control.t === 'relay.rejectCandidate') {
              if (cand) {
                clearTimeout(cand.timer)
                r.pendingIphones?.delete(candidateId)
                evictWithGrace(cand.ws, 4008, 'candidate rejected')
              }
              return
            }
            return
          }
        }
      }
      const peer = r[peerRole]
      if (peer && peer.readyState === WebSocket.OPEN) {
        // Forward bytes verbatim — the relay never parses or decrypts.
        peer.send(data)
      }
    })

    // WS-level heartbeat, two jobs:
    //   1. Keep a LIVE-but-quiet socket (parked Mac listener) counted as
    //      room activity so the idle sweeper doesn't reap it.
    //   2. Reap THIS socket if it stops ponging. The room-level sweep can't
    //      do that: lastActivity is room-wide, so a live peer's pongs kept
    //      a dead socket's room fresh forever. A phone killed behind a
    //      proxy (tailscale serve) never FINs — without per-socket
    //      liveness its seat stayed occupied indefinitely.
    let alive = true
    const heartbeat = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return
      if (!alive) {
        ws.terminate() // fires 'close' → cleanup frees the seat
        return
      }
      alive = false
      ws.ping()
    }, heartbeatMs)
    heartbeat.unref?.()
    ws.on('pong', () => {
      alive = true
      const r = rooms.get(sessionId)
      if (r) r.lastActivity = Date.now()
    })

    const cleanup = (): void => {
      clearInterval(heartbeat)
      releaseIpSlot()
      const r = rooms.get(sessionId)
      if (!r) return
      if (pendingCandidate && !pendingCandidate.promoted) {
        clearTimeout(pendingCandidate.timer)
        if (r.pendingIphones?.get(pendingCandidate.id)?.ws === ws) {
          r.pendingIphones.delete(pendingCandidate.id)
          if (r.mac && r.mac.readyState === WebSocket.OPEN) {
            r.mac.send(
              JSON.stringify({ t: 'relay.candidateClosed', candidateId: pendingCandidate.id })
            )
          }
        }
      }
      if (r[role] === ws) {
        r[role] = undefined
        if (role === 'mac') {
          r.authenticatedHandoff = false
          clearPendingCandidates(r, 4008, 'host disconnected')
          if (r.iphone) {
            evictWithGrace(r.iphone, 4008, 'host disconnected')
            r.iphone = undefined
          }
        }
      }
      const hasPending = (r.pendingIphones?.size ?? 0) > 0
      if (!r.mac && !r.iphone && !hasPending) rooms.delete(sessionId)
    }
    ws.on('close', cleanup)
    ws.on('error', cleanup)
  })

  const sweeper = setInterval(() => {
    const now = Date.now()
    for (const [id, room] of rooms) {
      if (now - room.lastActivity > idleTtlMs) {
        room.mac?.close(4003, 'idle')
        room.iphone?.close(4003, 'idle')
        clearPendingCandidates(room, 4003, 'idle')
        rooms.delete(id)
      }
    }
  }, Math.max(1000, Math.floor(idleTtlMs / 4)))
  sweeper.unref?.()

  return new Promise<RelayServerHandle>((resolve, reject) => {
    // Surface bind failures (EADDRINUSE etc.) as a rejection instead of an
    // uncaught 'error' event — the embedded-relay path in Electron main
    // catches this and disables pairing with a clear log line.
    const releaseOwnedTimers = (): void => {
      clearInterval(sweeper)
      // Without a handle the caller can never close() us, so release the
      // owned resolve-directory sweep timer here (a no-op for borrowed state).
      resolveDirectory.close()
    }
    http.once('error', (err) => {
      releaseOwnedTimers()
      reject(err)
    })
    try {
      http.listen(options.port ?? 0, options.host, () => {
        const addr = http.address()
        const port = typeof addr === 'object' && addr ? addr.port : 0
        resolve({
          port,
          roomCount: () => rooms.size,
          registrationCount: () => resolveDirectory.registrationCount(),
          close: () =>
            new Promise<void>((res) => {
              clearInterval(sweeper)
              resolveDirectory.close()
              void options.apnsGateway?.close()
              for (const room of rooms.values()) {
                room.mac?.terminate()
                room.iphone?.terminate()
                if (room.pendingIphones) {
                  for (const cand of room.pendingIphones.values()) {
                    clearTimeout(cand.timer)
                    cand.ws.terminate()
                  }
                  room.pendingIphones.clear()
                }
              }
              rooms.clear()
              wss.close(() => http.close(() => res()))
            })
        })
      })
    } catch (error) {
      // listen() validates synchronously (bad port/host): same owned-timer
      // release as the async bind-failure path, then reject with the error.
      releaseOwnedTimers()
      reject(error)
    }
  })
}

// Standalone runs live in ./cli.ts (`npx tsx relay/src/cli.ts`). The old
// `require.main === module` auto-start was removed deliberately: this module
// is now ALSO imported by Electron main (the embedded relay), where the
// bundled top-level `module` IS `require.main` — the guard would have
// auto-bound a rogue relay on every app launch, gate or no gate.
