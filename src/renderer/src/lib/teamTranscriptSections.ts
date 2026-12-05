import type { ChatMessage } from '../../../main/store/types'
import { isTeamRoundId } from '../../../shared/ensembleRoundLifecycle'
import { isRedundantEnsembleTranscriptNotice } from '../../../shared/ensembleTranscriptNoise'
import { isEnsembleParticipantAuthoredMessage } from '../../../shared/ensembleParticipantMessage'

/**
 * Team transcript presentation order: who spoke, then what they did.
 *
 * Team peers run concurrently, and the saved transcript is (deliberately) in
 * strict global arrival order: `insertTeamTimelineMessages` stamps every row
 * with `teamTranscriptSequence` so the runtime, copy and recall all see one
 * honest chronology. Drawn as-is, four peers working at once read as
 * `A tool, B tool, A text, C tool, B text, A tool ...`: a member's reply is
 * separated from the work it announces, and rows grow speaker headings of
 * their own as the foreground seat flips.
 *
 * This module is the AGBench port of Provider Hub's
 * `ChatTranscriptSegment.sections` (Mistral Bridge, ChatTranscriptLayout.swift)
 * and is PRESENTATION ONLY: a stable permutation of the rows it is given. It
 * never edits, drops or re-stamps a message, so saved order, copy, recall and
 * the orchestrator are untouched.
 *
 * The rules, all inherited from Provider Hub:
 *   1. A member owns a SECTION: `round + member` is the section key.
 *   2. A member's tool / thinking rows join that member's CURRENT section, even
 *      when another member spoke in between. Work stays attached to the reply
 *      it belongs to.
 *   3. Every member reply (assistant text, a peer side message, a yield note)
 *      opens a NEW section. A new message therefore starts a new transcript
 *      event instead of being folded into whatever came before it.
 *   4. Sections keep first-arrival order, so the transcript still reads
 *      forwards in time at section granularity.
 *   5. Anything that is not member work (the user's prompt or steer, a
 *      visible notice, another chat kind, a Panel round) is a BOUNDARY:
 *      pending sections are emitted in place, so no work crosses a steer or a
 *      checkpoint. Routine Team receipts that the transcript hides anyway,
 *      and empty assistant placeholders, are transparent: they neither close
 *      sections nor move relative to them.
 *
 * `sectionStartIds` names the first row of each section. The renderer gives
 * those rows their own speaker heading (rule 3) rather than treating them as a
 * continuation of the previous block by the same member.
 */

export interface TeamTranscriptProjection {
  /** Presentation order. The input array itself when nothing needs to move. */
  readonly messages: ChatMessage[]
  /** Ids of the first row of every member section (each draws a heading). */
  readonly sectionStartIds: ReadonlySet<string>
}

const NO_SECTION_STARTS: ReadonlySet<string> = new Set()

function metadataString(message: ChatMessage, key: string): string {
  const value = message.metadata?.[key]
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * The member a Team row belongs to. Seat id first; a pooled agent and the
 * attribution stamped on the activity are fallbacks for older rows. Empty
 * means the row cannot be attributed, so it is treated as a boundary rather
 * than guessed.
 */
function teamMemberKey(message: ChatMessage): string {
  const seat = metadataString(message, 'ensembleParticipantId')
  if (seat) return seat
  const pooled = metadataString(message, 'pooledAgentId')
  if (pooled) return `pooled:${pooled}`
  for (const activity of message.toolActivities || []) {
    const owner = activity.metadata?.ensembleParticipantId
    if (typeof owner === 'string' && owner.trim()) return owner.trim()
  }
  return ''
}

/** A peer's own words: assistant prose, an `ensemble_send` note, a yield. */
function isMemberReply(message: ChatMessage): boolean {
  if (isEnsembleParticipantAuthoredMessage(message)) return true
  return message.role === 'assistant' && message.content.trim().length > 0
}

/** Work that belongs to a member's current section rather than opening one. */
function isMemberWork(message: ChatMessage): boolean {
  return message.role === 'tool' && (message.toolActivities?.length || 0) > 0
}

/** An assistant row with nothing to draw (a stream placeholder). */
function isEmptyAssistantRow(message: ChatMessage): boolean {
  return (
    message.role === 'assistant' &&
    message.content.trim().length === 0 &&
    !isEnsembleParticipantAuthoredMessage(message)
  )
}

/**
 * `null` when the row is not member activity of a Team round (a boundary).
 * Reply rows open a section; work rows join the member's current one.
 */
function classifyTeamRow(message: ChatMessage): { key: string; opensSection: boolean } | null {
  const roundId = message.metadata?.ensembleRoundId
  if (!isTeamRoundId(roundId)) return null
  const reply = isMemberReply(message)
  if (!reply && !isMemberWork(message)) return null
  const member = teamMemberKey(message)
  if (!member) return null
  return { key: `${roundId}\u001f${member}`, opensSection: reply }
}

export function projectTeamTranscriptSections(
  messages: readonly ChatMessage[]
): TeamTranscriptProjection {
  // Cheap exit for every non-Team chat: nothing to project, nothing allocated.
  let hasTeamRow = false
  for (const message of messages) {
    if (isTeamRoundId(message?.metadata?.ensembleRoundId)) {
      hasTeamRow = true
      break
    }
  }
  if (!hasTeamRow) {
    return { messages: messages as ChatMessage[], sectionStartIds: NO_SECTION_STARTS }
  }

  const output: ChatMessage[] = []
  const sectionStartIds = new Set<string>()
  let groups: ChatMessage[][] = []
  let current = new Map<string, number>()

  const flush = (): void => {
    for (const group of groups) output.push(...group)
    groups = []
    current = new Map()
  }

  for (const message of messages) {
    const roundId = message.metadata?.ensembleRoundId
    if (
      isRedundantEnsembleTranscriptNotice(message) ||
      (isTeamRoundId(roundId) && isEmptyAssistantRow(message))
    ) {
      // Hidden receipts and empty placeholders hold their place among the
      // sections; they never end one.
      groups.push([message])
      continue
    }
    const row = classifyTeamRow(message)
    if (!row) {
      flush()
      output.push(message)
      continue
    }
    const open = current.get(row.key)
    if (open === undefined || row.opensSection) {
      current.set(row.key, groups.length)
      groups.push([message])
      sectionStartIds.add(message.id)
    } else {
      groups[open].push(message)
    }
  }
  flush()

  // Keep referential stability (React memo keys, the incremental grouping
  // cache) whenever arrival order already reads as sections.
  let moved = output.length !== messages.length
  for (let index = 0; !moved && index < output.length; index += 1) {
    if (output[index] !== messages[index]) moved = true
  }
  return {
    messages: moved ? output : (messages as ChatMessage[]),
    sectionStartIds: sectionStartIds.size > 0 ? sectionStartIds : NO_SECTION_STARTS
  }
}
