import type {
  ChatMessage,
  ChatRecord,
  ConcurrentLane,
  ToolActivity
} from '../../../main/store/types'
import { LIVE_ENSEMBLE_LANE_STATUSES } from '../../../shared/ensembleRoundLifecycle'
import type { WorkingIndicatorPresentation } from './workingIndicatorPresentation'

/**
 * The live activity strip above the composer, after Provider Hub's. One
 * working member reads as a single line in the transcript's own words
 * ("Running a command npm test", "Editing App.tsx", "Thinking…"). Several
 * members collapse to counts by state, each count wearing its members'
 * provider marks, and expand back to those same lines. Nothing here invents
 * status: every verb comes from the round record or the member's newest row.
 */
export type MemberActivity = {
  id: string
  /** Display name; empty for a round-owned interval (a handoff) no seat owns. */
  name: string
  providerClass: string | null
  verb: string
  subject: string
  /** The subject is a command line and reads in the code face. */
  code: boolean
  /** Shimmers while something actually runs; a wait sits still. */
  live: boolean
}

export type MemberActivityBucket = {
  title: string
  members: MemberActivity[]
  live: boolean
}

export const RUNNING_A_COMMAND = 'Running a command'

type ActivityPhrase = Pick<MemberActivity, 'verb' | 'subject' | 'code' | 'live'>

const RUNNING_TOOL_STATUSES = new Set<ToolActivity['status']>(['running', 'pending'])

function stringParam(activity: ToolActivity, keys: readonly string[]): string {
  const parameters = activity.parameters
  if (!parameters || typeof parameters !== 'object') return ''
  for (const key of keys) {
    const value = parameters[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (Array.isArray(value) && value.every((part) => typeof part === 'string')) {
      const joined = value.join(' ').trim()
      if (joined) return joined
    }
  }
  return ''
}

function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const slash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed
}

function firstLine(text: string): string {
  const line = text.split('\n', 1)[0] || ''
  return line.length > 160 ? `${line.slice(0, 159)}…` : line
}

function filePathOf(activity: ToolActivity): string {
  return (
    activity.filePath ||
    activity.affectedFilePath ||
    stringParam(activity, ['file_path', 'path', 'filePath', 'notebook_path', 'target_file'])
  )
}

/** A running tool in the live phrasing. A shell is "Running a command"; every
 * other tool keeps its own verb, so an edit or a read is not a command. */
export function describeRunningTool(activity: ToolActivity): ActivityPhrase {
  const toolName = (activity.toolName || '').toLowerCase()
  const category =
    activity.category && activity.category !== 'unknown'
      ? activity.category
      : activity.operationCategory === 'shell'
        ? 'shell'
        : activity.operationCategory === 'edit_file'
          ? 'write'
          : activity.operationCategory === 'read_file'
            ? 'read'
            : activity.operationCategory === 'search'
              ? 'search'
              : 'unknown'
  if (category === 'shell') {
    const command = stringParam(activity, ['command', 'cmd', 'commandLine', 'script'])
    return {
      verb: RUNNING_A_COMMAND,
      subject: firstLine(command),
      code: Boolean(command),
      live: true
    }
  }
  if (category === 'write') {
    const verb =
      toolName.includes('create') || toolName === 'write' || toolName.endsWith('write_file')
        ? 'Writing'
        : toolName.includes('delete')
          ? 'Deleting'
          : 'Editing'
    return { verb, subject: baseName(filePathOf(activity)), code: false, live: true }
  }
  if (category === 'read') {
    return { verb: 'Reading', subject: baseName(filePathOf(activity)), code: false, live: true }
  }
  if (category === 'search') {
    const query = stringParam(activity, ['pattern', 'query', 'glob', 'regex', 'q'])
    return { verb: 'Searching', subject: firstLine(query), code: false, live: true }
  }
  if (category === 'task') {
    const description = stringParam(activity, ['description', 'title', 'subagent_type'])
    return { verb: 'Delegating', subject: firstLine(description), code: false, live: true }
  }
  return {
    verb: 'Using',
    subject: activity.displayName || activity.toolName || 'a tool',
    code: false,
    live: true
  }
}

/** The newest transcript row each run owns, from one bounded reverse scan. */
export function newestMessageByRunId(
  messages: readonly ChatMessage[],
  runIds: readonly (string | null)[],
  scanLimit = 600
): Map<string, ChatMessage> {
  const wanted = new Set(runIds.filter((runId): runId is string => Boolean(runId)))
  const found = new Map<string, ChatMessage>()
  for (let index = messages.length - 1, seen = 0; index >= 0 && seen < scanLimit; index--, seen++) {
    if (found.size === wanted.size) break
    const runId = messages[index]?.runId
    if (runId && wanted.has(runId) && !found.has(runId)) found.set(runId, messages[index])
  }
  return found
}

function liveLaneFor(
  chat: ChatRecord | null | undefined,
  presentation: WorkingIndicatorPresentation
): ConcurrentLane | undefined {
  if (!presentation.participantId) return undefined
  const lanes = Object.values(chat?.ensemble?.activeRound?.lanes || {}).filter(
    (lane) =>
      lane.participantId === presentation.participantId &&
      LIVE_ENSEMBLE_LANE_STATUSES.has(lane.status)
  )
  return (
    lanes.find((lane) => presentation.runId && lane.runId === presentation.runId) ||
    lanes[lanes.length - 1]
  )
}

/** What one working member is doing right now. */
export function describeMemberActivity(
  presentation: WorkingIndicatorPresentation,
  chat: ChatRecord | null | undefined,
  newestMessage: ChatMessage | undefined
): ActivityPhrase {
  if (presentation.activity === 'transitioning') {
    return {
      verb: presentation.statusLabel || 'Preparing next turn',
      subject: '',
      code: false,
      live: true
    }
  }
  if (presentation.activity === 'compacting') {
    return { verb: 'Compacting context', subject: '', code: false, live: true }
  }
  if (presentation.statusLabel) {
    return { verb: presentation.statusLabel, subject: '', code: false, live: true }
  }
  const lane = liveLaneFor(chat, presentation)
  if (lane?.status === 'awaiting-approval') {
    return { verb: 'Waiting', subject: 'for approval', code: false, live: false }
  }
  if (lane?.status === 'blocked') {
    return { verb: 'Waiting', subject: lane.reason || 'for a write lock', code: false, live: false }
  }
  const roundParticipant = presentation.participantId
    ? (chat?.ensemble?.activeRound?.participants || []).find(
        (participant) => participant.participantId === presentation.participantId
      )
    : undefined
  if (roundParticipant?.status === 'sleeping') {
    return { verb: 'Waiting', subject: roundParticipant.reason || '', code: false, live: false }
  }
  // Only the newest row speaks for a member: a historical tool call never
  // keeps one looking busy.
  const activities = newestMessage?.toolActivities || []
  for (let index = activities.length - 1; index >= 0; index--) {
    const activity = activities[index]
    if (activity && RUNNING_TOOL_STATUSES.has(activity.status)) return describeRunningTool(activity)
  }
  if (lane?.status === 'pending' && !newestMessage) {
    return { verb: 'Starting…', subject: '', code: false, live: true }
  }
  return { verb: 'Thinking…', subject: '', code: false, live: true }
}

/**
 * Member names follow the transcript's provider identity — no seat numbers or
 * role labels. Two live members of the same brand are told apart by model.
 */
export function memberActivityNames(
  presentations: readonly WorkingIndicatorPresentation[],
  fallbackLabel: string
): string[] {
  const bases = presentations.map((presentation) =>
    presentation.activity === 'transitioning' && !presentation.participantId
      ? ''
      : (presentation.providerLabel || fallbackLabel || 'Agent').trim()
  )
  const counts = new Map<string, number>()
  for (const base of bases) if (base) counts.set(base, (counts.get(base) || 0) + 1)
  return bases.map((base, index) => {
    const badge = presentations[index]?.modelBadge?.trim()
    return base && (counts.get(base) || 0) > 1 && badge ? `${base} ${badge}` : base
  })
}

export function deriveMemberActivities({
  presentations,
  chat,
  messages,
  fallbackLabel
}: {
  presentations: readonly WorkingIndicatorPresentation[]
  chat: ChatRecord | null | undefined
  messages: readonly ChatMessage[]
  fallbackLabel: string
}): MemberActivity[] {
  const newest = newestMessageByRunId(
    messages,
    presentations.map((presentation) => presentation.runId)
  )
  const names = memberActivityNames(presentations, fallbackLabel)
  return presentations.map((presentation, index) => ({
    id: presentation.participantId || presentation.runId || `member-${index}`,
    name: names[index] || '',
    providerClass: presentation.providerClass || presentation.provider || null,
    ...describeMemberActivity(
      presentation,
      chat,
      presentation.runId ? newest.get(presentation.runId) : undefined
    )
  }))
}

/** The bucket a verb counts under in the collapsed row. */
export function memberActivityBucketTitle(verb: string): string {
  if (verb === 'Running' || verb === RUNNING_A_COMMAND) return RUNNING_A_COMMAND
  if (verb === 'Using') return 'Using a tool'
  return verb.endsWith('…') ? verb.slice(0, -1) : verb
}

/** Members that share a state, in the order given (roster order). */
export function groupMemberActivities(members: readonly MemberActivity[]): MemberActivityBucket[] {
  const buckets = new Map<string, MemberActivityBucket>()
  for (const member of members) {
    const title = memberActivityBucketTitle(member.verb)
    const bucket = buckets.get(title)
    if (bucket) {
      bucket.members.push(member)
      bucket.live = bucket.live || member.live
    } else {
      buckets.set(title, { title, members: [member], live: member.live })
    }
  }
  return Array.from(buckets.values())
}

export function memberActivityBucketLabel(bucket: MemberActivityBucket): string {
  const names = bucket.members
    .map((member) => member.name)
    .filter(Boolean)
    .join(', ')
  const head = `${bucket.members.length} ${bucket.title}`
  return names ? `${head}, ${names}` : head
}

export function memberActivitySpokenLine(member: MemberActivity): string {
  return [member.name, member.verb, member.subject].filter(Boolean).join(' ')
}
