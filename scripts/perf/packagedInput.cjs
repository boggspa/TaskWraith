'use strict'

const os = require('node:os')
const { setTimeout: wait } = require('node:timers/promises')
const { parseArgs } = require('node:util')
const { PNG } = require('pngjs')
const { createPrng } = require('./fixtureGenerator.cjs')
const { createScriptedOllamaDaemon } = require('./scriptedOllamaDaemon.cjs')
const {
  captureFrames,
  inspectBundle,
  makeProfile,
  until,
  withDesktop
} = require('./packagedSession.cjs')
const {
  AREA,
  THREADS,
  accepted,
  focusComposer,
  press,
  seedProfile,
  startStreams
} = require('./packagedProfile.cjs')

const HELP = `Usage: node scripts/perf/packagedInput.cjs --app /path/to/TaskWraith.app [--mode launch|lag|both]

Use a trusted macOS package in an unlocked GUI session. Leave the window visible
and untouched. Output is JSON. Launch measures first use (including dismissal of
the welcome sheet) and normal relaunch on that temporary profile. Lag sends 60
keys during five independent local scripted Ollama streams on a separate profile.
The app uses a temporary HOME, mock keychain and private loopback debugger. No
provider login is needed. Frames are decoded in memory and never saved.

Diagnostic only, not ADEMark: CDP key dispatch to matching compositor pixels,
not physical input, native screen capture or a calibrated Claude workload.
No cache purge; first use is not a cold-boot measurement.`
const SEED = 1337
const SHAPE = { chunksPerTurn: 2400, chunkIntervalMs: 40, chunkBytes: 8 }
const KEYS = 'ademarkqz'.repeat(7).slice(0, 60)
const ECHO_LIMIT_MS = 2000

async function geometry(desktop, text) {
  const region = await desktop.evaluate(`(() => {
    const field = document.querySelector('${AREA}')
    if (!field || field !== document.activeElement || document.hidden) return null
    const rect = field.getBoundingClientRect()
    const style = getComputedStyle(field)
    const context = document.createElement('canvas').getContext('2d')
    context.font = style.font
    const text = ${JSON.stringify(text)}
    const left = rect.left + parseFloat(style.paddingLeft)
    const top = rect.top + parseFloat(style.paddingTop)
    const bottom = top + parseFloat(style.lineHeight)
    const edges = Array.from({ length: text.length + 1 }, (_, count) =>
      left + context.measureText(text.slice(0, count)).width)
    if (left < 0 || top < 0 || bottom > innerHeight || field.scrollTop || field.scrollLeft ||
      edges.at(-1) > Math.min(innerWidth, rect.right - parseFloat(style.paddingRight))) return null
    const rgb = style.color.match(/[0-9]+/g).slice(0, 3).map(Number)
    return { width: innerWidth, height: innerHeight, edges, top, bottom,
      lightInk: rgb.reduce((sum, channel) => sum + channel, 0) > 3 * 128 }
  })()`)
  if (!region) throw new Error('Keep the composer visible, focused and wide enough for the probe')
  return region
}

function ink(image, offset, lightInk) {
  const brightness = image.data[offset] + image.data[offset + 1] + image.data[offset + 2]
  return lightInk ? brightness > 3 * 155 : brightness < 3 * 100
}

function glyphMasks(reference, region) {
  const { edges, top, bottom, lightInk } = region
  const scale = reference.width / region.width
  if (scale < 0.95 || Math.abs(reference.height - region.height * scale) > 1) {
    throw new Error('Unexpected compositor frame scale')
  }
  return edges.slice(1).map((edge, index) => {
    const pixels = []
    const columns = new Set()
    const rows = new Set()
    for (
      let column = Math.round(edges[index] * scale) + 1;
      column < Math.round(edge * scale) - 1;
      column++
    ) {
      for (let row = Math.ceil(top * scale); row < Math.floor(bottom * scale); row++) {
        const offset = (row * reference.width + column) * 4
        if (!ink(reference, offset, lightInk)) continue
        pixels.push(offset)
        columns.add(column)
        rows.add(row)
      }
    }
    if (columns.size < Math.ceil(3 * scale) || rows.size < 3) {
      throw new Error(`Insufficient visible ink for character ${index + 1}`)
    }
    return pixels
  })
}

function visibleLatencies({ frames, posts, region }) {
  if (!posts.length || posts.length !== region.edges.length - 1 || frames.length < 2) {
    throw new Error('Incomplete pixel evidence')
  }
  const decode = (frame) => PNG.sync.read(Buffer.from(frame.data, 'base64'))
  const reference = decode(frames.at(-1))
  const masks = glyphMasks(reference, region)
  const echoes = posts.map(() => null)
  const baseline = posts.map(() => false)
  for (const frame of frames) {
    const image = decode(frame)
    if (image.width !== reference.width || image.height !== reference.height) {
      throw new Error('Window changed size during measurement')
    }
    for (const [index, posted] of posts.entries()) {
      const elapsed = frame.at - posted
      if (elapsed < -1200 || elapsed > ECHO_LIMIT_MS || echoes[index] !== null) continue
      const mask = masks[index]
      let matched = 0
      for (const offset of mask) if (ink(image, offset, region.lightInk)) matched++
      const visible = matched >= 0.8 * mask.length
      if (elapsed < 0) {
        if (visible) throw new Error(`Character ${index + 1} already visible before dispatch`)
        baseline[index] = true
      } else if (visible) {
        echoes[index] = elapsed
      }
    }
  }
  if (baseline.includes(false)) throw new Error('Missing pre-key compositor frame')
  return echoes
}

function summary(latencies) {
  const sorted = latencies.filter((value) => value !== null).sort((left, right) => left - right)
  if (!sorted.length) throw new Error('No visible key echoes')
  function percentile(fraction) {
    const index = (sorted.length - 1) * fraction
    const lower = Math.floor(index)
    return sorted[lower] + (index - lower) * (sorted[Math.ceil(index)] - sorted[lower])
  }
  return {
    medianMs: percentile(0.5),
    p95Ms: percentile(0.95),
    missed: latencies.length - sorted.length,
    probesMs: latencies
  }
}

async function typeAndCapture(desktop, text, streaming) {
  const viewport = await geometry(desktop, text)
  const random = createPrng(SEED)
  const capture = await captureFrames(desktop, viewport, async () => {
    if (streaming) await wait(1250)
    const posts = []
    for (const key of text) {
      if (posts.length)
        await wait(Math.max(0, posts.at(-1) + 200 + random() * 100 - performance.now()))
      posts.push(performance.now())
      await press(desktop, key)
    }
    await until('exact composer value', () => accepted(desktop, text), ECHO_LIMIT_MS)
    const acceptedMs = performance.now() - desktop.started
    await wait(streaming ? ECHO_LIMIT_MS : 550)
    if (!(await accepted(desktop, text))) throw new Error('Composer lost the typed probe')
    const region = await geometry(desktop, text)
    if (streaming && JSON.stringify(region) !== JSON.stringify(viewport)) {
      throw new Error('Composer moved during typing')
    }
    return { posts, region, acceptedMs }
  })
  for (let index = 0; index < text.length; index++) await press(desktop, 'Backspace')
  await until('probe cleared', () => accepted(desktop, ''))
  return capture
}

async function launches(app) {
  const sandbox = makeProfile()
  async function measure(firstLaunch) {
    const capture = await withDesktop(app, sandbox, async (desktop) => {
      await focusComposer(desktop, firstLaunch)
      return { started: desktop.started, ...(await typeAndCapture(desktop, 'w', false)) }
    })
    const [echo] = visibleLatencies(capture)
    if (echo === null) throw new Error('First key did not become visible')
    const dispatchMs = capture.posts[0] - capture.started
    return { dispatchMs, acceptedMs: capture.acceptedMs, visibleMs: dispatchMs + echo }
  }
  try {
    return { firstUse: await measure(true), relaunch: await measure(false) }
  } finally {
    sandbox.dispose()
  }
}

function readStreams(daemon) {
  const turns = daemon.turns()
  if (turns.length !== THREADS || turns.some((turn) => turn.outcome !== 'streaming')) {
    throw new Error('Expected five uninterrupted scripted streams')
  }
  return turns.map((turn) => turn.chunks)
}

async function typingLag(app) {
  const daemon = createScriptedOllamaDaemon({ seed: SEED, shape: SHAPE })
  const sandbox = makeProfile()
  try {
    seedProfile(sandbox, (await daemon.listen()).baseUrl)
    const capture = await withDesktop(app, sandbox, async (desktop) => {
      try {
        await startStreams(desktop, daemon)
        const counts = readStreams(daemon)
        const sample = await typeAndCapture(desktop, KEYS, true)
        const chunks = readStreams(daemon).map((count, index) => count - counts[index])
        if (chunks.some((count) => count <= 0)) throw new Error('Stream stalled')
        return { ...sample, chunks }
      } finally {
        await daemon.close()
      }
    })
    const { posts, frames, chunks } = capture
    return {
      seed: SEED,
      shape: SHAPE,
      chunks,
      frames: frames.length,
      dispatchOffsetsMs: posts.map((posted) => posted - posts[0]),
      ...summary(visibleLatencies(capture))
    }
  } finally {
    await daemon.close()
    sandbox.dispose()
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      app: { type: 'string' },
      mode: { type: 'string', default: 'both' },
      help: { type: 'boolean' }
    }
  })
  if (values.help) return console.log(HELP)
  if (!values.app || !['launch', 'lag', 'both'].includes(values.mode)) throw new Error(HELP)
  const app = inspectBundle(values.app)
  const report = {
    kind: 'taskwraith-packaged-input-v1',
    method: 'local CDP dispatch to compositor pixels; mock keychain; not ADEMark',
    version: app.version,
    asarSha256: app.asarSha256,
    startedAt: new Date().toISOString(),
    platform: [os.platform(), os.release(), os.arch(), os.cpus()[0].model],
    loadAverage: os.loadavg()
  }
  if (values.mode !== 'lag') report.launch = await launches(app)
  if (values.mode !== 'launch') report.fiveStreams = await typingLag(app)
  console.log(JSON.stringify(report, null, 2))
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}

module.exports = { glyphMasks, readStreams, summary, visibleLatencies }
