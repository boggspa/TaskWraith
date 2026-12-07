import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const CSS_PATH = join(process.cwd(), 'src/renderer/src/assets/css/49-seasonal-touches.css')
const MAIN_CSS_PATH = join(process.cwd(), 'src/renderer/src/assets/main.css')

const css = (): string => readFileSync(CSS_PATH, 'utf8').split('\r\n').join('\n')
// Prettier single-quotes CSS attribute selectors, so also offer a quote-free view.
const plain = (): string => css().replace(/["']/g, '')

const ruleBody = (selector: string): string => {
  const source = css()
  const start = source.indexOf(selector + ' {')
  expect(start, 'missing rule ' + selector).toBeGreaterThanOrEqual(0)
  return source.slice(start, source.indexOf('}', start))
}

describe('seasonal touches CSS', () => {
  it('is registered from the main.css barrel', () => {
    expect(readFileSync(MAIN_CSS_PATH, 'utf8')).toContain(
      "@import url('./css/49-seasonal-touches.css')"
    )
  })

  it('never intercepts composer input except through the Hide snow pill', () => {
    expect(ruleBody('.seasonal-composer-decor')).toContain('pointer-events: none')
    expect(ruleBody('.seasonal-snowfall')).toContain('pointer-events: none')
    expect(ruleBody('.seasonal-frost')).toContain('pointer-events: none')
    expect(ruleBody('.seasonal-snow-bed')).toContain('pointer-events: none')
    expect(ruleBody('.seasonal-hide-snow-pill')).toContain('pointer-events: auto')
  })

  it('stays below composer popovers', () => {
    const body = ruleBody('.seasonal-composer-decor')
    const at = body.indexOf('z-index:')
    expect(at).toBeGreaterThanOrEqual(0)
    const zIndex = Number(
      body
        .slice(at + 8)
        .replace(/[^0-9]/g, ' ')
        .trim()
        .split(' ')[0]
    )
    expect(zIndex).toBeGreaterThan(0)
    expect(zIndex).toBeLessThan(30)
  })

  it('loops the snowfall forever so the idle pause only freezes it', () => {
    const body = ruleBody('.seasonal-flake')
    expect(body).toContain('seasonal-flake-fall')
    expect(body).toContain('infinite')
  })

  it('lets the focus "warm glass" recede win over the frost entrance', () => {
    const body = ruleBody('.seasonal-frost')
    expect(body).toContain('seasonal-frost-creep')
    expect(body).toContain('backwards')
    expect(css()).toContain(
      '.composer-area:focus-within > .seasonal-composer-decor .seasonal-frost'
    )
  })

  it('drops the snowfall under Reduce Motion, app setting and OS setting', () => {
    const source = plain()
    const appRule = source.indexOf('[data-reduce-motion=true] .seasonal-snowfall {')
    expect(appRule).toBeGreaterThanOrEqual(0)
    expect(source.slice(appRule, appRule + 120)).toContain('display: none;')
    const osRule = source.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(osRule).toBeGreaterThanOrEqual(0)
    expect(source.slice(osRule, osRule + 220)).toContain('.seasonal-snowfall {')
    expect(source.slice(osRule, osRule + 260)).toContain('display: none;')
  })

  it('flavours the chroma-free and terminal shells', () => {
    const source = plain()
    for (const shell of ['cursor', 'grok', 'obsidian', 'alabaster', 'terminal']) {
      expect(source).toContain('[data-shell=' + shell + ']')
    }
    const glyph = source.indexOf(
      '.seasonal-composer-decor[data-shell=terminal] .seasonal-flake::before {'
    )
    expect(glyph).toBeGreaterThanOrEqual(0)
    expect(source.slice(glyph, glyph + 90)).toContain('content: *;')
  })
})
