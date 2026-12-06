import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { withModelDiscoveryProcess } from './ModelDiscoveryProcess'

const temporaryRoots: string[] = []
const spawnedPids: number[] = []

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function waitForExit(pid: number, timeoutMs = 2_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return !isProcessAlive(pid)
}

afterEach(() => {
  for (const pid of spawnedPids.splice(0)) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // Already exited.
    }
  }
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('withModelDiscoveryProcess process-group teardown', () => {
  it.skipIf(process.platform === 'win32')(
    'kills spawned grandchildren in the discovery process group on completion',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'tw-discovery-pgroup-'))
      temporaryRoots.push(dir)
      const pidFile = join(dir, 'grandchild.pid')

      const script = `
        const { spawn } = require('node:child_process');
        const { writeFileSync } = require('node:fs');
        const readline = require('node:readline');
        const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000)'], {
          stdio: 'ignore'
        });
        writeFileSync(${JSON.stringify(pidFile)}, String(grandchild.pid), 'utf8');
        readline.createInterface({ input: process.stdin }).on('line', (line) => {
          const msg = JSON.parse(line);
          if (msg.method === 'initialize') {
            process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\\n');
          } else if (msg.method === 'session/new') {
            process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { ok: true } }) + '\\n');
          }
        });
      `

      const result = await withModelDiscoveryProcess(
        {
          binary: process.execPath,
          args: ['-e', script],
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
          protocol: 'acp',
          clientVersion: '1.0.0',
          timeoutMs: 5_000
        },
        (request) => request('session/new', { cwd: dir, mcpServers: [] })
      )

      expect(result).toEqual({ ok: true })
      const grandchildPid = Number(readFileSync(pidFile, 'utf8').trim())
      expect(Number.isInteger(grandchildPid) && grandchildPid > 0).toBe(true)
      spawnedPids.push(grandchildPid)
      await expect(waitForExit(grandchildPid)).resolves.toBe(true)
    }
  )

  it.skipIf(process.platform === 'win32')(
    'kills spawned grandchildren in the discovery process group on timeout',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'tw-discovery-pgroup-timeout-'))
      temporaryRoots.push(dir)
      const pidFile = join(dir, 'grandchild.pid')

      const script = `
        const { spawn } = require('node:child_process');
        const { writeFileSync } = require('node:fs');
        const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000)'], {
          stdio: 'ignore'
        });
        writeFileSync(${JSON.stringify(pidFile)}, String(grandchild.pid), 'utf8');
        setInterval(() => {}, 60000);
      `

      await expect(
        withModelDiscoveryProcess(
          {
            binary: process.execPath,
            args: ['-e', script],
            env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
            protocol: 'acp',
            clientVersion: '1.0.0',
            timeoutMs: 250
          },
          (request) => request('session/new', { cwd: dir, mcpServers: [] })
        )
      ).rejects.toThrow('Model discovery timed out.')

      const grandchildPid = Number(readFileSync(pidFile, 'utf8').trim())
      expect(Number.isInteger(grandchildPid) && grandchildPid > 0).toBe(true)
      spawnedPids.push(grandchildPid)
      await expect(waitForExit(grandchildPid)).resolves.toBe(true)
    }
  )
})
