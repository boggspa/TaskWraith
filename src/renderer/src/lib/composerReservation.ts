import { composerAboveRowClearancePx, countComposerAboveRowStrips } from './composerScrollClearance'

interface ReservationObserver {
  observe(target: Element): void
  disconnect(): void
}

interface ReservationMutationObserver {
  observe(target: Element, options: MutationObserverInit): void
  disconnect(): void
}

export type ComposerResizeObserverConstructor = new (callback: () => void) => ReservationObserver

export type ComposerMutationObserverConstructor = new (
  callback: (records?: MutationRecord[]) => void
) => ReservationMutationObserver

export interface ComposerReservationWindowTarget {
  addEventListener(type: 'resize', listener: () => void): void
  removeEventListener(type: 'resize', listener: () => void): void
}

export interface BindComposerReservationOptions {
  transcript: HTMLElement
  composerArea: HTMLElement
  resizeObserverCtor?: ComposerResizeObserverConstructor | null
  mutationObserverCtor?: ComposerMutationObserverConstructor | null
  windowTarget?: ComposerReservationWindowTarget | null
  scheduleFrame?: ((callback: () => void) => number) | null
  cancelFrame?: ((frameId: number) => void) | null
}

function nodeTouchesAboveRowStack(node: Node, aboveRowStack: Element | null): boolean {
  if (aboveRowStack && (node === aboveRowStack || aboveRowStack.contains?.(node))) {
    return true
  }
  if (typeof Element !== 'undefined' && node instanceof Element) {
    if (node.classList?.contains('composer-above-bar-stack')) return true
    if (
      typeof node.querySelector === 'function' &&
      node.querySelector('.composer-above-bar-stack')
    ) {
      return true
    }
  }
  return false
}

function isRelevantComposerMutation(
  records: MutationRecord[] | undefined,
  composerArea: HTMLElement,
  aboveRowStack: Element | null
): boolean {
  // Synthetic test harnesses invoke the callback with no records; treat as relevant.
  if (!Array.isArray(records) || records.length === 0) return true
  for (const record of records) {
    if (record.target === composerArea) {
      if (record.type === 'childList') return true
      if (record.attributeName === 'class' || record.attributeName === 'hidden') return true
    }
    if (
      aboveRowStack &&
      (record.target === aboveRowStack || aboveRowStack.contains?.(record.target))
    ) {
      return true
    }
    if (record.type === 'childList') {
      for (const added of Array.from(record.addedNodes || [])) {
        if (nodeTouchesAboveRowStack(added, aboveRowStack)) return true
      }
      for (const removed of Array.from(record.removedNodes || [])) {
        if (nodeTouchesAboveRowStack(removed, aboveRowStack)) return true
      }
    }
  }
  return false
}

/**
 * Keep a transcript's scroll reserve aligned to its own Composer. The binding
 * owns no React state, so each Multiview pane can measure independently without
 * weakening its memo boundary or feeding transcript layout back into renders.
 *
 * Observer-driven updates are coalesced to one requestAnimationFrame pass and
 * filtered to composer/above-bar mutations so unrelated subtree edits (keystroke
 * highlights, streaming token tallies, button hover classes, ghost animations)
 * never trigger synchronous mid-frame `getBoundingClientRect()` layout thrash.
 */
export function bindComposerReservation({
  transcript,
  composerArea,
  resizeObserverCtor,
  mutationObserverCtor,
  windowTarget,
  scheduleFrame,
  cancelFrame
}: BindComposerReservationOptions): () => void {
  const ResizeObserverCtor =
    resizeObserverCtor === undefined
      ? typeof ResizeObserver === 'undefined'
        ? null
        : (ResizeObserver as unknown as ComposerResizeObserverConstructor)
      : resizeObserverCtor
  const MutationObserverCtor =
    mutationObserverCtor === undefined
      ? typeof MutationObserver === 'undefined'
        ? null
        : (MutationObserver as unknown as ComposerMutationObserverConstructor)
      : mutationObserverCtor
  const resizeTarget =
    windowTarget === undefined
      ? typeof window === 'undefined'
        ? null
        : (window as unknown as ComposerReservationWindowTarget)
      : windowTarget
  const requestFrame =
    scheduleFrame === undefined
      ? typeof requestAnimationFrame === 'function'
        ? (cb: () => void) => requestAnimationFrame(cb)
        : null
      : scheduleFrame
  const cancelScheduledFrame =
    cancelFrame === undefined
      ? typeof cancelAnimationFrame === 'function'
        ? (id: number) => cancelAnimationFrame(id)
        : null
      : cancelFrame

  let lastWrittenHeight = -1
  let lastAboveRowClearance = -1
  let pendingFrameId: number | null = null
  let disposed = false
  let observedAboveRowStack: Element | null = null

  const updateReservation = (): void => {
    if (disposed) return
    const measuredHeight = composerArea.getBoundingClientRect().height
    if (!Number.isFinite(measuredHeight) || measuredHeight <= 0) return
    const height = Math.ceil(measuredHeight)
    const aboveRowStack = composerArea.querySelector('.composer-above-bar-stack')
    if (aboveRowStack && observedAboveRowStack === null && resizeObserver) {
      observedAboveRowStack = aboveRowStack
      resizeObserver.observe(aboveRowStack)
    }
    const aboveRowsMinimized = composerArea.classList.contains(
      'composer-area--above-rows-minimized'
    )
    const aboveRowClearance = aboveRowsMinimized
      ? 0
      : composerAboveRowClearancePx(countComposerAboveRowStrips(aboveRowStack))
    if (height === lastWrittenHeight && aboveRowClearance === lastAboveRowClearance) return
    lastWrittenHeight = height
    lastAboveRowClearance = aboveRowClearance
    transcript.style.setProperty('--composer-reserved-height', `${height}px`)
    transcript.style.setProperty('--composer-above-row-clearance', `${aboveRowClearance}px`)
  }

  const scheduleUpdate = (): void => {
    if (disposed) return
    if (!requestFrame) {
      updateReservation()
      return
    }
    if (pendingFrameId !== null) return
    pendingFrameId = requestFrame(() => {
      pendingFrameId = null
      updateReservation()
    })
  }

  const resizeObserver = ResizeObserverCtor ? new ResizeObserverCtor(scheduleUpdate) : null

  // The first value lands immediately; observers cover every subsequent grow,
  // shrink, wrap, and above-row mount without React state churn.
  updateReservation()

  resizeObserver?.observe(composerArea)
  if (observedAboveRowStack === null) {
    const initialAboveRowStack = composerArea.querySelector('.composer-above-bar-stack')
    if (initialAboveRowStack) {
      observedAboveRowStack = initialAboveRowStack
      resizeObserver?.observe(initialAboveRowStack)
    }
  }

  // Row strips can appear/disappear without changing the outer height in the
  // same frame. Observe structure/class/hidden changes while filtering out
  // unrelated descendant churn (style updates are already handled by ResizeObserver).
  const mutationObserver = MutationObserverCtor
    ? new MutationObserverCtor((records) => {
        const currentAboveRowStack = composerArea.querySelector('.composer-above-bar-stack')
        if (!isRelevantComposerMutation(records, composerArea, currentAboveRowStack)) return
        scheduleUpdate()
      })
    : null
  mutationObserver?.observe(composerArea, {
    attributes: true,
    attributeFilter: ['class', 'hidden'],
    childList: true,
    subtree: true
  })
  resizeTarget?.addEventListener('resize', scheduleUpdate)

  return () => {
    disposed = true
    if (pendingFrameId !== null) {
      cancelScheduledFrame?.(pendingFrameId)
      pendingFrameId = null
    }
    resizeObserver?.disconnect()
    mutationObserver?.disconnect()
    resizeTarget?.removeEventListener('resize', scheduleUpdate)
  }
}
