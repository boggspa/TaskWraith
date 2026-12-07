import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

import { SeasonalComposerDecor } from './SeasonalComposerDecor'
import { SeasonalTouchesSettingRow } from './SeasonalTouchesSettingRow'
import { SEASONAL_TOUCHES_ENABLED_KEY } from '../lib/seasonalTouches'

const atLocal = (year: number, month: number, day: number): void => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(year, month - 1, day, 12))
}

const stubStorage = (values: Record<string, string>): void => {
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => values[key] ?? null,
      setItem: (key: string, value: string) => {
        values[key] = value
      },
      removeItem: (key: string) => {
        delete values[key]
      }
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  })
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('SeasonalComposerDecor', () => {
  it('mounts an inert decoration layer in season', () => {
    atLocal(2026, 12, 6)
    const markup = renderToStaticMarkup(<SeasonalComposerDecor />)
    expect(markup).toContain('class="seasonal-composer-decor"')
    expect(markup).toContain('data-season="winter"')
    expect(markup).toContain('data-variant="live"')
  })

  it('renders nothing out of season', () => {
    atLocal(2027, 3, 14)
    expect(renderToStaticMarkup(<SeasonalComposerDecor />)).toBe('')
  })

  it('renders nothing when Seasonal touches is switched off', () => {
    atLocal(2026, 12, 24)
    stubStorage({ [SEASONAL_TOUCHES_ENABLED_KEY]: '0' })
    expect(renderToStaticMarkup(<SeasonalComposerDecor />)).toBe('')
  })

  it('marks the Settings preview variant', () => {
    atLocal(2026, 12, 24)
    expect(renderToStaticMarkup(<SeasonalComposerDecor variant="preview" />)).toContain(
      'data-variant="preview"'
    )
  })
})

describe('SeasonalTouchesSettingRow', () => {
  it('describes the season window and defaults on', () => {
    atLocal(2026, 12, 6)
    const markup = renderToStaticMarkup(<SeasonalTouchesSettingRow />)
    expect(markup).toContain('Seasonal touches')
    expect(markup).toContain('Small holiday details through Jan 1')
    expect(markup).toMatch(/<input type="checkbox" checked=""/)
  })

  it('reflects the off preference and the out-of-season copy', () => {
    atLocal(2027, 6, 1)
    stubStorage({ [SEASONAL_TOUCHES_ENABLED_KEY]: '0' })
    const markup = renderToStaticMarkup(<SeasonalTouchesSettingRow />)
    expect(markup).toContain('back on Dec 1')
    expect(markup).not.toContain('checked=""')
  })
})
