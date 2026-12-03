import { describe, expect, it } from 'vitest'
import type { EnsembleParticipant } from '../store/types'
import {
  buildParticipantAliasMap,
  ensembleDmTargetResolutionError,
  findAllMentions,
  findFirstMention,
  generateModelAliases,
  getParticipantAliases,
  hasMention,
  isGroupMentionToken,
  isReservedMentionToken,
  isUserMentionToken,
  normalizeAlias,
  resolveEnsembleDmTargetForDispatch,
  resolvePhraseToParticipant,
  resolveSingleEnsembleDmTarget,
  resolveYieldTargetDetail
} from './EnsembleMentionAlias'

/**
 * Smoke + behaviour tests for the shared `@`-mention alias resolver.
 *
 * The resolver underpins three production surfaces (composer overlay
 * tokeniser, send-side DM routing, orchestrator auto-promotion) so
 * coverage here doubles as a regression net for all three. Tests are
 * deliberately tied to realistic 1.0.3+ model strings so that when
 * 1.0.4 introduces same-provider participants (two Claudes, two
 * Codexes, etc.), the model-name disambiguation keeps working.
 */

function participant(
  p: Partial<EnsembleParticipant> & Pick<EnsembleParticipant, 'id' | 'provider'>
): EnsembleParticipant {
  return {
    enabled: true,
    role: '',
    instructions: '',
    order: 0,
    ...p
  } as EnsembleParticipant
}

const CODEX = participant({
  id: 'ensemble-codex',
  provider: 'codex',
  role: 'Planner',
  model: 'gpt-5.5'
})
const CODEX_MINI = participant({
  id: 'ensemble-codex-mini',
  provider: 'codex',
  role: 'Reviewer',
  model: 'gpt-5.4-mini',
  order: 1
})
const CLAUDE = participant({
  id: 'ensemble-claude',
  provider: 'claude',
  role: 'Critic',
  model: 'claude-sonnet-4-7',
  order: 2
})
const GEMINI = participant({
  id: 'ensemble-gemini',
  provider: 'gemini',
  role: 'Researcher',
  model: 'gemini-2.5-flash-lite',
  order: 3
})
const KIMI = participant({
  id: 'ensemble-kimi',
  provider: 'kimi',
  role: 'Coder',
  model: 'kimi-k2.7-code-thinking',
  order: 4
})

const QUARTET = [CODEX, CLAUDE, GEMINI, KIMI]

describe('normalizeAlias', () => {
  it('lowercases and collapses whitespace + hyphens + underscores', () => {
    expect(normalizeAlias('GPT-5.5')).toBe('gpt 5.5')
    expect(normalizeAlias('Sonnet  4.7')).toBe('sonnet 4.7')
    expect(normalizeAlias('Kimi_K2.7_Code')).toBe('kimi k2.7 code')
    expect(normalizeAlias('  Flash--Lite  ')).toBe('flash lite')
  })
})

describe('generateModelAliases', () => {
  it('codex: includes bare version + gpt-prefixed + suffix variants', () => {
    const aliases = generateModelAliases('codex', 'gpt-5.5')
    expect(aliases).toContain('5.5')
    expect(aliases).toContain('gpt 5.5')
    // Concat form for fast typists.
    expect(aliases).toContain('gpt5.5')
  })

  it('codex: handles mini / suffix variants', () => {
    const aliases = generateModelAliases('codex', 'gpt-5.4-mini')
    expect(aliases).toContain('5.4 mini')
    expect(aliases).toContain('gpt 5.4 mini')
    expect(aliases).toContain('5.4')
  })

  it('claude: includes family + family+version + claude-prefixed forms', () => {
    const aliases = generateModelAliases('claude', 'claude-sonnet-4-7')
    expect(aliases).toContain('sonnet')
    expect(aliases).toContain('sonnet 4.7')
    expect(aliases).toContain('claude sonnet 4.7')
  })

  it('claude: fable single-digit and minor versions', () => {
    const aliases52 = generateModelAliases('claude', 'claude-fable-5-2')
    expect(aliases52).toContain('fable')
    expect(aliases52).toContain('fable 5.2')
    expect(aliases52).toContain('claude fable 5.2')

    const aliases = generateModelAliases('claude', 'claude-fable-5-1m')
    expect(aliases).toContain('fable')
    expect(aliases).toContain('fable 5')
    expect(aliases).toContain('claude fable 5')
    expect(aliases).toContain('fable 5 1m')
    // Must NOT parse the context marker as a version (no "fable 5.1").
    expect(aliases).not.toContain('fable 5.1')
  })

  it('claude: mythos single-digit version aliases resolve like other Claude families', () => {
    const aliases = generateModelAliases('claude', 'claude-mythos-5')
    expect(aliases).toContain('mythos')
    expect(aliases).toContain('mythos 5')
    expect(aliases).toContain('claude mythos 5')
  })

  it('kimi: current Coding names and legacy Code aliases both resolve', () => {
    const aliases = generateModelAliases('kimi', 'kimi-k2.7-code-thinking')
    expect(aliases).toContain('k2.7')
    expect(aliases).toContain('kimi k2.7')
    expect(aliases).toContain('k2.7 code')
    expect(aliases).toContain('kimi k2.7 code')
    expect(aliases).toContain('k2.7 code thinking')
    expect(aliases).toContain('k2.7 coding')
    expect(aliases).toContain('kimi k2.7 coding')
    expect(aliases).toContain('k2.7 coding thinking')
  })

  it('kimi: legacy K2.6 aliases still resolve for old participants', () => {
    const aliases = generateModelAliases('kimi', 'kimi-k2.6-thinking')
    expect(aliases).toContain('k2.6')
    expect(aliases).toContain('kimi k2.6')
    expect(aliases).toContain('k2.6 thinking')
  })

  it('gemini: variant + tail-only aliases for Flash Lite et al.', () => {
    const aliases = generateModelAliases('gemini', 'gemini-2.5-flash-lite')
    expect(aliases).toContain('2.5 flash lite')
    expect(aliases).toContain('flash lite')
    expect(aliases).toContain('gemini 2.5 flash lite')
    // Final-word alias so two Geminis distinguished by Pro / Flash /
    // Lite can be tagged by the trailing word alone.
    expect(aliases).toContain('lite')
  })

  it('ollama: supports Qwen colon tags as mentionable model aliases', () => {
    const aliases = generateModelAliases('ollama', 'qwen3.5:9b')
    expect(aliases).toContain('qwen 3.5 9b')
    expect(aliases).toContain('qwen3.5 9b')
    expect(aliases).toContain('qwen')
    expect(aliases).toContain('qwen 3.5')
  })

  it('ollama: supports the Qwen 3.8 MLX tag as a complete model alias', () => {
    const aliases = generateModelAliases('ollama', 'qwen3.8:27b-mlx')
    expect(aliases).toContain('qwen 3.8 27b mlx')
    expect(aliases).toContain('qwen 3.8')
  })

  it('ollama: supports Ornith as a branded mention alias', () => {
    const aliases = generateModelAliases('ollama', 'ornith:35b')
    expect(aliases).toContain('ornith 35b')
    expect(aliases).toContain('ornith')
  })

  it('ollama: supports Muse Glimmer without stealing the first-class Muse alias', () => {
    const aliases = generateModelAliases('ollama', 'muse-glimmer:30b-mlx')
    expect(aliases).toContain('muse glimmer')
    expect(aliases).toContain('muse glimmer 30b mlx')
    expect(aliases).not.toContain('muse')
  })

  it('ollama: supports the complete Nemotron 3.5 Lightning family mention', () => {
    const aliases = generateModelAliases('ollama', 'nemotron-3.5-lightning:30b-mlx')
    expect(aliases).toContain('nemotron 3.5 lightning')
    expect(aliases).toContain('nemotron 3.5 lightning 30b mlx')
  })
})

describe('getParticipantAliases', () => {
  it('includes id, provider, role, and model aliases', () => {
    const aliases = new Set(getParticipantAliases(CODEX))
    expect(aliases.has('ensemble codex')).toBe(true)
    expect(aliases.has('codex')).toBe(true)
    expect(aliases.has('planner')).toBe(true)
    expect(aliases.has('gpt 5.5')).toBe(true)
    expect(aliases.has('5.5')).toBe(true)
  })

  it('skips reserved tokens that might land in role slot', () => {
    const sneaky = participant({
      id: 'ensemble-user',
      provider: 'codex',
      role: 'me',
      model: 'gpt-5.5'
    })
    const aliases = new Set(getParticipantAliases(sneaky))
    expect(aliases.has('me')).toBe(false)
  })

  it('keeps background as a seat alias while reserving BG for the whole group', () => {
    const background = participant({
      id: 'ensemble-shell',
      provider: 'claude',
      role: 'Shell helper',
      stageRole: 'background' as EnsembleParticipant['stageRole']
    })
    const aliases = new Set(getParticipantAliases(background))
    expect(aliases.has('bg')).toBe(false)
    expect(aliases.has('background')).toBe(true)
    expect(new Set(getParticipantAliases(CLAUDE)).has('bg')).toBe(false)
  })

  it('does not let participant roles steal canonical group tokens', () => {
    for (const role of ['All', 'Captains', 'Management']) {
      const namedGroup = participant({
        id: `ensemble-${role.toLowerCase()}-role`,
        provider: 'codex',
        role
      })
      expect(getParticipantAliases(namedGroup)).not.toContain(role.toLowerCase())
    }
    expect(
      getParticipantAliases(
        participant({ id: 'ensemble-captain-role', provider: 'codex', role: 'Captain' })
      )
    ).toContain('captain')
  })
})

describe('isReservedMentionToken', () => {
  it('reserves the user-referencing pronouns', () => {
    expect(isReservedMentionToken('me')).toBe(true)
    expect(isReservedMentionToken('self')).toBe(true)
    // 1.0.4 — `user` / `human` / `you` are NO LONGER in
    // RESERVED_TOKENS. They now resolve to a UserMentionMatch
    // instead of being blackholed. See USER_ALIASES + the
    // `user-mention resolution` describe block.
    expect(isReservedMentionToken('user')).toBe(false)
    expect(isReservedMentionToken('human')).toBe(false)
    expect(isReservedMentionToken('codex')).toBe(false)
  })
})

describe('isUserMentionToken', () => {
  it('matches the user-mention aliases (user / human / you)', () => {
    expect(isUserMentionToken('user')).toBe(true)
    expect(isUserMentionToken('human')).toBe(true)
    expect(isUserMentionToken('you')).toBe(true)
    // Case + surrounding whitespace are normalised away.
    expect(isUserMentionToken('  USER ')).toBe(true)
  })
  it('does not match participants or the self-reserved tokens', () => {
    expect(isUserMentionToken('codex')).toBe(false)
    expect(isUserMentionToken('me')).toBe(false)
    expect(isUserMentionToken('self')).toBe(false)
    expect(isUserMentionToken('')).toBe(false)
  })
})

describe('isGroupMentionToken', () => {
  it('recognises only the provider-neutral public group aliases', () => {
    for (const token of [
      '@All',
      '@Captains',
      'management',
      'scouts',
      '@Workers',
      'reviewers',
      '@BG'
    ]) {
      expect(isGroupMentionToken(token)).toBe(true)
    }
    expect(isGroupMentionToken('@Scout')).toBe(false)
    expect(isGroupMentionToken('@Background')).toBe(false)
  })
})

describe('buildParticipantAliasMap', () => {
  it('points each alias to the claiming participant(s)', () => {
    const map = buildParticipantAliasMap(QUARTET)
    expect(map.byAlias.get('codex')?.[0]).toBe(CODEX)
    expect(map.byAlias.get('gpt 5.5')?.[0]).toBe(CODEX)
    expect(map.byAlias.get('sonnet 4.7')?.[0]).toBe(CLAUDE)
    expect(map.byAlias.get('flash lite')?.[0]).toBe(GEMINI)
    expect(map.byAlias.get('k2.7 code')?.[0]).toBe(KIMI)
  })

  it('tracks word counts so longest-prefix wins', () => {
    const map = buildParticipantAliasMap(QUARTET)
    expect(map.aliasWordCount.get('codex')).toBe(1)
    expect(map.aliasWordCount.get('gpt 5.5')).toBe(2)
    expect(map.aliasWordCount.get('claude sonnet 4.7')).toBe(3)
  })
})

describe('findFirstMention — legacy single-token (back-compat)', () => {
  it('matches @codex by provider name', () => {
    const result = findFirstMention('@codex go ahead', QUARTET)
    expect(result?.kind).toBe('participant')
    if (result?.kind === 'participant') expect(result.participant.id).toBe(CODEX.id)
    expect(result?.text).toBe('codex')
    expect(result?.consumedLength).toBe('@codex'.length)
  })

  it('matches @Planner by role', () => {
    const result = findFirstMention('@Planner can you draft this?', QUARTET)
    expect(result?.kind).toBe('participant')
    if (result?.kind === 'participant') expect(result.participant.id).toBe(CODEX.id)
    expect(result?.text).toBe('Planner')
  })

  it('rejects email-style @ inside a word', () => {
    expect(findFirstMention('email chris@example.com', QUARTET)).toBeNull()
  })

  it('rejects reserved @me / @self', () => {
    // `@user` USED to be rejected (returned null) but as of 1.0.4
    // it resolves to a UserMentionMatch. See the
    // `user-mention resolution` block below for the new behaviour.
    expect(findFirstMention('thanks @me', QUARTET)).toBeNull()
    expect(findFirstMention('back to @self', QUARTET)).toBeNull()
  })
})

describe('findFirstMention — multi-word model aliases (the 1.0.4 lift)', () => {
  it('resolves @GPT 5.5 to the codex participant', () => {
    const result = findFirstMention('Hey @GPT 5.5 take a look', QUARTET)
    expect(result?.kind).toBe('participant')
    if (result?.kind === 'participant') expect(result.participant.id).toBe(CODEX.id)
    expect(result?.text).toBe('GPT 5.5')
    expect(result?.consumedLength).toBe('@GPT 5.5'.length)
  })

  it('resolves @Sonnet 4.7 to the claude participant', () => {
    const result = findFirstMention('plz review @Sonnet 4.7', QUARTET)
    expect(result?.kind).toBe('participant')
    if (result?.kind === 'participant') expect(result.participant.id).toBe(CLAUDE.id)
    expect(result?.text).toBe('Sonnet 4.7')
  })

  it('resolves @Flash Lite to the gemini participant', () => {
    const result = findFirstMention('@Flash Lite please summarise', QUARTET)
    expect(result?.kind).toBe('participant')
    if (result?.kind === 'participant') expect(result.participant.id).toBe(GEMINI.id)
    expect(result?.text).toBe('Flash Lite')
  })

  it('resolves @Kimi K2.7 Coding to the kimi participant', () => {
    const result = findFirstMention('@Kimi K2.7 Coding weigh in', QUARTET)
    expect(result?.kind).toBe('participant')
    if (result?.kind === 'participant') expect(result.participant.id).toBe(KIMI.id)
    expect(result?.text).toBe('Kimi K2.7 Coding')
  })

  it('retains the legacy @Kimi K2.7 Code alias', () => {
    const result = findFirstMention('@Kimi K2.7 Code weigh in', QUARTET)
    expect(result?.kind).toBe('participant')
    if (result?.kind === 'participant') expect(result.participant.id).toBe(KIMI.id)
  })

  it('prefers longest-prefix when shorter prefixes also resolve', () => {
    // "kimi" alone resolves to KIMI, but "kimi k2.7 code thinking" is a
    // 4-word alias that must win when present.
    const result = findFirstMention('@Kimi K2.7 Code Thinking please', QUARTET)
    expect(result?.kind).toBe('participant')
    if (result?.kind === 'participant') expect(result.participant.id).toBe(KIMI.id)
    expect(result?.text).toBe('Kimi K2.7 Code Thinking')
  })

  it('falls back to shorter prefix when the longer one does not match', () => {
    // "@codex super-duper" — no "codex super-duper" alias, so it
    // resolves "codex" alone and leaves "super-duper" as trailing text.
    const result = findFirstMention('@codex super-duper move', QUARTET)
    expect(result?.kind).toBe('participant')
    if (result?.kind === 'participant') expect(result.participant.id).toBe(CODEX.id)
    expect(result?.text).toBe('codex')
  })

  it('excludes self-mentions via excludeIds', () => {
    const result = findFirstMention('@codex I am Codex, deferring', QUARTET, new Set([CODEX.id]))
    // Codex narrating itself by provider name → null when excluded.
    expect(result).toBeNull()
  })

  it('handles hyphen + concat alias forms', () => {
    // `@gpt-5.5` should resolve as well as `@GPT 5.5` and `@gpt5.5`.
    const checks = ['@gpt-5.5 hi', '@gpt5.5 hi', '@GPT 5.5 hi']
    for (const text of checks) {
      const match = findFirstMention(text, QUARTET)
      expect(match?.kind).toBe('participant')
      if (match?.kind === 'participant') expect(match.participant.id).toBe(CODEX.id)
    }
  })
})

describe('findAllMentions', () => {
  it('returns multiple mentions in order', () => {
    const all = findAllMentions('First @codex then @Sonnet 4.7 and @Flash Lite', QUARTET)
    expect(all).toHaveLength(3)
    expect(all[0].kind).toBe('participant')
    expect(all[1].kind).toBe('participant')
    expect(all[2].kind).toBe('participant')
    if (all[0].kind === 'participant') expect(all[0].participant.id).toBe(CODEX.id)
    if (all[1].kind === 'participant') expect(all[1].participant.id).toBe(CLAUDE.id)
    if (all[2].kind === 'participant') expect(all[2].participant.id).toBe(GEMINI.id)
  })

  it('preserves indices that point at the `@` character', () => {
    const text = 'hi @codex go'
    const all = findAllMentions(text, QUARTET)
    expect(text[all[0].atIndex]).toBe('@')
  })

  it('returns participant, group, and user mentions in source order', () => {
    const all = findAllMentions('@codex then @Reviewers then @user', QUARTET)
    expect(all.map((match) => match.kind)).toEqual(['participant', 'group', 'user'])
    expect(all[1]).toMatchObject({ kind: 'group', group: 'reviewers', text: 'Reviewers' })
  })

  it('resolves group mentions without a roster and leaves punctuation outside the match', () => {
    const text = '@SCOUTS, please inspect.'
    const [match] = findAllMentions(text, [])
    expect(match).toMatchObject({
      kind: 'group',
      group: 'scouts',
      text: 'SCOUTS',
      consumedLength: '@SCOUTS'.length
    })
    expect(text.slice(match.atIndex + match.consumedLength)).toBe(', please inspect.')
  })
})

describe('hasMention', () => {
  it('short-circuits with no @ in the text', () => {
    expect(hasMention('plain text', QUARTET)).toBe(false)
  })
  it('returns true for resolved mentions', () => {
    expect(hasMention('hi @codex', QUARTET)).toBe(true)
    expect(hasMention('hi @GPT 5.5', QUARTET)).toBe(true)
    expect(hasMention('hi @All', [])).toBe(true)
  })
  it('returns false for emails / unresolved tokens', () => {
    expect(hasMention('chris@example.com', QUARTET)).toBe(false)
    expect(hasMention('@unknownmodel', QUARTET)).toBe(false)
  })
})

describe('resolvePhraseToParticipant (legacy single-phrase entry point)', () => {
  it('resolves bare provider name', () => {
    expect(resolvePhraseToParticipant('codex', QUARTET)?.id).toBe(CODEX.id)
  })
  it('resolves multi-word model phrase', () => {
    expect(resolvePhraseToParticipant('gpt 5.5', QUARTET)?.id).toBe(CODEX.id)
    expect(resolvePhraseToParticipant('sonnet 4.7', QUARTET)?.id).toBe(CLAUDE.id)
  })
  it('honours excludeIds', () => {
    expect(resolvePhraseToParticipant('codex', QUARTET, new Set([CODEX.id]))).toBeNull()
  })
})

describe('Same-provider disambiguation (1.0.4 forward-look)', () => {
  it('GPT 5.5 vs GPT 5.4 Mini route to the right Codex participant', () => {
    const set = [CODEX, CODEX_MINI]
    const m1 = findFirstMention('@GPT 5.5 go', set)
    expect(m1?.kind).toBe('participant')
    if (m1?.kind === 'participant') expect(m1.participant.id).toBe(CODEX.id)
    const m2 = findFirstMention('@GPT 5.4 Mini go', set)
    expect(m2?.kind).toBe('participant')
    if (m2?.kind === 'participant') expect(m2.participant.id).toBe(CODEX_MINI.id)
    // The shared "codex" alias is intentionally non-routeable when
    // more than one enabled Codex participant exists. The mention
    // resolver still returns the candidate set so orchestrator callers
    // can warn instead of silently dropping the bad tag.
    const match = findFirstMention('@codex go', set)
    expect(match?.kind).toBe('participant')
    if (match?.kind === 'participant') {
      expect(match.participant.id).toBe(CODEX.id)
      expect(match.ambiguousAmong?.map((p) => p.id)).toEqual([CODEX_MINI.id])
    }
    expect(resolvePhraseToParticipant('codex', set)).toBeNull()
  })

  it('marks @codex ambiguous between two Codex peers', () => {
    // The 1.0.4 repro: speaker is Kimi, the ensemble has two Codex
    // participants, the model writes plain `@codex`. This must not
    // auto-promote either Codex lane; role/model/id mentions remain
    // the explicit routing surface.
    const set = [CODEX, CODEX_MINI, KIMI]
    const match = findFirstMention('@codex go', set, new Set([KIMI.id]))
    expect(match?.kind).toBe('participant')
    if (match?.kind === 'participant') {
      expect(match.participant.id).toBe(CODEX.id)
      expect(match.ambiguousAmong?.map((p) => p.id)).toEqual([CODEX_MINI.id])
    }
    expect(resolvePhraseToParticipant('codex', set, new Set([KIMI.id]))).toBeNull()
  })

  it('drops ambiguity flag once speaker-exclusion narrows to a single Codex', () => {
    // Speaker IS one of the Codex peers — excluding them leaves just
    // the OTHER Codex, so there is no actual ambiguity for the user
    // to disambiguate. No warning should fire.
    const set = [CODEX, CODEX_MINI]
    const match = findFirstMention('@codex go', set, new Set([CODEX.id]))
    expect(match?.kind).toBe('participant')
    if (match?.kind === 'participant') {
      expect(match.participant.id).toBe(CODEX_MINI.id)
      expect(match.ambiguousAmong).toBeUndefined()
    }
  })

  it('unambiguous role-name mention does not flag ambiguity', () => {
    // `@Reviewer` is unique to CODEX_MINI — only one candidate before
    // speaker-exclusion even runs, no warning.
    const set = [CODEX, CODEX_MINI]
    const match = findFirstMention('@Reviewer please', set)
    expect(match?.kind).toBe('participant')
    if (match?.kind === 'participant') {
      expect(match.participant.id).toBe(CODEX_MINI.id)
      expect(match.ambiguousAmong).toBeUndefined()
    }
  })
})

describe('user-mention resolution', () => {
  /**
   * `@user` / `@human` / `@you` are visible user-address tokens.
   * The resolver returns a UserMentionMatch (no `participant` field)
   * so routing code can distinguish them from participant targets.
   *
   * Resolved even when the ensemble has no participants — these
   * aliases are panel-independent.
   */
  const CODEX: EnsembleParticipant = participant({
    id: 'codex',
    provider: 'codex',
    role: 'Worker',
    model: 'gpt-5.5'
  })

  it('resolves @user to a UserMentionMatch', () => {
    const match = findFirstMention('@user back to you', [CODEX])
    expect(match?.kind).toBe('user')
    expect(match?.text.toLowerCase()).toBe('user')
  })

  it('resolves @human and @you the same way', () => {
    const matchHuman = findFirstMention('@human ready?', [CODEX])
    expect(matchHuman?.kind).toBe('user')

    const matchYou = findFirstMention('@you should approve this', [CODEX])
    expect(matchYou?.kind).toBe('user')
  })

  it('resolves user-mentions even when the ensemble has no participants', () => {
    // The user-mention path must be panel-independent — a chat
    // with no ensemble participants should still recognise the
    // token so the renderer can style it consistently.
    const match = findFirstMention('@user thoughts?', [])
    expect(match?.kind).toBe('user')
  })

  it('still does NOT resolve @me / @self (self-references stay reserved)', () => {
    expect(findFirstMention('@me speaking', [CODEX])).toBeNull()
    expect(findFirstMention('@self note', [CODEX])).toBeNull()
  })

  it('strips trailing punctuation before matching user aliases', () => {
    // `@user.` and `@user,` both resolve — same trailing-punct
    // strip as participant aliases.
    expect(findFirstMention('@user.', [CODEX])?.kind).toBe('user')
    expect(findFirstMention('@user,', [CODEX])?.kind).toBe('user')
  })

  it('participant mentions before a user mention are still resolved in order', () => {
    // `findAllMentions` should yield both — runtime routing ignores
    // the user-address token, and the renderer overlay still styles it.
    const matches = findAllMentions('@codex then @user', [CODEX])
    expect(matches.length).toBe(2)
    expect(matches[0].kind).toBe('participant')
    expect(matches[1].kind).toBe('user')
  })
})

describe('resolveSingleEnsembleDmTarget', () => {
  const panel = [CODEX, CLAUDE, GEMINI, KIMI]

  it('returns the id when exactly one participant is tagged (provider or role)', () => {
    expect(resolveSingleEnsembleDmTarget('@codex look at this', panel)).toBe('ensemble-codex')
    expect(resolveSingleEnsembleDmTarget('hey @Critic thoughts?', panel)).toBe('ensemble-claude')
  })

  it('returns null when two or more participants are tagged (panel round)', () => {
    expect(resolveSingleEnsembleDmTarget('@codex and @Critic compare', panel)).toBeNull()
  })

  it('returns null when no participant is tagged', () => {
    expect(resolveSingleEnsembleDmTarget('just a normal message', panel)).toBeNull()
    expect(resolveSingleEnsembleDmTarget('', panel)).toBeNull()
  })

  it('ignores user-address mentions (not a DM target)', () => {
    expect(resolveSingleEnsembleDmTarget('@user what do you think', panel)).toBeNull()
  })

  it('keeps roster-group mentions panel-routed', () => {
    expect(resolveSingleEnsembleDmTarget('@All compare this', panel)).toBeNull()
    expect(resolveSingleEnsembleDmTarget('@Captains decide this', panel)).toBeNull()
    expect(resolveSingleEnsembleDmTarget('@Management review this', panel)).toBeNull()
    expect(resolveSingleEnsembleDmTarget('@Reviewers verify this', panel)).toBeNull()
  })

  it('returns null for ambiguous provider mentions', () => {
    expect(resolveSingleEnsembleDmTarget('@codex review this', [CODEX, CODEX_MINI])).toBeNull()
  })

  it('dedupes repeated mentions of one participant to a single target', () => {
    expect(resolveSingleEnsembleDmTarget('@codex @codex urgent', panel)).toBe('ensemble-codex')
  })

  it('keeps a sole BG mention in the panel round instead of turning it into a DM', () => {
    const background = participant({
      id: 'ensemble-shell',
      provider: 'claude',
      role: 'Shell helper',
      stageRole: 'background' as EnsembleParticipant['stageRole']
    })
    expect(resolveSingleEnsembleDmTarget('@BG run tests', [CODEX, background])).toBeNull()
  })
})

describe('resolveEnsembleDmTargetForDispatch — MAIN routing authority', () => {
  const CLAUDE_WRITE = participant({
    id: 'claude-write',
    provider: 'claude',
    role: 'Builder',
    model: 'claude-fable-5',
    order: 1,
    permissionPresetId: 'workspace_write'
  })
  const CLAUDE_READ = participant({
    id: 'claude-read',
    provider: 'claude',
    role: 'Reviewer',
    model: 'claude-opus-4-7',
    order: 2,
    permissionPresetId: 'read_only'
  })

  it.each([
    ['write-first', [CLAUDE_WRITE, CLAUDE_READ]],
    ['read-first', [CLAUDE_READ, CLAUDE_WRITE]]
  ])(
    'rejects an ambiguous provider alias and ignores the renderer advisory (%s)',
    (_label, roster) => {
      expect(
        resolveEnsembleDmTargetForDispatch({
          text: '@claude review this',
          participants: roster,
          advisoryParticipantId: roster[0].id
        })
      ).toMatchObject({ kind: 'ambiguous' })
    }
  )

  it.each([
    ['write-first', [CLAUDE_WRITE, CLAUDE_READ]],
    ['read-first', [CLAUDE_READ, CLAUDE_WRITE]]
  ])('resolves unique model aliases independently of roster order (%s)', (_label, roster) => {
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '@Fable 5 take this',
        participants: roster,
        advisoryParticipantId: CLAUDE_READ.id
      })
    ).toEqual({ kind: 'target', participantId: CLAUDE_WRITE.id, source: 'plain' })
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '@Opus 4.7 review this',
        participants: roster,
        advisoryParticipantId: CLAUDE_WRITE.id
      })
    ).toEqual({ kind: 'target', participantId: CLAUDE_READ.id, source: 'plain' })
  })

  it('preserves an exact structured picker target when display aliases collide', () => {
    const duplicateRoleWrite = { ...CLAUDE_WRITE, role: 'Reviewer' }
    for (const roster of [
      [duplicateRoleWrite, CLAUDE_READ],
      [CLAUDE_READ, duplicateRoleWrite]
    ]) {
      expect(
        resolveEnsembleDmTargetForDispatch({
          text: 'Please [@Reviewer](ensemble-dm://claude-read) check this',
          participants: roster,
          advisoryParticipantId: duplicateRoleWrite.id
        })
      ).toEqual({ kind: 'target', participantId: CLAUDE_READ.id, source: 'structured' })
    }
  })

  it('uses the exact composer picker id for one ambiguous plain tag', () => {
    const duplicateRoleWrite = { ...CLAUDE_WRITE, role: 'Reviewer' }
    for (const roster of [
      [duplicateRoleWrite, CLAUDE_READ],
      [CLAUDE_READ, duplicateRoleWrite]
    ]) {
      expect(
        resolveEnsembleDmTargetForDispatch({
          text: 'Please @Reviewer check this',
          participants: roster,
          exactPickerParticipantId: CLAUDE_READ.id
        })
      ).toEqual({ kind: 'target', participantId: CLAUDE_READ.id, source: 'picker' })
    }
  })

  it('does not let a picker id override another participant signal', () => {
    const duplicateRoleWrite = { ...CLAUDE_WRITE, role: 'Reviewer' }
    const builder = { ...CLAUDE_WRITE, id: 'claude-builder', role: 'Builder' }
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: 'Please @Reviewer and @Builder check this',
        participants: [duplicateRoleWrite, CLAUDE_READ, builder],
        exactPickerParticipantId: CLAUDE_READ.id
      })
    ).toMatchObject({ kind: 'ambiguous' })
  })

  it('keeps two unique participant mentions panel-routed despite renderer hints', () => {
    const boss = { ...CLAUDE_WRITE, id: 'boss', role: 'Boss' }
    const work2 = { ...CLAUDE_READ, id: 'work2', role: 'Work2' }
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '@Boss re-allocate @Work2 and sign off this slice',
        participants: [boss, work2],
        advisoryParticipantId: boss.id,
        exactPickerParticipantId: work2.id
      })
    ).toEqual({ kind: 'multiple' })
  })

  it('accepts an advisory exact id only when the prompt has no participant routing signal', () => {
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: 'Retry the last request',
        participants: [CLAUDE_WRITE, CLAUDE_READ],
        advisoryParticipantId: CLAUDE_READ.id
      })
    ).toEqual({ kind: 'target', participantId: CLAUDE_READ.id, source: 'advisory' })
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '@Builder take this',
        participants: [CLAUDE_WRITE, CLAUDE_READ],
        advisoryParticipantId: CLAUDE_READ.id
      })
    ).toEqual({ kind: 'target', participantId: CLAUDE_WRITE.id, source: 'plain' })
  })

  it('does not let a renderer advisory collapse a group routing signal to one DM', () => {
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '@Workers take this',
        participants: [CLAUDE_WRITE, CLAUDE_READ],
        advisoryParticipantId: CLAUDE_READ.id,
        exactPickerParticipantId: CLAUDE_WRITE.id
      })
    ).toEqual({ kind: 'multiple' })
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '@Management decide this',
        participants: [CLAUDE_WRITE, CLAUDE_READ],
        advisoryParticipantId: CLAUDE_READ.id,
        exactPickerParticipantId: CLAUDE_WRITE.id
      })
    ).toEqual({ kind: 'multiple' })
  })

  it('does not infer a plain alias to a disabled participant', () => {
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '@Builder take this',
        participants: [{ ...CLAUDE_WRITE, enabled: false }, CLAUDE_READ]
      })
    ).toEqual({ kind: 'none' })
  })

  it('rejects an unknown structured id without widening', () => {
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '[@Missing](ensemble-dm://removed-seat)',
        participants: [CLAUDE_WRITE, CLAUDE_READ]
      })
    ).toEqual({
      kind: 'invalid-structured-target',
      participantId: 'removed-seat',
      reason: 'missing'
    })
  })

  it('rejects a structured target that became disabled after picker insertion', () => {
    const resolution = resolveEnsembleDmTargetForDispatch({
      text: '[@Builder](ensemble-dm://claude-write) take this',
      participants: [{ ...CLAUDE_WRITE, enabled: false }, CLAUDE_READ]
    })
    expect(resolution).toEqual({
      kind: 'invalid-structured-target',
      participantId: CLAUDE_WRITE.id,
      reason: 'disabled'
    })
    expect(
      ensembleDmTargetResolutionError(resolution, [
        { ...CLAUDE_WRITE, enabled: false },
        CLAUDE_READ
      ])
    ).toContain('is disabled')
  })

  it.each([
    ['missing', 'removed-seat', [CLAUDE_WRITE, CLAUDE_READ]],
    ['disabled', CLAUDE_WRITE.id, [{ ...CLAUDE_WRITE, enabled: false }, CLAUDE_READ]],
    [
      'background',
      CLAUDE_WRITE.id,
      [{ ...CLAUDE_WRITE, stageRole: 'background' as const }, CLAUDE_READ]
    ]
  ])('rejects a %s no-signal advisory target', (reason, advisoryParticipantId, roster) => {
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: 'Retry the last request',
        participants: roster,
        advisoryParticipantId
      })
    ).toEqual({
      kind: 'invalid-advisory-target',
      participantId: advisoryParticipantId,
      reason
    })
  })

  it('rejects a mixed ambiguous plus unique prompt instead of routing the unique seat', () => {
    const resolution = resolveEnsembleDmTargetForDispatch({
      text: '@claude compare with @Builder',
      participants: [CLAUDE_WRITE, CLAUDE_READ],
      advisoryParticipantId: CLAUDE_WRITE.id
    })
    expect(resolution).toMatchObject({ kind: 'ambiguous' })
    expect(ensembleDmTargetResolutionError(resolution, [CLAUDE_WRITE, CLAUDE_READ])).toContain(
      'Use the participant picker or a unique role/model alias.'
    )
  })
})

describe('resolveYieldTargetDetail self detection', () => {
  const participants = [
    { id: 'lead', provider: 'codex', enabled: true, role: 'Lead', instructions: '', order: 1 },
    { id: 'rev', provider: 'claude', enabled: true, role: 'Reviewer', instructions: '', order: 2 }
  ] as unknown as Parameters<typeof resolveYieldTargetDetail>[1]

  it('classifies an alias of an excluded participant as self, matching the byId path', () => {
    // The byId branch already returned 'self' for an excluded exact id, but a
    // ROLE alias of the same seat fell through to 'unresolved' — so a caller
    // targeting itself by role name was told its own name did not resolve, and
    // retried spelling variants instead of picking a different seat.
    const detail = resolveYieldTargetDetail('Lead', participants, new Set(['lead']))
    expect(detail.kind).toBe('self')
  })

  it('still resolves the alias when the seat is not excluded', () => {
    const detail = resolveYieldTargetDetail('Lead', participants, new Set(['rev']))
    expect(detail.kind).toBe('resolved')
  })

  it('keeps a genuinely unknown alias unresolved', () => {
    const detail = resolveYieldTargetDetail('Nobody', participants, new Set(['lead']))
    expect(detail.kind).toBe('unresolved')
  })
})

describe('unresolved mentions do not swallow the next one', () => {
  const bob = participant({ id: 'bob', provider: 'claude', role: 'Bob' })

  it('finds a mention that directly follows an unresolvable one', () => {
    // `.` is in BOTH the boundary set and the per-chunk class, so the regex
    // captures `@Luna.` whole and lands lastIndex ON the next `@` — where no
    // boundary can precede it. Luna is absent from the roster here, standing
    // in for the real case: a seat the user switched off, filtered out before
    // alias matching.
    const all = findAllMentions('ask @Luna.@Bob will follow up', [bob])

    expect(all.map((match) => match.kind)).toEqual(['participant'])
    expect(all[0].kind === 'participant' && all[0].participant.id).toBe('bob')
    expect('ask @Luna.@Bob will follow up'[all[0].atIndex]).toBe('@')
  })

  it('finds a mention that directly follows a user alias', () => {
    const all = findAllMentions('@user.@Bob take it', [bob])

    expect(all.map((match) => match.kind)).toEqual(['user', 'participant'])
    expect(all[1].kind === 'participant' && all[1].participant.id).toBe('bob')
  })

  it('still refuses an email address, which has no boundary before the @', () => {
    expect(findAllMentions('@Nobody see foo@bar.com', [bob])).toEqual([])
    expect(findAllMentions('write to bob@example.com today', [bob])).toEqual([])
  })

  it('terminates on repeated unresolvable mentions', () => {
    expect(findAllMentions('@x.@y.@z', [bob])).toEqual([])
    expect(findAllMentions('@a@a@a', [bob])).toEqual([])
  })
})

describe('DM routing across a punctuation-adjacent mention', () => {
  const luna = participant({ id: 'luna', provider: 'codex', role: 'Luna', enabled: false })
  const bob = participant({ id: 'bob', provider: 'claude', role: 'Bob' })

  it('routes to the reachable seat when the one before it is switched off', () => {
    // Before the rewind fix `@Luna.` swallowed `@Bob`, so this resolved to
    // nothing and the send opened the WHOLE panel. Addressing one live seat is
    // the narrower, more faithful reading of what the user typed.
    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '@Luna.@Bob take it',
        participants: [luna, bob]
      })
    ).toEqual({ kind: 'target', participantId: 'bob', source: 'plain' })
  })

  it('treats two reachable punctuation-adjacent seats as a panel round', () => {
    const ada = participant({ id: 'ada', provider: 'grok', role: 'Ada' })

    expect(
      resolveEnsembleDmTargetForDispatch({
        text: '@Ada.@Bob take it',
        participants: [ada, bob]
      })
    ).toEqual({ kind: 'multiple' })
  })
})

describe('resolveYieldTargetDetail provider / role targets', () => {
  // The roster the seats see (participant-health, roster cards, transcript
  // headings) spells a seat "Muse / Work 2". A Boss that yields with that
  // exact spelling must land on that one seat, not on "every Muse seat".
  const boss = participant({
    id: 'participant-1',
    provider: 'muse',
    role: 'Boss',
    model: 'muse-spark-1.3'
  })
  const work = participant({
    id: 'participant-5',
    provider: 'mistral',
    role: 'Work',
    model: 'devstral-2'
  })
  const work2 = participant({
    id: 'participant-6',
    provider: 'muse',
    role: 'Work 2',
    model: 'muse-spark-1.3'
  })
  const review3 = participant({
    id: 'participant-9',
    provider: 'muse',
    role: 'Review3',
    model: 'muse-spark-1.3'
  })
  const roster = [boss, work, work2, review3]

  it('resolves the roster spelling "Muse / Work 2" to the one seat it names', () => {
    expect(resolveYieldTargetDetail('Muse / Work 2', roster, new Set([boss.id]))).toEqual({
      kind: 'resolved',
      participant: work2
    })
  })

  it('resolves the provider + role pair without the slash', () => {
    expect(resolveYieldTargetDetail('muse work 2', roster, new Set([boss.id]))).toEqual({
      kind: 'resolved',
      participant: work2
    })
    expect(resolveYieldTargetDetail('@Mistral/Work', roster, new Set([boss.id]))).toEqual({
      kind: 'resolved',
      participant: work
    })
  })

  it('still reports a bare shared provider as ambiguous', () => {
    expect(resolveYieldTargetDetail('Muse', roster, new Set([boss.id])).kind).toBe('ambiguous')
  })
})
