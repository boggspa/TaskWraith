import React from 'react'
import { useSeasonalTouches } from '../hooks/useSeasonalTouches'

/**
 * Settings → Appearance → "Seasonal touches". Self-contained (reads and writes
 * the device-local preference through `useSeasonalTouches`) so the Settings
 * monolith only needs to mount it — no prop threading through App.tsx.
 */
export function SeasonalTouchesSettingRow(): React.JSX.Element {
  const seasonal = useSeasonalTouches()
  const description = seasonal.season
    ? `Small holiday details through ${seasonal.endLabel}`
    : 'Small holiday details, back on Dec 1'
  return (
    <label className="settings-effects-check-row seasonal-touches-setting-row">
      <input
        type="checkbox"
        checked={seasonal.enabled}
        onChange={(event) => {
          seasonal.setEnabled(event.target.checked)
          // Re-enabling is an explicit "show me the snow" — undo a dismissal.
          if (event.target.checked) seasonal.setSnowHidden(false)
        }}
      />
      <span>
        Seasonal touches
        <small>{description}</small>
      </span>
    </label>
  )
}
