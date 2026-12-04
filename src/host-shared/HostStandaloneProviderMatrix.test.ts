import { describe, expect, it } from 'vitest'

import { LIVE_SELECTABLE_PROVIDER_IDS } from '../shared/retiredProviders'
import { PI_UPSTREAM_KEY_ENV } from './pi/PiModelPolicy'
import {
  hostStandaloneAntigravityStatus,
  hostStandaloneComposedProviderIds,
  hostStandaloneProviderMatrix
} from './HostStandaloneProviderMatrix'

describe('HostStandaloneProviderMatrix', () => {
  it('composes the live-selectable set once in canonical order', () => {
    expect(hostStandaloneComposedProviderIds()).toEqual([
      ...LIVE_SELECTABLE_PROVIDER_IDS
    ])

    const liveRows = hostStandaloneProviderMatrix().filter((row) => row.kind === 'live')
    expect(liveRows.map((row) => row.providerId)).toEqual([...LIVE_SELECTABLE_PROVIDER_IDS])
    expect(liveRows.every((row) => row.standaloneHost === 'composed')).toBe(true)
  })

  it('projects AntiGravity as a live standalone CLI provider', () => {
    const status = hostStandaloneAntigravityStatus()
    expect(status).toMatchObject({
      providerId: 'antigravity',
      kind: 'live',
      standaloneHost: 'composed',
      run: 'available'
    })
    expect(status.detail).toMatch(/official CLI/)

    const row = hostStandaloneProviderMatrix().find((entry) => entry.providerId === 'antigravity')
    expect(row).toMatchObject({
      providerId: 'antigravity',
      kind: 'live',
      standaloneHost: 'composed',
      run: 'available',
      catalogManualFlow: true,
      envKeys: []
    })
    expect(LIVE_SELECTABLE_PROVIDER_IDS[2]).toBe('antigravity')
  })

  it('advertises Grok manual login plus env-key alternative without inventing a Pi login', () => {
    const grok = hostStandaloneProviderMatrix().find((row) => row.providerId === 'grok')
    expect(grok).toMatchObject({
      kind: 'live',
      standaloneHost: 'composed',
      run: 'available',
      catalogManualFlow: true,
      envKeys: ['XAI_API_KEY', 'GROK_API_KEY']
    })
    expect(grok?.detail).toMatch(/grok login/)
    expect(grok?.detail).toMatch(/XAI_API_KEY/)

    const pi = hostStandaloneProviderMatrix().find((row) => row.providerId === 'pi')
    expect(pi).toMatchObject({
      kind: 'live',
      standaloneHost: 'composed',
      run: 'available',
      catalogManualFlow: false
    })
    expect(pi?.envKeys).toEqual(Object.values(PI_UPSTREAM_KEY_ENV))
    expect(pi?.detail).toMatch(/No terminal login/)

    const ollama = hostStandaloneProviderMatrix().find((row) => row.providerId === 'ollama')
    expect(ollama).toMatchObject({
      kind: 'live',
      standaloneHost: 'composed',
      run: 'available',
      catalogManualFlow: true,
      envKeys: []
    })
    expect(ollama?.detail).toMatch(/ollama signin/)
    expect(ollama?.detail).toMatch(/OLLAMA_API_KEY/)
  })

  it('omits retired Cursor from the standalone provider matrix and composition', () => {
    expect(hostStandaloneProviderMatrix().some((row) => row.providerId === 'cursor')).toBe(false)
    expect(hostStandaloneComposedProviderIds()).not.toContain('cursor')
  })
})
