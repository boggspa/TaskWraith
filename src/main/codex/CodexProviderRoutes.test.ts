import { describe, expect, it } from 'vitest'
import {
  codexConnectionEnvironment,
  codexConnectionProcessOptions,
  isCodexCliLogin,
  type CodexProviderConnection
} from './CodexProviderRoutes'

describe('Codex model connection launch', () => {
  const cli: CodexProviderConnection = {
    provider: 'codex',
    source: 'cli',
    accountId: 'work',
    home: '/codex-work',
    label: 'Work',
    connectionRevision: '1'.repeat(24)
  }

  it('keeps the exact CLI home and removes ambient API credentials', () => {
    expect(
      codexConnectionEnvironment({ OPENAI_API_KEY: 'ambient', CODEX_API_KEY: 'ambient' }, cli)
    ).toEqual({ CODEX_HOME: '/codex-work' })
    expect(isCodexCliLogin({ account: { type: 'chatgpt' } })).toBe(true)
    expect(isCodexCliLogin({ account: { type: 'apiKey' } })).toBe(false)
    expect(isCodexCliLogin({ account: null })).toBe(false)
  })

  it('passes only the selected key and directs requests to its fixed API provider', () => {
    const api: CodexProviderConnection = {
      ...cli,
      source: 'api-key',
      home: '/codex-api',
      apiKey: 'selected'
    }
    const env = codexConnectionEnvironment({ OPENAI_BASE_URL: 'https://custom.example' }, api)
    expect(env).toEqual({ CODEX_HOME: '/codex-api', TASKWRAITH_SELECTED_OPENAI_KEY: 'selected' })
    const { args } = codexConnectionProcessOptions(api)
    expect(args).toContain('model_providers.taskwraith_openai_api.requires_openai_auth=false')
    expect(args.join(' ')).not.toContain('selected')
  })
})
