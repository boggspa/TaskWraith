import type { QuotaSnapshotHookSnapshot } from '../../shared/quotaSnapshotHook'

/*
 * CursorUsage — Cursor (Composer 2.5) subscription usage snapshot.
 *
 * Reads Grok Build's dashboard usage through the locally signed-in editor.
 * Account metadata identifies The X Subscription's shared weekly allowance
 * and the older Cursor account's monthly and optional Grok Bot windows.
 *
 * Token source (read-only): the editor's
 *   ~/Library/Application Support/Cursor/User/globalStorage/state.vscdb
 * SQLite `ItemTable`, key `cursorAuth/accessToken`. We never read it
 * directly here — the host injects a `readAccessToken` dep (index.ts
 * shells out to the macOS `/usr/bin/sqlite3` CLI read-only) so this module
 * stays pure and unit-testable, and so we never bundle a native SQLite
 * dependency.
 *
 * RPC: POST https://api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage
 *   headers: Authorization: Bearer <token>, Content-Type: application/json,
 *            Connect-Protocol-Version: 1
 *   body:    {}
 *   → { billingCycleEnd(ms), planUsage:{ totalPercentUsed, autoPercentUsed,
 *       apiPercentUsed }, spendLimitUsage:{ individualLimit(cents),
 *       individualRemaining(cents) } }
 *
 * Safety: this only reads the local editor token + hits Cursor's own
 * dashboard API with it (the same call the editor's own usage UI makes).
 * It never mutates ~/.cursor, never writes the editor DB, and never runs a
 * cursor-agent process.
 */

export interface CursorUsageWindow {
  id: string
  label: string
  limitLabel: string
  /** 0..100 percent of the allowance consumed. */
  usedPercent: number
  /** ISO timestamp of the billing-cycle reset. */
  resetAt?: string
  limitWindowSeconds?: number
  windowKind: 'weekly' | 'monthly'
}

export interface CursorUsageBalance {
  id: string
  label: string
  amount: number
  unit: string
  subtitle?: string
  resetAt?: string
}

export interface CursorUsageSnapshot {
  provider: 'cursor'
  source: string
  windows: CursorUsageWindow[]
  balances: CursorUsageBalance[]
  /** true once we have a usable editor token (auth observed). */
  configured: boolean
  error?: string
  stale?: boolean
  /** ISO timestamp the snapshot was produced. */
  fetchedAt: string
  /** Raw local membership identifier (for example `pro_plus`). */
  planType?: string
  planFamily?: 'x' | 'legacy'
}

/** macOS path of the Cursor editor's global-storage SQLite DB. */
export const CURSOR_STATE_DB_RELATIVE =
  'Library/Application Support/Cursor/User/globalStorage/state.vscdb'

/** ItemTable key whose value is the editor's bearer access token. */
export const CURSOR_ACCESS_TOKEN_KEY = 'cursorAuth/accessToken'

export const CURSOR_DASHBOARD_ENDPOINT = 'https://api2.cursor.sh/aiserver.v1.DashboardService'
export const CURSOR_USAGE_ENDPOINT = `${CURSOR_DASHBOARD_ENDPOINT}/GetCurrentPeriodUsage`

export const CURSOR_USAGE_SOURCE = 'cursor-dashboard-usage'
export const CURSOR_BILLING_WINDOW_SECONDS = 30 * 24 * 60 * 60
const WEEKLY_WINDOW_SECONDS = 7 * 24 * 60 * 60

/**
 * Candidate DB paths to try in order: the live DB then the editor's
 * `.backup` (the Limit Counter app falls back to the backup when the live
 * file is locked / mid-write).
 */
export function cursorStateDbCandidates(homeDir: string): string[] {
  const base = `${homeDir.replace(/\/+$/, '')}/${CURSOR_STATE_DB_RELATIVE}`
  return [base, `${base}.backup`]
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

function numeric(value: unknown): number | undefined {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
}

function toResetIso(raw: unknown): string | undefined {
  const timestamp = record(raw)
  const seconds = numeric(timestamp?.seconds)
  const ms =
    seconds !== undefined
      ? seconds * 1000 + (numeric(timestamp?.nanos) ?? 0) / 1_000_000
      : (numeric(raw) ?? (typeof raw === 'string' ? Date.parse(raw) : NaN))
  if (!Number.isFinite(ms) || ms <= 0) return undefined
  const d = new Date(ms)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

/**
 * Pure parser: turn a GetCurrentPeriodUsage JSON payload into normalized
 * windows + balances. Defensive — any missing/garbage field is skipped, so
 * a partial response still yields whatever it can.
 */
export function parseCursorUsageResponse(payload: unknown): {
  windows: CursorUsageWindow[]
  balances: CursorUsageBalance[]
} {
  const { windows, balances } = parseDashboardUsage(payload)
  return { windows, balances }
}

function parseDashboardUsage(
  payload: unknown,
  plan?: unknown,
  bot?: unknown,
  localPlan?: string | null
) {
  const windows: CursorUsageWindow[] = []
  const balances: CursorUsageBalance[] = []
  const usage = record(payload)
  const planResponse = record(plan)
  const planInfo = record(planResponse?.planInfo)
  const botStatus = record(bot)
  const planUsage = record(usage?.planUsage)
  const period = String(planInfo?.includedUsagePeriod ?? '').toUpperCase()
  const unified =
    planResponse?.isMerged === true ||
    botStatus?.isUnified === true ||
    ['2', 'WEEKLY', 'INCLUDED_USAGE_PERIOD_WEEKLY'].includes(period)
  const legacy =
    !unified &&
    (['1', 'MONTHLY', 'INCLUDED_USAGE_PERIOD_MONTHLY'].includes(period) ||
      botStatus?.isUnified === false ||
      typeof planInfo?.planName === 'string' ||
      typeof botStatus?.cursorPlanName === 'string')
  const planFamily = unified ? ('x' as const) : legacy ? ('legacy' as const) : undefined
  const reportedName = planInfo?.planName ?? botStatus?.cursorPlanName
  const planType =
    typeof reportedName === 'string' && reportedName.trim()
      ? reportedName.trim()
      : localPlan?.trim() || undefined
  const billingReset = toResetIso(usage?.billingCycleEnd ?? planInfo?.billingCycleEnd)
  const botReset = toResetIso(botStatus?.nextResetTimestampUtc)

  const pushWindow = (
    id: string,
    label: string,
    raw: unknown,
    windowKind: CursorUsageWindow['windowKind'],
    resetAt: string | undefined,
    limitLabel: string
  ): void => {
    const value = numeric(raw)
    if (value === undefined) return
    windows.push({
      id,
      label,
      limitLabel,
      usedPercent: Math.min(value, 100),
      resetAt,
      windowKind,
      limitWindowSeconds:
        windowKind === 'weekly' ? WEEKLY_WINDOW_SECONDS : CURSOR_BILLING_WINDOW_SECONDS
    })
  }

  const limit = numeric(planUsage?.limit)
  const includedSpend = numeric(planUsage?.includedSpend)
  const percentUsed =
    limit && includedSpend !== undefined
      ? (includedSpend / limit) * 100
      : numeric(planUsage?.totalPercentUsed)
  if (unified) {
    if (percentUsed !== undefined || botStatus?.includedLimitZero !== true) {
      pushWindow(
        'x-shared-weekly',
        'Shared Weekly',
        percentUsed ?? (botStatus?.isUnified === true ? botStatus.usagePercent : undefined),
        'weekly',
        toResetIso(planInfo?.includedUsageResetsAt) ??
          (botStatus?.isUnified === true ? botReset : undefined),
        'Shared by Grok, Grok Build and Grok Bot'
      )
    }
  } else if (legacy || (plan === undefined && bot === undefined)) {
    const includedLabel = planType
      ? `Included in ${planType}`
      : legacy
        ? 'Included usage'
        : 'Included in Pro'
    pushWindow('cursor-included', includedLabel, percentUsed, 'monthly', billingReset, 'This cycle')
    pushWindow(
      'cursor-auto',
      'Auto + Composer',
      planUsage?.autoPercentUsed,
      'monthly',
      billingReset,
      'This cycle'
    )
    pushWindow(
      'cursor-api',
      'API',
      planUsage?.apiPercentUsed,
      'monthly',
      billingReset,
      'This cycle'
    )
    if (botStatus?.includedLimitZero !== true) {
      pushWindow(
        'cursor-grok-bot-weekly',
        'Grok Bot Weekly',
        botStatus?.usagePercent,
        'weekly',
        botReset,
        'Legacy Grok Bot allowance'
      )
    }
  }

  const spend = record(usage?.spendLimitUsage)
  const spendLimit = numeric(spend?.individualLimit)
  const remaining = numeric(spend?.individualRemaining)
  if (spendLimit && remaining !== undefined) {
    const used = Math.max(0, spendLimit - remaining)
    balances.push({
      id: unified ? 'x-additional-usage' : 'cursor-ondemand',
      label: unified ? 'Additional Usage Budget' : 'On-Demand Spend',
      amount: remaining / 100,
      unit: 'USD',
      subtitle: `${dollars(used)} of ${dollars(spendLimit)} on-demand used`,
      resetAt: billingReset
    })
  }

  return { windows, balances, planType, planFamily }
}

export function buildCursorUsageSnapshot(
  payload: unknown,
  fetchedAtIso: string,
  planType?: string | null,
  metadata?: { plan: unknown; bot: unknown }
): CursorUsageSnapshot {
  const parsed = parseDashboardUsage(payload, metadata?.plan, metadata?.bot, planType)
  return {
    provider: 'cursor',
    source: CURSOR_USAGE_SOURCE,
    ...parsed,
    configured: true,
    fetchedAt: fetchedAtIso,
    ...(metadata && !parsed.planFamily
      ? { error: 'The dashboard did not identify the subscription.' }
      : {})
  }
}

export function emptyCursorUsageSnapshot(
  fetchedAtIso: string,
  opts: { configured: boolean; error?: string; stale?: boolean } = { configured: false }
): CursorUsageSnapshot {
  return {
    provider: 'cursor',
    source: CURSOR_USAGE_SOURCE,
    windows: [],
    balances: [],
    configured: opts.configured,
    error: opts.error,
    stale: opts.stale,
    fetchedAt: fetchedAtIso
  }
}

/** Emit both identities so a plan migration clears the previous meter. */
export function projectBuildQuota(snapshot: CursorUsageSnapshot): QuotaSnapshotHookSnapshot[] {
  return (['x', 'cursor'] as const).map((provider) => {
    const matches = snapshot.planFamily === (provider === 'x' ? 'x' : 'legacy')
    return {
      provider,
      source: CURSOR_USAGE_SOURCE,
      configured: matches,
      fetchedAt: snapshot.fetchedAt,
      stale: matches && snapshot.stale === true,
      ...(matches && snapshot.planType ? { planType: snapshot.planType } : {}),
      ...(matches && snapshot.error ? { error: snapshot.error } : {}),
      windows: matches
        ? snapshot.windows.map((window) => ({
            ...window,
            limitLabel: snapshot.stale ? `${window.limitLabel} · Last reading` : window.limitLabel,
            remainingPercent: 100 - window.usedPercent
          }))
        : [],
      balances: matches ? snapshot.balances : []
    }
  })
}

export interface CursorUsageLoadDeps {
  /** Resolve the editor bearer token, or null if not signed in / unreadable. */
  readAccessToken: () => Promise<string | null>
  /** Read the editor's local Stripe membership type without exposing auth data. */
  readPlanType?: () => Promise<string | null>
  /** Perform the dashboard RPC and resolve the parsed JSON, or throw. */
  fetchUsageRpc: (token: string) => Promise<unknown>
  fetchPlanRpc?: (token: string) => Promise<unknown>
  fetchBotRpc?: (token: string) => Promise<unknown>
  /** Injectable clock (defaults to Date.now). */
  now?: () => number
}

/**
 * Orchestrate a single usage fetch. Never throws: a missing token yields a
 * `configured:false` snapshot; an RPC failure yields a `configured:true`
 * snapshot carrying the error string (so the UI can show "authed but the
 * usage call failed").
 */
export async function loadCursorUsageSnapshot(
  deps: CursorUsageLoadDeps
): Promise<CursorUsageSnapshot> {
  const now = deps.now ?? (() => Date.now())
  const fetchedAtIso = new Date(now()).toISOString()

  let token: string | null = null
  try {
    token = await deps.readAccessToken()
  } catch {
    token = null
  }
  if (!token) {
    return emptyCursorUsageSnapshot(fetchedAtIso, {
      configured: false,
      error: 'Grok Build desktop sign-in was not found.'
    })
  }

  try {
    const hasMetadata = Boolean(deps.fetchPlanRpc || deps.fetchBotRpc)
    const [usage, planType, plan, bot] = await Promise.all([
      deps
        .fetchUsageRpc(token)
        .then((payload) => ({ payload, error: undefined }))
        .catch((error: unknown) => ({ payload: null, error })),
      deps.readPlanType?.().catch(() => null) ?? Promise.resolve(null),
      deps.fetchPlanRpc?.(token).catch(() => null) ?? Promise.resolve(null),
      deps.fetchBotRpc?.(token).catch(() => null) ?? Promise.resolve(null)
    ])
    const snapshot = buildCursorUsageSnapshot(
      usage.payload,
      fetchedAtIso,
      planType,
      hasMetadata ? { plan, bot } : undefined
    )
    if (
      usage.error &&
      !snapshot.windows.length &&
      !snapshot.balances.length &&
      !snapshot.planFamily
    )
      throw usage.error
    return snapshot
  } catch (error) {
    return emptyCursorUsageSnapshot(fetchedAtIso, {
      configured: true,
      error: error instanceof Error ? error.message : 'Cursor usage fetch failed.'
    })
  }
}
