import type { ConcurrentLaneIntent, EffectiveRunPermissions } from '../store/types'
import type { EnsembleFanoutMode } from './EnsembleOrchestratorTypes'

export interface SharedCheckoutLockedWriterClampInput {
  mode: EnsembleFanoutMode
  laneIntent: ConcurrentLaneIntent
  isolateWriteLane: boolean
}

/**
 * Shared-checkout `locked_writers` lanes promise per-lane `writeScopes` checks
 * and workspace write locks. Native Full Access bypasses those brokered gates
 * by design (`WorkspaceLockProviderPolicy`), so a write-intent `locked_writers`
 * lane sharing the live checkout must clamp `full_access` -> `workspace_write`
 * across every provider.
 *
 * Scoped strictly to shared-checkout `locked_writers` write lanes:
 * - Solo Full Access never enters fan-out.
 * - Serial Ensemble turns never enter fan-out.
 * - `read_only` fan-out lanes keep their configured posture.
 * - Worktree-isolated `locked_writers` write lanes (`isolateWriteLane: true`)
 *   keep Full Access in their dedicated worktree.
 */
export function shouldClampSharedCheckoutLockedWriter(
  input: SharedCheckoutLockedWriterClampInput
): boolean {
  return input.mode === 'locked_writers' && input.laneIntent === 'write' && !input.isolateWriteLane
}

export function didSharedCheckoutLockedWriterClampFullAccess(input: {
  clampApplies: boolean
  unclampedPermissions: Pick<EffectiveRunPermissions, 'presetId'>
  clampedPermissions: Pick<EffectiveRunPermissions, 'presetId'>
}): boolean {
  return (
    input.clampApplies &&
    input.unclampedPermissions.presetId === 'full_access' &&
    input.clampedPermissions.presetId !== 'full_access'
  )
}

/**
 * Human-readable lane receipt notice mirroring the existing
 * "Background lane(s) clamped to read-only: ..." phrasing so callers and
 * transcripts clearly see when shared-checkout `locked_writers` clamped a
 * Full Access seat down to `workspace_write`.
 */
export function formatSharedCheckoutLockedWriterClampNotice(
  clampedLabels: readonly string[]
): string | null {
  const uniqueLabels = [...new Set(clampedLabels.map((label) => label.trim()).filter(Boolean))]
  if (uniqueLabels.length === 0) return null
  return `Shared-checkout locked_writers lane(s) clamped from full_access to workspace_write to enforce lane writeScopes and workspace write locks: ${uniqueLabels.join(', ')}.`
}
