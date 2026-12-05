import { describe, expect, it } from 'vitest'
import type { ChatMessage, ToolActivity } from '../../../main/store/types'
import { projectTeamTranscriptSections } from './teamTranscriptSections'
import { buildToolEditDiffSnapshotForPath } from './toolEditDiffSnapshot'

const ROUND = 'team-r1'

const activity = (id: string): ToolActivity => ({
  id,
  toolName: 'read_file',
  displayName: 'Read file',
  category: 'read',
  status: 'success'
})

function reply(id: string, member: string, content = id, round = ROUND): ChatMessage {
  return {
    id,
    role: 'assistant',
    content,
    timestamp: '2026-12-05T10:00:00.000Z',
    runId: `${member}-run`,
    metadata: {
      kind: 'ensembleParticipant',
      ensembleRoundId: round,
      ensembleParticipantId: member
    }
  }
}

function tool(id: string, member: string, round = ROUND): ChatMessage {
  return {
    id,
    role: 'tool',
    content: '',
    timestamp: '2026-12-05T10:00:00.000Z',
    runId: `${member}-run`,
    toolActivities: [activity(id)],
    metadata: {
      kind: 'ensembleParticipantTools',
      ensembleRoundId: round,
      ensembleParticipantId: member
    }
  }
}

const user = (id: string): ChatMessage => ({
  id,
  role: 'user',
  content: id,
  timestamp: '2026-12-05T10:00:00.000Z',
  metadata: { kind: 'ensembleRoundPrompt', ensembleRoundId: ROUND }
})

const notice = (id: string, content = 'Peer joined the Blackboard.'): ChatMessage => ({
  id,
  role: 'system',
  content,
  timestamp: '2026-12-05T10:00:00.000Z',
  metadata: { kind: 'ensembleRoundStatus', ensembleRoundId: ROUND }
})

const ids = (messages: readonly ChatMessage[]): string[] => messages.map((m) => m.id)

describe('projectTeamTranscriptSections', () => {
  it("routes a member's work back to the reply it belongs to", () => {
    const input = [
      user('prompt'),
      reply('a-text', 'a'),
      reply('b-text', 'b'),
      tool('a-tool-1', 'a'),
      tool('b-tool-1', 'b'),
      tool('a-tool-2', 'a')
    ]
    const { messages, sectionStartIds } = projectTeamTranscriptSections(input)
    expect(ids(messages)).toEqual([
      'prompt',
      'a-text',
      'a-tool-1',
      'a-tool-2',
      'b-text',
      'b-tool-1'
    ])
    expect([...sectionStartIds]).toEqual(['a-text', 'b-text'])
  })

  it('opens a new section for every reply and attaches later work to the newest', () => {
    const input = [
      user('prompt'),
      reply('a-1', 'a'),
      tool('a-t1', 'a'),
      reply('b-1', 'b'),
      reply('a-2', 'a'),
      tool('b-t1', 'b'),
      tool('a-t2', 'a')
    ]
    const { messages, sectionStartIds } = projectTeamTranscriptSections(input)
    expect(ids(messages)).toEqual(['prompt', 'a-1', 'a-t1', 'b-1', 'b-t1', 'a-2', 'a-t2'])
    expect([...sectionStartIds]).toEqual(['a-1', 'b-1', 'a-2'])
  })

  it('lets a member who starts with work open a section of its own', () => {
    const input = [user('prompt'), tool('a-t1', 'a'), reply('b-1', 'b'), tool('a-t2', 'a')]
    const { messages, sectionStartIds } = projectTeamTranscriptSections(input)
    expect(ids(messages)).toEqual(['prompt', 'a-t1', 'a-t2', 'b-1'])
    expect([...sectionStartIds]).toEqual(['a-t1', 'b-1'])
  })

  it('never carries work across a user steer or a visible notice', () => {
    const input = [
      user('prompt'),
      reply('a-1', 'a'),
      reply('b-1', 'b'),
      tool('a-t1', 'a'),
      user('steer'),
      tool('b-t1', 'b'),
      notice('checkpoint'),
      tool('a-t2', 'a')
    ]
    const { messages, sectionStartIds } = projectTeamTranscriptSections(input)
    expect(ids(messages)).toEqual([
      'prompt',
      'a-1',
      'a-t1',
      'b-1',
      'steer',
      'b-t1',
      'checkpoint',
      'a-t2'
    ])
    // The work after each boundary opens a fresh section (and heading).
    expect([...sectionStartIds]).toEqual(['a-1', 'b-1', 'b-t1', 'a-t2'])
  })

  it('keeps hidden Team receipts and empty placeholders from ending a section', () => {
    const dispatch = notice('queue', 'Team host queue · 2 admitted now, 0 waiting')
    const placeholder: ChatMessage = { ...reply('placeholder', 'b', ''), content: '' }
    const input = [
      user('prompt'),
      reply('a-1', 'a'),
      dispatch,
      placeholder,
      reply('b-1', 'b'),
      tool('a-t1', 'a')
    ]
    const { messages } = projectTeamTranscriptSections(input)
    expect(ids(messages)).toEqual(['prompt', 'a-1', 'a-t1', 'queue', 'placeholder', 'b-1'])
  })

  it('treats peer notes and yields as the member speaking', () => {
    const note: ChatMessage = {
      id: 'note',
      role: 'system',
      content: '↪ A to B: ping',
      timestamp: '2026-12-05T10:00:00.000Z',
      runId: 'a-run',
      metadata: {
        kind: 'ensembleSideMessage',
        ensembleRoundId: ROUND,
        ensembleParticipantId: 'a'
      }
    }
    const input = [user('prompt'), reply('a-1', 'a'), reply('b-1', 'b'), note, tool('b-t1', 'b')]
    const { messages, sectionStartIds } = projectTeamTranscriptSections(input)
    expect(ids(messages)).toEqual(['prompt', 'a-1', 'b-1', 'b-t1', 'note'])
    expect(sectionStartIds.has('note')).toBe(true)
  })

  it('leaves other chats, Panel rounds and unattributed rows exactly where they are', () => {
    const panel = (id: string, member: string): ChatMessage =>
      reply(id, member, id, 'ensemble-round-1')
    const orphan: ChatMessage = {
      ...tool('orphan', 'x'),
      metadata: { kind: 'ensembleParticipantTools', ensembleRoundId: ROUND }
    }
    const panelOnly = [user('p'), panel('a', 'a'), panel('b', 'b'), panel('a2', 'a')]
    const panelResult = projectTeamTranscriptSections(panelOnly)
    expect(panelResult.messages).toBe(panelOnly)
    expect(panelResult.sectionStartIds.size).toBe(0)

    // Panel rows and a row with no attributable member are boundaries, so the
    // Team work that follows them cannot hop back across them.
    const mixed = [
      panel('panel-a', 'a'),
      panel('panel-b', 'b'),
      user('team-prompt'),
      reply('t-a', 'a'),
      reply('t-b', 'b'),
      orphan,
      tool('t-a-tool', 'a')
    ]
    const mixedResult = projectTeamTranscriptSections(mixed)
    expect(ids(mixedResult.messages)).toEqual(ids(mixed))
    expect(mixedResult.messages).toBe(mixed)
    expect([...mixedResult.sectionStartIds]).toEqual(['t-a', 't-b', 't-a-tool'])
  })

  it('returns the input array when arrival order already reads as sections', () => {
    const input = [user('prompt'), reply('a-1', 'a'), tool('a-t1', 'a'), reply('b-1', 'b')]
    const result = projectTeamTranscriptSections(input)
    expect(result.messages).toBe(input)
    expect([...result.sectionStartIds]).toEqual(['a-1', 'b-1'])
  })

  it('is a pure permutation: no row is dropped, duplicated or rewritten', () => {
    const input = [
      user('prompt'),
      reply('a-1', 'a'),
      reply('b-1', 'b'),
      reply('c-1', 'c'),
      tool('b-t1', 'b'),
      tool('a-t1', 'a'),
      tool('c-t1', 'c'),
      reply('b-2', 'b'),
      tool('a-t2', 'a')
    ]
    const snapshot = JSON.stringify(input)
    const { messages } = projectTeamTranscriptSections(input)
    expect(JSON.stringify(input)).toBe(snapshot)
    expect([...ids(messages)].sort()).toEqual([...ids(input)].sort())
    for (const message of messages) expect(input.includes(message)).toBe(true)
  })

  it('is display order only: diff evidence must keep replaying the arrival order', () => {
    const edit = (id: string, member: string, next: string): ChatMessage => ({
      ...tool(id, member),
      toolActivities: [
        {
          id,
          toolName: 'Edit',
          displayName: 'Edit',
          category: 'write',
          status: 'success',
          parameters: { file_path: 'src/shared.ts', old_string: 'const x = 0', new_string: next }
        }
      ]
    })
    const arrival = [
      user('prompt'),
      reply('a-text', 'a'),
      reply('b-text', 'b'),
      edit('a-edit-1', 'a', 'const x = 1'),
      edit('b-edit-1', 'b', 'const x = 2'),
      edit('a-edit-2', 'a', 'const x = 3')
    ]
    const { messages: display } = projectTeamTranscriptSections(arrival)
    // The two lists really do differ for concurrent edits to one file...
    expect(ids(display)).not.toEqual(ids(arrival))
    const fromArrival = buildToolEditDiffSnapshotForPath(arrival, 'src/shared.ts')
    const fromDisplay = buildToolEditDiffSnapshotForPath(display, 'src/shared.ts')
    const added = (snapshot: string | null): string[] =>
      (snapshot || '').split('\n').filter((line) => line.startsWith('+const'))
    expect(added(fromArrival)).toEqual(['+const x = 1', '+const x = 2', '+const x = 3'])
    // ...and replaying the display order would misreport which edit came last,
    // which is why TranscriptPanel hands evidence the arrival-order list.
    expect(added(fromDisplay)).toEqual(['+const x = 1', '+const x = 3', '+const x = 2'])
    // The projection never mutates the arrival list it was given.
    expect(ids(arrival)).toEqual(['prompt', 'a-text', 'b-text', 'a-edit-1', 'b-edit-1', 'a-edit-2'])
  })
})
