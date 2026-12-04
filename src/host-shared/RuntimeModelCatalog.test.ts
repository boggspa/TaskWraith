import { expect, it, vi } from 'vitest'
import { discoverCodexRuntimeModels } from './CodexModelDiscovery'
import { RuntimeModelCatalog } from './RuntimeModelCatalog'

it('shares refreshes and keeps a successful catalog after a transient failure', async () => {
  let now = 0
  const cache = new RuntimeModelCatalog<string[]>(100, 10, () => now)
  const load = vi.fn(async () => ['first'])
  await expect(Promise.all([cache.read('one', load), cache.read('one', load)])).resolves.toEqual([
    ['first'],
    ['first']
  ])
  expect(load).toHaveBeenCalledOnce()
  now = 101
  await expect(
    cache.read('one', async () => {
      throw new Error('offline')
    })
  ).resolves.toEqual(['first'])
  await expect(cache.read('two', async () => undefined)).resolves.toBeUndefined()
})

it('discards an outstanding refresh after a credential change', async () => {
  const cache = new RuntimeModelCatalog<string[]>()
  let finish!: (rows: string[]) => void
  const old = cache.read(
    'account-a',
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  await expect(cache.read('account-b', async () => ['new'])).resolves.toEqual(['new'])
  finish(['old'])
  await expect(old).resolves.toBeUndefined()
})

it('reads every Codex catalog page and preserves runtime-only IDs and efforts', async () => {
  const request = vi.fn(async (method: string, params: Record<string, unknown>) => {
    if (method === 'account/rateLimits/read') return null
    if (params.cursor === 'next')
      return {
        data: [
          {
            id: 'future-codex',
            displayName: 'Future Codex',
            supportedReasoningEfforts: [{ reasoningEffort: 'max' }]
          }
        ]
      }
    return {
      data: [
        { id: 'known', isDefault: true },
        { id: 'hidden-future', hidden: true }
      ],
      nextCursor: 'next'
    }
  })
  const models = await discoverCodexRuntimeModels(request)
  expect(request).toHaveBeenCalledWith('model/list', { includeHidden: true, cursor: 'next' })
  expect(models?.map((row) => row.id)).toEqual(['known', 'future-codex'])
  expect(models?.[1].supportedReasoningEfforts[0].reasoningEffort).toBe('max')
})
