import type { ProviderId } from '../../../main/store/types'
import { providerModelWireId } from '../../../shared/providerModelRoute'

const STORAGE_KEY = 'taskwraith.modelPicker.favourites.v1'

type Listener = () => void
const listeners = new Set<Listener>()

/**
 * Canonical key for a favourited model: `${provider}:${wireModelId}`.
 * Stripping the connection/account route ensures starring a model applies
 * consistently across all of its accounts.
 */
export function favouriteModelKey(provider: ProviderId | string, modelId: string): string {
  const normalizedProvider = String(provider || '')
    .trim()
    .toLowerCase()
  const wireId = providerModelWireId(String(modelId || '').trim())
  return `${normalizedProvider}:${wireId}`
}

export function readFavouriteModelKeys(): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return []
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const result: string[] = []
    for (const item of parsed) {
      if (typeof item !== 'string') continue
      const trimmed = item.trim()
      if (!trimmed || seen.has(trimmed)) continue
      seen.add(trimmed)
      result.push(trimmed)
    }
    return result
  } catch {
    return []
  }
}

export function writeFavouriteModelKeys(keys: readonly string[]): string[] {
  const deduped = Array.from(new Set(keys.map((key) => key.trim()).filter(Boolean)))
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(deduped))
    }
  } catch {
    /* Ignore storage quota or private-mode errors. */
  }
  for (const listener of listeners) {
    listener()
  }
  return deduped
}

export function toggleFavouriteModelKey(
  current: readonly string[],
  provider: ProviderId | string,
  modelId: string
): string[] {
  const key = favouriteModelKey(provider, modelId)
  const exists = current.includes(key)
  const next = exists ? current.filter((item) => item !== key) : [...current, key]
  return writeFavouriteModelKeys(next)
}

export function isFavouriteModel(
  favourites: ReadonlySet<string>,
  provider: ProviderId | string,
  modelId: string
): boolean {
  return favourites.has(favouriteModelKey(provider, modelId))
}

export function subscribeFavouriteModelKeys(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
