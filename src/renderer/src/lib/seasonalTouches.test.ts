import { describe, expect, it } from 'vitest'

import {
  SEASONAL_SNOW_HIDDEN_KEY,
  SEASONAL_TOUCHES_ENABLED_KEY,
  buildFrostStrokes,
  buildSnowBedPath,
  buildSnowFlakes,
  cssColorAlpha,
  isPaintedStyle,
  msUntilSeasonRecheck,
  pickSeasonalTargets,
  readSeasonalTouchesEnabled,
  readSnowHidden,
  resolveActiveSeason,
  seasonEndLabel,
  seasonOccurrenceKey,
  writeSeasonalTouchesEnabled,
  writeSnowHidden,
  type SeasonalShellCandidate
} from './seasonalTouches'

const memoryStorage = (): Storage => {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, String(value))
  }
}

const local = (year: number, month: number, day: number, hour = 12): Date =>
  new Date(year, month - 1, day, hour)

describe('seasonal window', () => {
  it('is winter from Dec 1 through Jan 1 inclusive, local calendar', () => {
    expect(resolveActiveSeason(local(2026, 11, 30, 23))).toBeNull()
    expect(resolveActiveSeason(local(2026, 12, 1, 0))).toBe('winter')
    expect(resolveActiveSeason(local(2026, 12, 6))).toBe('winter')
    expect(resolveActiveSeason(local(2026, 12, 31, 23))).toBe('winter')
    expect(resolveActiveSeason(local(2027, 1, 1, 23))).toBe('winter')
    expect(resolveActiveSeason(local(2027, 1, 2, 0))).toBeNull()
    expect(resolveActiveSeason(local(2027, 7, 4))).toBeNull()
  })

  it('labels the last day for the Settings copy', () => {
    expect(seasonEndLabel('winter')).toBe('Jan 1')
  })

  it('keys one occurrence across the year boundary', () => {
    expect(seasonOccurrenceKey('winter', local(2026, 12, 24))).toBe('winter-2026')
    expect(seasonOccurrenceKey('winter', local(2027, 1, 1))).toBe('winter-2026')
  })

  it('rechecks at local midnight, bounded', () => {
    const late = local(2026, 12, 31, 23)
    const wait = msUntilSeasonRecheck(late)
    expect(wait).toBeGreaterThan(59 * 60 * 1000)
    expect(wait).toBeLessThanOrEqual(61 * 60 * 1000)
    expect(msUntilSeasonRecheck(local(2026, 12, 6, 1))).toBe(6 * 60 * 60 * 1000)
  })
})

describe('device-local preference', () => {
  it('defaults on and only an explicit off disables', () => {
    const storage = memoryStorage()
    expect(readSeasonalTouchesEnabled(storage)).toBe(true)
    expect(readSeasonalTouchesEnabled(null)).toBe(true)
    writeSeasonalTouchesEnabled(storage, false)
    expect(storage.getItem(SEASONAL_TOUCHES_ENABLED_KEY)).toBe('0')
    expect(readSeasonalTouchesEnabled(storage)).toBe(false)
    writeSeasonalTouchesEnabled(storage, true)
    expect(readSeasonalTouchesEnabled(storage)).toBe(true)
  })

  it('remembers "Hide snow" for one season occurrence only', () => {
    const storage = memoryStorage()
    writeSnowHidden(storage, 'winter-2026', true)
    expect(readSnowHidden(storage, 'winter-2026')).toBe(true)
    expect(readSnowHidden(storage, 'winter-2027')).toBe(false)
    writeSnowHidden(storage, 'winter-2026', false)
    expect(storage.getItem(SEASONAL_SNOW_HIDDEN_KEY)).toBeNull()
  })

  it('survives a throwing storage', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
      removeItem: () => {
        throw new Error('denied')
      }
    }
    expect(readSeasonalTouchesEnabled(broken)).toBe(true)
    expect(() => writeSeasonalTouchesEnabled(broken, false)).not.toThrow()
  })
})

describe('seeded geometry', () => {
  it('builds the same snowfall every time, already mid-fall', () => {
    const flakes = buildSnowFlakes(38)
    expect(flakes).toEqual(buildSnowFlakes(38))
    expect(flakes).toHaveLength(38)
    for (const flake of flakes) {
      expect(flake.left).toBeGreaterThanOrEqual(0)
      expect(flake.left).toBeLessThanOrEqual(100)
      expect(flake.delay).toBeLessThanOrEqual(0)
      expect(-flake.delay).toBeLessThanOrEqual(flake.duration)
      expect(flake.opacity).toBeGreaterThan(0)
      expect(flake.opacity).toBeLessThanOrEqual(1)
    }
  })

  it('rests the snow bed on the top edge and hugs rounded corners', () => {
    const bed = buildSnowBedPath(400, { radius: 16, depth: 6 })
    expect(bed.width).toBe(400)
    expect(bed.path.startsWith('M0 ')).toBe(true)
    expect(bed.path.endsWith('Z')).toBe(true)
    const points = bed.path
      .replace(/[MZ]/g, '')
      .split(' L')
      .map((pair) => pair.trim().split(' ').map(Number))
    const top = points.slice(0, points.length / 2)
    // Every top point lies within the box and above (or on) its underside.
    for (const [x, y] of top) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(400)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThan(bed.height)
    }
    // The middle rests on the rest line; the corners drop with the radius.
    const middle = points[points.length - 1 - Math.floor(top.length / 2)]
    expect(middle[1]).toBeCloseTo(bed.restLine + 1.5, 5)
    const cornerUnderside = points[points.length - 1]
    expect(cornerUnderside[1]).toBeGreaterThan(bed.restLine + 1.5)
  })

  it('quantises the terminal bed into steps', () => {
    const bed = buildSnowBedPath(120, { radius: 0, depth: 6, step: 2 })
    const tops = bed.path
      .replace(/[MZ]/g, '')
      .split(' L')
      .slice(0, 61)
      .map((pair) => Number(pair.trim().split(' ')[1]))
    for (const y of tops) expect(Number.isInteger(y)).toBe(true)
  })

  it('returns no path for a sliver', () => {
    expect(buildSnowBedPath(4).path).toBe('')
  })

  it('builds deterministic frost strokes inside the corner box', () => {
    const strokes = buildFrostStrokes(70)
    expect(strokes).toEqual(buildFrostStrokes(70))
    for (const stroke of strokes) {
      expect(stroke.x1).toBeGreaterThanOrEqual(0)
      expect(stroke.y1).toBeGreaterThanOrEqual(0)
      expect(stroke.x1).toBeLessThanOrEqual(100)
      expect(stroke.y1).toBeLessThanOrEqual(100)
    }
  })
})

const candidate = (
  role: SeasonalShellCandidate['role'],
  rect: SeasonalShellCandidate['rect'],
  painted = true,
  radius = 16
): SeasonalShellCandidate => ({ role, rect, painted, radius })

describe('shell-agnostic target picking', () => {
  it('frosts the painted surface and snows on it when nothing sits above', () => {
    const surface = candidate('surface', { left: 20, top: 40, width: 800, height: 96 })
    const wrap = candidate('textarea-wrap', { left: 30, top: 48, width: 780, height: 40 }, false)
    expect(pickSeasonalTargets([surface, wrap])).toEqual({ body: surface, top: surface })
  })

  it('keeps frost on a single-layer shell when the inner pill is small', () => {
    const surface = candidate('surface', { left: 20, top: 40, width: 800, height: 96 })
    const pill = candidate('textarea-wrap', { left: 30, top: 48, width: 420, height: 40 })
    expect(pickSeasonalTargets([surface, pill])).toEqual({ body: surface, top: surface })
  })

  it('uses the painted capsule when the surface is transparent (Gemini family)', () => {
    const surface = candidate('surface', { left: 20, top: 40, width: 800, height: 120 }, false)
    const capsule = candidate('textarea-wrap', { left: 20, top: 40, width: 800, height: 60 })
    expect(pickSeasonalTargets([surface, capsule])).toEqual({ body: capsule, top: capsule })
  })

  it('settles snow on a wrapping above-row housing', () => {
    const stack = candidate('stack', { left: 10, top: 0, width: 820, height: 150 })
    const surface = candidate('surface', { left: 16, top: 44, width: 808, height: 100 })
    expect(pickSeasonalTargets([stack, surface])).toEqual({ body: surface, top: stack })
  })

  it('frosts the inner glass and snows on the housing (Antigravity layout)', () => {
    const housing = candidate('surface', { left: 10, top: 0, width: 820, height: 150 }, true, 22)
    const glass = candidate(
      'inner-module',
      { left: 15, top: 44, width: 810, height: 100 },
      true,
      17
    )
    const wrap = candidate('textarea-wrap', { left: 20, top: 50, width: 790, height: 30 }, false)
    expect(pickSeasonalTargets([housing, glass, wrap])).toEqual({ body: glass, top: housing })
  })

  it('ignores narrow tabs, chips and rows below the body', () => {
    const surface = candidate('surface', { left: 0, top: 50, width: 800, height: 100 })
    const tab = candidate('above-bar', { left: 0, top: 20, width: 220, height: 28 })
    const below = candidate('above-bar', { left: 0, top: 160, width: 800, height: 28 })
    expect(pickSeasonalTargets([tab, surface, below]).top).toBe(surface)
  })

  it('decorates nothing when the shell paints no container (Satellite)', () => {
    const surface = candidate('surface', { left: 0, top: 50, width: 800, height: 100 }, false)
    const wrap = candidate('textarea-wrap', { left: 0, top: 50, width: 800, height: 40 }, false)
    expect(pickSeasonalTargets([surface, wrap])).toEqual({ body: null, top: null })
  })
})

describe('painted-style detection', () => {
  it('parses alpha from computed colours', () => {
    expect(cssColorAlpha('transparent')).toBe(0)
    expect(cssColorAlpha('rgba(0, 0, 0, 0)')).toBe(0)
    expect(cssColorAlpha('rgba(10, 10, 10, 0.4)')).toBe(0.4)
    expect(cssColorAlpha('rgb(10 10 10 / 50%)')).toBe(0.5)
    expect(cssColorAlpha('rgb(10, 10, 10)')).toBe(1)
  })

  it('reads fills, gradients, borders and shadows as a container', () => {
    expect(isPaintedStyle({ backgroundColor: 'rgba(0, 0, 0, 0)' })).toBe(false)
    expect(isPaintedStyle({ backgroundColor: 'rgb(20, 20, 22)' })).toBe(true)
    expect(isPaintedStyle({ backgroundImage: 'linear-gradient(red, blue)' })).toBe(true)
    expect(
      isPaintedStyle({
        borderTopWidth: '1px',
        borderTopStyle: 'solid',
        borderTopColor: 'rgba(255, 255, 255, 0.12)'
      })
    ).toBe(true)
    expect(isPaintedStyle({ boxShadow: '0 6px 30px rgba(0, 0, 0, 0.4)' })).toBe(true)
    expect(isPaintedStyle({ backgroundColor: 'rgb(20, 20, 22)', display: 'none' })).toBe(false)
    expect(isPaintedStyle({ backgroundColor: 'rgb(20, 20, 22)', opacity: '0' })).toBe(false)
  })
})
