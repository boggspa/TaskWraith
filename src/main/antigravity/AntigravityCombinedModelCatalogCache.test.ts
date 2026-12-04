import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

import { sanitizeAntigravityCatalogCache } from '../../shared/antigravityCatalogCache.node'
import { discoverAuthenticatedAntigravityCombinedModels } from './AntigravityCombinedModelCatalog'

const paths: string[] = []

const EXPECTED_ROWS = [
  { id: 'agy-live', label: 'AGY Live' },
  { id: 'gemini-4-argon-high', label: 'gemini-4-argon-high' },
  { id: 'gemini-4-argon-medium', label: 'gemini-4-argon-medium' },
  { id: 'gemini-4-argon-low', label: 'gemini-4-argon-low' },
  { id: 'gemini-api:gemini-4.0-flash', label: '4.0 Flash' },
  { id: 'gemini-api:gemini-4-argon', label: '4 Argon' }
]

afterEach(() => {
  while (paths.length > 0) rmSync(paths.pop()!, { recursive: true, force: true })
})

it('mirrors the combined non-secret rows for the external Host', async () => {
  const path = mkdtempSync(join(tmpdir(), 'antigravity-combined-catalog-'))
  paths.push(path)
  const store = { loadApiKey: () => ({ status: 'ok' as const, value: 'not-written' }) }

  await expect(
    discoverAuthenticatedAntigravityCombinedModels(
      {
        antigravityEnabled: true,
        antigravityOptInAcceptedAt: 1,
        antigravityGeminiApiDisclosureAcceptedAt: 2
      },
      {
        discoverAgy: async () => [{ id: 'agy-live', label: 'AGY Live' }],
        discoverGeminiApi: async () => ({
          status: 'ok' as const,
          models: [
            {
              id: 'gemini-api:gemini-4.0-flash' as `gemini-api:${string}`,
              modelId: 'gemini-4.0-flash'
            }
          ]
        }),
        getSecretStore: () => store,
        agyDependencies: { cache: { userDataPath: path } }
      }
    )
  ).resolves.toEqual(EXPECTED_ROWS)

  await vi.waitFor(
    () => {
      const parsed = JSON.parse(
        readFileSync(join(path, 'antigravity-combined-models.json'), 'utf8')
      ) as unknown
      expect(sanitizeAntigravityCatalogCache(parsed)).toEqual(EXPECTED_ROWS)
    },
    { timeout: 2_000 }
  )
})

it('publishes a late CLI catalogue in the current generation', async () => {
  const onModelsUpdated = vi.fn()
  let finish!: (models: { id: string; label: string }[]) => void
  const pending = new Promise<{ id: string; label: string }[]>((resolve) => {
    finish = resolve
  })
  const settings = { antigravityEnabled: true, antigravityOptInAcceptedAt: 1 }
  let current = true
  const initial = await discoverAuthenticatedAntigravityCombinedModels(settings, {
    discoverAgy: () => pending,
    getSecretStore: () => null,
    timeoutMs: 5,
    isCurrent: () => current,
    onModelsUpdated
  })
  expect(initial).toEqual([])
  expect(onModelsUpdated).not.toHaveBeenCalled()
  finish([{ id: 'gemini-next-high', label: 'Gemini Next (High)' }])
  await vi.waitFor(() => expect(onModelsUpdated).toHaveBeenCalledOnce())
  expect(onModelsUpdated.mock.calls[0][0][0]).toEqual({
    id: 'gemini-next-high',
    label: 'Gemini Next (High)'
  })

  let finishStale!: typeof finish
  await discoverAuthenticatedAntigravityCombinedModels(settings, {
    discoverAgy: () =>
      new Promise((resolve) => {
        finishStale = resolve
      }),
    getSecretStore: () => null,
    timeoutMs: 5,
    isCurrent: () => current,
    onModelsUpdated
  })
  current = false
  finishStale([{ id: 'stale-high', label: 'Stale (High)' }])
  await Promise.resolve()
  expect(onModelsUpdated).toHaveBeenCalledOnce()
})
