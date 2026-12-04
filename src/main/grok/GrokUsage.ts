import {
  GROK_PROJECTED_LONG_CONTEXT_THRESHOLD_TOKENS,
  GROK_PROJECTED_LONG_INPUT_USD_PER_MILLION,
  GROK_PROJECTED_LONG_OUTPUT_USD_PER_MILLION,
  GROK_PROJECTED_SHORT_INPUT_USD_PER_MILLION,
  GROK_PROJECTED_SHORT_OUTPUT_USD_PER_MILLION
} from '../index.constants'
import {
  estimateTokensFromChars,
  TOKEN_COUNT_CONFIDENCE_KEY,
  TOKEN_COUNT_ESTIMATED
} from '../../shared/tokenEstimate'
import { GROK_46_MODEL_ID, isGrok45ReasoningModelId, isGrok47ReasoningModelId } from '../../shared/grok45Models'
// Grok SUBSCRIPTION-LIMIT usage — distinct from token/cost usage.
//
// SuperGrok/grok.com CLI auth bills against a subscription pool (a percent +
// reset window), NOT per-token. There is NO noninteractive command for it
// (`grok inspect --json` is config-only; no `usage`/`account` subcommand), so
// the only safe source is the interactive `/usage` screen, captured via PTY.
// This module keeps the PARSER pure + fully unit-tested and isolates the
// impure PTY capture behind an injected `spawnPty` (testable for
// timeout/failure with a fake terminal). No prompt is ever sent (no model call
// / credit consumption); we never touch ~/.grok or credential files.
//
// Two generations of the /usage screen exist:
//  - legacy (≤ mid-2026): "Credits used: 1.05%" + "Resets: May 31, 16:00 PT"
//    → a MONTHLY credit pool ('subscription_credits')
//  - current: "Weekly limit: 98%" + "Next reset: July 2, 09:04 PT", with a
//    status-line form "Weekly limit left: 2%" → a WEEKLY window
//    ('weekly_limit'). "Weekly limit: N%" is the USED percent (the CLI shows
//    "left" only in the explicitly-labelled status-line form).
// Both are parsed; `usageKind` says which one was observed.

export interface GrokUsageSnapshot {
  provider: 'grok'
  source: 'grok-cli-usage' | 'grok-cli-billing-log'
  usageKind: 'subscription_credits' | 'weekly_limit'
  /** Parsed USED percent (0–100). null when only a coarse band like "<1%" is known. */
  creditsUsedPercent: number | null
  /** Raw display, preserved exactly (e.g. "1.05%", "0%", "<1%"). */
  creditsUsedDisplay: string
  /** Reset window text exactly as shown (e.g. "May 31, 16:00 PT", "July 2, 09:04 PT"). */
  resetAtText: string | null
  /** ISO timestamp when robustly parseable; null otherwise (we trust the text). */
  resetAt: string | null
  /** Monthly credit window (legacy) or 7-day weekly window when parseable. */
  limitWindowSeconds: number | null
  /** Billing-period boundaries when the CLI log exposes them. */
  periodStartAt?: string | null
  periodEndAt?: string | null
  /** Plan label when shown (e.g. "Free credits with SuperGrok"). */
  planLabel: string | null
  payAsYouGoEnabled: boolean | null
  refreshedAt: string
  /** 'observed' = captured from the live CLI; 'unavailable' = probe found nothing. */
  confidence: 'observed' | 'unavailable'
}

export const GROK_CREDIT_WINDOW_SECONDS = 30 * 24 * 60 * 60
export const GROK_WEEKLY_WINDOW_SECONDS = 7 * 24 * 60 * 60

const GROK_COMPOSER_25_FAST_INPUT_USD_PER_MILLION = 3.0
const GROK_COMPOSER_25_FAST_OUTPUT_USD_PER_MILLION = 15.0

/** Strip ANSI/VT control sequences while preserving printable text + spaces. */
export function stripGrokAnsi(input: string): string {
  return (
    input
      // OSC (operating system command) sequences, BEL- or ST-terminated.
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      // CSI sequences (colors, cursor moves, etc.).
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
      // Single-char escapes.
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b[@-Z\\-_]/g, '')
      // Carriage returns (TUI redraws) → newlines so line scans still work.
      .replace(/\r/g, '\n')
  )
}

interface ParsedPercent {
  display: string
  percent: number | null
  kind: GrokUsageSnapshot['usageKind']
}

function parsePercentDisplay(text: string): ParsedPercent | null {
  const asUsed = (
    isBand: boolean,
    raw: string,
    kind: GrokUsageSnapshot['usageKind']
  ): ParsedPercent => {
    const num = Number(raw)
    return {
      display: isBand ? `<${raw}%` : `${raw}%`,
      percent: isBand || !Number.isFinite(num) ? null : num,
      kind
    }
  }
  // "Credits used: 1.05%" / "Credits used: 0%" / "Credits used: <1%" (legacy)
  const labelled = text.match(/Credits?\s*used:?\s*(<\s*)?(\d[\d.]*)\s*%/i)
  if (labelled) return asUsed(Boolean(labelled[1]), labelled[2], 'subscription_credits')
  // Status-line form: "Weekly limit left: 2%" / "Weekly limit left: <1%" —
  // REMAINING percent; convert to used (exact arithmetic, not invented).
  const weeklyLeft = text.match(/Weekly\s*limit\s*left:?\s*(<\s*)?(\d[\d.]*)\s*%/i)
  if (weeklyLeft) {
    const num = Number(weeklyLeft[2])
    if (Boolean(weeklyLeft[1]) || !Number.isFinite(num)) {
      // "<1% left" → used is only known as a ">99%" band; never invent a number.
      return { display: `>${100 - Math.ceil(num || 1)}%`, percent: null, kind: 'weekly_limit' }
    }
    const used = Number((100 - num).toFixed(2))
    return { display: `${used}%`, percent: used, kind: 'weekly_limit' }
  }
  // "Weekly limit: 98%" / "Weekly limit used: 98%" / "Weekly limit: <1%" — USED percent.
  const weekly = text.match(/Weekly\s*limit(?:\s*used)?:?\s*(<\s*)?(\d[\d.]*)\s*%/i)
  if (weekly) return asUsed(Boolean(weekly[1]), weekly[2], 'weekly_limit')
  // Status-line form: "<1% used" / "12% used" (legacy)
  const used = text.match(/(<\s*)?(\d[\d.]*)\s*%\s*used/i)
  if (used) return asUsed(Boolean(used[1]), used[2], 'subscription_credits')
  return null
}

function parseResetText(text: string): string | null {
  // "Resets: …" (legacy) or "Next reset: …" (weekly screen). Capture the
  // window, stopping before trailing fields on the same line.
  const match = text.match(
    /(?:Next\s*reset|Resets):?\s*(.+?)\s*(?:Pay\s*as\s*you\s*go|Credits?\s*used|Weekly\s*limit|·|\||\n|$)/i
  )
  if (!match) return null
  const value = match[1].trim()
  return value || null
}

function monthIndex(name: string): number | null {
  const key = name.slice(0, 3).toLowerCase()
  const index = [
    'jan',
    'feb',
    'mar',
    'apr',
    'may',
    'jun',
    'jul',
    'aug',
    'sep',
    'oct',
    'nov',
    'dec'
  ].indexOf(key)
  return index >= 0 ? index : null
}

function nthSundayOfMonth(year: number, month: number, nth: number): number {
  let seen = 0
  for (let day = 1; day <= 31; day += 1) {
    const date = new Date(Date.UTC(year, month, day))
    if (date.getUTCMonth() !== month) break
    if (date.getUTCDay() === 0) {
      seen += 1
      if (seen === nth) return day
    }
  }
  return 1
}

function pacificUtcOffsetHours(year: number, month: number, day: number): number {
  if (month < 2 || month > 10) return -8
  if (month > 2 && month < 10) return -7
  if (month === 2) return day >= nthSundayOfMonth(year, 2, 2) ? -7 : -8
  return day < nthSundayOfMonth(year, 10, 1) ? -7 : -8
}

function parseResetAt(text: string | null, refreshedAt: string): string | null {
  if (!text) return null
  const refreshed = new Date(refreshedAt)
  if (Number.isNaN(refreshed.getTime())) return null
  const match = text.match(/^([A-Za-z]+)\s*(\d{1,2}),?\s*(\d{1,2}):(\d{2})\s*(PT|PST|PDT)$/i)
  if (!match) return null
  const month = monthIndex(match[1])
  const day = Number(match[2])
  const hour = Number(match[3])
  const minute = Number(match[4])
  if (
    month === null ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59
  ) {
    return null
  }
  const timezone = match[5].toUpperCase()
  const year = refreshed.getUTCFullYear()
  const offsetHours =
    timezone === 'PDT' ? -7 : timezone === 'PST' ? -8 : pacificUtcOffsetHours(year, month, day)
  const makeDate = (targetYear: number) =>
    new Date(Date.UTC(targetYear, month, day, hour - offsetHours, minute))
  let parsed = makeDate(year)
  if (parsed.getTime() <= refreshed.getTime() - 60 * 60 * 1000) {
    parsed = makeDate(year + 1)
  }
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function parsePlanLabel(text: string): string | null {
  if (/\b(?:the\s+)?x\s+subscription\b/i.test(text)) return 'The X Subscription'
  const sup = text.match(/((?:Free\s*credits\s*with\s*)?SuperGrok(?:\s*Heavy)?)/i)
  if (sup) return sup[1].replace(/\s+/g, ' ').trim()
  const premium = text.match(/\bX\s+Premium(?:\+|\s+Plus)?/i)
  if (premium) return premium[0]
  return null
}

function parsePayAsYouGo(text: string): boolean | null {
  const match = text.match(/Pay\s*as\s*you\s*go:?\s*(enabled|disabled|on|off)/i)
  if (!match) return null
  const value = match[1].toLowerCase()
  return value === 'enabled' || value === 'on'
}

/**
 * Parse the captured `/usage` text into a snapshot. `text` may be raw (with
 * ANSI) or pre-stripped; we strip defensively. Returns an 'unavailable'
 * snapshot when no credit signal is found.
 */
export function parseGrokUsage(
  rawText: string,
  refreshedAt: string = new Date().toISOString()
): GrokUsageSnapshot {
  const text = stripGrokAnsi(rawText || '')
  const credit = parsePercentDisplay(text)
  const resetAtText = parseResetText(text)
  const resetAt = parseResetAt(resetAtText, refreshedAt)
  const planLabel = parsePlanLabel(text)
  const payAsYouGoEnabled = parsePayAsYouGo(text)

  const usageKind = credit?.kind ?? 'subscription_credits'
  const base: GrokUsageSnapshot = {
    provider: 'grok',
    source: 'grok-cli-usage',
    usageKind,
    creditsUsedPercent: credit ? credit.percent : null,
    creditsUsedDisplay: credit ? credit.display : '',
    resetAtText,
    resetAt,
    limitWindowSeconds: resetAt
      ? usageKind === 'weekly_limit'
        ? GROK_WEEKLY_WINDOW_SECONDS
        : GROK_CREDIT_WINDOW_SECONDS
      : null,
    planLabel,
    payAsYouGoEnabled,
    refreshedAt,
    confidence: credit ? 'observed' : 'unavailable'
  }
  return base
}

// ── PTY probe (impure; injected terminal keeps it testable) ──────────────────

export interface GrokPtyLike {
  onData(listener: (data: string) => void): void
  onExit(listener: (event: { exitCode: number }) => void): void
  write(data: string): void
  kill(): void
}

export interface GrokUsageProbeDeps {
  /** Spawns `grok --no-auto-update --no-alt-screen` in a throwaway cwd. */
  spawnPty: () => GrokPtyLike
  /** Hard ceiling for the whole probe. */
  timeoutMs?: number
  /** ms to wait for the TUI before sending `/usage` (overridable for tests). */
  readyDelayMs?: number
  now?: () => string
  setTimer?: (cb: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

/**
 * Screens the TUI draws only while it runs its own sign-in, which it starts by
 * itself on launch when it holds no usable credential and follows by opening
 * the default browser. Each word is placed with a cursor move, so the words
 * arrive unspaced once ANSI is stripped. The bare "Signing in" progress label
 * is deliberately absent: a signed-in launch shows it too.
 */
const GROK_SIGN_IN_SCREEN =
  /Approve\s*in\s*your\s*browser|browser\s*shows\s*this\s*code|Waiting\s*for\s*auth\s*URL|browser\s*window\s*will\s*open\s*for\s*authentication|Waiting\s*for\s*login\s*to\s*complete|Opening\s*your\s*browser\s*to\s*sign\s*in|Open\s*this\s*URL\s*in\s*your\s*browser/i

/**
 * Capture `/usage` via PTY and parse it. Resolves as soon as a credit signal
 * is seen (early-out), or with an 'unavailable' snapshot on timeout /
 * clean-exit-without-data. Always kills the child. The command's terminating
 * carriage return is the only Enter sent; the probe never sends a later
 * activation keystroke. A TUI that shows a sign-in screen is ended at once
 * with an 'unavailable' snapshot. That cannot keep its browser shut: the CLI
 * opens it about a tenth of a second after the sign-in code arrives, usually
 * before the screen reaches the probe. Callers must not launch a CLI that
 * reports it is signed out (resolveGrokUsageProbeBinary).
 */
export function probeGrokUsage(deps: GrokUsageProbeDeps): Promise<GrokUsageSnapshot> {
  const timeoutMs = deps.timeoutMs ?? 12_000
  const readyDelayMs = deps.readyDelayMs ?? 2200
  const now = deps.now ?? (() => new Date().toISOString())
  const setTimer = deps.setTimer ?? ((cb, ms) => setTimeout(cb, ms))
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))

  return new Promise<GrokUsageSnapshot>((resolve) => {
    let settled = false
    let buffer = ''
    let partialFallbackArmed = false
    const timers: unknown[] = []
    let child: GrokPtyLike | null = null

    const finish = (snapshot: GrokUsageSnapshot): void => {
      if (settled) return
      settled = true
      for (const t of timers) clearTimer(t)
      try {
        child?.kill()
      } catch {
        // already gone
      }
      resolve(snapshot)
    }

    try {
      child = deps.spawnPty()
    } catch (error) {
      resolve(parseGrokUsage('', now()))
      void error
      return
    }

    child.onData((data) => {
      buffer += data
      // The grok TUI (≥0.2.77) BLOCKS at startup waiting for terminal-query
      // replies a real emulator would send. We are the terminal here, so
      // answer them or the /usage screen never renders and the probe times
      // out. DSR cursor-position → "row 1, col 1"; XTVERSION → an xterm id.
      if (!settled) {
        if (data.includes('\x1b[6n')) child?.write('\x1b[1;1R')
        if (data.includes('\x1b[>0q') || data.includes('\x1b[>q')) {
          child?.write('\x1bP>|xterm(370)\x1b\\')
        }
      }
      const stripped = stripGrokAnsi(buffer)
      // The CLI is running its own sign-in: end it now, so the sign-in stops
      // and `/usage` is never typed into it.
      if (GROK_SIGN_IN_SCREEN.test(stripped)) {
        finish(parseGrokUsage('', now()))
        return
      }
      // Early-out once the FULL usage screen has streamed in: a used-percent
      // line ("Credits used" / "Weekly limit:") or a reset window.
      if (
        /(?:Credits?\s*used|Weekly\s*limit(?:\s*used)?):?\s*<?\s*\d/i.test(stripped) ||
        /(?:Next\s*reset|Resets):?\s*[A-Za-z0-9]/i.test(stripped)
      ) {
        // Give one more beat for the remaining lines, then parse.
        timers.push(setTimer(() => finish(parseGrokUsage(buffer, now())), 250))
      } else if (!partialFallbackArmed && /Weekly\s*limit\s*left:?\s*<?\s*\d/i.test(stripped)) {
        // The welcome screen's status line ("Weekly limit left: 2%") shows up
        // BEFORE /usage is even sent. It is a usable reading but has no reset
        // window, so don't settle on it immediately — leave time for the
        // /usage screen (sent at readyDelay) to render, then fall back to the
        // status-line data.
        partialFallbackArmed = true
        timers.push(setTimer(() => finish(parseGrokUsage(buffer, now())), readyDelayMs + 1500))
      }
    })

    child.onExit(() => finish(parseGrokUsage(buffer, now())))

    timers.push(setTimer(() => child?.write('/usage\r'), readyDelayMs))
    timers.push(setTimer(() => finish(parseGrokUsage(buffer, now())), timeoutMs))
  })
}

export function estimateProjectedTokenUsage(
  promptText: string | undefined,
  responseText: string | undefined,
  /** Chars streamed BEYOND the visible answer (thinking + tool payloads) —
   * without them the sealed projection undercounted every lane the Working
   * indicator's live estimate now includes. */
  extraOutputChars = 0,
  /** Normalized Grok model id. Omitted callers retain the historical Composer
   * projection instead of silently inheriting the current default model's rate. */
  modelId?: string | null
): {
  input_tokens: number
  output_tokens: number
  total_tokens: number
  total_cost_usd: number
  [TOKEN_COUNT_CONFIDENCE_KEY]: typeof TOKEN_COUNT_ESTIMATED
} {
  const input_tokens = estimateTokensFromChars((promptText || '').length)
  const output_tokens = estimateTokensFromChars(
    (responseText || '').length + Math.max(0, extraOutputChars)
  )
  const normalizedModelId = String(modelId || '')
    .trim()
    .toLowerCase()
  const usesGrok46LongContextRates =
    normalizedModelId === GROK_46_MODEL_ID &&
    input_tokens >= GROK_PROJECTED_LONG_CONTEXT_THRESHOLD_TOKENS
  // The 200K long-context tier belongs to Grok 4.6 and the 4.7 pair (which
  // carries its rates forward). Retained Grok 4.5 aliases keep their flat xAI
  // rate, while Composer 2.5 Fast (and omitted or unknown legacy callers) keep
  // the pre-4.6 projected Composer rate.
  const usesGrok45Rates = isGrok45ReasoningModelId(normalizedModelId)
  const usesGrok46Rates = normalizedModelId === GROK_46_MODEL_ID
  const usesGrok47Rates = isGrok47ReasoningModelId(normalizedModelId)
  const usesGrok47LongContextRates =
    usesGrok47Rates && input_tokens >= GROK_PROJECTED_LONG_CONTEXT_THRESHOLD_TOKENS
  let inputUsdPerMillion = GROK_COMPOSER_25_FAST_INPUT_USD_PER_MILLION
  let outputUsdPerMillion = GROK_COMPOSER_25_FAST_OUTPUT_USD_PER_MILLION
  if (usesGrok45Rates || usesGrok46Rates || usesGrok47Rates) {
    inputUsdPerMillion = GROK_PROJECTED_SHORT_INPUT_USD_PER_MILLION
    outputUsdPerMillion = GROK_PROJECTED_SHORT_OUTPUT_USD_PER_MILLION
  }
  if (usesGrok46LongContextRates || usesGrok47LongContextRates) {
    inputUsdPerMillion = GROK_PROJECTED_LONG_INPUT_USD_PER_MILLION
    outputUsdPerMillion = GROK_PROJECTED_LONG_OUTPUT_USD_PER_MILLION
  }
  const total_cost_usd =
    (input_tokens / 1_000_000) * inputUsdPerMillion +
    (output_tokens / 1_000_000) * outputUsdPerMillion
  return {
    input_tokens,
    output_tokens,
    total_tokens: input_tokens + output_tokens,
    total_cost_usd,
    [TOKEN_COUNT_CONFIDENCE_KEY]: TOKEN_COUNT_ESTIMATED
  }
}
