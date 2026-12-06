import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GEMINI_MCP_BRIDGE_ARG, GEMINI_MCP_BRIDGE_ENV } from '../geminiMcpConstants'
import { MCP_BRIDGE_ROUTE_FROM_ENV_ARG } from '../mcp/McpBridgeRoute'
import { CursorGlobalBrokerRegistryLeaseCoordinator } from './CursorGlobalBrokerRegistryLease'
import { CURSOR_MCP_SERVER_NAME, CURSOR_SCOPED_MCP_SERVER_NAME } from './CursorMcpBridge'
import { repairStaleCursorGlobalBrokerOnStartup } from './CursorGlobalBrokerStartupRepair'

const temporaryRoots: string[] = []

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    nodeFs.rmSync(root, { recursive: true, force: true })
  }
})

function createFixture(initial?: unknown) {
  const root = nodeFs.realpathSync(nodeFs.mkdtempSync(join(tmpdir(), 'tw-cursor-startup-repair-')))
  temporaryRoots.push(root)
  const registryDirectory = join(root, '.cursor')
  const registryPath = join(registryDirectory, 'mcp.json')
  if (initial !== undefined) {
    nodeFs.mkdirSync(registryDirectory, { recursive: true, mode: 0o700 })
    const bytes = typeof initial === 'string' ? initial : `${JSON.stringify(initial, null, 2)}\n`
    nodeFs.writeFileSync(registryPath, bytes, { encoding: 'utf8', mode: 0o600 })
  }
  const packagedExecutable = join(root, 'TaskWraith.app', 'Contents', 'MacOS', 'TaskWraith')
  const devElectronExecutable = join(
    root,
    'repo',
    'node_modules',
    'electron',
    'dist',
    'Electron.app',
    'Contents',
    'MacOS',
    'Electron'
  )
  const devRepoRoot = join(root, 'repo')
  return {
    root,
    registryDirectory,
    registryPath,
    packagedExecutable,
    devElectronExecutable,
    devRepoRoot
  }
}

const STATIC_ARGS = [GEMINI_MCP_BRIDGE_ARG, MCP_BRIDGE_ROUTE_FROM_ENV_ARG]

describe('repairStaleCursorGlobalBrokerOnStartup', () => {
  it('repairs a stale dev-Electron taskwraith-broker entry and preserves unrelated user servers', async () => {
    const fx = createFixture()
    nodeFs.mkdirSync(fx.registryDirectory, { recursive: true, mode: 0o700 })
    nodeFs.writeFileSync(
      fx.registryPath,
      `${JSON.stringify(
        {
          customTopLevel: true,
          mcpServers: {
            agbench: { command: 'node', args: ['web-fetch.cjs'] },
            taskwraith: { command: 'node', args: ['taskwraith-mcp-server.cjs'] },
            [CURSOR_MCP_SERVER_NAME]: {
              args: [fx.devRepoRoot, ...STATIC_ARGS],
              command: fx.devElectronExecutable,
              env: { [GEMINI_MCP_BRIDGE_ENV]: '1' }
            },
            [CURSOR_SCOPED_MCP_SERVER_NAME]: {
              command: fx.devElectronExecutable,
              args: [fx.devRepoRoot, GEMINI_MCP_BRIDGE_ARG]
            }
          }
        },
        null,
        2
      )}\n`,
      { encoding: 'utf8', mode: 0o600 }
    )

    const leases = new CursorGlobalBrokerRegistryLeaseCoordinator()
    const result = await repairStaleCursorGlobalBrokerOnStartup({
      isPackaged: true,
      isIsolatedInstance: false,
      getBridgeCommandStatus: () => ({ command: fx.packagedExecutable, available: true }),
      getStaticRegistrationArgs: () => [...STATIC_ARGS],
      registryPath: fx.registryPath,
      registryDirectory: fx.registryDirectory,
      fs: nodeFs,
      leases,
      fsyncDirectory: false
    })

    expect(result).toEqual({ outcome: 'repaired' })
    const updated = JSON.parse(nodeFs.readFileSync(fx.registryPath, 'utf8'))
    expect(updated.customTopLevel).toBe(true)
    expect(updated.mcpServers.agbench).toEqual({ command: 'node', args: ['web-fetch.cjs'] })
    expect(updated.mcpServers.taskwraith).toEqual({
      command: 'node',
      args: ['taskwraith-mcp-server.cjs']
    })
    expect(updated.mcpServers[CURSOR_SCOPED_MCP_SERVER_NAME]).toBeUndefined()
    expect(updated.mcpServers[CURSOR_MCP_SERVER_NAME]).toEqual({
      command: fx.packagedExecutable,
      args: STATIC_ARGS,
      env: { [GEMINI_MCP_BRIDGE_ENV]: '1' }
    })

    // A second startup pass sees it as already current (even with sorted keys) and skips acquiring a lease.
    const acquireSpy = vi.spyOn(leases, 'acquire')
    const second = await repairStaleCursorGlobalBrokerOnStartup({
      isPackaged: true,
      isIsolatedInstance: false,
      getBridgeCommandStatus: () => ({ command: fx.packagedExecutable, available: true }),
      getStaticRegistrationArgs: () => [...STATIC_ARGS],
      registryPath: fx.registryPath,
      registryDirectory: fx.registryDirectory,
      fs: nodeFs,
      leases,
      fsyncDirectory: false
    })
    expect(second).toEqual({ outcome: 'skipped', reason: 'already-current' })
    expect(acquireSpy).not.toHaveBeenCalled()
  })

  it('skips when not packaged, isolated, translocated, or command unavailable', async () => {
    const fx = createFixture({
      mcpServers: {
        [CURSOR_MCP_SERVER_NAME]: {
          command: 'stale',
          args: STATIC_ARGS
        }
      }
    })
    const leases = new CursorGlobalBrokerRegistryLeaseCoordinator()
    const acquireSpy = vi.spyOn(leases, 'acquire')
    const original = nodeFs.readFileSync(fx.registryPath, 'utf8')

    await expect(
      repairStaleCursorGlobalBrokerOnStartup({
        isPackaged: false,
        getBridgeCommandStatus: () => ({ command: fx.devElectronExecutable, available: true }),
        getStaticRegistrationArgs: () => [fx.devRepoRoot, ...STATIC_ARGS],
        registryPath: fx.registryPath,
        registryDirectory: fx.registryDirectory,
        fs: nodeFs,
        leases
      })
    ).resolves.toEqual({ outcome: 'skipped', reason: 'not-packaged' })

    await expect(
      repairStaleCursorGlobalBrokerOnStartup({
        isPackaged: true,
        isIsolatedInstance: true,
        getBridgeCommandStatus: () => ({ command: fx.packagedExecutable, available: true }),
        getStaticRegistrationArgs: () => [...STATIC_ARGS],
        registryPath: fx.registryPath,
        registryDirectory: fx.registryDirectory,
        fs: nodeFs,
        leases
      })
    ).resolves.toEqual({ outcome: 'skipped', reason: 'isolated-instance' })

    await expect(
      repairStaleCursorGlobalBrokerOnStartup({
        isPackaged: true,
        getBridgeCommandStatus: () => ({
          // This models a macOS path even when the test host is Windows.
          command: '/private/var/folders/x/y/T/AppTranslocation/UUID/d/TaskWraith',
          available: true
        }),
        getStaticRegistrationArgs: () => [...STATIC_ARGS],
        registryPath: fx.registryPath,
        registryDirectory: fx.registryDirectory,
        fs: nodeFs,
        leases
      })
    ).resolves.toEqual({ outcome: 'skipped', reason: 'command-unavailable' })

    await expect(
      repairStaleCursorGlobalBrokerOnStartup({
        isPackaged: true,
        getBridgeCommandStatus: () => ({ command: fx.packagedExecutable, available: false }),
        getStaticRegistrationArgs: () => [...STATIC_ARGS],
        registryPath: fx.registryPath,
        registryDirectory: fx.registryDirectory,
        fs: nodeFs,
        leases
      })
    ).resolves.toEqual({ outcome: 'skipped', reason: 'command-unavailable' })

    expect(acquireSpy).not.toHaveBeenCalled()
    expect(nodeFs.readFileSync(fx.registryPath, 'utf8')).toBe(original)
  })

  it('does not create ~/.cursor/mcp.json when absent or add taskwraith-broker when no owned entry exists', async () => {
    const missingFx = createFixture()
    const leases = new CursorGlobalBrokerRegistryLeaseCoordinator()

    await expect(
      repairStaleCursorGlobalBrokerOnStartup({
        isPackaged: true,
        getBridgeCommandStatus: () => ({ command: missingFx.packagedExecutable, available: true }),
        getStaticRegistrationArgs: () => [...STATIC_ARGS],
        registryPath: missingFx.registryPath,
        registryDirectory: missingFx.registryDirectory,
        fs: nodeFs,
        leases
      })
    ).resolves.toEqual({ outcome: 'skipped', reason: 'registry-missing' })
    expect(nodeFs.existsSync(missingFx.registryDirectory)).toBe(false)

    const userOnlyFx = createFixture({
      mcpServers: {
        taskwraith: { command: 'node', args: ['user-web-server.cjs'] }
      }
    })
    const original = nodeFs.readFileSync(userOnlyFx.registryPath, 'utf8')
    await expect(
      repairStaleCursorGlobalBrokerOnStartup({
        isPackaged: true,
        getBridgeCommandStatus: () => ({ command: userOnlyFx.packagedExecutable, available: true }),
        getStaticRegistrationArgs: () => [...STATIC_ARGS],
        registryPath: userOnlyFx.registryPath,
        registryDirectory: userOnlyFx.registryDirectory,
        fs: nodeFs,
        leases
      })
    ).resolves.toEqual({ outcome: 'skipped', reason: 'no-owned-entry' })
    expect(nodeFs.readFileSync(userOnlyFx.registryPath, 'utf8')).toBe(original)
  })

  it('skips invalid JSON and symlink targets without modifying them', async () => {
    const badJsonFx = createFixture('{not-json')
    const leases = new CursorGlobalBrokerRegistryLeaseCoordinator()
    await expect(
      repairStaleCursorGlobalBrokerOnStartup({
        isPackaged: true,
        getBridgeCommandStatus: () => ({ command: badJsonFx.packagedExecutable, available: true }),
        getStaticRegistrationArgs: () => [...STATIC_ARGS],
        registryPath: badJsonFx.registryPath,
        registryDirectory: badJsonFx.registryDirectory,
        fs: nodeFs,
        leases
      })
    ).resolves.toEqual({ outcome: 'skipped', reason: 'registry-unparseable' })

    if (process.platform !== 'win32') {
      const symlinkFx = createFixture()
      nodeFs.mkdirSync(symlinkFx.registryDirectory, { recursive: true, mode: 0o700 })
      const realTarget = join(symlinkFx.root, 'outside.json')
      nodeFs.writeFileSync(
        realTarget,
        JSON.stringify({
          mcpServers: { [CURSOR_MCP_SERVER_NAME]: { command: 'stale', args: [] } }
        }),
        'utf8'
      )
      nodeFs.symlinkSync(realTarget, symlinkFx.registryPath)
      await expect(
        repairStaleCursorGlobalBrokerOnStartup({
          isPackaged: true,
          getBridgeCommandStatus: () => ({
            command: symlinkFx.packagedExecutable,
            available: true
          }),
          getStaticRegistrationArgs: () => [...STATIC_ARGS],
          registryPath: symlinkFx.registryPath,
          registryDirectory: symlinkFx.registryDirectory,
          fs: nodeFs,
          leases
        })
      ).resolves.toEqual({ outcome: 'skipped', reason: 'registry-unsafe' })
    }
  })
})
