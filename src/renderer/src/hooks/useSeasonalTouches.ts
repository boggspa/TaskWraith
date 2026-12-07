import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import {
  SEASONAL_SNOW_HIDDEN_KEY,
  SEASONAL_TOUCHES_ENABLED_KEY,
  msUntilSeasonRecheck,
  readSeasonalTouchesEnabled,
  readSnowHidden,
  resolveActiveSeason,
  seasonEndLabel,
  seasonOccurrenceKey,
  writeSeasonalTouchesEnabled,
  writeSnowHidden,
  type SeasonalThemeId
} from '../lib/seasonalTouches'

/**
 * Device-local seasonal-touches preference, shared by every composer in the
 * window (main pane, side chat, multiview panes, the Settings preview) and
 * kept in sync across windows through the `storage` event.
 */

const listeners = new Set<() => void>()
let revision = 0

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function notify(): void {
  revision += 1
  for (const listener of listeners) listener()
}

function onStorage(event: StorageEvent): void {
  if (
    event.key === null ||
    event.key === SEASONAL_TOUCHES_ENABLED_KEY ||
    event.key === SEASONAL_SNOW_HIDDEN_KEY
  ) {
    notify()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1 && typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
    }
  }
}

const getRevision = (): number => revision

/** Re-evaluates the active season at local midnight (bounded to 6 h). */
function useActiveSeason(): { season: SeasonalThemeId | null; now: Date } {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(new Date()), msUntilSeasonRecheck(now))
    return () => window.clearTimeout(timer)
  }, [now])
  return { season: resolveActiveSeason(now), now }
}

export interface SeasonalTouchesState {
  /** The season in effect today, regardless of the preference. */
  season: SeasonalThemeId | null
  /** "Jan 1" — Settings copy for the season's last day. */
  endLabel: string
  /** The user's Appearance preference (default on). */
  enabled: boolean
  /** In season AND enabled — decorations should render. */
  active: boolean
  /** The falling snow was dismissed for this season ("Hide snow"). */
  snowHidden: boolean
  setEnabled: (enabled: boolean) => void
  setSnowHidden: (hidden: boolean) => void
}

export function useSeasonalTouches(): SeasonalTouchesState {
  useSyncExternalStore(subscribe, getRevision, getRevision)
  const { season, now } = useActiveSeason()
  const enabled = readSeasonalTouchesEnabled(storage())
  const occurrence = season ? seasonOccurrenceKey(season, now) : ''
  const snowHidden = season ? readSnowHidden(storage(), occurrence) : false

  const setEnabled = useCallback((next: boolean) => {
    writeSeasonalTouchesEnabled(storage(), next)
    notify()
  }, [])
  const setSnowHidden = useCallback(
    (hidden: boolean) => {
      if (!occurrence) return
      writeSnowHidden(storage(), occurrence, hidden)
      notify()
    },
    [occurrence]
  )

  return {
    season,
    endLabel: seasonEndLabel(season ?? 'winter'),
    enabled,
    active: Boolean(season) && enabled,
    snowHidden,
    setEnabled,
    setSnowHidden
  }
}
