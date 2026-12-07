import type { CSSProperties } from 'react'
import type { WorkingIndicatorPresentation } from '../lib/workingIndicatorPresentation'
import type { WorkingIndicatorTokenTarget } from '../lib/workingIndicatorTelemetry'
import type { MemberActivityTokenSeat } from './MemberActivityStrip'

export function workingAccentStyle(
  presentation: WorkingIndicatorPresentation
): CSSProperties | undefined {
  const providerClass = (presentation.providerClass || presentation.provider || '').replace(
    /[^a-z0-9-]/gi,
    ''
  )
  if (!providerClass) return undefined
  return {
    '--message-working-accent': `var(--provider-${providerClass}-color, var(--accent))`
  } as CSSProperties
}

/**
 * One member's contribution to the activity strip's cumulative token total.
 * A round-owned transition meters nothing: no adapter is running, so nothing
 * may be counted against a seat.
 */
export function workingSeatTokenInput(
  presentation: WorkingIndicatorPresentation,
  tokenTarget: WorkingIndicatorTokenTarget | undefined,
  index: number
): MemberActivityTokenSeat | null {
  if (presentation.activity === 'transitioning') return null
  return {
    key:
      presentation.participantId ||
      presentation.runId ||
      presentation.startedAt ||
      `working-${index}`,
    runId: presentation.runId,
    provider: presentation.provider,
    tokenEpochKey:
      tokenTarget?.tokenEpochKey ||
      JSON.stringify([
        presentation.participantId || 'solo',
        presentation.provider || 'unknown-provider',
        presentation.modelId || 'unknown-model'
      ]),
    tokenEpochObservedAt: tokenTarget?.tokenEpochObservedAt ?? null,
    contextBaselineTokens: tokenTarget?.contextBaselineTokens ?? 0,
    contextBaselineAvailable: tokenTarget?.contextBaselineAvailable ?? false,
    contextState: tokenTarget?.contextState ?? 'unavailable',
    fallbackTargetTokens: tokenTarget?.targetTokens ?? 0,
    estimatedCurrentTurnTokens: tokenTarget?.estimatedCurrentTurnTokens ?? 0,
    estimatedToolResultTokens: tokenTarget?.estimatedToolResultTokens ?? 0
  }
}
