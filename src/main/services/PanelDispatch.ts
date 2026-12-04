import { bossOwnTerminalContent } from '../BossQuotaSoftUnavailable'
import { classifyProviderQuotaWall } from '../ProviderQuotaWallClassifier'
import type {
  ChatRecord,
  EnsembleConfig,
  EnsembleParticipant,
  EnsembleStageRole
} from '../store/types'

export const PANEL_WORK_POLICY =
  'The user prompt defines the job. The Boss coordinates, with a configured Captain taking over if needed. Honor assigned roles and give available peers concrete recon, implementation, review or background work when useful. Use listed routing, fan-out, and wait tools. Independent tasks can run together. Answer small requests directly. For discussion or plan-only requests, deliver the requested advice or plan and stop. Report results, blockers and failed checks; never invent follow-up work. A separate Goal is optional.'

export function panelAssignmentStage(value: unknown): EnsembleStageRole | undefined {
  if (value === 'recon') return 'scout'
  if (value === 'worker' || value === 'reviewer' || value === 'background') return value
  return undefined
}

export function panelWorkBelongs(
  chat: Pick<ChatRecord, 'activeGoal' | 'ensemble'>,
  item: { goalId?: string; roundId?: string; createdAt: string }
): boolean {
  const round = chat.ensemble?.activeRound
  if (!round) return false
  if (item.roundId === round.roundId) return true
  if (item.goalId) return item.goalId === chat.activeGoal?.id && chat.activeGoal.status === 'active'
  return !item.roundId && item.createdAt >= round.startedAt
}

export function panelRoleForSeat(chat: ChatRecord, seat: EnsembleParticipant): EnsembleParticipant {
  if (seat.stageRole) return seat
  const assignment = chat.ensemble?.bossmanControlState?.assignments?.findLast(
    (item) =>
      item.participantId === seat.id &&
      item.stageRole &&
      (item.status === 'open' || item.status === 'in_progress') &&
      panelWorkBelongs(chat, item)
  )
  return assignment?.stageRole ? { ...seat, stageRole: assignment.stageRole } : seat
}

export function parsePanelTaskResult(
  value: unknown
): { id: string; status: 'done' | 'blocked'; reason: string } | null {
  try {
    const parsed = JSON.parse(typeof value === 'string' ? value : '')
    if (
      !parsed ||
      typeof parsed.id !== 'string' ||
      !parsed.id.trim() ||
      (parsed.status !== 'done' && parsed.status !== 'blocked') ||
      typeof parsed.result !== 'string' ||
      !parsed.result.trim()
    )
      return null
    return {
      id: parsed.id.trim().slice(0, 128),
      status: parsed.status,
      reason: parsed.result.trim().slice(0, 2000)
    }
  } catch {
    return null
  }
}

export function panelOpeningSeat(config: EnsembleConfig, roster: EnsembleParticipant[]) {
  const eligible = roster.filter((seat) => seat.enabled && seat.stageRole !== 'background')
  const order = [
    config.bossmanParticipantId,
    ...(config.captainParticipantIds || []),
    config.secondInCommandParticipantId
  ]
  for (const id of order) {
    const seat = eligible.find((candidate) => candidate.id === id)
    if (seat) return seat
  }
  return eligible[0]
}

/** Only pending work from this request or its continuing explicit goal can wake a seat. */
export function pendingPanelWork(chat: ChatRecord) {
  const round = chat.ensemble?.activeRound
  const control = chat.ensemble?.bossmanControlState
  if (!round || !control) return []
  const belongs = (item: { goalId?: string; roundId?: string; createdAt: string }) =>
    panelWorkBelongs(chat, item)
  return [
    ...(control.assignments || [])
      .filter(
        (item) =>
          belongs(item) &&
          item.status !== 'done' &&
          item.status !== 'cancelled' &&
          item.due !== 'next_round'
      )
      .map((item) => ({
        key: JSON.stringify([
          item.id,
          item.participantId,
          item.objective,
          item.acceptanceCriteria,
          item.status
        ]),
        owner: item.participantId,
        runnable: item.status !== 'blocked',
        label: item.objective
      })),
    ...(control.reviewGates || [])
      .filter((item) => belongs(item) && (item.status === 'required' || item.status === 'failed'))
      .map((item) => ({
        key: JSON.stringify([
          item.id,
          item.reviewerParticipantId,
          item.scope,
          item.criteria,
          item.status
        ]),
        owner: item.reviewerParticipantId,
        runnable: item.status === 'required',
        label: `Review: ${item.scope}`
      }))
  ]
}

export function panelSeatUnavailable(chat: ChatRecord, seat: EnsembleParticipant) {
  const round = chat.ensemble?.activeRound
  const state = round?.participants.find((entry) => entry.participantId === seat.id)
  if (
    !seat.enabled ||
    ['failed', 'unreachable', 'cancelled', 'skipped'].includes(state?.status || '')
  )
    return true
  return (
    !!round &&
    classifyProviderQuotaWall(seat.provider, bossOwnTerminalContent(chat, round.roundId, seat.id))
      .hit
  )
}

export function nextPanelReviewRetry(chat: ChatRecord, now: number) {
  const round = chat.ensemble?.activeRound
  if (!round) return undefined
  const gates = chat.ensemble?.bossmanControlState?.reviewGates || []
  for (const gate of gates) {
    if (gate.status !== 'required' || !panelWorkBelongs(chat, gate)) continue
    const seat = chat.ensemble?.participants.find(
      (candidate) => candidate.id === gate.reviewerParticipantId && candidate.enabled
    )
    if (!seat || seat.stageRole === 'background') continue
    const wakeupId = `review-${round.roundId}-${gate.id}`
    if (chat.ensemble?.wakeups?.[wakeupId]) continue
    const content = bossOwnTerminalContent(chat, round.roundId, seat.id)
    const { resetHintAt } = classifyProviderQuotaWall(seat.provider, content, { now })
    const reset = resetHintAt ? Date.parse(resetHintAt) : NaN
    if (Number.isFinite(reset) && reset > now && reset - now <= 7 * 24 * 60 * 60 * 1_000) {
      return {
        wakeupId,
        seat,
        wakeAt: new Date(reset + 1_000).toISOString(),
        reason: `Required review: ${gate.scope}`
      }
    }
  }
  return undefined
}

export function panelBlockingSummary(chat: ChatRecord): string | undefined {
  const participants = chat.ensemble?.participants || []
  const pending = pendingPanelWork(chat)
  if (pending.length) {
    const reasons = pending.slice(0, 8).map((item) => {
      const owner = participants.find((seat) => seat.id === item.owner)
      const unavailable = owner && panelSeatUnavailable(chat, owner)
      return `${item.label}${unavailable ? ` (${owner.role || owner.provider} unavailable)` : ''}`
    })
    return `Panel blocked. Pending work: ${reasons.join(' · ')}${pending.length > reasons.length ? ` · ${pending.length - reasons.length} more` : ''}`
  }
  if (
    !chat.ensemble?.activeRound?.participants.some((state) => {
      const seat = participants.find((entry) => entry.id === state.participantId)
      return seat && state.status === 'answered' && !panelSeatUnavailable(chat, seat)
    })
  )
    return 'Panel blocked. No available participant delivered an answer.'
  return undefined
}

export function panelDrainDecision(
  chat: ChatRecord,
  roster: EnsembleParticipant[],
  authorityId: string | undefined,
  delivered: Set<string>,
  authorityTakingOver = false
) {
  const work = pendingPanelWork(chat)
  const eligible = roster.filter((seat) => !panelSeatUnavailable(chat, seat))
  const owners = eligible.filter((seat) =>
    work.some((item) => item.owner === seat.id && item.runnable && !delivered.has(item.key))
  )
  if (owners.length) {
    for (const item of work)
      if (owners.some((seat) => seat.id === item.owner)) delivered.add(item.key)
    return owners
  }
  const authority = eligible.find((seat) => seat.id === authorityId)
  const takeover =
    authority &&
    chat.ensemble?.activeRound?.participants.find((seat) => seat.participantId === authority.id)
      ?.status === 'idle'
  const completedWork = chat.ensemble?.bossmanControlState?.assignments?.some(
    (item) =>
      item.status === 'done' && item.updatedAt >= (chat.ensemble?.activeRound?.startedAt || '')
  )
  if (authority && (work.length || takeover || completedWork || authorityTakingOver)) {
    const key = JSON.stringify(['coordinate', authority.id, ...work.map((item) => item.key).sort()])
    if (!delivered.has(key)) {
      delivered.add(key)
      return [authority]
    }
  }
  return []
}
