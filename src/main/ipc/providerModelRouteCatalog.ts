import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { ProviderId } from '../store/types'

export const PROVIDER_MODEL_ROUTES_LIST_CHANNEL = 'provider-model-routes:list'

/** One picker row: a wire model offered through exactly one sign-in or key. */
export interface ProviderModelRouteRow {
  id: string
  label: string
  connectionLabel: string
  isDefault?: boolean
  hidden?: boolean
  supportedReasoningEfforts?: Array<{ reasoningEffort: string }>
  defaultReasoningEffort?: string | null
  additionalSpeedTiers?: string[]
  ultraTaskSupported?: boolean
}

/**
 * Readers that list every connection a provider currently offers. Each reader
 * is owned by its provider module; this catalogue only caches and routes.
 */
export type ProviderModelRouteReader = () => Promise<readonly ProviderModelRouteRow[]>

export interface ProviderModelRouteCatalogOptions {
  /** Live readers per provider id; read on each call so wiring can stay lazy. */
  readers: () => Partial<Record<string, ProviderModelRouteReader>>
  isMainRendererSender: (event: IpcMainInvokeEvent) => boolean
  /** How long a provider's rows stay valid. Account and key changes invalidate sooner. */
  ttlMs?: number
  now?: () => number
}

interface CacheEntry {
  at: number
  rows: readonly ProviderModelRouteRow[]
}

/**
 * Per-connection model rows for the picker.
 *
 * A reader can spawn several CLIs and API probes, so reads are coalesced and
 * cached briefly. Window focus re-requests must not start a new batch of
 * provider processes; account, key and sign-in changes call `invalidate`.
 */
export function createProviderModelRouteCatalog(options: ProviderModelRouteCatalogOptions) {
  const ttlMs = options.ttlMs ?? 30_000
  const now = options.now ?? Date.now
  let cache = new Map<string, CacheEntry>()
  const inFlight = new Map<string, Promise<readonly ProviderModelRouteRow[]>>()

  async function list(provider: unknown): Promise<readonly ProviderModelRouteRow[]> {
    const key = typeof provider === 'string' ? provider : ''
    const reader = options.readers()[key]
    if (!reader) return []
    const cached = cache.get(key)
    if (cached && now() - cached.at < ttlMs) return cached.rows
    const pending = inFlight.get(key)
    if (pending) return pending

    const read = reader()
      .catch(() => [] as ProviderModelRouteRow[])
      .then((rows) => {
        cache.set(key, { at: now(), rows })
        return rows
      })
      .finally(() => {
        inFlight.delete(key)
      })
    inFlight.set(key, read)
    return read
  }

  function invalidate(provider?: string): void {
    if (provider === undefined) cache = new Map()
    else cache.delete(provider)
  }

  function register(): void {
    ipcMain.handle(PROVIDER_MODEL_ROUTES_LIST_CHANNEL, (event, provider: unknown) =>
      options.isMainRendererSender(event) ? list(provider) : []
    )
  }

  return { list, invalidate, register }
}

/** Provider ids whose rows can be requested through the catalogue. */
export function isProviderModelRouteProvider(value: unknown): value is ProviderId | string {
  return typeof value === 'string' && value.length > 0
}
