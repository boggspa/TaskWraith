import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const { summarize, compareFootprints, captureFootprint } = createRequire(import.meta.url)(
  './processFootprint.cjs'
)
const MIB = 1024 * 1024

function windowOf(seconds: number, start: number, app: number, agents: number) {
  return {
    kind: 'taskwraith-process-footprint-v1',
    pid: 42,
    rootStart: '123',
    sampledAtNs: String(start * 1e9),
    seconds,
    agent: 'claude',
    ticks: Array.from({ length: seconds * 4 }, (_, index) => ({
      elapsedMs: index * 250,
      appBytes: app * MIB,
      agentBytes: agents * MIB,
      agentRoots: agents ? 5 : 0,
      processes: 8,
      missed: 0
    }))
  }
}

function captures() {
  return {
    idle5: windowOf(60, 1, 100, 10),
    stream5: windowOf(180, 61, 200, 500),
    idle20: windowOf(60, 241, 130, 55)
  }
}

describe('macOS process footprint accounting', () => {
  it('adds each contemporaneous pair before interpolating the median and p95', () => {
    const sample = windowOf(1, 1, 10, 10)
    sample.ticks[0].appBytes = 110 * MIB
    sample.ticks[1].agentBytes = 210 * MIB
    const { total } = summarize(sample)
    expect(total.medianMiB).toBe(70)
    expect(total.p95MiB).toBeCloseTo(205)
  })

  it('uses app-only scale while reporting the inclusive diagnostic separately', () => {
    const windows = captures()
    const result = compareFootprints(windows)
    expect(result).toMatchObject({
      idle5TotalMedianMiB: 110,
      stream5TotalP95MiB: 700,
      appMiBPerThread: 2,
      totalMiBPerThread: 5,
      diagnosticOnly: true,
      workloadVerified: false
    })
    expect(summarize(windowOf(1, 1, 10, 0)).total.medianMiB).toBe(10)
  })

  it('does not trust a precomputed summary or a short, missed or late capture', () => {
    const windows = captures()
    const { idle5 } = windows
    Object.assign(idle5, { summary: { total: { medianMiB: 0 } } })
    expect(compareFootprints(windows).idle5TotalMedianMiB).toBe(110)
    idle5.ticks[0].missed = 1
    expect(summarize(idle5).omittedTicks).toBe(1)
    expect(() => compareFootprints(windows)).toThrow(/Incomplete process/)
    idle5.ticks[0].elapsedMs = 300
    expect(() => summarize(idle5)).toThrow(/late/)
    idle5.ticks.pop()
    expect(() => summarize(idle5)).toThrow(/Incomplete/)
    expect(() => compareFootprints({ ...windows, idle5: windowOf(1, 1, 1, 0) })).toThrow(/60/)
  })

  it('rejects reused PIDs, overlapping captures and insufficient concurrent agents', () => {
    const windows = captures()
    const { idle20, stream5 } = windows
    expect(() =>
      compareFootprints({ ...windows, idle20: { ...idle20, rootStart: '456' } })
    ).toThrow(/same app/)
    expect(() => compareFootprints({ ...windows, idle20: windows.idle5 })).toThrow(/Overlapping/)
    for (const tick of stream5.ticks.slice(0, 120)) tick.agentRoots = 4
    expect(compareFootprints(windows).windows.stream5.fiveAgentSeconds).toBe(150)
    stream5.ticks[120].agentRoots = 4
    expect(() => compareFootprints(windows)).toThrow(/150/)
  })

  it.runIf(process.platform === 'darwin')(
    'measures a real process tree, attributing a nested child to one agent root',
    async () => {
      const root = spawn(process.execPath, [
        '-e',
        `require('node:child_process').spawn('/bin/bash', ['--noprofile', '--norc', '-c', '/bin/cat; exit 0'], {stdio: 'inherit'})
         console.log('ready')`
      ])
      const closed = once(root, 'close')
      try {
        await once(root.stdout, 'data')
        const receipt = await captureFootprint({ pid: root.pid, agent: 'bash', seconds: 1 })
        expect(receipt.ticks).toHaveLength(4)
        for (const tick of receipt.ticks) {
          expect(tick).toMatchObject({ processes: 3, agentRoots: 1, missed: 0 })
          expect(tick.appBytes).toBeGreaterThan(0)
          expect(tick.agentBytes).toBeGreaterThan(0)
        }
      } finally {
        root.stdin.end()
        await closed
      }
    },
    60_000
  )
})
