import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { MainSourceProbe } from '../../../main/mainSourceProbe.testutil'

/**
 * An ensemble send consumes the composer draft at gesture time.
 *
 * `runEnsembleRound` resolves only after main's round-start durability barrier,
 * which on a large thread is a full-record Host write measured in seconds.
 * Clearing the draft after that await left the submitted text sitting in the
 * composer for the whole write, so Enter looked ignored. The steer lane already
 * consumes the draft up front with edit-aware rollback; the ordinary send must
 * do the same.
 *
 * App.tsx has no DOM test environment, so this pins the wiring by call
 * position inside `executeRun`. The rollback behaviour itself is tested in
 * composerDraftSubmission.test.ts.
 */
describe('ensemble send consumes the composer draft before main acknowledges', () => {
  const probe = new MainSourceProbe('App.tsx', new URL('../App.tsx', import.meta.url))
  const executeRun = probe.fn('executeRun')
  // Scope every claim to the ensemble branch: the solo branch below it has its
  // own queue-time clear that this change deliberately leaves alone.
  const ensembleBranch = ((): ts.IfStatement => {
    let found: ts.IfStatement | undefined
    const visit = (node: ts.Node): void => {
      if (
        !found &&
        ts.isIfStatement(node) &&
        probe.text(node.expression) === "runChat.chatKind === 'ensemble'"
      ) {
        found = node
      }
      ts.forEachChild(node, visit)
    }
    visit(executeRun)
    if (!found) throw new Error("executeRun has no `runChat.chatKind === 'ensemble'` branch")
    return found
  })()
  const start = (node: ts.Node): number => node.getStart(probe.source)
  const callsTo = (name: string): ts.CallExpression[] => probe.callsTo(ensembleBranch, name)
  const onlyCall = (name: string): ts.CallExpression => {
    const calls = callsTo(name)
    expect(calls).toHaveLength(1)
    return calls[0]
  }
  const receiptCalls = (method: string): ts.CallExpression[] =>
    callsTo(method).filter((call) => probe.text(call.expression).startsWith('ensembleSendDraft'))

  // The draft is consumed at the top of executeRun, ahead of the canonical
  // `getChat` (a full-record IPC round trip) and every other pre-dispatch
  // await. Pinned against the FIRST await so a new await cannot slip above it.
  const executeRunBegin = (): ts.CallExpression => {
    const calls = probe
      .callsTo(executeRun, 'beginComposerDraftSubmission')
      .filter(
        (call) =>
          ts.isBinaryExpression(call.parent) && probe.text(call.parent.left) === 'ensembleSendDraft'
      )
    expect(calls).toHaveLength(1)
    return calls[0]
  }
  const firstAwait = ((): ts.AwaitExpression => {
    let found: ts.AwaitExpression | undefined
    const visit = (node: ts.Node): void => {
      if (found) return
      if (ts.isAwaitExpression(node)) {
        found = node
        return
      }
      ts.forEachChild(node, visit)
    }
    visit(executeRun)
    if (!found) throw new Error('executeRun has no await')
    return found
  })()

  it('clears the draft before executeRun awaits anything (getChat, seat wait, round IPC)', () => {
    const begin = executeRunBegin()
    expect(start(begin)).toBeLessThan(start(firstAwait))
    expect(start(begin)).toBeLessThan(start(ensembleBranch))
    expect(probe.text(begin)).toContain('setDraft: setChatPromptDraft')
    // The branch no longer consumes a second time.
    expect(callsTo('beginComposerDraftSubmission')).toHaveLength(0)
  })

  it('only consumes an ensemble draft the request actually read', () => {
    const begin = probe.text(executeRunBegin())
    const body = probe.text(executeRun)
    const at = body.indexOf(begin)
    const guard = body.slice(Math.max(0, at - 320), at)
    expect(guard).toContain("runChat?.chatKind === 'ensemble'")
    expect(guard).toContain('request.existingPrompt')
    expect(guard).toContain('request.preserveComposer')
  })

  it('settles the receipt in finally so early returns and throws restore the draft', () => {
    let finallyBlock: ts.Block | undefined
    const visit = (node: ts.Node): void => {
      if (!finallyBlock && ts.isTryStatement(node) && node.finallyBlock) {
        if (probe.text(node.finallyBlock).includes('soloSendDraft'))
          finallyBlock = node.finallyBlock
      }
      ts.forEachChild(node, visit)
    }
    visit(executeRun)
    expect(finallyBlock).toBeDefined()
    const text = probe.text(finallyBlock!)
    expect(text).toContain('ensembleSendDraft?.commit()')
    expect(text).toContain('ensembleSendDraft?.restoreIfUntouched()')
  })

  it('restores the draft on a refusal and on a throw, and commits on acceptance', () => {
    const dispatch = start(onlyCall('runEnsembleRound'))
    const restores = receiptCalls('restoreIfUntouched')
    const commits = receiptCalls('commit')
    expect(restores).toHaveLength(2)
    expect(commits).toHaveLength(1)
    for (const call of [...restores, ...commits]) {
      expect(start(call)).toBeGreaterThan(dispatch)
    }
    expect(
      restores.some((call) => isInsideCatchClause(call)),
      'the catch clause must restore the draft'
    ).toBe(true)
  })

  it('keeps the post-acceptance clear only for a draft it could not consume', () => {
    const clears = probe
      .callsTo(ensembleBranch, 'setChatPromptDraft')
      .filter((call) => probe.text(call).includes("runChat.appChatId, ''"))
    expect(clears).toHaveLength(1)
    const declaration = probe.text(ensembleBranch)
    const at = declaration.indexOf(probe.text(clears[0]))
    expect(declaration.slice(Math.max(0, at - 200), at)).toContain('!ensembleSendDraft')
  })
})

function isInsideCatchClause(node: ts.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isCatchClause(current)) return true
  }
  return false
}
