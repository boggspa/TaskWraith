import { coerceLiveProvider } from '../../shared/retiredProviders'
import type { AppSettings, ProviderId } from './types'

/** Normalize saved selections against the canonical provider list. */
export function coerceProviderForPersistence(
  provider: ProviderId | null | undefined,
  _settings: Pick<AppSettings, 'antigravityEnabled' | 'antigravityOptInAcceptedAt'>,
  _isGeminiApiKeyConfigured?: () => boolean
): ProviderId {
  return coerceLiveProvider(provider)
}
