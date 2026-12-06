import { describe, expect, it, vi } from 'vitest'
import {
  bindComposerReservation,
  type ComposerMutationObserverConstructor,
  type ComposerReservationWindowTarget,
  type ComposerResizeObserverConstructor
} from './composerReservation'

const fakeStack = (rows: number): Element =>
  ({ querySelectorAll: () => ({ length: rows }) }) as unknown as Element

const fakeComposer = (
  getHeight: () => number,
  getRows: () => number,
  isAboveRowsMinimized: () => boolean = () => false
): HTMLElement =>
  ({
    getBoundingClientRect: () => ({ height: getHeight() }) as DOMRect,
    querySelector: () => fakeStack(getRows()),
    classList: {
      contains: (className: string) =>
        className === 'composer-area--above-rows-minimized' && isAboveRowsMinimized()
    }
  }) as unknown as HTMLElement

const fakeTranscript = () => {
  const values = new Map<string, string>()
  const setProperty = vi.fn((name: string, value: string) => values.set(name, value))
  return {
    element: { style: { setProperty } } as unknown as HTMLElement,
    setProperty,
    values
  }
}

function observerHarness() {
  const resizeCallbacks: Array<() => void> = []
  const resizeTargets: Element[][] = []
  const resizeDisconnects: ReturnType<typeof vi.fn>[] = []
  const ResizeObserverCtor = class {
    private readonly targets: Element[] = []
    private readonly disconnectSpy = vi.fn()

    constructor(callback: () => void) {
      resizeCallbacks.push(callback)
      resizeTargets.push(this.targets)
      resizeDisconnects.push(this.disconnectSpy)
    }

    observe(target: Element) {
      this.targets.push(target)
    }

    disconnect() {
      this.disconnectSpy()
    }
  } as ComposerResizeObserverConstructor

  const mutationCallbacks: Array<(records?: MutationRecord[]) => void> = []
  const mutationOptions: MutationObserverInit[] = []
  const mutationDisconnects: ReturnType<typeof vi.fn>[] = []
  const MutationObserverCtor = class {
    private readonly disconnectSpy = vi.fn()

    constructor(callback: (records?: MutationRecord[]) => void) {
      mutationCallbacks.push(callback)
      mutationDisconnects.push(this.disconnectSpy)
    }

    observe(target: Element, options: MutationObserverInit) {
      void target
      mutationOptions.push(options)
    }

    disconnect() {
      this.disconnectSpy()
    }
  } as ComposerMutationObserverConstructor

  return {
    MutationObserverCtor,
    ResizeObserverCtor,
    mutationCallbacks,
    mutationOptions,
    mutationDisconnects,
    resizeCallbacks,
    resizeDisconnects,
    resizeTargets
  }
}

describe('bindComposerReservation', () => {
  it('measures immediately, follows grow/shrink and above rows, and skips duplicate writes', () => {
    let height = 287.2
    let rows = 3
    const transcript = fakeTranscript()
    const composer = fakeComposer(
      () => height,
      () => rows
    )
    const observers = observerHarness()
    const windowTarget = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    } as ComposerReservationWindowTarget

    const cleanup = bindComposerReservation({
      transcript: transcript.element,
      composerArea: composer,
      resizeObserverCtor: observers.ResizeObserverCtor,
      mutationObserverCtor: observers.MutationObserverCtor,
      windowTarget
    })

    expect(transcript.values.get('--composer-reserved-height')).toBe('288px')
    expect(transcript.values.get('--composer-above-row-clearance')).toBe('40px')
    expect(observers.resizeTargets[0]).toHaveLength(2)
    expect(transcript.setProperty).toHaveBeenCalledTimes(2)

    observers.resizeCallbacks[0]?.()
    expect(transcript.setProperty).toHaveBeenCalledTimes(2)

    height = 429.1
    rows = 1
    observers.resizeCallbacks[0]?.()
    expect(transcript.values.get('--composer-reserved-height')).toBe('430px')
    expect(transcript.values.get('--composer-above-row-clearance')).toBe('0px')

    height = 175.1
    observers.mutationCallbacks[0]?.()
    expect(transcript.values.get('--composer-reserved-height')).toBe('176px')

    cleanup()
    expect(observers.resizeDisconnects[0]).toHaveBeenCalledOnce()
    expect(observers.mutationDisconnects[0]).toHaveBeenCalledOnce()
    expect(windowTarget.removeEventListener).toHaveBeenCalledOnce()
  })

  it('keeps simultaneous pane bindings isolated', () => {
    let heightA = 181.2
    const heightB = 314.1
    const paneA = fakeTranscript()
    const paneB = fakeTranscript()
    const observers = observerHarness()

    const cleanupA = bindComposerReservation({
      transcript: paneA.element,
      composerArea: fakeComposer(
        () => heightA,
        () => 0
      ),
      resizeObserverCtor: observers.ResizeObserverCtor,
      mutationObserverCtor: null,
      windowTarget: null
    })
    const cleanupB = bindComposerReservation({
      transcript: paneB.element,
      composerArea: fakeComposer(
        () => heightB,
        () => 0
      ),
      resizeObserverCtor: observers.ResizeObserverCtor,
      mutationObserverCtor: null,
      windowTarget: null
    })

    expect(paneA.values.get('--composer-reserved-height')).toBe('182px')
    expect(paneB.values.get('--composer-reserved-height')).toBe('315px')
    heightA = 401.2
    observers.resizeCallbacks[0]?.()
    expect(paneA.values.get('--composer-reserved-height')).toBe('402px')
    expect(paneB.values.get('--composer-reserved-height')).toBe('315px')

    cleanupA()
    cleanupB()
  })

  it('drops the extra transcript clearance while composer above rows are minimized', () => {
    let minimized = false
    const transcript = fakeTranscript()
    const observers = observerHarness()
    const cleanup = bindComposerReservation({
      transcript: transcript.element,
      composerArea: fakeComposer(
        () => 287,
        () => 3,
        () => minimized
      ),
      resizeObserverCtor: observers.ResizeObserverCtor,
      mutationObserverCtor: observers.MutationObserverCtor,
      windowTarget: null
    })

    expect(transcript.values.get('--composer-above-row-clearance')).toBe('40px')

    minimized = true
    observers.mutationCallbacks[0]?.()

    expect(transcript.values.get('--composer-above-row-clearance')).toBe('0px')
    cleanup()
  })

  it('uses window resize as a no-ResizeObserver fallback and ignores zero height', () => {
    let height = 0
    const transcript = fakeTranscript()
    const resizeListeners: Array<() => void> = []
    const windowTarget: ComposerReservationWindowTarget = {
      addEventListener: (_type, listener) => {
        resizeListeners.push(listener)
      },
      removeEventListener: vi.fn()
    }

    const cleanup = bindComposerReservation({
      transcript: transcript.element,
      composerArea: fakeComposer(
        () => height,
        () => 0
      ),
      resizeObserverCtor: null,
      mutationObserverCtor: null,
      windowTarget
    })
    expect(transcript.setProperty).not.toHaveBeenCalled()

    height = 219.2
    resizeListeners[0]?.()
    expect(transcript.values.get('--composer-reserved-height')).toBe('220px')
    cleanup()
    expect(windowTarget.removeEventListener).toHaveBeenCalledOnce()
  })

  it('coalesces rapid resize and mutation bursts into one getBoundingClientRect per frame and cancels on cleanup', () => {
    let height = 200
    const getBoundingClientRect = vi.fn(() => ({ height }) as DOMRect)
    const composer = {
      getBoundingClientRect,
      querySelector: () => fakeStack(0),
      classList: { contains: () => false }
    } as unknown as HTMLElement
    const transcript = fakeTranscript()
    const observers = observerHarness()
    let nextId = 0
    const queued = new Map<number, () => void>()
    const scheduleFrame = vi.fn((cb: () => void) => {
      const id = ++nextId
      queued.set(id, cb)
      return id
    })
    const cancelFrame = vi.fn((id: number) => {
      queued.delete(id)
    })

    const cleanup = bindComposerReservation({
      transcript: transcript.element,
      composerArea: composer,
      resizeObserverCtor: observers.ResizeObserverCtor,
      mutationObserverCtor: observers.MutationObserverCtor,
      windowTarget: null,
      scheduleFrame,
      cancelFrame
    })

    // Initial synchronous bind measurement
    expect(getBoundingClientRect).toHaveBeenCalledTimes(1)

    // 50 rapid resize + mutation triggers within the same animation frame
    height = 310
    for (let i = 0; i < 25; i += 1) {
      observers.resizeCallbacks[0]?.()
      observers.mutationCallbacks[0]?.()
    }
    expect(scheduleFrame).toHaveBeenCalledTimes(1)
    expect(getBoundingClientRect).toHaveBeenCalledTimes(1)

    // Flush the single animation frame -> exactly one layout read
    const [frameCallback] = [...queued.values()]
    queued.clear()
    frameCallback?.()
    expect(getBoundingClientRect).toHaveBeenCalledTimes(2)
    expect(transcript.values.get('--composer-reserved-height')).toBe('310px')

    // Cleanup cancels any pending scheduled frame
    height = 360
    observers.resizeCallbacks[0]?.()
    expect(queued.size).toBe(1)
    cleanup()
    expect(cancelFrame).toHaveBeenCalledTimes(1)
    expect(queued.size).toBe(0)
  })

  it('ignores unrelated descendant class/attribute mutations and omits style from attributeFilter', () => {
    const getBoundingClientRect = vi.fn(() => ({ height: 220 }) as DOMRect)
    const aboveStack = {
      querySelectorAll: () => ({ length: 1 }),
      contains: () => false
    } as unknown as Element
    const unrelatedDescendant = {} as unknown as Node
    const composer = {
      getBoundingClientRect,
      querySelector: () => aboveStack,
      classList: { contains: () => false }
    } as unknown as HTMLElement
    const transcript = fakeTranscript()
    const observers = observerHarness()

    const cleanup = bindComposerReservation({
      transcript: transcript.element,
      composerArea: composer,
      resizeObserverCtor: observers.ResizeObserverCtor,
      mutationObserverCtor: observers.MutationObserverCtor,
      windowTarget: null,
      scheduleFrame: null,
      cancelFrame: null
    })

    expect(getBoundingClientRect).toHaveBeenCalledTimes(1)
    expect(observers.mutationOptions[0]?.attributeFilter).not.toContain('style')

    // Unrelated descendant mutation (e.g. token tally, ghost animation, send button class) -> no layout read
    observers.mutationCallbacks[0]?.([
      {
        type: 'attributes',
        target: unrelatedDescendant,
        attributeName: 'class',
        addedNodes: [] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList
      } as unknown as MutationRecord
    ])
    expect(getBoundingClientRect).toHaveBeenCalledTimes(1)

    // Composer own class toggle (above-rows-minimized) -> triggers measurement
    observers.mutationCallbacks[0]?.([
      {
        type: 'attributes',
        target: composer,
        attributeName: 'class',
        addedNodes: [] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList
      } as unknown as MutationRecord
    ])
    expect(getBoundingClientRect).toHaveBeenCalledTimes(2)

    // Above-row stack child change -> triggers measurement
    observers.mutationCallbacks[0]?.([
      {
        type: 'childList',
        target: aboveStack,
        attributeName: null,
        addedNodes: [] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList
      } as unknown as MutationRecord
    ])
    expect(getBoundingClientRect).toHaveBeenCalledTimes(3)

    cleanup()
  })
})
