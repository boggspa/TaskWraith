import { describe, expect, it } from 'vitest'
import { getProviderOfferUnavailableReason } from './providerLabels'

describe('getProviderOfferUnavailableReason', () => {
  it('describes retired Gemini without conflating history with run management', () => {
    expect(getProviderOfferUnavailableReason('gemini')).toBe(
      'Gemini is retired for new runs; historical chats remain available.'
    )
  })

  it('explains the two AntiGravity setup routes', () => {
    expect(getProviderOfferUnavailableReason('antigravity')).toBe(
      'Set up the official AntiGravity CLI or a Gemini API key before running.'
    )
  })

  it('uses offer-policy language for any other rejected provider', () => {
    expect(getProviderOfferUnavailableReason('pi')).toBe(
      'Pi is not currently offered for new runs.'
    )
  })
})
