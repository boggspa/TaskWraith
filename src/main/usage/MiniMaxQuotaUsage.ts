import type {
  QuotaSnapshotHookSnapshot,
  QuotaSnapshotHookWindow
} from '../../shared/quotaSnapshotHook'

type Row = Record<string, unknown>
const FIVE_HOURS_MS = 5 * 3_600_000
const WEEK_MS = 7 * 86_400_000

function record(value: unknown): Row | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : undefined
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function windowFor(
  row: Row,
  weekly: boolean,
  now: number,
  labelPrefix: string,
  rowIndex: number
): QuotaSnapshotHookWindow | null {
  const prefix = weekly ? 'current_weekly_' : 'current_interval_'
  const status = number(row[`${prefix}status`])
  const total = number(row[`${prefix}total_count`])
  const available = number(row[`${prefix}usage_count`])
  const percent = row[`${prefix}remaining_percent`]
  let remaining = number(percent)
  if (remaining === undefined && status === 2) remaining = 0
  if (remaining === undefined && percent == null && total && available !== undefined) {
    remaining = (available / total) * 100
  }
  if (status === 3 || remaining === undefined || remaining < 0 || remaining > 100) return null

  const end = number(row[weekly ? 'weekly_end_time' : 'end_time'])
  const left = number(row[weekly ? 'weekly_remains_time' : 'remains_time'])
  const reset = end && end > 0 ? end : left !== undefined && left >= 0 ? now + left : undefined
  const resetDate = reset === undefined ? undefined : new Date(reset)
  const daily = !weekly && end !== undefined && end - (number(row.start_time) ?? end) === 86_400_000
  const windowKind = weekly ? 'weekly' : daily ? 'daily' : 'session'
  return {
    id: `minimax-${windowKind}-${rowIndex}`,
    label: `${labelPrefix}${weekly ? 'Weekly' : daily ? 'Daily' : '5H'}`,
    limitLabel: `${Math.round(remaining)}% remaining`,
    remainingPercent: remaining,
    usedPercent: 100 - remaining,
    windowKind,
    limitWindowSeconds: (weekly ? WEEK_MS : daily ? 86_400_000 : FIVE_HOURS_MS) / 1000,
    ...(resetDate && Number.isFinite(resetDate.getTime())
      ? { resetAt: resetDate.toISOString() }
      : {})
  }
}

export function parseMiniMaxQuota(payload: unknown, now: number): QuotaSnapshotHookWindow[] {
  const root = record(payload)
  const status = record(root?.base_resp)
  if ((status && status.status_code !== 0) || !Array.isArray(root?.model_remains)) return []
  const rows = root.model_remains.map(record).filter((row): row is Row => Boolean(row))
  const name = (row: Row): string => String(row.model_name ?? '').toLowerCase()
  const shared =
    rows.find((row) => name(row) === 'general') ?? rows.find((row) => name(row) === 'minimax-m*')
  const selected = shared ? [shared] : rows.filter((row) => name(row).startsWith('minimax-'))
  return selected.flatMap((row, index) => {
    const labelPrefix = selected.length > 1 ? `${row.model_name} · ` : ''
    return [
      windowFor(row, false, now, labelPrefix, index),
      windowFor(row, true, now, labelPrefix, index)
    ].filter((window): window is QuotaSnapshotHookWindow => window !== null)
  })
}

export function createMiniMaxQuotaReader(
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response> = globalThis.fetch,
  env: NodeJS.ProcessEnv = process.env
): (savedKey?: string) => Promise<QuotaSnapshotHookSnapshot | null> {
  let cache:
    | { identity: string; until: number; promise: Promise<QuotaSnapshotHookSnapshot> }
    | undefined
  return async (savedKey) => {
    const key = (savedKey || env.MINIMAX_API_KEY)?.trim()
    const now = Date.now()
    const snapshot: QuotaSnapshotHookSnapshot = {
      provider: 'minimax',
      source: 'taskwraith-native',
      configured: false,
      fetchedAt: new Date(now).toISOString(),
      stale: false,
      windows: [],
      balances: []
    }
    // Pay-as-you-go keys do not have a Token Plan allowance.
    if (!key || key.startsWith('sk-api-')) {
      if (!cache) return null
      cache = undefined
      return snapshot
    }
    const host = !savedKey && env.MINIMAX_REGION === 'cn' ? 'api.minimaxi.com' : 'api.minimax.io'
    const identity = `${host}:${key}`
    if (cache?.identity === identity && now < cache.until) return cache.promise

    const promise = (async () => {
      let windows: QuotaSnapshotHookWindow[] = []
      try {
        const response = await fetchImpl(`https://${host}/v1/token_plan/remains`, {
          headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(10_000)
        })
        if (response.ok) windows = parseMiniMaxQuota(await response.json(), Date.now())
      } catch {
        // Report the quota read failure without exposing request or key details.
      }
      return {
        ...snapshot,
        configured: true,
        planType: 'Token Plan',
        windows,
        ...(!windows.length ? { error: 'MiniMax did not return a Token Plan allowance.' } : {})
      }
    })()
    cache = { identity, until: now + 5 * 60_000, promise }
    return promise
  }
}
