import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { ANTIGRAVITY_GEMINI_API_MODEL_ID_PREFIX } from '../../shared/antigravityGeminiApiModelNaming'
import { readHostStandaloneAntigravityInventory } from './HostStandaloneAntigravityCatalog'

const profiles: string[] = []

const ARGON_AGY_ROWS = ['high', 'medium', 'low'].map((effort) => ({
  modelId: `gemini-4-argon-${effort}`,
  label: `gemini-4-argon-${effort}`
}))

function profile(settings: Record<string, unknown>): string {
  const path = mkdtempSync(join(tmpdir(), 'host-antigravity-catalog-'))
  profiles.push(path)
  writeFileSync(join(path, 'settings.json'), JSON.stringify(settings), { mode: 0o600 })
  writeFileSync(
    join(path, 'antigravity-gemini-api-key.json'),
    JSON.stringify({
      schemaVersion: 1,
      purpose: 'taskwraith:antigravity-gemini-api-key-envelope:v1',
      updatedAt: '2026-08-30T23:00:00.000Z',
      encryptedPayload: 'AAAA'
    }),
    { mode: 0o600 }
  )
  return path
}

afterEach(() => {
  while (profiles.length > 0) rmSync(profiles.pop()!, { recursive: true, force: true })
})

describe('readHostStandaloneAntigravityInventory', () => {
  it('publishes consented AGY floor rows and configured API rows without reading a key', () => {
    const path = profile({
      antigravityEnabled: true,
      antigravityOptInAcceptedAt: 1_700_000_000_000,
      antigravityGeminiApiDisclosureAcceptedAt: 1_700_000_000_001
    })

    const rows = readHostStandaloneAntigravityInventory(path, { agyBinaryAvailable: true })

    expect(rows).toHaveLength(46)
    expect(rows.map((row) => row.modelId)).toEqual(
      expect.arrayContaining([
        'gemini-4-argon-high',
        'gemini-4-argon-medium',
        'gemini-4-argon-low',
        'gemini-api:gemini-4-argon',
        'gemini-4-neon-xhigh',
        'gemini-4-carbon-high',
        'gemini-4-hydrogen-xhigh',
        'gemini-api:gemini-4-neon',
        'gemini-api:gemini-4-carbon',
        'gemini-api:gemini-4-hydrogen',
        'gemini-3.8-flash-high',
        'gemini-3.8-flash-medium',
        'gemini-3.8-flash-low',
        'gemini-3.7-flash-high',
        'claude-opus-5-5-high',
        'claude-sonnet-5-5-low',
        `${ANTIGRAVITY_GEMINI_API_MODEL_ID_PREFIX}gemini-3.6-flash`,
        `${ANTIGRAVITY_GEMINI_API_MODEL_ID_PREFIX}gemini-3.1-flash-lite`
      ])
    )
  })

  it('prefers main-written live AGY rows without appending the static AGY floor', () => {
    const path = profile({
      antigravityEnabled: true,
      antigravityOptInAcceptedAt: 1_700_000_000_000,
      antigravityGeminiApiDisclosureAcceptedAt: 1_700_000_000_001
    })
    writeFileSync(
      join(path, 'antigravity-combined-models.json'),
      JSON.stringify({
        version: 1,
        updatedAt: '2026-08-30T23:01:00.000Z',
        models: [
          { id: 'agy-live', label: 'AGY Live' },
          { id: 'gemini-api:gemini-4.0-flash', label: '4.0 Flash' },
          { id: 'gemini-api:not safe!', label: 'Ignored' }
        ]
      }),
      { mode: 0o600 }
    )

    const rows = readHostStandaloneAntigravityInventory(path, { agyBinaryAvailable: true })

    expect(rows[0]).toEqual({ modelId: 'agy-live', label: 'AGY Live' })
    expect(rows).toEqual(expect.arrayContaining(ARGON_AGY_ROWS))
    expect(rows).toContainEqual({ modelId: 'gemini-api:gemini-4.0-flash', label: '4.0 Flash' })
    expect(rows.map((row) => row.modelId)).not.toContain('gemini-api:not safe!')
    expect(rows.map((row) => row.modelId)).not.toContain('gemini-3.7-flash-high')
    expect(rows.map((row) => row.modelId)).not.toContain('flash-3.7')
  })

  it('prefers the authenticated AGY cache without appending the static AGY floor', () => {
    const path = profile({
      antigravityEnabled: true,
      antigravityOptInAcceptedAt: 1_700_000_000_000
    })
    writeFileSync(
      join(path, 'antigravity-agy-models.json'),
      JSON.stringify({
        version: 1,
        updatedAt: '2026-08-30T23:01:00.000Z',
        models: [{ id: 'gemini-live', label: 'Gemini Live' }]
      }),
      { mode: 0o600 }
    )

    const rows = readHostStandaloneAntigravityInventory(path, { agyBinaryAvailable: true })

    expect(rows).toEqual([{ modelId: 'gemini-live', label: 'Gemini Live' }, ...ARGON_AGY_ROWS])
  })

  it('does not publish AGY rows without its binary and does not publish API rows without disclosure', () => {
    const noBinary = profile({
      antigravityEnabled: true,
      antigravityOptInAcceptedAt: 1_700_000_000_000,
      antigravityGeminiApiDisclosureAcceptedAt: 1_700_000_000_001
    })
    const apiOnly = readHostStandaloneAntigravityInventory(noBinary, {
      agyBinaryAvailable: false
    })
    expect(apiOnly.map((row) => row.modelId)).not.toContain('gemini-3.8-flash-high')
    expect(apiOnly.map((row) => row.modelId)).not.toContain('gemini-3.7-flash-high')
    expect(apiOnly.some((row) => row.modelId.startsWith('gemini-4-argon-'))).toBe(false)
    expect(apiOnly.map((row) => row.modelId)).toContain('gemini-api:gemini-4-argon')
    expect(apiOnly.map((row) => row.modelId)).toContain('gemini-api:gemini-3.6-flash')

    const noDisclosure = profile({
      antigravityEnabled: true,
      antigravityOptInAcceptedAt: 1_700_000_000_000
    })
    const agyOnly = readHostStandaloneAntigravityInventory(noDisclosure, {
      agyBinaryAvailable: true
    })
    expect(agyOnly.map((row) => row.modelId)).toContain('gemini-3.8-flash-high')
    expect(agyOnly.map((row) => row.modelId)).toContain('gemini-3.7-flash-high')
    expect(agyOnly.some((row) => row.modelId.startsWith('gemini-api:'))).toBe(false)
  })

  it('strips antigravity-acp: from combined-cache AGY rows and leaves API rows prefixed', () => {
    const path = profile({
      antigravityEnabled: true,
      antigravityOptInAcceptedAt: 1_700_000_000_000,
      antigravityGeminiApiDisclosureAcceptedAt: 1_700_000_000_001
    })
    writeFileSync(
      join(path, 'antigravity-combined-models.json'),
      JSON.stringify({
        version: 1,
        updatedAt: '2026-08-30T23:01:00.000Z',
        models: [
          { id: 'antigravity-acp:agy-live', label: 'AGY Live' },
          { id: 'gemini-api:gemini-4.0-flash', label: '4.0 Flash' },
          { id: 'gemini-api:not safe!', label: 'Ignored' }
        ]
      }),
      { mode: 0o600 }
    )

    const rows = readHostStandaloneAntigravityInventory(path, { agyBinaryAvailable: true })

    expect(rows[0]).toEqual({ modelId: 'agy-live', label: 'AGY Live' })
    expect(rows.map((row) => row.modelId)).not.toContain('antigravity-acp:agy-live')
    expect(rows).toContainEqual({ modelId: 'gemini-api:gemini-4.0-flash', label: '4.0 Flash' })
    expect(rows.map((row) => row.modelId)).not.toContain('gemini-api:not safe!')
    expect(rows.map((row) => row.modelId)).not.toContain('gemini-3.7-flash-high')
  })

  it('strips antigravity-acp: from the authenticated AGY cache', () => {
    const path = profile({
      antigravityEnabled: true,
      antigravityOptInAcceptedAt: 1_700_000_000_000
    })
    writeFileSync(
      join(path, 'antigravity-agy-models.json'),
      JSON.stringify({
        version: 1,
        updatedAt: '2026-08-30T23:01:00.000Z',
        models: [{ id: 'antigravity-acp:gemini-live', label: 'antigravity-acp:gemini-live' }]
      }),
      { mode: 0o600 }
    )

    const rows = readHostStandaloneAntigravityInventory(path, { agyBinaryAvailable: true })

    expect(rows).toEqual([{ modelId: 'gemini-live', label: 'gemini-live' }, ...ARGON_AGY_ROWS])
    expect(rows.map((row) => row.modelId)).not.toContain('antigravity-acp:gemini-live')
  })

  it('switch-OFF bare ids stay byte-identical to the stripped switch-ON projection', () => {
    const settings = {
      antigravityEnabled: true,
      antigravityOptInAcceptedAt: 1_700_000_000_000,
      antigravityGeminiApiDisclosureAcceptedAt: 1_700_000_000_001
    }
    const offPath = profile(settings)
    writeFileSync(
      join(offPath, 'antigravity-combined-models.json'),
      JSON.stringify({
        version: 1,
        updatedAt: '2026-08-30T23:01:00.000Z',
        models: [
          { id: 'agy-live', label: 'AGY Live' },
          { id: 'gemini-api:gemini-4.0-flash', label: '4.0 Flash' }
        ]
      }),
      { mode: 0o600 }
    )
    const onPath = profile(settings)
    writeFileSync(
      join(onPath, 'antigravity-combined-models.json'),
      JSON.stringify({
        version: 1,
        updatedAt: '2026-08-30T23:01:00.000Z',
        models: [
          { id: 'antigravity-acp:agy-live', label: 'AGY Live' },
          { id: 'gemini-api:gemini-4.0-flash', label: '4.0 Flash' }
        ]
      }),
      { mode: 0o600 }
    )

    const offRows = readHostStandaloneAntigravityInventory(offPath, { agyBinaryAvailable: true })
    const onRows = readHostStandaloneAntigravityInventory(onPath, { agyBinaryAvailable: true })
    expect(onRows).toEqual(offRows)
    expect(offRows[0]).toEqual({ modelId: 'agy-live', label: 'AGY Live' })
    expect(offRows).toContainEqual({
      modelId: 'gemini-api:gemini-4.0-flash',
      label: '4.0 Flash'
    })
  })
})
