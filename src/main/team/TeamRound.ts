import { MAX_ENSEMBLE_PARTICIPANTS } from '../../shared/ensembleLimits'
import type { ChatRecord, EnsembleConfig, EnsembleParticipant } from '../store/types'

export { isTeamRoundId } from '../../shared/ensembleRoundLifecycle'

/** Persist the existing multi-seat record shape without inheriting Ensemble authority. */
export function normalizeTeamConfig(config: EnsembleConfig): EnsembleConfig {
  const round = config.activeRound
  return {
    ...config,
    collaborationMode: 'team',
    panelLeadership: config.panelLeadership || {
      bossmanParticipantId: config.bossmanParticipantId,
      captainParticipantIds:
        config.captainParticipantIds ??
        (config.secondInCommandParticipantId ? [config.secondInCommandParticipantId] : undefined),
      synthesizerParticipantId: config.synthesizerParticipantId
    },
    orchestrationMode: undefined,
    maxContinuationHops: 0,
    roundMode: undefined,
    bossmanParticipantId: undefined,
    captainParticipantIds: [],
    secondInCommandParticipantId: undefined,
    synthesizerParticipantId: undefined,
    bossmanAutoApprovals: undefined,
    bossmanControlState: undefined,
    fanoutPolicy: 'off',
    concurrentModeEnabled: false,
    ...(round
      ? {
          activeRound: {
            ...round,
            bossmanParticipantId: undefined,
            captainParticipantIds: [],
            secondInCommandParticipantId: undefined,
            synthesizerParticipantId: undefined,
            synthesisStatus: 'not-required'
          }
        }
      : {})
  }
}

export function createTeamConfig(defaults: EnsembleConfig): EnsembleConfig {
  return normalizeTeamConfig({
    ...defaults,
    participants: defaults.participants.map((seat) => ({
      ...seat,
      role: seat.provider,
      instructions: ''
    }))
  })
}

export function teamPeerRoster(config: EnsembleConfig): EnsembleParticipant[] {
  if (config.participants.length > MAX_ENSEMBLE_PARTICIPANTS)
    throw new Error(`Teams support up to ${MAX_ENSEMBLE_PARTICIPANTS} peers.`)
  const peers = config.participants.filter((seat) => seat.enabled)
  if (peers.length === 0) throw new Error('Enable a Team seat before sending.')
  if (new Set(config.participants.map((seat) => seat.id)).size !== config.participants.length)
    throw new Error('Team seats need unique identities.')
  return peers
}

// `ensemble_send` is deliberately absent: it is a visible note to peers (or the
// durable User transcript), not an ordering action, so every Team peer may use
// it to coordinate without taking over another seat's work.
const TEAM_ORDERING_TOOLS: ReadonlySet<string> = new Set([
  'ensemble_yield',
  'ensemble_control',
  'ensemble_bossman_control',
  'ensemble_await',
  'ensemble_lane_result',
  'ensemble_fanout',
  'ensemble_fanout_all',
  'ensemble_roster_edit',
  'ensemble_brief_update',
  'ensemble_propose_goal_complete',
  'scout_brief',
  'schedule_wakeup',
  'cancel_wakeup'
])

/** These operations schedule, arbitrate or consume work owned by another seat. */
export function isTeamOrderingTool(name: string, args: Record<string, unknown>): boolean {
  // The historical await name also serves independently delegated children.
  // Explicit child-only targets still reach the normal ownership checks.
  if (name === 'ensemble_await' && args.laneIds === undefined && args.lane_ids === undefined) {
    const childIds = [
      args.subThreadIds ?? args.sub_thread_ids,
      args.waveIds ?? args.wave_ids,
      args.executionIds ?? args.execution_ids
    ]
    if (
      childIds.some(
        (ids) => Array.isArray(ids) && ids.some((id) => typeof id === 'string' && id.trim())
      )
    )
      return false
  }
  return TEAM_ORDERING_TOOLS.has(name)
}

export function activeTeamHistorySeat(chat: ChatRecord, runId: string, seatId: string): boolean {
  const round = chat.ensemble?.activeRound
  if (!round || round.status !== 'running') return false
  return Boolean(
    chat.runs.some(
      (run) =>
        run.runId === runId &&
        run.ensembleRoundId === round.roundId &&
        run.ensembleParticipantId === seatId &&
        !run.endedAt
    ) &&
    round.participants.some(
      (seat) => seat.participantId === seatId && seat.runId === runId && seat.status === 'running'
    ) &&
    chat.ensemble?.participants.some((seat) => seat.id === seatId && seat.enabled)
  )
}
