import type { PiKeyLoadResult } from '../pi/PiKeyStore'
import type { UsageRecord } from '../store/types'
import {
  QUOTA_SNAPSHOT_HOOK_STALE_AFTER_MS,
  type QuotaSnapshotHookProviderId,
  type QuotaSnapshotHookSnapshot,
  type QuotaSnapshotHookWindow
} from '../../shared/quotaSnapshotHook'
import {
  hasApiUsageBillingProvider,
  nextMonthlyResetAt,
  type ApiUsageBillingCurrency,
  type ApiUsageBillingSettings,
  type CerebrasApiUsageBilling,
  type DeepSeekApiUsageBilling,
  type MetaApiUsageBilling,
  type OpenRouterApiUsageBilling
} from '../../shared/apiUsageBilling'
import type {
  UsageWebSessionProviderId,
  UsageWebSessionReading
} from '../../shared/usageWebSession'
import type { MuseSubscriptionUsageReading } from '../muse/MuseSubscriptionUsage'
import { loadDevinUsageSnapshot, type DevinUsageSnapshot } from '../devin/DevinUsage'
import { defaultDevinPlanInfoRows } from '../devin/DevinPlanInfoRows'
import { readUsageWebSessionReading } from '../providers/UsageWebSessionClient'
import { createMiniMaxQuotaReader } from './MiniMaxQuotaUsage'

const DEEPSEEK_BALANCE_URL = 'https://api.deepseek.com/user/balance'
const DEEPSEEK_RESPONSE_LIMIT_BYTES = 1024 * 1024
const DEEPSEEK_REQUEST_TIMEOUT_MS = 10_000
const DEEPSEEK_CACHE_TTL_MS = 5 * 60 * 1000
const DEEPSEEK_FAILURE_RETRY_MS = 60 * 1000
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000
const MAX_MONEY_VALUE = 1_000_000_000_000_000

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export interface TaskWraithQuotaSnapshotHookDependencies {
  loadPiKeys: () => PiKeyLoadResult | null | undefined
  getUsageRecords: () => readonly UsageRecord[]
  getProviderRates: () => unknown
  getFxRates: () => unknown
  getApiUsageBilling: () => ApiUsageBillingSettings | null | undefined
  getMuseConfigured: () => boolean | Promise<boolean>
  getMuseMonthlySpendCapUsd: () => number | null | undefined
  readUsageWebSession?: (
    provider: UsageWebSessionProviderId
  ) => Promise<UsageWebSessionReading | null>
  /**
   * CLI-sourced Muse subscription reading — the Muse Code plan's Current /
   * Weekly meters as `muse /usage` shows them. Supplied by
   * `muse/MuseSubscriptionCliLane.ts`, which owns the probe cadence (10-minute
   * TTL, single-flight, failure backoff) and answers synchronously from its
   * last observed reading, so this hook never spawns anything itself. The
   * probe runs the TUI with `--no-session-log`, which is what makes a
   * background probe acceptable: no session.jsonl is written, so the token
   * meter in MuseUsage.ts cannot count the instrument as usage. A CLI reading
   * takes precedence per meter over the browser import when both exist.
   */
  readMuseSubscriptionCli?: () =>
    | MuseSubscriptionUsageReading
    | null
    | undefined
    | Promise<MuseSubscriptionUsageReading | null | undefined>
  /**
   * Injectable Devin state-DB row reader (tests). When absent, the hook uses
   * a read-only /usr/bin/sqlite3 query of the Devin desktop client's local
   * state DB as its default — Devin is a read-only local file Devin already
   * wrote, so unlike the Muse CLI probe it perturbs nothing and belongs on
   * the automatic snapshot path. A Devin lane with no production caller
   * would be dead code, so this default (not an unsupplied socket) is what
   * keeps the lane live.
   */
  readDevinPlanInfoRows?: () => Promise<string[]>
  /** Injectable platform for the Devin darwin gate (tests). */
  devinPlatform?: NodeJS.Platform
  /**
   * Console / organisation API-usage reports (usage/ApiUsageReportLane.ts):
   * `claude` / `codex` snapshots stamped with a fixed account id and one
   * month-to-date "API usage" balance. Joined like the account snapshots so a
   * slow vendor report never serialises behind the native lanes.
   */
  readApiUsageReports?: () => Promise<QuotaSnapshotHookSnapshot[]>
  /**
   * Secondary Claude / Codex account meters (usage/ProviderAccountUsage.ts),
   * appended after the native lanes. Each snapshot carries its accountId so
   * the renderer keys it apart from the primary sign-in's first-class meter.
   */
  readProviderAccountSnapshots?: () => Promise<QuotaSnapshotHookSnapshot[]>
  fetchImpl?: FetchLike
  now?: () => number
  deepSeekCacheTtlMs?: number
  deepSeekFailureRetryMs?: number
}

export interface DeepSeekBalanceObservation {
  isAvailable: boolean
  currency: string
  totalBalance: number
  grantedBalance: number
  toppedUpBalance: number
}

interface SpendSummary {
  currentMonthUsd: number
  last30DaysUsd: number
  runs: number
}

interface ModelRate {
  modelId: string
  inputUsdPerMillion: number
  outputUsdPerMillion: number
  cachedInputUsdPerMillion?: number
  longContextThresholdTokens?: number
  longContextInputUsdPerMillion?: number
  longContextOutputUsdPerMillion?: number
  longContextCachedInputUsdPerMillion?: number
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function finiteNonNegative(value: unknown, maximum = MAX_MONEY_VALUE): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  if (typeof value === 'string' && !value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= maximum ? parsed : null
}

/**
 * Money decode matching LLMUsageCounter's DeepSeek decoder: a null or omitted
 * pool reads as zero, numbers pass bounded, and string amounts tolerate
 * grouping commas. The vendor sign is preserved (an overdrawn account reports
 * a small negative total); only unbounded magnitudes fail closed.
 */
function lenientMoney(value: unknown, maximum = MAX_MONEY_VALUE): number | null {
  if (value === undefined || value === null) return 0
  if (typeof value === 'number') {
    return Number.isFinite(value) && Math.abs(value) <= maximum ? value : null
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const direct = Number(trimmed)
  const parsed = Number.isFinite(direct) ? direct : Number(trimmed.replace(/,/g, ''))
  return Number.isFinite(parsed) && Math.abs(parsed) <= maximum ? parsed : null
}

function positive(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

export function parseDeepSeekBalanceResponse(value: unknown): DeepSeekBalanceObservation | null {
  const envelope = record(value)
  if (!envelope) return null
  // `is_available` has shipped missing from live payloads; default it true the
  // way LLMUsageCounter's decoder does, and fail closed only when a present
  // flag is not a boolean.
  const availability = envelope.is_available
  if (availability !== undefined && availability !== null && typeof availability !== 'boolean') {
    return null
  }
  const rows = Array.isArray(envelope.balance_infos) ? envelope.balance_infos.slice(0, 16) : []
  const parsed = rows.flatMap((candidate) => {
    const row = record(candidate)
    if (!row || typeof row.currency !== 'string') return []
    const currency = row.currency.trim().toUpperCase()
    if (!/^[A-Z]{3,8}$/.test(currency)) return []
    // DeepSeek reports a bounded negative total when an account is a few cents
    // overdrawn. Preserve that vendor reading so the UI can show the overage;
    // only the visual usage fraction is clamped to the meter's 100% ceiling.
    const totalBalance = lenientMoney(row.total_balance)
    const grantedBalance = lenientMoney(row.granted_balance)
    const toppedUpBalance = lenientMoney(row.topped_up_balance)
    if (totalBalance === null || grantedBalance === null || toppedUpBalance === null) return []
    return [{ currency, totalBalance, grantedBalance, toppedUpBalance }]
  })
  const selected = parsed.find((row) => row.currency === 'USD') ?? parsed[0]
  if (!selected) return null
  return { isAvailable: typeof availability === 'boolean' ? availability : true, ...selected }
}

function formatMoney(amount: number, currency = 'USD'): string {
  const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : ''
  const sign = amount < 0 ? '-' : ''
  const value = Math.abs(amount).toFixed(2)
  return symbol ? `${sign}${symbol}${value}` : `${sign}${value} ${currency}`
}

function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 1_000_000) / 1_000_000
}

function supportedBillingCurrency(
  imported: string | undefined,
  fallback: ApiUsageBillingCurrency | undefined
): ApiUsageBillingCurrency {
  const normalized = imported?.trim().toUpperCase()
  return normalized === 'GBP' || normalized === 'EUR' || normalized === 'USD'
    ? normalized
    : (fallback ?? 'USD')
}

function fetchedAt(now: number): string {
  return new Date(Number.isFinite(now) ? now : Date.now()).toISOString()
}

function emptySnapshot(
  provider: QuotaSnapshotHookProviderId,
  now: number,
  configured: boolean,
  error?: string
): QuotaSnapshotHookSnapshot {
  return {
    provider,
    source: 'taskwraith-native',
    configured,
    fetchedAt: fetchedAt(now),
    stale: false,
    ...(error ? { error } : {}),
    windows: [],
    balances: []
  }
}

function providerRateModels(raw: unknown, provider: 'pi' | 'muse'): ModelRate[] {
  const envelope = record(raw)
  if (!envelope) return []
  const tables = record(envelope.baseline) ?? envelope
  const table = record(tables[provider])
  const candidates = Array.isArray(table?.models) ? table.models : []
  return candidates.flatMap((candidate) => {
    const row = record(candidate)
    const modelId = typeof row?.modelId === 'string' ? row.modelId.trim() : ''
    const inputUsdPerMillion = positive(row?.inputUsdPerMillion)
    const outputUsdPerMillion = positive(row?.outputUsdPerMillion)
    if (!modelId || inputUsdPerMillion <= 0 || outputUsdPerMillion <= 0) return []
    const cachedInputUsdPerMillion = finiteNonNegative(row?.cachedInputUsdPerMillion)
    const longContextThresholdTokens = positive(row?.longContextThresholdTokens)
    const longContextInputUsdPerMillion = positive(row?.longContextInputUsdPerMillion)
    const longContextOutputUsdPerMillion = positive(row?.longContextOutputUsdPerMillion)
    const longContextCachedInputUsdPerMillion = finiteNonNegative(
      row?.longContextCachedInputUsdPerMillion
    )
    return [
      {
        modelId,
        inputUsdPerMillion,
        outputUsdPerMillion,
        ...(cachedInputUsdPerMillion !== null ? { cachedInputUsdPerMillion } : {}),
        ...(longContextThresholdTokens > 0 &&
        longContextInputUsdPerMillion > 0 &&
        longContextOutputUsdPerMillion > 0 &&
        longContextCachedInputUsdPerMillion !== null
          ? {
              longContextThresholdTokens,
              longContextInputUsdPerMillion,
              longContextOutputUsdPerMillion,
              longContextCachedInputUsdPerMillion
            }
          : {})
      }
    ]
  })
}

function resolveRate(
  rates: readonly ModelRate[],
  model: string,
  allowFallback: boolean
): ModelRate | null {
  const wanted = model.trim().toLowerCase()
  const exact = rates.find((rate) => rate.modelId.toLowerCase() === wanted)
  if (exact) return exact
  const prefix = rates.find((rate) => {
    const id = rate.modelId.toLowerCase()
    return wanted.startsWith(id) || id.startsWith(wanted)
  })
  return prefix ?? (allowFallback ? (rates[0] ?? null) : null)
}

function recordCostUsd(recordValue: UsageRecord, rates: readonly ModelRate[]): number {
  const raw = recordValue as unknown as Record<string, unknown>
  const explicitValue = raw.explicitCostUsd ?? raw.cost_usd
  if (explicitValue !== undefined) {
    const explicit = finiteNonNegative(explicitValue)
    if (explicit !== null) return explicit
  }
  const rate = resolveRate(
    rates,
    recordValue.costRateModel || recordValue.model,
    recordValue.provider === 'muse'
  )
  if (!rate) return 0
  const input = positive(recordValue.inputTokens)
  const output = positive(recordValue.outputTokens)
  const cacheRead = positive(recordValue.cacheReadInputTokens)
  const cacheCreation = positive(recordValue.cacheCreationInputTokens)
  const promptTokens = input + cacheRead + cacheCreation
  const longContext =
    rate.longContextThresholdTokens !== undefined &&
    promptTokens >= rate.longContextThresholdTokens &&
    rate.longContextInputUsdPerMillion !== undefined &&
    rate.longContextOutputUsdPerMillion !== undefined &&
    rate.longContextCachedInputUsdPerMillion !== undefined
  const inputRate = longContext ? rate.longContextInputUsdPerMillion! : rate.inputUsdPerMillion
  const outputRate = longContext ? rate.longContextOutputUsdPerMillion! : rate.outputUsdPerMillion
  const cacheReadRate = longContext
    ? rate.longContextCachedInputUsdPerMillion!
    : (rate.cachedInputUsdPerMillion ?? rate.inputUsdPerMillion)
  const total =
    ((input + cacheCreation) / 1_000_000) * inputRate +
    (cacheRead / 1_000_000) * cacheReadRate +
    (output / 1_000_000) * outputRate
  return Number.isFinite(total) && total > 0 ? total : 0
}

function monthBounds(now: number, local: boolean): { start: number; next: string } {
  const date = new Date(now)
  const start = local
    ? new Date(date.getFullYear(), date.getMonth(), 1)
    : new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
  const next = local
    ? new Date(date.getFullYear(), date.getMonth() + 1, 1)
    : new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1))
  return { start: start.getTime(), next: next.toISOString() }
}

function summarizeSpend(
  records: readonly UsageRecord[],
  providerRates: unknown,
  lane: 'deepseek' | 'cerebras' | 'meta' | 'openrouter',
  now: number
): SpendSummary & { nextMonth: string } {
  const isMeta = lane === 'meta'
  const rates = providerRateModels(providerRates, isMeta ? 'muse' : 'pi')
  const month = monthBounds(now, isMeta)
  const cutoff = now - THIRTY_DAYS_MS
  let currentMonthUsd = 0
  let last30DaysUsd = 0
  let runs = 0
  for (const usage of records) {
    if (!usageMatchesSpendLane(usage, lane)) continue
    const timestamp = Number(usage.timestamp)
    if (
      !Number.isFinite(timestamp) ||
      timestamp > now ||
      (timestamp < cutoff && timestamp < month.start)
    ) {
      continue
    }
    const cost = recordCostUsd(usage, rates)
    if (timestamp >= month.start) currentMonthUsd += cost
    if (timestamp >= cutoff) last30DaysUsd += cost
    runs += Math.max(1, Math.trunc(positive(usage.runCount)))
  }
  return { currentMonthUsd, last30DaysUsd, runs, nextMonth: month.next }
}

function usageMatchesSpendLane(
  usage: UsageRecord | null | undefined,
  lane: 'deepseek' | 'cerebras' | 'meta' | 'openrouter'
): usage is UsageRecord {
  if (!usage || usage.usageKind === 'reset_hint') return false
  if (lane === 'meta') return usage.provider === 'muse'
  const model = String(usage.model || '')
    .trim()
    .toLowerCase()
  return usage.provider === 'pi' && model.startsWith(`${lane}/`)
}

function summarizeSpendSince(
  records: readonly UsageRecord[],
  providerRates: unknown,
  lane: 'deepseek' | 'cerebras' | 'meta' | 'openrouter',
  since: number | null,
  now: number
): number {
  if (since === null || !Number.isFinite(since) || since > now) return 0
  const rates = providerRateModels(providerRates, lane === 'meta' ? 'muse' : 'pi')
  let totalUsd = 0
  for (const usage of records) {
    if (!usageMatchesSpendLane(usage, lane)) continue
    const timestamp = Number(usage.timestamp)
    if (!Number.isFinite(timestamp) || timestamp <= since || timestamp > now) continue
    totalUsd += recordCostUsd(usage, rates)
  }
  return totalUsd
}

function fxRatePerUsd(raw: unknown, currency: ApiUsageBillingCurrency): number {
  if (currency === 'USD') return 1
  const envelope = record(raw)
  const rates = record(envelope?.rates) ?? envelope
  const parsed = Number(rates?.[currency])
  if (Number.isFinite(parsed) && parsed > 0) return parsed
  return currency === 'GBP' ? 0.79 : 0.92
}

function financialWindow(input: {
  id: string
  label: string
  amount: number
  currency: string
  subtitle: string
  total?: number | null
  resetAt?: string
  estimated?: boolean
  windowKind?: string
}): QuotaSnapshotHookWindow {
  const total = input.total && input.total > 0 ? input.total : null
  const usedPercent = total ? Math.max(0, Math.min(100, (input.amount / total) * 100)) : 0
  const valueText = `${input.estimated ? '~' : ''}${formatMoney(input.amount, input.currency)}`
  return {
    id: input.id,
    label: input.label,
    usedPercent,
    remainingPercent: Math.max(0, 100 - usedPercent),
    limitLabel: total
      ? `${valueText} of ${formatMoney(total, input.currency)} · ${input.subtitle}`
      : `${valueText} · ${input.subtitle}`,
    valueText,
    unit: input.currency,
    windowKind: input.windowKind ?? (input.estimated ? 'local-estimate' : 'billing-anchor'),
    ...(input.resetAt ? { resetAt: input.resetAt } : {})
  }
}

function deepSeekSnapshot(
  observation: DeepSeekBalanceObservation,
  observationFetchedAt: number,
  billing: DeepSeekApiUsageBilling | undefined,
  now: number
): QuotaSnapshotHookSnapshot {
  const totalTopUp = billing?.totalTopUp
  const creditCeiling = totalTopUp ?? billing?.monthlyBudgetUsd
  const windows: QuotaSnapshotHookWindow[] = []
  if (creditCeiling) {
    windows.push(
      financialWindow({
        id: 'deepseek-credit-used',
        label: 'Credit used',
        // Keep an over-budget amount (for example $10.03 of a $10.00
        // top-up) in the text/tooltip. `financialWindow` clamps only the
        // derived percentage, so the progress bar remains capped at 100%.
        amount: Math.max(0, creditCeiling - observation.totalBalance),
        total: creditCeiling,
        currency: observation.currency,
        subtitle: totalTopUp
          ? 'Configured top-ups minus official remaining balance'
          : 'Configured credit budget minus official remaining balance',
        resetAt: nextMonthlyResetAt(billing?.resetAt, new Date(now))
      })
    )
  } else {
    windows.push(
      financialWindow({
        id: 'deepseek-available-balance',
        label: 'Available balance',
        amount: observation.totalBalance,
        currency: observation.currency,
        subtitle: 'official DeepSeek balance API',
        windowKind: 'balance'
      })
    )
  }
  return {
    provider: 'deepseek',
    source: 'taskwraith-native',
    configured: true,
    fetchedAt: fetchedAt(observationFetchedAt),
    stale: now - observationFetchedAt > QUOTA_SNAPSHOT_HOOK_STALE_AFTER_MS,
    planType: observation.isAvailable ? 'API Credits' : 'Balance unavailable',
    windows,
    balances: [
      {
        id: 'deepseek-total-available',
        label: 'Total available',
        amount: observation.totalBalance,
        unit: observation.currency,
        subtitle: 'Official DeepSeek API'
      },
      {
        id: 'deepseek-prepaid-remaining',
        label: 'Prepaid remaining',
        amount: observation.toppedUpBalance,
        unit: observation.currency,
        subtitle: 'Official DeepSeek API'
      },
      {
        id: 'deepseek-granted',
        label: 'Granted',
        amount: observation.grantedBalance,
        unit: observation.currency,
        subtitle: 'Official DeepSeek API'
      },
      ...(totalTopUp
        ? [
            {
              id: 'deepseek-total-topped-up',
              label: 'Total topped up',
              amount: totalTopUp,
              unit: observation.currency,
              subtitle: 'Manual billing anchor'
            }
          ]
        : [])
    ]
  }
}

function cerebrasSnapshot(
  billing: CerebrasApiUsageBilling | undefined,
  now: number,
  imported: UsageWebSessionReading | null
): QuotaSnapshotHookSnapshot {
  const currency = supportedBillingCurrency(imported?.currency, billing?.currency)
  const purchased = billing?.purchasedCredits
  const current = imported?.balance ?? billing?.currentBalance
  const importedSpend = imported?.spend
  const hasCreditAnchor = purchased !== undefined && current !== undefined
  const windows: QuotaSnapshotHookWindow[] = []
  if (hasCreditAnchor) {
    windows.push(
      financialWindow({
        id: 'cerebras-credit-used',
        label: 'Credit used',
        amount: Math.max(0, Math.min(purchased, purchased - current)),
        total: purchased,
        currency,
        subtitle:
          imported?.balance !== undefined
            ? 'Imported Cerebras billing session'
            : 'Manual Cerebras billing anchor',
        resetAt: nextMonthlyResetAt(billing?.resetAt, new Date(now))
      })
    )
  } else if (importedSpend !== undefined) {
    windows.push(
      financialWindow({
        id: 'cerebras-credit-used',
        label: 'Credit used',
        amount: importedSpend,
        total: billing?.monthlyBudgetUsd,
        currency,
        subtitle: 'Imported Cerebras billing session',
        resetAt: nextMonthlyResetAt(billing?.resetAt, new Date(now))
      })
    )
  } else if (current !== undefined) {
    windows.push(
      financialWindow({
        id: 'cerebras-available-balance',
        label: 'Available balance',
        amount: current,
        currency,
        subtitle: 'Imported Cerebras billing session',
        windowKind: 'balance'
      })
    )
  }
  const importedAt = imported ? Date.parse(imported.capturedAt) : Number.NaN
  return {
    provider: 'cerebras',
    source: 'taskwraith-native',
    configured: true,
    fetchedAt: imported ? imported.capturedAt : fetchedAt(now),
    stale:
      imported !== null &&
      (!Number.isFinite(importedAt) || now - importedAt > QUOTA_SNAPSHOT_HOOK_STALE_AFTER_MS),
    planType: imported
      ? 'API Credits'
      : hasCreditAnchor
        ? 'Cloud billing anchor'
        : 'TaskWraith estimate',
    windows,
    balances: [
      ...(current !== undefined
        ? [
            {
              id: 'cerebras-current-balance',
              label: 'Current balance',
              amount: current,
              unit: currency,
              subtitle:
                imported?.balance !== undefined
                  ? 'Imported browser session'
                  : 'Manual billing anchor'
            }
          ]
        : []),
      ...(purchased !== undefined
        ? [
            {
              id: 'cerebras-purchased-credits',
              label: 'Purchased credits',
              amount: purchased,
              unit: currency,
              subtitle: 'Manual billing anchor'
            }
          ]
        : [])
    ]
  }
}

function metaSnapshot(
  billing: MetaApiUsageBilling | undefined,
  imported: UsageWebSessionReading | null,
  localSpendSinceAnchorUsd: number,
  fxRates: unknown,
  now: number
): QuotaSnapshotHookSnapshot {
  const currency = supportedBillingCurrency(imported?.currency, billing?.currency)
  const perUsd = fxRatePerUsd(fxRates, currency)
  const preload = billing?.preloadCredits
  const threshold = billing?.paymentThreshold
  const remaining = imported?.balance ?? billing?.remainingBalance
  const localIncrement =
    imported?.capturedAt || billing?.anchorUpdatedAt ? localSpendSinceAnchorUsd * perUsd : 0
  const effectiveRemaining =
    remaining === undefined ? undefined : roundMoney(Math.max(0, remaining - localIncrement))
  const windows: QuotaSnapshotHookWindow[] = []

  if (preload !== undefined && effectiveRemaining !== undefined) {
    windows.push(
      financialWindow({
        id: 'meta-credit-used',
        label: 'Credit used',
        amount: Math.max(0, Math.min(preload, preload - effectiveRemaining)),
        total: preload,
        currency,
        subtitle:
          localIncrement > 0
            ? 'Preload minus remaining, advanced by tracked Muse spend'
            : 'Configured preload minus remaining Meta balance',
        resetAt: nextMonthlyResetAt(billing?.resetAt, new Date(now))
      })
    )
  } else if (imported?.spend !== undefined) {
    windows.push(
      financialWindow({
        id: 'meta-credit-used',
        label: 'Credit used',
        amount: imported.spend + localIncrement,
        total: billing?.monthlyBudgetUsd,
        currency,
        subtitle:
          localIncrement > 0
            ? 'Imported Meta spend, advanced by tracked Muse usage'
            : 'Imported Meta billing session',
        resetAt: nextMonthlyResetAt(billing?.resetAt, new Date(now))
      })
    )
  }

  const importedAt = imported ? Date.parse(imported.capturedAt) : Number.NaN

  return {
    provider: 'meta',
    source: 'taskwraith-native',
    configured: true,
    fetchedAt: imported ? imported.capturedAt : fetchedAt(now),
    stale:
      imported !== null &&
      (!Number.isFinite(importedAt) || now - importedAt > QUOTA_SNAPSHOT_HOOK_STALE_AFTER_MS),
    planType: billing?.planName ?? (billing ? 'API Credits' : 'Muse local estimate'),
    windows,
    balances: [
      ...(preload !== undefined
        ? [
            {
              id: 'meta-preload-credit',
              label: 'Preload credit',
              amount: preload,
              unit: currency,
              subtitle: 'Manual billing anchor'
            }
          ]
        : []),
      ...(effectiveRemaining !== undefined
        ? [
            {
              id: 'meta-remaining-balance',
              label: 'Remaining balance',
              amount: effectiveRemaining,
              unit: currency,
              subtitle:
                localIncrement > 0
                  ? 'Manual remaining minus tracked Muse spend since anchor'
                  : imported?.balance !== undefined
                    ? 'Imported browser session'
                    : 'Manual billing anchor'
            }
          ]
        : []),
      ...(threshold !== undefined
        ? [
            {
              id: 'meta-payment-threshold',
              label: 'Payment threshold',
              amount: threshold,
              unit: currency,
              subtitle: 'Manual billing anchor'
            }
          ]
        : [])
    ]
  }
}

/**
 * OpenRouter credit meter, config-anchored with NO live fetch: the spend is
 * TaskWraith's own tracked `openrouter/*` usage since the billing anchor and
 * the ceiling is the configured monthly budget. A live
 * GET /api/v1/auth/key read (Limit Counter's OpenRouterProviderClient parity:
 * total spend / remaining budget) is a deferred follow-up — new network plus
 * secret-handling review — not this slice.
 */
function openrouterSnapshot(
  billing: OpenRouterApiUsageBilling | undefined,
  openrouterSpendSinceAnchorUsd: number,
  now: number
): QuotaSnapshotHookSnapshot {
  const currency = supportedBillingCurrency(undefined, billing?.currency)
  const budget = billing?.monthlyBudgetUsd
  const windows: QuotaSnapshotHookWindow[] = []
  if (budget !== undefined) {
    windows.push(
      financialWindow({
        id: 'openrouter-credit-used',
        label: 'Credit used',
        amount: Math.max(0, openrouterSpendSinceAnchorUsd),
        total: budget,
        currency,
        subtitle: 'Tracked OpenRouter spend since billing anchor',
        estimated: true,
        resetAt: nextMonthlyResetAt(billing?.resetAt, new Date(now))
      })
    )
  }
  return {
    provider: 'openrouter',
    source: 'taskwraith-native',
    configured: true,
    fetchedAt: fetchedAt(now),
    stale: false,
    planType: 'API Credits',
    windows,
    balances: []
  }
}

/**
 * The production plan-info query runner now lives beside the parser it feeds
 * (`../devin/DevinPlanInfoRows`) so the Host Node bundle can share the exact
 * reader this lane uses; re-exported here because this module's own dependency
 * default and `src/main/index.ts` both resolve it from this path.
 */
export { defaultDevinPlanInfoRows }

/**
 * Project the committed Devin module's snapshot onto the hook's window
 * contract. The module's `limitWindowSeconds` values (86400 daily, 604800
 * weekly) are what the mapper's Devin-gated bands need for the 6/7 dashes;
 * they pass through untouched. An unconfigured read or a read with no
 * windows (both hide flags set) becomes an unconfigured lane — never a
 * fabricated 0% meter.
 */
function devinSnapshot(snapshot: DevinUsageSnapshot): QuotaSnapshotHookSnapshot {
  if (!snapshot.configured || snapshot.windows.length === 0) {
    return {
      provider: 'devin',
      source: 'taskwraith-native',
      configured: false,
      fetchedAt: snapshot.fetchedAt,
      stale: false,
      ...(snapshot.error ? { error: snapshot.error } : {}),
      windows: [],
      balances: []
    }
  }
  return {
    provider: 'devin',
    source: 'taskwraith-native',
    configured: true,
    fetchedAt: snapshot.fetchedAt,
    stale: false,
    ...(snapshot.planType ? { planType: snapshot.planType } : {}),
    windows: snapshot.windows.map((window) => {
      const remainingPercent = Math.max(0, Math.min(100, 100 - window.usedPercent))
      return {
        id: window.id,
        label: window.label,
        usedPercent: window.usedPercent,
        remainingPercent,
        limitLabel: `${remainingPercent}% remaining · local Devin state`,
        ...(window.resetAt ? { resetAt: window.resetAt } : {}),
        ...(window.limitWindowSeconds !== undefined
          ? { limitWindowSeconds: window.limitWindowSeconds }
          : {})
      }
    }),
    balances: []
  }
}

/**
 * The Muse Code subscription meters: the "Current usage" and "Weekly limit"
 * percent windows, with resets and the plan name. The browser import
 * (dev.meta.ai/usage) is the automatic source; an explicitly supplied CLI
 * reading (first-party `/usage` capture, fresher) takes precedence per meter
 * when present. Pay-as-you-go spend stays on the `meta` lane — the
 * subscription is a separate pool with its own ceiling.
 *
 * Deliberate non-mapping: the CLI reading's session token counts
 * (input/cached/output, turns, subagents) are a DIFFERENT quantity from
 * these percent meters (they already live in `MuseUsage.ts` session-jsonl
 * metering) and have no percent-window shape, so they are not projected
 * here — reshaping the aggregate types to fit them is out of scope.
 *
 * Current usage carries its reset when the CLI supplies one but NEVER a
 * window duration: no source states the window length, and a fabricated
 * duration would paint dashes on an unproven window.
 */
function museSubscriptionSnapshot(
  reading: UsageWebSessionReading | null,
  now: number,
  cli: MuseSubscriptionUsageReading | null = null
): QuotaSnapshotHookSnapshot {
  // `??` (not `||`): a 0% meter is a real value, never "absent".
  const cliCurrentUsed = cli?.current.usedPercent ?? undefined
  const cliWeeklyUsed = cli?.weekly.usedPercent ?? undefined
  const currentUsedPercent = cliCurrentUsed ?? reading?.currentUsedPercent
  const weeklyUsedPercent = cliWeeklyUsed ?? reading?.weeklyUsedPercent
  const currentViaCli = cliCurrentUsed !== undefined
  const weeklyViaCli = cliWeeklyUsed !== undefined
  const cliLed = currentViaCli || weeklyViaCli
  // The browser reading carries a single reset for the weekly window; it
  // must never leak onto Current (byte-identical browser-only output).
  const currentResetAt = cli?.current.resetAt ?? undefined
  const weeklyResetAt = cli?.weekly.resetAt ?? reading?.resetAt
  const fetchedAt = cliLed && cli?.refreshedAt ? cli.refreshedAt : reading?.capturedAt ?? cli?.refreshedAt ?? new Date(now).toISOString()
  const capturedAt = Date.parse(fetchedAt)
  const windows: QuotaSnapshotHookWindow[] = []
  if (currentUsedPercent !== undefined) {
    const remainingPercent = Math.max(0, Math.min(100, 100 - currentUsedPercent))
    windows.push({
      id: 'muse-subscription-current',
      label: 'Current usage',
      usedPercent: currentUsedPercent,
      remainingPercent,
      limitLabel: `${remainingPercent}% remaining · ${currentViaCli ? 'Muse CLI /usage' : 'imported browser session'}`,
      ...(currentResetAt ? { resetAt: currentResetAt } : {})
    })
  }
  if (weeklyUsedPercent !== undefined) {
    const remainingPercent = Math.max(0, Math.min(100, 100 - weeklyUsedPercent))
    windows.push({
      id: 'muse-subscription-weekly',
      label: 'Weekly limit',
      usedPercent: weeklyUsedPercent,
      remainingPercent,
      limitLabel: `${remainingPercent}% remaining · ${weeklyViaCli ? 'Muse CLI /usage' : 'imported browser session'}`,
      ...(weeklyResetAt ? { resetAt: weeklyResetAt } : {}),
      limitWindowSeconds: 7 * 24 * 60 * 60
    })
  }
  if (windows.length === 0) {
    return emptySnapshot(
      'muse',
      now,
      true,
      reading
        ? 'Muse subscription session imported, but no usage meters were captured. Re-import after the usage page finishes loading.'
        : 'Muse CLI /usage reported no subscription meters. The subscription lane appears after a successful capture.'
    )
  }
  return {
    provider: 'muse',
    source: 'taskwraith-native',
    configured: true,
    fetchedAt,
    stale: !Number.isFinite(capturedAt) || now - capturedAt > QUOTA_SNAPSHOT_HOOK_STALE_AFTER_MS,
    planType: cliLed && cli?.planName ? cli.planName : (reading?.planName ?? 'Muse Code subscription'),
    windows,
    balances: []
  }
}

/** True when a CLI reading carries at least one projectable meter. */
function hasMuseSubscriptionCliMeters(
  cli: MuseSubscriptionUsageReading | null | undefined
): cli is MuseSubscriptionUsageReading {
  return (
    !!cli &&
    cli.hasSubscription === true &&
    (cli.current.usedPercent != null || cli.weekly.usedPercent != null)
  )
}

function tokenPlanSnapshot(
  provider: 'qwen' | 'mimo',
  reading: UsageWebSessionReading | null,
  now: number
): QuotaSnapshotHookSnapshot {
  if (!reading) return emptySnapshot(provider, now, false)
  const capturedAt = Date.parse(reading.capturedAt)
  const usedPercent = reading.quotaUsedPercent
  if (usedPercent === undefined) {
    return emptySnapshot(
      provider,
      now,
      true,
      `${provider === 'qwen' ? 'Qwen' : 'MiMo'} session imported, but no quota meter was captured. Re-import after the plan page finishes loading.`
    )
  }
  const remainingPercent = Math.max(0, Math.min(100, 100 - usedPercent))
  return {
    provider,
    source: 'taskwraith-native',
    configured: true,
    fetchedAt: reading.capturedAt,
    stale: !Number.isFinite(capturedAt) || now - capturedAt > QUOTA_SNAPSHOT_HOOK_STALE_AFTER_MS,
    planType: reading.planName ?? (provider === 'qwen' ? 'Token Plan' : 'MiMo Token Plan'),
    windows: [
      {
        id: provider === 'qwen' ? 'qwen-7-day-quota' : 'mimo-plan-quota',
        label: provider === 'qwen' ? '7-Day Quota' : 'Plan Quota',
        usedPercent,
        remainingPercent,
        limitLabel: `${remainingPercent}% remaining · imported browser session`,
        ...(reading.resetAt ? { resetAt: reading.resetAt } : {}),
        ...(provider === 'qwen' ? { limitWindowSeconds: 7 * 24 * 60 * 60 } : {})
      }
    ],
    balances: []
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

/**
 * Every throw below uses this module's own fixed, `DeepSeek `-prefixed copy —
 * mirroring LLMUsageCounter's status mapping — so the snapshot can surface the
 * reason verbatim. Response-derived text never rides an error message.
 */
async function fetchDeepSeekBalance(
  apiKey: string,
  fetchImpl: FetchLike
): Promise<DeepSeekBalanceObservation> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DEEPSEEK_REQUEST_TIMEOUT_MS)
  timer.unref?.()
  try {
    let response: Response
    try {
      response = await fetchImpl(DEEPSEEK_BALANCE_URL, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        redirect: 'error',
        signal: controller.signal
      })
    } catch (error) {
      throw new Error(
        isAbortError(error)
          ? 'DeepSeek balance check timed out. TaskWraith will retry automatically.'
          : 'DeepSeek could not be reached. TaskWraith will retry automatically.'
      )
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error('DeepSeek rejected the API key. Update it in the Pi provider card.')
    }
    if (response.status === 429) {
      throw new Error(
        'DeepSeek rate-limited the balance check. TaskWraith will retry automatically.'
      )
    }
    if (!response.ok) {
      throw new Error(
        `DeepSeek returned HTTP ${response.status}. TaskWraith will retry automatically.`
      )
    }
    const declaredLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(declaredLength) && declaredLength > DEEPSEEK_RESPONSE_LIMIT_BYTES) {
      throw new Error('DeepSeek balance response was too large.')
    }
    let text: string
    try {
      text = await response.text()
    } catch (error) {
      throw new Error(
        isAbortError(error)
          ? 'DeepSeek balance check timed out. TaskWraith will retry automatically.'
          : 'DeepSeek could not be reached. TaskWraith will retry automatically.'
      )
    }
    if (Buffer.byteLength(text, 'utf8') > DEEPSEEK_RESPONSE_LIMIT_BYTES) {
      throw new Error('DeepSeek balance response was too large.')
    }
    let payload: unknown
    try {
      payload = JSON.parse(text) as unknown
    } catch {
      throw new Error('DeepSeek returned no readable balance.')
    }
    const parsed = parseDeepSeekBalanceResponse(payload)
    if (!parsed) throw new Error('DeepSeek returned no readable balance.')
    return parsed
  } finally {
    clearTimeout(timer)
  }
}

/** Adopt only this module's own fixed copy as a user-visible reason; anything
 * else (driver internals, dependency throws) stays behind the generic line. */
function reportableDeepSeekFailure(error: unknown): string | null {
  return error instanceof Error && error.message.startsWith('DeepSeek ') ? error.message : null
}

/**
 * Main-owned supplemental quota reader. DeepSeek uses the official balance API
 * with TaskWraith's encrypted Pi key. Cerebras and Meta combine TaskWraith's
 * own usage journal with optional non-secret billing readings entered in
 * Settings; no provider credential or raw response crosses IPC.
 */
export function createTaskWraithQuotaSnapshotHook(
  dependencies: TaskWraithQuotaSnapshotHookDependencies
): () => Promise<QuotaSnapshotHookSnapshot[]> {
  const now = () => dependencies.now?.() ?? Date.now()
  const readWebSession = dependencies.readUsageWebSession ?? readUsageWebSessionReading
  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch
  const readMiniMaxQuota = createMiniMaxQuotaReader(fetchImpl)
  const successTtlMs = Math.max(0, dependencies.deepSeekCacheTtlMs ?? DEEPSEEK_CACHE_TTL_MS)
  const failureRetryMs = Math.max(
    0,
    dependencies.deepSeekFailureRetryMs ?? DEEPSEEK_FAILURE_RETRY_MS
  )
  let deepSeekCache: {
    apiKey: string
    observation: DeepSeekBalanceObservation | null
    observationFetchedAt: number | null
    nextAttemptAt: number
    /** Fixed-vocabulary reason the last refresh failed; null after a success. */
    lastError: string | null
  } | null = null
  let deepSeekInFlight: { apiKey: string; request: Promise<void> } | null = null
  let activeDeepSeekKey: string | null = null

  const readDeepSeek = async (
    apiKey: string,
    billing: DeepSeekApiUsageBilling | undefined,
    readAt: number
  ): Promise<QuotaSnapshotHookSnapshot> => {
    if (deepSeekCache?.apiKey !== apiKey) deepSeekCache = null
    const shouldRefresh = !deepSeekCache || readAt >= deepSeekCache.nextAttemptAt
    if (shouldRefresh) {
      if (!deepSeekInFlight || deepSeekInFlight.apiKey !== apiKey) {
        const request = (async () => {
          try {
            if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable')
            const observation = await fetchDeepSeekBalance(apiKey, fetchImpl)
            if (activeDeepSeekKey !== apiKey) return
            const completedAt = now()
            deepSeekCache = {
              apiKey,
              observation,
              observationFetchedAt: completedAt,
              nextAttemptAt: completedAt + successTtlMs,
              lastError: null
            }
          } catch (error) {
            if (activeDeepSeekKey !== apiKey) return
            const failedAt = now()
            deepSeekCache = {
              apiKey,
              observation: deepSeekCache?.apiKey === apiKey ? deepSeekCache.observation : null,
              observationFetchedAt:
                deepSeekCache?.apiKey === apiKey ? deepSeekCache.observationFetchedAt : null,
              nextAttemptAt: failedAt + failureRetryMs,
              lastError: reportableDeepSeekFailure(error)
            }
          }
        })()
        deepSeekInFlight = { apiKey, request }
        void request.finally(() => {
          if (deepSeekInFlight?.request === request) deepSeekInFlight = null
        })
      }
      await deepSeekInFlight.request
    }
    const cached = deepSeekCache
    if (cached?.observation && cached.observationFetchedAt !== null) {
      return deepSeekSnapshot(cached.observation, cached.observationFetchedAt, billing, now())
    }
    // With no reading to serve, say WHY: a rejected key, a rate limit, and a
    // network outage are different user problems, and the generic sentence
    // rendered every one of them as the same silent "No data".
    return emptySnapshot(
      'deepseek',
      now(),
      true,
      cached?.lastError ??
        'DeepSeek balance is temporarily unavailable. TaskWraith will retry automatically.'
    )
  }

  return async () => {
    const readAt = now()
    let keys: Partial<Record<'deepseek' | 'cerebras' | 'openrouter' | 'minimax', string>> = {}
    try {
      const loaded = dependencies.loadPiKeys()
      if (loaded?.status === 'ok') keys = loaded.keys
    } catch {
      keys = {}
    }
    let usageRecords: readonly UsageRecord[] = []
    let providerRates: unknown = {}
    let fxRates: unknown = {}
    let apiUsageBilling: ApiUsageBillingSettings = {}
    try {
      usageRecords = dependencies.getUsageRecords()
    } catch {
      usageRecords = []
    }
    try {
      providerRates = dependencies.getProviderRates()
    } catch {
      providerRates = {}
    }
    try {
      fxRates = dependencies.getFxRates()
    } catch {
      fxRates = {}
    }
    try {
      apiUsageBilling = dependencies.getApiUsageBilling() ?? {}
    } catch {
      apiUsageBilling = {}
    }

    // Spend summaries GATE lane visibility (a lane with local runs shows even
    // before its billing anchor exists); the snapshots themselves render only
    // official balances and anchors since the estimated-window retirement.
    // DeepSeek needs no summary: its key alone gates it.
    const cerebrasSpend = summarizeSpend(usageRecords, providerRates, 'cerebras', readAt)
    const metaSpend = summarizeSpend(usageRecords, providerRates, 'meta', readAt)
    const openrouterSpend = summarizeSpend(usageRecords, providerRates, 'openrouter', readAt)
    const deepSeekKey = typeof keys.deepseek === 'string' ? keys.deepseek.trim() : ''
    const cerebrasKey = typeof keys.cerebras === 'string' ? keys.cerebras.trim() : ''
    const openrouterKey = typeof keys.openrouter === 'string' ? keys.openrouter.trim() : ''
    activeDeepSeekKey = deepSeekKey || null
    if (!deepSeekKey) deepSeekCache = null

    // The CLI reading is an explicitly supplied (cached) capture — never a
    // live probe spawn: this automatic path must not start a `muse` TUI.
    // Sync fast path: a sync supplier (or none) must not yield, because the
    // DeepSeek join below dispatches its fetch synchronously and an existing
    // test pins that timing. Only a genuinely async supplier awaits.
    const maybeCli: unknown = (() => {
      try {
        return dependencies.readMuseSubscriptionCli?.() ?? null
      } catch {
        return null
      }
    })()
    const museCliReading: MuseSubscriptionUsageReading | null =
      maybeCli && typeof (maybeCli as { then?: unknown }).then === 'function'
        ? await Promise.resolve(maybeCli as MuseSubscriptionUsageReading | null).catch(() => null)
        : (maybeCli as MuseSubscriptionUsageReading | null)
    // The Devin reader resolves here (property access only — no await), and
    // `loadDevinUsageSnapshot` is invoked synchronously inside the Promise.all
    // construction below, so the DeepSeek fetch dispatch timing pinned by the
    // "joins concurrent balance reads" test is undisturbed.
    const devinReader = dependencies.readDevinPlanInfoRows ?? defaultDevinPlanInfoRows
    const devinPlatform = dependencies.devinPlatform ?? process.platform
    // Account meters join the same Promise.all so a slow account never
    // serialises behind the native lanes; a failure drops to no rows.
    const accountSnapshotsPromise: Promise<QuotaSnapshotHookSnapshot[]> =
      dependencies.readProviderAccountSnapshots
        ? Promise.resolve()
            .then(() => dependencies.readProviderAccountSnapshots!())
            .catch(() => [])
        : Promise.resolve([])
    const apiUsageReportsPromise: Promise<QuotaSnapshotHookSnapshot[]> =
      dependencies.readApiUsageReports
        ? Promise.resolve()
            .then(() => dependencies.readApiUsageReports!())
            .catch(() => [])
        : Promise.resolve([])
    const [deepSeek, museConfigured, [cerebrasWeb, metaWeb, museWeb, qwenWeb, mimoWeb], devinUsage, minimax] =
      await Promise.all([
        deepSeekKey
          ? readDeepSeek(deepSeekKey, apiUsageBilling.deepseek, readAt)
          : Promise.resolve(
              emptySnapshot(
                'deepseek',
                readAt,
                hasApiUsageBillingProvider(apiUsageBilling, 'deepseek'),
                hasApiUsageBillingProvider(apiUsageBilling, 'deepseek')
                  ? 'Store a DeepSeek key in the Pi provider card to read the official balance.'
                  : undefined
              )
            ),
        Promise.resolve()
          .then(() => dependencies.getMuseConfigured())
          .then(Boolean)
          .catch(() => false),
        Promise.all([
          readWebSession('cerebras').catch(() => null),
          readWebSession('meta').catch(() => null),
          readWebSession('muse').catch(() => null),
          readWebSession('qwen').catch(() => null),
          readWebSession('mimo').catch(() => null)
        ]),
        loadDevinUsageSnapshot({
          readPlanInfoRows: devinReader,
          now: () => readAt,
          platform: devinPlatform
        }).catch(() => null),
        readMiniMaxQuota(keys.minimax)
      ])

    const metaAnchorValue = metaWeb?.capturedAt ?? apiUsageBilling.meta?.anchorUpdatedAt
    const metaAnchorMs = metaAnchorValue ? Date.parse(metaAnchorValue) : null
    const metaSpendSinceAnchorUsd = summarizeSpendSince(
      usageRecords,
      providerRates,
      'meta',
      metaAnchorMs !== null && Number.isFinite(metaAnchorMs) ? metaAnchorMs : null,
      readAt
    )

    // OpenRouter has no browser import, so its anchor is the rolled monthly
    // reset alone. Approximate the current cycle as the 30 days preceding that
    // reset (months are 28-31 days; the amount is already a local estimate, so
    // calendar-exactness here would be false precision). Without a reset date,
    // fall back to the UTC calendar-month start like the other Pi lanes.
    const openrouterResetAt = nextMonthlyResetAt(
      apiUsageBilling.openrouter?.resetAt,
      new Date(readAt)
    )
    const openrouterResetMs = openrouterResetAt ? Date.parse(openrouterResetAt) : Number.NaN
    const openrouterAnchorMs = Number.isFinite(openrouterResetMs)
      ? openrouterResetMs - THIRTY_DAYS_MS
      : monthBounds(readAt, false).start
    const openrouterSpendSinceAnchorUsd = summarizeSpendSince(
      usageRecords,
      providerRates,
      'openrouter',
      openrouterAnchorMs,
      readAt
    )

    return [
      deepSeek,
      cerebrasKey ||
      cerebrasSpend.runs > 0 ||
      cerebrasWeb !== null ||
      hasApiUsageBillingProvider(apiUsageBilling, 'cerebras')
        ? cerebrasSnapshot(apiUsageBilling.cerebras, readAt, cerebrasWeb)
        : emptySnapshot('cerebras', readAt, false),
      museConfigured ||
      metaSpend.runs > 0 ||
      metaWeb !== null ||
      hasApiUsageBillingProvider(apiUsageBilling, 'meta')
        ? metaSnapshot(apiUsageBilling.meta, metaWeb, metaSpendSinceAnchorUsd, fxRates, readAt)
        : emptySnapshot('meta', readAt, false),
      openrouterKey ||
      openrouterSpend.runs > 0 ||
      hasApiUsageBillingProvider(apiUsageBilling, 'openrouter')
        ? openrouterSnapshot(
            apiUsageBilling.openrouter,
            openrouterSpendSinceAnchorUsd,
            readAt
          )
        : emptySnapshot('openrouter', readAt, false),
      devinUsage ? devinSnapshot(devinUsage) : emptySnapshot('devin', readAt, false),
      ...(minimax ? [minimax] : []),
      ...(museWeb || hasMuseSubscriptionCliMeters(museCliReading)
        ? [museSubscriptionSnapshot(museWeb, readAt, museCliReading)]
        : []),
      ...(mimoWeb ? [tokenPlanSnapshot('mimo', mimoWeb, readAt)] : []),
      ...(qwenWeb ? [tokenPlanSnapshot('qwen', qwenWeb, readAt)] : []),
      ...(await accountSnapshotsPromise),
      ...(await apiUsageReportsPromise)
    ]
  }
}
