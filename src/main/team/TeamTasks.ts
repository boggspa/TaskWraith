import { isAbsolute, relative } from 'node:path'
import type { ChatRecord } from '../store/types'
import { activeTeamHistorySeat } from './TeamRound'

export interface TeamTask {
  id: string
  objective: string
  paths: string[]
  proposedBy: string
  owner?: string
  status: 'open' | 'claimed' | 'done' | 'blocked'
  result?: string
}

/** Facts for closeout; callers decide whether an unanswered or taskless round is complete. */
export function summarizeTeamWork(chat: ChatRecord) {
  const round = chat.ensemble?.activeRound
  const tasks = round?.teamTasks || []
  const participants = round?.participants || []
  return {
    taskCount: tasks.length,
    unclaimed: tasks.filter((task) => task.status === 'open'),
    claimed: tasks.filter((task) => task.status === 'claimed'),
    blocked: tasks.filter((task) => task.status === 'blocked'),
    completed: tasks.filter((task) => task.status === 'done'),
    unanswered: participants.filter((participant) => participant.status !== 'answered'),
    failed: participants.filter((participant) =>
      ['failed', 'unreachable', 'cancelled', 'skipped'].includes(participant.status)
    )
  }
}

const text = (value: unknown, limit: number): string =>
  typeof value === 'string' ? value.trim().slice(0, limit) : ''

const waits = new Map<string, Map<string, string[]>>()

function pathScope(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const path = value.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  if (
    !path ||
    path.startsWith('/') ||
    path.split('/').some((part) => !part || part === '.' || part === '..')
  )
    return null
  return path
}

function overlaps(a: string, b: string): boolean {
  a = a.toLowerCase()
  b = b.toLowerCase()
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
}

function ownerStopped(chat: ChatRecord, task: TeamTask): boolean {
  return (
    task.status === 'claimed' &&
    Boolean(
      chat.ensemble?.activeRound?.participants.some(
        (seat) =>
          seat.participantId === task.owner &&
          ['answered', 'yielded', 'failed', 'cancelled', 'unreachable', 'skipped'].includes(
            seat.status
          )
      )
    )
  )
}

export function conflictingTeamTask(
  chat: ChatRecord,
  participantId: string,
  workspacePath: string,
  resourcePaths: readonly string[]
): TeamTask | undefined {
  const paths = resourcePaths.flatMap((path) => {
    const candidate = relative(workspacePath, path).replace(/\\/g, '/')
    if (isAbsolute(candidate) || candidate === '..' || candidate.startsWith('../')) return []
    return [candidate]
  })
  return chat.ensemble?.activeRound?.teamTasks?.find(
    (task) =>
      task.status === 'claimed' &&
      task.owner !== participantId &&
      !ownerStopped(chat, task) &&
      task.paths.some((scope) => paths.some((path) => path === '' || overlaps(scope, path)))
  )
}

/** Pure transition; caller must read, transition and save synchronously in main. */
export function transitionTeamTasks(
  chat: ChatRecord | null,
  runId: string,
  participantId: string,
  command: Record<string, unknown>
): { ok: boolean; tasks?: TeamTask[]; error?: string; changed?: boolean } {
  const round = chat?.ensemble?.activeRound
  if (
    !chat ||
    chat.ensemble?.collaborationMode !== 'team' ||
    !round ||
    !activeTeamHistorySeat(chat, runId, participantId)
  )
    return { ok: false, error: 'An active Team peer run is required.' }
  const tasks = round.teamTasks || []
  const action = command.action
  if (action === 'list' || action === 'wait') return { ok: true, tasks }
  const id = text(command.id, 128)
  if (!id) return { ok: false, error: 'A task id is required.' }
  const task = tasks.find((item) => item.id === id)
  if (action === 'propose') {
    const objective = text(command.objective, 2000)
    const paths = Array.isArray(command.paths) ? command.paths.map(pathScope) : []
    if (!objective || paths.some((path) => path === null) || paths.length > 100)
      return { ok: false, error: 'Provide an objective and valid workspace-relative paths.' }
    if (task) return { ok: false, error: 'Task id already exists.', tasks }
    if (tasks.length >= 200) return { ok: false, error: 'Team task limit reached.', tasks }
    return {
      ok: true,
      changed: true,
      tasks: [
        ...tasks,
        { id, objective, paths: paths as string[], proposedBy: participantId, status: 'open' }
      ]
    }
  }
  if (!task) return { ok: false, error: 'Unknown task id.', tasks }
  if (action === 'claim') {
    if (task.status === 'claimed' && task.owner === participantId) return { ok: true, tasks }
    if (task.status !== 'open' && !ownerStopped(chat, task))
      return { ok: false, error: 'Task is already claimed or settled.', tasks }
    const conflict = tasks.find(
      (other) =>
        other.status === 'claimed' &&
        !ownerStopped(chat, other) &&
        other.id !== id &&
        other.paths.some((a) => task.paths.some((b) => overlaps(a, b)))
    )
    if (conflict)
      return { ok: false, error: `Path scope overlaps claimed task ${conflict.id}.`, tasks }
    return {
      ok: true,
      changed: true,
      tasks: tasks.map((item) =>
        item.id === id ? { ...item, owner: participantId, status: 'claimed' } : item
      )
    }
  }
  if (action === 'finish') {
    const result = text(command.result, 12000)
    if (task.owner !== participantId || task.status !== 'claimed')
      return { ok: false, error: 'Only the active claim owner can finish this task.', tasks }
    if (!result || (command.status !== 'done' && command.status !== 'blocked'))
      return { ok: false, error: 'Provide done or blocked and a result.', tasks }
    return {
      ok: true,
      changed: true,
      tasks: tasks.map((item) =>
        item.id === id ? { ...item, status: command.status as 'done' | 'blocked', result } : item
      )
    }
  }
  return { ok: false, error: 'Unknown Team task action.', tasks }
}

export async function executeTeamTaskCommand(input: {
  value: unknown
  runId: string
  participantId: string
  getChat: () => ChatRecord | null
  saveChat: (chat: ChatRecord) => ChatRecord
}) {
  let command: Record<string, unknown> | undefined
  try {
    const parsed: unknown = JSON.parse(typeof input.value === 'string' ? input.value : '')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      command = parsed as Record<string, unknown>
    }
  } catch {
    return { ok: false, error: 'Team task value must be a JSON object.' }
  }
  if (!command) return { ok: false, error: 'Team task value must be a JSON object.' }
  let chat = input.getChat()
  let result = transitionTeamTasks(chat, input.runId, input.participantId, command)
  if (result.ok && result.changed && chat?.ensemble?.activeRound) {
    chat = input.saveChat({
      ...chat,
      ensemble: {
        ...chat.ensemble,
        activeRound: { ...chat.ensemble.activeRound, teamTasks: result.tasks }
      }
    })
  }
  let timedOut = false
  if (result.ok && command.action === 'wait') {
    const ids = Array.isArray(command.ids)
      ? command.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
    if (!ids.length || ids.some((id) => !result.tasks?.some((task) => task.id === id))) {
      return { ok: false, error: 'wait requires known task ids.' }
    }
    if (
      result.tasks?.some(
        (task) =>
          ids.includes(task.id) && task.status === 'claimed' && task.owner === input.participantId
      )
    ) {
      return { ok: false, error: 'A peer cannot wait on its own unfinished claim.' }
    }
    const seconds =
      typeof command.timeoutSeconds === 'number' && Number.isFinite(command.timeoutSeconds)
        ? Math.max(0, Math.min(600, command.timeoutSeconds))
        : 120
    const deadline = Date.now() + seconds * 1000
    const roundId = chat?.ensemble?.activeRound?.roundId
    if (!roundId) return { ok: false, error: 'The Team round is no longer active.' }
    const dependencies = waits.get(roundId) || new Map<string, string[]>()
    if (dependencies.has(input.participantId))
      return { ok: false, error: 'This peer already has a pending wait.' }
    waits.set(roundId, dependencies)
    dependencies.set(input.participantId, ids)
    try {
      while (result.ok) {
        const tasks = result.tasks || []
        const selected = tasks.filter((task) => ids.includes(task.id))
        if (
          selected.every((task) => task.status === 'done' || task.status === 'blocked') ||
          selected.some((task) => chat && ownerStopped(chat, task))
        )
          break
        const reachesCaller = (participantId: string, visited: Set<string>): boolean => {
          if (participantId === input.participantId) return true
          if (visited.has(participantId)) return false
          visited.add(participantId)
          const blockedOn = dependencies.get(participantId) || []
          return tasks.some(
            (task) =>
              task.status === 'claimed' &&
              task.owner &&
              blockedOn.includes(task.id) &&
              reachesCaller(task.owner, visited)
          )
        }
        if (
          selected.some(
            (task) =>
              task.status === 'claimed' && task.owner && reachesCaller(task.owner, new Set())
          )
        ) {
          return {
            ok: false,
            error:
              'These tasks would wait on each other. Finish or report the dependency as blocked.',
            tasks
          }
        }
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
          timedOut = true
          break
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(500, remaining)))
        chat = input.getChat()
        result = transitionTeamTasks(chat, input.runId, input.participantId, command)
      }
    } finally {
      dependencies.delete(input.participantId)
      if (!dependencies.size) waits.delete(roundId)
    }
  }
  return {
    ...result,
    ...(command.action === 'wait' ? { timedOut } : {}),
    participants: chat?.ensemble?.activeRound?.participants
  }
}
