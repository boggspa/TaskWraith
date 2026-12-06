import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEVIN_DISCOVERY_CONFIG,
  buildDevinDiscoveryAcpArgs,
  createDevinProviderRoutes
} from './DevinProviderRoutes'
import type { AppSettings } from '../store/types'

const temporaryRoots: string[] = []

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    devinApiServerUrl: '',
    providerAccounts: {},
    ...overrides
  } as AppSettings
}

describe('DevinProviderRoutes discovery MCP isolation', () => {
  it('builds in-process ACP args with an explicit --config path', () => {
    const configPath = join('scratch', 'devin', 'config.json')
    expect(buildDevinDiscoveryAcpArgs(configPath)).toEqual([
      '--config',
      configPath,
      'acp',
      '--process-model',
      'in-process'
    ])
  })

  it('isolates XDG_CONFIG_HOME and writes a read_config_from=false config during discovery, then cleans up', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'tw-devin-routes-'))
    temporaryRoots.push(userData)

    interface ObservedCall {
      args: string[]
      env: NodeJS.ProcessEnv
      configHome: string
      configPath: string
      configBody: unknown
    }
    const observed: ObservedCall[] = []

    const discoverAcpModels = vi.fn(async (input) => {
      const configFlagIndex = input.args.indexOf('--config')
      const configPath = configFlagIndex >= 0 ? input.args[configFlagIndex + 1] : ''
      observed.push({
        args: [...input.args],
        env: { ...input.env },
        configHome: String(input.env.XDG_CONFIG_HOME ?? ''),
        configPath,
        configBody: JSON.parse(readFileSync(configPath, 'utf8'))
      })
      return [
        {
          id: 'swe-2-flash-medium',
          label: 'SWE-2 Flash Medium',
          isDefault: true
        }
      ]
    })

    const routes = createDevinProviderRoutes({
      getSettings: () => makeSettings(),
      getUserDataPath: () => userData,
      keyAccounts: {
        list: () => [{ id: 'work', label: 'Work' }],
        getKey: (_provider, id) => (id === 'work' ? 'sk-devin-test-key' : null)
      },
      discoverAcpModels,
      platform: 'darwin'
    })

    const realConfigHome = join(userData, 'real-config-home')
    const rows = await routes.discover(join(userData, 'bin', 'devin'), '1.0.0', {
      PATH: join(userData, 'bin'),
      XDG_CONFIG_HOME: realConfigHome
    })

    const workCall = observed.find((call) => call.env.WINDSURF_API_KEY === 'sk-devin-test-key')
    expect(workCall).toBeDefined()
    for (const call of observed) {
      expect(call.args).toEqual([
        '--config',
        call.configPath,
        'acp',
        '--process-model',
        'in-process'
      ])
      expect(call.configHome).toBeTruthy()
      expect(call.configHome).not.toBe(realConfigHome)
      expect(call.configPath).toBe(join(call.configHome, 'devin', 'config.json'))
      expect(call.configBody).toEqual(DEVIN_DISCOVERY_CONFIG)
      expect(existsSync(call.configHome)).toBe(false)
    }
    expect(rows.some((row) => row.connectionLabel === 'Work · API key')).toBe(true)
  })

  it('also isolates APPDATA on win32 and cleans up the scratch directory when discovery fails', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'tw-devin-routes-win-'))
    temporaryRoots.push(userData)

    const observed: Array<{ configHome: string; appData: string; apiKey: string | undefined }> = []
    const discoverAcpModels = vi.fn(async (input) => {
      const configPath = input.args[input.args.indexOf('--config') + 1]
      observed.push({
        configHome: dirname(dirname(configPath)),
        appData: String(input.env.APPDATA ?? ''),
        apiKey: input.env.WINDSURF_API_KEY
      })
      throw new Error('simulated discovery failure')
    })

    const routes = createDevinProviderRoutes({
      getSettings: () => makeSettings(),
      getUserDataPath: () => userData,
      keyAccounts: {
        list: () => [{ id: 'win', label: 'Win' }],
        getKey: (_provider, id) => (id === 'win' ? 'sk-devin-win-key' : null)
      },
      discoverAcpModels,
      platform: 'win32'
    })

    const rows = await routes.discover('devin.exe', '1.0.0', {})

    expect(rows).toEqual([])
    const winCall = observed.find((call) => call.apiKey === 'sk-devin-win-key')
    expect(winCall).toBeDefined()
    for (const call of observed) {
      expect(call.configHome).toBeTruthy()
      expect(call.appData).toBe(call.configHome)
      expect(existsSync(call.configHome)).toBe(false)
    }
  })
})
