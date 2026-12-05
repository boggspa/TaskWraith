import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface ProviderKeyAccount {
  id: string
  label: string
}

interface StoredAccount extends ProviderKeyAccount {
  encryptedKey: string
}

type AccountsByProvider = Record<string, StoredAccount[]>

export class ProviderKeyAccountError extends Error {}

export function createProviderKeyAccounts(options: {
  path: string
  encrypt: (key: string) => string | null
  decrypt: (encrypted: string) => string | null
}) {
  function read(): AccountsByProvider {
    try {
      return JSON.parse(readFileSync(options.path, 'utf8')) as AccountsByProvider
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
      throw new ProviderKeyAccountError('Saved provider accounts could not be read.')
    }
  }

  function write(accounts: AccountsByProvider): void {
    const tempPath = `${options.path}.${randomUUID()}.tmp`
    try {
      mkdirSync(dirname(options.path), { recursive: true, mode: 0o700 })
      writeFileSync(tempPath, JSON.stringify(accounts), { mode: 0o600, flag: 'wx' })
      renameSync(tempPath, options.path)
    } catch {
      throw new ProviderKeyAccountError('Saved provider accounts could not be updated.')
    } finally {
      rmSync(tempPath, { force: true })
    }
  }

  return {
    list(provider: string): ProviderKeyAccount[] {
      return (read()[provider] ?? []).map(({ id, label }) => ({ id, label }))
    },
    getKey(provider: string, accountId: string): string | null {
      const row = read()[provider]?.find(({ id }) => id === accountId)
      return row ? options.decrypt(row.encryptedKey) : null
    },
    add(provider: string, label: unknown, key: unknown): ProviderKeyAccount {
      if (typeof label !== 'string' || !label.trim() || label.trim().length > 40) {
        throw new ProviderKeyAccountError('Enter an account name of 1 to 40 characters.')
      }
      if (typeof key !== 'string' || !key.trim() || key.length > 4096 || /\s/.test(key.trim())) {
        throw new ProviderKeyAccountError('Enter a valid API key.')
      }
      const accounts = read()
      const siblings = accounts[provider] ?? []
      if (siblings.length >= 8)
        throw new ProviderKeyAccountError('You can save up to 8 extra keys.')
      const name = label.trim()
      if (siblings.some((row) => row.label.toLowerCase() === name.toLowerCase())) {
        throw new ProviderKeyAccountError('An API key account already has that name.')
      }
      const encryptedKey = options.encrypt(key.trim())
      if (!encryptedKey) throw new ProviderKeyAccountError('Secure storage is unavailable.')
      const row = { id: randomUUID(), label: name }
      write({ ...accounts, [provider]: [...siblings, { ...row, encryptedKey }] })
      return row
    },
    remove(provider: string, accountId: string): boolean {
      const accounts = read()
      const siblings = accounts[provider] ?? []
      const remaining = siblings.filter(({ id }) => id !== accountId)
      if (remaining.length === siblings.length) return false
      write({ ...accounts, [provider]: remaining })
      return true
    }
  }
}

export type ProviderKeyAccounts = ReturnType<typeof createProviderKeyAccounts>
