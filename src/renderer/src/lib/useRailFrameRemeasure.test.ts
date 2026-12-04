import { useEffect } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { useRailFrameRemeasure } from './useRailFrameRemeasure'

vi.mock('react', () => ({ useEffect: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('coalesces rail measurements and follows a terminal that mounts after layout has settled', () => {
  const requestAnimationFrame = vi.fn((_callback: FrameRequestCallback) => 1)
  const cancelAnimationFrame = vi.fn()
  const windowTarget = Object.assign(new EventTarget(), {
    requestAnimationFrame,
    cancelAnimationFrame,
    setTimeout: vi.fn(() => 1),
    clearTimeout: vi.fn()
  })
  const resizeObserver = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }
  const paneObserver = { observe: vi.fn(), disconnect: vi.fn() }
  const ResizeObserver = vi.fn(function (_callback: () => void) {
    return resizeObserver
  })
  const MutationObserver = vi.fn(function (_callback: () => void) {
    return paneObserver
  })
  vi.stubGlobal('window', windowTarget)
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('ResizeObserver', ResizeObserver)
  vi.stubGlobal('MutationObserver', MutationObserver)

  const terminal = {} as Element
  let mountedTerminal: Element | null = null
  const pane = {
    querySelector: (selector: string) =>
      selector === ':scope > .workspace-terminal-split' ? mountedTerminal : null
  }
  const scroller = { closest: () => pane } as unknown as HTMLDivElement
  const updateFrame = vi.fn()
  useRailFrameRemeasure(updateFrame, {
    scrollRef: { current: scroller },
    contentRef: { current: null }
  })
  const cleanup = vi.mocked(useEffect).mock.calls[0][0]()
  const onPaneChange = MutationObserver.mock.calls[0][0]
  const onResize = ResizeObserver.mock.calls[0][0]
  const flushFrame = (): void => {
    expect(requestAnimationFrame).toHaveBeenCalledTimes(1)
    const callback = requestAnimationFrame.mock.calls[0][0]
    requestAnimationFrame.mockClear()
    callback(0)
  }

  expect(paneObserver.observe).toHaveBeenCalledWith(pane, { childList: true })
  flushFrame()
  flushFrame()
  updateFrame.mockClear()

  mountedTerminal = terminal
  onPaneChange()
  expect(resizeObserver.observe).toHaveBeenCalledWith(terminal)
  onResize()
  windowTarget.dispatchEvent(new Event('scroll'))
  windowTarget.dispatchEvent(new Event('resize'))
  expect(updateFrame).not.toHaveBeenCalled()
  flushFrame()
  expect(updateFrame).toHaveBeenCalledTimes(1)

  onResize()
  flushFrame()
  expect(updateFrame).toHaveBeenCalledTimes(2)

  mountedTerminal = null
  onPaneChange()
  expect(resizeObserver.unobserve).toHaveBeenCalledWith(terminal)
  flushFrame()
  expect(updateFrame).toHaveBeenCalledTimes(3)

  windowTarget.dispatchEvent(new Event('scroll'))
  cleanup?.()
  expect(cancelAnimationFrame).toHaveBeenCalledWith(1)
  expect(paneObserver.disconnect).toHaveBeenCalledOnce()
  expect(resizeObserver.disconnect).toHaveBeenCalledOnce()
})
