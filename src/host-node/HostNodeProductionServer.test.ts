import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  IN_PROCESS_DESKTOP_HOST_ID,
  ProfileWriterLivePeerError,
  readHostProfileWriterFence,
  writeHostProfileWriterFence
} from '../host-runtime/HostProfileWriterFence'
import {
  HOST_LIFETIME_STOP_DEADLINE_MARGIN_MS,
  HOST_LIFETIME_STOP_DEADLINE_MS,
  HOST_PERF_SNAPSHOT_PATH_ENV,
  HostNodeProductionServer,
  recoverHostNodeQueuedStarts
} from './HostNodeProductionServer'
import {
  HOST_NODE_DOMAIN_SHUTDOWN_TIMEOUT_MS,
  TASKWRAITH_HOST_QUEUED_START_ENV,
  type HostNodeDomainPortsOptions
} from './HostNodeDomainPorts'
import { HOST_LOCAL_SERVER_SHUTDOWN_DRAIN_TIMEOUT_MS } from '../host-runtime/HostLocalServer'
import {
  THREAD_CATALOGUE_CLOSE_TIMEOUT_MS,
  THREAD_CATALOGUE_RESTART_BACKOFF_CAP_MS,
  THREAD_CATALOGUE_TERMINATE_TIMEOUT_MS
} from '../host-shared/thread-catalogue/ThreadCatalogueClient'
import { THREAD_CATALOGUE_SOURCE_DRAIN_TIMEOUT_MS } from '../host-shared/thread-catalogue/ThreadCatalogueSourcePublisher'
import type { HostStandaloneCompositionInput } from '../host-runtime/HostStandaloneComposition'
import { HostNodeInteractionRegistry } from './HostNodeInteractionRegistry'
import { ThreadCatalogueHostRunWindow } from './ThreadCatalogueHostRunWindow'
import {
  HOST_NODE_QUEUED_START_EXECUTION_CLAIM_FILENAME,
  type HostNodeQueuedStartExecutionClaimStore
} from './HostNodeQueuedStartExecutionClaimStore'
import { HostPermissionConsentAuthority } from '../host-runtime/HostPermissionConsent'
import {
  HOST_LAST_LEASE_GRACE_MS,
  HOST_LEASE_BUSY_CAP_MS,
  HOST_LEASE_DEFAULT_TIMING,
  HOST_LEASE_DISABLED_ENV,
  HOST_LEASE_TIMING_ENV,
  HOST_LEASE_TTL_MS,
  HOST_PERSIST_ENV,
  HostLeaseRegistry,
  type HostLeaseRegistryPorts
} from '../host-runtime/HostLeaseRegistry'
import type {
  HostRegistryCheckResult,
  HostRegistryEntryInput,
  HostRegistryEntryRefresh,
  HostRegistryPublisherPort
} from '../host-runtime/HostRegistryPort'

const profiles: string[] = []

function profile(): string {
  const path = mkdtempSync(join(tmpdir(), 'host-node-writer-fence-'))
  profiles.push(path)
  return path
}

afterEach(() => {
  while (profiles.length > 0) rmSync(profiles.pop()!, { recursive: true, force: true })
})

/**
 * A lease clock the test steps by hand: `advance(registry, ms)` moves the
 * monotonic and wall clocks together one tick at a time, so every tick is an
 * awake tick and nothing runs on a real timer.
 */
function steppedLeaseClock() {
  let monoNs = 0n
  const ports: HostLeaseRegistryPorts = {
    monotonicNowNs: () => monoNs,
    wallNowMs: () => Number(monoNs / 1_000_000n),
    schedule: () => () => {}
  }
  return {
    ports,
    advance(registry: HostLeaseRegistry, ms: number) {
      const tickMs = registry.timing.tickMs
      for (let elapsed = 0; elapsed < ms; elapsed += tickMs) {
        monoNs += BigInt(tickMs) * 1_000_000n
        registry.tick()
      }
    }
  }
}

function leasesOf(h: { listenerInput(): Record<string, unknown> | undefined }): HostLeaseRegistry {
  const leases = h.listenerInput()?.leases
  if (!(leases instanceof HostLeaseRegistry)) throw new Error('listener received no lease registry')
  return leases
}

function harness(
  overrides: Record<string, unknown> = {},
  harnessOptions: { compositionBootEpoch?: string } = {}
) {
  const order: string[] = []
  let eventPublish: (() => void) | null = null
  let authenticatedShutdown: (() => Promise<void> | void) | undefined
  let capabilityOffer: readonly string[] = []
  let projectionDirty: (() => void) | null = null
  let interactionTimeoutMs: number | undefined
  let domainProfilePath: string | undefined
  let domainPermissionConsentAuthority: unknown
  let listenerPayloadVersion: string | undefined
  let listenerInput: Record<string, unknown> | undefined
  let composedGitReadProvider:
    | ((context: unknown, request: unknown) => Promise<unknown> | unknown)
    | undefined
  let composedPerf: unknown
  let domainWorkSpanRecorder: unknown
  let composedResolveReceiptSpanChatId: unknown
  let domainHostQueuedStartEnabled: HostNodeDomainPortsOptions['hostQueuedStartEnabled']
  let domainExecutionClaimStore: HostNodeDomainPortsOptions['executionClaimStore']
  let domainQueuedStartOnStarting: HostNodeDomainPortsOptions['queuedStartOnStarting']
  let domainQueuedStartOnStarted: HostNodeDomainPortsOptions['queuedStartOnStarted']
  let domainQueuedStartOnDispatchSettled: HostNodeDomainPortsOptions['queuedStartOnDispatchSettled']
  let compositionQueuedStartRecovery: HostStandaloneCompositionInput['queuedStartRecovery']
  let compositionQueuedStartClaimCompaction: HostStandaloneCompositionInput['queuedStartClaimCompaction']
  let compositionQueuedComposerSend: HostStandaloneCompositionInput['queuedComposerSend']
  let compositionQueuedStartStartingBind: HostStandaloneCompositionInput['queuedStartStartingBind']
  let compositionQueuedStartStartedBind: HostStandaloneCompositionInput['queuedStartStartedBind']
  let compositionQueuedStartDispatchSettledBind: HostStandaloneCompositionInput['queuedStartDispatchSettledBind']
  const lease = {
    path: '/profile',
    assertHeld: vi.fn(() => order.push('lease.assert')),
    release: vi.fn(() => {
      order.push('lease.release')
      return true
    })
  }
  const listener = {
    socketPath: '/tmp/twh2-501-test/taskwraith-host-v2.sock',
    discoveryPath: '/profile/taskwraith-host-v2.json',
    startedAt: '2026-09-23T00:00:00.000Z',
    start: vi.fn(async () => {
      order.push('listener.start')
      // HostLocalServer starts the lease clock once it is listening.
      ;(listenerInput?.leases as HostLeaseRegistry | undefined)?.start()
    }),
    stop: vi.fn(async () => {
      order.push('listener.stop')
      ;(listenerInput?.leases as HostLeaseRegistry | undefined)?.stop()
    })
  }
  const composition = {
    authority: {},
    session: {},
    // Mirrors the real HostStandaloneCompositionPerf surface. The production
    // server reads perf.identity to thread the boot epoch to the listener, so
    // a mock without it would not just fail — it would fail everywhere at
    // once and hide which behaviour actually broke.
    perf: {
      snapshot: vi.fn(() => ({})),
      spans: {},
      snapshotFile: null,
      identity: {
        process: 'host' as const,
        instanceId: 'host',
        generation: 0,
        pid: process.pid,
        ...(harnessOptions.compositionBootEpoch === undefined
          ? {}
          : { bootEpoch: harnessOptions.compositionBootEpoch })
      }
    },
    recoverQueuedStarts: vi.fn(async () => {
      order.push('queued.recovery')
      await compositionQueuedStartRecovery?.([])
      if (compositionQueuedStartClaimCompaction) {
        order.push('queued.compaction')
        await compositionQueuedStartClaimCompaction(new Set())
      }
    }),
    startProjectionReconciliation: vi.fn(async () => order.push('reconcile.start')),
    reconcileProjection: vi.fn(async () => order.push('reconcile.now')),
    subscribeDeltas: vi.fn(() => () => {}),
    shutdown: vi.fn(async () => {
      order.push('composition.shutdown')
    })
  }
  const domain = {
    setupExecutor: { execute: vi.fn() },
    snapshotDonor: vi.fn(() => ({})),
    evaluateAuthority: vi.fn(() => ({ decision: 'deny', reason: 'test' })),
    executeCommand: vi.fn(),
    acknowledgeQueuedComposerSend: vi.fn(async () => ({
      status: 'succeeded' as const,
      resultSummary: 'run_queued'
    })),
    providerStatuses: vi.fn(async () => []),
    providerOffers: vi.fn(),
    providerAuthFlows: vi.fn(async () => []),
    providerAuthStatus: vi.fn(),
    threadHistory: vi.fn(),
    historySince: vi.fn(),
    supportsWorkspaceGit: false,
    supportsEnsembleSeatControl: false,
    gitRead: vi.fn(),
    registry: {
      supportsApprovals: false,
      supportsQuestions: false,
      providerIds: [],
      getOffers: vi.fn(() => undefined),
      refreshOffers: vi.fn(async () => undefined)
    },
    interactions: new HostNodeInteractionRegistry(),
    runAdmissionOccupancy: vi.fn(() => ({ inflight: 0, queued: 0 })),
    shutdown: vi.fn(async () => {
      order.push('domain.shutdown')
    })
  }
  const signalListeners = new Map<string, () => void>()
  // What the CLI's Host would do to its process; here only recorded.
  const ended: number[] = []
  const server = new HostNodeProductionServer({
    profilePath: '/profile',
    mode: 'production',
    payloadVersion: `sha256:${'d'.repeat(64)}`,
    createThreadCatalogue: () =>
      ({
        ready: Promise.resolve(),
        query: async (q: { method: string }) =>
          q.method === 'changes'
            ? { reset: false, changes: [], position: { incarnation: 'test', sequence: 0 } }
            : q.method === 'list'
              ? { entries: [], next: null, coverage: 'complete', repairPending: [] }
              : true,
        dispose: async () => undefined
      }) as never,
    domainOptions: {} as never,
    signalTarget: {
      once: (signal, listener_) => {
        signalListeners.set(signal, listener_)
      },
      removeListener: (signal) => signalListeners.delete(signal)
    },
    endProcess: (code) => void ended.push(code),
    acquireLease: () => {
      order.push('lease.acquire')
      return lease
    },
    resolveIdentity: () => {
      order.push('identity')
      return { installId: 'a'.repeat(48), hostId: 'host', hostVersion: '1.0' }
    },
    createStore: () => {
      order.push('store')
      return {} as never
    },
    createDomain: (input) => {
      order.push('domain')
      domainProfilePath = input.profilePath
      domainPermissionConsentAuthority = input.permissionConsentAuthority
      eventPublish = () => input.events.publish({} as never, {} as never)
      projectionDirty = input.onProjectionDirty ?? null
      interactionTimeoutMs = input.interactionTimeoutMs
      domainWorkSpanRecorder = input.workSpanRecorder
      domainHostQueuedStartEnabled = input.hostQueuedStartEnabled
      domainExecutionClaimStore = input.executionClaimStore
      domainQueuedStartOnStarting = input.queuedStartOnStarting
      domainQueuedStartOnStarted = input.queuedStartOnStarted
      domainQueuedStartOnDispatchSettled = input.queuedStartOnDispatchSettled
      return domain as never
    },
    createComposition: (input) => {
      order.push('composition')
      capabilityOffer = input.hostCapabilityOffer
      composedGitReadProvider = input.gitReadProvider as typeof composedGitReadProvider
      composedPerf = input.perf
      composedResolveReceiptSpanChatId = input.resolveReceiptSpanChatId
      compositionQueuedStartRecovery = input.queuedStartRecovery
      compositionQueuedStartClaimCompaction = input.queuedStartClaimCompaction
      compositionQueuedComposerSend = input.queuedComposerSend
      compositionQueuedStartStartingBind = input.queuedStartStartingBind
      compositionQueuedStartStartedBind = input.queuedStartStartedBind
      compositionQueuedStartDispatchSettledBind = input.queuedStartDispatchSettledBind
      return composition as never
    },
    createListener: (input) => {
      order.push('listener')
      authenticatedShutdown = input.onAuthenticatedShutdown
      listenerPayloadVersion = input.payloadVersion
      listenerInput = input as unknown as Record<string, unknown>
      return listener
    },
    ...overrides
  })
  return {
    server,
    order,
    lease,
    listener,
    composition,
    domain,
    signalListeners,
    ended: () => [...ended],
    capabilityOffer: () => capabilityOffer,
    gitReadProvider: () => composedGitReadProvider,
    compositionPerf: () => composedPerf,
    domainWorkSpanRecorder: () => domainWorkSpanRecorder,
    composedResolveReceiptSpanChatId: () => composedResolveReceiptSpanChatId,
    domainProfilePath: () => domainProfilePath,
    domainPermissionConsentAuthority: () => domainPermissionConsentAuthority,
    listenerPayloadVersion: () => listenerPayloadVersion,
    listenerInput: () => listenerInput,
    authenticatedShutdown: () => authenticatedShutdown,
    eventPublish: () => eventPublish?.(),
    projectionDirty: () => projectionDirty?.(),
    interactionTimeoutMs: () => interactionTimeoutMs,
    domainHostQueuedStartEnabled: () => domainHostQueuedStartEnabled,
    domainExecutionClaimStore: () => domainExecutionClaimStore,
    domainQueuedStartOnStarting: () => domainQueuedStartOnStarting,
    domainQueuedStartOnStarted: () => domainQueuedStartOnStarted,
    domainQueuedStartOnDispatchSettled: () => domainQueuedStartOnDispatchSettled,
    compositionQueuedStartRecovery: () => compositionQueuedStartRecovery,
    compositionQueuedStartClaimCompaction: () => compositionQueuedStartClaimCompaction,
    compositionQueuedComposerSend: () => compositionQueuedComposerSend,
    compositionQueuedStartStartingBind: () => compositionQueuedStartStartingBind,
    compositionQueuedStartStartedBind: () => compositionQueuedStartStartedBind,
    compositionQueuedStartDispatchSettledBind: () => compositionQueuedStartDispatchSettledBind
  }
}

describe('HostNodeProductionServer', () => {
  it('keeps Full Access capability off unless an ephemeral authority is explicitly composed', async () => {
    const absent = harness()
    await absent.server.start()
    expect(absent.domainPermissionConsentAuthority()).toBeUndefined()
    await absent.server.stop()

    const authority = new HostPermissionConsentAuthority(Buffer.alloc(32, 7))
    const dispose = vi.spyOn(authority, 'dispose')
    const present = harness({ createPermissionConsentAuthority: () => authority })
    await present.server.start()
    expect(present.domainPermissionConsentAuthority()).toBe(authority)
    await present.server.stop()
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('constructs lease-first, then reconciles before starting the authenticated listener, and cleans in exact order', async () => {
    const h = harness()
    await h.server.start()
    expect(h.listenerPayloadVersion()).toBe(`sha256:${'d'.repeat(64)}`)
    expect(h.order).toEqual([
      'lease.acquire',
      'lease.assert',
      'identity',
      'store',
      'domain',
      'composition',
      'queued.recovery',
      'reconcile.start',
      'listener',
      'listener.start'
    ])
    await h.server.stop()
    expect(h.order.slice(-4)).toEqual([
      'listener.stop',
      'domain.shutdown',
      'composition.shutdown',
      'lease.release'
    ])
    await expect(h.server.stop()).resolves.toBeUndefined()
  })

  it('opens the listener while dynamic catalogs load and reconciles refreshed offers', async () => {
    const h = harness()
    let releaseOllama = () => {}
    const pendingOllama = new Promise<void>((resolve) => {
      releaseOllama = resolve
    })
    const refreshOffers = vi.fn(async (providerId: string) => {
      if (providerId === 'antigravity') throw new Error('discovery failed')
      await pendingOllama
      return { providerId, models: [], postures: [], offerRevision: 'live' }
    })
    const registry = h.domain.registry as unknown as {
      providerIds: readonly string[]
      refreshOffers: (providerId: string) => Promise<unknown>
    }
    registry.providerIds = ['ollama', 'antigravity']
    registry.refreshOffers = refreshOffers

    try {
      await h.server.start()
      expect(h.server.phase).toBe('running')
      expect(h.listener.start).toHaveBeenCalledOnce()
      expect(refreshOffers).toHaveBeenCalledWith('ollama')
      expect(refreshOffers).toHaveBeenCalledWith('antigravity')
      expect(h.composition.reconcileProjection).not.toHaveBeenCalled()

      releaseOllama()
      await vi.waitFor(() => expect(h.composition.reconcileProjection).toHaveBeenCalledOnce())
    } finally {
      releaseOllama()
      await h.server.stop()
    }
  })

  it('injects the canonical lease path into the domain over caller-supplied options', async () => {
    const h = harness({
      domainOptions: { profilePath: '/caller-controlled' } as never
    })
    await h.server.start()
    expect(h.domainProfilePath()).toBe('/profile')
    await h.server.stop()
  })

  it('offers lifecycle only from production and routes authenticated shutdown through full cleanup', async () => {
    const h = harness()
    await h.server.start()
    expect(h.capabilityOffer()).toContain('host-lifecycle')
    const shutdown = h.authenticatedShutdown()
    expect(shutdown).toBeTypeOf('function')
    await shutdown?.()
    await h.server.waitForShutdown()
    expect(h.server.phase).toBe('stopped')
    expect(h.order.slice(-4)).toEqual([
      'listener.stop',
      'domain.shutdown',
      'composition.shutdown',
      'lease.release'
    ])
    // A clean stop leaves the process to exit on its own.
    expect(h.ended()).toEqual([])
  })

  it('derives approvals/questions capability from constructed domain flags', async () => {
    const h = harness()
    await h.server.start()
    expect(h.capabilityOffer()).not.toContain('approvals')
    expect(h.capabilityOffer()).not.toContain('questions')
    await h.server.stop()

    const h2 = harness({
      createDomain: () => {
        return {
          ...h.domain,
          registry: { ...h.domain.registry, supportsApprovals: true, supportsQuestions: true }
        } as never
      }
    })
    await h2.server.start()
    expect(h2.capabilityOffer()).toContain('approvals')
    expect(h2.capabilityOffer()).toContain('questions')
  })

  it('offers workspace-git only from a constructed domain with a Git read service', async () => {
    const unavailable = harness()
    await unavailable.server.start()
    expect(unavailable.capabilityOffer()).not.toContain('workspace-git')
    expect(unavailable.gitReadProvider()).toBeUndefined()
    await unavailable.server.stop()

    const available = harness()
    available.domain.supportsWorkspaceGit = true
    available.domain.gitRead.mockResolvedValue({
      scope: 'status',
      branch: 'main',
      head: 'a'.repeat(40),
      files: [],
      truncated: false
    })
    await available.server.start()
    expect(available.capabilityOffer()).toContain('workspace-git')
    const provider = available.gitReadProvider()
    expect(provider).toBeTypeOf('function')
    const context = {
      actor: { actorId: 'tui-1', clientId: 'tui-1', clientClass: 'tui' as const },
      client: { clientId: 'tui-1', clientClass: 'tui' as const, clientVersion: '1.0.0' }
    }
    await expect(
      provider?.(context, { workspaceId: 'workspace-1', scope: 'status' })
    ).resolves.toMatchObject({ scope: 'status' })
    expect(available.domain.gitRead).toHaveBeenCalledWith(context, {
      workspaceId: 'workspace-1',
      scope: 'status'
    })
    await available.server.stop()
  })

  it('offers ensemble only when the constructed domain serves seat control', async () => {
    const unavailable = harness()
    await unavailable.server.start()
    expect(unavailable.capabilityOffer()).not.toContain('ensemble')
    await unavailable.server.stop()

    const available = harness()
    available.domain.supportsEnsembleSeatControl = true
    await available.server.start()
    expect(available.capabilityOffer()).toContain('ensemble')
    await available.server.stop()
  })

  it('fails a second profile owner before identity/store/domain creation', async () => {
    const h = harness({
      acquireLease: () => {
        throw new Error('profile busy')
      }
    })
    await expect(h.server.start()).rejects.toThrow('profile busy')
    expect(h.order).toEqual([])
  })

  it('cleans and releases after listener start failure, but retains the lease after unproven cleanup', async () => {
    const failing = harness()
    failing.listener.start.mockRejectedValueOnce(new Error('listen failed'))
    await expect(failing.server.start()).rejects.toThrow('listen failed')
    expect(failing.lease.release).toHaveBeenCalledOnce()
    // Cleaned up: the process can exit on its own.
    expect(failing.ended()).toEqual([])

    const unsafe = harness()
    unsafe.listener.start.mockRejectedValueOnce(new Error('listen failed'))
    unsafe.listener.stop.mockRejectedValueOnce(new Error('stop failed'))
    await expect(unsafe.server.start()).rejects.toThrow('listener cleanup failed')
    expect(unsafe.domain.shutdown).toHaveBeenCalledOnce()
    expect(unsafe.composition.shutdown).toHaveBeenCalledOnce()
    expect(unsafe.lease.release).not.toHaveBeenCalled()
    // Nothing retries a start: what the cleanup left must not hold the process up.
    expect(unsafe.ended()).toEqual([1])
  })

  it('handles SIGTERM, has no parent-death behaviour, and exits by lease lapse only after grace', async () => {
    const clock = steppedLeaseClock()
    const h = harness({ environment: {}, leasePorts: clock.ports })
    await h.server.start()
    expect(h.signalListeners.has('SIGTERM')).toBe(true)
    expect(h.signalListeners.has('SIGINT')).toBe(true)
    expect(h.signalListeners.has('SIGHUP')).toBe(false)
    // Nothing parent-shaped: besides signals and the authenticated shutdown,
    // the only lifetime input is the lease registry handed to the listener.
    const leases = leasesOf(h)
    expect(leases.summary()).toMatchObject({ phase: 'grace', holders: 0, persist: false })
    clock.advance(leases, HOST_LAST_LEASE_GRACE_MS - HOST_LEASE_DEFAULT_TIMING.tickMs)
    expect(h.server.phase).toBe('running')
    h.eventPublish()
    h.eventPublish()
    await new Promise<void>((resolve) => queueMicrotask(() => resolve()))
    expect(h.composition.reconcileProjection).toHaveBeenCalledTimes(1)
    h.signalListeners.get('SIGTERM')?.()
    await h.server.waitForShutdown()
    expect(h.server.phase).toBe('stopped')
  })

  it('awaits asynchronous domain shutdown before releasing the exact profile lease', async () => {
    const h = harness()
    await h.server.start()
    let finish!: () => void
    h.domain.shutdown.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            h.order.push('domain.shutdown.settled')
            resolve()
          }
        })
    )
    const stopping = h.server.stop()
    await vi.waitFor(() => expect(h.domain.shutdown).toHaveBeenCalledOnce())
    expect(h.lease.release).not.toHaveBeenCalled()
    finish()
    await stopping
    expect(h.order.indexOf('domain.shutdown.settled')).toBeLessThan(
      h.order.indexOf('lease.release')
    )
  })

  it('builds domain resources only after lease/identity/store and disposes after runtime before release', async () => {
    const h = harness({
      domainOptions: undefined,
      createDomainResources: async () => {
        h.order.push('resources')
        return {
          domainOptions: {} as never,
          dispose: () => {
            h.order.push('resources.dispose')
            return true
          }
        }
      }
    })
    await h.server.start()
    expect(h.order.indexOf('resources')).toBeGreaterThan(h.order.indexOf('store'))
    expect(h.order.indexOf('resources')).toBeGreaterThan(h.order.indexOf('identity'))
    await h.server.stop()
    expect(h.order.indexOf('composition.shutdown')).toBeLessThan(
      h.order.indexOf('resources.dispose')
    )
    expect(h.order.indexOf('resources.dispose')).toBeLessThan(h.order.indexOf('lease.release'))
  })

  it('stops during resource assembly without constructing domain/runtime and still disposes/releases', async () => {
    let resolveResources!: (value: { domainOptions: never; dispose: () => boolean }) => void
    const h = harness({
      domainOptions: undefined,
      createDomainResources: () =>
        new Promise((resolve) => {
          resolveResources = resolve
        })
    })
    const starting = h.server.start()
    await vi.waitFor(() => expect(h.order).toContain('store'))
    const stopping = h.server.stop()
    resolveResources({
      domainOptions: {} as never,
      dispose: () => {
        h.order.push('resources.dispose')
        return true
      }
    })
    await starting
    await stopping
    expect(h.order).not.toContain('domain')
    expect(h.order).not.toContain('composition')
    expect(h.order).toContain('resources.dispose')
    expect(h.lease.release).toHaveBeenCalledOnce()
  })

  it('permits a retry after transient listener cleanup failure while retaining the lease', async () => {
    const h = harness()
    await h.server.start()
    h.listener.stop.mockRejectedValueOnce(new Error('transient stop'))
    await expect(h.server.stop()).rejects.toThrow('listener cleanup failed')
    expect(h.lease.release).not.toHaveBeenCalled()
    await expect(h.server.start()).rejects.toThrow('one-shot')
    await expect(h.server.stop()).resolves.toBeUndefined()
    expect(h.lease.release).toHaveBeenCalledOnce()
  })

  it('retains the profile lease until a failed runtime compaction cleanup retries successfully', async () => {
    const h = harness()
    await h.server.start()
    h.composition.shutdown
      .mockRejectedValueOnce(new Error('simulated claim compaction refusal'))
      .mockImplementationOnce(async () => {
        h.order.push('composition.shutdown.retry')
      })

    await expect(h.server.stop()).rejects.toThrow('runtime cleanup failed')
    expect(h.lease.release).not.toHaveBeenCalled()
    expect(h.composition.shutdown).toHaveBeenCalledTimes(1)

    await expect(h.server.stop()).resolves.toBeUndefined()
    expect(h.composition.shutdown).toHaveBeenCalledTimes(2)
    expect(h.order.indexOf('composition.shutdown.retry')).toBeLessThan(
      h.order.indexOf('lease.release')
    )
    expect(h.lease.release).toHaveBeenCalledOnce()
  })

  it('rejects a second start after terminal lifecycle state', async () => {
    const h = harness()
    await h.server.start()
    await h.server.stop()
    await expect(h.server.start()).rejects.toThrow('one-shot')
  })

  it('keeps shutdown pending and restores SIGTERM retry after transient cleanup failure', async () => {
    const h = harness()
    await h.server.start()
    h.listener.stop.mockRejectedValueOnce(new Error('transient stop'))
    const waiting = h.server.waitForShutdown()
    h.signalListeners.get('SIGTERM')?.()
    await vi.waitFor(() => expect(h.listener.stop).toHaveBeenCalledOnce())
    expect(h.lease.release).not.toHaveBeenCalled()
    expect(h.signalListeners.has('SIGTERM')).toBe(true)
    let settled = false
    void waiting.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    h.signalListeners.get('SIGTERM')?.()
    await waiting
    expect(h.lease.release).toHaveBeenCalledOnce()
  })

  it('classifies concurrent stop plus startup resource failure as terminal startup failure', async () => {
    let rejectResources!: (error: Error) => void
    const h = harness({
      domainOptions: undefined,
      createDomainResources: () =>
        new Promise((_, reject) => {
          rejectResources = reject
        })
    })
    const starting = h.server.start()
    await vi.waitFor(() => expect(h.order).toContain('store'))
    const stopping = h.server.stop()
    rejectResources(new Error('resource startup failed'))
    await expect(starting).rejects.toThrow('resource startup failed')
    await expect(stopping).rejects.toThrow('resource startup failed')
    expect(h.server.phase).toBe('failed')
    expect(h.signalListeners.has('SIGTERM')).toBe(false)
  })

  it('disposes a malformed resource result before releasing its lease', async () => {
    const dispose = vi.fn(() => true)
    const h = harness({
      domainOptions: undefined,
      createDomainResources: async () => ({ domainOptions: undefined as never, dispose })
    })
    await expect(h.server.start()).rejects.toThrow('domain resources are unavailable')
    expect(dispose).toHaveBeenCalledOnce()
    expect(h.lease.release).toHaveBeenCalledOnce()
  })

  it('constructs the domain with a finite production interaction timeout', async () => {
    const h = harness()
    await h.server.start()
    // The production server passes a finite timeout to the domain's registry.
    // The default is 5 minutes (300_000 ms); the registry must not be undefined.
    expect(h.interactionTimeoutMs()).toBe(300_000)
    expect(h.server.phase).toBe('running')
    await h.server.stop()
  })

  it('wires onProjectionDirty to the real composition reconciler', async () => {
    const h = harness()
    await h.server.start()
    // The server captures onProjectionDirty from the domain input and wires it
    // to composition.reconcileProjection after the composition exists.
    h.projectionDirty()
    await Promise.resolve()
    expect(h.composition.reconcileProjection).toHaveBeenCalled()
    await h.server.stop()
  })

  it('refuses default acquire when a live in-process Desktop owns the profile', async () => {
    const profilePath = profile()
    writeHostProfileWriterFence(profilePath, {
      state: 'host-owned',
      ownership: {
        hostId: IN_PROCESS_DESKTOP_HOST_ID,
        generation: 0,
        cutoverId: 'legacy-in-process',
        pid: process.pid
      }
    })
    const h = harness({ profilePath, acquireLease: undefined })
    await expect(h.server.start()).rejects.toThrow(ProfileWriterLivePeerError)
    expect(h.order).toEqual([])
  })

  it('writes the durable writer fence after a default production acquire', async () => {
    const profilePath = profile()
    const h = harness({ profilePath, acquireLease: undefined })
    await h.server.start()
    expect(readHostProfileWriterFence(profilePath)).toMatchObject({
      state: 'host-owned',
      ownership: {
        hostId: 'host',
        generation: 0,
        cutoverId: 'host-node-production',
        pid: process.pid
      }
    })
    await h.server.stop()
  })

  it('shares one Host recorder between domain persist and composition receipts', async () => {
    const h = harness()
    await h.server.start()
    const perf = h.compositionPerf() as { instrumentation?: { spans?: unknown } }
    expect(h.domainWorkSpanRecorder()).toBe(perf.instrumentation?.spans)
    const resolve = h.composedResolveReceiptSpanChatId()
    if (typeof resolve !== 'function') {
      throw new Error('resolveReceiptSpanChatId was not wired')
    }
    const pending = h.domain.interactions.register({
      id: 'appr-1',
      kind: 'approval',
      providerId: 'codex',
      runId: 'run-1',
      threadId: 'thread-light',
      title: 'Shell',
      summary: 'run ls',
      createdAt: '2026-09-10T00:00:00.000Z'
    })
    pending.catch(() => undefined)
    expect(resolve({ target: { kind: 'approval', id: 'appr-1' } })).toBe('thread-light')
    expect(resolve({ target: { kind: 'thread', id: 'thread-1' } })).toBeUndefined()
    await h.domain.interactions.shutdown()
    await h.server.stop()
  })

  it('arms the Host perf snapshot file only when the environment names a destination', async () => {
    const instrumentation = expect.objectContaining({
      spans: expect.objectContaining({ record: expect.any(Function) })
    })
    const absent = harness({ environment: {} })
    await absent.server.start()
    expect(absent.compositionPerf()).toEqual({ instrumentation })
    expect(
      (absent.compositionPerf() as { snapshotFile?: unknown } | undefined)?.snapshotFile
    ).toBeUndefined()
    await absent.server.stop()

    const blank = harness({ environment: { [HOST_PERF_SNAPSHOT_PATH_ENV]: '   ' } })
    await blank.server.start()
    expect(blank.compositionPerf()).toEqual({ instrumentation })
    expect(
      (blank.compositionPerf() as { snapshotFile?: unknown } | undefined)?.snapshotFile
    ).toBeUndefined()
    await blank.server.stop()

    const relative = harness({
      environment: { [HOST_PERF_SNAPSHOT_PATH_ENV]: 'perf/host-snapshot.json' }
    })
    await relative.server.start()
    expect(relative.compositionPerf()).toEqual({
      instrumentation,
      snapshotFile: { path: join('/profile', 'perf', 'host-snapshot.json') }
    })
    await relative.server.stop()

    const absolute = harness({
      environment: { [HOST_PERF_SNAPSHOT_PATH_ENV]: join(tmpdir(), 'host-snapshot.json') }
    })
    await absolute.server.start()
    expect(absolute.compositionPerf()).toEqual({
      instrumentation,
      snapshotFile: { path: join(tmpdir(), 'host-snapshot.json') }
    })
    await absolute.server.stop()
  })

  // The perf snapshot writer and the welcome must name the SAME incarnation.
  // If the server minted or forwarded a second value, a collector reading the
  // file and a client reading the welcome would disagree about which Host they
  // are attached to — worse than neither having an epoch, because both look
  // authoritative.
  it('threads the composition boot epoch to the listener, from the same identity the writer stamps', async () => {
    const epoch = 'f'.repeat(64)
    const h = harness({}, { compositionBootEpoch: epoch })
    await h.server.start()
    expect(h.listenerInput()?.bootEpoch).toBe(epoch)
    await h.server.stop()
  })

  it('omits bootEpoch from the listener when the composition minted none', async () => {
    const h = harness()
    await h.server.start()
    // Absent, not undefined: HostLocalServer refuses a present-but-invalid
    // epoch, and an explicitly-undefined key would still read as "supplied"
    // to any future exact-shape assertion on the listener input.
    expect(Object.prototype.hasOwnProperty.call(h.listenerInput() ?? {}, 'bootEpoch')).toBe(false)
    await h.server.stop()
  })

  it('passes one injected-environment queued-start gate to Domain and composition without mutating process.env', async () => {
    const previous = process.env[TASKWRAITH_HOST_QUEUED_START_ENV]
    const runtimePath = realpathSync(profile())
    const on = harness({
      environment: { [TASKWRAITH_HOST_QUEUED_START_ENV]: '1' },
      runtimePath: () => runtimePath
    })
    await on.server.start()
    expect(process.env[TASKWRAITH_HOST_QUEUED_START_ENV]).toBe(previous)
    expect(on.domainHostQueuedStartEnabled()).toBe(true)
    expect(on.domainExecutionClaimStore()?.path).toBe(
      join(runtimePath, HOST_NODE_QUEUED_START_EXECUTION_CLAIM_FILENAME)
    )
    expect(on.domainExecutionClaimStore()?.declaresDurableCoverage).toBe(false)
    expect(existsSync(join(runtimePath, HOST_NODE_QUEUED_START_EXECUTION_CLAIM_FILENAME))).toBe(
      true
    )
    expect(on.compositionQueuedStartRecovery()).toBeTypeOf('function')
    expect(on.compositionQueuedStartClaimCompaction()).toBeTypeOf('function')
    expect(on.order.indexOf('queued.recovery')).toBeLessThan(on.order.indexOf('queued.compaction'))
    expect(on.order.indexOf('queued.compaction')).toBeLessThan(on.order.indexOf('reconcile.start'))
    expect(on.order.indexOf('queued.compaction')).toBeLessThan(on.order.indexOf('listener.start'))
    expect(on.domainQueuedStartOnStarting()).toBeTypeOf('function')
    expect(on.domainQueuedStartOnStarted()).toBeTypeOf('function')
    expect(on.domainQueuedStartOnDispatchSettled()).toBeTypeOf('function')
    expect(on.compositionQueuedComposerSend()).toBeTypeOf('function')
    expect(on.compositionQueuedStartStartingBind()).toBeTypeOf('function')
    expect(on.compositionQueuedStartStartedBind()).toBeTypeOf('function')
    expect(on.compositionQueuedStartDispatchSettledBind()).toBeTypeOf('function')

    const starting = vi.fn()
    const started = vi.fn()
    const settled = vi.fn()
    on.compositionQueuedStartStartingBind()?.(starting)
    on.compositionQueuedStartStartedBind()?.(started)
    on.compositionQueuedStartDispatchSettledBind()?.(settled)
    const view = {
      commandId: 'cmd-started',
      threadId: 'thread-1',
      fingerprint: 'fp',
      phase: 'started' as const,
      startedEvidence: true,
      terminalOutcome: null,
      cancelLatched: false,
      dispatched: true,
      providerRunBegan: true,
      providerWorkEnded: false
    }
    const startingView = {
      ...view,
      phase: 'starting' as const,
      startedEvidence: false
    }
    on.domainQueuedStartOnStarting()?.(startingView)
    expect(starting).toHaveBeenCalledTimes(1)
    expect(starting).toHaveBeenCalledWith(startingView)
    on.domainQueuedStartOnStarted()?.(view)
    expect(started).toHaveBeenCalledTimes(1)
    expect(started).toHaveBeenCalledWith(view)
    const result = { status: 'succeeded' as const, resultSummary: 'run_started' }
    await on.domainQueuedStartOnDispatchSettled()?.('cmd-started', 'thread-1', result)
    expect(settled).toHaveBeenCalledTimes(1)
    expect(settled).toHaveBeenCalledWith('cmd-started', result)

    const context = {
      actor: { actorId: 'tui-1', clientId: 'tui-1', clientClass: 'tui' as const },
      client: { clientId: 'tui-1', clientClass: 'tui' as const, clientVersion: '1.0.0' }
    }
    const send = {
      type: 'host.command' as const,
      commandId: 'cmd-started',
      name: 'composer.send' as const
    }
    await on.compositionQueuedComposerSend()?.(send as never, context as never)
    expect(on.domain.acknowledgeQueuedComposerSend).toHaveBeenCalledWith(context, send, {
      id: 'tui-1'
    })
    await on.server.stop()
  })

  it('creates the canonical default runtime directory before opening the ON claim journal', async () => {
    const profilePath = realpathSync(profile())
    const runtimePath = join(profilePath, 'host-runtime')
    const h = harness({
      profilePath,
      acquireLease: undefined,
      environment: { [TASKWRAITH_HOST_QUEUED_START_ENV]: '1' }
    })

    await h.server.start()
    expect(h.domainExecutionClaimStore()?.path).toBe(
      join(runtimePath, HOST_NODE_QUEUED_START_EXECUTION_CLAIM_FILENAME)
    )
    expect(existsSync(join(runtimePath, HOST_NODE_QUEUED_START_EXECUTION_CLAIM_FILENAME))).toBe(
      true
    )
    await h.server.stop()
  })

  it('rejects an ON gate with a missing custom runtime path before Domain and creates nothing', async () => {
    const profilePath = realpathSync(profile())
    const runtimePath = join(profilePath, 'missing-custom-runtime')
    const claimPath = join(runtimePath, HOST_NODE_QUEUED_START_EXECUTION_CLAIM_FILENAME)
    const h = harness({
      profilePath,
      acquireLease: undefined,
      environment: { [TASKWRAITH_HOST_QUEUED_START_ENV]: '1' },
      runtimePath: () => runtimePath
    })

    await expect(h.server.start()).rejects.toThrow()
    expect(h.order).not.toContain('domain')
    expect(existsSync(runtimePath)).toBe(false)
    expect(existsSync(claimPath)).toBe(false)
  })

  it('reopens the same runtime claim journal and preserves durable claim presence', async () => {
    const runtimePath = realpathSync(profile())
    const environment = { [TASKWRAITH_HOST_QUEUED_START_ENV]: '1' }

    const first = harness({ environment, runtimePath: () => runtimePath })
    await first.server.start()
    const firstStore = first.domainExecutionClaimStore()
    expect(firstStore).toBeDefined()
    await firstStore!.record({
      commandId: 'claim-one',
      threadId: 'thread-one',
      fingerprint: 'fingerprint-one',
      claimedAt: 1
    })
    await first.server.stop()

    const second = harness({ environment, runtimePath: () => runtimePath })
    await second.server.start()
    const reopened: HostNodeQueuedStartExecutionClaimStore = second.domainExecutionClaimStore()!
    expect(reopened).not.toBe(firstStore)
    expect(reopened.declaresDurableCoverage).toBe(false)
    expect(reopened.list()).toEqual([
      expect.objectContaining({ commandId: 'claim-one', threadId: 'thread-one' })
    ])
    await reopened.record({
      commandId: 'claim-two',
      threadId: 'thread-two',
      fingerprint: 'fingerprint-two',
      claimedAt: 2
    })
    expect(reopened.list().map((claim) => claim.commandId)).toEqual(['claim-one', 'claim-two'])
    await second.server.stop()
  })

  it('reports body-free claimed vs unknown evidence and opens recovery storage lazily', async () => {
    const readClaims = vi.fn(() => [
      {
        commandId: 'recover-command',
        threadId: 'recover-thread',
        fingerprint: 'recover-fingerprint',
        claimedAt: 1
      }
    ])
    const store: HostNodeQueuedStartExecutionClaimStore = {
      coverageEpoch: 'a'.repeat(64),
      path: '/test/claims.jsonl',
      declaresDurableCoverage: false,
      record: vi.fn(),
      list: vi.fn(() => []),
      readClaims
    }
    const openExecutionClaimStore = vi.fn(() => store)
    await expect(
      recoverHostNodeQueuedStarts({
        openExecutionClaimStore,
        receipts: [
          {
            schemaVersion: 1,
            commandId: 'recover-command',
            idempotencyKey: 'recover-key',
            commandFingerprint: 'recover-fingerprint',
            commandName: 'composer.send',
            status: 'indeterminate',
            phase: 'starting',
            executionClaimCursor: { coverageEpoch: 'a'.repeat(64), sequence: 1 },
            actor: { actorId: 'actor', clientId: 'client', clientClass: 'desktop' },
            target: { kind: 'thread', id: 'recover-thread' },
            authority: { decision: 'allowed' },
            createdAt: '2026-09-20T00:00:00.000Z',
            updatedAt: '2026-09-20T00:00:01.000Z',
            recoveryState: 'recoverable-indeterminate'
          }
        ]
      })
    ).resolves.toEqual([{ commandId: 'recover-command', classification: 'claimed' }])
    expect(openExecutionClaimStore).toHaveBeenCalledOnce()
    expect(readClaims).toHaveBeenCalledOnce()
    expect(readClaims).toHaveBeenCalledWith([{ coverageEpoch: 'a'.repeat(64), sequence: 1 }])
    expect(store.list).not.toHaveBeenCalled()

    openExecutionClaimStore.mockClear()
    readClaims.mockClear()
    await expect(
      recoverHostNodeQueuedStarts({
        openExecutionClaimStore,
        receipts: [
          {
            schemaVersion: 1,
            commandId: 'crash-before-cursor',
            idempotencyKey: 'crash-before-cursor-key',
            commandFingerprint: 'crash-before-cursor-fingerprint',
            commandName: 'composer.send',
            status: 'indeterminate',
            actor: { actorId: 'actor', clientId: 'client', clientClass: 'desktop' },
            target: { kind: 'thread', id: 'crash-thread' },
            authority: { decision: 'allowed' },
            createdAt: '2026-09-20T00:00:00.000Z',
            updatedAt: '2026-09-20T00:00:01.000Z',
            recoveryState: 'recoverable-indeterminate'
          }
        ]
      })
    ).resolves.toEqual([{ commandId: 'crash-before-cursor', classification: 'unknown' }])
    expect(openExecutionClaimStore).not.toHaveBeenCalled()
    expect(readClaims).not.toHaveBeenCalled()

    const unsafeCoverage: HostNodeQueuedStartExecutionClaimStore = {
      ...store,
      declaresDurableCoverage: true,
      readClaims: vi.fn(() => [null]),
      list: vi.fn(() => [])
    }
    await expect(
      recoverHostNodeQueuedStarts({
        openExecutionClaimStore: () => unsafeCoverage,
        receipts: [
          {
            schemaVersion: 1,
            commandId: 'unclaimed-command',
            idempotencyKey: 'unclaimed-key',
            commandFingerprint: 'unclaimed-fingerprint',
            commandName: 'composer.send',
            status: 'indeterminate',
            executionClaimCursor: { coverageEpoch: 'a'.repeat(64), sequence: 2 },
            actor: { actorId: 'actor', clientId: 'client', clientClass: 'desktop' },
            target: { kind: 'thread', id: 'unclaimed-thread' },
            authority: { decision: 'allowed' },
            createdAt: '2026-09-20T00:00:00.000Z',
            updatedAt: '2026-09-20T00:00:01.000Z',
            recoveryState: 'recoverable-indeterminate'
          }
        ]
      })
    ).resolves.toEqual([{ commandId: 'unclaimed-command', classification: 'unknown' }])
    expect(unsafeCoverage.list).toHaveBeenCalledWith({ recoveryHeadSequence: undefined })
  })

  it('fails closed on a corrupt queued-start claim journal without constructing Domain', async () => {
    const runtimePath = realpathSync(profile())
    writeFileSync(
      join(runtimePath, HOST_NODE_QUEUED_START_EXECUTION_CLAIM_FILENAME),
      '{not-json}\n',
      { mode: 0o600 }
    )
    const h = harness({
      environment: { [TASKWRAITH_HOST_QUEUED_START_ENV]: '1' },
      runtimePath: () => runtimePath
    })

    await expect(h.server.start()).rejects.toThrow()
    expect(h.domainExecutionClaimStore()).toBeUndefined()
    expect(h.order).not.toContain('domain')
  })

  it('refreshes the exact queued-start run before dispatching successful settlement', async () => {
    const refreshFor = vi
      .spyOn(ThreadCatalogueHostRunWindow.prototype, 'refreshFor')
      .mockResolvedValue(true)
    const runtimePath = realpathSync(profile())
    const h = harness({
      profilePath: profile(),
      acquireLease: undefined,
      environment: { [TASKWRAITH_HOST_QUEUED_START_ENV]: '1' },
      runtimePath: () => runtimePath
    })
    let started = false
    try {
      await h.server.start()
      started = true
      const settled = vi.fn()
      h.compositionQueuedStartDispatchSettledBind()?.(settled)
      const succeeded = { status: 'succeeded' as const, resultSummary: 'run_started' }

      await h.domainQueuedStartOnDispatchSettled()?.('cmd-refresh', 'thread-refresh', succeeded)

      expect(refreshFor).toHaveBeenCalledTimes(1)
      expect(refreshFor).toHaveBeenCalledWith('thread-refresh', 'cmd-refresh')
      expect(settled).toHaveBeenCalledWith('cmd-refresh', succeeded)

      const failed = { status: 'failed' as const, errorCode: 'run_not_started' }
      await h.domainQueuedStartOnDispatchSettled()?.('cmd-failed', 'thread-failed', failed)
      expect(refreshFor).toHaveBeenCalledTimes(1)
      expect(settled).toHaveBeenCalledWith('cmd-failed', failed)
    } finally {
      if (started) await h.server.stop()
      refreshFor.mockRestore()
    }
  })

  it('omits queued-start callbacks and ports when the injected environment is off', async () => {
    const previous = process.env[TASKWRAITH_HOST_QUEUED_START_ENV]
    const runtimePath = realpathSync(profile())
    const claimPath = join(runtimePath, HOST_NODE_QUEUED_START_EXECUTION_CLAIM_FILENAME)
    const off = harness({
      environment: { [TASKWRAITH_HOST_QUEUED_START_ENV]: 'true' },
      runtimePath: () => runtimePath
    })
    await off.server.start()
    expect(process.env[TASKWRAITH_HOST_QUEUED_START_ENV]).toBe(previous)
    expect(off.domainHostQueuedStartEnabled()).toBe(false)
    expect(off.domainExecutionClaimStore()).toBeUndefined()
    expect(off.compositionQueuedStartRecovery()).toBeUndefined()
    expect(off.compositionQueuedStartClaimCompaction()).toBeUndefined()
    expect(existsSync(claimPath)).toBe(false)
    expect(off.domainQueuedStartOnStarting()).toBeUndefined()
    expect(off.domainQueuedStartOnStarted()).toBeUndefined()
    expect(off.domainQueuedStartOnDispatchSettled()).toBeUndefined()
    expect(off.compositionQueuedComposerSend()).toBeUndefined()
    expect(off.compositionQueuedStartStartingBind()).toBeUndefined()
    expect(off.compositionQueuedStartStartedBind()).toBeUndefined()
    expect(off.compositionQueuedStartDispatchSettledBind()).toBeUndefined()
    await off.server.stop()

    const empty = harness({ environment: {}, runtimePath: () => runtimePath })
    await empty.server.start()
    expect(empty.domainHostQueuedStartEnabled()).toBe(false)
    expect(empty.domainExecutionClaimStore()).toBeUndefined()
    expect(empty.compositionQueuedStartRecovery()).toBeUndefined()
    expect(empty.compositionQueuedStartClaimCompaction()).toBeUndefined()
    expect(existsSync(claimPath)).toBe(false)
    expect(empty.compositionQueuedComposerSend()).toBeUndefined()
    expect(empty.domainQueuedStartOnStarting()).toBeUndefined()
    expect(empty.domainQueuedStartOnStarted()).toBeUndefined()
    await empty.server.stop()
  })

  it('orders domain drain, publication drain, receipt flush, and claim compaction before release', () => {
    const serverSrc = readFileSync(join(__dirname, 'HostNodeProductionServer.ts'), 'utf8')
    const cleanupStart = serverSrc.indexOf('private async cleanup(): Promise<void> {')
    const cleanup = serverSrc.slice(
      cleanupStart,
      serverSrc.indexOf('private installSignals', cleanupStart)
    )
    expect(cleanup.indexOf('await this.domain?.shutdown()')).toBeGreaterThan(-1)
    expect(cleanup.indexOf('await this.domain?.shutdown()')).toBeLessThan(
      cleanup.indexOf('await this.composition?.shutdown()')
    )
    expect(cleanup.indexOf('await this.composition?.shutdown()')).toBeLessThan(
      cleanup.indexOf('this.hostRunWindow?.dispose()')
    )

    const compositionSrc = readFileSync(
      join(__dirname, '../host-runtime/HostStandaloneComposition.ts'),
      'utf8'
    )
    const shutdownStart = compositionSrc.indexOf('const shutdown = (): Promise<void> => {')
    const shutdown = compositionSrc.slice(
      shutdownStart,
      compositionSrc.indexOf('const authority = new AppStoreHostAuthority')
    )
    expect(shutdown.indexOf('await drainQueuedStartPublication()')).toBeGreaterThan(-1)
    expect(shutdown.indexOf('await drainQueuedStartPublication()')).toBeLessThan(
      shutdown.indexOf('runtime.flush()')
    )
    expect(shutdown.indexOf('runtime.flush()')).toBeLessThan(
      shutdown.indexOf('await input.queuedStartClaimCompaction')
    )
  })
})

describe('HostNodeProductionServer lease lifetime (Host-lifetime programme)', () => {
  /** A registry port that records into the harness's own order once `bind` is called. */
  function fakeRegistryPort(verdicts: HostRegistryCheckResult[] = []) {
    let order: string[] = []
    const published: HostRegistryEntryInput[] = []
    const refreshed: HostRegistryEntryRefresh[] = []
    const port = {
      publish: vi.fn((entry: HostRegistryEntryInput) => {
        order.push('registry.publish')
        published.push(entry)
      }),
      refresh: vi.fn((patch: HostRegistryEntryRefresh) => {
        order.push('registry.refresh')
        refreshed.push(patch)
      }),
      check: vi.fn((): HostRegistryCheckResult => {
        order.push('registry.check')
        return verdicts.shift() ?? 'present'
      }),
      remove: vi.fn(() => {
        order.push('registry.remove')
      })
    } satisfies HostRegistryPublisherPort
    return {
      port,
      published,
      refreshed,
      bind(target: string[]) {
        order = target
      }
    }
  }

  it('exits after the last lease lapses, and only once the grace has passed on awake ticks', async () => {
    const clock = steppedLeaseClock()
    const h = harness({ environment: {}, leasePorts: clock.ports })
    await h.server.start()
    const leases = leasesOf(h)
    leases.authenticated(1)
    expect(leases.acquire(1)).not.toBeNull()
    // Three beats missed while the Host ticked: the lease lapses at the TTL.
    clock.advance(leases, HOST_LEASE_TTL_MS)
    expect(leases.summary()).toMatchObject({ phase: 'grace', holders: 0 })
    clock.advance(leases, HOST_LAST_LEASE_GRACE_MS - HOST_LEASE_DEFAULT_TIMING.tickMs)
    expect(h.server.phase).toBe('running')
    expect(h.lease.release).not.toHaveBeenCalled()
    clock.advance(leases, HOST_LEASE_DEFAULT_TIMING.tickMs)
    await h.server.waitForShutdown()
    expect(h.server.phase).toBe('stopped')
    expect(h.order.slice(-4)).toEqual([
      'listener.stop',
      'domain.shutdown',
      'composition.shutdown',
      'lease.release'
    ])
  })

  it('never exits at grace while a run is live: it drains, then stops within one tick of idle', async () => {
    const clock = steppedLeaseClock()
    const h = harness({ environment: {}, leasePorts: clock.ports })
    let inflight = 1
    h.domain.runAdmissionOccupancy.mockImplementation(() => ({ inflight, queued: 0 }))
    await h.server.start()
    const leases = leasesOf(h)
    clock.advance(leases, HOST_LAST_LEASE_GRACE_MS + 10 * 60_000)
    expect(leases.summary()).toMatchObject({ phase: 'draining', holders: 0 })
    expect(h.server.phase).toBe('running')
    expect(h.domain.shutdown).not.toHaveBeenCalled()
    inflight = 0
    clock.advance(leases, HOST_LEASE_DEFAULT_TIMING.tickMs)
    await h.server.waitForShutdown()
    expect(h.server.phase).toBe('stopped')
  })

  it('counts queued starts as live work too', async () => {
    const clock = steppedLeaseClock()
    const h = harness({ environment: {}, leasePorts: clock.ports })
    h.domain.runAdmissionOccupancy.mockImplementation(() => ({ inflight: 0, queued: 1 }))
    await h.server.start()
    const leases = leasesOf(h)
    clock.advance(leases, HOST_LAST_LEASE_GRACE_MS)
    expect(leases.summary().phase).toBe('draining')
    expect(leases.liveRuns()).toBe(1)
    await h.server.stop()
  })

  it('forces the stop at the busy cap, cancelling provider work through the domain shutdown', async () => {
    const clock = steppedLeaseClock()
    const h = harness({ environment: {}, leasePorts: clock.ports })
    h.domain.runAdmissionOccupancy.mockImplementation(() => ({ inflight: 2, queued: 0 }))
    await h.server.start()
    const leases = leasesOf(h)
    clock.advance(leases, HOST_LAST_LEASE_GRACE_MS)
    expect(leases.summary().phase).toBe('draining')
    clock.advance(leases, HOST_LEASE_BUSY_CAP_MS - HOST_LEASE_DEFAULT_TIMING.tickMs)
    expect(h.server.phase).toBe('running')
    clock.advance(leases, HOST_LEASE_DEFAULT_TIMING.tickMs)
    await h.server.waitForShutdown()
    expect(h.domain.shutdown).toHaveBeenCalledOnce()
    expect(h.lease.release).toHaveBeenCalledOnce()
  })

  it('TASKWRAITH_HOST_PERSIST=1 disables the grace exit only: signals still stop it', async () => {
    const clock = steppedLeaseClock()
    const h = harness({ environment: { [HOST_PERSIST_ENV]: '1' }, leasePorts: clock.ports })
    await h.server.start()
    const leases = leasesOf(h)
    expect(leases.summary()).toMatchObject({ phase: 'held', holders: 0, persist: true })
    clock.advance(leases, 10 * HOST_LAST_LEASE_GRACE_MS)
    expect(h.server.phase).toBe('running')
    h.signalListeners.get('SIGTERM')?.()
    await h.server.waitForShutdown()
    expect(h.server.phase).toBe('stopped')
  })

  it('shortens the lease timing from TASKWRAITH_HOST_LEASE_TIMING and ignores an extension', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      const shortened = harness({
        environment: { [HOST_LEASE_TIMING_ENV]: 'heartbeat:200,ttl:800,grace:1500' }
      })
      await shortened.server.start()
      expect(leasesOf(shortened).timing).toMatchObject({
        heartbeatMs: 200,
        ttlMs: 800,
        graceMs: 1500,
        tickMs: 200
      })
      await shortened.server.stop()

      const extended = harness({
        environment: { [HOST_LEASE_TIMING_ENV]: 'heartbeat:200,ttl:800,grace:90000' }
      })
      await extended.server.start()
      expect(leasesOf(extended).timing).toEqual(HOST_LEASE_DEFAULT_TIMING)
      await extended.server.stop()
      const logged = write.mock.calls.map(([chunk]) => String(chunk)).join('')
      expect(logged).toContain('shortened timing to heartbeat 200ms, ttl 800ms, grace 1500ms')
      expect(logged).toMatch(
        /TASKWRAITH_HOST_LEASE_TIMING=heartbeat:200,ttl:800,grace:90000 ignored/
      )
    } finally {
      write.mockRestore()
    }
  })

  it('stands up a pre-lease Host only for TASKWRAITH_HOST_LEASE_DISABLED under a timing override', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      const disabled = harness({
        environment: {
          [HOST_LEASE_DISABLED_ENV]: '1',
          [HOST_LEASE_TIMING_ENV]: 'heartbeat:200,ttl:800,grace:1500'
        }
      })
      await disabled.server.start()
      expect(disabled.listenerInput()?.leaseProtocol).toBe('disabled')
      expect(disabled.listenerInput()?.leases).toBeUndefined()
      await disabled.server.stop()

      // Without the timing override the switch is inert: production launchers
      // never set it, so no environment can turn the protocol off by accident.
      const ignored = harness({ environment: { [HOST_LEASE_DISABLED_ENV]: '1' } })
      await ignored.server.start()
      expect(ignored.listenerInput()?.leaseProtocol).toBeUndefined()
      expect(ignored.listenerInput()?.leases).toBeInstanceOf(HostLeaseRegistry)
      await ignored.server.stop()
    } finally {
      write.mockRestore()
    }
  })

  it('publishes, refreshes, self-checks and removes its registry entry in order', async () => {
    const clock = steppedLeaseClock()
    const registry = fakeRegistryPort()
    const h = harness(
      { environment: {}, leasePorts: clock.ports, registry: registry.port },
      { compositionBootEpoch: 'e'.repeat(64) }
    )
    registry.bind(h.order)
    await h.server.start()
    // After discovery (the listener's start), never before it.
    expect(h.order.slice(-3)).toEqual(['listener', 'listener.start', 'registry.publish'])
    expect(registry.published).toEqual([
      {
        profilePath: '/profile',
        pid: process.pid,
        startedAt: '2026-09-23T00:00:00.000Z',
        hostId: 'host',
        bootEpoch: 'e'.repeat(64),
        payloadVersion: `sha256:${'d'.repeat(64)}`,
        socketPath: '/tmp/twh2-501-test/taskwraith-host-v2.sock',
        discoveryPath: '/profile/taskwraith-host-v2.json',
        persist: false,
        leaseMode: 'lease',
        holders: 0,
        implicitHolders: 0,
        lifetimePhase: 'grace'
      }
    ])
    const leases = leasesOf(h)
    // An old client with no lease frame: an implicit holder that never lapses.
    leases.authenticated(1)
    clock.advance(leases, 60_000 - HOST_LEASE_DEFAULT_TIMING.tickMs)
    expect(h.order.slice(-1)).toEqual(['registry.publish'])
    clock.advance(leases, HOST_LEASE_DEFAULT_TIMING.tickMs)
    expect(h.order.slice(-3)).toEqual(['registry.publish', 'registry.refresh', 'registry.check'])
    expect(registry.refreshed).toEqual([{ holders: 1, implicitHolders: 1, lifetimePhase: 'held' }])
    clock.advance(leases, 60_000)
    expect(registry.port.check).toHaveBeenCalledTimes(2)
    await h.server.stop()
    // Removed last but one: after every resource, before the profile lease.
    expect(h.order.slice(-5)).toEqual([
      'listener.stop',
      'domain.shutdown',
      'composition.shutdown',
      'registry.remove',
      'lease.release'
    ])
    expect(registry.port.remove).toHaveBeenCalledOnce()
  })

  it('stops on the second missing or foreign self-check since the entry was last present, never on unreadable', async () => {
    const clock = steppedLeaseClock()
    const registry = fakeRegistryPort([
      'unreadable',
      'unreadable',
      'missing',
      'present',
      'foreign',
      'unreadable',
      'missing'
    ])
    const h = harness({ environment: {}, leasePorts: clock.ports, registry: registry.port })
    await h.server.start()
    const leases = leasesOf(h)
    leases.authenticated(1)
    for (let check = 1; check <= 6; check += 1) {
      clock.advance(leases, 60_000)
      expect(h.server.phase, `after check ${check}`).toBe('running')
    }
    // The seventh check is the second strike since `present`. The unreadable
    // read between the two is no information: it neither counted nor reset.
    clock.advance(leases, 60_000)
    expect(h.server.phase).not.toBe('running')
    await h.server.waitForShutdown()
    expect(h.server.phase).toBe('stopped')
    expect(registry.port.check).toHaveBeenCalledTimes(7)
    expect(registry.port.remove).toHaveBeenCalledOnce()
  })

  it('keeps self-checking under TASKWRAITH_HOST_PERSIST=1: the registry is the kill switch', async () => {
    const clock = steppedLeaseClock()
    const registry = fakeRegistryPort(['missing', 'missing'])
    const h = harness({
      environment: { [HOST_PERSIST_ENV]: '1' },
      leasePorts: clock.ports,
      registry: registry.port
    })
    await h.server.start()
    const leases = leasesOf(h)
    clock.advance(leases, 120_000)
    await h.server.waitForShutdown()
    expect(h.server.phase).toBe('stopped')
  })

  it('says why a lease-driven stop failed, keeps the profile authority, fails the shutdown and ends the process', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      const clock = steppedLeaseClock()
      const h = harness({ environment: {}, leasePorts: clock.ports })
      h.composition.shutdown.mockRejectedValueOnce(new Error('claim compaction refused'))
      await h.server.start()
      clock.advance(leasesOf(h), HOST_LAST_LEASE_GRACE_MS)
      const lines = () => write.mock.calls.map(([text]) => String(text))
      await vi.waitFor(() =>
        expect(lines()).toContain(
          'taskwraith-host: stopping after the last client lease failed, profile authority retained: ' +
            'Production Host runtime cleanup failed; retaining profile authority. <- claim compaction refused\n'
        )
      )
      // Not a success: nobody retries a stop the Host decided on, so the CLI
      // must see the failure, and the process must end rather than wait for a
      // retry that never comes, holding the profile authority.
      await expect(h.server.waitForShutdown()).rejects.toThrow('runtime cleanup failed')
      expect(h.server.phase).toBe('failed')
      expect(h.lease.release).not.toHaveBeenCalled()
      expect(h.ended()).toEqual([1])
    } finally {
      write.mockRestore()
    }
  })

  /** A lease-driven stop whose composition shutdown settles as `settle` says. */
  async function lifetimeStop(settle: () => Promise<void>, deadlineMs = 50) {
    const clock = steppedLeaseClock()
    const h = harness({
      environment: {},
      leasePorts: clock.ports,
      lifetimeStopDeadlineMs: deadlineMs
    })
    h.composition.shutdown.mockImplementationOnce(settle)
    await h.server.start()
    let outcome = 'pending'
    void h.server.waitForShutdown().then(
      () => (outcome = 'stopped'),
      (error: Error) => (outcome = error.message)
    )
    clock.advance(leasesOf(h), HOST_LAST_LEASE_GRACE_MS)
    return { h, outcome: () => outcome }
  }

  const stderrLines = (write: { mock: { calls: unknown[][] } }) =>
    write.mock.calls.map(([text]) => String(text))

  // S1a re-review R3 and confirmation A1: a stop that never settles, or that
  // would only have settled after its deadline, holds nothing up past it.
  it('ends the process when a lifetime stop is still running at its deadline, keeping the profile authority, and gives up only once', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      for (const late of ['finishes', 'fails', 'never settles'] as const) {
        write.mockClear()
        let finish!: () => void
        let fail!: (error: Error) => void
        const { h, outcome } = await lifetimeStop(
          () =>
            new Promise<void>((resolve, reject) => {
              finish = resolve
              fail = reject
            })
        )
        await vi.waitFor(() =>
          expect(outcome(), late).toBe(
            'stopping after the last client lease did not finish within 50 ms'
          )
        )
        // Runtime output, not a source pin: the whole stderr line, terminator included.
        expect(stderrLines(write), late).toEqual(
          expect.arrayContaining([
            'taskwraith-host: stopping after the last client lease did not finish within 50 ms, profile authority retained\n'
          ])
        )
        expect(h.ended(), late).toEqual([1])
        expect(h.lease.release, late).not.toHaveBeenCalled()
        // Whatever the stop does afterwards, the Host has given up: no second
        // failure report and no second ending. Only a stop that finishes
        // after all says so, because it released the authority (N2 below).
        if (late === 'finishes') finish()
        if (late === 'fails') fail(new Error('claim compaction refused'))
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(
          stderrLines(write).filter((line) => /finish|failed,/.test(line)),
          late
        ).toEqual([
          'taskwraith-host: stopping after the last client lease did not finish within 50 ms, profile authority retained\n',
          ...(late === 'finishes'
            ? [
                'taskwraith-host: stopping after the last client lease finished after its 50 ms deadline, profile authority released\n'
              ]
            : [])
        ])
        expect(h.lease.release, late).toHaveBeenCalledTimes(late === 'finishes' ? 1 : 0)
        expect(h.ended(), late).toEqual([1])
      }
    } finally {
      write.mockRestore()
    }
  })

  // S1a review N2. The process ends a while after endProcess (endHostProcess
  // waits up to a second for stderr), and a stop still running at its deadline
  // can finish in that time, releasing the authority the deadline's line
  // called retained. When the process ends, the log must agree with the lease.
  it('says so when a stop finishes after its deadline, before the process has ended, and released the authority', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      for (const trigger of ['last lease', 'request'] as const) {
        write.mockClear()
        const clock = steppedLeaseClock()
        const exits: { code: number; released: number; lines: string[] }[] = []
        const h = harness({
          environment: {},
          leasePorts: clock.ports,
          lifetimeStopDeadlineMs: 50,
          // The process ends 100 ms after the call, as it does once stderr drains.
          endProcess: (code: number) => {
            setTimeout(() => {
              exits.push({
                code,
                released: h.lease.release.mock.calls.length,
                lines: stderrLines(write)
              })
            }, 100)
          }
        })
        // Finishes 30 ms past the deadline, inside that time.
        h.composition.shutdown.mockImplementationOnce(
          () => new Promise<void>((resolve) => setTimeout(resolve, 80))
        )
        await h.server.start()
        if (trigger === 'last lease') {
          clock.advance(leasesOf(h), HOST_LAST_LEASE_GRACE_MS)
        } else {
          void Promise.resolve()
            .then(() => h.authenticatedShutdown()?.())
            .catch(() => undefined)
        }
        await vi.waitFor(() => expect(exits, trigger).toHaveLength(1))
        const action =
          trigger === 'last lease' ? 'stopping after the last client lease' : 'stopping on request'
        expect(exits[0].code, trigger).toBe(1)
        expect(exits[0].released, trigger).toBe(1)
        expect(
          exits[0].lines.filter((line) => /finish|failed,/.test(line)),
          trigger
        ).toEqual([
          `taskwraith-host: ${action} did not finish within 50 ms, profile authority retained\n`,
          `taskwraith-host: ${action} finished after its 50 ms deadline, profile authority released\n`
        ])
      }
    } finally {
      write.mockRestore()
    }
  })

  it('stands the stop deadline down once a lifetime stop settles, either way', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      for (const fails of [false, true]) {
        write.mockClear()
        const clock = steppedLeaseClock()
        const h = harness({ environment: {}, leasePorts: clock.ports, lifetimeStopDeadlineMs: 50 })
        if (fails)
          h.composition.shutdown.mockRejectedValueOnce(new Error('claim compaction refused'))
        await h.server.start()
        clock.advance(leasesOf(h), HOST_LAST_LEASE_GRACE_MS)
        await h.server.waitForShutdown().catch(() => undefined)
        await new Promise((resolve) => setTimeout(resolve, 150))
        const late = stderrLines(write).filter((line) => line.includes('finish'))
        expect(late, fails ? 'after a failed stop' : 'after a clean stop').toEqual([])
        // A clean stop leaves the process to exit on its own; a failed one ended it, once.
        expect(h.ended()).toEqual(fails ? [1] : [])
      }
    } finally {
      write.mockRestore()
    }
  })

  it('never ends the process for a signalled stop that fails: the next signal retries it', async () => {
    const h = harness({ environment: {} })
    h.composition.shutdown.mockRejectedValueOnce(new Error('transient runtime failure'))
    await h.server.start()
    h.signalListeners.get('SIGTERM')?.()
    await vi.waitFor(() => expect(h.server.phase).toBe('failed'))
    expect(h.signalListeners.has('SIGTERM')).toBe(true)
    expect(h.ended()).toEqual([])
    h.signalListeners.get('SIGTERM')?.()
    await h.server.waitForShutdown()
    expect(h.server.phase).toBe('stopped')
    expect(h.ended()).toEqual([])
  })

  // A stop requested over the listener (`cli.js stop`, the Desktop's
  // HostShutdownClient) closes that listener first, so nothing can send the
  // request again: it ends the way a lifetime stop does, not a signalled one.
  it('ends the process when a requested stop fails or is still running at its deadline: nothing can request it again', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      for (const settle of ['fails', 'never settles'] as const) {
        write.mockClear()
        const h = harness({ environment: {}, lifetimeStopDeadlineMs: 50 })
        if (settle === 'fails') {
          h.composition.shutdown.mockRejectedValueOnce(new Error('claim compaction refused'))
        } else {
          h.composition.shutdown.mockImplementationOnce(() => new Promise<void>(() => {}))
        }
        await h.server.start()
        let outcome = 'pending'
        void h.server.waitForShutdown().then(
          () => (outcome = 'stopped'),
          (error: Error) => (outcome = error.message)
        )
        // As the listener calls it, once it has acknowledged the request: a
        // failure it sees is only logged.
        void Promise.resolve()
          .then(() => h.authenticatedShutdown()?.())
          .catch(() => undefined)
        const line =
          settle === 'fails'
            ? 'taskwraith-host: stopping on request failed, profile authority retained: ' +
              'Production Host runtime cleanup failed; retaining profile authority. <- claim compaction refused\n'
            : 'taskwraith-host: stopping on request did not finish within 50 ms, profile authority retained\n'
        await vi.waitFor(() =>
          expect(stderrLines(write), settle).toEqual(expect.arrayContaining([line]))
        )
        await vi.waitFor(() => expect(outcome, settle).not.toBe('pending'))
        expect(outcome, settle).not.toBe('stopped')
        expect(h.ended(), settle).toEqual([1])
        expect(h.lease.release, settle).not.toHaveBeenCalled()
      }
    } finally {
      write.mockRestore()
    }
  })

  it('only fails waitForShutdown when no process-ending port is given, as for an in-process embedder', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      const clock = steppedLeaseClock()
      const h = harness({ environment: {}, leasePorts: clock.ports, endProcess: undefined })
      h.composition.shutdown.mockRejectedValueOnce(new Error('claim compaction refused'))
      await h.server.start()
      clock.advance(leasesOf(h), HOST_LAST_LEASE_GRACE_MS)
      await expect(h.server.waitForShutdown()).rejects.toThrow('runtime cleanup failed')
      expect(h.ended()).toEqual([])
    } finally {
      write.mockRestore()
    }
  })

  it('takes a shorter stop deadline from TASKWRAITH_HOST_LEASE_TIMING, and says when it ignores a longer one', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      for (const [stop, logged, deadlineMs] of [
        ['stop:300', ', stop deadline 300ms', 300],
        [
          'stop:120000',
          `; stop:120000 ignored, it may only shorten the ${HOST_LIFETIME_STOP_DEADLINE_MS}ms stop deadline`,
          null
        ],
        [
          'stop:999999999',
          `; stop:999999999 ignored, it may only shorten the ${HOST_LIFETIME_STOP_DEADLINE_MS}ms stop deadline`,
          null
        ]
      ] as const) {
        write.mockClear()
        const clock = steppedLeaseClock()
        const h = harness({
          environment: { [HOST_LEASE_TIMING_ENV]: `heartbeat:200,ttl:800,grace:1500,${stop}` },
          leasePorts: clock.ports
        })
        h.composition.shutdown.mockImplementationOnce(() => new Promise<void>(() => {}))
        await h.server.start()
        expect(stderrLines(write), stop).toEqual(
          expect.arrayContaining([
            `taskwraith-host: [host-lease] ${HOST_LEASE_TIMING_ENV} shortened timing to heartbeat 200ms, ttl 800ms, grace 1500ms${logged}\n`
          ])
        )
        clock.advance(leasesOf(h), 1500)
        await new Promise((resolve) => setTimeout(resolve, 400))
        const overdue = stderrLines(write).filter((line) => line.includes('did not finish'))
        expect(overdue, stop).toEqual(
          deadlineMs === null
            ? []
            : [
                `taskwraith-host: stopping after the last client lease did not finish within ${deadlineMs} ms, profile authority retained\n`
              ]
        )
        expect(h.ended(), stop).toEqual(deadlineMs === null ? [] : [1])
      }
    } finally {
      write.mockRestore()
    }
  })

  // S1a confirmation C1: the deadline sat inside the stop's own budget.
  it('sets the lifetime stop deadline past the summed bounds of the stop steps it covers', () => {
    const covered =
      3 * HOST_LOCAL_SERVER_SHUTDOWN_DRAIN_TIMEOUT_MS +
      2 * HOST_NODE_DOMAIN_SHUTDOWN_TIMEOUT_MS +
      THREAD_CATALOGUE_RESTART_BACKOFF_CAP_MS +
      THREAD_CATALOGUE_SOURCE_DRAIN_TIMEOUT_MS +
      THREAD_CATALOGUE_CLOSE_TIMEOUT_MS +
      THREAD_CATALOGUE_TERMINATE_TIMEOUT_MS
    expect(HOST_LIFETIME_STOP_DEADLINE_MARGIN_MS).toBeGreaterThanOrEqual(10_000)
    expect(HOST_LIFETIME_STOP_DEADLINE_MS).toBeGreaterThanOrEqual(
      covered + HOST_LIFETIME_STOP_DEADLINE_MARGIN_MS
    )
    // Today's numbers: moving a step's bound or the deadline is a decision
    // this test makes someone take, never a drift.
    expect({ covered, deadline: HOST_LIFETIME_STOP_DEADLINE_MS }).toEqual({
      covered: 110_000,
      deadline: 120_000
    })
  })

  it('says why a registry self-check stop failed, fails the shutdown and ends the process too', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      const clock = steppedLeaseClock()
      const registry = fakeRegistryPort(['missing', 'missing'])
      const h = harness({ environment: {}, leasePorts: clock.ports, registry: registry.port })
      h.listener.stop.mockRejectedValueOnce(new Error('socket busy'))
      await h.server.start()
      const leases = leasesOf(h)
      leases.authenticated(1)
      clock.advance(leases, 120_000)
      await expect(h.server.waitForShutdown()).rejects.toThrow('listener cleanup failed')
      expect(write.mock.calls.map(([text]) => String(text))).toContain(
        'taskwraith-host: stopping after the registry self-check failed, profile authority retained: ' +
          'Production Host listener cleanup failed; retaining profile authority. <- socket busy\n'
      )
      expect(h.lease.release).not.toHaveBeenCalled()
      expect(h.ended()).toEqual([1])
    } finally {
      write.mockRestore()
    }
  })

  it('never lets a failing stderr write take the lease lifetime down', async () => {
    // What a Host sees once the app that spawned it has quit: every stderr
    // write fails. The lease lines around the grace exit are exactly those.
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => {
      throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })
    })
    try {
      const clock = steppedLeaseClock()
      const h = harness({ environment: {}, leasePorts: clock.ports })
      await h.server.start()
      const leases = leasesOf(h)
      leases.authenticated(1)
      leases.closed(1)
      clock.advance(leases, HOST_LAST_LEASE_GRACE_MS)
      await h.server.waitForShutdown()
      expect(h.server.phase).toBe('stopped')
      expect(h.lease.release).toHaveBeenCalledOnce()
      expect(write).toHaveBeenCalled()
    } finally {
      write.mockRestore()
    }
  })

  it('publishes nothing and never self-checks when its registry publish fails', async () => {
    const clock = steppedLeaseClock()
    const registry = fakeRegistryPort(['missing', 'missing', 'missing'])
    registry.port.publish.mockImplementation(() => {
      throw new Error('registry root unwritable')
    })
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    try {
      const h = harness({ environment: {}, leasePorts: clock.ports, registry: registry.port })
      await h.server.start()
      const leases = leasesOf(h)
      leases.authenticated(1)
      clock.advance(leases, 180_000)
      expect(h.server.phase).toBe('running')
      expect(registry.port.check).not.toHaveBeenCalled()
      await h.server.stop()
      expect(registry.port.remove).not.toHaveBeenCalled()
    } finally {
      write.mockRestore()
    }
  })
})
