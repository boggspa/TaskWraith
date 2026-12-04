import {
  describeStartupAuthorityState,
  startupAuthorityHeadline,
  startupAuthorityNeedsAttention,
  type StartupAuthorityRecoveryState
} from '../../../shared/startupAuthority'
import { useStartupAuthorityState } from '../hooks/useStartupAuthorityState'
import './StartupAuthorityBanner.css'

export interface StartupAuthorityBannerViewProps {
  state: StartupAuthorityRecoveryState | null
  onRetry?: () => void
  retrying?: boolean
}

export function StartupAuthorityBannerView({
  state,
  onRetry,
  retrying = false
}: StartupAuthorityBannerViewProps): React.JSX.Element | null {
  if (!state || !startupAuthorityNeedsAttention(state)) return null
  const headline = startupAuthorityHeadline(state)
  const detail = describeStartupAuthorityState(state)
  if (!headline && !detail) return null
  const canRetry =
    onRetry && (state.failure?.retryable || state.failure?.failureClass === 'native_helper_missing')
  return (
    <aside className="startup-authority-banner" aria-label="Run and edit status">
      <details>
        <summary>{headline}</summary>
        <div className="startup-authority-banner__detail">
          <p>{detail}</p>
          {state.failure ? <p>{state.failure.message}</p> : null}
          {canRetry ? (
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying || state.status === 'retrying'}
            >
              {retrying || state.status === 'retrying' ? 'Retrying…' : 'Retry now'}
            </button>
          ) : null}
        </div>
      </details>
    </aside>
  )
}

export function StartupAuthorityBanner(): React.JSX.Element | null {
  const { state, retry, retrying } = useStartupAuthorityState()
  return (
    <StartupAuthorityBannerView state={state} onRetry={() => void retry()} retrying={retrying} />
  )
}
