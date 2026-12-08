import { describe, expect, it, vi } from 'vitest'
import { EARLY_MAIN_WINDOW_ENV, MainReadyGate, isEarlyMainWindowEnabled } from './MainReadyGate'

function manualGate() {
  const deferred: Array<() => void> = []
  const onCallbackError = vi.fn()
  const gate = new MainReadyGate({ defer: (run) => deferred.push(run), onCallbackError })
  const flush = (): void => {
    for (const run of deferred.splice(0)) run()
  }
  return { gate, flush, onCallbackError }
}

describe('MainReadyGate', () => {
  it('holds renderers and queued work until release, then runs the work after the releasing task', async () => {
    const { gate, flush } = manualGate()
    const order: string[] = []
    let settled = false
    void gate.whenReleased().then(() => {
      settled = true
    })
    gate.runWhenReleased(() => order.push('first'))
    gate.runWhenReleased(() => order.push('second'))

    await Promise.resolve()
    expect(gate.released).toBe(false)
    expect(settled).toBe(false)
    expect(order).toEqual([])

    expect(gate.release()).toBe(true)
    expect(gate.released).toBe(true)
    // The queued work waits for the deferral; the renderer promise does not.
    expect(order).toEqual([])
    await gate.whenReleased()
    expect(settled).toBe(true)

    flush()
    expect(order).toEqual(['first', 'second'])
  })

  it('keeps call order for work queued between release and the flush', () => {
    const { gate, flush } = manualGate()
    const order: string[] = []
    gate.runWhenReleased(() => order.push('before'))
    gate.release()
    gate.runWhenReleased(() => order.push('during'))
    expect(order).toEqual([])
    flush()
    expect(order).toEqual(['before', 'during'])
  })

  it('runs work at once after the flush and releases only once', () => {
    const { gate, flush } = manualGate()
    gate.release()
    flush()
    const late = vi.fn()
    gate.runWhenReleased(late)
    expect(late).toHaveBeenCalledOnce()
    expect(gate.release()).toBe(false)
  })

  it('reports a throwing callback and still runs the ones behind it', () => {
    const { gate, flush, onCallbackError } = manualGate()
    const failure = new Error('boom')
    const after = vi.fn()
    gate.runWhenReleased(() => {
      throw failure
    })
    gate.runWhenReleased(after)
    gate.release()
    flush()
    expect(onCallbackError).toHaveBeenCalledExactlyOnceWith(failure)
    expect(after).toHaveBeenCalledOnce()
  })

  it('stays held when release is never called', async () => {
    const { gate, flush } = manualGate()
    const work = vi.fn()
    gate.runWhenReleased(work)
    flush()
    await Promise.resolve()
    expect(gate.released).toBe(false)
    expect(work).not.toHaveBeenCalled()
  })

  it('is on unless the opt-out is exactly 0', () => {
    expect(isEarlyMainWindowEnabled({})).toBe(true)
    expect(isEarlyMainWindowEnabled({ [EARLY_MAIN_WINDOW_ENV]: '1' })).toBe(true)
    expect(isEarlyMainWindowEnabled({ [EARLY_MAIN_WINDOW_ENV]: '0' })).toBe(false)
  })
})
