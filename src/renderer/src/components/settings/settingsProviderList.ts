// Settings → Providers, list model. The page reads like Provider Hub's
// Providers tab: one rounded panel of provider rows that open in place,
// split into Connected and Available, then the command-line and
// cross-provider sections in the same row style. Only one row is open at a
// time.
//
// Pure apart from the guarded storage helpers at the bottom: no React, and no
// renderer→main runtime edge (type-only imports).

import type { ProviderId, ProviderRunPauseState } from '../../../../main/store/types'
import type { ProviderAuthSummary, ProviderAuthVariant } from '../../lib/providerAuthSummary'

/**
 * Canonical provider order: Codex, Claude and AntiGravity first, then the
 * other sign-in providers, then local and API-key providers. Retired
 * providers (Gemini, Cursor) are never listed.
 */
export const SETTINGS_PROVIDER_LIST_ORDER: readonly ProviderId[] = [
  'codex',
  'claude',
  'antigravity',
  'kimi',
  'grok',
  'muse',
  'devin',
  'ollama',
  'pi',
  'mistral'
]

/** Rows that apply to every provider: usage, caching, policy and audit. */
export const SETTINGS_PROVIDERS_SHARED_SECTION_IDS = [
  'api-usage',
  'prompt-cache',
  'agentic-services',
  'audit'
] as const

/** Rows about the command-line tools TaskWraith runs. */
export const SETTINGS_PROVIDERS_CLI_SECTION_IDS = ['cli-install', 'cli-paths', 'cli-tools'] as const

export type SettingsProvidersSectionId =
  | (typeof SETTINGS_PROVIDERS_SHARED_SECTION_IDS)[number]
  | (typeof SETTINGS_PROVIDERS_CLI_SECTION_IDS)[number]

/** Every row the Providers page can open: a provider or a page section. */
export type SettingsProvidersRowId = ProviderId | SettingsProvidersSectionId

export const SETTINGS_PROVIDERS_ROW_IDS: readonly SettingsProvidersRowId[] = [
  ...SETTINGS_PROVIDER_LIST_ORDER,
  ...SETTINGS_PROVIDERS_CLI_SECTION_IDS,
  ...SETTINGS_PROVIDERS_SHARED_SECTION_IDS
]

/** Providers whose own app or CLI signs in (the rest set up with a key or a daemon). */
const SIGN_IN_PROVIDERS: ReadonlySet<ProviderId> = new Set<ProviderId>([
  'codex',
  'claude',
  'antigravity',
  'kimi',
  'grok',
  'muse',
  'devin',
  'mistral'
])

export interface SettingsProviderListEntry {
  id: ProviderId
  label: string
  summary: ProviderAuthSummary
}

/**
 * The row's status light. Mirrors SettingsProviderAuthCard's dot rule so the
 * row and the card never disagree: "out-of-usage" borrows the amber dot, and
 * the CLI-owned Cursor/Grok sign-ins read partial as ready.
 */
export function settingsProviderLightVariant(
  id: ProviderId,
  variant: ProviderAuthVariant
): ProviderAuthVariant {
  if (variant === 'out-of-usage') return 'partial'
  if ((id === 'cursor' || id === 'grok') && variant === 'partial') return 'signed-in'
  return variant
}

/**
 * Connected means TaskWraith can run the provider now: a green light, or
 * signed in but out of usage for the current window. An amber light that is
 * not a usage wall means the sign-in could not be confirmed, so the row stays
 * under Available with its status line saying why.
 */
export function isSettingsProviderConnected(entry: SettingsProviderListEntry): boolean {
  if (entry.summary.variant === 'out-of-usage') return true
  return settingsProviderLightVariant(entry.id, entry.summary.variant) === 'signed-in'
}

export function partitionSettingsProviderEntries(entries: readonly SettingsProviderListEntry[]): {
  connected: SettingsProviderListEntry[]
  available: SettingsProviderListEntry[]
} {
  const connected: SettingsProviderListEntry[] = []
  const available: SettingsProviderListEntry[] = []
  for (const entry of entries) {
    if (isSettingsProviderConnected(entry)) connected.push(entry)
    else available.push(entry)
  }
  return { connected, available }
}

/** The call to action a not-yet-connected row shows on its right. */
export function settingsProviderSetupLabel(id: ProviderId): string {
  return SIGN_IN_PROVIDERS.has(id) ? 'Sign in' : 'Set up'
}

/** A pause is live while it is set and its optional end time is still ahead. */
export function isSettingsProviderPaused(
  state: ProviderRunPauseState | undefined | null,
  now: number = Date.now()
): boolean {
  if (!state?.paused) return false
  if (!state.until) return true
  const until = Date.parse(state.until)
  return Number.isNaN(until) || until > now
}

/** Case-insensitive match of a filter against any of a row's words. */
export function settingsRowMatchesQuery(
  query: string,
  ...fields: ReadonlyArray<string | null | undefined>
): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return fields.some((field) => typeof field === 'string' && field.toLowerCase().includes(needle))
}

/**
 * Per-viewer convenience only: the row that was open last. The key predates
 * this layout (it held the old icon rail's selected tab), so the provider a
 * user last looked at still opens.
 */
export const SETTINGS_PROVIDERS_OPEN_ROW_STORAGE_KEY = 'taskwraith-settings-provider-rail'

/** The minimal Storage surface the open-row resolver reads and writes. */
export interface SettingsProvidersRowStorage {
  getItem(key: string): string | null
}

function isRowId(
  ids: readonly SettingsProvidersRowId[],
  value: string | null | undefined
): value is SettingsProvidersRowId {
  return typeof value === 'string' && (ids as readonly string[]).includes(value)
}

/**
 * The row open on first render: an explicit request (tests, deep links) wins,
 * then the remembered row, then none — the page opens as a calm list, like
 * Provider Hub. Storage may be missing or throw (SSR, private windows).
 */
export function resolveInitialSettingsProvidersOpenRow(
  ids: readonly SettingsProvidersRowId[],
  preferred?: string | null,
  storage?: SettingsProvidersRowStorage | null
): SettingsProvidersRowId | null {
  if (isRowId(ids, preferred)) return preferred
  if (!storage) return null
  try {
    const remembered = storage.getItem(SETTINGS_PROVIDERS_OPEN_ROW_STORAGE_KEY)
    if (isRowId(ids, remembered)) return remembered
  } catch {
    // Per-viewer convenience only; a missing or throwing store opens nothing.
  }
  return null
}

/** Reads `window.localStorage` only when it exists; never throws. */
export function readSettingsProvidersBrowserStorage(): SettingsProvidersRowStorage | null {
  try {
    if (typeof window === 'undefined') return null
    return window.localStorage ?? null
  } catch {
    return null
  }
}

/** Best-effort remember (or forget, when every row is closed). */
export function rememberSettingsProvidersOpenRow(id: SettingsProvidersRowId | null): void {
  try {
    if (typeof window === 'undefined') return
    if (id) window.localStorage?.setItem(SETTINGS_PROVIDERS_OPEN_ROW_STORAGE_KEY, id)
    else window.localStorage?.removeItem(SETTINGS_PROVIDERS_OPEN_ROW_STORAGE_KEY)
  } catch {
    // Per-viewer convenience only.
  }
}
