import { mkdirSync, mkdtempSync, promises as fs, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { delimiter, dirname, join } from 'path'
import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest'
import {
  applyRuntimeProfileToPayload,
  createCliEnv,
  createCliProviderRunEnv,
  getCliProviderStatus,
  getCliProviderMcpStatus,
  getAgentMcpStatusSnapshotDirect,
  getAgentStatusSnapshotDirect,
  readResolvedCliVersion,
  runtimeSettings,
  type CliProviderRuntimeDependencies,
  type RuntimeProfilePayload
} from './CliProviderRuntime'
import type { AppSettings, EffectiveRunPermissions, RuntimeProfile } from '../store/types'

// CliProviderRuntime imports AppStore from '../store', which touches Electron/fs
// at module load. We exercise applyRuntimeProfileToPayload with INJECTED deps, so
// AppStore is never called — mock the module purely to avoid the side-effectful
// import during the test run. (vitest hoists vi.mock above the imports.)
vi.mock('electron', () => ({
  app: { commandLine: { hasSwitch: () => false } }
}))

vi.mock('../store', () => ({
  AppStore: {
    getSettings: () => ({}),
    getRuntimeProfiles: () => [],
    resolveExtensionSecretValues: () => []
  }
}))

function makeProfile(overrides: Partial<RuntimeProfile> = {}): RuntimeProfile {
  return {
    id: 'builtin:grok:global',
    name: 'Grok global',
    provider: 'grok',
    scope: 'workspace',
    workspaceMode: 'local',
    env: {},
    approvalMode: 'default',
    networkPolicy: 'inherit',
    persistence: 'reusable',
    builtin: true,
    createdAt: '0',
    updatedAt: '0',
    ...overrides
  }
}

const depsWith = (profile: RuntimeProfile): CliProviderRuntimeDependencies => ({
  getRuntimeProfiles: () => [profile]
})

const payload = (overrides: Partial<RuntimeProfilePayload>): RuntimeProfilePayload => ({
  provider: 'grok',
  scope: 'workspace',
  runtimeProfileId: 'builtin:grok:global',
  ...overrides
})

function fullAccessPermissions(): EffectiveRunPermissions {
  return {
    presetId: 'full_access',
    approvalMode: 'auto_edit',
    agenticServices: {
      shellCommands: 'allow',
      fileChanges: 'allow',
      externalPublish: 'allow',
      mcpTools: 'allow',
      subThreadDelegation: 'allow',
      canvasInteraction: 'allow',
      sketchCanvas: 'allow',
      meshCanvas: 'allow',
      simulatorCanvas: 'allow',
      canvasEval: 'ask',
      crossThreadRead: 'allow',
      threadMessage: 'allow',
      mediaEditing: 'allow',
      mediaRecording: 'deny',
      webBrowsing: 'allow'
    },
    networkAccess: 'allow',
    externalPathGrants: [],
    workspaceGrantServiceIds: [],
    readOnly: false
  }
}

function settingsWithServices(agenticServices: AppSettings['agenticServices']): AppSettings {
  return {
    agenticServices,
    agenticWorkspaceGrants: []
  } as unknown as AppSettings
}

describe('applyRuntimeProfileToPayload — read-only is a safety floor', () => {
  it('does NOT loosen an explicit read-only (plan) seat to a write-capable profile default', () => {
    // The live regression: builtin:grok:global (approvalMode 'default') clobbered
    // a user's explicit "Plan / Read-only" choice, turning the seat write-capable.
    const out = applyRuntimeProfileToPayload(
      payload({ approvalMode: 'plan' }),
      depsWith(makeProfile({ approvalMode: 'default' }))
    )
    expect(out.approvalMode).toBe('plan')
  })

  it('treats the standard built-in default as inheritance for an elevated seat', () => {
    const out = applyRuntimeProfileToPayload(
      payload({
        approvalMode: 'auto_edit',
        effectivePermissions: {
          ...fullAccessPermissions(),
          presetId: 'workspace_write'
        }
      }),
      depsWith(makeProfile({ approvalMode: 'default' }))
    )
    expect(out.approvalMode).toBe('auto_edit')
    expect(out.effectivePermissions).toMatchObject({
      presetId: 'workspace_write',
      approvalMode: 'auto_edit',
      readOnly: false
    })
  })

  it('still applies an explicit custom profile mode as a ceiling', () => {
    const profile = makeProfile({
      id: 'custom:grok:prompt-on-action',
      builtin: false,
      approvalMode: 'default'
    })
    const out = applyRuntimeProfileToPayload(
      payload({
        runtimeProfileId: profile.id,
        approvalMode: 'auto_edit',
        effectivePermissions: fullAccessPermissions()
      }),
      depsWith(profile)
    )
    expect(out.approvalMode).toBe('default')
    expect(out.effectivePermissions?.presetId).toBe('default')
  })

  it('lets a profile TIGHTEN a non-read-only seat to read-only', () => {
    const out = applyRuntimeProfileToPayload(
      payload({ approvalMode: 'default' }),
      depsWith(makeProfile({ approvalMode: 'plan' }))
    )
    expect(out.approvalMode).toBe('plan')
  })

  it('re-derives the signed service map when a profile tightens auto_edit to default', () => {
    const profile = makeProfile({
      id: 'custom:grok:deny-files',
      builtin: false,
      approvalMode: 'default',
      agenticServices: { fileChanges: 'deny' }
    })
    const out = applyRuntimeProfileToPayload(
      payload({
        runtimeProfileId: profile.id,
        workspace: '/repo',
        approvalMode: 'auto_edit',
        effectivePermissions: fullAccessPermissions()
      }),
      {
        ...depsWith(profile),
        getSettings: () =>
          settingsWithServices({
            shellCommands: 'ask',
            fileChanges: 'ask',
            externalPublish: 'ask',
            mcpTools: 'ask',
            subThreadDelegation: 'ask',
            canvasInteraction: 'ask',
            sketchCanvas: 'allow',
            canvasEval: 'ask',
            crossThreadRead: 'ask',
            threadMessage: 'ask',
            mediaEditing: 'ask',
            mediaRecording: 'deny',
            networkAccess: 'allow'
          })
      }
    )

    expect(out.approvalMode).toBe('default')
    expect(out.effectivePermissions).toMatchObject({
      presetId: 'default',
      approvalMode: 'default',
      readOnly: false,
      agenticServices: {
        shellCommands: 'allow',
        fileChanges: 'deny'
      }
    })
  })

  it('re-derives the read-only service map when a profile tightens auto_edit to plan', () => {
    const out = applyRuntimeProfileToPayload(
      payload({
        workspace: '/repo',
        approvalMode: 'auto_edit',
        effectivePermissions: fullAccessPermissions()
      }),
      {
        ...depsWith(makeProfile({ approvalMode: 'plan' })),
        getSettings: () =>
          settingsWithServices({
            shellCommands: 'allow',
            fileChanges: 'allow',
            externalPublish: 'allow',
            mcpTools: 'allow',
            subThreadDelegation: 'allow',
            canvasInteraction: 'allow',
            sketchCanvas: 'allow',
            canvasEval: 'ask',
            crossThreadRead: 'allow',
            threadMessage: 'allow',
            mediaEditing: 'allow',
            mediaRecording: 'deny',
            networkAccess: 'allow'
          })
      }
    )

    expect(out.approvalMode).toBe('plan')
    expect(out.effectivePermissions).toMatchObject({
      presetId: 'read_only',
      approvalMode: 'plan',
      readOnly: true,
      agenticServices: {
        shellCommands: 'ask',
        fileChanges: 'ask',
        subThreadDelegation: 'ask',
        crossThreadRead: 'ask',
        threadMessage: 'ask'
      }
    })
  })

  it('does NOT raise a verified default seat to auto_edit via runtime profile', () => {
    const out = applyRuntimeProfileToPayload(
      payload({ approvalMode: 'default' }),
      depsWith(makeProfile({ approvalMode: 'auto_edit' }))
    )
    expect(out.approvalMode).toBe('default')
  })

  it('preserves an explicit auto_edit seat when the matching profile is also auto_edit', () => {
    const out = applyRuntimeProfileToPayload(
      payload({ approvalMode: 'auto_edit' }),
      depsWith(makeProfile({ approvalMode: 'auto_edit' }))
    )
    expect(out.approvalMode).toBe('auto_edit')
  })

  it('leaves approvalMode untouched when no runtime profile id is set', () => {
    const out = applyRuntimeProfileToPayload(
      { provider: 'grok', scope: 'workspace', approvalMode: 'plan' },
      depsWith(makeProfile())
    )
    expect(out.approvalMode).toBe('plan')
  })

  it('stamps worktree runtime intent for workspace-scoped worktree profiles', () => {
    const out = applyRuntimeProfileToPayload(
      payload({
        runtimeProfileId: 'profile-worktree',
        workspace: '/repo',
        approvalMode: 'default'
      }),
      depsWith(
        makeProfile({
          id: 'profile-worktree',
          name: 'Grok worktree',
          workspaceMode: 'worktree'
        })
      )
    )

    expect(out.runtimeWorktree).toEqual({
      requested: true,
      source: 'runtimeProfile',
      profileId: 'profile-worktree',
      profileName: 'Grok worktree',
      baseWorkspacePath: '/repo',
      effectiveWorkspacePath: undefined,
      status: 'selection-required'
    })
  })

  it('preserves an already selected composer worktree path while adding profile provenance', () => {
    const out = applyRuntimeProfileToPayload(
      payload({
        runtimeProfileId: 'profile-worktree',
        workspace: '/repo',
        runtimeWorktree: {
          requested: true,
          source: 'composer',
          baseWorkspacePath: '/repo',
          effectiveWorkspacePath: '/repo-worktrees/task',
          status: 'selected'
        }
      }),
      depsWith(makeProfile({ id: 'profile-worktree', workspaceMode: 'worktree' }))
    )

    expect(out.runtimeWorktree).toMatchObject({
      requested: true,
      source: 'composer',
      profileId: 'profile-worktree',
      baseWorkspacePath: '/repo',
      effectiveWorkspacePath: '/repo-worktrees/task',
      status: 'selected'
    })
  })
})

describe('runtimeSettings', () => {
  const baseSettings = {
    agenticServices: {
      shellCommands: 'ask',
      fileChanges: 'deny',
      externalPublish: 'ask',
      mcpTools: 'ask',
      subThreadDelegation: 'workspace',
      networkAccess: 'deny'
    }
  } as AppSettings

  it('allows runtime profiles to tighten but not loosen agentic services', () => {
    const settings = runtimeSettings(
      baseSettings,
      makeProfile({
        agenticServices: {
          shellCommands: 'allow',
          fileChanges: 'allow',
          externalPublish: 'allow',
          mcpTools: 'deny',
          subThreadDelegation: 'allow',
          canvasInteraction: 'ask',
          sketchCanvas: 'allow',
          canvasEval: 'ask',
          networkAccess: 'allow'
        }
      })
    )

    expect(settings.agenticServices.shellCommands).toBe('ask')
    expect(settings.agenticServices.fileChanges).toBe('deny')
    expect(settings.agenticServices.externalPublish).toBe('ask')
    expect(settings.agenticServices.mcpTools).toBe('deny')
    expect(settings.agenticServices.subThreadDelegation).toBe('workspace')
    expect(settings.agenticServices.networkAccess).toBe('deny')
  })
})

describe('createCliEnv', () => {
  it('strips ambient and runtime-profile workspace-lock owners', () => {
    const env = createCliEnv(
      {
        TASKWRAITH_RUNTIME_PROFILE_ID: 'profile-1',
        FORCE_COLOR: '0'
      },
      null,
      {
        env: {
          PATH: '/usr/bin',
          taskwraith_lock_owner_id: 'ambient-owner'
        },
        getRuntimeProfiles: () => [
          makeProfile({
            id: 'profile-1',
            env: {
              TaskWraith_Lock_Owner_Id: 'profile-owner'
            }
          })
        ]
      }
    )

    expect(env.TASKWRAITH_LOCK_OWNER_ID).toBeUndefined()
    expect(env.taskwraith_lock_owner_id).toBeUndefined()
    expect(env.TaskWraith_Lock_Owner_Id).toBeUndefined()
  })

  it('preserves an exact workspace-lock owner supplied by the immediate launcher', () => {
    const env = createCliEnv(
      {
        TASKWRAITH_LOCK_OWNER_ID: 'admitted-owner'
      },
      null,
      {
        env: {
          PATH: '/usr/bin',
          TASKWRAITH_LOCK_OWNER_ID: 'ambient-owner'
        }
      }
    )

    expect(env.TASKWRAITH_LOCK_OWNER_ID).toBe('admitted-owner')
  })

  it('scrubs signing and publishing credentials after merging process/profile/extra env', () => {
    const env = createCliEnv(
      {
        TASKWRAITH_RUNTIME_PROFILE_ID: 'profile-1',
        GH_TOKEN: 'extra-gh',
        FORCE_COLOR: '0'
      },
      null,
      {
        getRuntimeProfiles: () => [
          makeProfile({
            id: 'profile-1',
            env: {
              APPLE_ID: 'profile-apple',
              CSC_LINK: 'profile-csc',
              SAFE_PROFILE_FLAG: 'kept'
            }
          })
        ]
      }
    )

    expect(env.GH_TOKEN).toBeUndefined()
    expect(env.APPLE_ID).toBeUndefined()
    expect(env.CSC_LINK).toBeUndefined()
    expect(env.SAFE_PROFILE_FLAG).toBe('kept')
    expect(env.FORCE_COLOR).toBe('0')
  })

  it('resolves runtime profile secret env refs and lets encrypted values beat plaintext profile env', () => {
    const env = createCliEnv(
      {
        TASKWRAITH_RUNTIME_PROFILE_ID: 'profile-1',
        FORCE_COLOR: '0'
      },
      null,
      {
        getRuntimeProfiles: () => [
          makeProfile({
            id: 'profile-1',
            env: {
              SAFE_PROFILE_FLAG: 'kept',
              SERVICE_TOKEN: 'plaintext-placeholder'
            },
            secretRefs: {
              env: ['SERVICE_TOKEN']
            }
          })
        ],
        resolveExtensionSecretValues: (refs) =>
          refs.map((ref) => ({
            ref,
            status: 'ok' as const,
            value: ref.fieldName === 'SERVICE_TOKEN' ? 'encrypted-token' : ''
          }))
      }
    )

    expect(env.SAFE_PROFILE_FLAG).toBe('kept')
    expect(env.SERVICE_TOKEN).toBe('encrypted-token')
  })

  it('fails closed when a runtime profile secret env ref cannot be resolved', () => {
    expect(() =>
      createCliEnv(
        {
          TASKWRAITH_RUNTIME_PROFILE_ID: 'profile-1',
          FORCE_COLOR: '0'
        },
        null,
        {
          getRuntimeProfiles: () => [
            makeProfile({
              id: 'profile-1',
              secretRefs: {
                env: ['SERVICE_TOKEN']
              }
            })
          ],
          resolveExtensionSecretValues: (refs) =>
            refs.map((ref) => ({
              ref,
              status: 'missing' as const
            }))
        }
      )
    ).toThrow(/encrypted env secret SERVICE_TOKEN is missing/)
  })

  it('builds the exact one-shot dispatch routing environment', () => {
    const env = createCliProviderRunEnv({
      provider: 'cursor',
      command: '/opt/taskwraith/bin/cursor-agent',
      appRunId: 'run-1',
      appChatId: 'chat-1',
      scope: 'workspace',
      workspace: '/repo',
      runtimeProfileId: 'profile-1',
      workspaceLockOwnerId: 'owner-run-1-lane-work',
      auditRun: true,
      extraEnv: {
        SCHEDULED_OCCURRENCE: '1',
        TASKWRAITH_LOCK_OWNER_ID: 'borrowed-sibling-owner'
      },
      deps: {
        getRuntimeProfiles: () => [makeProfile({ id: 'profile-1', env: { PROFILE: 'yes' } })]
      }
    })

    expect(env).toMatchObject({
      FORCE_COLOR: '0',
      NO_COLOR: '1',
      TASKWRAITH_PARENT_PROVIDER: 'cursor',
      TASKWRAITH_RUN_ID: 'run-1',
      TASKWRAITH_LOCK_OWNER_ID: 'owner-run-1-lane-work',
      TASKWRAITH_CHAT_ID: 'chat-1',
      TASKWRAITH_WORKSPACE_PATH: '/repo',
      TASKWRAITH_RUNTIME_PROFILE_ID: 'profile-1',
      TASKWRAITH_MCP_AUDIT: '1',
      SCHEDULED_OCCURRENCE: '1',
      PROFILE: 'yes'
    })
  })
})

describe('getCliProviderMcpStatus', () => {
  it('returns static Cursor provider-managed MCP status without consulting settings', () => {
    const getSettings = vi.fn(() => {
      throw new Error('must not read settings')
    })
    const status = getCliProviderMcpStatus('cursor', { getSettings })

    expect(status).toMatchObject({
      provider: 'cursor',
      available: false,
      enabled: false,
      source: 'provider-managed',
      serverName: null,
      tools: [],
      sections: []
    })
    expect(status.message).toMatch(/Cursor is retired.*chat history/)
    expect(getSettings).not.toHaveBeenCalled()
  })

  it('reports retired Cursor status without resolving CLI setup', async () => {
    const getSettings = vi.fn(() => {
      throw new Error('must not read settings')
    })
    await expect(getAgentStatusSnapshotDirect('cursor', { getSettings })).resolves.toMatchObject({
      provider: 'cursor',
      available: false,
      setupRequired: false,
      error: expect.stringMatching(/Cursor is retired.*chat history/)
    })
    expect(getSettings).not.toHaveBeenCalled()
  })

  it('keeps the direct MCP wrapper explicit for Cursor adapters', async () => {
    const getSettings = vi.fn(() => {
      throw new Error('must not read settings')
    })

    await expect(getAgentMcpStatusSnapshotDirect('cursor', { getSettings })).resolves.toMatchObject({
      provider: 'cursor',
      available: false,
      enabled: false,
      source: 'provider-managed',
      serverName: null,
      tools: []
    })
    expect(getSettings).not.toHaveBeenCalled()
  })

  it('keeps Claude MCP available for user-managed servers when the TaskWraith bridge is off', () => {
    const status = getCliProviderMcpStatus('claude', {
      getSettings: () =>
        ({
          geminiMcpBridgeEnabled: false,
          userMcpServers: [
            {
              id: 'docs',
              name: 'Docs',
              enabled: true,
              transport: 'http',
              url: 'https://example.test/mcp'
            }
          ]
        }) as AppSettings
    })

    expect(status.available).toBe(true)
    expect(status.enabled).toBe(true)
    expect(status.source).toBe('provider')
    expect(status.serverName).toBe('User MCP servers')
    expect(status.tools).toEqual([])
    expect(status.message).toContain('1 user-managed MCP server')
    expect(status.message).toContain('TaskWraith MCP bridge is disabled')
  })
})

describe('Cursor CLI status/version (un-gated: normal provider)', () => {
  it('probes for version instead of returning the removed static security-unavailable sentinel', async () => {
    // Cursor is un-gated (no per-build fingerprint / no-process status gate): it
    // resolves + probes like a normal CLI provider. Version discovery actually
    // probes the binary, so a non-existent binary yields a probe error, NOT the
    // old 'security-unavailable' sentinel.
    const version = await readResolvedCliVersion({
      provider: 'cursor',
      binaryPath: '/definitely/not/a/real/cursor-agent-sentinel',
      source: 'settings'
    })
    expect(version).not.toBe('security-unavailable')
  })
})

describe('Pi CLI status', () => {
  it('keeps Pi on its own generic CLI status path instead of the Gemini fallback', async () => {
    const stat = vi
      .spyOn(fs, 'stat')
      .mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }))
    try {
      await expect(
        getAgentStatusSnapshotDirect('pi', {
          env: { PATH: '' },
          getRuntimeProfiles: () => [],
          getSettings: () => ({}) as AppSettings
        })
      ).resolves.toMatchObject({ provider: 'pi' })
    } finally {
      stat.mockRestore()
    }
  })
})

describe('Mistral Vibe auth status', () => {
  it("uses Vibe's ACP auth result and scrubs ambient metered-key credentials", async () => {
    const stat = vi.spyOn(fs, 'stat').mockImplementation(async (candidate) => {
      if (String(candidate).endsWith('vibe-acp')) {
        return {
          isFile: () => true,
          isSymbolicLink: () => false
        } as any
      }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    })
    const probeMistralAuthStatus = vi.fn(
      async ({
        binaryPath,
        env
      }: Parameters<NonNullable<CliProviderRuntimeDependencies['probeMistralAuthStatus']>>[0]) => {
        expect(binaryPath).toMatch(/vibe-acp$/)
        expect(env.MISTRAL_API_KEY).toBeUndefined()
        expect(env.MISTRAL_TOKEN).toBeUndefined()
        return {
          authState: 'authenticated' as const,
          credentialPresent: true,
          authSource: 'os_keyring',
          version: '2.24.3',
          probeStatus: 'verified' as const
        }
      }
    )

    try {
      await expect(
        getCliProviderStatus('mistral', {
          env: {
            PATH: '/fake/bin',
            MISTRAL_API_KEY: 'metered-key-must-not-qualify-the-plan-seat',
            MISTRAL_TOKEN: 'metered-token-must-not-qualify-the-plan-seat'
          },
          getRuntimeProfiles: () => [],
          getSettings: () => ({}) as AppSettings,
          probeMistralAuthStatus
        })
      ).resolves.toMatchObject({
        provider: 'mistral',
        available: true,
        version: '2.24.3',
        authState: 'authenticated',
        credentialPresent: true,
        authSource: 'os_keyring',
        probeStatus: 'verified'
      })
      expect(probeMistralAuthStatus).toHaveBeenCalledOnce()
    } finally {
      stat.mockRestore()
    }
  })
})

describe('Kimi status admission', () => {
  it('fails closed without the reviewed status seam and starts no generic discovery path', async () => {
    const getSettings = vi.fn(() => {
      throw new Error('must not read settings')
    })
    const getRuntimeProfiles = vi.fn(() => {
      throw new Error('must not resolve profiles')
    })

    await expect(
      getCliProviderStatus('kimi', { getSettings, getRuntimeProfiles })
    ).resolves.toMatchObject({
      provider: 'kimi',
      available: false,
      setupRequired: true,
      binaryPath: null,
      version: 'admission-required',
      appServer: 'acp-admission-required'
    })
    expect(getSettings).not.toHaveBeenCalled()
    expect(getRuntimeProfiles).not.toHaveBeenCalled()
  })
})

describe('Devin credential status', () => {
  /**
   * The status resolves the Devin CLI through this process's PATH, then
   * common directories under HOME, and runs its `--version`. The stat mocks
   * below answer only for a `devin` in this block's own stub directory,
   * which goes first on PATH, so the version probe runs that failing stub and
   * never an installed CLI: an installed devin first on PATH used to run with
   * no HOME in its environment and fall back to the real home. HOME and the
   * XDG roots point into the same temporary directory while these cases run.
   */
  const HERMETIC_VARIABLES = [
    'PATH',
    'HOME',
    'USERPROFILE',
    'XDG_CONFIG_HOME',
    'XDG_CACHE_HOME',
    'XDG_DATA_HOME',
    'XDG_STATE_HOME'
  ] as const
  const realEnvironment = new Map<string, string | undefined>()
  let hermeticRoot = ''
  let devinStubs = ''
  beforeAll(() => {
    hermeticRoot = realpathSync(mkdtempSync(join(tmpdir(), 'cli-runtime-devin-')))
    devinStubs = join(hermeticRoot, 'bin')
    mkdirSync(devinStubs)
    // @portability-ok: a POSIX stub that only has to be found; on win32 it
    // cannot run, which fails the version probe the same way.
    writeFileSync(join(devinStubs, 'devin'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    const home = join(hermeticRoot, 'home')
    const values: Record<(typeof HERMETIC_VARIABLES)[number], string> = {
      PATH: [devinStubs, process.env.PATH].filter(Boolean).join(delimiter),
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: join(home, '.config'),
      XDG_CACHE_HOME: join(home, '.cache'),
      XDG_DATA_HOME: join(home, '.local', 'share'),
      XDG_STATE_HOME: join(home, '.local', 'state')
    }
    for (const name of HERMETIC_VARIABLES) {
      realEnvironment.set(name, process.env[name])
      process.env[name] = values[name]
    }
  })
  afterAll(() => {
    for (const [name, value] of realEnvironment) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    rmSync(hermeticRoot, { recursive: true, force: true })
  })

  it('reports the credential lane a launch would use, without spawning `devin auth status`', async () => {
    const stat = vi.spyOn(fs, 'stat').mockImplementation(async (candidate) => {
      // Platform-correct binary match: Windows searches PATH with backslash
      // separators and PATHEXT variants (devin.exe, devin.cmd, ...), so match
      // the basename rather than a '/devin' suffix — and only in the stub
      // directory, so no installed devin can ever be resolved and run.
      const candidateName = String(candidate).split(/[\\/]/).pop() ?? ''
      if (
        dirname(String(candidate)) === devinStubs &&
        /^devin(\.[a-z0-9]+)?$/i.test(candidateName)
      ) {
        return {
          isFile: () => true,
          isSymbolicLink: () => false
        } as any
      }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    })
    const probeDevinCredentialState = vi.fn(
      ({
        env,
        ambientApiKeyAllowed
      }: Parameters<
        NonNullable<CliProviderRuntimeDependencies['probeDevinCredentialState']>
      >[0]) => {
        // The probe sees the same resolved CLI environment a launch would get.
        expect(env.WINDSURF_API_KEY).toBe('sk-ambient')
        expect(typeof ambientApiKeyAllowed).toBe('boolean')
        return {
          credentialPresent: true,
          authSource: 'env-key' as const,
          authState: 'windsurf-api-key' as const
        }
      }
    )

    try {
      await expect(
        getCliProviderStatus('devin', {
          env: { PATH: '/fake/bin', WINDSURF_API_KEY: 'sk-ambient' },
          getRuntimeProfiles: () => [],
          getSettings: () => ({}) as AppSettings,
          probeDevinCredentialState
        })
      ).resolves.toMatchObject({
        provider: 'devin',
        available: true,
        authState: 'windsurf-api-key',
        credentialPresent: true,
        authSource: 'env-key'
      })
      expect(probeDevinCredentialState).toHaveBeenCalledOnce()
    } finally {
      stat.mockRestore()
    }
  })

  it('reports a missing credential honestly instead of an unobservable state', async () => {
    const stat = vi.spyOn(fs, 'stat').mockImplementation(async (candidate) => {
      // Platform-correct binary match: Windows searches PATH with backslash
      // separators and PATHEXT variants (devin.exe, devin.cmd, ...), so match
      // the basename rather than a '/devin' suffix — and only in the stub
      // directory, so no installed devin can ever be resolved and run.
      const candidateName = String(candidate).split(/[\\/]/).pop() ?? ''
      if (
        dirname(String(candidate)) === devinStubs &&
        /^devin(\.[a-z0-9]+)?$/i.test(candidateName)
      ) {
        return { isFile: () => true, isSymbolicLink: () => false } as any
      }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    })
    try {
      await expect(
        getCliProviderStatus('devin', {
          env: { PATH: '/fake/bin' },
          getRuntimeProfiles: () => [],
          getSettings: () => ({}) as AppSettings,
          probeDevinCredentialState: () => ({
            credentialPresent: false,
            authSource: null,
            authState: 'missing'
          })
        })
      ).resolves.toMatchObject({
        provider: 'devin',
        available: true,
        authState: 'missing',
        credentialPresent: false,
        authSource: null
      })
    } finally {
      stat.mockRestore()
    }
  })
})
