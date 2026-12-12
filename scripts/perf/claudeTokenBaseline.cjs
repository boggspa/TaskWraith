'use strict'

const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')

const MODEL = 'claude-opus-5-5'
const PARTS = ['fresh-input', 'cache-write', 'cache-read', 'output', 'side-tokens']
const HELP = `Usage:
  node scripts/perf/claudeTokenBaseline.cjs B1 session1.jsonl session2.jsonl session3.jsonl
  node scripts/perf/claudeTokenBaseline.cjs B3 --rows rows.jsonl

Either command accepts B1 or B3. Use the Ledger arena and exact tasks/B1-hello or
tasks/B3-real-prompt prompt.md from zqkra/ademark at eb03592. Use Opus 5.5 high,
three fresh solo TaskWraith threads per task, no replay, no follow-ups. Leave the
application idle for 30 seconds after each turn. Note app and CLI versions and
permission settings separately. Do not publish raw logs or credentials.

Select only the three corresponding native Claude projects/<project>/<session>.jsonl
logs. Local logs establish main-thread usage only, not side calls or an ADEMark score.
For inclusive totals, pass one scored live ADEMark Track B rows.jsonl via --rows.
All three attempts must be present, at least two valid. Missing usage is not zero.
This reads only the named files; it never starts a provider or contacts a service.`

class InvalidEvidence extends Error {}

function check(condition, reason) {
  if (!condition) throw new InvalidEvidence(reason)
}

function tokens(value) {
  check(Number.isSafeInteger(value) && value >= 0, 'Missing or invalid token count')
  return value
}

function sum(counts) {
  return tokens(counts.reduce((total, count) => total + tokens(count), 0))
}

function repetition(rep, parts) {
  const mainTokens = sum(parts.slice(0, 4))
  check(mainTokens > 0, 'Empty main thread')
  const sideTokens = parts[4] ?? null
  return {
    rep,
    freshInput: parts[0],
    cacheWrite: parts[1],
    cacheRead: parts[2],
    output: parts[3],
    mainTokens,
    sideTokens,
    totalTokens: sideTokens === null ? null : sum([mainTokens, sideTokens])
  }
}

function matchesTask(test, text) {
  const lastLine = text.trim().split(/\r?\n/).at(-1)
  if (test === 'B1') return lastLine === 'hi'
  return (
    createHash('sha256').update(lastLine).digest('hex') ===
    '005aa7da5e505957160667461d1a2b7d826a28d9c935565dd2326be2fc9f17c7'
  )
}

function sessionRep(test, rows, rep, seen) {
  const usage = new Map()
  const tools = new Set()
  let effort = null
  let sessionId = null
  let prompted = false
  let ended = false
  for (const row of rows) {
    if (row.isSidechain || !['user', 'assistant'].includes(row.type)) continue
    check(!ended || (row.type === 'assistant' && usage.has(row.message?.id)), 'Extra turn')
    sessionId ??= row.sessionId
    check(typeof sessionId === 'string' && sessionId && row.sessionId === sessionId, 'Bad session')
    effort = row.perTurnEffort ?? row.effort ?? effort
    check(effort === null || effort === 'high', 'Expected high effort')
    const message = row.message
    const blocks = Array.isArray(message?.content) ? message.content : []
    if (row.type === 'user') {
      if (blocks.length && blocks.every((block) => block.type === 'tool_result')) {
        check(usage.size > 0, 'Unexpected tool result')
        continue
      }
      const text =
        typeof message?.content === 'string'
          ? message.content
          : blocks
              .filter((block) => block.type === 'text')
              .map((block) => block.text)
              .join('\n')
      check(!prompted && matchesTask(test, text), 'Expected one matching prompt')
      prompted = true
      continue
    }
    check(prompted && message?.model === MODEL, 'Unexpected model or missing prompt')
    if (typeof message.id !== 'string' || !message.id) {
      check(!usage.size && message.stop_reason === 'end_turn', 'Ambiguous message ID')
    }
    usage.set(message.id, message.usage)
    for (const block of blocks) {
      if (block.type !== 'tool_use') continue
      check(typeof block.id === 'string' && block.id, 'Missing tool ID')
      tools.add(block.id)
    }
    ended = message.stop_reason === 'end_turn'
  }
  check(ended, 'No completed turn')
  check(!seen.has(sessionId), 'Repeated session')
  seen.add(sessionId)
  const parts = [
    'input_tokens',
    'cache_creation_input_tokens',
    'cache_read_input_tokens',
    'output_tokens'
  ].map((key) => sum(Array.from(usage.values(), (entry) => entry?.[key])))
  return { ...repetition(rep, parts), effort, messages: usage.size, toolCalls: tools.size }
}

function scoredReps(test, rows) {
  const groups = new Map()
  let identity = null
  for (const row of rows) {
    if (row.test_id !== test || !PARTS.includes(row.variant)) continue
    check(row.model === MODEL && row.effort === 'high', 'Wrong model or effort')
    check(row.unit === 'tokens' && row.server === 'live', 'Expected live token rows')
    check(typeof row.run_id === 'string' && row.run_id, 'Missing run identifier')
    const run = JSON.stringify([row.run_id, row.ade, row.ade_version, row.ade_build_sha256])
    identity ??= run
    check(identity === run, 'Mixed runs or builds')
    const helloRetry = test === 'B1' && row.rep === 4
    check([1, 2, 3].includes(row.rep) || helloRetry, 'Unexpected repetition')
    const parts = groups.get(row.rep) ?? new Map()
    check(!parts.has(row.variant), 'Duplicate component')
    check(typeof row.valid === 'boolean', 'Missing validity')
    parts.set(row.variant, row.valid ? tokens(row.value) : null)
    groups.set(row.rep, parts)
  }
  const attempts = groups.has(4) ? [1, 2, 3, 4] : [1, 2, 3]
  const results = attempts.flatMap((rep) => {
    const parts = groups.get(rep)
    check(parts?.size === PARTS.length, 'Need three complete attempts')
    const counts = PARTS.map((name) => parts.get(name))
    return counts.includes(null) ? [] : [repetition(rep, counts)]
  })
  check(results.length >= 2, 'Need at least two valid repetitions')
  return results
}

function baseline(test, inputs, scored = false) {
  check(test === 'B1' || test === 'B3', 'Expected B1 or B3')
  check(inputs.length === (scored ? 1 : 3), 'Expected three sessions or one scored file')
  const seen = new Set()
  const repetitions = scored
    ? scoredReps(test, inputs[0])
    : inputs.map((rows, index) => sessionRep(test, rows, index + 1, seen))
  const median = (key) => {
    const ordered = repetitions.map((rep) => rep[key]).sort((left, right) => left - right)
    const middle = Math.floor(ordered.length / 2)
    return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2
  }
  return {
    test,
    model: MODEL,
    source: scored ? 'ademark-live-rows' : 'claude-session-main-only',
    validRepetitions: repetitions.length,
    repetitions,
    medianMainTokens: median('mainTokens'),
    medianTotalTokens: scored ? median('totalTokens') : null
  }
}

function readRows(file) {
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line))
}

if (require.main === module) {
  const [test, ...args] = process.argv.slice(2)
  if (test === '--help') console.log(HELP)
  else {
    try {
      const scored = args[0] === '--rows'
      const files = scored ? args.slice(1) : args
      check(files.length === (scored ? 1 : 3), 'Wrong file count; see --help')
      console.log(JSON.stringify(baseline(test, files.map(readRows), scored), null, 2))
    } catch (error) {
      console.error(
        error instanceof InvalidEvidence ? error.message : 'Unreadable or invalid JSONL'
      )
      process.exitCode = 1
    }
  }
}

module.exports = { baseline }
