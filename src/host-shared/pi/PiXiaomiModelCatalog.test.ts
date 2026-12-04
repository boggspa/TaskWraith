import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { createPiXiaomiModelCatalog, PI_XIAOMI_ULTRASPEED_SPEC } from './PiXiaomiModelCatalog'
import { writePiXiaomiModelRegistration } from './PiXiaomiModelRegistration'

it('advertises UltraSpeed only for regions whose configured key receives the exact model', async () => {
  const fetchModels = vi.fn<typeof fetch>(async (url) =>
    Response.json({
      data: String(url).includes('-sgp.')
        ? [{ id: PI_XIAOMI_ULTRASPEED_SPEC.id }]
        : [{ id: 'mimo-v2.6-pro' }]
    })
  )
  const catalog = createPiXiaomiModelCatalog(fetchModels)
  const rows = await catalog((upstream) => (upstream.endsWith('-cn') ? null : upstream))
  expect(rows.map(({ id }) => id)).toEqual(['xiaomi-token-plan-sgp/mimo-v2.6-pro-ultraspeed'])
  expect(fetchModels).toHaveBeenCalledTimes(2)
  expect(fetchModels).toHaveBeenCalledWith(
    'https://token-plan-sgp.xiaomimimo.com/v1/models',
    expect.objectContaining({
      headers: { Authorization: 'Bearer xiaomi-token-plan-sgp' },
      redirect: 'error'
    })
  )
  await expect(catalog(() => null)).resolves.toEqual([])
})

it('registers the listed UltraSpeed id on its Pi region with documented text capability', async () => {
  const home = await mkdtemp(join(tmpdir(), 'tw-mimo-ultraspeed-'))
  const upstream = 'xiaomi-token-plan-sgp'
  try {
    expect(
      writePiXiaomiModelRegistration({
        isolatedHomeDir: home,
        upstream,
        modelId: PI_XIAOMI_ULTRASPEED_SPEC.id
      })
    ).toBe(true)
    const config = JSON.parse(await readFile(join(home, 'models.json'), 'utf8'))
    expect(config.providers[upstream].models).toEqual([
      expect.objectContaining({
        id: 'mimo-v2.6-pro-ultraspeed',
        input: ['text'],
        contextWindow: 1_048_576,
        maxTokens: 131_072
      })
    ])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
