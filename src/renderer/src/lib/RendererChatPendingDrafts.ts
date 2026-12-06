import type { ChatMessage, ChatRecord, ChatRun } from '../../../main/store/types'
import { plainDataEqual } from '../../../shared/chatUpdateTransport'
import { chatPersistenceRevision } from '../../../shared/rendererChatTranscriptMutation'
import { isTranscriptPagedShell } from '../../../shared/transcriptPage'
import { advanceRendererRecord, type RendererRecordAdvance } from './advanceRendererRecord'

const stamps = new Set(['updatedAt', 'persistenceRevision'])
const fields = (a: ChatRecord, b: ChatRecord): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => !stamps.has(key))
const value = (record: ChatRecord, key: string): unknown =>
  (record as unknown as Record<string, unknown>)[key]
const differs = (a: ChatRecord, b: ChatRecord): boolean =>
  fields(a, b).some((key) => !plainDataEqual(value(a, key), value(b, key)))
const partial = (record: ChatRecord): boolean =>
  (record as ChatRecord & { summaryOnly?: boolean }).summaryOnly === true ||
  isTranscriptPagedShell(record)

function isPlainRecord(candidate: unknown): candidate is Record<string, unknown> {
  return Boolean(candidate) && typeof candidate === 'object' && !Array.isArray(candidate)
}

function getNestedValue(source: unknown, segments: readonly string[]): unknown {
  let cursor: unknown = source
  for (const segment of segments) {
    if (!isPlainRecord(cursor)) return undefined
    cursor = cursor[segment]
  }
  return cursor
}

function setNestedValue(
  target: Record<string, unknown>,
  segments: readonly string[],
  nextValue: unknown
): void {
  if (segments.length === 0) return
  if (segments.length === 1) {
    const [key] = segments
    if (nextValue === undefined) delete target[key]
    else target[key] = nextValue
    return
  }
  const [head, ...rest] = segments
  const currentChild = target[head]
  const nextChild: Record<string, unknown> = isPlainRecord(currentChild) ? { ...currentChild } : {}
  setNestedValue(nextChild, rest, nextValue)
  if (
    Object.keys(nextChild).length === 0 &&
    nextValue === undefined &&
    !isPlainRecord(currentChild)
  ) {
    delete target[head]
  } else {
    target[head] = nextChild
  }
}

function mergeConflictingMessagesPreservingLocal(
  baseMessages: readonly ChatMessage[],
  canonicalMessages: readonly ChatMessage[],
  localMessages: readonly ChatMessage[]
): ChatMessage[] {
  const baseIds = new Set(baseMessages.map((message) => message.id))
  const localIds = new Set(localMessages.map((message) => message.id))
  const canonicalAdditions = canonicalMessages.filter(
    (message) => !baseIds.has(message.id) && !localIds.has(message.id)
  )
  return canonicalAdditions.length > 0
    ? [...localMessages, ...canonicalAdditions]
    : [...localMessages]
}

interface PendingDraft {
  canonical: ChatRecord
  record: ChatRecord
  conflicts: string[]
}

/** Transient immutable references only: never attach these fields to ChatRecord. */
export class RendererChatPendingDrafts {
  private readonly drafts = new Map<string, PendingDraft>()
  private readonly targets = new WeakMap<ChatRecord, string>()
  private readonly epochs = new Map<string, number>()
  private globalEpoch = 0
  private version = 0
  private readonly listeners = new Set<() => void>()
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  snapshot = (): number => this.version
  private changed(): void {
    this.version += 1
    for (const listener of this.listeners) listener()
  }

  /** Call for a local update before giving its target to the transcript queue. */
  trackTarget(target: ChatRecord): void {
    this.targets.set(target, this.epoch(target.appChatId))
  }

  hasTrackedTarget(target: ChatRecord): boolean {
    return this.targets.has(target)
  }

  isCurrentTarget(target: ChatRecord): boolean {
    return this.targets.get(target) === this.epoch(target.appChatId)
  }

  /** `canonical` is the actual saved/read record; `next` may include queued ops. */
  advance(
    before: ChatRecord,
    next: ChatRecord,
    current: ChatRecord | null | undefined,
    canonical: ChatRecord = next
  ): RendererRecordAdvance | null {
    const token = this.targets.get(before) ?? this.epoch(before.appChatId)
    // Propagate even a discarded token so a recovery retry's later ACK is stale too.
    this.targets.set(next, token)
    if (token !== this.epoch(before.appChatId)) return null
    if (partial(canonical)) throw new Error('A pending draft requires a complete canonical record')
    return this.remember(before, canonical, advanceRendererRecord(before, next, current))
  }

  /** Apply after the existing render/hydration merge, retaining its special rows. */
  apply(canonical: ChatRecord, rendered: ChatRecord, current?: ChatRecord | null): ChatRecord {
    const pending = this.drafts.get(canonical.appChatId)
    if (!pending) return rendered
    const local = current && !partial(current) ? current : pending.record
    if (partial(canonical)) {
      // A summary/page is presentation state. It cannot acknowledge a draft or
      // replace the complete canonical predecessor used for a three-way merge.
      return this.overlay(pending.canonical, local, rendered)
    }
    if (chatPersistenceRevision(canonical) < chatPersistenceRevision(pending.canonical))
      return local
    const advanced = this.remember(
      pending.canonical,
      canonical,
      advanceRendererRecord(pending.canonical, canonical, local)
    )
    return advanced.pending ? this.overlay(canonical, advanced.record, rendered) : rendered
  }

  conflicts(chatId: string): readonly string[] {
    return this.drafts.get(chatId)?.conflicts ?? []
  }

  has(chatId: string): boolean {
    return this.drafts.has(chatId)
  }

  /** Explicit reset/delete/rewind, after its existing persistence cancellation. */
  discard(chatId: string): void {
    this.drafts.delete(chatId)
    this.changed()
    this.epochs.set(chatId, (this.epochs.get(chatId) ?? 0) + 1)
  }

  clear(): void {
    this.drafts.clear()
    this.epochs.clear()
    this.globalEpoch += 1
    this.changed()
  }

  private epoch(chatId: string): string {
    return `${this.globalEpoch}:${this.epochs.get(chatId) ?? 0}`
  }

  private convergeRunConflict(
    converged: ChatRecord & Record<string, unknown>,
    canonical: ChatRecord,
    runId: string,
    subpath: readonly string[]
  ): void {
    const canonicalRun = (canonical.runs ?? []).find((run) => run.runId === runId)
    const currentRuns: ChatRun[] = [...(converged.runs ?? [])]
    const existingIndex = currentRuns.findIndex((run) => run.runId === runId)
    if (!canonicalRun) {
      if (existingIndex >= 0) currentRuns.splice(existingIndex, 1)
      converged.runs = currentRuns
      return
    }
    if (subpath.length === 0 || existingIndex < 0) {
      if (existingIndex >= 0) currentRuns[existingIndex] = canonicalRun
      else currentRuns.push(canonicalRun)
      converged.runs = currentRuns
      return
    }
    const mergedRun: Record<string, unknown> = {
      ...(currentRuns[existingIndex] as unknown as Record<string, unknown>)
    }
    setNestedValue(mergedRun, subpath, getNestedValue(canonicalRun, subpath))
    currentRuns[existingIndex] = mergedRun as unknown as ChatRun
    converged.runs = currentRuns
  }

  private convergeRecord(
    before: ChatRecord,
    canonical: ChatRecord,
    advanced: RendererRecordAdvance
  ): { record: ChatRecord; conflicts: string[] } {
    const converged = { ...advanced.record } as ChatRecord & Record<string, unknown>
    let retainMessagesConflict = false

    for (const path of advanced.conflicts) {
      if (path === 'persistenceRevision') continue
      if (path === 'messages') {
        converged.messages = mergeConflictingMessagesPreservingLocal(
          before.messages,
          canonical.messages,
          advanced.record.messages
        )
        if (!plainDataEqual(canonical.messages, converged.messages)) {
          retainMessagesConflict = true
        }
        continue
      }
      const segments = path.split('.')
      if (segments[0] === 'runs' && segments.length >= 2) {
        this.convergeRunConflict(converged, canonical, segments[1], segments.slice(2))
        continue
      }
      setNestedValue(converged, segments, getNestedValue(canonical, segments))
    }

    const conflicts = retainMessagesConflict ? ['messages'] : []
    converged.persistenceRevision =
      conflicts.length === 0 ? canonical.persistenceRevision : advanced.record.persistenceRevision
    return { record: converged, conflicts }
  }

  private remember(
    before: ChatRecord,
    canonical: ChatRecord,
    advanced: RendererRecordAdvance
  ): RendererRecordAdvance {
    const { record, conflicts } =
      advanced.conflicts.length > 0
        ? this.convergeRecord(before, canonical, advanced)
        : {
            record: { ...advanced.record, persistenceRevision: canonical.persistenceRevision },
            conflicts: [] as string[]
          }
    if (conflicts.length === 0 && !differs(canonical, record)) {
      if (this.drafts.delete(canonical.appChatId)) this.changed()
      return { record: canonical, pending: false, conflicts: [] }
    }
    this.drafts.set(canonical.appChatId, { canonical, record, conflicts })
    this.changed()
    return { record, pending: true, conflicts }
  }

  private overlay(base: ChatRecord, draft: ChatRecord, rendered: ChatRecord): ChatRecord {
    const output = { ...rendered } as ChatRecord & Record<string, unknown>
    for (const key of fields(base, draft)) {
      if (plainDataEqual(value(base, key), value(draft, key))) continue
      const next = value(draft, key)
      if (next === undefined) delete output[key]
      else output[key] = next
    }
    output.persistenceRevision = draft.persistenceRevision
    return output
  }
}
