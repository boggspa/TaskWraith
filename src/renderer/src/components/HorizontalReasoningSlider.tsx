import { useEffect, useRef, useState } from 'react'
import type { ProviderId } from '../../../main/store/types'
import {
  ladderDeadbandFraction,
  resolveLadderPointerStop,
  stepLadderDrag
} from '../lib/reasoningLadderPointer'
import { resolveProviderHueClass } from '../lib/ollamaDisplayBrand'
import { CodexFastBoltIcon } from './icons/CodexFastBoltIcon'
import type { LadderModel, UnavailableReasoningPresentation } from './CombinedModelPicker'

const HORIZONTAL_LADDER_STOPS = [
  { index: 0, label: 'None', shortLabel: 'None' },
  { index: 1, label: 'Low', shortLabel: '' },
  { index: 2, label: 'Medium', shortLabel: 'Med' },
  { index: 3, label: 'High', shortLabel: '' },
  { index: 4, label: 'Extra High', shortLabel: 'Xhigh' },
  { index: 5, label: 'Max', shortLabel: '' },
  { index: 6, label: 'Ultra', shortLabel: '' },
  { index: 7, label: 'UltraTask', shortLabel: 'Ultra', isUltra: true }
] as const

const HORIZONTAL_LADDER_MAX_INDEX = 7
const HORIZONTAL_LADDER_WITH_PERSISTENT = [
  ...HORIZONTAL_LADDER_STOPS.slice(0, HORIZONTAL_LADDER_MAX_INDEX),
  { index: HORIZONTAL_LADDER_MAX_INDEX, label: 'Persistent', shortLabel: '' },
  {
    ...HORIZONTAL_LADDER_STOPS[HORIZONTAL_LADDER_MAX_INDEX],
    index: HORIZONTAL_LADDER_MAX_INDEX + 1
  }
]
const HORIZONTAL_TRACK_INSET_PX = 14

/** Horizontal pointer x → rail fraction (0 = left … 1 = right). */
export function horizontalLadderPointerFraction(
  clientX: number,
  rail: { left: number; width: number },
  inset: number = HORIZONTAL_TRACK_INSET_PX
): number {
  const usable = Math.max(1, rail.width - inset * 2)
  return Math.max(0, Math.min(1, (clientX - rail.left - inset) / usable))
}

function FastBoltGlyph(): React.JSX.Element {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden
      focusable="false"
    >
      <path d="M9.4 1.5L3.3 8.9h4.1l-.9 5.6 6.2-7.5H8.6l.8-5.5Z" />
    </svg>
  )
}

export interface HorizontalReasoningSliderProps {
  provider: ProviderId
  modelId: string
  modelLabel?: string
  ladder: LadderModel
  selectedIndex: number
  selectedReasoning: string
  defaultReasoningValue?: string | null
  onSelectReasoning: (value: string) => void
  disabled?: boolean
  unavailablePresentation?: UnavailableReasoningPresentation
  fastModeRowVisible?: boolean
  fastModeCapable?: boolean
  fastModeEnabled?: boolean
  useCodexMonolineFastBolt?: boolean
  onToggleFastMode?: () => void
  onInteract?: () => void
}

export function HorizontalReasoningSlider({
  provider,
  modelId,
  modelLabel,
  ladder,
  selectedIndex,
  selectedReasoning,
  defaultReasoningValue,
  onSelectReasoning,
  disabled = false,
  unavailablePresentation,
  fastModeRowVisible = false,
  fastModeCapable = false,
  fastModeEnabled = false,
  useCodexMonolineFastBolt = false,
  onToggleFastMode,
  onInteract
}: HorizontalReasoningSliderProps): React.JSX.Element {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const draggingRef = useRef(false)
  const dragIndexRef = useRef<number | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [heldIndex, setHeldIndex] = useState<number | null>(null)

  const interactive = !disabled && ladder.enabledIndices.length > 1
  const providerHueClass = resolveProviderHueClass(provider, modelId, modelLabel)
  const committedIndex = interactive
    ? selectedIndex
    : (unavailablePresentation?.index ?? selectedIndex)
  const displayIndex = dragIndex ?? heldIndex ?? committedIndex
  const maxIndex = ladder.maxIndex ?? HORIZONTAL_LADDER_MAX_INDEX
  const stops = ladder.maxIndex ? HORIZONTAL_LADDER_WITH_PERSISTENT : HORIZONTAL_LADDER_STOPS

  useEffect(() => {
    setHeldIndex(null)
  }, [selectedReasoning, provider, modelId])

  const currentLabel = interactive
    ? ladder.labelByIndex[displayIndex] || stops[displayIndex]?.label || selectedReasoning || '—'
    : unavailablePresentation?.label ||
      ladder.labelByIndex[displayIndex] ||
      stops[displayIndex]?.label ||
      '—'

  const resolvedDefaultValue = (() => {
    if (!interactive) return null
    if (defaultReasoningValue) {
      const normalized = defaultReasoningValue.trim().toLowerCase()
      const match = Object.values(ladder.valueByIndex).find(
        (val) => val.trim().toLowerCase() === normalized
      )
      if (match) return match
    }
    // Fall back to Medium (index 2) if enabled, else middle enabled stop.
    if (ladder.valueByIndex[2]) return ladder.valueByIndex[2]
    const midIdx = ladder.enabledIndices[Math.floor(ladder.enabledIndices.length / 2)]
    return midIdx != null ? (ladder.valueByIndex[midIdx] ?? null) : null
  })()

  const canResetToDefault = Boolean(
    interactive &&
    resolvedDefaultValue &&
    resolvedDefaultValue.trim().toLowerCase() !== selectedReasoning.trim().toLowerCase()
  )

  const fraction = Math.max(0, Math.min(1, displayIndex / maxIndex))

  const dragRail = (rect: DOMRect) => ({
    enabledIndices: ladder.enabledIndices,
    maxIndex,
    deadbandFraction: ladderDeadbandFraction(rect.width, HORIZONTAL_TRACK_INSET_PX)
  })

  const showDragIndex = (next: number | null): void => {
    if (next === dragIndexRef.current) return
    dragIndexRef.current = next
    setDragIndex(next)
  }

  const commitIndex = (idx: number): void => {
    const value = ladder.valueByIndex[idx]
    if (value != null && value !== selectedReasoning) {
      setHeldIndex(idx)
      onSelectReasoning(value)
    }
  }

  const fastActive = Boolean(fastModeEnabled && fastModeCapable)

  return (
    <div
      className="tw-picker-reasoning-dock"
      data-disabled={interactive ? undefined : 'true'}
      onMouseEnter={interactive ? onInteract : undefined}
      style={
        {
          '--ladder-accent': interactive
            ? `var(--provider-${providerHueClass}-color, var(--accent))`
            : 'var(--text-secondary)'
        } as React.CSSProperties
      }
    >
      <div className="tw-picker-reasoning-header">
        <div className="tw-picker-reasoning-header-left">
          {fastModeRowVisible ? (
            <button
              type="button"
              className={`tw-picker-fast-pill${fastActive ? ' is-on' : ''}`}
              disabled={Boolean(disabled || !fastModeCapable)}
              aria-pressed={fastActive}
              title={
                fastModeCapable
                  ? fastActive
                    ? 'Disable Fast mode (uses standard tier)'
                    : 'Enable Fast mode (paid Fast tier)'
                  : 'Selected model does not support Fast mode'
              }
              onClick={() => {
                if (disabled || !fastModeCapable) return
                onToggleFastMode?.()
              }}
            >
              {useCodexMonolineFastBolt ? (
                <CodexFastBoltIcon className="codex-fast-bolt-icon" />
              ) : (
                <FastBoltGlyph />
              )}
              <span>Fast</span>
            </button>
          ) : (
            <span className="tw-picker-reasoning-caption">Reasoning</span>
          )}
        </div>

        <div
          className="tw-picker-reasoning-readout"
          data-ultracode={displayIndex === 6 ? 'true' : undefined}
          data-ultratask={displayIndex === maxIndex ? 'true' : undefined}
        >
          <span className="tw-picker-reasoning-readout-dot" aria-hidden />
          <span>{currentLabel}</span>
        </div>

        <div className="tw-picker-reasoning-header-right">
          <button
            type="button"
            className="tw-picker-reasoning-reset"
            disabled={!canResetToDefault}
            title={
              canResetToDefault
                ? `Reset reasoning to default (${resolvedDefaultValue})`
                : 'Reasoning is already at default'
            }
            onClick={() => {
              if (!canResetToDefault || !resolvedDefaultValue) return
              onInteract?.()
              onSelectReasoning(resolvedDefaultValue)
            }}
          >
            <span aria-hidden>↺</span>
            <span>Default</span>
          </button>
        </div>
      </div>

      <div className="tw-picker-hladder-wrap">
        <div
          ref={trackRef}
          className="tw-picker-hladder-track"
          data-dragging={dragIndex !== null ? 'true' : undefined}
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
            onInteract?.()
            draggingRef.current = true
            try {
              event.currentTarget.setPointerCapture(event.pointerId)
            } catch {
              /* Ignore stale pointer ids. */
            }
            const rect = event.currentTarget.getBoundingClientRect()
            const nextFraction = horizontalLadderPointerFraction(event.clientX, rect)
            showDragIndex(
              stepLadderDrag(null, { type: 'press', fraction: nextFraction }, dragRail(rect))
                .dragIndex
            )
          }}
          onPointerMove={(event) => {
            if (!interactive || !draggingRef.current) return
            const rect = event.currentTarget.getBoundingClientRect()
            const nextFraction = horizontalLadderPointerFraction(event.clientX, rect)
            showDragIndex(
              stepLadderDrag(
                dragIndexRef.current,
                { type: 'move', fraction: nextFraction },
                dragRail(rect)
              ).dragIndex
            )
          }}
          onPointerUp={(event) => {
            if (!draggingRef.current) return
            draggingRef.current = false
            try {
              event.currentTarget.releasePointerCapture(event.pointerId)
            } catch {
              /* Ignore released pointer ids. */
            }
            const { commitIndex: releasedIndex } = stepLadderDrag(
              dragIndexRef.current,
              { type: 'release' },
              dragRail(event.currentTarget.getBoundingClientRect())
            )
            dragIndexRef.current = null
            setDragIndex(null)
            if (releasedIndex != null) {
              commitIndex(releasedIndex)
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = false
            dragIndexRef.current = null
            setDragIndex(null)
          }}
          onKeyDown={(event) => {
            if (!interactive) return
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            const enabled = ladder.enabledIndices
            const pos = enabled.indexOf(displayIndex)
            const delta = event.key === 'ArrowRight' ? 1 : -1
            const nextPos = Math.max(0, Math.min(enabled.length - 1, (pos < 0 ? 0 : pos) + delta))
            const nextIndex = enabled[nextPos]
            if (nextIndex != null) commitIndex(nextIndex)
          }}
        >
          <div
            className="tw-picker-hladder-fill"
            style={{
              width: `calc(28px + (100% - 28px) * ${fraction})`
            }}
            aria-hidden
          />
          <div className="tw-picker-hladder-stops" aria-hidden>
            {stops.map((stop) => {
              const supported = ladder.enabledSet.has(stop.index)
              return (
                <span
                  key={stop.index}
                  className={`tw-picker-hladder-stop${supported ? ' is-supported' : ' is-unsupported'}${
                    stop.index === displayIndex ? ' is-current' : ''
                  }`}
                  onClick={(event) => {
                    if (!interactive || !supported) return
                    event.stopPropagation()
                    const next = resolveLadderPointerStop({
                      fraction: stop.index / maxIndex,
                      enabledIndices: ladder.enabledIndices,
                      maxIndex
                    })
                    if (next != null) commitIndex(next)
                  }}
                >
                  {'isUltra' in stop && stop.isUltra ? (
                    <span className="tw-picker-hladder-sparkle">✦</span>
                  ) : (
                    <span className="tw-picker-hladder-dot" />
                  )}
                </span>
              )
            })}
          </div>
          <div
            className="tw-picker-hladder-thumb"
            style={{
              left: `calc(14px + (100% - 28px) * ${fraction})`
            }}
            aria-hidden
          />
        </div>

        <div
          className="tw-picker-hladder-labels"
          style={
            ladder.maxIndex
              ? { gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }
              : undefined
          }
          aria-hidden
        >
          {stops.map((stop) => {
            const isActive = stop.index === displayIndex
            const isUltra = 'isUltra' in stop && Boolean(stop.isUltra)
            return (
              <span
                key={stop.index}
                className={`tw-picker-hladder-label${isActive && stop.shortLabel ? ' is-active' : ''}${
                  isUltra ? ' is-ultra' : ''
                }`}
              >
                {stop.shortLabel}
              </span>
            )
          })}
        </div>
      </div>
    </div>
  )
}
