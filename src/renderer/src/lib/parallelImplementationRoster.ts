import type { ProviderId } from '../../../main/store/types'
import { isEnsembleSeatProvider } from '../../../shared/retiredProviders'
import type { ConfiguredProviderSnapshot } from '../hooks/useConfiguredProviderSnapshot'
import {
  buildEnsembleRosterPresetFromConfig,
  defaultParticipantForProvider,
  type EnsembleRosterPreset
} from './ensembleRosterPresets'

export const PARALLEL_ROSTER_NAME = 'Lead + 4 workers'

export function parallelRosterProvider(
  snapshot: ConfiguredProviderSnapshot,
  active: ProviderId
): ProviderId | undefined {
  if (!snapshot.ready) return undefined
  const available = snapshot.providerIds.filter(isEnsembleSeatProvider)
  return available.includes(active) ? active : available[0]
}

export function buildParallelImplementationRoster(
  provider: ProviderId,
  name = PARALLEL_ROSTER_NAME
): EnsembleRosterPreset {
  const lead = {
    ...defaultParticipantForProvider(provider, 'lead', 1),
    role: 'Lead',
    instructions:
      'Coordinate independent implementation tasks in one ensemble_fanout call with targetStage=workers, mode=locked_writers and distinct laneBriefs and non-overlapping writeScopes keyed by worker role. Respect the requested checkout and permissions. Check which writers started, join their lane IDs with ensemble_await and inspect their results. Integrate shared files after the join, verify the combined change in the target checkout and report any unfinished work.'
  }
  const workers = Array.from({ length: 4 }, (_, index) => ({
    ...defaultParticipantForProvider(provider, `worker-${index + 1}`, index + 2),
    role: `Worker${index + 1}`,
    stageRole: 'worker' as const,
    instructions:
      'Complete only your assigned task within its approved scope. Return changed paths, checks, blockers and any handoff details the lead needs to integrate your work.'
  }))
  return buildEnsembleRosterPresetFromConfig(name, {
    enabled: true,
    bossmanParticipantId: lead.id,
    participants: [lead, ...workers],
    maxParticipants: 1 + workers.length,
    fanoutPolicy: 'all'
  })
}
