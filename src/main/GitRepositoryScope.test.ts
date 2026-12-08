import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createGitRepositoryRootResolver,
  externalGitRepositoryRootIsSelfContained,
  gitRepositoryRootForPath,
  gitRepositoryRootForPathAsync,
  registeredWorkspaceGitRootIsAllowed
} from './GitRepositoryScope'

const tempPaths: string[] = []

function makeTempDir(): string {
  const tempPath = fs.mkdtempSync(path.join(os.tmpdir(), 'taskwraith-git-scope-'))
  tempPaths.push(tempPath)
  return tempPath
}

afterEach(() => {
  for (const tempPath of tempPaths.splice(0)) {
    fs.rmSync(tempPath, { recursive: true, force: true })
  }
})

describe('gitRepositoryRootForPath', () => {
  it('returns a repository root', () => {
    const repositoryRoot = makeTempDir()
    fs.mkdirSync(path.join(repositoryRoot, '.git'))

    expect(gitRepositoryRootForPath(repositoryRoot, (candidate) => candidate)).toBe(
      fs.realpathSync.native(repositoryRoot)
    )
  })

  it('walks from a subdirectory to its repository root', () => {
    const repositoryRoot = makeTempDir()
    const subdirectory = path.join(repositoryRoot, 'packages', 'app')
    fs.mkdirSync(path.join(repositoryRoot, '.git'))
    fs.mkdirSync(subdirectory, { recursive: true })

    expect(gitRepositoryRootForPath(subdirectory, () => repositoryRoot)).toBe(
      fs.realpathSync.native(repositoryRoot)
    )
  })

  it('returns null outside a repository', () => {
    expect(gitRepositoryRootForPath(makeTempDir(), () => null)).toBeNull()
  })

  it('does not treat a nested child repository as the registered root repository', () => {
    const registeredRoot = makeTempDir()
    const nestedRepository = path.join(registeredRoot, 'nested-repository')
    const init = spawnSync('git', ['init', '--quiet', nestedRepository], { encoding: 'utf8' })
    expect(init.status, init.stderr).toBe(0)

    expect(gitRepositoryRootForPath(registeredRoot)).toBeNull()
  })

  it('accepts a regular .git file used by worktrees', () => {
    const repositoryRoot = makeTempDir()
    fs.writeFileSync(path.join(repositoryRoot, '.git'), 'gitdir: /tmp/example-worktree\n')

    expect(gitRepositoryRootForPath(repositoryRoot, (candidate) => candidate)).toBe(
      fs.realpathSync.native(repositoryRoot)
    )
  })

  it('resolves a symlinked candidate path before finding the repository', () => {
    const tempRoot = makeTempDir()
    const repositoryRoot = path.join(tempRoot, 'repository')
    const subdirectory = path.join(repositoryRoot, 'src')
    const aliasPath = path.join(tempRoot, 'repository-alias')
    fs.mkdirSync(path.join(repositoryRoot, '.git'), { recursive: true })
    fs.mkdirSync(subdirectory)
    fs.symlinkSync(subdirectory, aliasPath, 'dir')

    expect(gitRepositoryRootForPath(aliasPath, () => repositoryRoot)).toBe(
      fs.realpathSync.native(repositoryRoot)
    )
  })

  it('rejects a symlinked .git marker', () => {
    const tempRoot = makeTempDir()
    const repositoryRoot = path.join(tempRoot, 'repository')
    const gitDirectory = path.join(tempRoot, 'git-directory')
    fs.mkdirSync(repositoryRoot)
    fs.mkdirSync(gitDirectory)
    fs.symlinkSync(gitDirectory, path.join(repositoryRoot, '.git'), 'dir')

    expect(gitRepositoryRootForPath(repositoryRoot, () => repositoryRoot)).toBeNull()
  })

  it('rejects a .git indirection whose actual Git worktree is outside the candidate', () => {
    const tempRoot = makeTempDir()
    const backingRepository = path.join(tempRoot, 'backing')
    const signedDirectory = path.join(tempRoot, 'signed')
    const outsideWorktree = path.join(tempRoot, 'outside')
    fs.mkdirSync(signedDirectory)
    fs.mkdirSync(outsideWorktree)
    const init = spawnSync('git', ['init', '--quiet', backingRepository], { encoding: 'utf8' })
    expect(init.status, init.stderr).toBe(0)
    const configure = spawnSync(
      'git',
      ['--git-dir', path.join(backingRepository, '.git'), 'config', 'core.worktree', outsideWorktree],
      { encoding: 'utf8' }
    )
    expect(configure.status, configure.stderr).toBe(0)
    fs.writeFileSync(
      path.join(signedDirectory, '.git'),
      `gitdir: ${path.join(backingRepository, '.git')}\n`
    )

    expect(gitRepositoryRootForPath(signedDirectory)).toBeNull()
  })
})

describe('gitRepositoryRootForPathAsync', () => {
  it('applies the same filesystem checks to an injected answer', async () => {
    const tempRoot = makeTempDir()
    const repositoryRoot = path.join(tempRoot, 'repository')
    const subdirectory = path.join(repositoryRoot, 'src')
    const aliasPath = path.join(tempRoot, 'repository-alias')
    const symlinkedMarkerRoot = path.join(tempRoot, 'symlinked-marker')
    fs.mkdirSync(path.join(repositoryRoot, '.git'), { recursive: true })
    fs.mkdirSync(subdirectory)
    fs.symlinkSync(subdirectory, aliasPath, 'dir')
    fs.mkdirSync(symlinkedMarkerRoot)
    fs.symlinkSync(path.join(repositoryRoot, '.git'), path.join(symlinkedMarkerRoot, '.git'), 'dir')
    const resolve = createGitRepositoryRootResolver(async (candidate) =>
      candidate.startsWith(fs.realpathSync.native(repositoryRoot)) ? repositoryRoot : candidate
    )

    await expect(resolve(repositoryRoot)).resolves.toBe(fs.realpathSync.native(repositoryRoot))
    await expect(resolve(aliasPath)).resolves.toBe(fs.realpathSync.native(repositoryRoot))
    await expect(resolve(symlinkedMarkerRoot)).resolves.toBeNull()
    await expect(resolve(path.join(tempRoot, 'missing'))).resolves.toBeNull()
    await expect(createGitRepositoryRootResolver(async () => null)(repositoryRoot)).resolves.toBeNull()
  })

  it('answers exactly as the synchronous form does against real Git', async () => {
    const tempRoot = makeTempDir()
    const repository = path.join(tempRoot, 'repository')
    const subdirectory = path.join(repository, 'packages', 'app')
    const plainDirectory = path.join(tempRoot, 'plain')
    const parentOfNested = path.join(tempRoot, 'parent')
    const init = spawnSync('git', ['init', '--quiet', repository], { encoding: 'utf8' })
    expect(init.status, init.stderr).toBe(0)
    fs.mkdirSync(subdirectory, { recursive: true })
    fs.mkdirSync(plainDirectory)
    const nested = spawnSync('git', ['init', '--quiet', path.join(parentOfNested, 'nested')], {
      encoding: 'utf8'
    })
    expect(nested.status, nested.stderr).toBe(0)

    for (const candidate of [repository, subdirectory, plainDirectory, parentOfNested]) {
      await expect(gitRepositoryRootForPathAsync(candidate), candidate).resolves.toBe(
        gitRepositoryRootForPath(candidate)
      )
    }
    expect(gitRepositoryRootForPath(subdirectory)).toBe(fs.realpathSync.native(repository))
    expect(gitRepositoryRootForPath(plainDirectory)).toBeNull()
  })

  it('shares one probe between overlapping requests and probes again afterwards', async () => {
    const repositoryRoot = makeTempDir()
    fs.mkdirSync(path.join(repositoryRoot, '.git'))
    const canonicalRoot = fs.realpathSync.native(repositoryRoot)
    const releases: Array<(topLevel: string | null) => void> = []
    const probed: string[] = []
    const resolve = createGitRepositoryRootResolver((candidate) => {
      probed.push(candidate)
      return new Promise((release) => releases.push(release))
    })

    const first = resolve(repositoryRoot)
    const second = resolve(repositoryRoot)
    await vi.waitFor(() => expect(releases).toHaveLength(1))
    releases[0](canonicalRoot)
    await expect(Promise.all([first, second])).resolves.toEqual([canonicalRoot, canonicalRoot])
    expect(probed).toEqual([canonicalRoot])

    // Nothing is remembered: the answer changed, and the next request sees it.
    const third = resolve(repositoryRoot)
    await vi.waitFor(() => expect(releases).toHaveLength(2))
    releases[1](null)
    await expect(third).resolves.toBeNull()
    expect(probed).toEqual([canonicalRoot, canonicalRoot])
  })

  it('turns a probe that throws into an unresolved root', async () => {
    const repositoryRoot = makeTempDir()
    fs.mkdirSync(path.join(repositoryRoot, '.git'))
    const resolve = createGitRepositoryRootResolver(async () => {
      throw new Error('git is unavailable')
    })

    await expect(resolve(repositoryRoot)).resolves.toBeNull()
    // The failed probe is not left behind to answer the next request.
    await expect(resolve(repositoryRoot)).resolves.toBeNull()
  })
})

describe('externalGitRepositoryRootIsSelfContained', () => {
  it('accepts a real .git directory inside the external repository root', () => {
    const repositoryRoot = makeTempDir()
    fs.mkdirSync(path.join(repositoryRoot, '.git'))

    expect(externalGitRepositoryRootIsSelfContained(repositoryRoot)).toBe(true)
  })

  it('rejects a .git file even though registered workspaces may use one for worktrees', () => {
    const repositoryRoot = makeTempDir()
    fs.writeFileSync(path.join(repositoryRoot, '.git'), 'gitdir: /tmp/example-worktree\n')

    expect(externalGitRepositoryRootIsSelfContained(repositoryRoot)).toBe(false)
  })

  it('rejects a symlinked .git directory', () => {
    const tempRoot = makeTempDir()
    const repositoryRoot = path.join(tempRoot, 'repository')
    const redirectedGitDirectory = path.join(tempRoot, 'redirected-git-directory')
    fs.mkdirSync(repositoryRoot)
    fs.mkdirSync(redirectedGitDirectory)
    fs.symlinkSync(redirectedGitDirectory, path.join(repositoryRoot, '.git'), 'dir')

    expect(externalGitRepositoryRootIsSelfContained(repositoryRoot)).toBe(false)
  })

  it('rejects missing roots and missing .git markers', () => {
    const repositoryRoot = makeTempDir()

    expect(externalGitRepositoryRootIsSelfContained(repositoryRoot)).toBe(false)
    expect(externalGitRepositoryRootIsSelfContained(path.join(repositoryRoot, 'missing'))).toBe(
      false
    )
  })
})

describe('registeredWorkspaceGitRootIsAllowed', () => {
  it('allows a registered plain directory outside Git', () => {
    expect(registeredWorkspaceGitRootIsAllowed('/workspace/plain', null)).toBe(true)
  })

  it('allows the registered repository root itself', () => {
    expect(registeredWorkspaceGitRootIsAllowed('/workspace/repo', '/workspace/repo')).toBe(true)
  })

  it('rejects a registered subdirectory whose Git root is an ancestor', () => {
    expect(registeredWorkspaceGitRootIsAllowed('/workspace/repo/app', '/workspace/repo')).toBe(
      false
    )
  })
})
