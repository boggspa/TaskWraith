import { describe, expect, it } from 'vitest'
import { normalizeCatalogueChatRecord } from '../store/ThreadCatalogueNormalize'
import type { ChatRecord } from '../store/types'
import { createDefaultEnsembleConfig } from '../EnsembleDefaults'
import { createTeamConfig, isTeamOrderingTool, teamPeerRoster } from './TeamRound'

describe('durable Team identity', () => {
  const defaults = createDefaultEnsembleConfig('codex')
  const draft: ChatRecord = {
    appChatId: 'draft',
    scope: 'global',
    provider: 'codex',
    chatKind: 'ensemble',
    title: 'New Team',
    archived: false,
    createdAt: 1,
    updatedAt: 1,
    messages: [],
    runs: []
  }
  it('retains Team identity and does not recover any default authority from stale fields', () => {
    const team = createTeamConfig(defaults)
    expect(team.participants.map((seat) => seat.provider)).toEqual(
      defaults.participants.map((seat) => seat.provider)
    )
    const read = normalizeCatalogueChatRecord(
      { ...draft, ensemble: { ...team, bossmanParticipantId: team.participants[0]!.id } },
      () => 'codex'
    )
    expect(read.ensemble?.collaborationMode).toBe('team')
    expect(read.ensemble?.bossmanParticipantId).toBeUndefined()
    expect(read.ensemble?.captainParticipantIds).toEqual([])
    expect(read.ensemble?.participants.some((seat) => seat.instructions.includes('Boss'))).toBe(
      false
    )
    expect(
      normalizeCatalogueChatRecord({ ...draft, ensemble: defaults }, () => 'codex').ensemble
        ?.bossmanParticipantId
    ).toBeTruthy()
  })
  it('refuses an empty or ambiguous enabled Team roster', () => {
    const team = createTeamConfig(defaults)
    expect(() => teamPeerRoster({ ...team, participants: [] })).toThrow('Enable')
    expect(() =>
      teamPeerRoster({ ...team, participants: [team.participants[0]!, team.participants[0]!] })
    ).toThrow('unique')
  })

  it('treats ensemble_send as peer messaging, not an ordering action', () => {
    expect(isTeamOrderingTool('ensemble_send', { to: 'ensemble-codex', message: 'hi' })).toBe(false)
    expect(isTeamOrderingTool('ensemble_send', { to: 'user', message: 'done' })).toBe(false)
  })

  it('still treats delegation and turn-handoff tools as Team ordering', () => {
    expect(isTeamOrderingTool('ensemble_fanout', {})).toBe(true)
    expect(isTeamOrderingTool('ensemble_yield', {})).toBe(true)
    expect(isTeamOrderingTool('ensemble_control', { action: 'assign_work' })).toBe(true)
  })
})
