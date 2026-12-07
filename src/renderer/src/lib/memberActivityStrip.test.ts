import { describe, expect, it } from 'vitest'
import type { ChatMessage, ChatRecord, ToolActivity } from '../../../main/store/types'
import {
  deriveMemberActivities,
  describeMemberActivity,
  describeRunningTool,
  groupMemberActivities,
  memberActivityBucketLabel,
  memberActivityBucketTitle,
  memberActivityNames,
  newestMessageByRunId,
  RUNNING_A_COMMAND,
  type MemberActivity
} from './memberActivityStrip'
import type { WorkingIndicatorPresentation } from './workingIndicatorPresentation'

function presentation(
  overrides: Partial<WorkingIndicatorPresentation> = {}
): WorkingIndicatorPresentation {
  return {
    participantId: 'p1',
    runId: 'run-1',
    startedAt: '2026-12-07T00:00:00.000Z',
    modelId: 'model-1',
    providerLabel: 'Mistral',
    provider: 'mistral',
    providerClass: 'mistral',
    roleLabel: 'Builder',
    modelBadge: 'Devstral',
    activity: 'working',
    ...overrides
  }
}

function tool(overrides: Partial<ToolActivity> = {}): ToolActivity {
  return {
    id: 'tool-1',
    toolName: 'Bash',
    displayName: 'Bash',
    category: 'shell',
    status: 'running',
    ...overrides
  }
}

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm1',
    role: 'assistant',
    content: '',
    timestamp: '2026-12-07T00:00:01.000Z',
    runId: 'run-1',
    ...overrides
  }
}

function member(overrides: Partial<MemberActivity> = {}): MemberActivity {
  return {
    id: 'p1',
    name: 'Mistral',
    providerClass: 'mistral',
    verb: 'Thinking…',
    subject: '',
    code: false,
    live: true,
    ...overrides
  }
}

function chatWithRound(round: unknown): ChatRecord {
  return { chatKind: 'ensemble', ensemble: { activeRound: round } } as unknown as ChatRecord
}

describe('describeRunningTool', () => {
  it('reads a shell as Running a command with its first command line in the code face', () => {
    expect(
      describeRunningTool(tool({ parameters: { command: 'npm test\n--watch=false' } }))
    ).toEqual({ verb: RUNNING_A_COMMAND, subject: 'npm test', code: true, live: true })
  })

  it('keeps an edit, a read and a search out of the command bucket', () => {
    expect(
      describeRunningTool(
        tool({ toolName: 'Edit', category: 'write', filePath: '/repo/src/App.tsx' })
      ).verb
    ).toBe('Editing')
    expect(
      describeRunningTool(
        tool({ toolName: 'Edit', category: 'write', filePath: '/repo/src/App.tsx' })
      ).subject
    ).toBe('App.tsx')
    expect(
      describeRunningTool(
        tool({ toolName: 'read_file', category: 'read', parameters: { path: 'a/b/c.md' } })
      )
    ).toMatchObject({ verb: 'Reading', subject: 'c.md' })
    expect(
      describeRunningTool(
        tool({ toolName: 'Grep', category: 'search', parameters: { pattern: 'TODO' } })
      )
    ).toMatchObject({ verb: 'Searching', subject: 'TODO' })
  })

  it('names an unclassified tool rather than inventing a category', () => {
    expect(
      describeRunningTool(
        tool({ toolName: 'mcp__x__y', displayName: 'Fetch', category: 'unknown' })
      )
    ).toMatchObject({ verb: 'Using', subject: 'Fetch' })
  })
})

describe('describeMemberActivity', () => {
  it('reads the running tool on the newest row only', () => {
    const newest = message({ toolActivities: [tool({ parameters: { command: 'swift build' } })] })
    expect(describeMemberActivity(presentation(), null, newest)).toMatchObject({
      verb: RUNNING_A_COMMAND,
      subject: 'swift build',
      live: true
    })
  })

  it('falls back to Thinking once the newest row holds no running tool', () => {
    const newest = message({ toolActivities: [tool({ status: 'success' })] })
    expect(describeMemberActivity(presentation(), null, newest).verb).toBe('Thinking…')
    expect(describeMemberActivity(presentation(), null, undefined).verb).toBe('Thinking…')
  })

  it('sits still while a sleeping seat waits', () => {
    const chat = chatWithRound({
      participants: [{ participantId: 'p1', status: 'sleeping', reason: 'for p1 to exit' }]
    })
    expect(describeMemberActivity(presentation(), chat, undefined)).toEqual({
      verb: 'Waiting',
      subject: 'for p1 to exit',
      code: false,
      live: false
    })
  })

  it('waits on an open approval or a blocked write lock', () => {
    const approval = chatWithRound({
      lanes: { l1: { laneId: 'l1', participantId: 'p1', status: 'awaiting-approval' } }
    })
    expect(describeMemberActivity(presentation(), approval, undefined)).toMatchObject({
      verb: 'Waiting',
      subject: 'for approval',
      live: false
    })
    const blocked = chatWithRound({
      lanes: { l1: { laneId: 'l1', participantId: 'p1', status: 'blocked', reason: 'App.tsx' } }
    })
    expect(describeMemberActivity(presentation(), blocked, undefined)).toMatchObject({
      verb: 'Waiting',
      subject: 'App.tsx'
    })
  })

  it('reports compaction and round-owned transitions in their own words', () => {
    expect(
      describeMemberActivity(presentation({ activity: 'compacting' }), null, undefined).verb
    ).toBe('Compacting context')
    expect(
      describeMemberActivity(
        presentation({ activity: 'transitioning', statusLabel: 'Handing off to Builder' }),
        null,
        undefined
      ).verb
    ).toBe('Handing off to Builder')
  })
})

describe('memberActivityNames', () => {
  it('drops seat numbers and role labels for the provider identity', () => {
    expect(memberActivityNames([presentation()], 'Agent')).toEqual(['Mistral'])
  })

  it('tells two members of the same brand apart by model', () => {
    expect(
      memberActivityNames(
        [
          presentation({ providerLabel: 'Claude', modelBadge: 'Opus 5.5' }),
          presentation({ providerLabel: 'Claude', modelBadge: 'Sonnet 5.5' }),
          presentation({ providerLabel: 'DeepSeek', modelBadge: 'V4' })
        ],
        'Agent'
      )
    ).toEqual(['Claude Opus 5.5', 'Claude Sonnet 5.5', 'DeepSeek'])
  })

  it('names nobody for a round-owned handoff', () => {
    expect(
      memberActivityNames(
        [
          presentation({
            participantId: null,
            activity: 'transitioning',
            providerLabel: 'Ensemble'
          })
        ],
        'Agent'
      )
    ).toEqual([''])
  })
})

describe('newestMessageByRunId', () => {
  it('keeps the newest row for each requested run', () => {
    const rows = [
      message({ id: 'a', runId: 'run-1' }),
      message({ id: 'b', runId: 'run-2' }),
      message({ id: 'c', runId: 'run-1' }),
      message({ id: 'd', runId: 'run-3' })
    ]
    const newest = newestMessageByRunId(rows, ['run-1', 'run-2', null])
    expect(newest.get('run-1')?.id).toBe('c')
    expect(newest.get('run-2')?.id).toBe('b')
    expect(newest.has('run-3')).toBe(false)
  })
})

describe('deriveMemberActivities', () => {
  it('pairs each presentation with its newest row in roster order', () => {
    const rows = deriveMemberActivities({
      presentations: [
        presentation(),
        presentation({
          participantId: 'p2',
          runId: 'run-2',
          providerLabel: 'GLM',
          providerClass: 'zai'
        })
      ],
      chat: null,
      messages: [
        message({
          id: 'x',
          runId: 'run-2',
          toolActivities: [tool({ parameters: { command: 'ls' } })]
        })
      ],
      fallbackLabel: 'Agent'
    })
    expect(rows.map((row) => [row.id, row.name, row.verb, row.providerClass])).toEqual([
      ['p1', 'Mistral', 'Thinking…', 'mistral'],
      ['p2', 'GLM', RUNNING_A_COMMAND, 'zai']
    ])
  })
})

describe('groupMemberActivities', () => {
  it('counts members by state in the order they first appear', () => {
    const buckets = groupMemberActivities([
      member({ id: 'a', name: 'Opus', verb: 'Waiting', live: false }),
      member({ id: 'b', name: 'Neon', verb: 'Waiting', live: false }),
      member({ id: 'c', name: 'Chonkus', verb: 'Thinking…' })
    ])
    expect(buckets.map((bucket) => [bucket.title, bucket.members.length, bucket.live])).toEqual([
      ['Waiting', 2, false],
      ['Thinking', 1, true]
    ])
    expect(memberActivityBucketLabel(buckets[0]!)).toBe('2 Waiting, Opus, Neon')
  })

  it('titles buckets without the trailing ellipsis', () => {
    expect(memberActivityBucketTitle('Thinking…')).toBe('Thinking')
    expect(memberActivityBucketTitle(RUNNING_A_COMMAND)).toBe(RUNNING_A_COMMAND)
    expect(memberActivityBucketTitle('Using')).toBe('Using a tool')
  })
})
