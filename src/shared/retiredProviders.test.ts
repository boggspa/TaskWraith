import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROVIDER,
  RETIRED_PROVIDER_IDS,
  coerceLiveProvider,
  isEnsembleSeatProvider,
  isLiveSelectableProvider,
  LIVE_SELECTABLE_PROVIDER_IDS,
  isRetiredProvider,
  ANTIGRAVITY_PROVIDER_ID,
} from './retiredProviders'

describe('retiredProviders', () => {
  it('retains Gemini and Cursor as retired identities', () => {
    expect([...RETIRED_PROVIDER_IDS]).toEqual(['gemini', 'cursor'])
  })

  it('uses claude as the structural default', () => {
    expect(DEFAULT_PROVIDER).toBe('claude')
    // The default must never itself be a retired provider.
    expect(isRetiredProvider(DEFAULT_PROVIDER)).toBe(false)
  })

  it('isRetiredProvider only flags retired ids', () => {
    expect(isRetiredProvider('gemini')).toBe(true)
    expect(isRetiredProvider('cursor')).toBe(true)
    expect(isRetiredProvider('claude')).toBe(false)
    expect(isRetiredProvider('codex')).toBe(false)
    expect(isRetiredProvider(null)).toBe(false)
    expect(isRetiredProvider(undefined)).toBe(false)
    expect(isRetiredProvider('')).toBe(false)
  })

  it('coerceLiveProvider passes through live providers unchanged', () => {
    expect(coerceLiveProvider('codex')).toBe('codex')
    expect(coerceLiveProvider('claude')).toBe('claude')
    expect(coerceLiveProvider('kimi')).toBe('kimi')
    expect(coerceLiveProvider('grok')).toBe('grok')
  })

  it('keeps one canonical live-selection set', () => {
    expect(LIVE_SELECTABLE_PROVIDER_IDS).toEqual([
      'codex',
      'claude',
      'antigravity',
      'kimi',
      'grok',
      'ollama',
      'pi',
      'mistral',
      'muse',
      'devin'
    ])
    expect(isLiveSelectableProvider('pi')).toBe(true)
    expect(isLiveSelectableProvider('devin')).toBe(true)
    expect(isLiveSelectableProvider('mistral')).toBe(true)
    expect(isLiveSelectableProvider('muse')).toBe(true)
    expect(isLiveSelectableProvider('codex')).toBe(true)
    expect(isLiveSelectableProvider('cursor')).toBe(false)
    expect(isLiveSelectableProvider('gemini')).toBe(false)
  })

  it('coerceLiveProvider migrates retired/empty/missing to the default', () => {
    expect(coerceLiveProvider('gemini')).toBe(DEFAULT_PROVIDER)
    expect(coerceLiveProvider('cursor')).toBe(DEFAULT_PROVIDER)
    expect(coerceLiveProvider(null)).toBe(DEFAULT_PROVIDER)
    expect(coerceLiveProvider(undefined)).toBe(DEFAULT_PROVIDER)
    expect(coerceLiveProvider('')).toBe(DEFAULT_PROVIDER)
  })
})

describe('AntiGravity provider intent', () => {
  it('is a featured live provider with a distinct identity from retired Gemini', () => {
    expect(ANTIGRAVITY_PROVIDER_ID).toBe('antigravity')
    expect(LIVE_SELECTABLE_PROVIDER_IDS.slice(0, 3)).toEqual(['codex', 'claude', 'antigravity'])
    expect(isLiveSelectableProvider(ANTIGRAVITY_PROVIDER_ID)).toBe(true)
    expect(isEnsembleSeatProvider(ANTIGRAVITY_PROVIDER_ID)).toBe(true)
    expect(isRetiredProvider(ANTIGRAVITY_PROVIDER_ID)).toBe(false)
    expect(isRetiredProvider('gemini')).toBe(true)
  })
})
