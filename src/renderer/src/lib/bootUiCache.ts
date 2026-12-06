import type { BootUiSnapshot } from '../../../shared/bootUiSnapshot'

const BOOT_UI_STORAGE_KEY = 'taskwraith:boot-ui-v1'

function readStoredSnapshot(): BootUiSnapshot | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage?.getItem(BOOT_UI_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as BootUiSnapshot
  } catch {
    return null
  }
}

export function writeBootUiSnapshot(partial: Partial<BootUiSnapshot>): void {
  if (typeof window === 'undefined') return
  try {
    const existing = readStoredSnapshot() ?? {}
    const merged: BootUiSnapshot = { ...existing, ...partial }
    window.localStorage?.setItem(BOOT_UI_STORAGE_KEY, JSON.stringify(merged))
  } catch {
    // Ignore storage quota / private-mode errors.
  }
}

/**
 * Reads the authoritative main-process boot UI snapshot (passed via preload at
 * window creation) and falls back to the last persisted localStorage copy for
 * reloads or secondary windows.
 */
export function readBootUiSnapshot(): BootUiSnapshot | null {
  if (typeof window === 'undefined') return null
  try {
    const fromPreload = window.api?.getBootUiSnapshot?.() ?? null
    if (fromPreload && typeof fromPreload === 'object') {
      writeBootUiSnapshot(fromPreload)
      return fromPreload
    }
  } catch {
    // Fall back to localStorage.
  }
  return readStoredSnapshot()
}
