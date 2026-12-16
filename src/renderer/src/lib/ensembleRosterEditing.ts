/*
 * ensembleRosterEditing — the one set of roster-editing rules for every
 * surface that adds, removes, renames, reorders or re-authorises Ensemble
 * seats.
 *
 * Two surfaces edit the same roster: the composer above-row chips and the
 * roster strip inside the composer model picker. Both used to need the Boss,
 * roster-floor, live-round and cap rules; keeping them as closures inside one
 * component meant the second surface would have grown a second copy. Here the
 * rules are a plain factory over the chat and the caller's commit callbacks,
 * so each surface builds an editor per render and calls the same methods.
 *
 * The pure helpers below moved here verbatim from
 * `components/EnsembleParticipantsAboveRow.tsx`, which re-exports them so its
 * existing importers are unchanged.
 */
import type { ChatRecord, EnsembleParticipant, ProviderId } from '../../../main/store/types'
import type { EnsembleUserRosterMutation } from '../../../main/EnsembleUserRosterMutation'
import { MAX_ENSEMBLE_PARTICIPANTS } from '../../../shared/ensembleLimits'
import {
  MAX_ENSEMBLE_CAPTAINS,
  normalizeEnsembleAuthority,
  type EnsembleParticipantAuthority
} from '../../../shared/ensembleAuthority'
import {
  getDefaultEnsembleParticipantConfig,
  getDefaultEnsembleRoleName
} from './ensembleProviderDefaults'
import { withSessionActivityLedger } from './sessionActivityLedger'
import {
  MIN_LIVE_ENSEMBLE_PARTICIPANTS,
  resolveEnsembleCollapseTarget
} from './ensembleRosterFloor'
import { isEnsembleActiveRoundDispatchLive } from './chatBusyState'

export const BOSS_AUTO_APPROVAL_CONSENT_MESSAGE =
  'Allow Boss/Captain Auto Approvals for this Ensemble? Boss remains primary; only the current acting Captain can use this consent when Boss is unavailable. Approvals stay one-shot and limited to the selected participant permission preset and workspace policy. If an eligible shell/file request still opens a modal and the authority is idle, TaskWraith opens a read-only Boss/Captain review turn; the first human, authority, or timeout decision wins. This will not grant session/workspace approval, YOLO, policy changes, external-path escapes, or unclassified requests.'

// A one-seat roster is a solo chat wearing ensemble chrome, so the live floor
// is TWO — see `ensembleRosterFloor.ts` for the rule and its exemptions.
// Removal does not stop AT the floor: dropping below it switches Ensemble off
// and hands the thread to the surviving seat (`onCollapseToSolo`), which is why
// the remove control stays live all the way down.
const MIN_ENSEMBLE_PARTICIPANTS = MIN_LIVE_ENSEMBLE_PARTICIPANTS

export type EnsembleAuthorityPatch = Pick<
  NonNullable<ChatRecord['ensemble']>,
  | 'bossmanParticipantId'
  | 'captainParticipantIds'
  | 'secondInCommandParticipantId'
  | 'bossmanAutoApprovals'
>

export interface EnsembleParticipantAddConfiguration {
  provider: ProviderId
  model: string
  reasoningEffort?: string
  fastModeEnabled?: boolean
  thinkingEnabled?: boolean
  serviceTier?: string
}

export interface EnsembleParticipantAddDetails {
  enabled: boolean
  authority: EnsembleParticipantAuthority
  autoApprovalsEnabled: boolean
  autoApprovalsConfirmedAt?: string
  stageRole?: EnsembleParticipant['stageRole']
  role: string
  instructions: string
}

export type EnsembleParticipantAddDraft = EnsembleParticipantAddConfiguration &
  EnsembleParticipantAddDetails

/**
 * Atomically moves one participant between the exclusive Boss role, the
 * bounded Captain set, and ordinary Agent authority. Exactly one configured
 * Boss is retained; Captains are canonicalized in roster order and capped at
 * three. Thread-wide auto approval consent belongs to the configured Boss.
 */
export function resolveEnsembleParticipantAuthorityPatch(
  state: EnsembleAuthorityPatch,
  participantId: string,
  authority: EnsembleParticipantAuthority,
  participants: readonly EnsembleParticipant[]
): EnsembleAuthorityPatch {
  const current = normalizeEnsembleAuthority({
    participants,
    bossmanParticipantId: state.bossmanParticipantId,
    captainParticipantIds: state.captainParticipantIds,
    secondInCommandParticipantId: state.secondInCommandParticipantId
  })
  let bossmanParticipantId = current.bossmanParticipantId
  let captainParticipantIds = current.captainParticipantIds

  // Removing or demoting the only Boss is not a valid single-seat mutation.
  // The user can still replace it atomically by assigning Boss to another seat.
  if (participantId === bossmanParticipantId && authority !== 'boss') {
    return {
      bossmanParticipantId,
      captainParticipantIds,
      secondInCommandParticipantId: captainParticipantIds[0],
      bossmanAutoApprovals: state.bossmanAutoApprovals
    }
  }

  if (authority === 'boss') {
    bossmanParticipantId = participantId
    captainParticipantIds = captainParticipantIds.filter((id) => id !== participantId)
  } else if (authority === 'captain') {
    if (
      !captainParticipantIds.includes(participantId) &&
      captainParticipantIds.length < MAX_ENSEMBLE_CAPTAINS
    ) {
      captainParticipantIds = [...captainParticipantIds, participantId]
    }
  } else {
    captainParticipantIds = captainParticipantIds.filter((id) => id !== participantId)
  }

  const normalized = normalizeEnsembleAuthority({
    participants,
    bossmanParticipantId,
    captainParticipantIds,
    recoverBoss: false
  })

  return {
    bossmanParticipantId: normalized.bossmanParticipantId,
    captainParticipantIds: normalized.captainParticipantIds,
    secondInCommandParticipantId: normalized.secondInCommandParticipantId,
    bossmanAutoApprovals: normalized.bossmanParticipantId ? state.bossmanAutoApprovals : undefined
  }
}

export function resolveEnsembleParticipantAddAuthorityPatch(
  state: EnsembleAuthorityPatch,
  participantId: string,
  authority: EnsembleParticipantAuthority,
  participants: readonly EnsembleParticipant[],
  autoApprovals: NonNullable<ChatRecord['ensemble']>['bossmanAutoApprovals']
): EnsembleAuthorityPatch {
  const authorityPatch = resolveEnsembleParticipantAuthorityPatch(
    state,
    participantId,
    authority,
    participants
  )
  const hasLeadership = Boolean(authorityPatch.bossmanParticipantId)
  return {
    ...authorityPatch,
    bossmanAutoApprovals: hasLeadership ? autoApprovals : undefined
  }
}

/** Pure roster materialization used by the live add flow and focused tests. */
export function buildEnsembleParticipantAddition(
  participants: EnsembleParticipant[],
  selectedParticipantId: string | null,
  configuration: EnsembleParticipantAddConfiguration & Partial<EnsembleParticipantAddDetails>
): { participant: EnsembleParticipant; insertIndex: number } {
  const source =
    participants.find((participant) => participant.id === selectedParticipantId) ||
    participants[participants.length - 1]
  const defaults = getDefaultEnsembleParticipantConfig(configuration.provider)
  const roleName = getDefaultEnsembleRoleName(configuration.provider)
  const sourceIndex = source
    ? participants.findIndex((participant) => participant.id === source.id)
    : participants.length - 1
  return {
    participant: {
      id: nextParticipantId(participants),
      provider: configuration.provider,
      enabled: configuration.enabled ?? true,
      role:
        configuration.role !== undefined
          ? configuration.role
          : nextRoleLabel(roleName, participants),
      instructions:
        configuration.instructions !== undefined
          ? configuration.instructions
          : `Contribute as ${roleName} for this ensemble.`,
      order: participants.length + 1,
      model: configuration.model || defaults.model,
      geminiAuthProfileId: null,
      permissionPresetId: defaults.permissionPresetId,
      stageRole: configuration.stageRole,
      reasoningEffort: configuration.reasoningEffort,
      fastModeEnabled: configuration.fastModeEnabled,
      thinkingEnabled: configuration.thinkingEnabled,
      serviceTier: configuration.serviceTier
    },
    insertIndex: Math.max(0, sourceIndex + 1)
  }
}

export function resolveParticipantSelectionAfterRemoval(
  participants: EnsembleParticipant[],
  removedId: string,
  selectedParticipantId: string | null
): string | null {
  if (selectedParticipantId !== removedId) return selectedParticipantId
  const removedIndex = participants.findIndex((participant) => participant.id === removedId)
  if (removedIndex === -1) return null
  return participants[removedIndex - 1]?.id ?? participants[removedIndex + 1]?.id ?? null
}

export function nextParticipantId(participants: EnsembleParticipant[]): string {
  const existing = new Set(participants.map((participant) => participant.id))
  for (let index = participants.length + 1; index < participants.length + 32; index += 1) {
    const id = `ensemble-participant-${index}`
    if (!existing.has(id)) return id
  }
  return `ensemble-participant-${Date.now().toString(36)}`
}

export function nextRoleLabel(
  baseRole: string,
  participants: ReadonlyArray<Pick<EnsembleParticipant, 'role'>>
): string {
  const base = (baseRole || 'Participant').replace(/\s+\d+$/, '').trim() || 'Participant'
  const existing = new Set(
    participants.map((participant) =>
      String(participant.role || '')
        .trim()
        .toLowerCase()
    )
  )
  if (!existing.has(base.toLowerCase())) return base
  for (let index = 2; index < 32; index += 1) {
    const candidate = `${base} ${index}`
    if (!existing.has(candidate.toLowerCase())) return candidate
  }
  return `${base} ${participants.length + 1}`
}

/**
 * A seat's name follows its model until somebody names it. Seat names default
 * to the provider's name ("Claude", "Claude 2"), so a seat still carrying its
 * provider's default name, numbered or not, takes the new provider's default
 * when its model moves to another provider. A typed name is kept. The brief
 * follows the same rule: only the untouched default brief is retargeted.
 */
export function resolveSeatIdentityFollowingProvider(
  participant: Pick<EnsembleParticipant, 'id' | 'provider' | 'role' | 'instructions'>,
  nextProvider: ProviderId,
  participants: ReadonlyArray<Pick<EnsembleParticipant, 'id' | 'role'>>
): Partial<Pick<EnsembleParticipant, 'role' | 'instructions'>> {
  if (nextProvider === participant.provider) return {}
  const previousName = getDefaultEnsembleRoleName(participant.provider)
  const nextName = getDefaultEnsembleRoleName(nextProvider)
  const role = String(participant.role || '').trim()
  const roleIsDefault =
    role === '' ||
    role
      .replace(/\s+\d+$/, '')
      .trim()
      .toLowerCase() === previousName.toLowerCase()
  const patch: Partial<Pick<EnsembleParticipant, 'role' | 'instructions'>> = {}
  if (roleIsDefault) {
    const others = participants.filter((seat) => seat.id !== participant.id)
    patch.role = nextRoleLabel(nextName, others)
  }
  if (
    roleIsDefault &&
    String(participant.instructions || '').trim() ===
      `Contribute as ${previousName} for this ensemble.`
  ) {
    patch.instructions = `Contribute as ${nextName} for this ensemble.`
  }
  return patch
}

export interface EnsembleRosterEditorInput {
  chat: ChatRecord
  /** The roster as shown, in speaking order (the live projection when one exists). */
  participants: EnsembleParticipant[]
  /** External human seats count toward the Panel floor. */
  externalSeatCount?: number
  selectedParticipantId: string | null
  onSelectParticipant: (id: string) => void
  onChatChange: (next: ChatRecord) => void
  /** Route seat-field edits through the live seat boundary when a round owns the roster. */
  onPatchParticipant?: (participantId: string, patch: Partial<EnsembleParticipant>) => void
  /** Apply structural/authority roster edits immediately or at the active seat boundary. */
  onLiveRosterMutation?: (mutation: EnsembleUserRosterMutation) => void
  /**
   * Switch Ensemble off because the roster can no longer sustain a Panel. See
   * `EnsembleParticipantsAboveRow`'s prop of the same name.
   */
  onCollapseToSolo?: (
    survivingParticipant: EnsembleParticipant,
    chatWithSeatRemoved: ChatRecord | null
  ) => void
  /** A removal moved the selection to this seat; a surface may move focus to it. */
  onSelectionMovedAfterRemoval?: (participantId: string) => void
  /** A seat was removed (immediately or at its seat boundary). */
  onParticipantRemoved?: (participantId: string) => void
  /** Consent prompt for thread-wide Auto Approvals. Defaults to `window.confirm`. */
  confirm?: (message: string) => boolean
}

export interface EnsembleRemoveControlState {
  disabled: boolean
  title: string
}

export interface EnsembleRosterEditor {
  isTeam: boolean
  modeLabel: 'Team' | 'Panel'
  participants: EnsembleParticipant[]
  configuredAuthority: ReturnType<typeof normalizeEnsembleAuthority>
  captainParticipantIdSet: Set<string>
  isRoundRunning: boolean
  hasLeadership: boolean
  canEditLiveParticipants: boolean
  canMutateLiveRoster: boolean
  canAddParticipant: boolean
  addTitle: string
  updateParticipant: (id: string, patch: Partial<EnsembleParticipant>) => void
  patchEnsemble: (patch: Partial<NonNullable<ChatRecord['ensemble']>>, source?: ChatRecord) => void
  setParticipantAuthority: (participantId: string, authority: EnsembleParticipantAuthority) => void
  setBossmanAutoApprovals: (enabled: boolean) => void
  buildPersistedChat: (
    nextParticipants: EnsembleParticipant[],
    authorityOverride?: EnsembleAuthorityPatch
  ) => ChatRecord
  persist: (
    nextParticipants: EnsembleParticipant[],
    authorityOverride?: EnsembleAuthorityPatch
  ) => void
  addParticipant: (configuration: EnsembleParticipantAddDraft) => string | null
  removeParticipant: (id: string) => void
  moveParticipant: (sourceId: string, targetId: string | null) => void
  removeControl: (participantId: string | null) => EnsembleRemoveControlState
}

/** Build the roster editor for one ensemble chat, or null for any other chat. */
export function createEnsembleRosterEditor(
  input: EnsembleRosterEditorInput
): EnsembleRosterEditor | null {
  const {
    chat,
    participants,
    externalSeatCount = 0,
    selectedParticipantId,
    onSelectParticipant,
    onChatChange,
    onPatchParticipant,
    onLiveRosterMutation,
    onCollapseToSolo,
    onSelectionMovedAfterRemoval,
    onParticipantRemoved,
    confirm = (message: string) => window.confirm(message)
  } = input
  if (chat.chatKind !== 'ensemble' || !chat.ensemble) return null

  const isTeam = chat.ensemble.collaborationMode === 'team'
  const modeLabel = isTeam ? 'Team' : 'Panel'
  const configuredAuthority = normalizeEnsembleAuthority({
    participants: isTeam ? [] : participants,
    bossmanParticipantId: chat.ensemble.bossmanParticipantId,
    captainParticipantIds: chat.ensemble.captainParticipantIds,
    secondInCommandParticipantId: chat.ensemble.secondInCommandParticipantId
  })
  const captainParticipantIdSet = new Set(configuredAuthority.captainParticipantIds)
  const activeRound = chat.ensemble.activeRound
  const isRoundRunning = isEnsembleActiveRoundDispatchLive(activeRound)
  const hasLeadership = participants.some(
    (participant) =>
      participant.stageRole !== 'background' &&
      participant.id === configuredAuthority.bossmanParticipantId
  )
  // Team and Panel share one live lane: while a round runs, add/remove/rename
  // and seat edits go to main, which applies them at the next safe boundary.
  // Gating Team out here left those edits blocked for the whole run.
  const canEditLiveParticipants = !isRoundRunning || onPatchParticipant !== undefined
  const canMutateLiveRoster = !isRoundRunning || onLiveRosterMutation !== undefined
  const canAddParticipant = canMutateLiveRoster && participants.length < MAX_ENSEMBLE_PARTICIPANTS
  const addTitle =
    participants.length >= MAX_ENSEMBLE_PARTICIPANTS
      ? `${isTeam ? 'Teams' : 'Panels'} support up to ${MAX_ENSEMBLE_PARTICIPANTS} participants.`
      : isRoundRunning
        ? 'Add this participant to the remaining live roster.'
        : 'Add another participant'

  const updateParticipant = (id: string, patch: Partial<EnsembleParticipant>): void => {
    if (!canEditLiveParticipants) return
    if (id === configuredAuthority.bossmanParticipantId && patch.stageRole === 'background') {
      return
    }
    if (onPatchParticipant) {
      onPatchParticipant(id, patch)
      return
    }
    if (isRoundRunning) return
    const next = participants.map((p) => (p.id === id ? { ...p, ...patch } : p))
    persist(next)
  }

  const patchEnsemble = (
    patch: Partial<NonNullable<ChatRecord['ensemble']>>,
    source: ChatRecord = chat
  ): void => {
    if (source.chatKind !== 'ensemble' || !source.ensemble) return
    const nextChat: ChatRecord = {
      ...source,
      ensemble: {
        ...source.ensemble,
        ...patch,
        updatedAt: new Date().toISOString()
      }
    }
    onChatChange(withSessionActivityLedger(source, nextChat))
  }

  const setParticipantAuthority = (
    participantId: string,
    authority: EnsembleParticipantAuthority
  ): void => {
    if (isTeam) return
    if (
      !participants.some(
        (participant) => participant.id === participantId && participant.stageRole !== 'background'
      )
    ) {
      return
    }
    if (
      (participantId === configuredAuthority.bossmanParticipantId && authority !== 'boss') ||
      (authority === 'captain' &&
        !captainParticipantIdSet.has(participantId) &&
        configuredAuthority.captainParticipantIds.length >= MAX_ENSEMBLE_CAPTAINS)
    ) {
      return
    }
    if (isRoundRunning) {
      onLiveRosterMutation?.({ action: 'set_authority', participantId, authority })
      return
    }
    patchEnsemble(
      resolveEnsembleParticipantAuthorityPatch(
        {
          bossmanParticipantId: chat.ensemble?.bossmanParticipantId,
          captainParticipantIds: chat.ensemble?.captainParticipantIds,
          secondInCommandParticipantId: chat.ensemble?.secondInCommandParticipantId,
          bossmanAutoApprovals: chat.ensemble?.bossmanAutoApprovals
        },
        participantId,
        authority,
        participants
      )
    )
  }

  const setBossmanAutoApprovals = (enabled: boolean): void => {
    if (!hasLeadership) {
      return
    }
    if (enabled) {
      const confirmed = confirm(BOSS_AUTO_APPROVAL_CONSENT_MESSAGE)
      if (!confirmed) return
    }
    if (isRoundRunning) {
      onLiveRosterMutation?.({ action: 'set_auto_approvals', enabled })
      return
    }
    patchEnsemble({
      bossmanAutoApprovals: enabled
        ? {
            enabled: true,
            mode: 'permission_preset_once',
            confirmedAt: new Date().toISOString()
          }
        : undefined
    })
  }

  const buildPersistedChat = (
    nextParticipants: EnsembleParticipant[],
    authorityOverride?: EnsembleAuthorityPatch
  ): ChatRecord => {
    // 1.0.4-AR2 — preserve any existing per-chat `maxParticipants`
    // override that's already in range [MIN, MAX]. Pre-AR2 every
    // persist clobbered the cap to the global ceiling, silently
    // expanding a user's deliberately-tightened 3-of-N panel back
    // to the default whenever they toggled a participant. Fall back
    // to the ceiling only when the stored value is missing /
    // nonsensical / out of range.
    //
    // 1.0.5-EW5 — Bump the stored cap up to at least the current
    // participant count. Pre-EW5 a chat created on the 8-cap build
    // (or 6-cap pre-AR2) kept its stale stored cap forever even
    // after the user added participants past that cap via the
    // chip strip (the chip strip's add button uses the GLOBAL
    // MAX_ENSEMBLE_PARTICIPANTS, not the chat's stored max). The
    // chat ended up with participants.length=12 and
    // maxParticipants=6 — the chip strip showed all 12 but the
    // prompt builder's slice cut at 6, so participants 7-12
    // silently never spoke and never ran the pre-flight health
    // probe. Ratchet the stored cap up here so the two stay in
    // sync; we only ever GROW, never shrink, so a user's
    // deliberately-tightened panel still survives normal toggles.
    //
    // The lower bound here is the smallest cap a STORED value may express (1),
    // deliberately not MIN_ENSEMBLE_PARTICIPANTS: an Agent-MCP or imported
    // one-seat roster is exempt from the live floor, and widening its cap to
    // the global ceiling behind its back would undo that exemption.
    const existingMax = chat.ensemble?.maxParticipants
    const preservedMax =
      Number.isFinite(existingMax) &&
      (existingMax as number) >= 1 &&
      (existingMax as number) <= MAX_ENSEMBLE_PARTICIPANTS
        ? (existingMax as number)
        : MAX_ENSEMBLE_PARTICIPANTS
    const clampedMax = Math.min(
      MAX_ENSEMBLE_PARTICIPANTS,
      Math.max(preservedMax, nextParticipants.length)
    )
    const orderedNextParticipants = nextParticipants.map((participant, index) => ({
      ...participant,
      order: index + 1
    }))
    if (isTeam) {
      return withSessionActivityLedger(chat, {
        ...chat,
        ensemble: {
          ...chat.ensemble!,
          maxParticipants: clampedMax,
          participants: orderedNextParticipants,
          updatedAt: new Date().toISOString()
        }
      })
    }
    const authorityState = authorityOverride || {
      bossmanParticipantId: chat.ensemble?.bossmanParticipantId,
      captainParticipantIds: chat.ensemble?.captainParticipantIds,
      secondInCommandParticipantId: chat.ensemble?.secondInCommandParticipantId,
      bossmanAutoApprovals: chat.ensemble?.bossmanAutoApprovals
    }
    const authority = normalizeEnsembleAuthority({
      participants: orderedNextParticipants,
      bossmanParticipantId: authorityState.bossmanParticipantId,
      captainParticipantIds: authorityState.captainParticipantIds,
      secondInCommandParticipantId: authorityState.secondInCommandParticipantId
    })
    const existingSynthesizerParticipantId = chat.ensemble?.synthesizerParticipantId
    const synthesizerParticipantId =
      existingSynthesizerParticipantId &&
      nextParticipants.some(
        (participant) =>
          participant.id === existingSynthesizerParticipantId &&
          participant.stageRole !== 'background'
      )
        ? existingSynthesizerParticipantId
        : undefined
    const nextChat: ChatRecord = {
      ...chat,
      ensemble: {
        ...chat.ensemble!,
        maxParticipants: clampedMax,
        participants: orderedNextParticipants,
        bossmanParticipantId: authority.bossmanParticipantId,
        captainParticipantIds: authority.captainParticipantIds,
        secondInCommandParticipantId: authority.secondInCommandParticipantId,
        synthesizerParticipantId,
        bossmanAutoApprovals: authority.bossmanParticipantId
          ? authorityState.bossmanAutoApprovals
          : undefined,
        updatedAt: new Date().toISOString()
      }
    }
    return withSessionActivityLedger(chat, nextChat)
  }

  const persist = (
    nextParticipants: EnsembleParticipant[],
    authorityOverride?: EnsembleAuthorityPatch
  ): void => {
    onChatChange(buildPersistedChat(nextParticipants, authorityOverride))
  }

  /** Adds the seat and selects it; returns the new seat's id, or null when refused. */
  const addParticipant = (configuration: EnsembleParticipantAddDraft): string | null => {
    if (!canAddParticipant) return null
    // The selected (or last) chip decides only WHERE the new chip is
    // inserted — never what it contains. Cloning it used to leak
    // cross-provider config onto the new seat (a Grok model id on a Codex
    // participant, the previous chip's role name, its permission preset,
    // its runtime profile). Identity/permission fields come from canonical
    // provider defaults while model/reasoning/Fast settings come from the
    // explicit add draft; roster presets and the Agent Pool remain the
    // only inheritance paths.
    const { participant: newParticipant, insertIndex } = buildEnsembleParticipantAddition(
      participants,
      selectedParticipantId,
      configuration
    )
    const next = [...participants]
    next.splice(insertIndex, 0, newParticipant)
    const desiredAutoApprovals =
      configuration.autoApprovalsEnabled && configuration.autoApprovalsConfirmedAt
        ? {
            enabled: true as const,
            mode: 'permission_preset_once' as const,
            confirmedAt: configuration.autoApprovalsConfirmedAt
          }
        : undefined
    const authorityPatch = resolveEnsembleParticipantAddAuthorityPatch(
      {
        bossmanParticipantId: chat.ensemble?.bossmanParticipantId,
        captainParticipantIds: chat.ensemble?.captainParticipantIds,
        secondInCommandParticipantId: chat.ensemble?.secondInCommandParticipantId,
        bossmanAutoApprovals: chat.ensemble?.bossmanAutoApprovals
      },
      newParticipant.id,
      configuration.authority,
      next,
      desiredAutoApprovals
    )
    if (isRoundRunning) {
      onLiveRosterMutation?.({
        action: 'add',
        participant: newParticipant,
        authority: configuration.authority,
        autoApprovalsEnabled: configuration.autoApprovalsEnabled
      })
      onSelectParticipant(newParticipant.id)
      return newParticipant.id
    }
    persist(next, authorityPatch)
    onSelectParticipant(newParticipant.id)
    return newParticipant.id
  }

  const removeParticipant = (id: string): void => {
    if (!canMutateLiveRoster || id === configuredAuthority.bossmanParticipantId) return
    if (isTeam && participants.length <= 1) return
    const nextSelectedParticipantId = resolveParticipantSelectionAfterRemoval(
      participants,
      id,
      selectedParticipantId
    )
    if (isRoundRunning) {
      onLiveRosterMutation?.({ action: 'remove', participantId: id })
      if (selectedParticipantId === id && nextSelectedParticipantId) {
        onSelectionMovedAfterRemoval?.(nextSelectedParticipantId)
        onSelectParticipant(nextSelectedParticipantId)
      }
      onParticipantRemoved?.(id)
      return
    }
    // At (or below) the floor the roster cannot shrink any further and stay an
    // Ensemble, so the removal becomes a mode change instead: hand the thread
    // to the seat that survives and switch Ensemble off. Same transcript, same
    // thread — see `handleCollapseEnsembleToSolo` in App.tsx.
    // Externals count toward the floor: one agent plus one person IS a panel,
    // and collapsing it would switch Ensemble off under somebody who is sitting
    // in the thread. Muted seats still count — they hold their position.
    const collapseTarget =
      !isTeam && resolveEnsembleCollapseTarget(participants, id, externalSeatCount)
    if (collapseTarget) {
      // Hand over the post-removal roster too. Ensemble-off stashes whatever
      // roster it finds so a later Ensemble-on can restore it, so collapsing
      // without recording the removal first would resurrect the seat the user
      // just deleted. Null when nothing survives the removal — an empty roster
      // would trip normalizeChatRecord's default-panel auto-fill on save.
      const remaining = participants.filter((participant) => participant.id !== id)
      onCollapseToSolo?.(
        collapseTarget,
        remaining.length > 0 ? buildPersistedChat(remaining) : null
      )
      return
    }
    const next = participants.filter((participant) => participant.id !== id)
    persist(next)
    if (selectedParticipantId === id && nextSelectedParticipantId) {
      onSelectionMovedAfterRemoval?.(nextSelectedParticipantId)
      onSelectParticipant(nextSelectedParticipantId)
    }
    onParticipantRemoved?.(id)
  }

  const moveParticipant = (sourceId: string, targetId: string | null): void => {
    if (!canMutateLiveRoster || !targetId || sourceId === targetId) return
    const fromIdx = participants.findIndex((p) => p.id === sourceId)
    const toIdx = participants.findIndex((p) => p.id === targetId)
    if (fromIdx === -1 || toIdx === -1) return
    const next = [...participants]
    const [moved] = next.splice(fromIdx, 1)
    next.splice(toIdx, 0, moved)
    if (isRoundRunning) {
      onLiveRosterMutation?.({
        action: 'reorder',
        participantIds: next.map((participant) => participant.id)
      })
      return
    }
    persist(next)
  }

  const removeControl = (participantId: string | null): EnsembleRemoveControlState => ({
    disabled:
      !participantId ||
      !canMutateLiveRoster ||
      (isTeam && participants.length <= 1) ||
      participantId === configuredAuthority.bossmanParticipantId ||
      (!isTeam &&
        (isRoundRunning
          ? participants.length <= 1
          : participants.length <= MIN_ENSEMBLE_PARTICIPANTS && !onCollapseToSolo)),
    title: !participantId
      ? 'Select a participant chip first.'
      : participantId === configuredAuthority.bossmanParticipantId
        ? 'Assign another Boss before removing this participant.'
        : isTeam
          ? participants.length <= 1
            ? 'A Team must retain one participant.'
            : isRoundRunning
              ? 'Remove this teammate from the live roster. An executing seat is removed when its current execution finishes.'
              : 'Remove the selected teammate.'
          : isRoundRunning
            ? participants.length <= 1
              ? 'A Panel must retain one participant.'
              : 'Remove this participant from the live roster. An executing seat is removed when its current execution finishes.'
            : participants.length <= MIN_ENSEMBLE_PARTICIPANTS
              ? 'Removing this leaves no Panel — the thread switches Panel off and continues with the remaining agent.'
              : 'Remove the selected participant'
  })

  return {
    isTeam,
    modeLabel,
    participants,
    configuredAuthority,
    captainParticipantIdSet,
    isRoundRunning,
    hasLeadership,
    canEditLiveParticipants,
    canMutateLiveRoster,
    canAddParticipant,
    addTitle,
    updateParticipant,
    patchEnsemble,
    setParticipantAuthority,
    setBossmanAutoApprovals,
    buildPersistedChat,
    persist,
    addParticipant,
    removeParticipant,
    moveParticipant,
    removeControl
  }
}
