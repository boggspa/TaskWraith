import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { scrubCliEnv } from './CliEnvSecurity'

type GitTopLevelProbe = (candidatePath: string) => string | null
type AsyncGitTopLevelProbe = (candidatePath: string) => Promise<string | null>

const GIT_TOP_LEVEL_PROBE_TIMEOUT_MS = 5_000
/** `spawnSync`'s default `maxBuffer`; the async probe refuses at the same size. */
const GIT_TOP_LEVEL_PROBE_MAX_OUTPUT_BYTES = 1024 * 1024

/**
 * External Git authority must be self-contained inside the granted directory.
 * A regular `.git` file can redirect Git metadata to another filesystem root,
 * so only a real in-root directory is safe for an otherwise unregistered repo.
 * Registered workspaces continue to use `gitRepositoryRootForPath`, which
 * intentionally accepts linked-worktree `.git` files.
 */
export function externalGitRepositoryRootIsSelfContained(repositoryRoot: string): boolean {
  try {
    const root = fs.realpathSync.native(path.resolve(repositoryRoot))
    if (!fs.statSync(root).isDirectory()) return false
    const marker = fs.lstatSync(path.join(root, '.git'))
    return !marker.isSymbolicLink() && marker.isDirectory()
  } catch {
    return false
  }
}

function gitTopLevelProbeEnv(): NodeJS.ProcessEnv {
  const env = scrubCliEnv(process.env)
  for (const key of Object.keys(env)) {
    if (key.toUpperCase().startsWith('GIT_')) delete env[key]
  }
  env.GIT_TERMINAL_PROMPT = '0'
  return env
}

function gitTopLevelProbeArgs(candidatePath: string): string[] {
  return ['-C', candidatePath, 'rev-parse', '--show-toplevel']
}

function probeGitTopLevel(candidatePath: string): string | null {
  const result = spawnSync('git', gitTopLevelProbeArgs(candidatePath), {
    encoding: 'utf8',
    env: gitTopLevelProbeEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: GIT_TOP_LEVEL_PROBE_TIMEOUT_MS
  })
  if (result.error || result.status !== 0) return null
  const topLevel = result.stdout.trim()
  return topLevel || null
}

/**
 * The same question as `probeGitTopLevel`, asked without holding the calling
 * thread for the life of the child: same command, same scrubbed environment,
 * same stdio, same timeout, and the same null for every failure.
 */
function probeGitTopLevelAsync(candidatePath: string): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (topLevel: string | null): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(topLevel)
    }
    try {
      const child = spawn('git', gitTopLevelProbeArgs(candidatePath), {
        env: gitTopLevelProbeEnv(),
        stdio: ['ignore', 'pipe', 'pipe']
      })
      const refuse = (): void => {
        child.kill()
        finish(null)
      }
      timer = setTimeout(refuse, GIT_TOP_LEVEL_PROBE_TIMEOUT_MS)
      let stdout = ''
      let outputBytes = 0
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        outputBytes += Buffer.byteLength(chunk)
        if (outputBytes > GIT_TOP_LEVEL_PROBE_MAX_OUTPUT_BYTES) return refuse()
        stdout += chunk
      })
      // Read and discard, so a verbose failure cannot fill the pipe and hang.
      child.stderr.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length
        if (outputBytes > GIT_TOP_LEVEL_PROBE_MAX_OUTPUT_BYTES) refuse()
      })
      child.on('error', () => finish(null))
      child.on('close', (code) => finish(code === 0 ? stdout.trim() || null : null))
    } catch {
      finish(null)
    }
  })
}

/** Resolve the candidate through the filesystem, or null when it is no directory. */
function resolveGitScopeCandidate(candidatePath: string): string | null {
  const candidate = fs.realpathSync.native(path.resolve(candidatePath))
  return fs.statSync(candidate).isDirectory() ? candidate : null
}

/** Accept what Git reported only as a real directory with an unlinked `.git`. */
function acceptReportedGitTopLevel(reportedTopLevel: string | null): string | null {
  if (!reportedTopLevel) return null
  const repositoryRoot = fs.realpathSync.native(path.resolve(reportedTopLevel))
  if (!fs.statSync(repositoryRoot).isDirectory()) return null
  const marker = fs.lstatSync(path.join(repositoryRoot, '.git'))
  if (marker.isSymbolicLink()) return null
  return marker.isDirectory() || marker.isFile() ? repositoryRoot : null
}

/**
 * Return the canonical root of the Git repository containing `candidatePath`.
 *
 * The candidate is resolved through the filesystem before ancestors are
 * inspected so aliases cannot change the boundary. A `.git` marker may be a
 * normal directory or file (as used by worktrees), but never a symlink.
 */
export function gitRepositoryRootForPath(
  candidatePath: string,
  probe: GitTopLevelProbe = probeGitTopLevel
): string | null {
  try {
    const candidate = resolveGitScopeCandidate(candidatePath)
    return candidate ? acceptReportedGitTopLevel(probe(candidate)) : null
  } catch {
    return null
  }
}

/**
 * `gitRepositoryRootForPath` for callers that can wait on a promise.
 *
 * The synchronous form runs `git rev-parse` to completion on the thread that
 * calls it. Every renderer Git request asks this question first, on the
 * Electron main thread, so each one stopped the whole app for the life of a
 * Git process: measured 2026-12-08 at 72–89 ms per request. This form asks the
 * same question and applies the same filesystem checks to the answer; only the
 * wait moves off the thread.
 *
 * Requests for one candidate that overlap share a single Git process. Nothing
 * is remembered once it answers: a request that starts afterwards probes
 * again, so an answer is never older than the probe that produced it. The
 * filesystem checks run per request, after the shared answer arrives.
 */
export function createGitRepositoryRootResolver(
  probe: AsyncGitTopLevelProbe = probeGitTopLevelAsync
): (candidatePath: string) => Promise<string | null> {
  const inFlight = new Map<string, Promise<string | null>>()
  const probeOnce = (candidate: string): Promise<string | null> => {
    const pending = inFlight.get(candidate)
    if (pending) return pending
    const started = Promise.resolve()
      .then(() => probe(candidate))
      .finally(() => {
        if (inFlight.get(candidate) === started) inFlight.delete(candidate)
      })
    inFlight.set(candidate, started)
    return started
  }
  return async (candidatePath) => {
    try {
      const candidate = resolveGitScopeCandidate(candidatePath)
      return candidate ? acceptReportedGitTopLevel(await probeOnce(candidate)) : null
    } catch {
      return null
    }
  }
}

/** The shared resolver for production callers; see the factory above. */
export const gitRepositoryRootForPathAsync = createGitRepositoryRootResolver()

/**
 * A registered workspace may be a repository root or a plain directory. A
 * non-null, different repository root means Git would widen the read to an
 * ancestor checkout and must remain blocked.
 */
export function registeredWorkspaceGitRootIsAllowed(
  workspaceRoot: string,
  repositoryRoot: string | null
): boolean {
  return repositoryRoot === null || path.resolve(repositoryRoot) === path.resolve(workspaceRoot)
}
