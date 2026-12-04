import { describe, expect, it } from 'vitest'
import type { ChatRecord } from '../store/types'
import {
  conflictingTeamTask,
  executeTeamTaskCommand,
  summarizeTeamWork,
  transitionTeamTasks
} from './TeamTasks'

function chat(): ChatRecord {
  return {
    runs: [
      { runId: 'r1', ensembleRoundId: 'team-1', ensembleParticipantId: 'p1' },
      { runId: 'r2', ensembleRoundId: 'team-1', ensembleParticipantId: 'p2' }
    ],
    ensemble: {
      collaborationMode: 'team',
      participants: [
        { id: 'p1', enabled: true },
        { id: 'p2', enabled: true }
      ],
      activeRound: {
        roundId: 'team-1',
        status: 'running',
        participants: [
          { participantId: 'p1', runId: 'r1', status: 'running' },
          { participantId: 'p2', runId: 'r2', status: 'running' }
        ]
      }
    }
  } as unknown as ChatRecord
}

describe('Team shared tasks', () => {
  it('allows one owner and rejects overlapping scopes until the owner settles', () => {
    const record = chat()
    const apply = (run: string, peer: string, cmd: Record<string, unknown>) => {
      const result = transitionTeamTasks(record, run, peer, cmd)
      if (result.changed) record.ensemble!.activeRound!.teamTasks = result.tasks
      return result
    }
    apply('r1', 'p1', { action: 'propose', id: 'a', objective: 'Implement', paths: ['src/a'] })
    apply('r2', 'p2', { action: 'propose', id: 'b', objective: 'Review', paths: ['src/a/file.ts'] })
    expect(apply('r1', 'p1', { action: 'claim', id: 'a' }).ok).toBe(true)
    expect(apply('r2', 'p2', { action: 'claim', id: 'a' }).ok).toBe(false)
    expect(apply('r2', 'p2', { action: 'claim', id: 'b' }).ok).toBe(false)
    expect(
      apply('r2', 'p2', { action: 'finish', id: 'a', status: 'done', result: 'forged' }).ok
    ).toBe(false)
    expect(
      apply('r1', 'p1', { action: 'finish', id: 'a', status: 'blocked', result: 'Needs input' }).ok
    ).toBe(true)
    expect(apply('r2', 'p2', { action: 'claim', id: 'b' }).ok).toBe(true)
  })

  it('rejects invalid paths and stale run identities', () => {
    const record = chat()
    expect(
      transitionTeamTasks(record, 'r1', 'p1', {
        action: 'propose',
        id: 'x',
        objective: 'x',
        paths: ['../secret']
      }).ok
    ).toBe(false)
    expect(transitionTeamTasks(record, 'r2', 'p1', { action: 'list' }).ok).toBe(false)
  })

  it('blocks brokered edits to another live claim and releases it on owner failure', () => {
    const record = chat()
    const round = record.ensemble!.activeRound!
    round.teamTasks = [
      {
        id: 'x',
        objective: 'Edit',
        paths: ['src'],
        proposedBy: 'p1',
        owner: 'p1',
        status: 'claimed'
      }
    ]
    expect(conflictingTeamTask(record, 'p2', '/root', ['/root/src/index.ts'])?.id).toBe('x')
    expect(conflictingTeamTask(record, 'p2', '/root', ['/root/docs/intro.md'])).toBeUndefined()
    round.participants[0]!.status = 'failed'
    expect(conflictingTeamTask(record, 'p2', '/root', ['/root/src/index.ts'])).toBeUndefined()
    expect(
      transitionTeamTasks(record, 'r2', 'p2', { action: 'claim', id: 'x' }).tasks?.[0]?.owner
    ).toBe('p2')
  })

  it('rejects a cycle between peers awaiting claims', async () => {
    const record = chat()
    record.ensemble!.activeRound!.teamTasks = [
      { id: 'a', objective: 'First', paths: [], proposedBy: 'p1', owner: 'p1', status: 'claimed' },
      { id: 'b', objective: 'Second', paths: [], proposedBy: 'p2', owner: 'p2', status: 'claimed' }
    ]
    const wait = (runId: string, participantId: string, id: string) =>
      executeTeamTaskCommand({
        runId,
        participantId,
        getChat: () => record,
        saveChat: (next) => next,
        value: JSON.stringify({ action: 'wait', ids: [id], timeoutSeconds: 1 })
      })
    const first = wait('r1', 'p1', 'b')
    await expect(wait('r2', 'p2', 'a')).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('wait on each other')
    })
    record.ensemble!.activeRound!.teamTasks![1]!.status = 'done'
    await expect(first).resolves.toMatchObject({ ok: true, timedOut: false })
  })

  it('exposes missing and unsuccessful work without inventing success', () => {
    const record = chat()
    const empty = summarizeTeamWork(record)
    expect(empty.taskCount).toBe(0)
    expect(empty.unanswered).toHaveLength(2)
    record.ensemble!.activeRound!.teamTasks = [
      { id: 'a', objective: 'Do work', paths: [], proposedBy: 'p1', status: 'open' },
      {
        id: 'b',
        objective: 'More work',
        paths: [],
        proposedBy: 'p2',
        owner: 'p2',
        status: 'blocked',
        result: 'Unavailable'
      }
    ]
    record.ensemble!.activeRound!.participants[0]!.status = 'failed'
    const summary = summarizeTeamWork(record)
    expect(summary.unclaimed.map((task) => task.id)).toEqual(['a'])
    expect(summary.blocked.map((task) => task.id)).toEqual(['b'])
    expect(summary.failed.map((peer) => peer.participantId)).toEqual(['p1'])
  })
})
