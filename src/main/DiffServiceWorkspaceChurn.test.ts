import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Records every SYNCHRONOUS read of a file inside the fixture repository. The
// sampler runs on Electron main, so one sync read per untracked file is what
// froze the whole app for minutes on a workspace holding 632k untracked files.
const syncReads = vi.hoisted(() => ({ watchedRoot: '', paths: [] as string[] }))

vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  const record = (target: unknown): void => {
    if (
      syncReads.watchedRoot &&
      typeof target === 'string' &&
      target.startsWith(syncReads.watchedRoot)
    ) {
      syncReads.paths.push(target)
    }
  }
  return {
    ...actual,
    readFileSync: ((target: fs.PathOrFileDescriptor, options?: unknown) => {
      record(target)
      return actual.readFileSync(target, options as Parameters<typeof actual.readFileSync>[1])
    }) as typeof actual.readFileSync,
    statSync: ((target: fs.PathLike, options?: unknown) => {
      record(target)
      return actual.statSync(target, options as Parameters<typeof actual.statSync>[1])
    }) as typeof actual.statSync
  }
})

import { sampleWorkspaceChurn, WORKSPACE_CHURN_SAMPLE_LIMITS } from './DiffService'

const TEST_PREFIX = 'taskwraith-churn-sample-test-'
const createdDirs: string[] = []

function runGit(cwd: string, args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf-8' })
  expect(result.status, result.stderr || result.stdout).toBe(0)
}

/** A committed repository; the returned path is the realpath, as the sampler sees it. */
function makeRepo(): string {
  const created = fs.mkdtempSync(path.join(os.tmpdir(), TEST_PREFIX))
  createdDirs.push(created)
  const repoDir = fs.realpathSync.native(created)
  runGit(repoDir, ['init', '-q'])
  runGit(repoDir, ['config', 'user.email', 'test@example.invalid'])
  runGit(repoDir, ['config', 'user.name', 'TaskWraith Test'])
  fs.writeFileSync(path.join(repoDir, 'tracked.txt'), 'one\n')
  runGit(repoDir, ['add', '--', 'tracked.txt'])
  runGit(repoDir, ['commit', '-q', '-m', 'base'])
  return repoDir
}

function writeUntracked(repoDir: string, count: number, contents = 'line\n'): void {
  fs.mkdirSync(path.join(repoDir, 'captures'), { recursive: true })
  for (let index = 0; index < count; index += 1) {
    fs.writeFileSync(path.join(repoDir, 'captures', `capture-${index}.txt`), contents)
  }
}

async function sampleWatchingSyncReads(
  repoDir: string,
  limits?: Parameters<typeof sampleWorkspaceChurn>[1]
): Promise<Awaited<ReturnType<typeof sampleWorkspaceChurn>>> {
  syncReads.watchedRoot = repoDir
  try {
    return await sampleWorkspaceChurn(repoDir, limits)
  } finally {
    syncReads.watchedRoot = ''
  }
}

afterEach(() => {
  syncReads.paths = []
  for (const dir of createdDirs.splice(0)) {
    // Remove only the exact directory mkdtemp returned in this file.
    expect(path.dirname(dir)).toBe(os.tmpdir())
    expect(path.basename(dir).startsWith(TEST_PREFIX)).toBe(true)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('sampleWorkspaceChurn', () => {
  it('counts tracked and untracked churn without synchronous file reads on the calling thread', async () => {
    const repoDir = makeRepo()
    fs.writeFileSync(path.join(repoDir, 'tracked.txt'), 'one\ntwo\nthree\n')
    fs.writeFileSync(path.join(repoDir, 'new.ts'), 'a\nb\n')
    fs.writeFileSync(path.join(repoDir, 'no-trailing-newline.md'), 'x')
    fs.writeFileSync(path.join(repoDir, 'empty.txt'), '')
    fs.writeFileSync(path.join(repoDir, 'image.bin'), Buffer.from([0x89, 0x00, 0x0a, 0x41]))
    const vendored = path.join(repoDir, 'packages', 'app', 'node_modules', 'pkg')
    fs.mkdirSync(vendored, { recursive: true })
    fs.writeFileSync(path.join(vendored, 'index.js'), 'noise\n')

    const sample = await sampleWatchingSyncReads(repoDir)

    expect(sample).toEqual({
      tracked: { 'tracked.txt': { additions: 2, deletions: 0 } },
      untracked: {
        'empty.txt': { additions: 0, deletions: 0 },
        'image.bin': { additions: 0, deletions: 0, binary: true },
        'new.ts': { additions: 2, deletions: 0 },
        'no-trailing-newline.md': { additions: 1, deletions: 0 }
      }
    })
    expect(syncReads.paths).toEqual([])
  })

  it('declines the sample instead of reading every file when untracked files exceed the cap', async () => {
    const repoDir = makeRepo()
    writeUntracked(repoDir, 6)

    const sample = await sampleWatchingSyncReads(repoDir, { maxUntrackedFiles: 5 })

    expect(sample).toBeNull()
    expect(syncReads.paths).toEqual([])
  })

  it('still counts a workspace that sits exactly at the untracked-file cap', async () => {
    const repoDir = makeRepo()
    writeUntracked(repoDir, 5)

    const sample = await sampleWatchingSyncReads(repoDir, { maxUntrackedFiles: 5 })

    expect(Object.keys(sample?.untracked ?? {})).toHaveLength(5)
    expect(sample?.untracked['captures/capture-0.txt']).toEqual({ additions: 1, deletions: 0 })
  })

  it('declines the sample when the untracked files exceed the read budget', async () => {
    const repoDir = makeRepo()
    writeUntracked(repoDir, 4, 'four\nlines\nof\ntext\n')

    const sample = await sampleWatchingSyncReads(repoDir, { maxUntrackedBytes: 40 })

    expect(sample).toBeNull()
  })

  it('declines the sample when git status output exceeds its bound', async () => {
    const repoDir = makeRepo()
    writeUntracked(repoDir, 20)

    const sample = await sampleWatchingSyncReads(repoDir, { maxGitOutputBytes: 64 })

    expect(sample).toBeNull()
  })

  it('declines the sample when git does not answer before the deadline', async () => {
    const repoDir = makeRepo()
    writeUntracked(repoDir, 1)

    const sample = await sampleWatchingSyncReads(repoDir, { gitTimeoutMs: 1 })

    expect(sample).toBeNull()
  })

  it('bounds the default sample far below the workspace that froze the app', () => {
    expect(WORKSPACE_CHURN_SAMPLE_LIMITS.maxUntrackedFiles).toBeLessThanOrEqual(2_000)
    expect(WORKSPACE_CHURN_SAMPLE_LIMITS.maxUntrackedBytes).toBeLessThanOrEqual(32 * 1024 * 1024)
    expect(WORKSPACE_CHURN_SAMPLE_LIMITS.gitTimeoutMs).toBeLessThanOrEqual(15_000)
  })
})
