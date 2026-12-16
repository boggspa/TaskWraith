import { describe, expect, it } from 'vitest'
import type { ChatRecord, EnsembleParticipant } from '../../../main/store/types'
import type { EnsembleUserRosterMutation } from '../../../main/EnsembleUserRosterMutation'
import {
  createEnsembleRosterEditor,
  resolveSeatIdentityFollowingProvider,
  type EnsembleParticipantAddDraft
} from './ensembleRosterEditing'

function seat(overrides: Partial<EnsembleParticipant>): EnsembleParticipant {
  return {
    id: 'seat-claude',
    provider: 'claude',
    enabled: true,
    role: 'Claude',
    instructions: 'Contribute as Claude for this ensemble.',
    order: 1,
    model: 'claude-opus-4-7',
    permissionPresetId: 'read_only',
    ...overrides
  }
}

function ensembleChat(
  participants: EnsembleParticipant[],
  ensemble: Partial<NonNullable<ChatRecord['ensemble']>> = {}
): ChatRecord {
  return {
    appChatId: 'chat-1',
    chatKind: 'ensemble',
    scope: 'workspace',
    provider: 'claude',
    title: 'Roster',
    workspaceId: 'ws-1',
    workspacePath: '/repo',
    createdAt: 1,
    updatedAt: 1,
    archived: false,
    messages: [],
    runs: [],
    ensemble: { enabled: true, maxParticipants: 6, participants, ...ensemble }
  }
}

const threeSeats = [
  seat({ id: 'planner', role: 'Planner', order: 1 }),
  seat({ id: 'builder', provider: 'codex', role: 'Builder', model: 'gpt-5.5', order: 2 }),
  seat({ id: 'reviewer', role: 'Reviewer', order: 3 })
]

const codexDraft: EnsembleParticipantAddDraft = {
  provider: 'codex',
  model: 'gpt-5.5',
  reasoningEffort: 'high',
  enabled: true,
  authority: 'agent',
  autoApprovalsEnabled: false,
  role: 'Codex',
  instructions: 'Contribute as Codex for this ensemble.'
}

describe('resolveSeatIdentityFollowingProvider', () => {
  it('renames a seat still called after its provider when the provider changes', () => {
    expect(
      resolveSeatIdentityFollowingProvider(seat({}), 'codex', [
        seat({}),
        seat({ id: 'x', role: 'Planner' })
      ])
    ).toEqual({ role: 'Codex', instructions: 'Contribute as Codex for this ensemble.' })
  })

  it('treats a numbered default name as untouched and numbers the new name past taken ones', () => {
    const roster = [
      seat({ id: 'a', role: 'Claude 2' }),
      seat({ id: 'b', provider: 'codex', role: 'Codex' })
    ]
    expect(resolveSeatIdentityFollowingProvider(roster[0], 'codex', roster)).toMatchObject({
      role: 'Codex 2'
    })
  })

  it('keeps a typed name and its brief', () => {
    expect(
      resolveSeatIdentityFollowingProvider(seat({ role: 'Architect' }), 'codex', [seat({})])
    ).toEqual({})
  })

  it('renames but keeps an authored brief', () => {
    expect(
      resolveSeatIdentityFollowingProvider(seat({ instructions: 'Own the schema.' }), 'codex', [
        seat({})
      ])
    ).toEqual({ role: 'Codex' })
  })

  it('changes nothing when the provider stays the same', () => {
    expect(resolveSeatIdentityFollowingProvider(seat({}), 'claude', [seat({})])).toEqual({})
  })
})

describe('createEnsembleRosterEditor', () => {
  it('is null for a solo chat', () => {
    const chat = { ...ensembleChat([]), chatKind: 'single' as const, ensemble: undefined }
    expect(
      createEnsembleRosterEditor({
        chat,
        participants: [],
        selectedParticipantId: null,
        onSelectParticipant: () => undefined,
        onChatChange: () => undefined
      })
    ).toBeNull()
  })

  it('adds a seat after the selected one, saves it and selects it', () => {
    const saved: ChatRecord[] = []
    const selected: string[] = []
    const editor = createEnsembleRosterEditor({
      chat: ensembleChat(threeSeats),
      participants: threeSeats,
      selectedParticipantId: 'planner',
      onSelectParticipant: (id) => selected.push(id),
      onChatChange: (next) => saved.push(next)
    })!

    const addedId = editor.addParticipant(codexDraft)

    expect(addedId).toBeTruthy()
    expect(saved).toHaveLength(1)
    const roster = saved[0].ensemble!.participants
    expect(roster.map((participant) => participant.role)).toEqual([
      'Planner',
      'Codex',
      'Builder',
      'Reviewer'
    ])
    expect(roster.map((participant) => participant.order)).toEqual([1, 2, 3, 4])
    expect(roster[1]).toMatchObject({ id: addedId, provider: 'codex', reasoningEffort: 'high' })
    expect(selected).toEqual([addedId])
  })

  it('sends an add to the live lane during a running round', () => {
    const mutations: EnsembleUserRosterMutation[] = []
    const saved: ChatRecord[] = []
    const editor = createEnsembleRosterEditor({
      chat: ensembleChat(threeSeats, {
        activeRound: {
          roundId: 'r1',
          status: 'running',
          prompt: 'Go',
          startedAt: '2026-12-16T00:00:00.000Z',
          participants: [
            {
              participantId: 'planner',
              provider: 'claude',
              role: 'Planner',
              order: 1,
              status: 'running'
            }
          ]
        }
      }),
      participants: threeSeats,
      selectedParticipantId: 'planner',
      onSelectParticipant: () => undefined,
      onChatChange: (next) => saved.push(next),
      onLiveRosterMutation: (mutation) => mutations.push(mutation)
    })!

    editor.addParticipant(codexDraft)

    expect(saved).toEqual([])
    expect(mutations).toHaveLength(1)
    expect(mutations[0]).toMatchObject({ action: 'add', authority: 'agent' })
  })

  it('removes a seat above the floor and moves the selection to the seat before it', () => {
    const saved: ChatRecord[] = []
    const selected: string[] = []
    const removed: string[] = []
    const editor = createEnsembleRosterEditor({
      chat: ensembleChat(threeSeats),
      participants: threeSeats,
      selectedParticipantId: 'builder',
      onSelectParticipant: (id) => selected.push(id),
      onChatChange: (next) => saved.push(next),
      onParticipantRemoved: (id) => removed.push(id)
    })!

    expect(editor.removeControl('builder')).toEqual({
      disabled: false,
      title: 'Remove the selected participant'
    })
    editor.removeParticipant('builder')

    expect(saved[0].ensemble!.participants.map((participant) => participant.id)).toEqual([
      'planner',
      'reviewer'
    ])
    expect(selected).toEqual(['planner'])
    expect(removed).toEqual(['builder'])
  })

  it('refuses to remove the Boss and says why', () => {
    const saved: ChatRecord[] = []
    const editor = createEnsembleRosterEditor({
      chat: ensembleChat(threeSeats, { bossmanParticipantId: 'planner' }),
      participants: threeSeats,
      selectedParticipantId: 'planner',
      onSelectParticipant: () => undefined,
      onChatChange: (next) => saved.push(next)
    })!

    expect(editor.removeControl('planner')).toEqual({
      disabled: true,
      title: 'Assign another Boss before removing this participant.'
    })
    editor.removeParticipant('planner')
    expect(saved).toEqual([])
  })

  it('keeps a Team at one member', () => {
    const solo = [seat({ id: 'only' })]
    const saved: ChatRecord[] = []
    const editor = createEnsembleRosterEditor({
      chat: ensembleChat(solo, { collaborationMode: 'team' }),
      participants: solo,
      selectedParticipantId: 'only',
      onSelectParticipant: () => undefined,
      onChatChange: (next) => saved.push(next),
      onCollapseToSolo: () => undefined
    })!

    expect(editor.removeControl('only')).toEqual({
      disabled: true,
      title: 'A Team must retain one participant.'
    })
    editor.removeParticipant('only')
    expect(saved).toEqual([])
  })

  it('reorders by moving a seat onto another', () => {
    const saved: ChatRecord[] = []
    const editor = createEnsembleRosterEditor({
      chat: ensembleChat(threeSeats),
      participants: threeSeats,
      selectedParticipantId: null,
      onSelectParticipant: () => undefined,
      onChatChange: (next) => saved.push(next)
    })!

    editor.moveParticipant('reviewer', 'planner')

    expect(saved[0].ensemble!.participants.map((participant) => participant.id)).toEqual([
      'reviewer',
      'planner',
      'builder'
    ])
  })

  it('renames by patching the seat and saving the roster', () => {
    const saved: ChatRecord[] = []
    const editor = createEnsembleRosterEditor({
      chat: ensembleChat(threeSeats),
      participants: threeSeats,
      selectedParticipantId: 'builder',
      onSelectParticipant: () => undefined,
      onChatChange: (next) => saved.push(next)
    })!

    editor.updateParticipant('builder', { role: 'Implementer' })

    expect(saved[0].ensemble!.participants[1]).toMatchObject({ id: 'builder', role: 'Implementer' })
  })
})
