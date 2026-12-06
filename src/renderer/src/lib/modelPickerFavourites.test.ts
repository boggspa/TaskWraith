import { describe, expect, it } from 'vitest'
import { providerModelRouteId } from '../../../shared/providerModelRoute'
import {
  favouriteModelKey,
  isFavouriteModel,
  toggleFavouriteModelKey
} from './modelPickerFavourites'

describe('modelPickerFavourites', () => {
  it('normalizes routed model ids to the underlying wire model key', () => {
    const routed = providerModelRouteId({
      provider: 'claude',
      source: 'cli',
      accountId: 'boggspa',
      connectionRevision: '0123456789abcdef01234567',
      modelId: 'claude-opus-5-5'
    })
    expect(favouriteModelKey('antigravity', 'gemini-4-neon')).toBe('antigravity:gemini-4-neon')
    expect(favouriteModelKey('claude', routed)).toBe(favouriteModelKey('claude', 'claude-opus-5-5'))
  })

  it('toggles a model in and out of favourites without duplicates', () => {
    const added = toggleFavouriteModelKey([], 'antigravity', 'gemini-4-neon')
    expect(added).toEqual(['antigravity:gemini-4-neon'])
    expect(isFavouriteModel(new Set(added), 'antigravity', 'gemini-4-neon')).toBe(true)

    const removed = toggleFavouriteModelKey(added, 'antigravity', 'gemini-4-neon')
    expect(removed).toEqual([])
    expect(isFavouriteModel(new Set(removed), 'antigravity', 'gemini-4-neon')).toBe(false)
  })
})
