import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createProviderKeyAccounts } from './ProviderKeyAccounts'

it('stores independent encrypted keys and projects only account metadata', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taskwraith-key-account-test-'))
  try {
    const options = {
      path: join(dir, 'keys.json'),
      encrypt: (value: string) => Buffer.from(value).toString('base64'),
      decrypt: (value: string) => Buffer.from(value, 'base64').toString()
    }
    const store = createProviderKeyAccounts(options)
    const work = store.add('claude', 'Work', 'test-work-key')
    const personal = store.add('claude', 'Personal', 'test-personal-key')
    const codex = store.add('codex', 'Work', 'test-codex-key')
    expect(readFileSync(options.path, 'utf8')).not.toContain('test-work-key')
    const reopened = createProviderKeyAccounts(options)
    expect(reopened.list('claude')).toEqual([work, personal])
    expect(reopened.getKey('claude', work.id)).toBe('test-work-key')
    expect(reopened.getKey('codex', codex.id)).toBe('test-codex-key')
    expect(reopened.getKey('codex', work.id)).toBeNull()
    expect(reopened.remove('claude', work.id)).toBe(true)
    expect(store.getKey('claude', work.id)).toBeNull()
    expect(store.getKey('claude', personal.id)).toBe('test-personal-key')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
