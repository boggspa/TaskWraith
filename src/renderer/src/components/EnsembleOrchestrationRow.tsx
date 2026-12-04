import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ComposerStyle, EnsembleFanoutIsolationPolicy } from '../../../main/store/types'

export function EnsembleOrchestrationRow({
  composerStyle,
  fanoutIsolation,
  onFanoutIsolationChange
}: {
  composerStyle: ComposerStyle
  fanoutIsolation: EnsembleFanoutIsolationPolicy
  onFanoutIsolationChange: (isolation: EnsembleFanoutIsolationPolicy) => void
}): React.JSX.Element {
  return (
    <div className="composer-ensemble-orchestration-row" role="group" aria-label="Panel workspace">
      <span className="composer-orchestration-cell">
        <span className="ensemble-roster-preset-picker-label composer-orchestration-cell-label">
          Isolate
        </span>
        <IsolationPicker
          value={fanoutIsolation}
          composerStyle={composerStyle}
          onSelect={onFanoutIsolationChange}
        />
      </span>
    </div>
  )
}

interface IsolationRow {
  key: EnsembleFanoutIsolationPolicy
  label: string
  description: string
}

const ISOLATION_ROWS: IsolationRow[] = [
  {
    key: 'off',
    label: 'Shared',
    description:
      'User-pinned: every lane works in the live checkout on its current branch. Agents may not create branches or worktrees; TaskWraith write locks serialize concurrent writers.'
  },
  {
    key: 'worktree',
    label: 'Worktrees',
    description:
      'User-pinned: write-intent fan-out lanes always run in per-lane git worktrees (forked from the last commit) whose results become candidates to compare & promote.'
  },
  {
    key: 'any',
    label: 'Any',
    description:
      'Agents decide: Boss/Captain choose per dispatch via the fan-out isolation parameter; lanes without an explicit choice keep the shared checkout.'
  }
]

/**
 * Isolate picker — trigger + portaled popover, structurally cloned from
 * FanoutPolicyPicker above so it reuses the exact combined-picker popover
 * chrome every other composer popover carries (opaque themed panel + rim
 * highlight). The trigger keeps the `.composer-fanout-isolation-toggle`
 * class (its resting/active text treatment is pinned by
 * EnsembleOrchestrationRow.test.ts); `data-active` still marks the
 * pinned-Worktrees state only.
 */
function IsolationPicker({
  value,
  composerStyle,
  onSelect
}: {
  value: EnsembleFanoutIsolationPolicy
  composerStyle: ComposerStyle
  onSelect: (value: EnsembleFanoutIsolationPolicy) => void
}): React.JSX.Element {
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const selectedRow = ISOLATION_ROWS.find((row) => row.key === value) || ISOLATION_ROWS[0]

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled) return
      if (!open) {
        setPosition(null)
        return
      }
      const trigger = triggerRef.current
      if (!trigger) return
      const rect = trigger.getBoundingClientRect()
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - 340))
      const top = rect.top - 8
      setPosition({ left, top })
    })
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleClick = (event: MouseEvent): void => {
      const target = event.target as Node
      if (popoverRef.current?.contains(target)) return
      if (triggerRef.current?.contains(target)) return
      setOpen(false)
    }
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', handleClick, true)
    document.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('mousedown', handleClick, true)
      document.removeEventListener('keydown', handleKey, true)
    }
  }, [open])

  const popover =
    open && position
      ? createPortal(
          <div
            ref={popoverRef}
            className={`composer-combined-picker-popover composer-plus-picker-popover shell-${composerStyle}`}
            style={{
              position: 'fixed',
              left: `${position.left}px`,
              top: `${position.top}px`,
              transform: 'translateY(-100%)'
            }}
            role="dialog"
            aria-label="Fan-out isolation"
          >
            <div className="composer-plus-picker-section">
              <div className="composer-combined-picker-column-header">Isolate</div>
              {ISOLATION_ROWS.map((row) => {
                const active = row.key === value
                return (
                  <button
                    key={row.key}
                    type="button"
                    className={`composer-combined-picker-row composer-plus-picker-row ${active ? 'is-selected' : ''}`}
                    onClick={() => {
                      onSelect(row.key)
                      setOpen(false)
                    }}
                    title={row.description}
                    aria-pressed={active}
                  >
                    <span className="composer-plus-picker-row-copy">
                      <span className="composer-combined-picker-row-label">{row.label}</span>
                      <span className="composer-combined-picker-row-sub">{row.description}</span>
                    </span>
                    {active && (
                      <span className="composer-combined-picker-check" aria-hidden>
                        ✓
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>,
          document.body
        )
      : null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="composer-fanout-isolation-toggle"
        data-active={value === 'worktree'}
        title={selectedRow.description}
        aria-label="Fan-out isolation"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {selectedRow.label}
      </button>
      {popover}
    </>
  )
}
