import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type DragEvent as ReactDragEvent,
  type JSX
} from 'react'
import { createPortal } from 'react-dom'
import type {
  AgenticServicesSettings,
  ComposerStyle,
  EnsembleParticipant,
  ProviderId
} from '../../../main/store/types'
import { isLiveSelectableProvider, isRetiredProvider } from '../../../shared/retiredProviders'
import {
  MAX_ENSEMBLE_CAPTAINS,
  normalizeEnsembleAuthority
} from '../../../shared/ensembleAuthority'
import {
  clonePermissionOverrides,
  createEmptyEnsembleRosterPreset,
  defaultParticipantForProvider,
  deleteEnsembleRosterPreset,
  duplicateEnsembleRosterPreset,
  getEnsembleRosterPreset,
  importEnsembleRosterPresetsFromJson,
  listEnsembleRosterPresets,
  materializeParticipantsFromPresetWithBossman,
  previewEnsembleRosterPresetsFromJson,
  serializeEnsembleRosterPresetsForExport,
  snapshotParticipantsForPreset,
  subscribeEnsembleRosterPresets,
  upsertEnsembleRosterPreset,
  MAX_ROSTER_PRESET_PARTICIPANTS,
  MIN_ROSTER_PRESET_PARTICIPANTS,
  type EnsembleRosterPreset
} from '../lib/ensembleRosterPresets'
import {
  ENSEMBLE_ROLE_PRESETS,
  resolveRolePresetId,
  roleLabelForPresetId
} from '../lib/ensembleRolePresets'
import { getProviderLabel } from '../lib/providerLabels'
import {
  buildParallelImplementationRoster,
  parallelRosterProvider,
  PARALLEL_ROSTER_NAME
} from '../lib/parallelImplementationRoster'
import {
  ENSEMBLE_STAGE_ROLE_HINT,
  ENSEMBLE_STAGE_ROLE_OPTIONS,
  normalizeEnsembleStageRole
} from '../lib/ensembleStageRoles'
import {
  ParticipantPickerCluster,
  buildParticipantPickerProviderGroups
} from './ParticipantPickerCluster'
import type { ConfiguredProviderSnapshot } from '../hooks/useConfiguredProviderSnapshot'
import { PooledAgentIcon } from './icons/PooledAgentIcon'
import { EnsembleBriefEditor } from './EnsembleBriefEditor'
import {
  applyPooledAgentToParticipant,
  createPooledAgentFromParticipant,
  hydrateParticipantsWithPooledAgentIdentity,
  listPooledAgents,
  pooledAgentIdentitySnapshot,
  pooledAgentToParticipantSnapshot,
  POOLED_AGENT_DRAG_MIME,
  ROSTER_PARTICIPANT_DRAG_MIME,
  subscribeEnsembleAgentPool,
  type PooledAgent
} from '../lib/ensembleAgentPool'

/** The right-pane working copy: preset metadata + a live participant list
 * (materialized once on selection so the rows carry stable ids for React keys
 * and feed the per-participant pickers). Persisted back as snapshots on
 * change. */
type RosterEditing = {
  meta: Omit<EnsembleRosterPreset, 'participants'>
  participants: EnsembleParticipant[]
  bossmanParticipantId?: string
  captainParticipantIds: string[]
  secondInCommandParticipantId?: string
}

function rosterAuthorityFields(
  participants: EnsembleParticipant[],
  bossmanParticipantId?: string,
  captainParticipantIds?: string[],
  secondInCommandParticipantId?: string
): Pick<
  RosterEditing,
  'bossmanParticipantId' | 'captainParticipantIds' | 'secondInCommandParticipantId'
> {
  const authority = normalizeEnsembleAuthority({
    participants,
    bossmanParticipantId,
    captainParticipantIds,
    secondInCommandParticipantId
  })
  return {
    bossmanParticipantId: authority.bossmanParticipantId,
    captainParticipantIds: authority.captainParticipantIds,
    secondInCommandParticipantId: authority.secondInCommandParticipantId
  }
}

interface RosterSettingsPanelProps {
  composerStyle?: ComposerStyle
  agenticServices?: AgenticServicesSettings
  grokAvailable?: boolean
  cursorAvailable?: boolean
  configuredProviderSnapshot?: ConfiguredProviderSnapshot
  pendingFallbackProvider?: ProviderId
}

function uniqueNewName(existing: EnsembleRosterPreset[], base = 'New roster'): string {
  const names = new Set(existing.map((preset) => preset.name))
  if (!names.has(base)) return base
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base} ${n}`
    if (!names.has(candidate)) return candidate
  }
  return `${base} ${names.size + 1}`
}

/**
 * The editor's left-list order: stable creation-order (newest first) so editing
 * a preset doesn't make its row jump under the cursor. `listEnsembleRosterPresets`
 * sorts by `updatedAt` (which the composer picker wants — most-recently-used
 * first — but the editor list does not).
 */
function loadPresets(): EnsembleRosterPreset[] {
  return [...listEnsembleRosterPresets()].sort((a, b) => b.createdAt - a.createdAt)
}

function formatTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })
  } catch {
    return ''
  }
}

function rosterExportFileName(): string {
  const day = new Date().toISOString().slice(0, 10)
  return `taskwraith-roster-presets-${day}.json`
}

export function rosterProviderAvailability(
  provider: ProviderId,
  configuredProviderSnapshot: ConfiguredProviderSnapshot | undefined
): 'available' | 'setup-required' | 'retired' {
  if (isRetiredProvider(provider)) return 'retired'
  if (isLiveSelectableProvider(provider)) return 'available'
  // AntiGravity is intentionally conditional rather than statically live. The
  // main-owned configured snapshot already applies its consent/credential
  // wall, so a present id is authoritative. While discovery is pending, retain
  // the editable row instead of inventing a "security unavailable" verdict.
  if (
    !configuredProviderSnapshot?.ready ||
    configuredProviderSnapshot.providerIds.includes(provider)
  ) {
    return 'available'
  }
  return 'setup-required'
}

export interface RosterTransferPickerState {
  mode: 'import' | 'export'
  presets: EnsembleRosterPreset[]
  selectedIndexes: number[]
  fileName?: string
  skippedCount: number
}

export interface RosterTransferPickerProps extends RosterTransferPickerState {
  onToggle: (index: number) => void
  onSelectAll: () => void
  onClearAll: () => void
  onCancel: () => void
  onConfirm: () => void
}

/** Shared multi-select surface for roster imports and exports. */
export function RosterTransferPicker({
  mode,
  presets,
  selectedIndexes,
  fileName,
  skippedCount,
  onToggle,
  onSelectAll,
  onClearAll,
  onCancel,
  onConfirm
}: RosterTransferPickerProps): JSX.Element {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const titleId = useId()
  const copyId = useId()
  const selected = new Set(selectedIndexes)
  const actionLabel = mode === 'import' ? 'Import' : 'Export'

  useEffect(() => {
    if (typeof document === 'undefined') return
    const previousFocus = document.activeElement as HTMLElement | null
    const timer = window.setTimeout(() => {
      dialogRef.current?.querySelector<HTMLElement>('input[type="checkbox"]')?.focus()
    }, 0)
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCancel()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', handleKey)
      try {
        previousFocus?.focus()
      } catch {
        // The trigger may have been removed while the picker was open.
      }
    }
  }, [onCancel])

  return (
    <div
      className="ensemble-roster-preset-dialog-backdrop settings-roster-transfer-picker-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <div
        ref={dialogRef}
        className="ensemble-roster-preset-dialog settings-roster-transfer-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={copyId}
      >
        <div className="ensemble-roster-preset-dialog-header settings-roster-transfer-picker-header">
          <div>
            <h2 id={titleId}>Choose rosters to {mode}</h2>
            <p id={copyId}>
              {mode === 'import' && fileName
                ? `${fileName} contains ${presets.length} valid roster preset${presets.length === 1 ? '' : 's'}. `
                : `${presets.length} saved roster preset${presets.length === 1 ? '' : 's'} available. `}
              Click a roster to add or remove it from this {mode}.
            </p>
          </div>
          <button
            type="button"
            className="ensemble-roster-preset-dialog-close"
            onClick={onCancel}
            aria-label={`Close ${mode} roster picker`}
          >
            ×
          </button>
        </div>

        <div className="settings-roster-transfer-picker-toolbar">
          <span>{selected.size} of {presets.length} selected</span>
          <div>
            <button type="button" onClick={onSelectAll} disabled={selected.size === presets.length}>
              Select all
            </button>
            <button type="button" onClick={onClearAll} disabled={selected.size === 0}>
              Clear all
            </button>
          </div>
        </div>

        <div
          className="settings-roster-transfer-picker-list"
          role="group"
          aria-label={`Roster presets to ${mode}`}
        >
          {presets.map((preset, index) => {
            const isSelected = selected.has(index)
            return (
              <label
                key={`${preset.id}:${index}`}
                className={`settings-roster-transfer-picker-option${isSelected ? ' is-selected' : ''}`}
              >
                <input
                  className="settings-roster-transfer-picker-checkbox"
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => onToggle(index)}
                />
                <span className="settings-roster-transfer-picker-check" aria-hidden>
                  {isSelected ? '✓' : ''}
                </span>
                <span className="settings-roster-transfer-picker-option-copy">
                  <strong>{preset.name}</strong>
                  <span>
                    {preset.participants.length} participant
                    {preset.participants.length === 1 ? '' : 's'} · Updated{' '}
                    {formatTimestamp(preset.updatedAt)}
                  </span>
                </span>
              </label>
            )
          })}
        </div>

        {mode === 'import' && skippedCount > 0 && (
          <p className="settings-roster-transfer-picker-note">
            {skippedCount} invalid item{skippedCount === 1 ? '' : 's'} will be skipped.
          </p>
        )}

        <div className="settings-roster-transfer-picker-actions">
          <button
            type="button"
            className="ensemble-roster-preset-dialog-button"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="ensemble-roster-preset-dialog-button ensemble-roster-preset-dialog-button-primary"
            onClick={onConfirm}
            disabled={selected.size === 0}
          >
            {actionLabel} {selected.size}
          </button>
        </div>
      </div>
    </div>
  )
}

function freshWorkingId(existing: EnsembleParticipant[]): string {
  const ids = new Set(existing.map((participant) => participant.id))
  let candidate = `ensemble-participant-${existing.length + 1}`
  while (ids.has(candidate)) {
    candidate = `ensemble-participant-${Math.random().toString(36).slice(2, 9)}`
  }
  return candidate
}

// ── Per-participant row ─────────────────────────────────────────────────────
export interface RosterParticipantRowProps {
  participant: EnsembleParticipant
  configuredProviderSnapshot?: ConfiguredProviderSnapshot
  mentionParticipants: EnsembleParticipant[]
  index: number
  total: number
  canRemove: boolean
  composerStyle: ComposerStyle
  agenticServices?: AgenticServicesSettings
  grokAvailable: boolean
  cursorAvailable: boolean
  showApplyToAll: boolean
  isBossman: boolean
  isSecondInCommand: boolean
  captainAssignmentDisabled: boolean
  onMove: (id: string, direction: -1 | 1) => void
  onRemove: (id: string) => void
  onSetBossman: (id: string | undefined) => void
  onSetSecondInCommand: (id: string, enabled: boolean) => void
  onPatch: (id: string, patch: Partial<EnsembleParticipant>, persist?: boolean) => void
  onFlush: () => void
  onApplyPermissionsToAll: (source: EnsembleParticipant) => void
  onSaveToPool: (id: string) => void
}

export function RosterParticipantRow({
  participant,
  configuredProviderSnapshot,
  mentionParticipants,
  index,
  total,
  canRemove,
  composerStyle,
  agenticServices,
  grokAvailable,
  cursorAvailable,
  showApplyToAll,
  isBossman,
  isSecondInCommand,
  captainAssignmentDisabled,
  onMove,
  onRemove,
  onSetBossman,
  onSetSecondInCommand,
  onPatch,
  onFlush,
  onApplyPermissionsToAll,
  onSaveToPool
}: RosterParticipantRowProps): JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const contentId = useId()
  const availability = rosterProviderAvailability(
    participant.provider,
    configuredProviderSnapshot
  )
  const unavailable = availability !== 'available'
  const retired = availability === 'retired'
  const unavailableLabel = retired ? 'Retired' : 'Setup required'
  const rolePresetId = resolveRolePresetId(participant.role)
  const isLinkedToPool = Boolean(participant.pooledAgentId)

  const rail = (
    <div className="settings-roster-participant-rail">
      <span
        className="settings-roster-grip"
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(ROSTER_PARTICIPANT_DRAG_MIME, participant.id)
          event.dataTransfer.effectAllowed = 'copy'
        }}
        title="Drag to the agent pool to save"
        aria-hidden
      >
        ⠿
      </span>
      <button
        type="button"
        className="settings-roster-chevron"
        onClick={() => onMove(participant.id, -1)}
        disabled={index === 0}
        aria-label="Move up"
        title="Move up"
      >
        ▲
      </button>
      <span className="settings-roster-participant-order">{index + 1}</span>
      <button
        type="button"
        className="settings-roster-chevron"
        onClick={() => onMove(participant.id, 1)}
        disabled={index === total - 1}
        aria-label="Move down"
        title="Move down"
      >
        ▼
      </button>
    </div>
  )

  const disclosure = (
    <button
      type="button"
      className="settings-roster-participant-disclosure"
      aria-expanded={expanded}
      aria-controls={contentId}
      onClick={() => {
        if (expanded) onFlush()
        setExpanded((current) => !current)
      }}
      title={`${expanded ? 'Collapse' : 'Expand'} ${participant.role || 'participant'} editor`}
    >
      <span className="settings-roster-participant-disclosure-chevron" aria-hidden>
        {expanded ? '▾' : '▸'}
      </span>
      <span className="settings-roster-participant-disclosure-role">
        {participant.role || 'Untitled participant'}
      </span>
      <span className="settings-roster-participant-disclosure-meta">
        {getProviderLabel(participant.provider)}
        {participant.model ? ` · ${participant.model}` : ''}
        {!participant.enabled ? ' · Disabled' : ''}
        {unavailable
          ? ` · ${unavailableLabel}`
          : isBossman
            ? ' · Boss'
            : isSecondInCommand
              ? ' · Captain'
              : ''}
      </span>
    </button>
  )

  if (unavailable) {
    return (
      <li
        className={`settings-roster-participant is-unavailable${retired ? ' is-retired' : ''}${expanded ? '' : ' is-collapsed'}`}
      >
        {rail}
        <div className="settings-roster-participant-body">
          {disclosure}
          <div id={contentId} className="settings-roster-participant-content" hidden={!expanded}>
            <div className="settings-roster-participant-top">
              <span className="settings-roster-participant-provider">
                {getProviderLabel(participant.provider)}
              </span>
              <span
                className="settings-roster-unavailable-badge"
                title={
                  retired
                    ? 'This provider is retired. Remove this participant to replace it.'
                    : `${getProviderLabel(participant.provider)} needs its approved provider setup before it can start new runs. This saved participant remains available for configuration and history.`
                }
              >
                {retired ? 'retired' : 'setup required'}
              </span>
              <button
                type="button"
                className="settings-roster-remove"
                onClick={() => onRemove(participant.id)}
                disabled={!canRemove}
                title={
                  canRemove
                    ? 'Remove participant'
                    : isBossman
                      ? 'Assign another Boss before removing this participant'
                      : 'Keep at least one participant'
                }
                aria-label="Remove participant"
                style={{ marginLeft: 'auto' }}
              >
                ✕
              </button>
            </div>
            <p className="settings-roster-unavailable-note">
              {retired ? (
                <>
                  {participant.role || 'Untitled'} — retired providers can&apos;t run. Remove this
                  row to replace it with a live provider.
                </>
              ) : (
                <>
                  {participant.role || 'Untitled'} — {getProviderLabel(participant.provider)} needs
                  its consent or credential setup before new runs. This saved row is retained
                  without changing the provider roster.
                </>
              )}
            </p>
          </div>
        </div>
      </li>
    )
  }

  return (
    <li
      className={`settings-roster-participant${participant.enabled ? '' : ' is-disabled'}${expanded ? '' : ' is-collapsed'}`}
    >
      {rail}
      <div className="settings-roster-participant-body">
        {disclosure}
        <div id={contentId} className="settings-roster-participant-content" hidden={!expanded}>
        {/* Row 1 — row-level actions (kept off the picker row so the model name
            below has full width and never clips off the window edge). */}
        <div className="settings-roster-participant-actions">
          <label className="settings-roster-enable">
            <input
              type="checkbox"
              checked={participant.enabled}
              onChange={(event) => onPatch(participant.id, { enabled: event.target.checked })}
            />
            <span>Enabled</span>
          </label>
          <button
            type="button"
            className={`settings-roster-bossman${isBossman ? ' is-active' : ''}`}
            onClick={() => onSetBossman(participant.id)}
            title={isBossman ? 'Every panel keeps exactly one Boss' : 'Set as Boss'}
            aria-pressed={isBossman}
            disabled={isBossman}
          >
            Boss
          </button>
          <button
            type="button"
            className={`settings-roster-bossman${isSecondInCommand ? ' is-active' : ''}`}
            onClick={() => onSetSecondInCommand(participant.id, !isSecondInCommand)}
            title={
              isSecondInCommand
                ? 'Clear Captain'
                : captainAssignmentDisabled
                  ? `This panel already has ${MAX_ENSEMBLE_CAPTAINS} Captains`
                  : 'Set as Captain'
            }
            aria-pressed={isSecondInCommand}
            disabled={isBossman || captainAssignmentDisabled}
          >
            Captain
          </button>
          <button
            type="button"
            className="settings-roster-save-changes"
            onClick={onFlush}
            title="Save this participant's current role and brief to the roster preset"
          >
            Save changes
          </button>
          <button
            type="button"
            className={`settings-roster-save-pool${isLinkedToPool ? ' is-linked' : ''}`}
            onClick={() => onSaveToPool(participant.id)}
            title={
              isLinkedToPool
                ? 'Linked to a pool agent — save again to create a new one'
                : 'Save this participant to the agent pool for reuse'
            }
            aria-label="Save to agent pool"
          >
            {isLinkedToPool ? '★ Pooled' : '☆ Save to pool'}
          </button>
          <button
            type="button"
            className="settings-roster-remove"
            onClick={() => onRemove(participant.id)}
            disabled={!canRemove}
            title={
              canRemove
                ? 'Remove participant'
                : isBossman
                  ? 'Assign another Boss before removing this participant'
                  : 'Keep at least one participant'
            }
            aria-label="Remove participant"
          >
            ✕
          </button>
        </div>

        {/* Row 2 — provider / model / permissions pickers (full width). */}
        <div className="settings-roster-participant-top">
          <ParticipantPickerCluster
            participant={participant}
            configuredProviderSnapshot={configuredProviderSnapshot}
            composerStyle={composerStyle}
            agenticServices={agenticServices}
            grokAvailable={grokAvailable}
            cursorAvailable={cursorAvailable}
            showApplyToAll={showApplyToAll}
            onPatch={(patch) => onPatch(participant.id, patch)}
            onApplyPermissionsToAll={onApplyPermissionsToAll}
          />
        </div>

        <div className="settings-roster-field settings-roster-field-role">
          <span className="settings-roster-field-label">Role / nickname</span>
          <div className="settings-roster-role-controls">
            <input
              type="text"
              className="settings-roster-input"
              value={participant.role}
              placeholder="Role / nickname"
              onChange={(event) => onPatch(participant.id, { role: event.target.value }, false)}
              onBlur={onFlush}
            />
            <select
              className="settings-roster-select settings-roster-role-preset"
              value={rolePresetId === 'custom' ? '' : rolePresetId}
              aria-label="Fill role from a preset"
              onChange={(event) => {
                const label = roleLabelForPresetId(event.target.value)
                if (label) onPatch(participant.id, { role: label })
              }}
            >
              <option value="">Preset…</option>
              {ENSEMBLE_ROLE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id} title={preset.description}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="settings-roster-field" title={ENSEMBLE_STAGE_ROLE_HINT}>
          <span className="settings-roster-field-label">Stage</span>
          <select
            className="settings-roster-select"
            value={participant.stageRole || ''}
            aria-label="Staged fan-out stage"
            onChange={(event) =>
              onPatch(participant.id, { stageRole: normalizeEnsembleStageRole(event.target.value) })
            }
          >
            <option value="">Any (by permissions)</option>
            {ENSEMBLE_STAGE_ROLE_OPTIONS.map((option) => (
              <option
                key={option.id}
                value={option.id}
                title={option.description}
                disabled={isBossman && option.id === 'background'}
              >
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <EnsembleBriefEditor
          label="Brief / goal"
          value={participant.instructions}
          participants={mentionParticipants}
          rows={4}
          editorClassName="settings-roster-field settings-roster-brief-editor"
          labelClassName="settings-roster-field-label"
          textareaClassName="settings-roster-textarea"
          syncEpoch={`${participant.id}:${mentionParticipants.length}`}
          placeholder="What should this participant focus on each turn?"
          commitLabel="Save"
          commitTitle="Save this participant's role and brief to the roster preset"
          onCommit={onFlush}
          onChange={(value) => onPatch(participant.id, { instructions: value }, false)}
          onBlur={onFlush}
        />
        </div>
      </div>
    </li>
  )
}

/**
 * Settings → Roster. The expansive home for ensemble roster presets: create /
 * duplicate / rename / delete on the left, and a per-participant editor on the
 * right. The composer's compact `EnsembleRosterPresetPicker` stays unchanged;
 * both read the same renderer-local store and stay in sync via
 * `subscribeEnsembleRosterPresets`.
 */
export function RosterSettingsPanel({
  composerStyle = 'default',
  agenticServices,
  grokAvailable = false,
  cursorAvailable = false,
  configuredProviderSnapshot = { ready: false, providerIds: [] },
  pendingFallbackProvider = 'codex'
}: RosterSettingsPanelProps): JSX.Element {
  const [presets, setPresets] = useState<EnsembleRosterPreset[]>(() => loadPresets())
  const [selectedId, setSelectedId] = useState<string | null>(() => loadPresets()[0]?.id ?? null)
  const [editing, setEditing] = useState<RosterEditing | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [maxDraft, setMaxDraft] = useState('')
  const [transferStatus, setTransferStatus] = useState('')
  const [transferPicker, setTransferPicker] = useState<RosterTransferPickerState | null>(null)
  const nameInputRef = useRef<HTMLInputElement | null>(null)
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const newParticipantProviderGroups = useMemo(
    () =>
      buildParticipantPickerProviderGroups(
        grokAvailable,
        cursorAvailable,
        configuredProviderSnapshot,
        pendingFallbackProvider
      ),
    [
      configuredProviderSnapshot,
      cursorAvailable,
      grokAvailable,
      pendingFallbackProvider
    ]
  )

  // Always-latest editing snapshot for the flush-on-switch safety net below.
  // Kept in sync during render AND synchronously inside commit/patch so a
  // batched handler (or a blur→switch sequence) never reads a stale copy.
  const editingRef = useRef<RosterEditing | null>(null)
  editingRef.current = editing
  // True when there are unblurred text edits not yet persisted; the
  // switch-cleanup only flushes when this is set, avoiding double-writes.
  const dirtyRef = useRef(false)

  const writePreset = useCallback((next: RosterEditing): void => {
    try {
      upsertEnsembleRosterPreset({
        ...next.meta,
        participants: snapshotParticipantsForPreset(
          next.participants,
          next.bossmanParticipantId,
          next.captainParticipantIds,
          next.secondInCommandParticipantId
        )
      })
    } catch {
      // floor/name guards keep this valid; defensive
    }
  }, [])

  const commit = useCallback(
    (next: RosterEditing): void => {
      const stamped: RosterEditing = { ...next, meta: { ...next.meta, updatedAt: Date.now() } }
      editingRef.current = stamped
      dirtyRef.current = false
      setEditing(stamped)
      writePreset(stamped)
    },
    [writePreset]
  )

  // Live refresh of the LIST only — never re-materializes the open editor.
  useEffect(() => {
    const refresh = (): void => setPresets(loadPresets())
    return subscribeEnsembleRosterPresets(refresh)
  }, [])

  useEffect(() => {
    if (selectedId && presets.some((preset) => preset.id === selectedId)) return
    setSelectedId(presets[0]?.id ?? null)
  }, [presets, selectedId])

  // Materialize the selected preset into the working copy ONCE per selection;
  // flush unblurred text edits of the outgoing preset on switch.
  useEffect(() => {
    if (!selectedId) {
      setEditing(null)
      return
    }
    const preset = getEnsembleRosterPreset(selectedId)
    if (!preset) {
      setEditing(null)
      return
    }
    const { participants, ...meta } = preset
    const materialized = materializeParticipantsFromPresetWithBossman(participants)
    const hydratedParticipants = hydrateParticipantsWithPooledAgentIdentity(
      materialized.participants
    )
    const loaded: RosterEditing = {
      meta,
      participants: hydratedParticipants,
      bossmanParticipantId: materialized.bossmanParticipantId,
      captainParticipantIds: materialized.captainParticipantIds,
      secondInCommandParticipantId: materialized.secondInCommandParticipantId
    }
    editingRef.current = loaded
    dirtyRef.current = false
    setEditing(loaded)
    setNameDraft(meta.name)
    return () => {
      // Flush ONLY genuinely-unpersisted text edits, and never resurrect a
      // preset deleted while open — getEnsembleRosterPreset returning null
      // means it's gone, so skip the write (guards the delete-resurrection bug).
      const pending = editingRef.current
      if (
        dirtyRef.current &&
        pending &&
        pending.meta.id === preset.id &&
        getEnsembleRosterPreset(preset.id)
      ) {
        writePreset(pending)
      }
      dirtyRef.current = false
    }
  }, [selectedId, writePreset])

  const selected = useMemo(
    () => presets.find((preset) => preset.id === selectedId) ?? null,
    [presets, selectedId]
  )

  // Keep the Max-participants field freely typeable: sync the draft from the
  // model on preset switch + when the stored value changes (add bumps it, blur
  // clamps it), but let intermediate keystrokes stay raw until blur.
  useEffect(() => {
    if (editing) setMaxDraft(String(editing.meta.maxParticipants))
  }, [editing?.meta.id, editing?.meta.maxParticipants])

  const handleCreate = useCallback((): void => {
    const created = createEmptyEnsembleRosterPreset(uniqueNewName(loadPresets()))
    setPresets(loadPresets())
    setSelectedId(created.id)
    requestAnimationFrame(() => nameInputRef.current?.select())
  }, [])

  const parallelProvider = parallelRosterProvider(configuredProviderSnapshot, pendingFallbackProvider)
  const handleCreateParallel = (): void => {
    if (!parallelProvider) return
    try {
      const name = uniqueNewName(loadPresets(), PARALLEL_ROSTER_NAME)
      const created = upsertEnsembleRosterPreset(
        buildParallelImplementationRoster(parallelProvider, name)
      )
      setTransferStatus('')
      setPresets(loadPresets())
      setSelectedId(created.id)
      requestAnimationFrame(() => nameInputRef.current?.select())
    } catch (error) {
      setTransferStatus(error instanceof Error ? error.message : 'Could not save the roster.')
    }
  }

  const handleDuplicate = useCallback((): void => {
    if (!selectedId) return
    // Flush unblurred text edits so the copy includes them (duplicate reads
    // from the persisted store).
    if (dirtyRef.current && editingRef.current) commit(editingRef.current)
    const copy = duplicateEnsembleRosterPreset(selectedId)
    setPresets(loadPresets())
    if (copy) setSelectedId(copy.id)
  }, [selectedId, commit])

  const handleDelete = useCallback((preset: EnsembleRosterPreset): void => {
    const ok = window.confirm(`Delete the "${preset.name}" roster preset? This can't be undone.`)
    if (!ok) return
    deleteEnsembleRosterPreset(preset.id)
    setPresets(loadPresets())
  }, [])

  const handleExport = useCallback((): void => {
    if (dirtyRef.current && editingRef.current) commit(editingRef.current)
    const currentPresets = loadPresets()
    if (currentPresets.length === 0) {
      setTransferStatus('No roster presets to export.')
      return
    }
    setTransferStatus('')
    setTransferPicker({
      mode: 'export',
      presets: currentPresets,
      selectedIndexes: currentPresets.map((_, index) => index),
      skippedCount: 0
    })
  }, [commit])

  const handleImportFile = useCallback(
    async (event: ReactChangeEvent<HTMLInputElement>): Promise<void> => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (!file) return
      if (dirtyRef.current && editingRef.current) commit(editingRef.current)
      try {
        const preview = previewEnsembleRosterPresetsFromJson(await file.text())
        setTransferStatus('')
        setTransferPicker({
          mode: 'import',
          presets: preview.presets,
          selectedIndexes: preview.presets.map((_, index) => index),
          fileName: file.name,
          skippedCount: preview.skippedCount
        })
      } catch (error) {
        setTransferPicker(null)
        setTransferStatus(
          error instanceof Error ? error.message : 'Could not import roster presets.'
        )
      }
    },
    [commit]
  )

  const handleToggleTransferPreset = useCallback((index: number): void => {
    setTransferPicker((current) => {
      if (!current) return current
      const isSelected = current.selectedIndexes.includes(index)
      return {
        ...current,
        selectedIndexes: isSelected
          ? current.selectedIndexes.filter((selectedIndex) => selectedIndex !== index)
          : [...current.selectedIndexes, index]
      }
    })
  }, [])

  const handleSelectAllTransferPresets = useCallback((): void => {
    setTransferPicker((current) =>
      current
        ? { ...current, selectedIndexes: current.presets.map((_, index) => index) }
        : current
    )
  }, [])

  const handleClearAllTransferPresets = useCallback((): void => {
    setTransferPicker((current) => (current ? { ...current, selectedIndexes: [] } : current))
  }, [])

  const handleCancelTransfer = useCallback((): void => setTransferPicker(null), [])

  const handleConfirmTransfer = useCallback((): void => {
    if (!transferPicker) return
    const selectedIndexes = new Set(transferPicker.selectedIndexes)
    const selectedPresets = transferPicker.presets.filter((_, index) => selectedIndexes.has(index))
    if (selectedPresets.length === 0) return

    try {
      if (transferPicker.mode === 'export') {
        const blob = new Blob([serializeEnsembleRosterPresetsForExport(selectedPresets)], {
          type: 'application/json'
        })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = rosterExportFileName()
        document.body.appendChild(link)
        link.click()
        link.remove()
        URL.revokeObjectURL(url)
        setTransferStatus(
          `Exported ${selectedPresets.length} roster preset${selectedPresets.length === 1 ? '' : 's'}.`
        )
      } else {
        const result = importEnsembleRosterPresetsFromJson(JSON.stringify(selectedPresets))
        const nextPresets = loadPresets()
        setPresets(nextPresets)
        setSelectedId(result.presets[0]?.id ?? nextPresets[0]?.id ?? null)
        setTransferStatus(
          `Imported ${result.importedCount} roster preset${
            result.importedCount === 1 ? '' : 's'
          }${transferPicker.skippedCount > 0 ? `; skipped ${transferPicker.skippedCount} invalid item${transferPicker.skippedCount === 1 ? '' : 's'}` : ''}.`
        )
      }
    } catch (error) {
      setTransferStatus(
        error instanceof Error
          ? error.message
          : `Could not ${transferPicker.mode} roster presets.`
      )
    } finally {
      setTransferPicker(null)
    }
  }, [transferPicker])

  const commitName = useCallback((): void => {
    if (!editing) return
    const trimmed = nameDraft.trim()
    if (!trimmed || trimmed === editing.meta.name) {
      setNameDraft(editing.meta.name)
      return
    }
    commit({ ...editing, meta: { ...editing.meta, name: trimmed } })
  }, [editing, nameDraft, commit])

  // ── participant mutators (read latest via editingRef to avoid stale closures)
  const patchParticipant = useCallback(
    (id: string, patch: Partial<EnsembleParticipant>, doPersist = true): void => {
      const current = editingRef.current
      if (!current) return
      if (current.bossmanParticipantId === id && patch.stageRole === 'background') return
      const participants = current.participants.map((participant) =>
        participant.id === id ? { ...participant, ...patch } : participant
      )
      const next = {
        ...current,
        participants,
        ...rosterAuthorityFields(
          participants,
          current.bossmanParticipantId,
          current.captainParticipantIds,
          current.secondInCommandParticipantId
        )
      }
      if (doPersist) {
        commit(next)
      } else {
        editingRef.current = next
        dirtyRef.current = true
        setEditing(next)
      }
    },
    [commit]
  )

  const flushText = useCallback((): void => {
    if (dirtyRef.current && editingRef.current) commit(editingRef.current)
  }, [commit])

  const moveParticipant = useCallback(
    (id: string, direction: -1 | 1): void => {
      const current = editingRef.current
      if (!current) return
      const ordered = [...current.participants].sort((a, b) => a.order - b.order)
      const idx = ordered.findIndex((participant) => participant.id === id)
      const target = idx + direction
      if (idx < 0 || target < 0 || target >= ordered.length) return
      ;[ordered[idx], ordered[target]] = [ordered[target], ordered[idx]]
      const participants = ordered.map((participant, i) => ({ ...participant, order: i + 1 }))
      commit({
        ...current,
        participants,
        ...rosterAuthorityFields(
          participants,
          current.bossmanParticipantId,
          current.captainParticipantIds,
          current.secondInCommandParticipantId
        )
      })
    },
    [commit]
  )

  const addParticipant = useCallback((): void => {
    const current = editingRef.current
    if (!current || current.participants.length >= MAX_ROSTER_PRESET_PARTICIPANTS) return
    const provider = newParticipantProviderGroups[0]?.provider
    if (!provider) return
    const id = freshWorkingId(current.participants)
    const participant = defaultParticipantForProvider(provider, id, current.participants.length + 1)
    const participants = [...current.participants, participant]
    // Keep the cap >= the roster size (mirrors applyEnsembleRosterPreset).
    const maxParticipants = Math.max(current.meta.maxParticipants, participants.length)
    commit({ ...current, meta: { ...current.meta, maxParticipants }, participants })
  }, [commit, newParticipantProviderGroups])

  // ── Agent Pool wiring ─────────────────────────────────────────────────────
  // Live pool list for the "+ Add from pool" picker. Subscribes to the same
  // same-window fan-out the band uses so a save/edit/delete reflects instantly.
  const [poolAgents, setPoolAgents] = useState<PooledAgent[]>(() => listPooledAgents())
  const [poolPickerOpen, setPoolPickerOpen] = useState(false)
  useEffect(() => {
    const refresh = (): void => {
      setPoolAgents(listPooledAgents())
      // Reconcile the OPEN editor's linked participants with the pool, so editing
      // a pooled Agent whose linked preset is currently open updates the working
      // copy — otherwise a later commit would persist the stale config and
      // silently clobber the propagation. Non-dirty patch: never re-persists.
      const current = editingRef.current
      if (!current) return
      let changed = false
      const participants = current.participants.map((participant) => {
        const next = applyPooledAgentToParticipant(participant)
        if (next !== participant) changed = true
        return next
      })
      if (changed) {
        const updated = { ...current, participants }
        editingRef.current = updated
        setEditing(updated)
      }
    }
    refresh()
    return subscribeEnsembleAgentPool(refresh)
  }, [])

  // Save a preset participant INTO the pool as a reusable Agent, then LINK the
  // source participant to the new Agent (so future Agent edits propagate back).
  // Reads editingRef.current — never the row's captured `participant` prop — so
  // an unblurred Role/Goal edit is captured, not silently dropped.
  const saveParticipantToPool = useCallback(
    (id: string): void => {
      const current = editingRef.current
      if (!current) return
      const participant = current.participants.find((p) => p.id === id)
      if (!participant) return
      const agent = createPooledAgentFromParticipant(participant)
      // patchParticipant reads editingRef + commits (persist=true), so any other
      // unblurred edit in the working copy is flushed alongside the link.
      patchParticipant(
        id,
        {
          pooledAgentId: agent.agentId,
          pooledAgentIdentity: pooledAgentIdentitySnapshot(agent)
        },
        true
      )
    },
    [patchParticipant]
  )

  // Materialize a pooled Agent into the open preset as a fresh LINKED
  // participant. Routes through commit() (the persist=true structural path) and
  // reads editingRef so it composes with any unblurred edit.
  const addPooledAgentToPreset = useCallback(
    (agent: PooledAgent): void => {
      const current = editingRef.current
      if (!current || current.participants.length >= MAX_ROSTER_PRESET_PARTICIPANTS) return
      const snapshot = pooledAgentToParticipantSnapshot(agent, current.participants.length + 1)
      const [materialized] = materializeParticipantsFromPresetWithBossman([snapshot]).participants
      if (!materialized) return
      const participant: EnsembleParticipant = {
        ...materialized,
        id: freshWorkingId(current.participants),
        order: current.participants.length + 1
      }
      const participants = [...current.participants, participant]
      const maxParticipants = Math.max(current.meta.maxParticipants, participants.length)
      commit({ ...current, meta: { ...current.meta, maxParticipants }, participants })
      setPoolPickerOpen(false)
    },
    [commit]
  )

  // pool agent -> participant-list drop (forward direction). At MAX we withhold
  // preventDefault so the browser shows a no-drop cursor — there is no toast
  // system, mirroring how "+ Add participant" simply disables.
  const [isPoolDropTarget, setIsPoolDropTarget] = useState(false)
  const onParticipantsDragOver = useCallback(
    (event: ReactDragEvent<HTMLUListElement>): void => {
      if (!event.dataTransfer.types.includes(POOLED_AGENT_DRAG_MIME)) return
      const current = editingRef.current
      if (!current || current.participants.length >= MAX_ROSTER_PRESET_PARTICIPANTS) {
        event.dataTransfer.dropEffect = 'none'
        return
      }
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setIsPoolDropTarget(true)
    },
    []
  )
  const onParticipantsDrop = useCallback(
    (event: ReactDragEvent<HTMLUListElement>): void => {
      setIsPoolDropTarget(false)
      const agentId = event.dataTransfer.getData(POOLED_AGENT_DRAG_MIME)
      if (!agentId) return
      event.preventDefault()
      const agent = listPooledAgents().find((candidate) => candidate.agentId === agentId)
      if (agent) addPooledAgentToPreset(agent)
    },
    [addPooledAgentToPreset]
  )

  const setMaxParticipants = useCallback(
    (value: number): void => {
      const current = editingRef.current
      if (!current || !Number.isFinite(value)) return
      const floor = Math.max(MIN_ROSTER_PRESET_PARTICIPANTS, current.participants.length)
      const clamped = Math.max(floor, Math.min(MAX_ROSTER_PRESET_PARTICIPANTS, Math.round(value)))
      commit({ ...current, meta: { ...current.meta, maxParticipants: clamped } })
    },
    [commit]
  )

  const removeParticipant = useCallback(
    (id: string): void => {
      const current = editingRef.current
      if (
        !current ||
        current.participants.length <= MIN_ROSTER_PRESET_PARTICIPANTS ||
        current.bossmanParticipantId === id
      ) {
        return
      }
      const participants = current.participants
        .filter((participant) => participant.id !== id)
        .map((participant, i) => ({ ...participant, order: i + 1 }))
      commit({
        ...current,
        participants,
        ...rosterAuthorityFields(
          participants,
          current.bossmanParticipantId,
          current.captainParticipantIds.filter((participantId) => participantId !== id),
          current.secondInCommandParticipantId
        )
      })
    },
    [commit]
  )

  const setBossmanParticipant = useCallback(
    (id: string | undefined): void => {
      const current = editingRef.current
      if (!current || !id || !current.participants.some((participant) => participant.id === id)) {
        return
      }
      commit({
        ...current,
        ...rosterAuthorityFields(
          current.participants,
          id,
          current.captainParticipantIds.filter((participantId) => participantId !== id),
          current.secondInCommandParticipantId
        )
      })
    },
    [commit]
  )

  const setSecondInCommandParticipant = useCallback(
    (id: string, enabled: boolean): void => {
      const current = editingRef.current
      if (!current) return
      const participant = current.participants.find((candidate) => candidate.id === id)
      if (!participant || id === current.bossmanParticipantId || participant.stageRole === 'background') {
        return
      }
      const captainParticipantIds = enabled
        ? current.captainParticipantIds.includes(id) ||
          current.captainParticipantIds.length >= MAX_ENSEMBLE_CAPTAINS
          ? current.captainParticipantIds
          : [...current.captainParticipantIds, id]
        : current.captainParticipantIds.filter((participantId) => participantId !== id)
      commit({
        ...current,
        ...rosterAuthorityFields(
          current.participants,
          current.bossmanParticipantId,
          captainParticipantIds,
          current.secondInCommandParticipantId
        )
      })
    },
    [commit]
  )

  const applyPermissionsToAll = useCallback(
    (source: EnsembleParticipant): void => {
      const current = editingRef.current
      if (!current) return
      const participants = current.participants.map((participant) =>
        // Don't mutate unavailable participants; otherwise mirror the source's
        // permission preset + grants (deep-cloned so nothing aliases).
        rosterProviderAvailability(participant.provider, configuredProviderSnapshot) !==
        'available'
          ? participant
          : {
              ...participant,
              permissionPresetId: source.permissionPresetId,
              permissionOverrides: clonePermissionOverrides(source.permissionOverrides)
            }
      )
      commit({ ...current, participants })
    },
    [commit, configuredProviderSnapshot]
  )

  const orderedParticipants = useMemo(
    () => (editing ? [...editing.participants].sort((a, b) => a.order - b.order) : []),
    [editing]
  )
  const canRemove = orderedParticipants.length > MIN_ROSTER_PRESET_PARTICIPANTS
  const captainParticipantIdSet = new Set(editing?.captainParticipantIds || [])

  return (
    <div className="settings-roster">
      <div className="settings-roster-header">
        <div className="settings-roster-header-copy">
          <h3 className="settings-roster-title">Roster presets</h3>
          <p className="settings-roster-intro">
            Build and refine reusable ensemble line-ups. Each preset is a saved roster of
            participants — provider, model, reasoning, permissions, role and brief — that you can
            apply to any Panel chat. The composer keeps its compact editor; this is the roomy one.
          </p>
        </div>
        <div className="settings-roster-transfer-actions">
          <button
            type="button"
            className="settings-roster-action"
            onClick={() => importInputRef.current?.click()}
            aria-haspopup="dialog"
            aria-expanded={transferPicker?.mode === 'import'}
          >
            Import JSON
          </button>
          <button
            type="button"
            className="settings-roster-action"
            onClick={handleExport}
            disabled={presets.length === 0}
            aria-haspopup="dialog"
            aria-expanded={transferPicker?.mode === 'export'}
          >
            Export JSON
          </button>
          <input
            ref={importInputRef}
            className="settings-roster-import-input"
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              void handleImportFile(event)
            }}
            aria-label="Import roster preset JSON"
          />
        </div>
      </div>
      {transferStatus && (
        <p className="settings-roster-transfer-status" role="status">
          {transferStatus}
        </p>
      )}

      <div className="settings-roster-body">
        {/* Left: preset list ------------------------------------------------ */}
        <div className="settings-roster-list-pane">
          <div className="settings-roster-list-head">
            <span className="settings-roster-list-label">
              {presets.length} preset{presets.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              className="settings-roster-new"
              onClick={handleCreate}
              title="Create a new roster preset"
            >
              + New
            </button>
          </div>

          {parallelProvider && (
            <button
              type="button"
              className="settings-roster-new"
              onClick={handleCreateParallel}
              title={`Create an editable Panel with five ${getProviderLabel(parallelProvider)} seats`}
            >
              + {PARALLEL_ROSTER_NAME}
            </button>
          )}

          {presets.length === 0 ? (
            <div className="settings-roster-list-empty">No presets yet.</div>
          ) : (
            <ul className="settings-roster-list">
              {presets.map((preset) => (
                <li key={preset.id}>
                  <button
                    type="button"
                    className={`settings-roster-list-row${
                      preset.id === selectedId ? ' is-active' : ''
                    }`}
                    onClick={() => setSelectedId(preset.id)}
                  >
                    <span className="settings-roster-list-row-name">{preset.name}</span>
                    <span className="settings-roster-list-row-count">
                      {preset.participants.length}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Right: selected-preset editor ----------------------------------- */}
        <div className="settings-roster-detail-pane">
          {!editing ? (
            <div className="settings-roster-detail-empty">
              <p>Select a preset to configure it, or create a new one.</p>
              <button type="button" className="settings-roster-new" onClick={handleCreate}>
                + New roster preset
              </button>
            </div>
          ) : (
            <>
              <div className="settings-roster-detail-head">
                <input
                  ref={nameInputRef}
                  className="settings-roster-name-input"
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  onBlur={commitName}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.currentTarget.blur()
                    } else if (event.key === 'Escape') {
                      setNameDraft(editing.meta.name)
                      event.currentTarget.blur()
                    }
                  }}
                  aria-label="Preset name"
                  spellCheck={false}
                />
                <div className="settings-roster-detail-actions">
                  {selected && (
                    <button
                      type="button"
                      className="settings-roster-action"
                      onClick={handleDuplicate}
                    >
                      Duplicate
                    </button>
                  )}
                  {selected && (
                    <button
                      type="button"
                      className="settings-roster-action is-danger"
                      onClick={() => handleDelete(selected)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>

              <div className="settings-roster-detail-meta">
                <span>
                  {editing.participants.length} participant
                  {editing.participants.length === 1 ? '' : 's'}
                </span>
                <span className="settings-roster-meta-dot" aria-hidden>
                  ·
                </span>
                <span>Updated {formatTimestamp(editing.meta.updatedAt)}</span>
              </div>

              <div className="settings-roster-options">
                <label className="settings-roster-option">
                  <span className="settings-roster-field-label">Max participants</span>
                  <input
                    type="number"
                    className="settings-roster-input settings-roster-number"
                    min={Math.max(MIN_ROSTER_PRESET_PARTICIPANTS, editing.participants.length)}
                    max={MAX_ROSTER_PRESET_PARTICIPANTS}
                    value={maxDraft}
                    onChange={(event) => setMaxDraft(event.target.value)}
                    onBlur={() => setMaxParticipants(Number(maxDraft))}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                    }}
                  />
                </label>
              </div>

              <ul
                className={`settings-roster-participants${
                  isPoolDropTarget ? ' is-pool-drop-target' : ''
                }`}
                onDragOver={onParticipantsDragOver}
                onDragLeave={() => setIsPoolDropTarget(false)}
                onDrop={onParticipantsDrop}
              >
                {orderedParticipants.map((participant, index) => (
                  <RosterParticipantRow
                    key={`${editing.meta.id}:${participant.id}`}
                    participant={participant}
                    configuredProviderSnapshot={configuredProviderSnapshot}
                    mentionParticipants={orderedParticipants}
                    index={index}
                    total={orderedParticipants.length}
                    canRemove={canRemove && editing.bossmanParticipantId !== participant.id}
                    composerStyle={composerStyle}
                    agenticServices={agenticServices}
                    grokAvailable={grokAvailable}
                    cursorAvailable={cursorAvailable}
                    showApplyToAll={orderedParticipants.length > 1}
                    isBossman={editing.bossmanParticipantId === participant.id}
                    isSecondInCommand={captainParticipantIdSet.has(participant.id)}
                    captainAssignmentDisabled={
                      !captainParticipantIdSet.has(participant.id) &&
                      editing.captainParticipantIds.length >= MAX_ENSEMBLE_CAPTAINS
                    }
                    onMove={moveParticipant}
                    onRemove={removeParticipant}
                    onSetBossman={setBossmanParticipant}
                    onSetSecondInCommand={setSecondInCommandParticipant}
                    onPatch={patchParticipant}
                    onFlush={flushText}
                    onApplyPermissionsToAll={applyPermissionsToAll}
                    onSaveToPool={saveParticipantToPool}
                  />
                ))}
              </ul>

              <div className="settings-roster-add-row">
                <button
                  type="button"
                  className="settings-roster-add"
                  onClick={addParticipant}
                  disabled={
                    editing.participants.length >= MAX_ROSTER_PRESET_PARTICIPANTS ||
                    newParticipantProviderGroups.length === 0
                  }
                  title={
                    editing.participants.length >= MAX_ROSTER_PRESET_PARTICIPANTS
                      ? `Up to ${MAX_ROSTER_PRESET_PARTICIPANTS} participants`
                      : newParticipantProviderGroups.length === 0
                        ? 'Connect a provider before adding a participant'
                        : 'Add a participant'
                  }
                >
                  + Add participant
                </button>
                <div className="settings-roster-pool-add">
                  <button
                    type="button"
                    className="settings-roster-add settings-roster-add-from-pool"
                    onClick={() => setPoolPickerOpen((open) => !open)}
                    disabled={
                      poolAgents.length === 0 ||
                      editing.participants.length >= MAX_ROSTER_PRESET_PARTICIPANTS
                    }
                    aria-expanded={poolPickerOpen}
                    title={
                      poolAgents.length === 0
                        ? 'Save a participant to the pool first'
                        : editing.participants.length >= MAX_ROSTER_PRESET_PARTICIPANTS
                          ? `Up to ${MAX_ROSTER_PRESET_PARTICIPANTS} participants`
                          : 'Add a reusable agent from the pool'
                    }
                  >
                    + Add from pool
                  </button>
                  {poolPickerOpen && poolAgents.length > 0 && (
                    <ul className="settings-roster-pool-picker" role="menu">
                      {poolAgents.map((agent) => {
                        return (
                          <li key={agent.agentId} role="none">
                            <button
                              type="button"
                              role="menuitem"
                              className="settings-roster-pool-picker-item"
                              onClick={() => addPooledAgentToPreset(agent)}
                            >
                              <PooledAgentIcon agent={agent} size={20} />
                              <span className="settings-roster-pool-picker-name">
                                {agent.identity.nickname}
                              </span>
                              <span className="settings-roster-pool-picker-sub">
                                {getProviderLabel(agent.config.provider)}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <p className="settings-roster-pool-pointer">
        Reusable Agents now have their own page — <strong>Settings → Agent pool</strong>. Save a
        roster participant there with the ☆ button on its row.
      </p>

      {transferPicker &&
        typeof document !== 'undefined' &&
        createPortal(
          <RosterTransferPicker
            {...transferPicker}
            onToggle={handleToggleTransferPreset}
            onSelectAll={handleSelectAllTransferPresets}
            onClearAll={handleClearAllTransferPresets}
            onCancel={handleCancelTransfer}
            onConfirm={handleConfirmTransfer}
          />,
          document.body
        )}
    </div>
  )
}
