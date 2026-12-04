import { stat } from 'node:fs/promises'

/** One account/runtime snapshot per owner, with coalesced reads and a retry window. */
export class RuntimeModelCatalog<T> {
  private entry?: {
    key: string
    checkedAt: number
    value?: T
    pending?: Promise<T | undefined>
  }

  constructor(
    private readonly ttlMs = 5 * 60_000,
    private readonly retryMs = 30_000,
    private readonly now = Date.now
  ) {}

  read(key: string, load: () => Promise<T | undefined>): Promise<T | undefined> {
    if (this.entry?.key !== key) this.entry = { key, checkedAt: -Infinity }
    const entry = this.entry
    if (entry.pending) return entry.pending
    if (this.now() < entry.checkedAt) return Promise.resolve(entry.value)
    entry.pending = Promise.resolve()
      .then(load)
      .catch(() => undefined)
      .then((result) => {
        if (this.entry !== entry) return undefined
        if (result !== undefined) entry.value = result
        entry.checkedAt = this.now() + (result === undefined ? this.retryMs : this.ttlMs)
        return entry.value
      })
      .finally(() => {
        entry.pending = undefined
      })
    return entry.pending
  }

  invalidate(): void {
    this.entry = undefined
  }
}

/** Versions file-backed identities without reading credential contents. */
export async function runtimeModelCatalogFileIdentity(
  path: string | null | undefined
): Promise<string> {
  if (!path) return ''
  try {
    const info = await stat(path)
    return JSON.stringify([path, info.ino, info.mtimeMs, info.size])
  } catch {
    return path
  }
}
