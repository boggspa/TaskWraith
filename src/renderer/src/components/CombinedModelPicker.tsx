import { parseProviderModelRoute, providerModelWireId } from '../../../shared/providerModelRoute'
/*
 * CombinedModelPicker — replaces the per-provider native <select>
 * model + reasoning controls with one chip + a two-column popover
 * (Model on the left, Reasoning on the right). Modelled after real
 * Codex's nested model + reasoning menu.
 *
 * Wires to existing renderer state (no new IPC, no new types):
 *   - selectedModelId / onSelectModel — model picker state
 *   - reasoningOptions / selectedReasoning / onSelectReasoning —
 *     per-provider reasoning state, with provider-aware label
 *     mapping handled by `composerChipFormat`.
 *
 * Chip text comes from `formatComposerModelChip(ctx)` — per-shell
 * native format when the shell + provider align, TaskWraith default
 * otherwise.
 *
 * Popover positioning + keyboard nav cloned from AgentMentionMenu:
 *   - Portaled to document.body so it escapes any transformed
 *     ancestor.
 *   - ArrowUp / ArrowDown navigates the focused column.
 *   - ArrowLeft / ArrowRight switches columns (when both visible).
 *   - Enter commits highlighted item.
 *   - Escape dismisses.
 *   - Click-outside dismisses.
 */

import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import type { ProviderId, ComposerStyle } from '../../../main/store/types'
import {
  formatComposerModelChip,
  reasoningDisplayLabel,
  resolveClaudeShellModelLabel
} from '../lib/composerChipFormat'
import {
  OLLAMA_DISPLAY_BRANDS,
  resolveOllamaDisplayBrand,
  resolveProviderBrandLabel,
  resolveProviderHueClass
} from '../lib/ollamaDisplayBrand'
import { humaniseModelId } from '../lib/modelDisplayName'
import type {
  CombinedModelPickerModelOption,
  CombinedModelPickerReasoningOption
} from '../lib/combinedModelPickerTypes'
import { CodexFastBoltIcon } from './icons/CodexFastBoltIcon'
import { ModelApiKeyIndicator } from './ModelApiKeyIndicator'
import { antigravityEffortForModelId } from '../../../shared/antigravityAgyModelGrouping'
import { modelRequiresApiKey } from '../../../shared/apiKeyModelIndicator'
import { PillButton } from './PillButton'
import { getProviderDescription } from './ComposerProviderPicker'
import { getProviderName } from './Sidebar'
import { ProviderBrandLogoIcon } from './icons/ProviderBrandLogo'
import { isOllamaCloudModelId } from '../../../shared/ollamaModelAvailability'
import { resolveOllamaComposerReasoningEffort } from '../../../shared/ollamaReasoning'
import { OllamaCloudIcon } from './icons/OllamaCloudIcon'
import {
  buildLadderMarks,
  ladderDeadbandFraction,
  ladderPointerFraction,
  resolveLadderPointerStop,
  stepLadderDrag
} from '../lib/reasoningLadderPointer'
import {
  isFavouriteModel,
  readFavouriteModelKeys,
  subscribeFavouriteModelKeys,
  toggleFavouriteModelKey
} from '../lib/modelPickerFavourites'
import {
  groupModelOptionsByWireId,
  matchesModelSearch,
  type GroupedModelPickerRow
} from '../lib/modelPickerRouteGrouping'
import { HorizontalReasoningSlider } from './HorizontalReasoningSlider'

export type {
  CombinedModelPickerModelOption,
  CombinedModelPickerReasoningOption
} from '../lib/combinedModelPickerTypes'

export function modelPickerHueClass(
  provider: string | undefined | null,
  modelId?: string | null,
  modelLabel?: string | null
): string {
  return resolveProviderHueClass(provider, modelId, modelLabel)
}

function modelPickerAccentStyle(
  provider: string | undefined | null,
  modelId?: string | null,
  modelLabel?: string | null
): React.CSSProperties {
  const hueClass = modelPickerHueClass(provider, modelId, modelLabel)
  return {
    '--model-row-accent': `var(--provider-${hueClass}-color, var(--accent))`
  } as React.CSSProperties
}

/**
 * Empty-state text for a provider group with no rows.
 *
 * This read "Loading models…" for every provider, which was never true: it is
 * the EMPTY state, not a pending one, and nothing is still in flight by the
 * time it renders. It sent someone hunting a phantom load when the real
 * situation was "this seat has no models, and here is why" — which is exactly
 * how an empty Pi group survived long enough to be reported as a bug.
 *
 * Pi and Ollama get a specific cause because theirs is knowable: Pi's catalog
 * is filtered to upstreams with a stored key, and Ollama's comes from local
 * discovery. Every other seat keeps a neutral line rather than inventing a
 * reason we do not actually have.
 */
export function emptyProviderModelsLabel(provider?: string | null): string {
  const id = typeof provider === 'string' ? provider.trim().toLowerCase() : ''
  if (id === 'pi') return 'No models — add an upstream API key in Settings → Providers → Pi'
  if (id === 'ollama') {
    return 'No Ollama models found — pull a local model or sign in for Ollama Cloud'
  }
  return 'No models available'
}

/** Format an ISO date (YYYY-MM-DD) as an English ordinal day + month name,
 * e.g. '2026-06-02' → '2nd June'. Returns the input unchanged on a malformed
 * value so a bad date can never crash the picker. Pure + side-effect free. */
function formatRetirementLabel(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return iso
  const month = Number.parseInt(match[2], 10) - 1
  const day = Number.parseInt(match[3], 10)
  if (!Number.isInteger(month) || month < 0 || month > 11) return iso
  if (!Number.isInteger(day) || day < 1 || day > 31) return iso
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
  ]
  const ordinal = (n: number): string => {
    if (n >= 11 && n <= 13) return `${n}th`
    const last = n % 10
    if (last === 1) return `${n}st`
    if (last === 2) return `${n}nd`
    if (last === 3) return `${n}rd`
    return `${n}th`
  }
  return `${ordinal(day)} ${months[month]}`
}

/** Small clock glyph for the retirement pill. 11×11 reads cleanly at the
 * picker row's small font size without dominating the row layout. */
function RetirementClockIcon(): React.JSX.Element {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      <circle cx="8" cy="8" r="6.4" />
      <path d="M8 4.6 V8 L10.2 9.4" />
    </svg>
  )
}

/**
 * One provider section in the unified catalog. The caller owns availability
 * and ordering; the picker renders the groups verbatim so every surface uses
 * the same provider order as the existing provider picker.
 */
export interface CombinedModelPickerProviderGroup {
  provider: ProviderId
  label?: string
  modelOptions: CombinedModelPickerModelOption[]
  fastModeCapableModelIds?: ReadonlySet<string>
  pauseLabel?: string
  rerouteLabel?: string
}

export interface CombinedModelPickerCustomTrigger {
  className: string
  content: ReactNode
  title: string
  ariaLabel: string
}

export interface CombinedModelPickerConfirmAction {
  label: string
  onConfirm: () => void
  disabled?: boolean
  /** Keep a draft-based picker open after this action commits. Defaults to false. */
  keepOpen?: boolean
  /** Make this action the picker's Return-key default while the popover is open. */
  submitOnEnter?: boolean
}

export function resolveCombinedModelPickerEnterAction(
  confirmAction: CombinedModelPickerConfirmAction | undefined,
  confirmActions: readonly CombinedModelPickerConfirmAction[] | undefined
): CombinedModelPickerConfirmAction | undefined {
  const actions = confirmActions?.length ? confirmActions : confirmAction ? [confirmAction] : []
  return actions.find((action) => action.submitOnEnter)
}

export function runCombinedModelPickerConfirmAction(
  action: CombinedModelPickerConfirmAction,
  disabled: boolean,
  onClose?: () => void
): boolean {
  if (disabled || action.disabled) return false
  action.onConfirm()
  if (!action.keepOpen) onClose?.()
  return true
}

export function CombinedModelPickerConfirmButton({
  action,
  disabled = false,
  onConfirmed
}: {
  action: CombinedModelPickerConfirmAction
  disabled?: boolean
  onConfirmed?: () => void
}): React.JSX.Element {
  const buttonDisabled = Boolean(disabled || action.disabled)
  return (
    <PillButton
      variant="secondary"
      size="compact"
      className="composer-combined-picker-confirm"
      disabled={buttonDisabled}
      onClick={() => {
        runCombinedModelPickerConfirmAction(action, buttonDisabled, onConfirmed)
      }}
    >
      {action.label}
    </PillButton>
  )
}

interface CombinedModelPickerProps {
  provider: ProviderId
  composerStyle: ComposerStyle
  modelOptions: CombinedModelPickerModelOption[]
  selectedModelId: string
  onSelectModel: (modelId: string) => void
  /**
   * Ordered provider catalogs for the all-models view. Omit to retain the
   * legacy provider-scoped picker (used by compatibility/test surfaces).
   */
  providerGroups?: CombinedModelPickerProviderGroup[]
  /** Atomic cross-provider selection. Required when providerGroups is set. */
  onSelectProviderModel?: (provider: ProviderId, modelId: string) => void
  /**
   * Reasoning options for the current provider. An empty or fixed catalog
   * renders the shared disabled placeholder ladder.
   */
  reasoningOptions: CombinedModelPickerReasoningOption[]
  selectedReasoning: string
  onSelectReasoning: (value: string) => void
  /** Codex reasoning effort token (so the chip text can format it). */
  codexReasoningEffort?: string
  /** Claude reasoning effort token (so the chip text can format it). */
  claudeReasoningEffort?: string
  /** Grok reasoning effort token (so the chip text can format it). */
  grokReasoningEffort?: string
  /** Muse reasoning effort token (so the chip text can format it). */
  museReasoningEffort?: string
  /** Cursor Grok reasoning effort token (so the chip text can format it). */
  cursorReasoningEffort?: string
  /** Kimi thinking flag (so the chip text can format it). */
  kimiThinkingEnabled?: boolean
  /** K3 thinking effort (low/high/max). */
  kimiReasoningEffort?: string
  /**
   * Set of model IDs that support the paid Fast tier (Codex GPT-5.5
   * + GPT-5.4; Claude Opus 4.7 + Opus 4.6). Used both to (1) render a
   * lightning bolt next to capable model labels and (2) gate the
   * "Fast Mode" toggle below the Reasoning column. Pass an empty set
   * to hide the toggle row entirely (e.g. Gemini / Kimi).
   */
  fastModeCapableModelIds?: ReadonlySet<string>
  /**
   * Current fast-mode state. Renders the toggle as "on" when true.
   */
  fastModeEnabled?: boolean
  /**
   * Flip fast mode. Invoked from the toggle's onClick; the caller
   * decides which provider's state to mutate (Codex's serviceTier,
   * Claude's claudeFastMode, etc.) and is also responsible for
   * persisting to chat metadata.
   */
  onToggleFastMode?: () => void
  disabled?: boolean
  /**
   * When true, the open popover re-anchors to the trigger on scroll/resize
   * (capture). Default false keeps the composer's behaviour byte-identical
   * (the composer trigger is viewport-pinned). Settings → Roster passes true
   * because its pickers live inside a scrolling list.
   */
  repositionOnScroll?: boolean
  /** Alternate trigger chrome, used by the Ensemble add-participant `+`. */
  customTrigger?: CombinedModelPickerCustomTrigger
  /** Optional footer action for draft-based picker flows. */
  confirmAction?: CombinedModelPickerConfirmAction
  /** Optional stacked footer actions for draft-based picker flows. */
  confirmActions?: readonly CombinedModelPickerConfirmAction[]
  /** Optional full-width content above the existing picker columns. */
  topContent?: ReactNode
  /** Optional full-width content below the existing picker columns. */
  bottomContent?: ReactNode
  /** Internal surface hook for a caller-specific popover layout. */
  popoverClassName?: string
  /** Accessible name override for caller-specific picker compositions. */
  dialogAriaLabel?: string
  onOpenChange?: (open: boolean) => void
  /**
   * Fires as the popover closes, carrying the row the user last
   * highlighted — by hover or by keyboard, the two share `modelHighlight`.
   *
   * Deliberately reports the highlight unconditionally rather than
   * trying to detect "closed without selecting" in here. Both a click
   * and a keyboard Enter land on the highlighted row, so a selection
   * and a dismissal look identical at this layer; the caller can tell
   * them apart for free by comparing the reported row against whatever
   * model is actually selected once the close has settled. Comparing
   * outcomes beats tracking intent, and it can't race the parent's
   * selection state the way an internal flag would.
   *
   * Note the picker re-homes `modelHighlight` onto the selected model
   * every time it opens, so opening and immediately closing reports the
   * already-selected row — which the caller reads as "no signal".
   */
  onCloseWithHighlight?: (highlighted: UnifiedModelEntry | null) => void
  /**
   * Open the popover from outside the trigger. Each new value opens it once;
   * the initial value never does. The composer bumps it when a chip
   * double-click or the above-row `+` hands a seat to the roster strip.
   */
  openRequest?: number
  /**
   * Unified picker only: content that replaces the provider bar, search, model
   * list and reasoning slider while set (the roster strip's Seat details and
   * Presets views). The seat strip and footer stay.
   */
  bodyOverride?: ReactNode
  /** Unified picker only: a full-width row at the bottom of the card. */
  footerContent?: ReactNode
}

type CombinedModelPickerColumn = 'provider' | 'model' | 'reasoning'

export type OllamaProviderGroup = {
  id: string
  label: string
  providerClass: string
  models: CombinedModelPickerModelOption[]
  isCloud?: boolean
}

export type UnifiedModelEntry = {
  provider: ProviderId
  option: CombinedModelPickerModelOption
}

/**
 * What moved the model highlight. The pointer already sits on the row it
 * highlighted, so scrolling that row into view drags the list out from under a
 * stationary cursor; everything else (arrow keys, opening the popover) moves
 * the highlight to a row the user cannot see yet, which does need revealing.
 */
export type CombinedModelPickerHighlightSource = 'pointer' | 'navigation'

/**
 * Whether a highlight move should scroll its row into view.
 *
 * Hover-driven scrolling is not a cosmetic wobble: it moves the row out from
 * under the cursor mid-click, so `mousedown` and `mouseup` land on different
 * rows and the browser dispatches `click` on their common ancestor instead of
 * either row. No row handler runs, the pick is silently dropped, and the list
 * jump reads as the picker refusing the selection.
 */
export function shouldScrollHighlightedRowIntoView(params: {
  highlightSource: CombinedModelPickerHighlightSource
  modelHighlight: number
}): boolean {
  // A tab browsed away from the current model (or an empty tab) parks the
  // highlight at -1; there is no row to reveal.
  if (params.modelHighlight < 0) return false
  return params.highlightSource !== 'pointer'
}

const NO_UNIFIED_PROVIDER_GROUPS: readonly CombinedModelPickerProviderGroup[] = []

/**
 * The provider tab the rail shows: the requested tab when it exists, else the
 * current model's provider, else the first tab. Null only with no groups.
 *
 * Browsing is transient. The picker requests `null` (follow the current model)
 * whenever it opens and whenever the committed provider/model changes, so it
 * always opens on the model in use and a seat retarget moves the rail with it.
 */
export function resolveActiveProviderTab(
  groups: readonly CombinedModelPickerProviderGroup[],
  requested: ProviderId | null,
  provider: ProviderId
): ProviderId | null {
  if (requested && groups.some((group) => group.provider === requested)) return requested
  if (groups.some((group) => group.provider === provider)) return provider
  return groups[0]?.provider ?? null
}

/** Arrow-key step through the provider rail; clamps at both ends like the columns. */
export function stepProviderTab(
  groups: readonly CombinedModelPickerProviderGroup[],
  current: ProviderId | null,
  delta: number
): ProviderId | null {
  if (groups.length === 0) return null
  const index = Math.max(
    0,
    groups.findIndex((group) => group.provider === current)
  )
  return groups[Math.max(0, Math.min(groups.length - 1, index + delta))]!.provider
}

export interface ProviderTabSection {
  /** Stable key; `all` when the tab renders one flat list. */
  id: string
  /** Sub-group heading, or null for the flat list. */
  label: string | null
  /** Hue class for the heading's swatch. */
  hueClass: string | null
  isCloud: boolean
  options: CombinedModelPickerModelOption[]
}

/**
 * One tab's rows in display order. Ollama splits into Cloud plus its local
 * upstream brands (the legacy Ollama picker's grouping) and Pi into its
 * upstreams, so a long catalogue reads as a few labelled runs. Every other
 * provider — and a grouped one whose rows all share one group — stays a single
 * flat list, because a lone heading would only repeat the tab it sits under.
 */
export function buildProviderTabSections(
  group: CombinedModelPickerProviderGroup
): ProviderTabSection[] {
  const flat: ProviderTabSection[] = [
    { id: 'all', label: null, hueClass: null, isCloud: false, options: group.modelOptions }
  ]
  if (group.provider === 'ollama') {
    const ollamaGroups = buildOllamaProviderGroups(group.modelOptions)
    if (ollamaGroups.length < 2) return flat
    return ollamaGroups.map((ollamaGroup) => ({
      id: ollamaGroup.id,
      label: ollamaGroup.label,
      hueClass: ollamaGroup.providerClass,
      isCloud: Boolean(ollamaGroup.isCloud),
      options: ollamaGroup.models
    }))
  }
  if (group.provider === 'pi') {
    const sections: ProviderTabSection[] = []
    for (const option of group.modelOptions) {
      const label = resolveProviderBrandLabel('pi', option.id, option.label) || 'Pi'
      let section = sections.find((entry) => entry.label === label)
      if (!section) {
        section = {
          id: `pi:${label}`,
          label,
          hueClass: modelPickerHueClass('pi', option.id, option.label),
          isCloud: false,
          options: []
        }
        sections.push(section)
      }
      section.options.push(option)
    }
    return sections.length < 2 ? flat : sections
  }
  return flat
}

/** The active tab's navigable rows, flattened in display order. */
export function flattenProviderTabEntries(
  provider: ProviderId,
  sections: readonly ProviderTabSection[]
): UnifiedModelEntry[] {
  return sections.flatMap((section) => section.options.map((option) => ({ provider, option })))
}

export function CombinedModelPickerProviderTab({
  provider,
  label,
  active,
  current,
  pauseLabel,
  rerouteLabel,
  disabled,
  tabId,
  panelId,
  onSelect
}: {
  provider: ProviderId
  label: string
  active: boolean
  /** The current model belongs to this provider: the rail's Dock-style dot. */
  current: boolean
  pauseLabel?: string
  rerouteLabel?: string
  disabled?: boolean
  tabId?: string
  panelId?: string
  onSelect: () => void
}): React.JSX.Element {
  const name = [label, pauseLabel ? 'paused' : null, current ? 'current model' : null]
    .filter(Boolean)
    .join(' · ')
  return (
    <button
      type="button"
      role="tab"
      id={tabId}
      className={[
        'composer-combined-picker-provider-tab',
        active ? 'is-active' : '',
        current ? 'is-current' : '',
        pauseLabel ? 'is-paused' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      data-provider={provider}
      style={
        {
          '--provider-tab-accent': `var(--provider-${provider}-color, var(--accent))`
        } as React.CSSProperties
      }
      aria-selected={active}
      aria-controls={panelId}
      aria-label={name}
      title={[name, pauseLabel, rerouteLabel].filter(Boolean).join('\n')}
      tabIndex={-1}
      disabled={disabled}
      // The picker drives the keyboard from its trigger (focusedColumn), so a
      // click must not move focus onto the tab or the arrow keys would go dead.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onSelect}
    >
      <ProviderBrandLogoIcon provider={provider} />
      {pauseLabel && <span className="composer-combined-picker-provider-tab-paused" aria-hidden />}
    </button>
  )
}

export type CombinedModelPickerResetState = {
  providerIndex: number
  activeOllamaProviderId: string | null
  modelIndex: number
  reasoningIndex: number
  focusedColumn: CombinedModelPickerColumn
}

export function getCombinedModelPickerResetSignature(params: {
  provider: ProviderId
  isOllamaProviderPicker: boolean
  selectedModelId: string
}): string {
  return `${params.provider}\u0000${params.isOllamaProviderPicker ? 'ollama' : 'standard'}\u0000${params.selectedModelId}`
}

export function resolveCombinedPickerPosition(params: {
  triggerRect: Pick<DOMRect, 'right' | 'top' | 'bottom'>
  popoverWidth: number
  popoverHeight: number
  viewportWidth: number
  viewportHeight: number
  viewportMargin?: number
  triggerGap?: number
}): { left: number; top: number } {
  const viewportMargin = params.viewportMargin ?? 8
  const triggerGap = params.triggerGap ?? 8
  const left = Math.max(
    viewportMargin,
    Math.min(
      params.triggerRect.right - params.popoverWidth,
      params.viewportWidth - params.popoverWidth - viewportMargin
    )
  )
  const topAbove = params.triggerRect.top - triggerGap - params.popoverHeight
  const topBelow = params.triggerRect.bottom + triggerGap
  const top =
    topAbove >= viewportMargin
      ? topAbove
      : topBelow + params.popoverHeight <= params.viewportHeight - viewportMargin
        ? topBelow
        : Math.max(
            viewportMargin,
            Math.min(topAbove, params.viewportHeight - params.popoverHeight - viewportMargin)
          )
  return { left, top }
}

const OLLAMA_CUSTOM_PROVIDER_GROUP = {
  id: 'custom',
  label: 'Custom',
  providerClass: 'ollama'
}

export function buildOllamaProviderGroups(
  options: readonly CombinedModelPickerModelOption[]
): OllamaProviderGroup[] {
  const groups = new Map<string, OllamaProviderGroup>()
  for (const brand of OLLAMA_DISPLAY_BRANDS) {
    groups.set(brand.id, {
      id: brand.id,
      label: brand.providerLabel,
      providerClass: brand.providerClass,
      models: []
    })
  }

  const cloudModels = options.filter((option) => isOllamaCloudModelId(option.id))
  for (const option of options) {
    if (isOllamaCloudModelId(option.id)) continue
    const brand = resolveOllamaDisplayBrand(option.id, option.label)
    const groupId = brand?.providerClass || OLLAMA_CUSTOM_PROVIDER_GROUP.id
    const existing = groups.get(groupId)
    if (existing) {
      existing.models.push(option)
      continue
    }
    groups.set(groupId, {
      ...OLLAMA_CUSTOM_PROVIDER_GROUP,
      models: [option]
    })
  }

  return [
    ...(cloudModels.length > 0
      ? [
          {
            id: 'ollama-cloud',
            label: 'Ollama Cloud',
            providerClass: 'ollama',
            models: cloudModels,
            isCloud: true
          }
        ]
      : []),
    ...[...groups.values()].filter((group) => group.models.length > 0)
  ]
}

function OllamaCloudModelIndicator({
  provider,
  modelId,
  className = ''
}: {
  provider: string
  modelId: string
  className?: string
}): React.JSX.Element | null {
  if (provider !== 'ollama' || !isOllamaCloudModelId(modelId)) return null
  return (
    <span
      className={`composer-combined-picker-cloud-indicator ${className}`.trim()}
      title="Ollama Cloud model"
      aria-label="Ollama Cloud model"
    >
      <OllamaCloudIcon decorative />
    </span>
  )
}

export function resolveCombinedModelPickerResetState(params: {
  isOllamaProviderPicker: boolean
  ollamaProviderGroups: readonly OllamaProviderGroup[]
  modelOptions: readonly CombinedModelPickerModelOption[]
  selectedModelId: string
  selectedOllamaProviderId: string | null
  reasoningOptions: readonly CombinedModelPickerReasoningOption[]
  selectedReasoning: string
}): CombinedModelPickerResetState {
  const providerIndex = params.isOllamaProviderPicker
    ? Math.max(
        0,
        params.ollamaProviderGroups.findIndex(
          (group) => group.id === params.selectedOllamaProviderId
        )
      )
    : 0
  const initialModelOptions = params.isOllamaProviderPicker
    ? params.ollamaProviderGroups[providerIndex]?.models || []
    : params.modelOptions
  const modelIndex = Math.max(
    0,
    initialModelOptions.findIndex((option) => option.id === params.selectedModelId)
  )
  const reasoningIndex = Math.max(
    0,
    params.reasoningOptions.findIndex((option) => option.value === params.selectedReasoning)
  )

  return {
    providerIndex,
    activeOllamaProviderId: params.ollamaProviderGroups[providerIndex]?.id || null,
    modelIndex,
    reasoningIndex,
    focusedColumn: params.isOllamaProviderPicker ? 'provider' : 'model'
  }
}

/**
 * Accent-filled bolt for non-Codex shells (Claude picker rows, etc.).
 * Codex shell uses {@link CodexFastBoltIcon} for the real monoline glyph.
 */
function FastBoltIcon({ className }: { className?: string } = {}): React.JSX.Element {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 12 12"
      fill="currentColor"
      className={className}
      aria-hidden
      focusable="false"
      style={{ flexShrink: 0 }}
    >
      <path d="M7 1 2.2 6.8h2.5L3.6 11 9 4.6H6.4L7 1z" />
    </svg>
  )
}

/*
 * Reasoning ladder — a vertical 8-stop gradient slider that replaces the old
 * hierarchical reasoning row list, ported from the iOS composer's
 * `ReasoningLadder` (ios/.../TWSharedViews.swift). Bottom (index 0, Off) climbs
 * to top (index 7, UltraTask); the thumb snaps only to the stops the current
 * model actually supports. Provider synonyms (extra→xhigh, light→low, ultratask→ultraTask),
 * Kimi's binary thinking flag (off/on → Off/Light), and Pi's wider
 * Off/Minimal/Low/Medium/High/Extra/Max vocabulary map onto the same rail.
 */
const LADDER_STOPS: ReadonlyArray<{ index: number; effort: string; label: string }> = [
  { index: 0, effort: 'off', label: 'Off' },
  { index: 1, effort: 'low', label: 'Light' },
  { index: 2, effort: 'medium', label: 'Medium' },
  { index: 3, effort: 'high', label: 'High' },
  { index: 4, effort: 'xhigh', label: 'Extra' },
  { index: 5, effort: 'max', label: 'Max' },
  { index: 6, effort: 'ultracode', label: 'Ultracode' },
  { index: 7, effort: 'ultraTask', label: 'UltraTask' }
]
const LADDER_MAX_INDEX = 7
// Top/bottom padding of the track's usable travel. Kept a touch above the
// thumb's half-height (15px thumb → 7.5px) so the extreme stops still leave a
// little rail showing above/below the thumb.
const LADDER_TRACK_INSET = 11

// Reasoning efforts that carry the provider-hued shimmer sweep + sparkles on
// the compact trigger chip. The ladder itself uses a separate Low→Ultra taper.
const TOP_TIER_SPARKLE_EFFORTS: ReadonlySet<string> = new Set([
  'max',
  'ultracode',
  'ultra',
  'ultratask'
])
// Extra (xhigh) wears the same treatment at a fraction of the intensity — a
// gentler sweep (CSS, keyed off data-selected-reasoning) plus a smaller,
// dimmer sparkle field. Tiers below it are hue-only (pure CSS, no overlay).
const FAINT_SPARKLE_EFFORTS: ReadonlySet<string> = new Set(['xhigh'])
// Every-other CHIP_SPARKLES pick so the 4-dot faint field still spans the
// whole suffix (the array is ordered left→right; a plain slice(0,4) would
// cluster every dot left of 54% and read as a glitch).
const FAINT_SPARKLE_INDICES: ReadonlyArray<number> = [0, 2, 4, 6]

export type ChipSparkleTier = 'full' | 'faint' | null

/**
 * Split the formatted chip text into model / reasoning / trailing-"Fast"
 * pieces so each gets its own span (the reasoning suffix carries the tiered
 * provider-hue treatment; the Fast tail must NOT — it isn't a reasoning
 * level). Cursor (and the default shell's cursor format) appends " Fast"
 * AFTER the reasoning ("Cursor Grok 4.5 · High Fast"), which used to defeat
 * the plain endsWith split and dissolve the suffix span entirely.
 */
export function splitChipReasoningPieces(
  chipText: string,
  reasoningSuffix: string
): { primary: string; suffix: string; tail: string } {
  if (!reasoningSuffix) return { primary: chipText, suffix: '', tail: '' }
  const strip = (value: string): string => value.trimEnd().replace(/[\s·]+$/, '')
  if (chipText.endsWith(reasoningSuffix)) {
    // Trim trailing separator (`·` or space) so the suffix renders
    // as its own visual unit with its own styling.
    return {
      primary: strip(chipText.slice(0, chipText.length - reasoningSuffix.length)),
      suffix: reasoningSuffix,
      tail: ''
    }
  }
  const fastTail = `${reasoningSuffix} Fast`
  if (chipText.endsWith(fastTail)) {
    return {
      primary: strip(chipText.slice(0, chipText.length - fastTail.length)),
      suffix: reasoningSuffix,
      tail: 'Fast'
    }
  }
  return { primary: chipText, suffix: '', tail: '' }
}

/** Sparkle overlay tier for the trigger chip's reasoning suffix. Max and
 * Ultra/Ultracode keep the full field; Extra (xhigh) gets the faint one;
 * everything below (High/Medium/Low/Thinking/Off) renders no overlay — those
 * tiers are signalled by progressively stronger provider hue in CSS alone. */
export function chipReasoningSparkleTier(selectedReasoning: string): ChipSparkleTier {
  const value = selectedReasoning.trim().toLowerCase()
  if (TOP_TIER_SPARKLE_EFFORTS.has(value)) return 'full'
  if (FAINT_SPARKLE_EFFORTS.has(value)) return 'faint'
  return null
}

// Sparkle positions (within the Low→Ultra effect zone) + staggered twinkle
// delays. The first few points deliberately span the whole zone; higher effort
// reveals progressively more points between them, increasing density without
// changing the slow twinkle speed.
const LADDER_SPARKLES: ReadonlyArray<{ left: string; top: string; delay: string }> = [
  { left: '30%', top: '4%', delay: '0s' },
  { left: '66%', top: '47%', delay: '1.9s' },
  { left: '24%', top: '76%', delay: '0.6s' },
  { left: '74%', top: '18%', delay: '2.8s' },
  { left: '32%', top: '68%', delay: '1.1s' },
  { left: '62%', top: '73%', delay: '3.4s' },
  { left: '18%', top: '31%', delay: '0.4s' },
  { left: '78%', top: '78%', delay: '2.2s' },
  { left: '47%', top: '56%', delay: '1.5s' },
  { left: '55%', top: '10%', delay: '4s' },
  { left: '28%', top: '50%', delay: '0.9s' },
  { left: '58%', top: '70%', delay: '2.5s' },
  { left: '20%', top: '14%', delay: '3s' },
  { left: '72%', top: '37%', delay: '0.2s' },
  { left: '40%', top: '64%', delay: '4.3s' },
  { left: '46%', top: '27%', delay: '1.7s' }
]

// Sparkles scattered over the composer chip's "Ultra/Ultracode" suffix text.
const CHIP_SPARKLES: ReadonlyArray<{ left: string; top: string; delay: string }> = [
  { left: '8%', top: '12%', delay: '0s' },
  { left: '26%', top: '68%', delay: '1.6s' },
  { left: '40%', top: '22%', delay: '0.7s' },
  { left: '54%', top: '74%', delay: '2.6s' },
  { left: '68%', top: '28%', delay: '1.1s' },
  { left: '82%', top: '62%', delay: '3.3s' },
  { left: '93%', top: '18%', delay: '2.1s' },
  { left: '16%', top: '84%', delay: '3.8s' }
]

function normalizeLadderEffort(effort: string): string {
  const value = effort.trim().toLowerCase()
  if (value === 'extra') return 'xhigh'
  if (value === 'light') return 'low'
  if (value === 'ultratask') return 'ultraTask'
  return value
}

const PI_LADDER_INDICES: Readonly<Record<string, number>> = {
  off: 0,
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4,
  xhigh: 5,
  max: 6,
  ultra: 6,
  ultracode: 6,
  ultratask: 7
}

/**
 * Map a reasoning-option value onto a ladder index, or null when it doesn't
 * belong on the ladder. K2.7 Coding's fixed `on` value rides the first active
 * stop; K3's Low/High/Max values use the ordinary effort ladder. Pi needs seven
 * distinct ordinary stops because Inkling exposes BOTH Off and Minimal, so its
 * vocabulary spans indices 0…6 while UltraTask remains index 7. AntiGravity's
 * fixed-reasoning rows (claude-sonnet-4-6, claude-opus-4-6-thinking) carry the
 * same `on` token and ride the first active stop too — without that mapping the
 * Thinking stop resolved to NO index at all, was dropped from the ladder, and
 * left those models with UltraTask as their single (therefore locked) stop. Muse Meta
 * `/effort` parks `minimal` at Off (0), keeps `max` on Max (5), parks `ultra`
 * at Ultracode (6), and parks `ultratask` at UltraTask (7) without rewriting
 * those wire tokens onto other providers' catalogs.
 */
export function ladderIndexForOption(
  provider: ProviderId,
  value: string,
  maxIndex = LADDER_MAX_INDEX
): number | null {
  const token = value.trim().toLowerCase()
  if (provider === 'codex') {
    if (token === 'ultra') return 6
    if (token === 'persistent') return LADDER_MAX_INDEX
    if (token === 'ultratask') return maxIndex
  }
  if (provider === 'pi') {
    return Object.prototype.hasOwnProperty.call(PI_LADDER_INDICES, token)
      ? PI_LADDER_INDICES[token]!
      : null
  }
  if (provider === 'kimi' || provider === 'ollama' || provider === 'antigravity') {
    if (token === 'off') return 0
    if (token === 'on') return 1
  }
  if (provider === 'muse') {
    if (token === 'minimal') return 0
    if (token === 'ultra') return 6
    if (token === 'ultratask') return 7
  }
  const normalized = normalizeLadderEffort(value)
  const stop = LADDER_STOPS.find((entry) => entry.effort === normalized)
  return stop ? stop.index : null
}

export interface LadderModel {
  /** Persistent adds a stop between native Ultra and UltraTask. */
  maxIndex?: number
  /** Enabled ladder indices, ascending. */
  enabledIndices: number[]
  enabledSet: Set<number>
  /** ladder index → the reasoning-option value that lands there. */
  valueByIndex: Record<number, string>
  /** ladder index → the provider's display label for that stop. */
  labelByIndex: Record<number, string>
  /** First disabled option's reason, surfaced as the track tooltip (mirrors the
   * old per-row `disabledReason` when reasoning is fixed for a model). */
  disabledReason?: string
}

export interface UnavailableReasoningPresentation {
  index: number
  label: string
  disabledReason: string
}

export interface ReasoningLadderAvailability {
  mutable: boolean
  unavailablePresentation?: UnavailableReasoningPresentation
}

const CURSOR_IMPLICIT_MEDIUM_MODELS = new Set(['composer-2.5', 'composer-2.5-fast'])

export function resolveReasoningLadderAvailability(
  provider: ProviderId,
  modelId: string,
  ladder: LadderModel
): ReasoningLadderAvailability {
  if (ladder.enabledIndices.length > 1) return { mutable: true }
  // A single enabled stop is the locked aesthetic (Kimi always-On, Mistral
  // Medium High, live catalogs that expose exactly one effort, …). Pin the
  // thumb + label at that stop rather than collapsing to the empty-rail dash.
  if (ladder.enabledIndices.length === 1) {
    const index = ladder.enabledIndices[0]
    const fallbackLabel =
      provider === 'kimi' ? 'On' : LADDER_STOPS[index]?.label || '—'
    const fallbackReason =
      provider === 'kimi'
        ? 'Thinking is always on and cannot be disabled for this model.'
        : 'Reasoning is fixed for this model'
    return {
      mutable: false,
      unavailablePresentation: {
        index,
        label: ladder.labelByIndex[index] || fallbackLabel,
        disabledReason: ladder.disabledReason || fallbackReason
      }
    }
  }
  const cursorImplicitMedium =
    provider === 'cursor' && CURSOR_IMPLICIT_MEDIUM_MODELS.has(modelId.trim().toLowerCase())
  return {
    mutable: false,
    unavailablePresentation: cursorImplicitMedium
      ? {
          index: 2,
          label: 'Medium',
          disabledReason: 'Cursor Composer 2.5 uses implicit Medium reasoning; it is not configurable.'
        }
      : {
          index: 0,
          label: '—',
          disabledReason: 'Reasoning is not configurable for this model.'
        }
  }
}

export interface ReasoningLadderFxProfile {
  active: boolean
  /** Linear Low→Ultra intensity ramp, 1/6 through 1. */
  strength: number
  /** More points appear as effort rises; every point keeps the same cadence. */
  sparkleCount: number
  /** Additional staggered sweeps raise shimmer density without speeding it up. */
  shimmerBandCount: number
}

/**
 * Visual treatment for a ladder stop. Off is deliberately still; every stop
 * from Low/Thinking upward participates in the provider-hued effect and ramps
 * linearly to the full Ultra treatment.
 */
export function reasoningLadderFxProfile(
  index: number,
  maxIndex = LADDER_MAX_INDEX
): ReasoningLadderFxProfile {
  const clampedIndex = Math.max(0, Math.min(maxIndex, Math.round(index)))
  if (clampedIndex === 0) {
    return { active: false, strength: 0, sparkleCount: 0, shimmerBandCount: 0 }
  }
  const strength = clampedIndex / maxIndex
  return {
    active: true,
    strength,
    sparkleCount: Math.max(1, Math.round(LADDER_SPARKLES.length * strength)),
    shimmerBandCount: Math.max(1, Math.round(3 * strength))
  }
}

export function buildLadderModel(
  provider: ProviderId,
  options: readonly CombinedModelPickerReasoningOption[]
): LadderModel {
  const hasPersistent =
    provider === 'codex' &&
    options.some((option) => !option.disabled && option.value.trim().toLowerCase() === 'persistent')
  const maxIndex = hasPersistent ? LADDER_MAX_INDEX + 1 : undefined
  const enabledIndices: number[] = []
  const valueByIndex: Record<number, string> = {}
  const labelByIndex: Record<number, string> = {}
  let disabledReason: string | undefined
  for (const option of options) {
    if (option.disabled) {
      if (!disabledReason && option.disabledReason) disabledReason = option.disabledReason
      continue
    }
    const index = ladderIndexForOption(provider, option.value, maxIndex)
    if (index == null) continue
    if (valueByIndex[index] === undefined) {
      enabledIndices.push(index)
      valueByIndex[index] = option.value
      labelByIndex[index] = option.label
      // Locked single-stop catalogs (e.g. Mistral Medium High) carry the
      // fixed-reason tooltip on the enabled option itself — keep it for the
      // inert ladder presentation.
      if (!disabledReason && option.disabledReason) disabledReason = option.disabledReason
    }
  }
  enabledIndices.sort((a, b) => a - b)
  return {
    maxIndex,
    enabledIndices,
    enabledSet: new Set(enabledIndices),
    valueByIndex,
    labelByIndex,
    disabledReason
  }
}

/** Nearest enabled stop to a raw index; ties break to the HIGHER stop (matches iOS). */
export function nearestEnabledLadderIndex(raw: number, enabled: readonly number[]): number | null {
  let best: number | null = null
  let bestDistance = Infinity
  for (const index of enabled) {
    // `enabled` is ascending, so `<=` lets the higher stop win an exact tie.
    const distance = Math.abs(index - raw)
    if (distance <= bestDistance) {
      bestDistance = distance
      best = index
    }
  }
  return best
}

/**
 * The stop the thumb sits on: the current effort's stop when it's enabled, else
 * the nearest enabled stop (a carried-over disabled effort must never park the
 * thumb on a disabled stop), else the lowest enabled stop.
 */
export function clampedLadderIndex(
  provider: ProviderId,
  effort: string,
  ladder: LadderModel,
  modelId?: string
): number {
  const effortKey = effort.trim().toLowerCase()
  const raw = ladderIndexForOption(provider, effort, ladder.maxIndex)
  const occupant = raw != null ? ladder.valueByIndex[raw] : undefined
  if (
    raw != null &&
    ladder.enabledSet.has(raw) &&
    occupant != null &&
    occupant.toLowerCase() === effortKey
  ) {
    return raw
  }
  if (provider === 'ollama' && modelId) {
    const healed = resolveOllamaComposerReasoningEffort(modelId, effort)
    if (healed) {
      const healedIndex = ladderIndexForOption(provider, healed)
      if (healedIndex != null && ladder.enabledSet.has(healedIndex)) {
        const healedOccupant = ladder.valueByIndex[healedIndex]
        if (healedOccupant && healedOccupant.toLowerCase() === healed.toLowerCase()) {
          return healedIndex
        }
      }
    }
  }
  if (raw != null) {
    const nearest = nearestEnabledLadderIndex(raw, ladder.enabledIndices)
    if (nearest != null) return nearest
  }
  return ladder.enabledIndices[0] ?? 0
}

/** Bottom-offset (from the track's bottom edge) for a ladder index, 0..1 of usable. */
function ladderStopBottom(index: number, maxIndex: number): string {
  return `calc(${LADDER_TRACK_INSET}px + (100% - ${LADDER_TRACK_INSET * 2}px) * ${
    index / maxIndex
  })`
}

export function ReasoningLadderSlider({
  provider,
  modelId,
  ladder,
  selectedReasoning,
  onSelectReasoning,
  disabled,
  unavailablePresentation,
  onInteract
}: {
  provider: ProviderId
  modelId?: string
  ladder: LadderModel
  selectedReasoning: string
  onSelectReasoning: (value: string) => void
  disabled?: boolean
  unavailablePresentation?: UnavailableReasoningPresentation
  onInteract: () => void
}): React.JSX.Element {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const draggingRef = useRef(false)
  // During a drag the thumb shows a LOCAL stop and commits ONLY on release, so
  // a whole drag fires one onSelectReasoning (one persist + one parent
  // re-render / ensemble notice), not one per stop crossed. Keyboard/click
  // paths still commit directly. The ref mirrors the state because pointer
  // events can outrun re-renders, and the deadband must always be measured
  // from the stop actually on screen.
  const dragIndexRef = useRef<number | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  // The user's choice always resolves: a released stop stays on screen until
  // the parent's value arrives. A live ensemble seat commits through an
  // authoritative round trip, and without this hold the thumb fell back to the
  // old stop for the length of that trip. There is deliberately no timeout
  // back to the old value; the hold ends when the value (or model) changes.
  const [heldIndex, setHeldIndex] = useState<number | null>(null)
  // The stop a click would land on while the pointer hovers the track.
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const interactive =
    !disabled && !unavailablePresentation && ladder.enabledIndices.length > 1
  const currentIndex =
    unavailablePresentation?.index ??
    clampedLadderIndex(provider, selectedReasoning, ladder, modelId)
  const displayIndex = interactive ? (dragIndex ?? heldIndex ?? currentIndex) : currentIndex
  const maxIndex = ladder.maxIndex ?? LADDER_MAX_INDEX
  const providerHueClass = modelPickerHueClass(provider, modelId)
  // A locked nonzero stop is still meaningful reasoning state (K2.7's On,
  // Mistral Medium's High, Cursor Composer's implicit Medium, or a live
  // catalog's one-value offer). Keep its provider colour field and slow FX
  // without making the slider focusable or draggable. The `—` placeholder
  // remains neutral because it has no reasoning state to represent.
  const showFixedReasoningFx = Boolean(unavailablePresentation) && currentIndex > 0
  const showReasoningFx = interactive || showFixedReasoningFx
  const currentLabel =
    unavailablePresentation?.label ??
    ladder.labelByIndex[displayIndex] ??
    LADDER_STOPS[displayIndex]?.label ??
    '—'
  // Provider hue, pulse, shimmer, and sparkles begin at Low/Thinking (index 1)
  // and taper smoothly to full intensity/density at Ultra/UltraTask (index 7).
  const fxProfile = reasoningLadderFxProfile(showReasoningFx ? displayIndex : 0, maxIndex)
  const fillHeight = ladderStopBottom(displayIndex, maxIndex)
  const fxTier = showReasoningFx
    ? displayIndex === maxIndex
      ? 'ultraTask'
      : displayIndex === 6
        ? 'ultracode'
        : displayIndex === 5
          ? 'max'
          : null
    : null
  // A tick beside every stop this model offers and a faint dot at every level
  // it doesn't, so a jump over a gap is legible before the drag starts.
  const marks = buildLadderMarks(ladder.enabledIndices, displayIndex, maxIndex)

  useEffect(() => {
    setHeldIndex(null)
  }, [selectedReasoning, provider, modelId])

  const dragRail = (rect: DOMRect) => ({
    enabledIndices: ladder.enabledIndices,
    maxIndex,
    deadbandFraction: ladderDeadbandFraction(rect.height, LADDER_TRACK_INSET)
  })
  const showDragIndex = (next: number | null): void => {
    if (next === dragIndexRef.current) return
    dragIndexRef.current = next
    setDragIndex(next)
  }

  return (
    <div
      className="composer-combined-picker-ladder"
      data-disabled={interactive ? undefined : 'true'}
      onMouseEnter={interactive ? onInteract : undefined}
      // The popover's `--accent` is the generic theme accent (only shell-grok/
      // shell-cursor re-point it, to monochrome) — it is NOT the provider brand
      // hue. Bind a scoped `--ladder-accent` to the provider's `:root` brand
      // colour so the track/shimmer/sparkles emerge in that hue, falling back to
      // the theme accent for any unknown provider.
      style={
        {
          '--ladder-accent': showReasoningFx
            ? `var(--provider-${providerHueClass}-color, var(--accent))`
            : 'var(--text-secondary)'
        } as React.CSSProperties
      }
    >
      <div
        className="composer-combined-picker-ladder-value"
        data-ultracode={displayIndex === 6 ? 'true' : undefined}
        data-ultratask={displayIndex === 7 ? 'true' : undefined}
        data-tier={fxTier ?? undefined}
      >
        {currentLabel}
      </div>
      <div
        ref={trackRef}
        className="composer-combined-picker-ladder-track"
        data-dragging={dragIndex !== null ? 'true' : undefined}
        data-fx-active={fxProfile.active ? 'true' : undefined}
        style={
          {
            '--ladder-fx-strength': fxProfile.strength,
            '--ladder-fill-height': fillHeight
          } as React.CSSProperties
        }
        role="slider"
        tabIndex={interactive ? 0 : -1}
        aria-label="Reasoning effort"
        aria-valuemin={0}
        aria-valuemax={maxIndex}
        aria-valuenow={displayIndex}
        aria-valuetext={currentLabel}
        aria-disabled={interactive ? undefined : true}
        title={
          interactive
            ? undefined
            : (ladder.disabledReason ??
              unavailablePresentation?.disabledReason ??
              'Reasoning is fixed for this model')
        }
        onFocus={interactive ? onInteract : undefined}
        onPointerDown={(event) => {
          if (!interactive) return
          onInteract()
          draggingRef.current = true
          try {
            event.currentTarget.setPointerCapture(event.pointerId)
          } catch {
            /* setPointerCapture can throw on stale pointer ids; ignore. */
          }
          const rect = event.currentTarget.getBoundingClientRect()
          const fraction = ladderPointerFraction(event.clientY, rect, LADDER_TRACK_INSET)
          setHoverIndex(null)
          showDragIndex(stepLadderDrag(null, { type: 'press', fraction }, dragRail(rect)).dragIndex)
        }}
        onPointerMove={(event) => {
          if (!interactive) return
          const rect = event.currentTarget.getBoundingClientRect()
          const fraction = ladderPointerFraction(event.clientY, rect, LADDER_TRACK_INSET)
          if (!draggingRef.current) {
            setHoverIndex(
              resolveLadderPointerStop({
                fraction,
                enabledIndices: ladder.enabledIndices,
                maxIndex
              })
            )
            return
          }
          showDragIndex(
            stepLadderDrag(dragIndexRef.current, { type: 'move', fraction }, dragRail(rect))
              .dragIndex
          )
        }}
        onPointerUp={(event) => {
          if (!draggingRef.current) return
          draggingRef.current = false
          try {
            event.currentTarget.releasePointerCapture(event.pointerId)
          } catch {
            /* releasePointerCapture can throw if capture was already lost. */
          }
          // Commit exactly the stop on screen; the release point is never
          // re-read, so letting go can't move the thumb.
          const { commitIndex } = stepLadderDrag(
            dragIndexRef.current,
            { type: 'release' },
            dragRail(event.currentTarget.getBoundingClientRect())
          )
          dragIndexRef.current = null
          setDragIndex(null)
          const value = commitIndex != null ? ladder.valueByIndex[commitIndex] : undefined
          if (value != null && value !== selectedReasoning) {
            setHeldIndex(commitIndex)
            onSelectReasoning(value)
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false
          dragIndexRef.current = null
          setDragIndex(null)
        }}
        onPointerLeave={() => setHoverIndex(null)}
      >
        <div className="composer-combined-picker-ladder-rail" aria-hidden />
        {/* Coloured gradient fill, clipped to BELOW the thumb — the hue emerges
            as effort climbs; above the thumb stays the neutral empty rail. */}
        <div
          className="composer-combined-picker-ladder-fill"
          style={{ height: fillHeight }}
          aria-hidden
        />
        {marks.length > 0 && (
          <div className="composer-combined-picker-ladder-marks" aria-hidden>
            {marks.map((mark) => (
              <span
                key={mark.index}
                className="composer-combined-picker-ladder-mark"
                data-stop={mark.index}
                data-enabled={mark.enabled ? 'true' : 'false'}
                data-reached={mark.reached ? 'true' : undefined}
                data-current={mark.current ? 'true' : undefined}
                data-target={
                  interactive && dragIndex === null && mark.enabled && hoverIndex === mark.index
                    ? 'true'
                    : undefined
                }
                style={{ bottom: ladderStopBottom(mark.index, maxIndex) }}
              />
            ))}
          </div>
        )}
        {fxProfile.active && (
          <>
            <div className="composer-combined-picker-ladder-pulse" aria-hidden />
            <div className="composer-combined-picker-ladder-shimmer" aria-hidden>
              {Array.from({ length: fxProfile.shimmerBandCount }, (_, index) => (
                <span
                  key={index}
                  className="composer-combined-picker-ladder-shimmer-band"
                  style={{
                    animationDelay: `${(-3.2 * index) / fxProfile.shimmerBandCount}s`
                  }}
                />
              ))}
            </div>
            <div className="composer-combined-picker-ladder-sparkles" aria-hidden>
              {LADDER_SPARKLES.slice(0, fxProfile.sparkleCount).map((sparkle, index) => (
                <span
                  key={index}
                  className="composer-combined-picker-ladder-sparkle"
                  style={{ left: sparkle.left, top: sparkle.top, animationDelay: sparkle.delay }}
                />
              ))}
            </div>
          </>
        )}
        <span
          className="composer-combined-picker-ladder-thumb"
          style={{ bottom: fillHeight }}
          aria-hidden
        />
      </div>
    </div>
  )
}

/** The chip's reasoning suffix ("Ultra" / "Max" / "Extra" …). The hue/shimmer
 * treatment rides CSS keyed off the trigger's data-selected-reasoning; this
 * component only adds the twinkling sparkle overlay — the full field at
 * Max/Ultra, a smaller dimmer one at Extra, none below.
 * Exported for the seat-change transcript row, which renders the SAME suffix
 * element with a CharOdometer as `children` so the tiers stay one visual. */
export function TriggerReasoningSuffix({
  text,
  sparkle,
  children
}: {
  text: string
  sparkle: ChipSparkleTier
  children?: React.ReactNode
}): React.JSX.Element {
  const sparkles =
    sparkle === 'full'
      ? CHIP_SPARKLES
      : sparkle === 'faint'
        ? FAINT_SPARKLE_INDICES.map((index) => CHIP_SPARKLES[index])
        : []
  return (
    <span className="composer-combined-picker-trigger-suffix">
      {children ?? text}
      {sparkles.length > 0 && (
        <span
          className={`composer-combined-picker-trigger-sparkles${
            sparkle === 'faint' ? ' is-faint' : ''
          }`}
          aria-hidden
        >
          {sparkles.map((s, index) => (
            <span
              key={index}
              className="composer-combined-picker-trigger-sparkle"
              style={{ left: s.left, top: s.top, animationDelay: s.delay }}
            />
          ))}
        </span>
      )}
    </span>
  )
}

export function CombinedModelPicker({
  provider,
  composerStyle,
  modelOptions,
  selectedModelId,
  onSelectModel,
  providerGroups,
  onSelectProviderModel,
  reasoningOptions,
  selectedReasoning,
  onSelectReasoning,
  codexReasoningEffort,
  claudeReasoningEffort,
  grokReasoningEffort,
  museReasoningEffort,
  cursorReasoningEffort,
  kimiThinkingEnabled,
  kimiReasoningEffort,
  fastModeCapableModelIds,
  fastModeEnabled,
  onToggleFastMode,
  disabled,
  repositionOnScroll,
  customTrigger,
  confirmAction,
  confirmActions,
  topContent,
  bottomContent,
  popoverClassName,
  dialogAriaLabel,
  onOpenChange,
  onCloseWithHighlight,
  openRequest,
  bodyOverride,
  footerContent
}: CombinedModelPickerProps): React.JSX.Element {
  const unifiedProviderGroups = providerGroups || NO_UNIFIED_PROVIDER_GROUPS
  const isUnifiedProviderPicker = unifiedProviderGroups.length > 0
  const selectedProviderGroup = isUnifiedProviderPicker
    ? unifiedProviderGroups.find((group) => group.provider === provider)
    : undefined
  const selectedFastModeCapableModelIds =
    selectedProviderGroup?.fastModeCapableModelIds || fastModeCapableModelIds
  const fastModeCapable = Boolean(
    selectedFastModeCapableModelIds && selectedFastModeCapableModelIds.has(selectedModelId)
  )
  const fastModeRowVisible = Boolean(
    selectedFastModeCapableModelIds && selectedFastModeCapableModelIds.size > 0 && onToggleFastMode
  )
  const showReasoningSidecar = true
  const hasTopContent = Boolean(topContent)
  const hasBottomContent = Boolean(bottomContent)
  const bodyOverrideActive = isUnifiedProviderPicker && Boolean(bodyOverride)
  const stackedConfirmActions = confirmActions?.length ? confirmActions : null
  const enterConfirmAction = resolveCombinedModelPickerEnterAction(
    confirmAction,
    stackedConfirmActions || undefined
  )
  const ladder = useMemo(
    () => buildLadderModel(provider, reasoningOptions),
    [provider, reasoningOptions]
  )
  const reasoningAvailability = useMemo(
    () => resolveReasoningLadderAvailability(provider, selectedModelId, ladder),
    [ladder, provider, selectedModelId]
  )
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const onOpenChangeRef = useRef(onOpenChange)
  const onCloseWithHighlightRef = useRef(onCloseWithHighlight)
  const unifiedModelRowRefs = useRef<Map<number, HTMLElement>>(new Map())
  const [open, setOpen] = useState(false)
  // Open on request from outside the trigger (see `openRequest`). Derived
  // during render rather than in an effect, so the popover opens in the same
  // pass that delivered the request.
  const [handledOpenRequest, setHandledOpenRequest] = useState(openRequest)
  if (openRequest !== handledOpenRequest) {
    setHandledOpenRequest(openRequest)
    if (openRequest !== undefined && !disabled) setOpen(true)
  }
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const [focusedColumn, setFocusedColumn] = useState<CombinedModelPickerColumn>('model')
  const [providerHighlight, setProviderHighlight] = useState(0)
  const [modelHighlight, setModelHighlight] = useState(0)
  const [activeOllamaProviderId, setActiveOllamaProviderId] = useState<string | null>(null)
  // Why the highlight last moved, so the reveal effect below can tell a row the
  // user navigated to from the row their cursor is already resting on.
  const highlightSourceRef = useRef<CombinedModelPickerHighlightSource>('navigation')
  // The provider tab the user is browsing, or null to follow the current
  // model's provider. Reset to null on close and on every committed selection
  // change, so the picker always opens on the model in use.
  const [browsedProviderTab, setBrowsedProviderTab] = useState<ProviderId | null>(null)
  // Which way the list should arrive from on a tab switch (the rail is ordered).
  const [tabEnterDirection, setTabEnterDirection] = useState<'up' | 'down' | null>(null)
  const [favouritesTabActive, setFavouritesTabActive] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [favouriteKeys, setFavouriteKeys] = useState<string[]>(() => readFavouriteModelKeys())
  const favouriteKeySet = useMemo(() => new Set(favouriteKeys), [favouriteKeys])

  useEffect(() => {
    return subscribeFavouriteModelKeys(() => {
      setFavouriteKeys(readFavouriteModelKeys())
    })
  }, [])
  // Per-tab scroll positions for the current open cycle.
  const providerTabScrollRef = useRef<Map<ProviderId, number>>(new Map())
  const providerTabsRef = useRef<HTMLDivElement | null>(null)
  const tabPanelRowsRef = useRef<HTMLDivElement | null>(null)
  const providerTabDomId = useId()
  const resetSignatureRef = useRef<string | null>(null)

  const activeProviderTab = isUnifiedProviderPicker
    ? resolveActiveProviderTab(unifiedProviderGroups, browsedProviderTab, provider)
    : null
  const activeProviderGroup = activeProviderTab
    ? unifiedProviderGroups.find((group) => group.provider === activeProviderTab)
    : undefined
  const activeTabSections = useMemo(
    () => (activeProviderGroup ? buildProviderTabSections(activeProviderGroup) : []),
    [activeProviderGroup]
  )
  const isSearchingModels = isUnifiedProviderPicker && searchQuery.trim().length > 0
  const groupedCardSections = useMemo<
    Array<{
      id: string
      label: string | null
      hueClass: string | null
      isCloud: boolean
      rows: GroupedModelPickerRow[]
    }>
  >(() => {
    if (!isUnifiedProviderPicker) return []
    if (isSearchingModels) {
      const rows: GroupedModelPickerRow[] = []
      for (const group of unifiedProviderGroups) {
        const providerName = group.label || getProviderName(group.provider)
        const grouped = groupModelOptionsByWireId({
          provider: group.provider,
          options: group.modelOptions,
          selectedProvider: provider,
          selectedModelId,
          fastModeCapableModelIds: group.fastModeCapableModelIds
        })
        for (const row of grouped) {
          if (matchesModelSearch({ row, providerName, query: searchQuery })) {
            rows.push(row)
          }
        }
      }
      return [{ id: 'search', label: null, hueClass: null, isCloud: false, rows }]
    }
    if (favouritesTabActive) {
      const rows: GroupedModelPickerRow[] = []
      for (const group of unifiedProviderGroups) {
        const grouped = groupModelOptionsByWireId({
          provider: group.provider,
          options: group.modelOptions,
          selectedProvider: provider,
          selectedModelId,
          fastModeCapableModelIds: group.fastModeCapableModelIds
        })
        for (const row of grouped) {
          if (isFavouriteModel(favouriteKeySet, row.provider, row.wireModelId)) {
            rows.push(row)
          }
        }
      }
      return [{ id: 'favourites', label: null, hueClass: null, isCloud: false, rows }]
    }
    if (!activeProviderGroup) return []
    return activeTabSections.map((section) => ({
      id: section.id,
      label: section.label,
      hueClass: section.hueClass,
      isCloud: section.isCloud,
      rows: groupModelOptionsByWireId({
        provider: activeProviderGroup.provider,
        options: section.options,
        selectedProvider: provider,
        selectedModelId,
        fastModeCapableModelIds: activeProviderGroup.fastModeCapableModelIds
      })
    }))
  }, [
    isUnifiedProviderPicker,
    isSearchingModels,
    favouritesTabActive,
    unifiedProviderGroups,
    provider,
    selectedModelId,
    searchQuery,
    favouriteKeySet,
    activeProviderGroup,
    activeTabSections
  ])
  const unifiedModelEntries = useMemo<UnifiedModelEntry[]>(
    () =>
      groupedCardSections.flatMap((section) =>
        section.rows.map((row) => ({
          provider: row.provider,
          option: row.primaryOption
        }))
      ),
    [groupedCardSections]
  )
  const activeProviderTabIndex = activeProviderTab
    ? unifiedProviderGroups.findIndex((group) => group.provider === activeProviderTab)
    : -1

  // Switch the rail. Browsing never commits: the list shows the other
  // provider's models, and the reasoning column keeps describing the model in
  // use until a row is actually picked.
  const selectProviderTab = (next: ProviderId | null): void => {
    if (!next) return
    if (next === activeProviderTab && !favouritesTabActive) return
    setFavouritesTabActive(false)
    const order = unifiedProviderGroups.map((group) => group.provider)
    setTabEnterDirection(
      order.indexOf(next) > order.indexOf(activeProviderTab as ProviderId) ? 'down' : 'up'
    )
    setBrowsedProviderTab(next)
    const nextGroup = unifiedProviderGroups.find((group) => group.provider === next)
    const nextEntries = nextGroup
      ? flattenProviderTabEntries(next, buildProviderTabSections(nextGroup))
      : []
    // The tab-switch layout effect owns the scroll, so the reveal effect must
    // not also chase the highlight.
    highlightSourceRef.current = 'pointer'
    setModelHighlight(
      nextEntries.findIndex(
        (entry) => entry.provider === provider && entry.option.id === selectedModelId
      )
    )
  }

  useEffect(() => {
    if (disabled && open) setOpen(false)
  }, [disabled, open])

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  }, [onOpenChange])

  useEffect(() => {
    onCloseWithHighlightRef.current = onCloseWithHighlight
  }, [onCloseWithHighlight])

  /**
   * Snapshot of the highlighted row. Kept in a ref so the close effect
   * below doesn't need `modelHighlight` as a dep — listing it there
   * would re-run the close check on every arrow-key press.
   *
   * This effect is declared BEFORE the open/close effect on purpose:
   * effects fire in declaration order within a commit, so when a
   * highlight move and a close land together the snapshot is already
   * current by the time the close reads it.
   */
  const highlightSnapshotRef = useRef<UnifiedModelEntry | null>(null)
  useEffect(() => {
    highlightSnapshotRef.current = isUnifiedProviderPicker
      ? (unifiedModelEntries[modelHighlight] ?? null)
      : null
  }, [isUnifiedProviderPicker, unifiedModelEntries, modelHighlight])

  const wasOpenRef = useRef(false)
  useEffect(() => {
    onOpenChangeRef.current?.(open)
    // The highlight-reset effect only runs while open, so `modelHighlight`
    // still holds the last row the user was on by the time we get here.
    if (wasOpenRef.current && !open) {
      onCloseWithHighlightRef.current?.(highlightSnapshotRef.current)
    }
    wasOpenRef.current = open
    if (!open) {
      // Browsing is per open cycle: the next open starts on the model in use.
      setBrowsedProviderTab(null)
      setTabEnterDirection(null)
      setFavouritesTabActive(false)
      setSearchQuery('')
      providerTabScrollRef.current.clear()
    }
  }, [open])

  // A tab switch restores where the user left that tab this open cycle, or
  // centres the current model when it lives there. Layout effect, so the new
  // list never paints at the wrong offset first.
  useLayoutEffect(() => {
    if (!open || !activeProviderTab) return
    const rows = tabPanelRowsRef.current
    if (rows) {
      const remembered = providerTabScrollRef.current.get(activeProviderTab)
      const selectedRow = rows.querySelector<HTMLElement>(
        '.composer-combined-picker-row.is-selected'
      )
      rows.scrollTop =
        remembered ??
        (selectedRow
          ? Math.max(0, selectedRow.offsetTop - (rows.clientHeight - selectedRow.offsetHeight) / 2)
          : 0)
    }
    providerTabsRef.current
      ?.querySelector<HTMLElement>('.composer-combined-picker-provider-tab.is-active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeProviderTab, open, position])

  useEffect(() => {
    if (!open || !isUnifiedProviderPicker || focusedColumn !== 'model') return
    if (
      !shouldScrollHighlightedRowIntoView({
        highlightSource: highlightSourceRef.current,
        modelHighlight
      })
    ) {
      return
    }
    const frame = window.requestAnimationFrame(() => {
      unifiedModelRowRefs.current
        .get(modelHighlight)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [focusedColumn, isUnifiedProviderPicker, modelHighlight, open])

  const ollamaProviderGroups = useMemo(
    () =>
      !isUnifiedProviderPicker && provider === 'ollama'
        ? buildOllamaProviderGroups(modelOptions)
        : [],
    [isUnifiedProviderPicker, modelOptions, provider]
  )
  const isOllamaProviderPicker = provider === 'ollama' && ollamaProviderGroups.length > 0

  const selectedModelOption = modelOptions.find((option) => option.id === selectedModelId) ||
    // Show the real id when it isn't in the list (e.g. a server-hydrated or
    // since-dropped model id from a saved preset) rather than silently
    // mislabeling it as the first option. Fall back to the first option only
    // when no id is set at all.
    //
    // The id is humanised, not printed raw: this branch is reached whenever the
    // option list is empty — for Pi that is simply "no upstream key configured
    // yet" — and it was rendering the bare wire id, so the trigger read
    // "Pi mistral/devstral-2512". `humaniseModelId` returns the id unchanged
    // when it knows nothing about it, so an unrecognised id is no worse off.
    (selectedModelId
      ? {
          id: selectedModelId,
          label: humaniseModelId(provider, providerModelWireId(selectedModelId)),
          connectionLabel: parseProviderModelRoute(selectedModelId) ? 'Connection unavailable' : undefined
        }
      : modelOptions[0]) || {
      id: selectedModelId,
      label: humaniseModelId(provider, selectedModelId)
    }

  const selectedOllamaProviderId = useMemo(() => {
    if (!isOllamaProviderPicker) return null
    return (
      ollamaProviderGroups.find((group) =>
        group.models.some((option) => option.id === selectedModelOption.id)
      )?.id ||
      ollamaProviderGroups[0]?.id ||
      null
    )
  }, [isOllamaProviderPicker, ollamaProviderGroups, selectedModelOption.id])

  const activeOllamaProviderGroup = useMemo(() => {
    if (!isOllamaProviderPicker) return null
    const activeId = activeOllamaProviderId || selectedOllamaProviderId
    return (
      ollamaProviderGroups.find((group) => group.id === activeId) || ollamaProviderGroups[0] || null
    )
  }, [
    activeOllamaProviderId,
    isOllamaProviderPicker,
    ollamaProviderGroups,
    selectedOllamaProviderId
  ])

  const visibleModelOptions = isUnifiedProviderPicker
    ? unifiedModelEntries.map((entry) => entry.option)
    : isOllamaProviderPicker && activeOllamaProviderGroup
      ? activeOllamaProviderGroup.models
      : modelOptions

  const useClaudeShellChipLayout = composerStyle === 'claude'
  const showShellFastLabel =
    (useClaudeShellChipLayout || provider === 'cursor') && fastModeEnabled && fastModeCapable
  // Fast tier active → lightning bolt left of the model label, on EVERY shell
  // (Codex/Claude/Cursor toggles). The Codex shell keeps its bespoke monoline
  // glyph; everything else uses the app's accent-filled bolt.
  const showTriggerFastBolt = Boolean(fastModeEnabled && fastModeCapable)
  const useCodexMonolineFastBolt = composerStyle === 'codex'

  const chipText = useMemo(
    () =>
      formatComposerModelChip({
        provider,
        composerStyle,
        modelId: providerModelWireId(selectedModelOption.id),
        modelLabel: selectedModelOption.label,
        codexReasoningEffort: provider === 'codex' ? codexReasoningEffort : undefined,
        claudeReasoningEffort: provider === 'claude' ? claudeReasoningEffort : undefined,
        grokReasoningEffort: provider === 'grok' ? grokReasoningEffort : undefined,
        cursorReasoningEffort: provider === 'cursor' ? cursorReasoningEffort : undefined,
        ollamaReasoningEffort: provider === 'ollama' ? selectedReasoning : undefined,
        mistralReasoningEffort: provider === 'mistral' ? selectedReasoning : undefined,
        devinReasoningEffort: provider === 'devin' ? selectedReasoning : undefined,
        piReasoningEffort: provider === 'pi' ? selectedReasoning : undefined,
        kimiThinkingEnabled: provider === 'kimi' ? kimiThinkingEnabled : undefined,
        kimiReasoningEffort: provider === 'kimi' ? kimiReasoningEffort : undefined,
        museReasoningEffort:
          provider === 'muse' ? museReasoningEffort || selectedReasoning : undefined,
        antigravityReasoningEffort:
          provider === 'antigravity' ? selectedReasoning : undefined,
        shellFastModeActive: showShellFastLabel
      }),
    [
      provider,
      composerStyle,
      selectedModelOption.id,
      selectedModelOption.label,
      codexReasoningEffort,
      claudeReasoningEffort,
      grokReasoningEffort,
      cursorReasoningEffort,
      kimiThinkingEnabled,
      kimiReasoningEffort,
      museReasoningEffort,
      selectedReasoning,
      showShellFastLabel
    ]
  )

  const reasoningSuffix = useMemo(
    () =>
      reasoningDisplayLabel({
        provider,
        composerStyle,
        modelId: providerModelWireId(selectedModelOption.id),
        modelLabel: selectedModelOption.label,
        codexReasoningEffort: provider === 'codex' ? codexReasoningEffort : undefined,
        claudeReasoningEffort: provider === 'claude' ? claudeReasoningEffort : undefined,
        grokReasoningEffort: provider === 'grok' ? grokReasoningEffort : undefined,
        cursorReasoningEffort: provider === 'cursor' ? cursorReasoningEffort : undefined,
        ollamaReasoningEffort: provider === 'ollama' ? selectedReasoning : undefined,
        mistralReasoningEffort: provider === 'mistral' ? selectedReasoning : undefined,
        devinReasoningEffort: provider === 'devin' ? selectedReasoning : undefined,
        piReasoningEffort: provider === 'pi' ? selectedReasoning : undefined,
        kimiThinkingEnabled: provider === 'kimi' ? kimiThinkingEnabled : undefined,
        kimiReasoningEffort: provider === 'kimi' ? kimiReasoningEffort : undefined,
        museReasoningEffort:
          provider === 'muse' ? museReasoningEffort || selectedReasoning : undefined,
        antigravityReasoningEffort:
          provider === 'antigravity' ? selectedReasoning : undefined
      }),
    [
      provider,
      composerStyle,
      selectedModelOption.id,
      selectedModelOption.label,
      codexReasoningEffort,
      claudeReasoningEffort,
      grokReasoningEffort,
      cursorReasoningEffort,
      kimiThinkingEnabled,
      kimiReasoningEffort,
      museReasoningEffort,
      selectedReasoning
    ]
  )
  // AntiGravity encodes effort in the selected agy wire model
  // (`gemini-3.6-flash-high`) rather than a separate persisted setting. The
  // text suffix already derives from that id; make the CSS hook do the same
  // so it never falls back to plain shell ink while the catalogue refreshes.
  // UltraTask is presentation-only (persisted marker), so when selected it
  // wins over the wire-id-derived effort for both label and CSS hook.
  const chipReasoningValue =
    provider === 'antigravity'
      ? String(selectedReasoning).toLowerCase() === 'ultratask'
        ? 'ultraTask'
        : (antigravityEffortForModelId(selectedModelOption.id) ?? selectedReasoning)
      : selectedReasoning

  // Split chip text into "model" and "reasoning" pieces so we can
  // style them differently (model normal, reasoning muted/dimmed —
  // mirrors real Codex's `5.5 Extra High` rendering where "Extra
  // High" reads softer than "5.5").
  const chipPieces = useMemo(
    () => splitChipReasoningPieces(chipText, reasoningSuffix),
    [chipText, reasoningSuffix]
  )

  const claudeChipSegments = useMemo(() => {
    if (!useClaudeShellChipLayout) return null
    return {
      model: resolveClaudeShellModelLabel(
        provider,
        selectedModelOption.label,
        selectedModelOption.id,
        Boolean(showShellFastLabel)
      ),
      fast: showShellFastLabel ? 'Fast' : '',
      reasoning: reasoningSuffix
    }
  }, [
    useClaudeShellChipLayout,
    provider,
    selectedModelOption.id,
    selectedModelOption.label,
    showShellFastLabel,
    reasoningSuffix
  ])
  // Cloud rows resolve their upstream brand exactly like local ones: the seat
  // is still `ollama`, and every other surface (seat changes, close-outs,
  // transcript headers, the TUI projection) has always spoofed the brand here.
  // Cloud-ness is carried by OllamaCloudModelIndicator beside this label and by
  // the picker's own "Ollama Cloud" group heading, so naming the seat again was
  // redundant as well as inconsistent.
  const providerDisplayLabel =
    resolveProviderBrandLabel(provider, selectedModelOption.id) ||
    selectedProviderGroup?.label ||
    getProviderName(provider)
  const providerHueClass = modelPickerHueClass(
    provider,
    selectedModelOption.id,
    selectedModelOption.label
  )

  // Position the popover above-right of the chip when opened.
  useEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    const computePosition = (): void => {
      const trigger = triggerRef.current
      if (!trigger) return
      const rect = trigger.getBoundingClientRect()
      const popoverWidth = isUnifiedProviderPicker
        ? 416
        : hasTopContent
          ? 520
          : isOllamaProviderPicker
            ? 500
            : showReasoningSidecar
              ? 360
              : 200
      const measuredPopover = popoverRef.current?.getBoundingClientRect()
      const effectiveWidth = measuredPopover?.width || popoverWidth
      const effectiveHeight =
        measuredPopover?.height ||
        Math.min(
          hasTopContent ? 600 : isUnifiedProviderPicker ? 480 : 334,
          Math.max(1, window.innerHeight - 16)
        )
      setPosition(
        resolveCombinedPickerPosition({
          triggerRect: rect,
          popoverWidth: effectiveWidth,
          popoverHeight: effectiveHeight,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight
        })
      )
    }
    let cancelled = false
    let remeasureFrame: number | null = null
    queueMicrotask(() => {
      if (cancelled) return
      computePosition()
      remeasureFrame = window.requestAnimationFrame(() => {
        if (!cancelled) computePosition()
      })
    })
    if (!repositionOnScroll) {
      return () => {
        cancelled = true
        if (remeasureFrame != null) window.cancelAnimationFrame(remeasureFrame)
      }
    }
    // Re-anchor to the trigger while the user scrolls the surrounding list.
    window.addEventListener('scroll', computePosition, true)
    window.addEventListener('resize', computePosition)
    return () => {
      cancelled = true
      if (remeasureFrame != null) window.cancelAnimationFrame(remeasureFrame)
      window.removeEventListener('scroll', computePosition, true)
      window.removeEventListener('resize', computePosition)
    }
  }, [
    isOllamaProviderPicker,
    isUnifiedProviderPicker,
    hasTopContent,
    open,
    showReasoningSidecar,
    repositionOnScroll
  ])

  // Reset model/provider highlights only when the popover opens or the committed
  // model/provider selection changes. Parent catalog refreshes recreate
  // modelOptions/ollamaProviderGroups while the picker is open; those updates
  // must not snap Ollama browsing back to the selected model's provider.
  useEffect(() => {
    if (!open) {
      resetSignatureRef.current = null
      return
    }
    const resetSignature = getCombinedModelPickerResetSignature({
      provider,
      isOllamaProviderPicker,
      selectedModelId
    })
    if (resetSignatureRef.current === resetSignature) return
    // Only the first run of an open cycle is navigation: later runs come from a
    // committed selection, and when the mouse committed it the row is already
    // under the cursor.
    if (resetSignatureRef.current === null) highlightSourceRef.current = 'navigation'
    resetSignatureRef.current = resetSignature
    // The rail follows the committed model (open, pick, or a seat retarget), so
    // the highlight is resolved against that provider's tab, not the one being
    // browsed at the moment the selection changed.
    const homeProviderTab = isUnifiedProviderPicker
      ? resolveActiveProviderTab(unifiedProviderGroups, null, provider)
      : null
    const homeProviderGroup = homeProviderTab
      ? unifiedProviderGroups.find((group) => group.provider === homeProviderTab)
      : undefined
    const resetState = isUnifiedProviderPicker
      ? {
          providerIndex: 0,
          activeOllamaProviderId: null,
          modelIndex: Math.max(
            0,
            (homeProviderGroup
              ? flattenProviderTabEntries(
                  homeProviderGroup.provider,
                  buildProviderTabSections(homeProviderGroup)
                )
              : []
            ).findIndex(
              (entry) => entry.provider === provider && entry.option.id === selectedModelId
            )
          ),
          reasoningIndex: 0,
          focusedColumn: 'model' as CombinedModelPickerColumn
        }
      : resolveCombinedModelPickerResetState({
          isOllamaProviderPicker,
          ollamaProviderGroups,
          modelOptions,
          selectedModelId,
          selectedOllamaProviderId,
          reasoningOptions,
          selectedReasoning
        })
    const frame = window.requestAnimationFrame(() => {
      setProviderHighlight(resetState.providerIndex)
      setActiveOllamaProviderId(resetState.activeOllamaProviderId)
      setModelHighlight(resetState.modelIndex)
      setFocusedColumn(resetState.focusedColumn)
      if (isUnifiedProviderPicker) setBrowsedProviderTab(null)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [
    isOllamaProviderPicker,
    isUnifiedProviderPicker,
    modelOptions,
    ollamaProviderGroups,
    open,
    selectedModelId,
    selectedOllamaProviderId,
    reasoningOptions,
    selectedReasoning,
    unifiedProviderGroups,
    provider
  ])

  // Click-outside + Escape dismiss.
  useEffect(() => {
    if (!open) return
    const handleClick = (event: MouseEvent) => {
      const target = event.target as Node
      if (popoverRef.current?.contains(target)) return
      if (triggerRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('.composer-textarea-context-menu')) {
        return
      }
      setOpen(false)
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handleClick, true)
    document.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('mousedown', handleClick, true)
      document.removeEventListener('keydown', handleKey, true)
    }
  }, [open])

  // Arrow navigation when popover is open.
  useEffect(() => {
    if (!open) return
    const handleArrowKey = (event: KeyboardEvent) => {
      // A details view replaces the model list; arrows must not move a
      // selection the user cannot see.
      if (bodyOverrideActive) return
      const target = event.target
      const targetInsidePopover =
        target instanceof Node && Boolean(popoverRef.current?.contains(target))
      if (target !== triggerRef.current && !targetInsidePopover) return
      const interactiveTarget =
        target instanceof Element && targetInsidePopover
          ? target.closest('button, input, select, textarea, [contenteditable="true"]')
          : null
      const nativeEnterTarget =
        event.key === 'Enter' &&
        interactiveTarget?.closest('button, select, textarea, [contenteditable="true"]')
      if (event.key === 'Enter' && enterConfirmAction && !nativeEnterTarget) {
        event.preventDefault()
        runCombinedModelPickerConfirmAction(enterConfirmAction, Boolean(disabled), () =>
          setOpen(false)
        )
        return
      }
      if (interactiveTarget) {
        // Once focus has moved into an interactive child, let its native
        // keyboard behavior win. This covers the Add-participant detail fields
        // as well as the existing confirm and Fast buttons.
        return
      }
      highlightSourceRef.current = 'navigation'
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        if (focusedColumn === 'provider') {
          if (isUnifiedProviderPicker) {
            selectProviderTab(stepProviderTab(unifiedProviderGroups, activeProviderTab, 1))
          } else {
            setProviderHighlight((idx) => Math.min(ollamaProviderGroups.length - 1, idx + 1))
          }
        } else if (focusedColumn === 'model') {
          setModelHighlight((idx) => Math.min(Math.max(0, visibleModelOptions.length - 1), idx + 1))
        } else {
          // Reasoning ladder: down = lower effort. The slider commits on move.
          const enabled = ladder.enabledIndices
          if (reasoningAvailability.mutable && !disabled) {
            const pos = enabled.indexOf(
              clampedLadderIndex(provider, selectedReasoning, ladder, selectedModelId)
            )
            const value = ladder.valueByIndex[enabled[Math.max(0, pos - 1)]]
            if (value) onSelectReasoning(value)
          }
        }
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        if (focusedColumn === 'provider') {
          if (isUnifiedProviderPicker) {
            selectProviderTab(stepProviderTab(unifiedProviderGroups, activeProviderTab, -1))
          } else {
            setProviderHighlight((idx) => Math.max(0, idx - 1))
          }
        } else if (focusedColumn === 'model') {
          setModelHighlight((idx) => Math.max(0, idx - 1))
        } else {
          // Reasoning ladder: up = higher effort.
          const enabled = ladder.enabledIndices
          if (reasoningAvailability.mutable && !disabled) {
            const cur = enabled.indexOf(
              clampedLadderIndex(provider, selectedReasoning, ladder, selectedModelId)
            )
            const pos = cur < 0 ? 0 : cur
            const value = ladder.valueByIndex[enabled[Math.min(enabled.length - 1, pos + 1)]]
            if (value) onSelectReasoning(value)
          }
        }
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        if (focusedColumn === 'provider') {
          setFocusedColumn('model')
          // Entering a browsed tab lands on its first row (the current model's
          // row when this is its tab — selectProviderTab already parked it).
          if (isUnifiedProviderPicker) {
            setModelHighlight((idx) => (idx >= 0 ? idx : unifiedModelEntries.length > 0 ? 0 : -1))
          }
        } else if (focusedColumn === 'model' && reasoningAvailability.mutable) {
          setFocusedColumn('reasoning')
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        if (focusedColumn === 'reasoning') {
          setFocusedColumn('model')
        } else if (
          focusedColumn === 'model' &&
          (isOllamaProviderPicker || isUnifiedProviderPicker)
        ) {
          setFocusedColumn('provider')
        }
      } else if (event.key === 'Enter') {
        event.preventDefault()
        if (disabled) return
        if (focusedColumn === 'provider' && isUnifiedProviderPicker) {
          setFocusedColumn('model')
          setModelHighlight((idx) => (idx >= 0 ? idx : unifiedModelEntries.length > 0 ? 0 : -1))
        } else if (focusedColumn === 'provider') {
          const option = ollamaProviderGroups[providerHighlight]
          if (option) {
            setActiveOllamaProviderId(option.id)
            setModelHighlight(0)
            setFocusedColumn('model')
          }
        } else if (focusedColumn === 'model') {
          const unifiedEntry = isUnifiedProviderPicker ? unifiedModelEntries[modelHighlight] : null
          const option = unifiedEntry?.option || visibleModelOptions[modelHighlight]
          if (option && !option.disabled) {
            if (unifiedEntry) {
              onSelectProviderModel?.(unifiedEntry.provider, option.id)
            } else {
              onSelectModel(option.id)
            }
          }
        } else {
          if (!reasoningAvailability.mutable) return
          // Reasoning ladder: Enter confirms exactly what the thumb shows (the
          // clamped stop), never a stale row index. Up/Down/drag already commit
          // on every move, so this is effectively a no-op re-commit.
          const value =
            ladder.valueByIndex[
              clampedLadderIndex(provider, selectedReasoning, ladder, selectedModelId)
            ]
          if (value) onSelectReasoning(value)
        }
      }
    }
    document.addEventListener('keydown', handleArrowKey, true)
    return () => {
      document.removeEventListener('keydown', handleArrowKey, true)
    }
  }, [
    open,
    bodyOverrideActive,
    focusedColumn,
    isOllamaProviderPicker,
    isUnifiedProviderPicker,
    ollamaProviderGroups,
    reasoningOptions,
    reasoningAvailability,
    showReasoningSidecar,
    modelHighlight,
    providerHighlight,
    onSelectModel,
    onSelectProviderModel,
    onSelectReasoning,
    visibleModelOptions,
    disabled,
    ladder,
    provider,
    selectedReasoning,
    selectedModelId,
    unifiedModelEntries,
    unifiedProviderGroups,
    activeProviderTab,
    selectProviderTab,
    enterConfirmAction
  ])

  const popoverContent = open && position && (
    <div
      ref={popoverRef}
      className={`composer-combined-picker-popover provider-${provider} shell-${composerStyle} ${
        isOllamaProviderPicker ? 'is-ollama-model-picker' : ''
      } ${isUnifiedProviderPicker ? 'is-unified-provider-picker is-unified-card-picker' : ''} ${
        hasTopContent ? 'has-top-content' : ''
      } ${hasBottomContent ? 'has-bottom-content' : ''} ${
        bodyOverrideActive ? 'has-body-override' : ''
      } ${popoverClassName || ''}`}
      style={{
        position: 'fixed',
        left: `${position.left}px`,
        top: `${position.top}px`,
        ...(isUnifiedProviderPicker
          ? ({
              '--picker-provider-accent': `var(--provider-${providerHueClass}-color, var(--accent))`
            } as React.CSSProperties)
          : {})
      }}
      role="dialog"
      aria-label={dialogAriaLabel || 'Choose provider, model, reasoning level, and speed'}
    >
      {hasTopContent && (
        <div className="composer-combined-picker-top-content">{topContent}</div>
      )}
      {isUnifiedProviderPicker &&
        hasBottomContent &&
        !(popoverClassName || '').includes('is-ensemble-add-participant') && (
          <div className="tw-picker-seat-strip-host">{bottomContent}</div>
        )}
      {isOllamaProviderPicker && (
        <div
          className={`composer-combined-picker-column composer-combined-picker-providers ${focusedColumn === 'provider' ? 'is-focused' : ''}`}
        >
          <div className="composer-combined-picker-column-header">Provider</div>
          {ollamaProviderGroups.map((group, idx) => {
            const active = group.id === activeOllamaProviderGroup?.id
            return (
              <button
                key={group.id}
                type="button"
                className={`composer-combined-picker-row composer-combined-picker-provider-row ${active ? 'is-selected' : ''} ${idx === providerHighlight && focusedColumn === 'provider' ? 'is-highlighted' : ''}`}
                data-ollama-provider-class={group.providerClass}
                data-provider-hue={group.providerClass}
                style={{
                  '--model-row-accent': `var(--provider-${group.providerClass}-color, var(--accent))`
                } as React.CSSProperties}
                disabled={disabled}
                onMouseEnter={() => {
                  highlightSourceRef.current = 'pointer'
                  setFocusedColumn('provider')
                  setProviderHighlight(idx)
                }}
                onClick={() => {
                  if (disabled) return
                  highlightSourceRef.current = 'navigation'
                  setActiveOllamaProviderId(group.id)
                  setProviderHighlight(idx)
                  setModelHighlight(0)
                  setFocusedColumn('model')
                }}
              >
                <span className="composer-combined-picker-row-label">
                  {group.isCloud ? (
                    <OllamaCloudIcon
                      className="composer-combined-picker-provider-cloud-icon"
                      decorative
                    />
                  ) : (
                    <span className="composer-combined-picker-provider-swatch" aria-hidden />
                  )}
                  <span>{group.label}</span>
                </span>
                <span className="composer-combined-picker-provider-count">
                  {group.models.length}
                </span>
              </button>
            )
          })}
        </div>
      )}
      {isUnifiedProviderPicker && !bodyOverrideActive && (
        <div
          ref={providerTabsRef}
          className={`tw-picker-provider-bar composer-combined-picker-provider-tabs ${
            focusedColumn === 'provider' ? 'is-focused' : ''
          }`}
          role="tablist"
          aria-orientation="horizontal"
          aria-label="Providers"
          style={
            {
              '--provider-tab-active-index': Math.max(0, activeProviderTabIndex)
            } as React.CSSProperties
          }
        >
          <button
            type="button"
            role="tab"
            aria-selected={favouritesTabActive && !isSearchingModels}
            className={`tw-picker-provider-bar-tab is-favourites-tab${
              favouritesTabActive && !isSearchingModels ? ' is-active' : ''
            }`}
            title="Favourites"
            aria-label="Favourites"
            disabled={disabled}
            onClick={() => {
              setFocusedColumn('provider')
              setFavouritesTabActive(true)
              setSearchQuery('')
            }}
          >
            <span className="tw-picker-favourites-star-glyph" aria-hidden>
              ★
            </span>
          </button>
          <span className="tw-picker-provider-bar-divider" aria-hidden />
          {unifiedProviderGroups.map((group) => {
            const tabActive =
              !favouritesTabActive && !isSearchingModels && group.provider === activeProviderTab
            const tabCurrent = group.provider === provider
            const label = group.label || getProviderName(group.provider)
            const titleLines = [label, group.pauseLabel, group.rerouteLabel].filter(Boolean)
            return (
              <button
                key={group.provider}
                id={`${providerTabDomId}-tab-${group.provider}`}
                type="button"
                role="tab"
                aria-selected={tabActive}
                aria-controls={`${providerTabDomId}-panel`}
                className={`tw-picker-provider-bar-tab composer-combined-picker-provider-tab${
                  tabActive ? ' is-active' : ''
                }${tabCurrent ? ' is-current' : ''}${group.pauseLabel ? ' is-paused' : ''}`}
                data-provider-tab={group.provider}
                style={
                  {
                    '--tab-accent': `var(--provider-${group.provider}-color, var(--accent))`
                  } as React.CSSProperties
                }
                disabled={disabled}
                title={titleLines.join('\n')}
                aria-label={group.pauseLabel ? `${label} · paused` : label}
                onClick={() => {
                  setFocusedColumn('provider')
                  setSearchQuery('')
                  selectProviderTab(group.provider)
                }}
              >
                <ProviderBrandLogoIcon
                  provider={group.provider}
                  wrapperClassName="composer-combined-picker-provider-tab-icon"
                />
              </button>
            )
          })}
        </div>
      )}
      {isUnifiedProviderPicker && !bodyOverrideActive && (
        <div className="tw-picker-search-row">
          <svg
            className="tw-picker-search-icon"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
            focusable="false"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            className="tw-picker-search-input"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value)
              setModelHighlight(0)
            }}
            placeholder="Search models..."
            aria-label="Search models"
            disabled={disabled}
          />
          {searchQuery && (
            <button
              type="button"
              className="tw-picker-search-clear"
              aria-label="Clear model search"
              onClick={() => setSearchQuery('')}
            >
              ×
            </button>
          )}
        </div>
      )}
      {/* A details view stands in for the model list, which stays mounted
          but hidden (49-picker-roster-strip.css) so closing the view keeps
          its scroll position and highlight. */}
      {bodyOverrideActive && <div className="tw-picker-body-override">{bodyOverride}</div>}
      <div
        className={`composer-combined-picker-column composer-combined-picker-models ${
          isUnifiedProviderPicker ? 'is-unified-model-list is-provider-tab-panel' : ''
        } ${focusedColumn === 'model' ? 'is-focused' : ''}`}
        {...(isUnifiedProviderPicker && activeProviderGroup
          ? {
              id: `${providerTabDomId}-panel`,
              role: 'tabpanel',
              'aria-labelledby': `${providerTabDomId}-tab-${activeProviderGroup.provider}`,
              style: {
                '--model-provider-accent': `var(--provider-${activeProviderGroup.provider}-color, var(--accent))`
              } as React.CSSProperties
            }
          : {})}
      >
        {!isUnifiedProviderPicker && (
          <div className="composer-combined-picker-column-header">Model</div>
        )}
        {isUnifiedProviderPicker ? (
          activeProviderGroup || favouritesTabActive || isSearchingModels ? (
            <>
              <div
                className="tw-picker-section-header"
                style={
                  {
                    '--section-accent': isSearchingModels
                      ? `var(--provider-${providerHueClass}-color, var(--accent))`
                      : favouritesTabActive
                        ? '#f5b942'
                        : activeProviderGroup
                          ? `var(--provider-${activeProviderGroup.provider}-color, var(--accent))`
                          : 'var(--accent)'
                  } as React.CSSProperties
                }
              >
                <span className="tw-picker-section-title">
                  {isSearchingModels
                    ? 'Search results'
                    : favouritesTabActive
                      ? 'Favourites'
                      : activeProviderGroup?.label ||
                        (activeProviderGroup ? getProviderName(activeProviderGroup.provider) : '')}
                </span>
                {!isSearchingModels &&
                  !favouritesTabActive &&
                  activeProviderGroup &&
                  getProviderDescription(activeProviderGroup.provider) && (
                    <span className="tw-picker-section-subtitle">
                    {getProviderDescription(activeProviderGroup.provider)}
                    </span>
                  )}
                {!isSearchingModels && !favouritesTabActive && activeProviderGroup?.pauseLabel && (
                  <span
                    className="composer-provider-paused-pill"
                    title={[activeProviderGroup.pauseLabel, activeProviderGroup.rerouteLabel]
                      .filter(Boolean)
                      .join('\n')}
                  >
                    Paused
                  </span>
                )}
              </div>
              <div
                key={
                  isSearchingModels
                    ? 'search'
                    : favouritesTabActive
                      ? 'favourites'
                      : activeProviderGroup?.provider || 'empty'
                }
                ref={tabPanelRowsRef}
                className="composer-combined-picker-tab-panel-rows"
                data-enter={tabEnterDirection ?? undefined}
                onScroll={(event) => {
                  if (!isSearchingModels && !favouritesTabActive && activeProviderGroup) {
                    providerTabScrollRef.current.set(
                      activeProviderGroup.provider,
                      event.currentTarget.scrollTop
                    )
                  }
                }}
              >
                {unifiedModelEntries.length === 0 && (
                  <div className="composer-combined-picker-tab-panel-empty">
                    {isSearchingModels
                      ? `No models matching “${searchQuery.trim()}”`
                      : favouritesTabActive
                        ? 'Star models to pin them to Favourites'
                        : emptyProviderModelsLabel(activeProviderGroup?.provider)}
                  </div>
                )}
                {groupedCardSections.map((section, sectionIndex) => {
                  const sectionOffset = groupedCardSections
                    .slice(0, sectionIndex)
                    .reduce((count, item) => count + item.rows.length, 0)
                  return (
                    <Fragment key={section.id}>
                      {section.label && (
                        <div
                          className="composer-combined-picker-tab-panel-subhead"
                          style={
                            {
                              '--composer-ollama-brand-color': `var(--provider-${
                                section.hueClass || activeProviderGroup?.provider || provider
                              }-color, var(--provider-${activeProviderGroup?.provider || provider}-color, var(--accent)))`
                            } as React.CSSProperties
                          }
                        >
                          {section.isCloud ? (
                            <OllamaCloudIcon
                              className="composer-combined-picker-provider-cloud-icon"
                              decorative
                            />
                          ) : (
                            <span
                              className="composer-combined-picker-provider-swatch"
                              aria-hidden
                            />
                          )}
                          <span>{section.label}</span>
                          <span className="composer-combined-picker-provider-count">
                            {section.rows.length}
                          </span>
                        </div>
                      )}
                      {section.rows.map((row, optionIndex) => {
                        const rowIndex = sectionOffset + optionIndex
                        const option = row.primaryOption
                        const selected = row.isSelected
                        const starred = isFavouriteModel(
                          favouriteKeySet,
                          row.provider,
                          row.wireModelId
                        )
                        const rowHueClass = modelPickerHueClass(
                          row.provider,
                          option.id,
                          option.label
                        )
                        const rowDisabled = Boolean(disabled || option.disabled)
                        return (
                          <div
                            ref={(node) => {
                              if (node) unifiedModelRowRefs.current.set(rowIndex, node)
                              else unifiedModelRowRefs.current.delete(rowIndex)
                            }}
                            key={row.key}
                            role="button"
                            tabIndex={rowDisabled ? -1 : 0}
                            className={`tw-picker-model-card composer-combined-picker-row ${
                              selected ? 'is-selected' : ''
                            } ${option.disabled ? 'is-disabled' : ''} ${
                              rowIndex === modelHighlight && focusedColumn === 'model'
                                ? 'is-highlighted'
                                : ''
                            }`}
                            data-provider-model={`${row.provider}:${option.id}`}
                            data-ollama-cloud-model={
                              row.provider === 'ollama' && isOllamaCloudModelId(option.id)
                                ? 'true'
                                : undefined
                            }
                            data-provider-hue={rowHueClass}
                            style={modelPickerAccentStyle(row.provider, option.id, option.label)}
                            aria-disabled={rowDisabled || undefined}
                            aria-pressed={selected}
                            title={
                              option.disabled ? option.disabledReason || 'Unavailable' : undefined
                            }
                            onMouseEnter={() => {
                              highlightSourceRef.current = 'pointer'
                              setFocusedColumn('model')
                              setModelHighlight(rowIndex)
                            }}
                            onKeyDown={(event) => {
                              if (rowDisabled) return
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault()
                                onSelectProviderModel?.(row.provider, option.id)
                              }
                            }}
                            onClick={() => {
                              if (rowDisabled) return
                              onSelectProviderModel?.(row.provider, option.id)
                            }}
                          >
                            <div className="tw-picker-model-card-top">
                              <ProviderBrandLogoIcon
                                provider={row.provider}
                                accentProvider={rowHueClass}
                                wrapperClassName="tw-picker-model-card-brand"
                              />
                              <span className="tw-picker-model-card-label">{option.label}</span>
                              <span className="tw-picker-model-card-meta">
                                {row.contextWindowLabel && (
                                  <span className="tw-picker-ctx-badge">
                                    {row.contextWindowLabel}
                                  </span>
                                )}
                                <OllamaCloudModelIndicator
                                  provider={row.provider}
                                  modelId={option.id}
                                />
                                {option.retiresAt && (
                                  <span
                                    className="composer-combined-picker-retirement-pill"
                                    title={`Retiring ${formatRetirementLabel(option.retiresAt)}`}
                                    aria-label={`Retiring ${formatRetirementLabel(option.retiresAt)}`}
                                  >
                                    <RetirementClockIcon />
                                    <span className="composer-combined-picker-retirement-date">
                                      {formatRetirementLabel(option.retiresAt)}
                                    </span>
                                  </span>
                                )}
                                {row.supportsFast && (
                                  <span
                                    className="composer-combined-picker-fast-indicator"
                                    title="Supports Fast mode"
                                    aria-label="Supports Fast mode"
                                  >
                                    {useCodexMonolineFastBolt ? (
                                      <CodexFastBoltIcon className="codex-fast-bolt-icon" />
                                    ) : (
                                      <FastBoltIcon />
                                    )}
                                  </span>
                                )}
                                {row.requiresApiKey && <ModelApiKeyIndicator />}
                                {selected && (
                                  <span className="tw-picker-model-card-check" aria-hidden>
                                    ✓
                                  </span>
                                )}
                                <button
                                  type="button"
                                  className={`tw-picker-star-btn${starred ? ' is-starred' : ''}`}
                                  aria-label={
                                    starred
                                      ? `Remove ${option.label} from Favourites`
                                      : `Add ${option.label} to Favourites`
                                  }
                                  aria-pressed={starred}
                                  title={starred ? 'Remove from Favourites' : 'Add to Favourites'}
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    setFavouriteKeys((prev) =>
                                      toggleFavouriteModelKey(prev, row.provider, row.wireModelId)
                                    )
                                  }}
                                >
                                  {starred ? '★' : '☆'}
                                </button>
                              </span>
                            </div>
                            {row.connections.length > 0 && (
                              <div className="tw-picker-account-pills">
                                {row.connections.map((conn, connIdx) => {
                                  const activeConn = selected ? conn.isSelected : connIdx === 0
                                  return (
                                    <button
                                      key={conn.option.id}
                                      type="button"
                                      className={`tw-picker-account-pill${
                                        activeConn ? ' is-active' : ''
                                      }`}
                                      disabled={Boolean(disabled || conn.disabled)}
                                      title={
                                        conn.disabled
                                          ? conn.option.disabledReason || 'Unavailable'
                                          : `Use ${conn.label}`
                                      }
                                      onClick={(event) => {
                                        event.stopPropagation()
                                        if (disabled || conn.disabled) return
                                        onSelectProviderModel?.(row.provider, conn.option.id)
                                      }}
                                    >
                                      <span className="tw-picker-account-dot" aria-hidden />
                                      <span>{conn.label}</span>
                                    </button>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </Fragment>
                  )
                })}
              </div>
            </>
          ) : null
        ) : (
          <>
            {visibleModelOptions.length === 0 && (
              <div
                className="composer-combined-picker-row"
                style={{
                  cursor: 'default',
                  color: 'var(--text-tertiary)',
                  fontStyle: 'italic'
                }}
              >
                <span className="composer-combined-picker-row-label">
                  {emptyProviderModelsLabel(provider)}
                </span>
              </div>
            )}
            {visibleModelOptions.map((option, idx) => {
              const supportsFast = Boolean(
                fastModeCapableModelIds && fastModeCapableModelIds.has(option.id)
              )
              // Single-provider view: every row belongs to the picker's provider.
              const route = parseProviderModelRoute(option.id)
              const requiresApiKey = route ? route.source === 'api-key' : modelRequiresApiKey(provider, option.id)
              const rowHueClass = modelPickerHueClass(provider, option.id, option.label)
              return (
                <button
                  key={option.id}
                  type="button"
                  className={`composer-combined-picker-row ${
                    option.id === selectedModelId ? 'is-selected' : ''
                  } ${option.disabled ? 'is-disabled' : ''} ${
                    idx === modelHighlight && focusedColumn === 'model' ? 'is-highlighted' : ''
                  }`}
                  data-provider-hue={rowHueClass}
                  data-ollama-cloud-model={
                    provider === 'ollama' && isOllamaCloudModelId(option.id)
                      ? 'true'
                      : undefined
                  }
                  style={modelPickerAccentStyle(provider, option.id, option.label)}
                  disabled={Boolean(disabled || option.disabled)}
                  aria-pressed={option.id === selectedModelId}
                  title={option.disabled ? option.disabledReason || 'Unavailable' : undefined}
                  onMouseEnter={() => {
                    highlightSourceRef.current = 'pointer'
                    setFocusedColumn('model')
                    setModelHighlight(idx)
                  }}
                  onClick={() => {
                    if (disabled || option.disabled) return
                    onSelectModel(option.id)
                    if (isOllamaProviderPicker) {
                      const parentGroup = ollamaProviderGroups.find((group) =>
                        group.models.some((model) => model.id === option.id)
                      )
                      if (parentGroup) setActiveOllamaProviderId(parentGroup.id)
                    }
                  }}
                >
                  <span className="composer-combined-picker-row-label">
                    {option.label}
                    {option.connectionLabel && <small style={{ display: 'block', opacity: 0.75 }}>{option.connectionLabel}</small>}
                  </span>
                  <OllamaCloudModelIndicator provider={provider} modelId={option.id} />
                  {option.retiresAt && (
                    <span
                      className="composer-combined-picker-retirement-pill"
                      title={`Retiring ${formatRetirementLabel(option.retiresAt)}`}
                      aria-label={`Retiring ${formatRetirementLabel(option.retiresAt)}`}
                    >
                      <RetirementClockIcon />
                      <span className="composer-combined-picker-retirement-date">
                        {formatRetirementLabel(option.retiresAt)}
                      </span>
                    </span>
                  )}
                  {supportsFast && (
                    <span
                      className="composer-combined-picker-fast-indicator"
                      title="Supports Fast mode"
                      aria-label="Supports Fast mode"
                    >
                      {useCodexMonolineFastBolt ? (
                        <CodexFastBoltIcon className="codex-fast-bolt-icon" />
                      ) : (
                        <FastBoltIcon />
                      )}
                    </span>
                  )}
                  {requiresApiKey && <ModelApiKeyIndicator />}
                  {option.id === selectedModelId && (
                    <span className="composer-combined-picker-check" aria-hidden>
                      ✓
                    </span>
                  )}
                </button>
              )
            })}
          </>
        )}
      </div>
      {showReasoningSidecar && isUnifiedProviderPicker && !bodyOverrideActive && (
        <>
          <HorizontalReasoningSlider
            provider={provider}
            modelId={selectedModelOption.id}
            modelLabel={selectedModelOption.label}
            ladder={ladder}
            selectedIndex={clampedLadderIndex(provider, selectedReasoning, ladder, selectedModelId)}
            selectedReasoning={selectedReasoning}
            defaultReasoningValue={selectedModelOption.defaultReasoningEffort}
            onSelectReasoning={onSelectReasoning}
            disabled={Boolean(disabled || !reasoningAvailability.mutable)}
            unavailablePresentation={reasoningAvailability.unavailablePresentation}
            fastModeRowVisible={fastModeRowVisible}
            fastModeCapable={fastModeCapable}
            fastModeEnabled={fastModeEnabled}
            useCodexMonolineFastBolt={useCodexMonolineFastBolt}
            onToggleFastMode={onToggleFastMode}
            onInteract={() => setFocusedColumn('reasoning')}
          />
          {(stackedConfirmActions || confirmAction) && (
            <div className="tw-picker-card-footer">
              <div className="tw-picker-card-footer-actions">
                {stackedConfirmActions ? (
                  stackedConfirmActions.map((action, index) => (
                    <CombinedModelPickerConfirmButton
                      key={`${action.label}:${index}`}
                      action={action}
                      disabled={disabled}
                      onConfirmed={() => setOpen(false)}
                    />
                  ))
                ) : confirmAction ? (
                  <CombinedModelPickerConfirmButton
                    action={confirmAction}
                    disabled={disabled}
                    onConfirmed={() => setOpen(false)}
                  />
                ) : null}
              </div>
            </div>
          )}
        </>
      )}
      {showReasoningSidecar && !isUnifiedProviderPicker && (
        <div
          className={`composer-combined-picker-column composer-combined-picker-reasoning ${focusedColumn === 'reasoning' ? 'is-focused' : ''}`}
        >
          <div className="composer-combined-picker-column-header">Reasoning</div>
          <ReasoningLadderSlider
            provider={provider}
            modelId={selectedModelOption.id}
            ladder={ladder}
            selectedReasoning={selectedReasoning}
            onSelectReasoning={onSelectReasoning}
            disabled={Boolean(disabled || !reasoningAvailability.mutable)}
            unavailablePresentation={reasoningAvailability.unavailablePresentation}
            onInteract={() => setFocusedColumn('reasoning')}
          />
          {/*
            Fast Mode toggle. Tucked under the Reasoning column so
            it reads as a Reasoning-adjacent capability rather than
            a separate concept. Visible for providers with capable
            models; the row stays
            visible but disabled when the selected model isn't
            in `fastModeCapableModelIds` so the user understands
            the affordance exists but doesn't apply to this model.
          */}
          {fastModeRowVisible && (
            <button
              type="button"
              className={`composer-combined-picker-row composer-combined-picker-fast-toggle ${fastModeEnabled ? 'is-selected' : ''}`}
              style={modelPickerAccentStyle(
                provider,
                selectedModelOption.id,
                selectedModelOption.label
              )}
              onClick={() => {
                if (disabled || !fastModeCapable) return
                onToggleFastMode?.()
              }}
              disabled={Boolean(disabled || !fastModeCapable)}
              aria-pressed={Boolean(fastModeEnabled && fastModeCapable)}
              title={
                fastModeCapable
                  ? fastModeEnabled
                    ? 'Disable Fast mode (uses standard tier)'
                    : 'Enable Fast mode (paid Fast tier)'
                  : 'Selected model does not support Fast mode'
              }
            >
              <span className="composer-combined-picker-row-label">
                {useCodexMonolineFastBolt ? (
                  <CodexFastBoltIcon className="codex-fast-bolt-icon" />
                ) : (
                  <FastBoltIcon />
                )}
                <span>Fast</span>
              </span>
              <span
                className={`composer-combined-picker-fast-switch ${fastModeEnabled && fastModeCapable ? 'is-on' : ''}`}
                aria-hidden
              >
                <span className="composer-combined-picker-fast-switch-thumb" />
              </span>
            </button>
          )}
          {stackedConfirmActions ? (
            <div className="composer-combined-picker-confirm-actions">
              {stackedConfirmActions.map((action, index) => (
                <CombinedModelPickerConfirmButton
                  key={`${action.label}:${index}`}
                  action={action}
                  disabled={disabled}
                  onConfirmed={() => setOpen(false)}
                />
              ))}
            </div>
          ) : confirmAction ? (
            <CombinedModelPickerConfirmButton
              action={confirmAction}
              disabled={disabled}
              onConfirmed={() => setOpen(false)}
            />
          ) : null}
        </div>
      )}
      {isUnifiedProviderPicker && footerContent && (
        <div className="tw-picker-card-footer tw-picker-roster-footer">{footerContent}</div>
      )}
      {hasBottomContent &&
        (!isUnifiedProviderPicker ||
          (popoverClassName || '').includes('is-ensemble-add-participant')) && (
        <div className="composer-combined-picker-bottom-content">{bottomContent}</div>
      )}
    </div>
  )

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={customTrigger?.className || 'composer-combined-picker-trigger'}
        data-composer-control={customTrigger ? undefined : 'model'}
        data-provider={provider}
        data-provider-hue={providerHueClass}
        data-selected-reasoning={chipReasoningValue || ''}
        data-fast-mode-active={fastModeEnabled && fastModeCapable ? 'true' : 'false'}
        // Provider brand hue for the Ultra/Ultracode shimmer + sparkles (the
        // popover's --accent is generic — see the ladder's --ladder-accent).
        style={
          {
            '--chip-accent': `var(--provider-${providerHueClass}-color, var(--accent))`
          } as React.CSSProperties
        }
        onClick={() => setOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={customTrigger?.ariaLabel || (selectedModelOption.connectionLabel
          ? `Provider, model, reasoning, and speed · ${selectedModelOption.connectionLabel}`
          : 'Provider, model, reasoning, and speed')}
        title={customTrigger?.title || selectedModelOption.connectionLabel || 'Provider, model, reasoning, and speed'}
      >
        {customTrigger ? (
          customTrigger.content
        ) : (
          <>
            {showTriggerFastBolt &&
              (useCodexMonolineFastBolt ? (
                <CodexFastBoltIcon className="composer-combined-picker-trigger-fast-bolt" />
              ) : (
                <FastBoltIcon className="composer-combined-picker-trigger-fast-bolt" />
              ))}
            <span className="composer-combined-picker-trigger-provider">
              <span className="composer-combined-picker-trigger-provider-icon" aria-hidden>
                <ProviderBrandLogoIcon
                  provider={
                    provider === 'pi' && providerHueClass === 'cerebras' ? 'cerebras' : provider
                  }
                  accentProvider={providerHueClass}
                />
              </span>
              <span className="composer-combined-picker-trigger-provider-label">
                {providerDisplayLabel}
              </span>
              <OllamaCloudModelIndicator
                provider={provider}
                modelId={selectedModelOption.id}
                className="composer-combined-picker-trigger-cloud-indicator"
              />
              {selectedProviderGroup?.pauseLabel && (
                <span
                  className="composer-provider-button-paused"
                  title={selectedProviderGroup.pauseLabel}
                >
                  Paused
                </span>
              )}
            </span>
            {claudeChipSegments ? (
              <>
                <span className="composer-combined-picker-trigger-primary">
                  {claudeChipSegments.model}
                </span>
                {claudeChipSegments.fast ? (
                  <span className="composer-combined-picker-trigger-tail">
                    {/* No dot glyph — a couple of non-breaking spaces stand in as
                    the model/reasoning gap (nbsp so it survives whitespace
                    collapsing). */}
                    <span className="composer-combined-picker-trigger-separator" aria-hidden>
                      {'  '}
                    </span>
                    <span className="composer-combined-picker-trigger-fast-reasoning">
                      <span className="composer-combined-picker-trigger-fast">
                        {claudeChipSegments.fast}
                      </span>
                      {claudeChipSegments.reasoning && (
                        <TriggerReasoningSuffix
                          text={claudeChipSegments.reasoning}
                          sparkle={chipReasoningSparkleTier(chipReasoningValue || '')}
                        />
                      )}
                    </span>
                  </span>
                ) : claudeChipSegments.reasoning ? (
                  <span className="composer-combined-picker-trigger-tail">
                    <span className="composer-combined-picker-trigger-separator" aria-hidden>
                      {'  '}
                    </span>
                    <TriggerReasoningSuffix
                      text={claudeChipSegments.reasoning}
                      sparkle={chipReasoningSparkleTier(chipReasoningValue || '')}
                    />
                  </span>
                ) : null}
              </>
            ) : (
              <>
                <span className="composer-combined-picker-trigger-primary">
                  {chipPieces.primary}
                </span>
                {chipPieces.suffix && (
                  <TriggerReasoningSuffix
                    text={chipPieces.suffix}
                    sparkle={chipReasoningSparkleTier(chipReasoningValue || '')}
                  />
                )}
                {chipPieces.tail && (
                  <span
                    className="composer-combined-picker-trigger-fast"
                    style={provider === 'cursor' ? { marginLeft: 0 } : undefined}
                  >
                    {chipPieces.tail}
                  </span>
                )}
              </>
            )}
            {parseProviderModelRoute(selectedModelOption.id) && selectedModelOption.connectionLabel && (
              <small style={{ opacity: 0.75 }}>{selectedModelOption.connectionLabel}</small>
            )}
          </>
        )}
      </button>
      {popoverContent ? createPortal(popoverContent, document.body) : null}
    </>
  )
}
