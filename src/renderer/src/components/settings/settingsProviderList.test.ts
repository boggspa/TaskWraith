import { describe, expect, it } from 'vitest'
import type { ProviderAuthSummary } from '../../lib/providerAuthSummary'
import {
  SETTINGS_PROVIDER_LIST_ORDER,
  SETTINGS_PROVIDERS_OPEN_ROW_STORAGE_KEY,
  SETTINGS_PROVIDERS_ROW_IDS,
  isSettingsProviderConnected,
  isSettingsProviderPaused,
  partitionSettingsProviderEntries,
  resolveInitialSettingsProvidersOpenRow,
  settingsProviderLightVariant,
  settingsProviderSetupLabel,
  settingsRowMatchesQuery,
  type SettingsProviderListEntry
} from './settingsProviderList'

function summary(overrides: Partial<ProviderAuthSummary> = {}): ProviderAuthSummary {
  return { variant: 'not-signed-in', statusText: 'Not checked yet', hint: '', ...overrides }
}

function entry(
  id: SettingsProviderListEntry['id'],
  overrides: Partial<ProviderAuthSummary> = {}
): SettingsProviderListEntry {
  return { id, label: id, summary: summary(overrides) }
}

describe('SETTINGS_PROVIDER_LIST_ORDER', () => {
  it('lists Codex, Claude and AntiGravity first, then the other providers — never a retired one', () => {
    expect(SETTINGS_PROVIDER_LIST_ORDER).toEqual([
      'codex',
      'claude',
      'antigravity',
      'kimi',
      'grok',
      'muse',
      'devin',
      'ollama',
      'pi',
      'mistral'
    ])
    expect(SETTINGS_PROVIDER_LIST_ORDER).not.toContain('gemini')
    expect(SETTINGS_PROVIDER_LIST_ORDER).not.toContain('cursor')
  })

  it('lets every provider and page section be opened as a row', () => {
    expect(SETTINGS_PROVIDERS_ROW_IDS).toEqual([
      ...SETTINGS_PROVIDER_LIST_ORDER,
      'cli-install',
      'cli-paths',
      'cli-tools',
      'api-usage',
      'prompt-cache',
      'agentic-services',
      'audit'
    ])
    expect(new Set(SETTINGS_PROVIDERS_ROW_IDS).size).toBe(SETTINGS_PROVIDERS_ROW_IDS.length)
  })
})

describe('settingsProviderLightVariant', () => {
  it('matches the auth card: out-of-usage is amber, Grok partial reads ready', () => {
    expect(settingsProviderLightVariant('kimi', 'out-of-usage')).toBe('partial')
    expect(settingsProviderLightVariant('grok', 'partial')).toBe('signed-in')
    expect(settingsProviderLightVariant('mistral', 'partial')).toBe('partial')
    expect(settingsProviderLightVariant('codex', 'signed-in')).toBe('signed-in')
    expect(settingsProviderLightVariant('ollama', 'not-signed-in')).toBe('not-signed-in')
  })
})

describe('partitionSettingsProviderEntries', () => {
  it('puts green and out-of-usage providers under Connected, in list order, and the rest under Available', () => {
    const entries = [
      entry('codex', { variant: 'signed-in' }),
      entry('claude', { variant: 'not-signed-in' }),
      entry('kimi', { variant: 'out-of-usage' }),
      entry('grok', { variant: 'partial' }),
      entry('mistral', { variant: 'partial' }),
      entry('muse', { variant: 'not-available' })
    ]
    const { connected, available } = partitionSettingsProviderEntries(entries)
    expect(connected.map((item) => item.id)).toEqual(['codex', 'kimi', 'grok'])
    expect(available.map((item) => item.id)).toEqual(['claude', 'mistral', 'muse'])
    expect(isSettingsProviderConnected(entry('mistral', { variant: 'partial' }))).toBe(false)
  })
})

describe('settingsProviderSetupLabel', () => {
  it('asks sign-in providers to sign in and key or daemon providers to set up', () => {
    expect(settingsProviderSetupLabel('codex')).toBe('Sign in')
    expect(settingsProviderSetupLabel('mistral')).toBe('Sign in')
    expect(settingsProviderSetupLabel('ollama')).toBe('Set up')
    expect(settingsProviderSetupLabel('pi')).toBe('Set up')
  })
})

describe('isSettingsProviderPaused', () => {
  const now = Date.parse('2026-12-08T10:00:00Z')

  it('reads a pause as live until its optional end time passes', () => {
    expect(isSettingsProviderPaused(undefined, now)).toBe(false)
    expect(isSettingsProviderPaused({ paused: false }, now)).toBe(false)
    expect(isSettingsProviderPaused({ paused: true }, now)).toBe(true)
    expect(isSettingsProviderPaused({ paused: true, until: '2026-12-08T11:00:00Z' }, now)).toBe(
      true
    )
    expect(isSettingsProviderPaused({ paused: true, until: '2026-12-08T09:00:00Z' }, now)).toBe(
      false
    )
    // An unreadable end time cannot prove the pause is over.
    expect(isSettingsProviderPaused({ paused: true, until: 'soon' }, now)).toBe(true)
  })
})

describe('settingsRowMatchesQuery', () => {
  it('matches any field case-insensitively and treats a blank filter as everything', () => {
    expect(settingsRowMatchesQuery('', 'Codex')).toBe(true)
    expect(settingsRowMatchesQuery('   ', 'Codex')).toBe(true)
    expect(settingsRowMatchesQuery('cod', 'Codex')).toBe(true)
    expect(settingsRowMatchesQuery('SIGNED', 'Codex', 'Signed in')).toBe(true)
    expect(settingsRowMatchesQuery('ollama', 'Codex', undefined, null)).toBe(false)
  })
})

describe('resolveInitialSettingsProvidersOpenRow', () => {
  const remembered = {
    getItem: (key: string) => (key === SETTINGS_PROVIDERS_OPEN_ROW_STORAGE_KEY ? 'mistral' : null)
  }

  it('prefers an explicit valid row, then the remembered one, then none', () => {
    expect(
      resolveInitialSettingsProvidersOpenRow(SETTINGS_PROVIDERS_ROW_IDS, 'ollama', remembered)
    ).toBe('ollama')
    expect(
      resolveInitialSettingsProvidersOpenRow(SETTINGS_PROVIDERS_ROW_IDS, 'audit', remembered)
    ).toBe('audit')
    expect(
      resolveInitialSettingsProvidersOpenRow(SETTINGS_PROVIDERS_ROW_IDS, undefined, remembered)
    ).toBe('mistral')
    expect(
      resolveInitialSettingsProvidersOpenRow(SETTINGS_PROVIDERS_ROW_IDS, 'gemini', remembered)
    ).toBe('mistral')
    expect(resolveInitialSettingsProvidersOpenRow(SETTINGS_PROVIDERS_ROW_IDS)).toBeNull()
  })

  it('ignores unknown remembered ids and a throwing store (SSR and private windows open nothing)', () => {
    expect(
      resolveInitialSettingsProvidersOpenRow(SETTINGS_PROVIDERS_ROW_IDS, undefined, {
        getItem: () => 'cursor'
      })
    ).toBeNull()
    expect(
      resolveInitialSettingsProvidersOpenRow(SETTINGS_PROVIDERS_ROW_IDS, undefined, {
        getItem: () => {
          throw new Error('blocked')
        }
      })
    ).toBeNull()
  })
})
