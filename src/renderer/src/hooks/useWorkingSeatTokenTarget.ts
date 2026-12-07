import { useState } from 'react'
import type { ProviderId } from '../../../main/store/types'
import {
  useParticipantWorkingTokenSnapshot,
  type ParticipantWorkingTokenSnapshot
} from '../lib/participantWorkingTelemetryStore'
import {
  unreportedWorkingTokenEstimate,
  workingSnapshotBelongsToTokenEpoch
} from '../lib/participantWorkingTelemetryModel'
import type { WorkingIndicatorContextState } from '../lib/workingIndicatorTelemetry'

export type WorkingSeatTokenInput = {
  runId: string | null
  provider: ProviderId | null
  tokenEpochKey: string
  tokenEpochObservedAt: number | null
  /** Latest sealed current-context snapshot for this provider/model seat. */
  contextBaselineTokens: number
  contextBaselineAvailable: boolean
  contextState: WorkingIndicatorContextState
  /** Current-context baseline plus a renderer-side visible-payload fallback. */
  fallbackTargetTokens: number
  estimatedCurrentTurnTokens: number
  estimatedToolResultTokens: number
}

export type WorkingSeatTokenTarget = {
  providerSnapshot: ParticipantWorkingTokenSnapshot | null
  /** The figure the readout eases toward. */
  targetTokens: number
  fallbackTokens: number
  unreportedToolResultTokens: number
  hasReportedUsage: boolean
  resolvedContextState: WorkingIndicatorContextState
  isEstimated: boolean
  isPostCompactionUnknown: boolean
}

/**
 * One seat's current-context token figure: the live provider snapshot for its
 * run when that snapshot belongs to the seat's token epoch, else the persisted
 * baseline and the renderer's visible-payload estimate. Shared by the per-seat
 * readout and the activity strip's cumulative total, so the two can never
 * disagree about what a seat holds.
 */
export function useWorkingSeatTokenTarget({
  runId,
  provider,
  tokenEpochKey,
  tokenEpochObservedAt,
  contextBaselineTokens,
  fallbackTargetTokens,
  contextState,
  estimatedCurrentTurnTokens,
  estimatedToolResultTokens
}: WorkingSeatTokenInput): WorkingSeatTokenTarget {
  const rawProviderSnapshot = useParticipantWorkingTokenSnapshot(runId)
  const providerSnapshot = workingSnapshotBelongsToTokenEpoch(
    rawProviderSnapshot,
    provider,
    tokenEpochObservedAt
  )
    ? rawProviderSnapshot
    : null
  const baseTokens = Math.max(0, Math.trunc(contextBaselineTokens || 0))
  const fallbackTokens = Math.max(baseTokens, Math.trunc(fallbackTargetTokens || 0))
  const currentToolResultTokens = Math.max(0, Math.trunc(estimatedToolResultTokens || 0))
  const [providerEstimateBaseline, setProviderEstimateBaseline] = useState({
    runId,
    tokenEpochKey,
    snapshot: providerSnapshot,
    toolResultTokens: currentToolResultTokens
  })
  const baselineMatchesSnapshot =
    providerEstimateBaseline.runId === runId &&
    providerEstimateBaseline.tokenEpochKey === tokenEpochKey &&
    providerEstimateBaseline.snapshot === providerSnapshot
  if (!baselineMatchesSnapshot) {
    setProviderEstimateBaseline({
      runId,
      tokenEpochKey,
      snapshot: providerSnapshot,
      toolResultTokens: currentToolResultTokens
    })
  }
  const toolResultTokensAtSnapshot = baselineMatchesSnapshot
    ? providerEstimateBaseline.toolResultTokens
    : currentToolResultTokens
  const unreportedToolResultTokens =
    providerSnapshot && !providerSnapshot.estimated
      ? unreportedWorkingTokenEstimate(currentToolResultTokens, toolResultTokensAtSnapshot)
      : 0
  const providerTargetTokens = providerSnapshot?.contextUsage
    ? providerSnapshot.contextUsage.contextTokens + unreportedToolResultTokens
    : providerSnapshot?.estimated
      ? baseTokens + Math.max(0, providerSnapshot.totalTokens) + unreportedToolResultTokens
      : Math.max(0, providerSnapshot?.totalTokens || 0) + unreportedToolResultTokens
  const targetTokens = Math.max(fallbackTokens, providerTargetTokens)
  // A snapshot marked `estimated` is a chars÷4 stream estimate riding the
  // telemetry lane (Grok/Cursor/Kimi-ACP) — it keeps the ≈ marker so the
  // figure never masquerades as provider-billed usage.
  const hasReportedUsage = Boolean(
    providerSnapshot &&
    (providerSnapshot.contextUsage || providerSnapshot.totalTokens > 0) &&
    !providerSnapshot.estimated
  )
  const resolvedContextState: WorkingIndicatorContextState = providerSnapshot
    ? providerSnapshot.estimated || providerSnapshot.contextUsage?.precision === 'estimated'
      ? 'estimated'
      : 'available'
    : contextState
  const isEstimated =
    resolvedContextState === 'estimated' ||
    unreportedToolResultTokens > 0 ||
    providerSnapshot?.contextUsage?.precision === 'estimated' ||
    (!hasReportedUsage &&
      (Boolean(providerSnapshot?.estimated && providerSnapshot.totalTokens > 0) ||
        estimatedCurrentTurnTokens > 0))
  return {
    providerSnapshot,
    targetTokens,
    fallbackTokens,
    unreportedToolResultTokens,
    hasReportedUsage,
    resolvedContextState,
    isEstimated,
    isPostCompactionUnknown: resolvedContextState === 'post-compaction-unknown'
  }
}
