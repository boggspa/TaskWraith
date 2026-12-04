import { execFile } from 'node:child_process'
import type {
  NormalizedProviderUsageSnapshot,
  NormalizedProviderUsageWindow
} from '../ProviderQuotaSnapshots'
import { createAgyCliEnv, resolveAgyCliBinary } from './AntigravityCli'

const RESPONSE_MAX_BYTES = 1024 * 1024
const REQUEST_TIMEOUT_MS = 20_000

export interface AntigravityQuotaSummaryDependencies {
  resolveBinary?: typeof resolveAgyCliBinary
  capture?: (binaryPath: string, env: Record<string, string>) => Promise<string>
  env?: Readonly<Record<string, string | undefined>>
  now?: () => number
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function flexibleNumber(value: unknown): number | null {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : Number.NaN
  return Number.isFinite(parsed) ? parsed : null
}

function isoDate(value: unknown): string | null {
  const raw = nonEmptyString(value)
  if (!raw) return null
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

type BucketFamily = 'gemini' | 'gemini-argon-wtu' | 'claude' | 'gpt' | 'third-party'
type BucketWindow = 'five-hour' | 'weekly'

interface ParsedBucket {
  family: BucketFamily
  window: BucketWindow
  remainingFraction: number
  resetAt: string | null
}

function parseBucket(value: unknown): ParsedBucket | null {
  const bucket = record(value)
  const id = nonEmptyString(bucket?.id ?? bucket?.bucketId)?.toLowerCase()
  const remaining = flexibleNumber(bucket?.remaining_fraction ?? bucket?.remainingFraction)
  if (!id || remaining === null || remaining < -0.000_001 || remaining > 1.000_001) {
    return null
  }
  // Family ids can contain hyphens: the live Argon pool is
  // `gemini-argon-wtu-weekly`, independent of Gemini's shared pool.
  const separator = id.lastIndexOf('-')
  if (separator <= 0) return null
  const rawFamily = id.slice(0, separator)
  const rawWindow = id.slice(separator + 1)
  const family: BucketFamily | null =
    rawFamily === 'gemini'
      ? 'gemini'
      : rawFamily === 'gemini-argon-wtu'
        ? 'gemini-argon-wtu'
        : rawFamily === 'claude'
          ? 'claude'
          : rawFamily === 'gpt'
            ? 'gpt'
            : rawFamily === '3p'
              ? 'third-party'
              : null
  const window: BucketWindow | null =
    rawWindow === '5h' ? 'five-hour' : rawWindow === 'weekly' ? 'weekly' : null
  if (!family || !window) return null
  return {
    family,
    window,
    remainingFraction: Math.max(0, Math.min(1, remaining)),
    resetAt: isoDate(bucket?.reset_time ?? bucket?.resetTime)
  }
}

function bucketLabel(bucket: ParsedBucket): string {
  const family =
    bucket.family === 'gemini-argon-wtu'
      ? 'Gemini 4 Argon'
      : bucket.family === 'third-party'
        ? 'Claude/GPT'
        : bucket.family === 'gpt'
          ? 'GPT'
          : bucket.family[0].toUpperCase() + bucket.family.slice(1)
  return `${family} ${bucket.window === 'five-hour' ? '5H' : 'Weekly'}`
}

function bucketOrder(bucket: ParsedBucket): number {
  const familyOrder =
    bucket.family === 'gemini'
      ? 0
      : bucket.family === 'claude'
        ? 1
        : bucket.family === 'gpt'
          ? 2
          : bucket.family === 'third-party'
            ? 3
            : 4
  return familyOrder * 2 + (bucket.window === 'five-hour' ? 0 : 1)
}

function bucketWindow(bucket: ParsedBucket): NormalizedProviderUsageWindow {
  const remainingPercent = Number((bucket.remainingFraction * 100).toFixed(3))
  const usedPercent = Number((100 - remainingPercent).toFixed(3))
  const familyId = bucket.family === 'third-party' ? '3p' : bucket.family
  const windowId = bucket.window === 'five-hour' ? '5h' : 'weekly'
  return {
    id: `agy-${familyId}-${windowId}`,
    label: bucketLabel(bucket),
    runs: 0,
    totalTokens: 0,
    limitLabel: `${remainingPercent}% remaining`,
    ...(bucket.resetAt ? { resetAt: bucket.resetAt } : {}),
    trackingOnly: false,
    usedPercent,
    remainingPercent,
    windowKind: bucket.window === 'five-hour' ? 'session' : 'weekly',
    limitWindowSeconds: bucket.window === 'five-hour' ? 5 * 60 * 60 : 7 * 24 * 60 * 60
  }
}

/** Parse the structured output from the official usage command. */
export function parseAntigravityQuotaSummary(
  value: unknown,
  options: { planName?: string | null; fetchedAt?: string } = {}
): NormalizedProviderUsageSnapshot | null {
  const envelope = record(value)
  const command = record(envelope?.command)
  if (command && (command.name !== 'usage' || envelope?.status !== 'SUCCESS')) return null
  const response = command ? record(command.data) : envelope
  const groups = Array.isArray(response?.groups) ? response.groups : []
  const candidates = groups
    .flatMap((group) => {
      const buckets = record(group)?.buckets
      return Array.isArray(buckets) ? buckets : []
    })
    .map(parseBucket)
    .filter((bucket): bucket is ParsedBucket => Boolean(bucket))

  const hasDedicatedThirdParty = candidates.some(
    (bucket) => bucket.family === 'claude' || bucket.family === 'gpt'
  )
  const active = candidates.filter(
    (bucket) => bucket.family !== 'third-party' || !hasDedicatedThirdParty
  )
  if (!active.some((bucket) => bucket.family === 'gemini')) return null

  const windows = active
    .sort((left, right) => bucketOrder(left) - bucketOrder(right))
    .map(bucketWindow)
  if (windows.length === 0) return null
  return {
    provider: 'antigravity',
    source: 'agy-quota-summary',
    configured: true,
    fetchedAt: options.fetchedAt ?? new Date().toISOString(),
    windows,
    ...(nonEmptyString(options.planName) ? { planType: options.planName!.trim() } : {})
  }
}

function captureOfficialQuota(binaryPath: string, env: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      binaryPath,
      ['usage', '--json'],
      { env, timeout: REQUEST_TIMEOUT_MS, maxBuffer: RESPONSE_MAX_BYTES, windowsHide: true },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    )
  })
}

/** Keep Google credentials inside the official CLI. Older CLIs can use the caller's PTY fallback. */
export async function fetchAntigravityCliQuotaSummary(
  dependencies: AntigravityQuotaSummaryDependencies = {}
): Promise<NormalizedProviderUsageSnapshot | null> {
  try {
    const binary = await (dependencies.resolveBinary ?? resolveAgyCliBinary)()
    if (!binary.binaryPath) return null
    const stdout = await (dependencies.capture ?? captureOfficialQuota)(
      binary.binaryPath,
      createAgyCliEnv(dependencies.env)
    )
    if (Buffer.byteLength(stdout, 'utf8') > RESPONSE_MAX_BYTES) return null
    return parseAntigravityQuotaSummary(JSON.parse(stdout), {
      fetchedAt: new Date(dependencies.now?.() ?? Date.now()).toISOString()
    })
  } catch {
    return null
  }
}
