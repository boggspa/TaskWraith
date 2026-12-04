import { delimiter, join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  AGY_READ_ONLY_PRINT_TIMEOUT,
  buildAgyModelDiscoveryArgs,
  buildAgyReadOnlyPrintArgs,
  createAgyCliEnv,
  isAgyCredentialEnvironmentKey,
  normalizeAgyConversationId,
  normalizeAgyReasoningEffort,
  parseAgyModels,
  probeAgyModels,
  resolveAgyCliBinary
} from './AntigravityCli'

describe('resolveAgyCliBinary', () => {
  // Fixture paths are platform-canonical: the resolver join()s candidates and
  // splits PATH with path.delimiter, so POSIX literals never match on Windows.
  const customBin = resolve('/custom/bin')
  const usrBin = resolve('/usr/bin')
  const localBin = resolve('/Users/test/.local/bin')

  it('prefers the user PATH before common local locations', async () => {
    const resolved = await resolveAgyCliBinary({
      env: { PATH: [customBin, usrBin].join(delimiter) },
      getSearchDirs: () => [customBin, localBin],
      getBinaryCandidates: () => ['agy'],
      fileExists: vi.fn(async (candidate: string) => candidate === join(customBin, 'agy'))
    })

    expect(resolved).toEqual({ binaryPath: join(customBin, 'agy'), source: 'path' })
  })

  it('finds a common local installation when PATH does not contain the binary', async () => {
    const resolved = await resolveAgyCliBinary({
      env: { PATH: usrBin },
      getSearchDirs: () => [usrBin, localBin],
      getBinaryCandidates: () => ['agy'],
      fileExists: vi.fn(async (candidate: string) => candidate === join(localBin, 'agy'))
    })

    expect(resolved).toEqual({ binaryPath: join(localBin, 'agy'), source: 'common' })
  })

  it('fails with an actionable missing result rather than downloading or configuring a binary', async () => {
    const resolved = await resolveAgyCliBinary({
      env: { PATH: usrBin },
      getSearchDirs: () => [usrBin],
      getBinaryCandidates: () => ['agy'],
      fileExists: vi.fn(async () => false)
    })

    expect(resolved.binaryPath).toBeNull()
    expect(resolved.source).toBe('missing')
    expect(resolved.error).toContain('official Antigravity CLI')
  })
})

describe('createAgyCliEnv', () => {
  it('strips Google credential selectors after caller extras are merged', () => {
    const env = createAgyCliEnv(
      {
        PATH: '/usr/bin',
        GEMINI_API_KEY: 'do-not-pass',
        google_application_credentials: '/tmp/key.json',
        KEEP_ME: 'yes'
      },
      { GOOGLE_API_KEY: 'also-do-not-pass', NO_COLOR: '1' }
    )

    expect(env).toEqual({ PATH: '/usr/bin', KEEP_ME: 'yes', NO_COLOR: '1' })
    expect(isAgyCredentialEnvironmentKey('google_oauth_access_token')).toBe(true)
    expect(isAgyCredentialEnvironmentKey('KEEP_ME')).toBe(false)
  })

  it('accepts only an immediate-caller workspace-lock owner', () => {
    const withoutOwner = createAgyCliEnv({
      PATH: '/usr/bin',
      taskwraith_lock_owner_id: 'ambient-owner'
    })
    const withOwner = createAgyCliEnv(
      {
        PATH: '/usr/bin',
        TaskWraith_Lock_Owner_Id: 'ambient-owner'
      },
      {
        taskwraith_lock_owner_id: 'forged-case-alias',
        TASKWRAITH_LOCK_OWNER_ID: 'exact-admitted-owner'
      }
    )

    expect(withoutOwner.TASKWRAITH_LOCK_OWNER_ID).toBeUndefined()
    expect(withoutOwner.taskwraith_lock_owner_id).toBeUndefined()
    expect(withOwner.TASKWRAITH_LOCK_OWNER_ID).toBe('exact-admitted-owner')
    expect(withOwner.taskwraith_lock_owner_id).toBeUndefined()
    expect(withOwner.TaskWraith_Lock_Owner_Id).toBeUndefined()
  })
})

describe('Antigravity argv builders', () => {
  it('builds the supported model-discovery command only', () => {
    expect(buildAgyModelDiscoveryArgs()).toEqual(['models'])
  })

  it('builds sandboxed read-only print argv without a permission bypass', () => {
    const args = buildAgyReadOnlyPrintArgs({
      prompt: 'Inspect the repository and summarise findings.',
      conversationId: '0e81528b-aa70-4678-b9ce-d3005b829583',
      model: 'Gemini 3.6 Flash (High)',
      reasoningEffort: 'high'
    })

    expect(args).toEqual([
      '--sandbox',
      '--mode',
      'plan',
      '--print-timeout',
      AGY_READ_ONLY_PRINT_TIMEOUT,
      '--conversation',
      '0e81528b-aa70-4678-b9ce-d3005b829583',
      '--model',
      'Gemini 3.6 Flash (High)',
      '--effort',
      'high',
      '-p',
      'Inspect the repository and summarise findings.'
    ])
    expect(args).not.toContain('--dangerously-skip-permissions')
    expect(args).not.toContain('--new-project')
  })

  it('creates a project for a fresh headless workspace session', () => {
    expect(
      buildAgyReadOnlyPrintArgs({ prompt: 'Inspect the workspace.', newProject: true })
    ).toEqual([
      '--sandbox',
      '--mode',
      'plan',
      '--print-timeout',
      AGY_READ_ONLY_PRINT_TIMEOUT,
      '--new-project',
      '-p',
      'Inspect the workspace.'
    ])
  })

  it('passes Extra High from the picker to AGY alongside the selected model tag', () => {
    const args = buildAgyReadOnlyPrintArgs({
      prompt: 'Inspect the workspace.',
      model: 'gemini-4-neon-xhigh',
      reasoningEffort: 'xhigh'
    })

    expect(args.slice(-6)).toEqual([
      '--model',
      'gemini-4-neon-xhigh',
      '--effort',
      'xhigh',
      '-p',
      'Inspect the workspace.'
    ])
  })

  it('never combines project creation with conversation resumption', () => {
    expect(() =>
      buildAgyReadOnlyPrintArgs({
        prompt: 'Carry on.',
        conversationId: '0e81528b-aa70-4678-b9ce-d3005b829583',
        newProject: true
      })
    ).toThrow(/cannot create a new project while resuming/i)
  })

  // agy answers an unknown --conversation id by SILENTLY allocating a fresh
  // conversation rather than failing, so a non-uuid on the argv would discard
  // the user's context with no error anywhere. It must never be forwarded.
  it.each([
    'conv-123',
    'not-a-uuid',
    '0e81528b-aa70-4678-b9ce-d3005b82958',
    '0e81528b_aa70_4678_b9ce_d3005b829583',
    '0e81528b-aa70-4678-b9ce-d3005b829583 --dangerously-skip-permissions',
    ''
  ])('omits --conversation for a non-uuid id: %j', (conversationId) => {
    const args = buildAgyReadOnlyPrintArgs({ prompt: 'Summarise.', conversationId })
    expect(args).not.toContain('--conversation')
    expect(args).not.toContain(conversationId)
  })

  it('accepts a uuid case-insensitively and trims it', () => {
    expect(normalizeAgyConversationId('  0E81528B-AA70-4678-B9CE-D3005B829583  ')).toBe(
      '0E81528B-AA70-4678-B9CE-D3005B829583'
    )
    expect(normalizeAgyConversationId(null)).toBeNull()
    expect(normalizeAgyConversationId(12345)).toBeNull()
  })

  it('omits malformed optional values and rejects a blank prompt', () => {
    expect(
      buildAgyReadOnlyPrintArgs({
        prompt: 'hello',
        model: 'model\u0000value',
        conversationId: '\n',
        reasoningEffort: 'turbo'
      })
    ).toEqual([
      '--sandbox',
      '--mode',
      'plan',
      '--print-timeout',
      AGY_READ_ONLY_PRINT_TIMEOUT,
      '-p',
      'hello'
    ])
    expect(normalizeAgyReasoningEffort(' MEDIUM ')).toBe('medium')
    expect(normalizeAgyReasoningEffort('turbo')).toBeNull()
    expect(() => buildAgyReadOnlyPrintArgs({ prompt: '   ' })).toThrow('prompt is required')
  })
})

describe('parseAgyModels', () => {
  it('parses structured model output without rewriting provider model values', () => {
    expect(
      parseAgyModels(
        JSON.stringify({
          models: [
            { id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash (High)' },
            { id: 'gemini-3.1-pro', displayName: 'Gemini 3.1 Pro' }
          ]
        })
      )
    ).toEqual([
      { id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash (High)' },
      { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro' }
    ])
  })

  it('parses human-readable rows while rejecting account/error prose', () => {
    const output = [
      'Available models',
      'gemini-3.6-flash-high - Gemini 3.6 Flash (High)',
      'gemini-3.1-pro  Gemini 3.1 Pro',
      'Please log in to list models.',
      'Antigravity account is not authenticated.',
      'Authentication required to use Gemini models.',
      'Error: unavailable'
    ].join('\n')

    expect(parseAgyModels(output)).toEqual([
      { id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash (High)' },
      { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro' }
    ])
  })

  it('parses the tab-separated rows emitted by agy 1.1.13', () => {
    const output = [
      'Fetching available models...',
      'gemini-3.7-flash-high\tGemini 3.7 Flash (High)',
      'gemini-3.7-flash-medium\tGemini 3.7 Flash (Medium)',
      'gemini-3.1-pro-low\tGemini 3.1 Pro (Low)',
      'claude-sonnet-4-5\tClaude Sonnet 4.5'
    ].join('\n')

    expect(parseAgyModels(output)).toEqual([
      { id: 'gemini-3.7-flash-high', label: 'Gemini 3.7 Flash (High)' },
      { id: 'gemini-3.7-flash-medium', label: 'Gemini 3.7 Flash (Medium)' },
      { id: 'gemini-3.1-pro-low', label: 'Gemini 3.1 Pro (Low)' },
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' }
    ])
  })

  it('does not join PTY spinner frames onto the first model id', () => {
    const output =
      '\u001b[?25l⠋ Fetching available models...\r' +
      '⠙ Fetching available models...\r' +
      '\u001b[2Kgemini-3.7-flash-high\tGemini 3.7 Flash (High)\r\n'

    expect(parseAgyModels(output)).toEqual([
      { id: 'gemini-3.7-flash-high', label: 'Gemini 3.7 Flash (High)' }
    ])
  })
})

describe('probeAgyModels', () => {
  it('passes only sanitized env and the model discovery argv to an authorized caller-supplied capture', async () => {
    const capture = vi.fn(async () => ({
      stdout: 'gemini-3.6-flash-high - Gemini 3.6 Flash (High)',
      stderr: '',
      code: 0
    }))
    const result = await probeAgyModels({
      env: { GEMINI_API_KEY: 'secret', PATH: '/usr/bin' },
      resolveBinary: async () => ({ binaryPath: '/usr/local/bin/agy', source: 'common' }),
      capture
    })

    expect(result.models).toEqual([
      { id: 'gemini-3.6-flash-high', label: 'Gemini 3.6 Flash (High)' }
    ])
    expect(capture).toHaveBeenCalledWith(
      '/usr/local/bin/agy',
      ['models'],
      expect.objectContaining({
        env: { PATH: '/usr/bin', FORCE_COLOR: '0', NO_COLOR: '1' },
        timeoutMs: 8_000
      })
    )
  })

  it('does not capture when the user-installed CLI is absent', async () => {
    const capture = vi.fn()
    const result = await probeAgyModels({
      resolveBinary: async () => ({
        binaryPath: null,
        source: 'missing',
        error: 'not installed'
      }),
      capture
    })

    expect(result).toMatchObject({ models: [], error: 'not installed' })
    expect(capture).not.toHaveBeenCalled()
  })
})
