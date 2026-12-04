import { describe, expect, it, vi } from 'vitest'
import { LIVE_SELECTABLE_PROVIDER_IDS } from '../../shared/retiredProviders'
import { coerceProviderForPersistence } from './ProviderOfferPersistence'

describe('coerceProviderForPersistence', () => {
  const walled = {
    antigravityEnabled: false,
    antigravityOptInAcceptedAt: null
  }

  it('retains every static provider independently of run-management maturity', () => {
    for (const provider of LIVE_SELECTABLE_PROVIDER_IDS) {
      expect(coerceProviderForPersistence(provider, walled, () => false)).toBe(provider)
    }
  })

  it('retains AntiGravity through either independent admission lane', () => {
    expect(coerceProviderForPersistence('antigravity', walled, () => true)).toBe('antigravity')
    expect(
      coerceProviderForPersistence(
        'antigravity',
        {
          antigravityEnabled: true,
          antigravityOptInAcceptedAt: 1_700_000_000_000
        },
        () => false
      )
    ).toBe('antigravity')
  })

  it('keeps AntiGravity while normalizing retired providers', () => {
    const keyProbe = vi.fn(() => false)
    expect(coerceProviderForPersistence('antigravity', walled, keyProbe)).toBe('antigravity')
    expect(coerceProviderForPersistence('gemini', walled, keyProbe)).toBe('claude')
    expect(coerceProviderForPersistence('cursor', walled, keyProbe)).toBe('claude')
  })
})
