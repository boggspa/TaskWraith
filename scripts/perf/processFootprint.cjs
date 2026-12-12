'use strict'

const { execFile } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { parseArgs, promisify } = require('node:util')

const KIND = 'taskwraith-process-footprint-v1'
const HZ = 4
const MIB = 1024 * 1024
const HELP = `Local memory diagnostic, not an ADEMark result. macOS with Swift, no sudo.
Run outside the measured tree, targeting only the isolated app's exact main PID:
  node scripts/perf/processFootprint.cjs --pid PID --seconds 60 > idle5.json
  node scripts/perf/processFootprint.cjs --pid PID --seconds 180 > stream5.json
  node scripts/perf/processFootprint.cjs --pid PID --seconds 60 > idle20.json
  node scripts/perf/processFootprint.cjs --idle5 idle5.json --stream5 stream5.json --idle20 idle20.json

Prepare the workloads separately on the same instance. Start with five completed
seed threads; wait for app footprint to settle (<1 MiB/min over a minute). For
stream5, start sampling when all five replay streams are live; verify >=150 s
overlap in the replay log. For idle20 use the original five plus 15 completed
seed threads. Receipts do not prove workload, overlap, calibration or host gates.

Samples proc_pid_rusage physical footprint at 4 Hz. Includes all descendants,
not unrelated or detached processes. --agent NAME overrides the Claude executable
basename (including native versioned installs); descendants inherit agent status.
Check attribution for wrappers and detached agents before interpreting results.
Shorter captures are supported for diagnostics but cannot be combined.`

function distribution(bytes) {
  const sorted = bytes.sort((left, right) => left - right)
  function quantile(fraction) {
    const index = (sorted.length - 1) * fraction
    const lower = Math.floor(index)
    const delta = sorted[Math.ceil(index)] - sorted[lower]
    return (sorted[lower] + (index - lower) * delta) / MIB
  }
  return { medianMiB: quantile(0.5), p95MiB: quantile(0.95) }
}

function validateOptions({ pid, seconds, agent }) {
  if (!Number.isInteger(pid) || pid <= 1 || pid > 2147483647) throw new Error('Invalid root PID')
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) {
    throw new Error('Expected --seconds between 1 and 3600')
  }
  if (typeof agent !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_. -]{0,127}$/.test(agent)) {
    throw new Error('Expected an agent executable basename')
  }
}

function summarize(receipt) {
  validateOptions(receipt)
  const { kind, ticks, seconds, rootStart, sampledAtNs } = receipt
  if (
    kind !== KIND ||
    !Array.isArray(ticks) ||
    ticks.length !== seconds * HZ ||
    !/^[1-9]\d{0,19}$/.test(rootStart) ||
    !/^[1-9]\d{0,19}$/.test(sampledAtNs)
  ) {
    throw new Error('Incomplete physical footprint receipt')
  }
  for (const [index, tick] of ticks.entries()) {
    const { elapsedMs, appBytes, agentBytes, processes, agentRoots, missed } = tick
    const fields = [elapsedMs, appBytes, agentBytes, processes, agentRoots, missed]
    if (
      fields.some((value) => !Number.isSafeInteger(value) || value < 0) ||
      !appBytes ||
      agentRoots >= processes ||
      Boolean(agentRoots) !== Boolean(agentBytes) ||
      elapsedMs < (index * 1000) / HZ ||
      elapsedMs >= ((index + 1) * 1000) / HZ
    ) {
      throw new Error(`Invalid or late footprint tick ${index}`)
    }
  }
  const complete = ticks.filter((tick) => tick.missed === 0)
  if (!complete.length) throw new Error('No complete footprint ticks')
  return {
    omittedTicks: ticks.length - complete.length,
    fiveAgentSeconds: complete.filter((tick) => tick.agentRoots >= 5).length / HZ,
    app: distribution(complete.map((tick) => tick.appBytes)),
    agents: distribution(complete.map((tick) => tick.agentBytes)),
    total: distribution(complete.map((tick) => tick.appBytes + tick.agentBytes))
  }
}

async function captureFootprint({ pid, seconds, agent = 'claude' }) {
  validateOptions({ pid, seconds, agent })
  if (process.platform !== 'darwin') throw new Error('Physical footprint requires macOS and Swift')
  const script = join(__dirname, 'collectors', 'processFootprint.swift')
  const { stdout } = await promisify(execFile)(
    '/usr/bin/swift',
    [script, String(pid), String(seconds), agent],
    { timeout: (seconds + 60) * 1000, maxBuffer: 4 * MIB }
  )
  const [header, ...samples] = stdout.trim().split('\n')
  const [rootStart, sampledAtNs] = header.split(' ')
  const ticks = samples.map((line) => JSON.parse(line))
  const receipt = { kind: KIND, pid, seconds, agent, rootStart, sampledAtNs, ticks }
  return { ...receipt, summary: summarize(receipt) }
}

function compareFootprints({ idle5, stream5, idle20 }) {
  const windows = [idle5, stream5, idle20]
  const [baseline, streaming, scale] = windows.map(summarize)
  for (const [index, receipt] of windows.entries()) {
    if (receipt.seconds !== [60, 180, 60][index]) throw new Error('Expected 60/180/60 s captures')
    if (['pid', 'rootStart', 'agent'].some((key) => receipt[key] !== idle5[key])) {
      throw new Error('Captures must use the same app process and attribution')
    }
    const previous = windows[index - 1]
    if (previous) {
      const end = BigInt(previous.sampledAtNs) + BigInt(previous.seconds) * 1000000000n
      if (BigInt(receipt.sampledAtNs) < end) throw new Error('Overlapping or out-of-order captures')
    }
  }
  if ([baseline, streaming, scale].some((summary) => summary.omittedTicks)) {
    throw new Error('Incomplete process reads; repeat the affected window')
  }
  if (streaming.fiveAgentSeconds < 150) throw new Error('Fewer than 150 s with five agent roots')
  return {
    diagnosticOnly: true,
    workloadVerified: false,
    idle5TotalMedianMiB: baseline.total.medianMiB,
    stream5TotalP95MiB: streaming.total.p95MiB,
    appMiBPerThread: (scale.app.medianMiB - baseline.app.medianMiB) / 15,
    totalMiBPerThread: (scale.total.medianMiB - baseline.total.medianMiB) / 15,
    windows: { idle5: baseline, stream5: streaming, idle20: scale }
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean' },
      pid: { type: 'string' },
      seconds: { type: 'string' },
      agent: { type: 'string' },
      idle5: { type: 'string' },
      stream5: { type: 'string' },
      idle20: { type: 'string' }
    }
  })
  if (values.help) return console.log(HELP)
  const phases = ['idle5', 'stream5', 'idle20']
  if (phases.some((name) => name in values)) {
    if (!phases.every((name) => values[name]) || Object.keys(values).length !== 3) {
      throw new Error('Provide only --idle5, --stream5 and --idle20 to compare')
    }
    const read = (name) => [name, JSON.parse(readFileSync(values[name], 'utf8'))]
    console.log(JSON.stringify(compareFootprints(Object.fromEntries(phases.map(read))), null, 2))
    return
  }
  const { pid, seconds, agent } = values
  const result = await captureFootprint({ pid: Number(pid), seconds: Number(seconds), agent })
  console.log(JSON.stringify(result))
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}

module.exports = { captureFootprint, compareFootprints, summarize }
