import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { ModelDiscoveryRequest } from './CodexModelDiscovery'

const OUTPUT_LIMIT = 2 * 1024 * 1024

function terminateDiscoveryProcess(child: ChildProcess): void {
  if (process.platform !== 'win32' && typeof child.pid === 'number' && child.pid > 0) {
    try {
      process.kill(-child.pid, 'SIGKILL')
      return
    } catch {
      // Fall back to direct child termination if the group already exited or was not detached.
    }
  }
  try {
    child.kill('SIGKILL')
  } catch {
    // Process already exited.
  }
}

/** Run only metadata RPCs in a scratch directory, outside the user's workspace. */
export async function withModelDiscoveryProcess<T>(
  input: {
    binary: string
    args: string[]
    env: NodeJS.ProcessEnv
    protocol: 'codex' | 'acp'
    clientVersion: string
    timeoutMs?: number
  },
  read: (request: ModelDiscoveryRequest, cwd: string) => Promise<T>
): Promise<T> {
  const cwd = await mkdtemp(join(tmpdir(), 'taskwraith-model-discovery-'))
  try {
    return await new Promise<T>((resolve, reject) => {
      const child = spawn(input.binary, input.args, {
        cwd,
        env: input.env,
        stdio: 'pipe',
        shell: false,
        detached: process.platform !== 'win32'
      })
      const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
      let counter = 0
      let bytes = 0
      let done = false
      const pending = new Map<
        number,
        { resolve: (result: unknown) => void; reject: (error: Error) => void }
      >()
      const finish = (error: Error | undefined, value?: T): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        lines.close()
        child.stdin.destroy()
        child.stdout.destroy()
        child.stderr.destroy()
        terminateDiscoveryProcess(child)
        for (const entry of pending.values())
          entry.reject(error ?? new Error('Model discovery closed.'))
        pending.clear()
        if (error) reject(error)
        else resolve(value as T)
      }
      const timer = setTimeout(
        () => finish(new Error('Model discovery timed out.')),
        input.timeoutMs ?? 10_000
      )
      timer.unref?.()
      child.on('error', finish)
      child.stdin.on('error', finish)
      child.on('exit', () => finish(new Error('Model discovery runtime exited.')))
      child.stderr.resume()
      child.stdout.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > OUTPUT_LIMIT) finish(new Error('Model discovery response exceeded its limit.'))
      })
      lines.on('line', (line) => {
        try {
          const frame = JSON.parse(line)
          if (typeof frame?.id !== 'number' || frame.method) return
          const entry = pending.get(frame.id)
          if (!entry) return
          pending.delete(frame.id)
          if (frame.error) entry.reject(new Error('Model discovery RPC was rejected.'))
          else entry.resolve(frame.result)
        } catch {
          // Ignore non-protocol startup lines.
        }
      })
      const version = input.protocol === 'acp' ? { jsonrpc: '2.0' } : {}
      const request: ModelDiscoveryRequest = (method, params) =>
        new Promise((resolveRequest, rejectRequest) => {
          if (done) {
            rejectRequest(new Error('Model discovery closed.'))
            return
          }
          const id = ++counter
          pending.set(id, { resolve: resolveRequest, reject: rejectRequest })
          child.stdin.write(JSON.stringify({ ...version, id, method, params }) + '\n')
        })
      const clientInfo = { name: 'TaskWraith', version: input.clientVersion }
      void request(
        'initialize',
        input.protocol === 'acp'
          ? { protocolVersion: 1, clientInfo, clientCapabilities: {} }
          : { clientInfo, capabilities: {} }
      )
        .then(() => {
          if (input.protocol === 'codex' && !done) child.stdin.write('{"method":"initialized"}\n')
          return read(request, cwd)
        })
        .then(
          (value) => finish(undefined, value),
          (error: Error) => finish(error)
        )
    })
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {})
  }
}
