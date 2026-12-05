import { LoadingSkeleton } from './LoadingSkeleton'
import type { SelectedChatHydrationState } from '../lib/SelectedChatHydrationRecovery'

export function TranscriptHydrationNotice({
  state,
  onRetry
}: {
  state: SelectedChatHydrationState | null
  onRetry: () => void
}): React.JSX.Element | null {
  if (!state) return null
  if (state.phase !== 'failed') {
    return <LoadingSkeleton label="Loading saved transcript" variant="transcript" rows={3} />
  }
  return (
    <div
      className="transcript-stall-notice transcript-stall-notice--stalled"
      role="status"
      aria-live="polite"
    >
      <span className="transcript-stall-notice__label">Couldn’t load saved transcript.</span>
      <button type="button" className="btn btn-sm" onClick={onRetry}>
        Retry
      </button>
    </div>
  )
}
