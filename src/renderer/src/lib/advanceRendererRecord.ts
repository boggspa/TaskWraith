import type { ChatMessage, ChatRecord, ChatRun } from '../../../main/store/types'
import {
  applyChatTranscriptOps,
  buildChatTranscriptOps,
  plainDataEqual,
  type ChatTranscriptOp
} from '../../../shared/chatUpdateTransport'
import { chatPersistenceRevision } from '../../../shared/rendererChatTranscriptMutation'
import { shouldPreferLiveAssistantContent } from './chatUpdatedAssistantMerge'

/** Same streamed row on two revisions. Keep the accepted row's annotations. */
function mergeStreamedAssistant(
  canonical: ChatMessage,
  local: ChatMessage,
  base?: ChatMessage
): ChatMessage | null {
  if (
    canonical.role !== 'assistant' ||
    local.role !== 'assistant' ||
    !local.runId ||
    canonical.runId !== local.runId
  ) {
    return null
  }
  if (
    !canonical.content.startsWith(local.content) &&
    !local.content.startsWith(canonical.content)
  ) {
    return null
  }
  const preferLocal = shouldPreferLiveAssistantContent(canonical, local)
  const merged = { ...canonical, content: preferLocal ? local.content : canonical.content }
  const metadata = { ...canonical.metadata }
  const localMetadata = local.metadata ?? {}
  const baseMetadata = base?.metadata ?? {}
  const keys = new Set([...Object.keys(baseMetadata), ...Object.keys(localMetadata)]) as Set<
    keyof NonNullable<ChatMessage['metadata']>
  >
  for (const key of keys) {
    if (key === 'codexItemId') {
      if (preferLocal && localMetadata[key]) metadata[key] = localMetadata[key]
      continue
    }
    if (plainDataEqual(localMetadata[key], baseMetadata[key])) continue
    if (plainDataEqual(localMetadata[key], metadata[key])) continue
    if (!plainDataEqual(metadata[key], baseMetadata[key])) return null
    if (localMetadata[key] === undefined) delete metadata[key]
    else Object.assign(metadata, { [key]: localMetadata[key] })
  }
  if (Object.keys(metadata).length) merged.metadata = metadata
  else delete merged.metadata
  return plainDataEqual(canonical, merged) ? canonical : merged
}

export function rebaseTailTranscript(
  base: ChatRecord,
  target: ChatRecord,
  canonical: ChatRecord
): { target: ChatRecord; ops: ChatTranscriptOp[] } | null {
  if (base.messages === target.messages) return { target: canonical, ops: [] }
  // A rendered turn can contain independently acknowledged rows and tool rows
  // interleaved with stream updates. Recover those edits by id, including
  // changes behind the tail. The normal streaming write still uses tail ops.
  const desiredOps = buildChatTranscriptOps(base.messages, target.messages)
  if (!desiredOps) return null
  if (desiredOps.length === 0) return { target: canonical, ops: [] }
  const baseById = new Map(base.messages.map((message) => [message.id, message]))
  const canonicalById = new Map(canonical.messages.map((message) => [message.id, message]))
  const applicable: ChatTranscriptOp[] = []

  for (const operation of desiredOps) {
    if (operation.op === 'append') {
      const missing: ChatMessage[] = []
      for (const message of operation.messages) {
        const saved = canonicalById.get(message.id)
        if (!saved) {
          missing.push(message)
          continue
        }
        if (plainDataEqual(saved, message)) continue
        const merged = mergeStreamedAssistant(saved, message)
        if (!merged) return null
        if (merged !== saved) applicable.push({ op: 'update', id: message.id, message: merged })
      }
      // Replaying an unseen row before an already-saved row at the end would
      // invert their order. That edit cannot be expressed with append ops.
      if (missing.length > 0) {
        if (operation.messages.slice(-missing.length).some(({ id }) => canonicalById.has(id))) {
          return null
        }
        applicable.push({ op: 'append', messages: missing })
      }
      continue
    }

    const canonicalMessage = canonicalById.get(operation.id)
    const baseMessage = baseById.get(operation.id)
    if (operation.op === 'update') {
      if (plainDataEqual(canonicalMessage, operation.message)) continue
      if (!canonicalMessage || !baseMessage) return null
      if (plainDataEqual(canonicalMessage, baseMessage)) {
        applicable.push(operation)
      } else {
        const merged = mergeStreamedAssistant(canonicalMessage, operation.message, baseMessage)
        if (!merged) return null
        if (merged !== canonicalMessage) applicable.push({ ...operation, message: merged })
      }
      continue
    }

    if (!canonicalMessage) continue
    if (!baseMessage || !plainDataEqual(canonicalMessage, baseMessage)) return null
    applicable.push(operation)
  }

  const messages = applyChatTranscriptOps(canonical.messages, applicable)
  if (!messages) return null
  return {
    target: { ...canonical, messages },
    ops: applicable
  }
}

export function hasOnlyTranscriptChanges(base: ChatRecord, target: ChatRecord): boolean {
  const ignored = new Set(['messages', 'updatedAt', 'persistenceRevision'])
  for (const key of new Set([...Object.keys(base), ...Object.keys(target)])) {
    if (ignored.has(key)) continue
    if (
      !plainDataEqual(
        (base as unknown as Record<string, unknown>)[key],
        (target as unknown as Record<string, unknown>)[key]
      )
    )
      return false
  }
  return true
}

export interface RendererRecordAdvance {
  record: ChatRecord
  pending: boolean
  conflicts: string[]
}

/** Keep the accepted record complete; replay only edits made after the submitted target. */
export function advanceRendererRecord(
  before: ChatRecord,
  next: ChatRecord,
  current: ChatRecord | null | undefined
): RendererRecordAdvance {
  if (!current) return { record: next, pending: false, conflicts: [] }
  if (chatPersistenceRevision(current) > chatPersistenceRevision(next))
    return { record: current, pending: true, conflicts: [] }
  const conflicts: string[] = []
  const merge = (old: unknown, accepted: unknown, local: unknown, path: string): unknown => {
    if (plainDataEqual(local, old) || plainDataEqual(local, accepted)) return accepted
    if (plainDataEqual(accepted, old)) return local
    if (
      old &&
      accepted &&
      local &&
      typeof old === 'object' &&
      typeof accepted === 'object' &&
      typeof local === 'object' &&
      !Array.isArray(old) &&
      !Array.isArray(accepted) &&
      !Array.isArray(local)
    ) {
      const a = old as Record<string, unknown>,
        b = accepted as Record<string, unknown>,
        c = local as Record<string, unknown>
      const result: Record<string, unknown> = {}
      for (const key of new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(c)])) {
        const value = merge(a[key], b[key], c[key], `${path}.${key}`)
        if (value !== undefined) result[key] = value
      }
      return result
    }
    conflicts.push(path)
    return local
  }
  const oldRuns = new Map((before.runs ?? []).map((run) => [run.runId, run]))
  const localRuns = new Map((current.runs ?? []).map((run) => [run.runId, run]))
  const nextRuns = new Map((next.runs ?? []).map((run) => [run.runId, run]))
  const runs = [...new Set([...nextRuns.keys(), ...localRuns.keys()])].flatMap((id): ChatRun[] => {
    const value = merge(oldRuns.get(id), nextRuns.get(id), localRuns.get(id), `runs.${id}`) as
      | ChatRun
      | undefined
    const canonical = nextRuns.get(id)
    if (
      canonical?.staleSettlementProvenance &&
      canonical.endedAt &&
      (!value ||
        !value.status ||
        ['running', 'active', 'queued', 'starting', 'paused', 'cancelling'].includes(value.status))
    ) {
      conflicts.push(`runs.${id}.status`)
      return [canonical]
    }
    return value ? [value] : []
  })
  const record = { ...next, runs } as ChatRecord
  const ignored = new Set(['messages', 'runs', 'updatedAt', 'persistenceRevision'])
  for (const key of new Set([
    ...Object.keys(before),
    ...Object.keys(next),
    ...Object.keys(current)
  ])) {
    if (ignored.has(key)) continue
    const value = merge(
      (before as unknown as Record<string, unknown>)[key],
      (next as unknown as Record<string, unknown>)[key],
      (current as unknown as Record<string, unknown>)[key],
      key
    )
    if (value === undefined) delete (record as unknown as Record<string, unknown>)[key]
    else (record as unknown as Record<string, unknown>)[key] = value
  }
  if (!plainDataEqual(before.messages, current.messages)) {
    const rebased = rebaseTailTranscript(before, current, next)
    if (rebased) record.messages = rebased.target.messages
    else {
      conflicts.push('messages')
      record.messages = current.messages
      record.persistenceRevision = before.persistenceRevision
    }
  }
  if (chatPersistenceRevision(current) < chatPersistenceRevision(before))
    conflicts.push('persistenceRevision')
  if (conflicts.length) record.persistenceRevision = current.persistenceRevision
  const pending = conflicts.length > 0 || !plainDataEqual(record, next)
  return { record, pending, conflicts: [...new Set(conflicts)] }
}
