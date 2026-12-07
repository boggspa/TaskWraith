import { describe, expect, it } from 'vitest'
import {
  ANTIGRAVITY_COMPOSER_PREVIEW_META,
  ANTIGRAVITY_COMPOSER_STYLE,
  formatAntigravityComposerChip,
  isAntigravityComposerStyle
} from './antigravityComposerShell'

describe('antigravityComposerShell', () => {
  it('matches only the canonical antigravity composer style token', () => {
    expect(isAntigravityComposerStyle(ANTIGRAVITY_COMPOSER_STYLE)).toBe(true)
    expect(isAntigravityComposerStyle('default')).toBe(false)
    expect(isAntigravityComposerStyle('gemini')).toBe(false)
    expect(isAntigravityComposerStyle(null)).toBe(false)
    expect(isAntigravityComposerStyle(undefined)).toBe(false)
  })

  it('formats space-separated model + reasoning chip text without middots', () => {
    expect(formatAntigravityComposerChip('Gemini 4 Neon', 'Extra High')).toBe(
      'Gemini 4 Neon Extra High'
    )
    expect(formatAntigravityComposerChip('Gemini 4 Carbon', 'High')).toBe('Gemini 4 Carbon High')
    expect(formatAntigravityComposerChip('Gemini 4 Neon', '')).toBe('Gemini 4 Neon')
  })

  it('exposes screenshot-matched preview metadata', () => {
    expect(ANTIGRAVITY_COMPOSER_PREVIEW_META).toEqual({
      providerLabel: 'AntiGravity',
      modelLabel: 'Gemini 4 Neon',
      permissionLabel: 'Turbo',
      placeholder: 'Ask anything, @ to mention, / for actions'
    })
  })
})
