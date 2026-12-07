import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import React from 'react'
import type { ComposerStyle } from '../../../main/store/types'
import { ComposerShellPreview, getComposerPreviewMeta } from '../components/ComposerShellPreview'
import { composerVoicePlacementForStyle } from '../lib/composerVoicePlacement'
import { formatComposerModelChip } from '../lib/composerChipFormat'
import { composerGitActionUsesCommitIcon } from '../lib/composerGitActionIcon'
import { ANTIGRAVITY_COMPOSER_STYLE } from '../lib/antigravityComposerShell'

const assetsDir = join(process.cwd(), 'src/renderer/src/assets')
const readCss = (relPath: string): string =>
  readFileSync(join(assetsDir, relPath), 'utf8').replace(/\r\n/g, '\n')

const GUARD_RE = /\[data-composer-style=['"]antigravity['"]\]/

const splitTopLevel = (list: string): string[] => {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const ch of list) {
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (ch === ',' && depth === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += ch
  }
  parts.push(current)
  return parts
}

const selectorsOf = (css: string): string[] => {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors: string[] = []
  for (const rule of withoutComments.split('}')) {
    const brace = rule.indexOf('{')
    if (brace < 0) continue
    for (const selector of splitTopLevel(rule.slice(0, brace))) {
      const trimmed = selector.replace(/\s+/g, ' ').trim()
      if (trimmed) selectors.push(trimmed)
    }
  }
  return selectors
}

describe('AntiGravity composer shell CSS & component parity', () => {
  it('is imported by main.css', () => {
    const mainCss = readCss('main.css')
    expect(mainCss).toContain("@import url('./css/48-antigravity-composer-shell.css');")
  })

  it('scopes every selector strictly to [data-composer-style=antigravity] and names no other shell', () => {
    const css = readCss('css/48-antigravity-composer-shell.css')
    const selectors = selectorsOf(css)
    expect(selectors.length).toBeGreaterThan(25)
    for (const selector of selectors) {
      expect(selector, selector).toMatch(GUARD_RE)
    }
    for (const otherShell of [
      'default',
      'codex',
      'chatgpt',
      'claude',
      'cursor',
      'grok',
      'gemini',
      'kimi',
      'modular',
      'terminal',
      'stub',
      'satellite',
      'obsidian',
      'alabaster'
    ]) {
      expect(css).not.toMatch(new RegExp(`\\[data-composer-style=['"]${otherShell}['"]\\]`))
    }
  })

  it('establishes the concentric double-layer geometry and seasonal-touches hooks', () => {
    const css = readCss('css/48-antigravity-composer-shell.css')
    expect(css).toContain('--ag-shell-outer-radius: 22px;')
    expect(css).toContain('--ag-shell-inner-radius: 17px;')
    expect(css).toContain('overflow: visible;')
    expect(css).toContain('overflow: hidden;')
    expect(css).toContain('.app-transcript.welcome-mode')
    expect(css).toContain('order: -1;')
    expect(css).toMatch(
      /:is\(\s*\[data-theme=['"]light['"]\],\s*\[data-theme=['"]mist['"]\],\s*\[data-theme=['"]sage['"]\]\s*\)\[data-composer-style=['"]antigravity['"]\]/
    )
  })

  it('renders AntiGravity shell preview with waveform-sparkle idle glyph, shield permission, and space-separated effort', () => {
    const style = ANTIGRAVITY_COMPOSER_STYLE as unknown as ComposerStyle
    const meta = getComposerPreviewMeta(style)
    expect(meta.providerLabel).toBe('AntiGravity')
    expect(meta.modelLabel).toBe('Gemini 4 Neon')
    expect(meta.permissionLabel).toBe('Turbo')
    expect(meta.placeholder).toBe('Ask anything, @ to mention, / for actions')

    expect(composerVoicePlacementForStyle(style)).toBe('send-cluster')
    expect(composerGitActionUsesCommitIcon(style)).toBe(true)
    expect(
      formatComposerModelChip({
        provider: 'antigravity',
        composerStyle: style,
        modelId: 'gemini-4-neon-xhigh',
        modelLabel: 'Gemini 4 Neon',
        antigravityReasoningEffort: 'xhigh'
      })
    ).toBe('Gemini 4 Neon Extra High')

    const idleHtml = renderToStaticMarkup(
      React.createElement(ComposerShellPreview, {
        composerStyle: style,
        themeAppearance: 'dark'
      })
    )
    expect(idleHtml).toContain('data-composer-style="antigravity"')
    expect(idleHtml).toContain('provider-antigravity')
    expect(idleHtml).toContain('composer-antigravity-waveform-glyph')
    expect(idleHtml).toContain('composer-antigravity-shield-glyph')
    expect(idleHtml).toContain('Ask anything, @ to mention, / for actions')

    const activeHtml = renderToStaticMarkup(
      React.createElement(ComposerShellPreview, {
        composerStyle: style,
        themeAppearance: 'dark',
        value: 'Ship the seasonal shell'
      })
    )
    expect(activeHtml).not.toContain('composer-antigravity-waveform-glyph')
  })
})
