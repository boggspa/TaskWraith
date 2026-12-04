import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  computeComposerPlanPopoverPosition,
  type ComposerPlanPopoverPosition
} from './ComposerPlanPopoverButton'
import { ProviderGlyph } from './icons/ProviderGlyph'

type CollaborationMode = 'off' | 'team' | 'panel'

interface ComposerEnsembleToggleButtonProps {
  mode: CollaborationMode
  visible: boolean
  onToggle: (enabled: boolean, mode?: 'panel' | 'team') => void
  composerStyle?: string
  modeToggleDisabled?: boolean
}

export function ComposerEnsembleToggleButton({
  mode,
  visible,
  onToggle,
  composerStyle = 'default',
  modeToggleDisabled = false
}: ComposerEnsembleToggleButtonProps): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<ComposerPlanPopoverPosition | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)

  const updatePosition = useCallback((): void => {
    if (typeof window === 'undefined') return
    const trigger = triggerRef.current
    if (!trigger) {
      setPosition(null)
      return
    }
    setPosition(
      computeComposerPlanPopoverPosition(
        trigger.getBoundingClientRect(),
        { width: window.innerWidth, height: window.innerHeight },
        { width: 236, height: popoverRef.current?.offsetHeight || 56 }
      )
    )
  }, [])

  const closePopover = useCallback((restoreFocus = true): void => {
    setOpen(false)
    if (restoreFocus && typeof window !== 'undefined') {
      window.setTimeout(() => triggerRef.current?.focus(), 0)
    }
  }, [])

  useEffect(() => {
    if (!open || typeof window === 'undefined') return
    updatePosition()
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closePopover()
    }
    const handlePointer = (event: MouseEvent): void => {
      const target = event.target as Node | null
      if (!target) return
      if (triggerRef.current?.contains(target)) return
      if (popoverRef.current?.contains(target)) return
      closePopover(false)
    }
    const handleReposition = (): void => updatePosition()
    window.addEventListener('keydown', handleKey)
    window.addEventListener('mousedown', handlePointer)
    window.addEventListener('resize', handleReposition)
    window.addEventListener('scroll', handleReposition, true)
    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('mousedown', handlePointer)
      window.removeEventListener('resize', handleReposition)
      window.removeEventListener('scroll', handleReposition, true)
    }
  }, [closePopover, open, updatePosition])

  useEffect(() => {
    if (!visible) setOpen(false)
  }, [visible])

  if (!visible) return null

  const title = mode === 'off' ? 'Collaboration off' : mode === 'team' ? 'Team' : 'Panel'
  const selectMode = (nextMode: CollaborationMode): void => {
    if (modeToggleDisabled) return
    closePopover()
    if (nextMode !== mode) onToggle(nextMode !== 'off', nextMode === 'off' ? undefined : nextMode)
  }
  const modeToggleTitle = modeToggleDisabled
    ? 'Finish the current turn first to change chat mode.'
    : undefined
  const segmentedModeControl = (
    <div
      className="segmented-control segmented-control--compact composer-ensemble-toggle-segmented"
      role="radiogroup"
      aria-label="Collaboration mode"
      aria-disabled={modeToggleDisabled}
      title={modeToggleTitle}
    >
      {(['off', 'team', 'panel'] as const).map((choice) => (
        <button
          key={choice}
          type="button"
          className={`segmented-control-segment ${mode === choice ? 'is-active' : ''}`}
          onClick={() => selectMode(choice)}
          role="radio"
          aria-checked={mode === choice}
          disabled={modeToggleDisabled}
        >
          {choice === 'off' ? 'Off' : choice === 'panel' ? 'Panel' : 'Team'}
        </button>
      ))}
    </div>
  )

  const popover =
    open && position && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            className={`composer-ensemble-toggle-popover shell-${composerStyle}${position.placement === 'below' ? ' is-below' : ''}`}
            role="dialog"
            aria-label="Choose collaboration mode"
            style={{ left: position.left, top: position.top, width: position.width }}
          >
            {segmentedModeControl}
          </div>,
          document.body
        )
      : null

  return (
    <span className="composer-ensemble-toggle-control-wrap">
      <button
        ref={triggerRef}
        type="button"
        className={`composer-ensemble-toggle-button composer-hint-pill${mode !== 'off' ? ' is-active' : ''}${open ? ' is-open' : ''}`}
        data-hint-label={title}
        onClick={() => setOpen((value) => !value)}
        title={title}
        aria-label={title}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <ProviderGlyph provider="ensemble" />
      </button>
      {popover}
    </span>
  )
}
