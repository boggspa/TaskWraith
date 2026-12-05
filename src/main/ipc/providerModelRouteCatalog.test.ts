import { describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...args: unknown[]) => unknown>()

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler)
    }
  }
}))

import {
  createProviderModelRouteCatalog,
  PROVIDER_MODEL_ROUTES_LIST_CHANNEL,
  type ProviderModelRouteReader
} from './providerModelRouteCatalog'

function row(id: string) {
  return { id, label: id, connectionLabel: 'Work · Claude Code' }
}

describe('provider model route catalogue', () => {
  it('coalesces concurrent reads and reuses rows inside the TTL', async () => {
    let clock = 1_000
    const claude = vi.fn<ProviderModelRouteReader>(async () => [row('a'), row('b')])
    const catalog = createProviderModelRouteCatalog({
      readers: () => ({ claude }),
      isMainRendererSender: () => true,
      now: () => clock
    })

    const [first, second] = await Promise.all([catalog.list('claude'), catalog.list('claude')])
    expect(first).toHaveLength(2)
    expect(second).toBe(first)
    expect(claude).toHaveBeenCalledTimes(1)

    clock += 10_000
    await catalog.list('claude')
    expect(claude).toHaveBeenCalledTimes(1)

    clock += 30_000
    await catalog.list('claude')
    expect(claude).toHaveBeenCalledTimes(2)
  })

  it('forgets rows on invalidation and reports no rows for unknown providers', async () => {
    const claude = vi.fn<ProviderModelRouteReader>(async () => [row('a')])
    const catalog = createProviderModelRouteCatalog({
      readers: () => ({ claude }),
      isMainRendererSender: () => true
    })
    await catalog.list('claude')
    catalog.invalidate()
    await catalog.list('claude')
    expect(claude).toHaveBeenCalledTimes(2)
    expect(await catalog.list('unknown-provider')).toEqual([])
    expect(await catalog.list(undefined)).toEqual([])
  })

  it('keeps a failed reader to an empty list and lets the next read retry', async () => {
    const claude = vi
      .fn<ProviderModelRouteReader>()
      .mockRejectedValueOnce(new Error('signed out'))
      .mockResolvedValue([row('a')])
    const catalog = createProviderModelRouteCatalog({
      readers: () => ({ claude }),
      isMainRendererSender: () => true
    })
    expect(await catalog.list('claude')).toEqual([])
    catalog.invalidate()
    expect(await catalog.list('claude')).toEqual([row('a')])
  })

  it('serves rows only to the main renderer', async () => {
    const sender = { main: true }
    const catalog = createProviderModelRouteCatalog({
      readers: () => ({ claude: async () => [row('a')] }),
      isMainRendererSender: () => sender.main
    })
    catalog.register()
    const handler = handlers.get(PROVIDER_MODEL_ROUTES_LIST_CHANNEL)!
    const event = {} as Parameters<typeof handler>[0]
    expect(await handler(event, 'claude')).toEqual([row('a')])
    sender.main = false
    expect(await handler(event, 'claude')).toEqual([])
  })
})
