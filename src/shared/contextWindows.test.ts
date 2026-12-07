import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { knownModelContextWindow, resolveContextWindow } from './contextWindows'
import * as mistralModels from './mistralModels'

interface ParsedEntry {
  key: string
  value: number
}

const typescriptSource = readFileSync(join(process.cwd(), 'src/shared/contextWindows.ts'), 'utf8')
const swiftSource = readFileSync(
  join(process.cwd(), 'ios/TaskWraithKit/Sources/TaskWraithKit/ContextWindows.swift'),
  'utf8'
)

function extractBlock(source: string, pattern: RegExp, label: string): string {
  const match = source.match(pattern)
  expect(match, `${label} table must remain a static literal`).toBeTruthy()
  return match?.[1] ?? ''
}

function parseTypeScriptEntries(block: string, label: string): ParsedEntry[] {
  const constants: Readonly<Record<string, unknown>> = mistralModels
  const entries = [
    ...block.matchAll(
      /^[ \t]*(?:'([^']+)'|([\w-]+)|\[([^\]\n]+)\]):[ \t]*([^,\s]+),?[ \t]*(?:\/\/.*)?$/gm
    )
  ].map(([, quoted, bare, computed, rawValue]) => {
    const key = computed ? constants[computed] : (quoted ?? bare)
    const value = /^[0-9_]+$/.test(rawValue)
      ? Number(rawValue.replaceAll('_', ''))
      : constants[rawValue]
    if (typeof key !== 'string' || typeof value !== 'number') {
      throw new Error(`${label} contains an unresolved TypeScript row: ${computed ?? key}`)
    }
    return { key, value }
  })
  expect(entries.length, `${label} TypeScript table must not be empty`).toBeGreaterThan(0)
  return entries
}

function parseSwiftEntries(block: string, label: string): ParsedEntry[] {
  const entries = [...block.matchAll(/^\s*"([^"]+)":\s*([0-9_]+),/gm)].map((match) => ({
    key: match[1],
    value: Number(match[2].replaceAll('_', ''))
  }))
  expect(entries.length, `${label} Swift table must not be empty`).toBeGreaterThan(0)
  return entries
}

function sorted(entries: ParsedEntry[]): ParsedEntry[] {
  return entries.toSorted((left, right) => left.key.localeCompare(right.key))
}

function expectUnique(entries: ParsedEntry[], label: string): void {
  expect(new Set(entries.map((entry) => entry.key)).size, `${label} contains duplicate keys`).toBe(
    entries.length
  )
}

describe('ContextWindows.swift drift guard', () => {
  const typescriptModels = parseTypeScriptEntries(
    extractBlock(
      typescriptSource,
      /const CONTEXT_WINDOWS_BY_MODEL[^=]*=\s*\{([\s\S]*?)\n\}/,
      'CONTEXT_WINDOWS_BY_MODEL'
    ),
    'CONTEXT_WINDOWS_BY_MODEL'
  )
  const swiftModels = parseSwiftEntries(
    extractBlock(swiftSource, /static let byModel[^=]*=\s*\[([\s\S]*?)\n\s*\]/, 'byModel'),
    'byModel'
  )
  const typescriptFallbacks = parseTypeScriptEntries(
    extractBlock(
      typescriptSource,
      /const PROVIDER_FALLBACK_WINDOW[^=]*=\s*\{([\s\S]*?)\n\}/,
      'PROVIDER_FALLBACK_WINDOW'
    ),
    'PROVIDER_FALLBACK_WINDOW'
  )
  const swiftFallbacks = parseSwiftEntries(
    extractBlock(
      swiftSource,
      /static let providerFallback[^=]*=\s*\[([\s\S]*?)\n\s*\]/,
      'providerFallback'
    ),
    'providerFallback'
  )

  it('keeps every model window synchronized', () => {
    expectUnique(typescriptModels, 'CONTEXT_WINDOWS_BY_MODEL')
    expectUnique(swiftModels, 'ContextWindows.byModel')
    expect(sorted(swiftModels)).toEqual(sorted(typescriptModels))
  })

  it('keeps every provider fallback synchronized', () => {
    expectUnique(typescriptFallbacks, 'PROVIDER_FALLBACK_WINDOW')
    expectUnique(swiftFallbacks, 'ContextWindows.providerFallback')
    expect(sorted(swiftFallbacks)).toEqual(sorted(typescriptFallbacks))
  })
})

describe('resolveContextWindow provider-specific Grok windows', () => {
  it('registers Argon explicitly across API, AGY, and ACP ids', () => {
    const models = [
      'gemini-4-argon',
      'gemini-api:gemini-4-argon',
      ...['high', 'medium', 'low'].flatMap((effort) => [
        `gemini-4-argon-${effort}`,
        `antigravity-acp:gemini-4-argon-${effort}`
      ])
    ]
    for (const model of models) {
      expect(knownModelContextWindow(model)).toBe(1_048_576)
      expect(resolveContextWindow('antigravity', model)).toBe(1_048_576)
    }
  })

  it('uses the provider-published context window for both Muse Wonder models', () => {
    expect(resolveContextWindow('muse', 'muse-wonder-1.0')).toBe(1_007_997)
    expect(resolveContextWindow('muse', 'muse-wonder-full-1.0')).toBe(1_007_997)
  })

  it('keeps every Muse Spark route on the explicit conservative window', () => {
    expect(resolveContextWindow('muse', 'muse-spark-1.3')).toBe(200_000)
    expect(resolveContextWindow('muse', 'muse-spark-1.3-contributor')).toBe(200_000)
    expect(resolveContextWindow('muse', 'muse-spark-1.2')).toBe(200_000)
    expect(resolveContextWindow('muse', 'muse-spark-1.2-contributor')).toBe(200_000)
  })

  it('falls the Devin ACP seat back to its 262K provider window', () => {
    expect(resolveContextWindow('devin', 'devin-1')).toBe(262_144)
  })

  it('carries the windows Devin itself publishes for SWE-1.6 Slow and SWE-2 Flash', () => {
    // Devin CLI 3000.14.30821 reports `max_context_tokens` for exactly these
    // two models. SWE-1.6 Slow is the seat default and sits BELOW the 262K
    // Devin fallback, so a dropped row would silently overstate its meter.
    expect(knownModelContextWindow('swe-1-6-slow')).toBe(200_000)
    expect(resolveContextWindow('devin', 'swe-1-6-slow')).toBe(200_000)
    // The fallback is also 262_144, so pin the table entry directly: `resolve`
    // alone cannot tell a dropped row from a present one.
    expect(knownModelContextWindow('swe-2-flash-medium')).toBe(262_144)
    expect(resolveContextWindow('devin', 'swe-2-flash-medium')).toBe(262_144)
    // Devin reports the window only for the Medium variant; siblings and the
    // other new families keep the fallback rather than inheriting a claim.
    expect(knownModelContextWindow('swe-2-flash-high')).toBeUndefined()
    expect(resolveContextWindow('devin', 'swe-2-flash-high')).toBe(262_144)
    expect(knownModelContextWindow('swe-2-1')).toBeUndefined()
    expect(resolveContextWindow('devin', 'swe-2-1')).toBe(262_144)
    expect(knownModelContextWindow('swe-2')).toBeUndefined()
    expect(resolveContextWindow('devin', 'swe-2')).toBe(262_144)
    // A run's own reported limit still wins over the published figure.
    expect(resolveContextWindow('devin', 'swe-1-6-slow', 180_000)).toBe(180_000)
  })

  it('uses Kimi K3 long-context window for the K3 (1M) model', () => {
    expect(resolveContextWindow('kimi', 'kimi-k3')).toBe(1_048_576)
    expect(resolveContextWindow('kimi', 'kimi-k3-256k')).toBe(262_144)
  })

  it('uses the direct Grok 4.6 500K window', () => {
    expect(resolveContextWindow('grok', 'grok-4.6')).toBe(500_000)
  })

  it.each([
    'grok-4.6',
    'cursor-grok-4.6-low',
    'cursor-grok-4.6-low-fast',
    'cursor-grok-4.6-medium',
    'cursor-grok-4.6-medium-fast',
    'cursor-grok-4.6-high',
    'cursor-grok-4.6-high-fast',
    'cursor-grok-4.6-xhigh',
    'cursor-grok-4.6-xhigh-fast'
  ])('uses the Cursor-hosted 256K Grok 4.6 window for %s', (modelId) => {
    expect(resolveContextWindow('cursor', modelId)).toBe(256_000)
  })

  it('keeps explicit run stats ahead of provider-specific overrides', () => {
    expect(resolveContextWindow('cursor', 'grok-4.6', 384_000)).toBe(384_000)
  })

  it('uses Astra capacity only until the runtime reports its working window', () => {
    expect(resolveContextWindow('codex', 'gpt-6-astra')).toBe(1_050_000)
    expect(resolveContextWindow('codex', 'gpt-6-astra', 258_400)).toBe(258_400)
  })

  it.each(['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-luna'])(
    'carries the documented 1.05M window for %s on the table itself',
    (modelId) => {
      // The codex provider fallback is also 1_050_000, so `resolve` alone cannot
      // tell a dropped row from a present one — pin the table entry directly.
      expect(knownModelContextWindow(modelId)).toBe(1_050_000)
      expect(resolveContextWindow('codex', modelId)).toBe(1_050_000)
      expect(resolveContextWindow('codex', modelId, 258_400)).toBe(258_400)
    }
  )

  it('keeps live Ollama limits ahead of the global model table', () => {
    expect(resolveContextWindow('ollama', 'grok-4.5', undefined, 192_000)).toBe(192_000)
  })

  it('carries the 1M default window for Claude Opus 5.5 on its base id', () => {
    // Pinned on the table itself as well as `resolve`: the Claude provider
    // fallback is 200_000, so a dropped row would resolve to a plausible 200K
    // window instead of failing loudly.
    expect(knownModelContextWindow('claude-opus-5-5')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-opus-5-5')).toBe(1_000_000)
    expect(knownModelContextWindow('claude-opus-5-5-1m')).toBeUndefined()
  })

  it('carries the 1M default window for Claude Sonnet 5.5 on its base id', () => {
    expect(knownModelContextWindow('claude-sonnet-5-5')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-sonnet-5-5')).toBe(1_000_000)
    // Fable 5.2 (2026-11-09): 1M on the table itself.
    expect(knownModelContextWindow('claude-fable-5-2')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-fable-5-2')).toBe(1_000_000)
  })

  it('carries the 1M default window for Claude Haiku 5.5 while Haiku 4.5 stays at 200K', () => {
    expect(knownModelContextWindow('claude-haiku-5-5')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-haiku-5-5')).toBe(1_000_000)
    expect(knownModelContextWindow('claude-haiku-4-5')).toBe(200_000)
    // The bare alias is CLI-resolved, so it makes no catalogue claim.
    expect(knownModelContextWindow('haiku')).toBeUndefined()
  })

  it('carries the 1M window for Pi Space Bunny Alpha on the table itself', () => {
    // The Pi provider fallback is also 1_000_000, so `resolve` alone cannot
    // tell a dropped row from a present one — pin the table entry directly.
    expect(knownModelContextWindow('openrouter/stealth/space-bunny-alpha')).toBe(1_000_000)
    expect(resolveContextWindow('pi', 'openrouter/stealth/space-bunny-alpha')).toBe(1_000_000)
  })

  it('carries the 2026-10 OpenRouter windows on the table itself', () => {
    // Pinned with knownModelContextWindow: the Pi provider fallback (1_000_000)
    // would otherwise hide a dropped row, and silently quadruple the two 262K
    // routes' meters.
    expect(knownModelContextWindow('openrouter/unbiased/pareto-26.10-preview')).toBe(1_048_576)
    expect(knownModelContextWindow('openrouter/inclusionai/ling-3.1-flash')).toBe(262_144)
    expect(knownModelContextWindow('openrouter/apodex/apodex-1.1-mini:free')).toBe(262_144)
  })

  it('carries the 1,048,576 window for Pi Tinsel Alpha on the table itself', () => {
    // The Models API reports context_length 1,048,576 for stealth/tinsel-alpha
    // (the model page rounds the display to 1.05M). Pinned with
    // knownModelContextWindow because the Pi provider fallback (1_000_000)
    // would otherwise hide a dropped row.
    expect(knownModelContextWindow('openrouter/stealth/tinsel-alpha')).toBe(1_048_576)
    expect(resolveContextWindow('pi', 'openrouter/stealth/tinsel-alpha')).toBe(1_048_576)
  })
})
