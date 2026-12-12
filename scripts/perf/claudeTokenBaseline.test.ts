import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { baseline } = require('./claudeTokenBaseline.cjs')
const model = 'claude-opus-5-5'

function answer(id: string, output = 2, stop = 'end_turn') {
  return {
    id,
    model,
    stop_reason: stop,
    content: [{ type: 'text', text: 'private response' }],
    usage: {
      input_tokens: 1,
      cache_creation_input_tokens: 20,
      cache_read_input_tokens: 30,
      output_tokens: output
    }
  }
}

function session(sessionId: string) {
  const user = { type: 'user', sessionId }
  const assistant = { type: 'assistant', sessionId, effort: 'high' }
  const tool = { type: 'tool_use', id: 'private-tool' }
  return [
    { ...user, message: { content: 'private context\n\nhi' } },
    { ...assistant, isSidechain: true, message: answer('side', 700) },
    { ...assistant, message: { ...answer('first', 1, 'tool_use'), content: [tool] } },
    { ...assistant, message: { ...answer('first', 5, 'tool_use'), content: [tool] } },
    { ...user, message: { content: [{ type: 'tool_result' }] } },
    { ...assistant, message: answer('second') }
  ]
}

function scoredRows() {
  const variants = ['fresh-input', 'cache-write', 'cache-read', 'output', 'side-tokens']
  return [
    [1, 100, 1, 1, 0],
    [1, 1, 90, 1, 20],
    [1, 1, 1, 1, 3]
  ].flatMap((counts, index) =>
    variants.map((variant, part) => ({
      test_id: 'B3',
      run_id: 'private-run',
      model,
      effort: 'high',
      unit: 'tokens',
      server: 'live',
      valid: true,
      rep: index + 1,
      variant,
      value: counts[part]
    }))
  )
}

describe('Claude token baseline', () => {
  it('counts the last usage per message once, not sidechains or repeated blocks', () => {
    const result = baseline('B1', ['private-one', 'private-two', 'private-three'].map(session))
    expect(result.medianMainTokens).toBe(109)
    expect(result.medianTotalTokens).toBeNull()
    expect(result.repetitions[0]).toMatchObject({
      freshInput: 2,
      cacheWrite: 40,
      cacheRead: 60,
      output: 7,
      sideTokens: null,
      totalTokens: null,
      messages: 2,
      toolCalls: 1
    })
    expect(JSON.stringify(result)).not.toContain('private')
  })

  it('rejects stale, incomplete or unrelated sessions', () => {
    const first = session('one')
    const inputs = [first, session('two'), session('three')]
    expect(() => baseline('B3', inputs)).toThrow(/prompt/)
    expect(() => baseline('B1', [first, first, inputs[2]])).toThrow(/Repeated/)
    const final = first.pop()!
    expect(() => baseline('B1', inputs)).toThrow(/completed/)
    first.push(final, final)
    expect(baseline('B1', inputs).medianMainTokens).toBe(109)
    first.push(first[0])
    expect(() => baseline('B1', inputs)).toThrow(/turn/)
  })

  it('rejects extra user turns, mismatched models, effort and missing usage', () => {
    const first = session('one')
    const inputs = [first, session('two'), session('three')]
    const last = first.at(-1)!
    first.splice(1, 0, first[0])
    expect(() => baseline('B1', inputs)).toThrow(/prompt/)
    first.splice(1, 1)
    Object.assign(last, { effort: 'low' })
    expect(() => baseline('B1', inputs)).toThrow(/effort/)
    Object.assign(last, { effort: 'high', message: { ...answer('second'), model: 'haiku' } })
    expect(() => baseline('B1', inputs)).toThrow(/model/)
    Object.assign(last, { message: { ...answer('second'), usage: null } })
    expect(() => baseline('B1', inputs)).toThrow(/token count/)
  })

  it('takes the median after summing all five components in each repetition', () => {
    const result = baseline('B3', [scoredRows()], true)
    expect(result.medianMainTokens).toBe(93)
    expect(result.medianTotalTokens).toBe(103)
    expect(JSON.stringify(result)).not.toContain('private')
  })

  it('drops explicitly invalid attempts and requires at least two valid attempts', () => {
    const rows = scoredRows()
    rows[4].valid = false
    const result = baseline('B3', [rows], true)
    expect(result.validRepetitions).toBe(2)
    expect(result.medianTotalTokens).toBe(60)
    rows[5].valid = false
    expect(() => baseline('B3', [rows], true)).toThrow(/two valid/)
  })

  it('includes the optional fourth B1 attempt only when valid and rejects a B3 retry', () => {
    const rows = scoredRows()
    const retry = rows.slice(10).map((row) => ({ ...row, rep: 4 }))
    const all = [...rows, ...retry]
    expect(() => baseline('B3', [all], true)).toThrow(/repetition/)
    for (const row of all) row.test_id = 'B1'
    rows[0].valid = false
    expect(baseline('B1', [all], true).medianTotalTokens).toBe(7)
    retry[0].valid = false
    expect(baseline('B1', [all], true).medianTotalTokens).toBe(60)
  })

  it('rejects incomplete, duplicated, replayed, corrupt or mixed evidence', () => {
    const rows = scoredRows()
    expect(() => baseline('B3', [rows.slice(1)], true)).toThrow(/complete/)
    expect(() => baseline('B3', [[...rows, rows[0]]], true)).toThrow(/Duplicate/)
    for (const replacement of [
      { run_id: 'another' },
      { server: 'replay' },
      { model: 'haiku' },
      { effort: 'max' },
      { value: -1 },
      { value: null },
      { value: 0.25 }
    ]) {
      const modified = [{ ...rows[0], ...replacement }, ...rows.slice(1)]
      expect(() => baseline('B3', [modified], true)).toThrow()
    }
  })

  it('does not echo private paths on CLI failure', () => {
    const probe = spawnSync(
      process.execPath,
      [require.resolve('./claudeTokenBaseline.cjs'), 'B3', '--rows', 'private-path'],
      { encoding: 'utf8' }
    )
    expect(probe.status).toBe(1)
    expect(probe.stdout).toBe('')
    expect(probe.stderr).not.toContain('private-path')
  })
})
