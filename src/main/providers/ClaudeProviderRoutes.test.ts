import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseProviderModelRoute, sameProviderConnection } from '../../shared/providerModelRoute'
import type { AppSettings } from '../store/types'
import { createClaudeProviderRoutes } from './ClaudeProviderRoutes'
import { applyClaudeCredentialSource } from './ClaudeRuntimeEnvironment'

vi.mock('../store', () => ({ AppStore: { getSettings: () => ({}), getRuntimeProfiles: () => [] } }))

describe('Claude model connections', () => {
  let userData: string

  beforeEach(() => {
    userData = mkdtempSync(join(tmpdir(), 'taskwraith-claude-route-test-'))
  })
  afterEach(() => {
    rmSync(userData, { recursive: true, force: true })
  })

  it('lists the same model separately for each CLI login and key and resolves exactly the chosen slot', async () => {
    const settings = {
      claudeApiKey: 'ciphertext-v1',
      claudeAuthMode: 'api-key',
      providerAccounts: [
        {
          provider: 'claude',
          id: 'work',
          label: 'Work',
          configDir: join(userData, 'work'),
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z'
        }
      ],
      activeProviderAccountIds: { claude: 'work' }
    } as AppSettings
    const keyRecords = [{ id: 'studio', label: 'Studio' }]
    const routes = createClaudeProviderRoutes({
      getSettings: () => settings,
      getUserDataPath: () => userData,
      getDefaultKey: () => 'primary-api-key',
      keyAccounts: { list: () => keyRecords, getKey: () => 'studio-api-key' }
    })
    const rows = await routes.discover(async () => [{ id: 'claude-opus', label: 'Opus' }])
    expect(rows.map((row) => row.connectionLabel)).toEqual([
      'Default · Claude Code',
      'Work · Claude Code',
      'Default · API key',
      'Studio · API key'
    ])
    expect(new Set(rows.map((row) => row.id)).size).toBe(4)
    expect(JSON.stringify(rows)).not.toContain('studio-api-key')
    const work = parseProviderModelRoute(rows[1].id)!
    const studio = parseProviderModelRoute(rows[3].id)!
    expect(routes.resolve(work)).toMatchObject({
      apiKey: null,
      accountConfigDir: join(userData, 'work')
    })
    settings.claudeAuthMode = 'subscription'
    settings.activeProviderAccountIds = {}
    expect(routes.resolve(studio)).toMatchObject({ apiKey: 'studio-api-key' })
    expect(sameProviderConnection(rows[1].id, rows[3].id)).toBe(false)
    keyRecords.pop()
    expect(() => routes.resolve(studio)).toThrow('selected Claude connection')
  })

  it('keeps the remaining sources visible if a probe fails', async () => {
    const routes = createClaudeProviderRoutes({
      getSettings: () => ({}) as AppSettings,
      getUserDataPath: () => userData,
      getDefaultKey: () => 'api-key',
      keyAccounts: { list: () => [], getKey: vi.fn() }
    })
    const rows = await routes.discover(async (connection) => {
      if (connection.source === 'cli') throw new Error('Signed out')
      return [{ id: 'claude-opus', label: 'Opus' }]
    })
    expect(rows.map((row) => row.connectionLabel)).toEqual(['Default · API key'])
  })

  it('removes competing credentials and upstream overrides after environment resolution', () => {
    const base = {
      CLAUDE_CONFIG_DIR: '/login',
      ANTHROPIC_API_KEY: 'ambient',
      ANTHROPIC_AUTH_TOKEN: 'token',
      CLAUDE_CODE_OAUTH_TOKEN: 'other-login',
      ANTHROPIC_BASE_URL: 'https://custom.example',
      PATH: '/bin'
    }
    expect(applyClaudeCredentialSource(base, 'cli', null)).toEqual({
      CLAUDE_CONFIG_DIR: '/login',
      PATH: '/bin'
    })
    expect(applyClaudeCredentialSource(base, 'api-key', 'selected')).toEqual({
      CLAUDE_CONFIG_DIR: '/login',
      PATH: '/bin',
      ANTHROPIC_API_KEY: 'selected'
    })
    expect(() => applyClaudeCredentialSource(base, 'api-key', null)).toThrow('API key is missing')
  })
})
