/*
 * EnsembleRosterStrip — the composer model picker's roster editor.
 *
 * One picker edits a whole roster, as Provider Hub's does: a row of seat
 * chips with `+` (add a seat), Presets and Off pinned to its end, then the
 * selected seat's name, the Team / Panel switch, Seat details and `−`
 * (remove). The model browser underneath edits whichever seat is selected,
 * exactly as it did when the chips only navigated. A solo chat gets
 * "+ Team" / "+ Panel" in the picker's footer instead.
 *
 * Every roster edit goes through lib/ensembleRosterEditing.ts, the same rules
 * the above-row chips use, and applies immediately (or at the seat boundary
 * while a round runs). Nothing here drafts a roster for a later commit.
 *
 * Seat details and Presets are views that replace the model browser while
 * open (`CombinedModelPicker`'s `bodyOverride`), because the picker card has
 * no room for both.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { ChatRecord, EnsembleParticipant } from '../../../main/store/types'
import type { EnsembleUserRosterMutation } from '../../../main/EnsembleUserRosterMutation'
import { MAX_ENSEMBLE_CAPTAINS } from '../../../shared/ensembleAuthority'
import {
  createEnsembleRosterEditor,
  type EnsembleRemoveControlState,
  type EnsembleRosterEditor
} from '../lib/ensembleRosterEditing'
import {
  listEnsembleRosterPresets,
  saveEnsembleRosterPreset,
  subscribeEnsembleRosterPresets,
  type EnsembleRosterPreset
} from '../lib/ensembleRosterPresets'
import type { CombinedModelPickerProviderGroup } from './CombinedModelPicker'
import {
  EnsembleChipNameField,
  EnsembleSeatSettingsPanel,
  createEnsembleQuickAddDraft,
  resolveEnsembleAddProviderGroups
} from './EnsembleParticipantsAboveRow'
import { EnsembleSeatNavigatorRail } from './EnsembleSeatNavigatorRail'
import { getProviderName } from './Sidebar'

export type EnsembleRosterPickerView = 'model' | 'details' | 'presets'
export type EnsembleCollaborationMode = 'team' | 'panel'

export interface EnsembleRosterStripProps {
  participants: readonly EnsembleParticipant[]
  selectedParticipantId: string | null
  onSelectParticipant: (participantId: string) => void
  mode: EnsembleCollaborationMode
  /** False for linked child threads and when Ensemble mode is switched off. */
  modeAvailable: boolean
  /** A running turn blocks a mode change (Team ⇄ Panel ⇄ Off). */
  modeChangeDisabled: boolean
  onSetMode: (mode: EnsembleCollaborationMode) => void
  confirmingOff: boolean
  onRequestOff: () => void
  onConfirmOff: () => void
  onCancelOff: () => void
  canAdd: boolean
  addTitle: string
  onAdd: () => void
  removeControl: EnsembleRemoveControlState
  onRemove: () => void
  nameLocked: boolean
  onPatchSelected: (patch: Partial<EnsembleParticipant>) => void
  autoFocusName: boolean
  view: EnsembleRosterPickerView
  onViewChange: (view: EnsembleRosterPickerView) => void
}

/** Hook-free: tests render it by calling it and walking the returned tree. */
export function EnsembleRosterStrip({
  participants,
  selectedParticipantId,
  onSelectParticipant,
  mode,
  modeAvailable,
  modeChangeDisabled,
  onSetMode,
  confirmingOff,
  onRequestOff,
  onConfirmOff,
  onCancelOff,
  canAdd,
  addTitle,
  onAdd,
  removeControl,
  onRemove,
  nameLocked,
  onPatchSelected,
  autoFocusName,
  view,
  onViewChange
}: EnsembleRosterStripProps): React.JSX.Element {
  const selected = participants.find((participant) => participant.id === selectedParticipantId)
  const modeLabel = mode === 'team' ? 'Team' : 'Panel'
  const modeChangeTitle = modeChangeDisabled
    ? 'Finish the current turn first to change chat mode.'
    : undefined
  const actions = (
    <div className="ensemble-roster-strip-actions">
      <button
        type="button"
        className="ensemble-roster-strip-icon-button ensemble-roster-strip-add"
        onClick={onAdd}
        disabled={!canAdd}
        title={addTitle}
        aria-label={`Add ${modeLabel} participant`}
      >
        +
      </button>
      <button
        type="button"
        className={`ensemble-roster-strip-icon-button ensemble-roster-strip-presets${
          view === 'presets' ? ' is-active' : ''
        }`}
        onClick={() => onViewChange(view === 'presets' ? 'model' : 'presets')}
        aria-pressed={view === 'presets'}
        title="Roster presets"
        aria-label="Roster presets"
      >
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
          <path
            d="M4.5 2.5h7v11L8 11l-3.5 2.5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {modeAvailable && (
        <button
          type="button"
          className={`ensemble-roster-strip-icon-button ensemble-roster-strip-off${
            confirmingOff ? ' is-active' : ''
          }`}
          onClick={confirmingOff ? onCancelOff : onRequestOff}
          disabled={modeChangeDisabled}
          title={modeChangeTitle || `Turn ${modeLabel} off`}
          aria-label={`Turn ${modeLabel} off`}
          aria-expanded={confirmingOff}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
            <path
              d="M8 2v5.5M4.7 4.4a5 5 0 1 0 6.6 0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}
    </div>
  )

  return (
    <div className="ensemble-roster-strip" data-roster-view={view}>
      <EnsembleSeatNavigatorRail
        participants={participants}
        selectedParticipantId={selectedParticipantId}
        onSelectParticipant={onSelectParticipant}
        trailing={actions}
      />
      {confirmingOff ? (
        <div
          className="ensemble-roster-strip-confirm"
          role="alertdialog"
          aria-label={`Turn ${modeLabel} off?`}
        >
          <span>
            Turn {modeLabel} off? The thread continues with one agent, and the roster is kept so it
            can come back.
          </span>
          <button type="button" className="ensemble-roster-strip-text-button" onClick={onCancelOff}>
            Cancel
          </button>
          <button
            type="button"
            className="ensemble-roster-strip-text-button is-destructive"
            onClick={onConfirmOff}
            disabled={modeChangeDisabled}
          >
            Turn {modeLabel} off
          </button>
        </div>
      ) : (
        <div className="ensemble-roster-strip-seat-row">
          {selected ? (
            <EnsembleChipNameField
              participantId={selected.id}
              name={selected.role}
              providerLabel={getProviderName(selected.provider)}
              locked={nameLocked}
              onPatch={onPatchSelected}
              variant="inline"
              autoFocus={autoFocusName}
            />
          ) : (
            <span className="ensemble-roster-strip-empty">Select a seat to edit it.</span>
          )}
          {modeAvailable && (
            <div
              className="segmented-control segmented-control--compact ensemble-roster-strip-mode"
              role="radiogroup"
              aria-label="Collaboration mode"
              aria-disabled={modeChangeDisabled}
              title={modeChangeTitle}
            >
              {(['team', 'panel'] as const).map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className={`segmented-control-segment ${mode === choice ? 'is-active' : ''}`}
                  role="radio"
                  aria-checked={mode === choice}
                  disabled={modeChangeDisabled}
                  onClick={() => {
                    if (choice !== mode) onSetMode(choice)
                  }}
                >
                  {choice === 'team' ? 'Team' : 'Panel'}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className={`ensemble-roster-strip-text-button ensemble-roster-strip-details${
              view === 'details' ? ' is-active' : ''
            }`}
            onClick={() => onViewChange(view === 'details' ? 'model' : 'details')}
            disabled={!selected}
            aria-pressed={view === 'details'}
            title={
              mode === 'team' ? 'Enabled and brief' : 'Enabled, Auto, authority, stage and brief'
            }
          >
            Details
          </button>
          <button
            type="button"
            className="ensemble-roster-strip-icon-button ensemble-roster-strip-remove"
            onClick={onRemove}
            disabled={removeControl.disabled}
            title={removeControl.title}
            aria-label={`Remove ${selected?.role || 'selected participant'}`}
          >
            −
          </button>
        </div>
      )}
    </div>
  )
}

/** The view header shown above Seat details and Presets. */
function RosterViewHeader({
  title,
  onBack
}: {
  title: string
  onBack: () => void
}): React.JSX.Element {
  return (
    <div className="ensemble-roster-view-header">
      <button type="button" className="ensemble-roster-strip-text-button" onClick={onBack}>
        ‹ Models
      </button>
      <span className="ensemble-roster-view-title">{title}</span>
    </div>
  )
}

/** Saved roster presets: apply one, or save the current roster as a new one. */
export function EnsembleRosterPresetsView({
  ensemble,
  disabled,
  onApplyPreset,
  onBack
}: {
  ensemble: NonNullable<ChatRecord['ensemble']>
  disabled: boolean
  onApplyPreset: (preset: EnsembleRosterPreset) => void
  onBack: () => void
}): React.JSX.Element {
  const [presets, setPresets] = useState<EnsembleRosterPreset[]>(() => listEnsembleRosterPresets())
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => subscribeEnsembleRosterPresets(() => setPresets(listEnsembleRosterPresets())), [])
  const save = (): void => {
    try {
      saveEnsembleRosterPreset(name, ensemble)
      setName('')
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }
  return (
    <div className="ensemble-roster-presets-view">
      <RosterViewHeader title="Roster presets" onBack={onBack} />
      <div className="ensemble-roster-presets-list" role="list">
        {presets.length === 0 ? (
          <span className="ensemble-roster-strip-empty">No saved presets yet.</span>
        ) : (
          presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              role="listitem"
              className="composer-combined-picker-row ensemble-roster-preset-row"
              disabled={disabled}
              title={
                disabled
                  ? 'Finish the current round before applying a preset.'
                  : `Apply ${preset.name}`
              }
              onClick={() => {
                onApplyPreset(preset)
                onBack()
              }}
            >
              <span className="composer-combined-picker-row-label">{preset.name}</span>
              <span className="ensemble-roster-preset-count">
                {preset.participants.length} {preset.participants.length === 1 ? 'seat' : 'seats'}
              </span>
            </button>
          ))
        )}
      </div>
      <form
        className="ensemble-roster-presets-save"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <input
          type="text"
          value={name}
          placeholder="Save this roster as…"
          aria-label="New preset name"
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="ensemble-roster-strip-text-button" disabled={!name.trim()}>
          Save
        </button>
      </form>
      {error && <span className="ensemble-roster-presets-error">{error}</span>}
    </div>
  )
}

/** The footer a solo chat's picker shows: start a Team or Panel from here. */
export function EnsembleSoloRosterFooter({
  disabled,
  onStart
}: {
  disabled: boolean
  onStart: (mode: EnsembleCollaborationMode) => void
}): React.JSX.Element {
  return (
    <div className="ensemble-solo-roster-footer">
      <span className="ensemble-solo-roster-footer-label">
        {disabled ? 'Finish the current turn to add members.' : 'Applies instantly'}
      </span>
      <button
        type="button"
        className="ensemble-roster-strip-text-button"
        onClick={() => onStart('team')}
        disabled={disabled}
        title="Start a Team with this model as its first member"
      >
        + Team
      </button>
      <button
        type="button"
        className="ensemble-roster-strip-text-button"
        onClick={() => onStart('panel')}
        disabled={disabled}
        title="Start a Panel with this model as its first member"
      >
        + Panel
      </button>
    </div>
  )
}

export interface EnsembleRosterPickerInput {
  chat: ChatRecord | null | undefined
  /** Visible roster projection, including accepted changes waiting on an active seat boundary. */
  participantProjection?: readonly EnsembleParticipant[] | null
  selectedParticipantId: string | null
  onSelectParticipant: (participantId: string) => void
  onChatChange: (next: ChatRecord) => void
  onPatchParticipant: (participantId: string, patch: Partial<EnsembleParticipant>) => void
  onLiveRosterMutation: (mutation: EnsembleUserRosterMutation) => void
  onCollapseToSolo: (
    survivingParticipant: EnsembleParticipant,
    chatWithSeatRemoved: ChatRecord | null
  ) => void
  /** `handleToggleWelcomeEnsemble`: enable as Team/Panel, or switch off. */
  onSetCollaboration: (enabled: boolean, mode?: EnsembleCollaborationMode) => void
  onApplyPreset: (preset: EnsembleRosterPreset) => void
  /** Ensemble mode on and the chat is not a linked child. */
  modeAvailable: boolean
  modeChangeDisabled: boolean
  providerGroups: readonly CombinedModelPickerProviderGroup[]
}

export interface EnsembleRosterPickerSurface {
  /** The picker's seat-strip slot (`bottomContent`). */
  stripContent: ReactNode | null
  bodyOverride: ReactNode | null
  footerContent: ReactNode | null
  openRequest: number
  onOpenChange: (open: boolean) => void
  /** Select a seat and open the picker on it with its name focused. */
  openSeatEditor: (participantId: string) => void
}

function sortedRoster(
  chat: ChatRecord,
  projection: readonly EnsembleParticipant[] | null | undefined
): EnsembleParticipant[] {
  return [...(projection || chat.ensemble?.participants || [])].sort((a, b) => a.order - b.order)
}

/**
 * Everything the composer passes to its model picker for roster editing. One
 * call per Composer render; the state here is the picker's view, the pending
 * open request, and the Off confirmation.
 */
export function useEnsembleRosterPicker(
  input: EnsembleRosterPickerInput
): EnsembleRosterPickerSurface {
  const [view, setView] = useState<EnsembleRosterPickerView>('model')
  const [openRequest, setOpenRequest] = useState(0)
  const [focusName, setFocusName] = useState(false)
  const [confirmingOff, setConfirmingOff] = useState(false)
  const { chat } = input

  const onOpenChange = (open: boolean): void => {
    if (open) return
    setView('model')
    setFocusName(false)
    setConfirmingOff(false)
  }
  const openSeatEditor = (participantId: string): void => {
    input.onSelectParticipant(participantId)
    setView('model')
    setConfirmingOff(false)
    setFocusName(true)
    setOpenRequest((value) => value + 1)
  }

  const isEnsemble = Boolean(chat && chat.chatKind === 'ensemble' && chat.ensemble)
  if (!chat || !isEnsemble) {
    return {
      stripContent: null,
      bodyOverride: null,
      footerContent:
        chat && input.modeAvailable ? (
          <EnsembleSoloRosterFooter
            disabled={input.modeChangeDisabled}
            onStart={(mode) => input.onSetCollaboration(true, mode)}
          />
        ) : null,
      openRequest,
      onOpenChange,
      openSeatEditor
    }
  }

  const participants = sortedRoster(chat, input.participantProjection)
  const editor = createEnsembleRosterEditor({
    chat,
    participants,
    selectedParticipantId: input.selectedParticipantId,
    onSelectParticipant: input.onSelectParticipant,
    onChatChange: input.onChatChange,
    onPatchParticipant: input.onPatchParticipant,
    onLiveRosterMutation: input.onLiveRosterMutation,
    onCollapseToSolo: input.onCollapseToSolo
  }) as EnsembleRosterEditor
  const selected = participants.find(
    (participant) => participant.id === input.selectedParticipantId
  )
  const effectiveView: EnsembleRosterPickerView = view === 'details' && !selected ? 'model' : view
  const providerConnected =
    resolveEnsembleAddProviderGroups(input.providerGroups, false, false).length > 0

  const addSeat = (): void => {
    const draft = createEnsembleQuickAddDraft(
      selected || participants[participants.length - 1],
      participants,
      chat.ensemble?.bossmanAutoApprovals,
      input.providerGroups
    )
    if (!draft) return
    if (editor.addParticipant(draft)) {
      setView('model')
      setFocusName(false)
    }
  }

  const stripContent = (
    <EnsembleRosterStrip
      participants={participants}
      selectedParticipantId={input.selectedParticipantId}
      onSelectParticipant={(participantId) => {
        setFocusName(false)
        input.onSelectParticipant(participantId)
      }}
      mode={editor.isTeam ? 'team' : 'panel'}
      modeAvailable={input.modeAvailable}
      modeChangeDisabled={input.modeChangeDisabled}
      onSetMode={(mode) => input.onSetCollaboration(true, mode)}
      confirmingOff={confirmingOff}
      onRequestOff={() => setConfirmingOff(true)}
      onConfirmOff={() => {
        setConfirmingOff(false)
        input.onSetCollaboration(false)
      }}
      onCancelOff={() => setConfirmingOff(false)}
      canAdd={editor.canAddParticipant && providerConnected}
      addTitle={
        editor.canAddParticipant && !providerConnected
          ? 'Connect a provider before adding a participant.'
          : editor.addTitle
      }
      onAdd={addSeat}
      removeControl={editor.removeControl(input.selectedParticipantId)}
      onRemove={() => {
        if (input.selectedParticipantId) editor.removeParticipant(input.selectedParticipantId)
      }}
      nameLocked={!editor.canEditLiveParticipants}
      onPatchSelected={(patch) => {
        if (input.selectedParticipantId)
          editor.updateParticipant(input.selectedParticipantId, patch)
      }}
      autoFocusName={focusName}
      view={effectiveView}
      onViewChange={(next) => {
        setConfirmingOff(false)
        setView(next)
      }}
    />
  )

  let bodyOverride: ReactNode | null = null
  if (effectiveView === 'details' && selected) {
    const captainIds = editor.configuredAuthority.captainParticipantIds
    const isBossman =
      selected.stageRole !== 'background' &&
      editor.configuredAuthority.bossmanParticipantId === selected.id
    bodyOverride = (
      <div className="ensemble-roster-details-view">
        <RosterViewHeader
          title={`Seat details · ${selected.role || getProviderName(selected.provider)}`}
          onBack={() => setView('model')}
        />
        <EnsembleSeatSettingsPanel
          peerOnly={editor.isTeam}
          participant={selected}
          mentionParticipants={participants}
          isBossman={isBossman}
          isSecondInCommand={
            selected.stageRole !== 'background' &&
            editor.captainParticipantIdSet.has(selected.id) &&
            !isBossman
          }
          captainAssignmentDisabled={
            !editor.captainParticipantIdSet.has(selected.id) &&
            captainIds.length >= MAX_ENSEMBLE_CAPTAINS
          }
          hasLeadership={editor.hasLeadership}
          autoApprovalsEnabled={chat.ensemble?.bossmanAutoApprovals?.enabled === true}
          onPatch={(patch) => editor.updateParticipant(selected.id, patch)}
          onSetAuthority={editor.setParticipantAuthority}
          onToggleBossmanAutoApprovals={editor.setBossmanAutoApprovals}
          locked={!editor.canEditLiveParticipants}
        />
      </div>
    )
  } else if (effectiveView === 'presets' && chat.ensemble) {
    bodyOverride = (
      <EnsembleRosterPresetsView
        ensemble={chat.ensemble}
        disabled={editor.isRoundRunning}
        onApplyPreset={input.onApplyPreset}
        onBack={() => setView('model')}
      />
    )
  }

  return {
    stripContent,
    bodyOverride,
    footerContent: null,
    openRequest,
    onOpenChange,
    openSeatEditor
  }
}
