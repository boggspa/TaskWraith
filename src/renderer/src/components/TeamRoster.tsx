import type { EnsembleConfig, EnsembleParticipant } from '../../../main/store/types'
import { MAX_ENSEMBLE_PARTICIPANTS } from '../../../shared/ensembleLimits'
import { getDefaultEnsembleParticipantConfig } from '../lib/ensembleProviderDefaults'

export function TeamRoster({
  config,
  selected,
  busy,
  onSelect,
  onChange
}: {
  config: EnsembleConfig
  selected?: string | null
  busy: boolean
  onSelect: (id: string) => void
  onChange: (seats: EnsembleParticipant[]) => void
}): React.JSX.Element {
  const seats = config.participants
  const active = seats.find((seat) => seat.id === selected) || seats[0]
  function addPeer() {
    if (!active || busy || seats.length >= MAX_ENSEMBLE_PARTICIPANTS) return
    const id = crypto.randomUUID()
    onChange([
      ...seats,
      {
        ...getDefaultEnsembleParticipantConfig(active.provider),
        id,
        provider: active.provider,
        enabled: true,
        role: active.provider,
        instructions: '',
        order: seats.length + 1
      }
    ])
    onSelect(id)
  }
  return (
    <fieldset className="ensemble-above-row" style={{ flexWrap: 'wrap' }}>
      <legend>Team peers</legend>
      {seats.map((seat, index) => {
        const label = `${seat.role || seat.provider} · ${index + 1}`
        return (
          <span
            key={seat.id}
            className={`ensemble-above-chip${seat.id === active?.id ? ' is-selected' : ''}`}
          >
            <input
              type="checkbox"
              aria-label={`Enable ${label}`}
              checked={seat.enabled}
              disabled={busy}
              onChange={(event) =>
                onChange(
                  seats.map((s) => (s.id === seat.id ? { ...s, enabled: event.target.checked } : s))
                )
              }
            />
            <button
              type="button"
              className="ensemble-above-chip-body"
              aria-pressed={seat.id === active?.id}
              onClick={() => onSelect(seat.id)}
            >
              {label}
            </button>
          </span>
        )
      })}
      <button
        type="button"
        disabled={busy || !active || seats.length >= MAX_ENSEMBLE_PARTICIPANTS}
        onClick={addPeer}
      >
        Add peer
      </button>
      {active && seats.length > 1 && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            const remaining = seats.filter((seat) => seat.id !== active.id)
            onChange(remaining)
            onSelect(remaining[0]!.id)
          }}
        >
          Remove selected peer
        </button>
      )}
    </fieldset>
  )
}
