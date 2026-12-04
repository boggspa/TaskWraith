import {
  mergeUsageWebSessionCookieHeader,
  normalizedRenderedPageText,
  normalizedScriptPayloadText,
  readSetCookieValues
} from '../providers/UsageWebSessionClient'

/** Subscription-page meters, with rendered text preferred over the Next.js payload. */

export interface MistralWebSubscriptionResult {
  planName?: string
  apiSpent?: number
  apiAllowance?: number
  vibeSpent?: number
  vibeAllowance?: number
  currency: string
  apiCurrency?: string
  periodEnd?: Date
}

const FETCH_TIMEOUT_MS = 15_000
export const MISTRAL_SUBSCRIPTION_URL = 'https://admin.mistral.ai/subscription'

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
} as const

const API_HEADING = /\b(?:included )?api usage\b/gi
const VIBE_HEADING =
  /\b(?:included vibe(?: code)? usage|vibe (?:&|and) studio(?: usage)?|vibe code usage)\b/gi
const SECTION_END =
  /\b(?:pay-as-you-go\s*(?:&\s*spending limit|(?=[€$£]))|estimated price|estimated total|current plan)/i
const CURRENCY_AMOUNT = /(€|\$|£|EUR|USD|GBP)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi

function readMeter(text: string, heading: RegExp, nextHeading: RegExp, now: Date) {
  for (const match of text.matchAll(heading)) {
    const start = match.index + match[0].length
    const block = text
      .slice(start, start + 800)
      .split(nextHeading)[0]
      .split(SECTION_END)[0]
    const amounts = [...block.matchAll(CURRENCY_AMOUNT)].filter((amount) =>
      Number.isFinite(Number(amount[2].replaceAll(',', '')))
    )
    // Prefer the bar's explicit pair over standalone tooltip amounts.
    const pairIndex = amounts.findIndex((amount, index) => {
      const next = amounts[index + 1]
      return next && /^\s+of\s+$/i.test(block.slice(amount.index + amount[0].length, next.index))
    })
    const first = amounts[Math.max(0, pairIndex)]
    if (!first) continue
    const symbol = first[1].toUpperCase()
    const second = amounts[Math.max(0, pairIndex) + 1]
    return {
      spent: Number(first[2].replaceAll(',', '')),
      allowance: second && Number(second[2].replaceAll(',', '')),
      currency: symbol === '€' ? 'EUR' : symbol === '£' ? 'GBP' : symbol === '$' ? 'USD' : symbol,
      reset: extractResetDate(block, now)
    }
  }
  return null
}

function extractResetDate(chunk: string, now: Date): Date | undefined {
  let m = chunk.match(/(?:Resets?\s+in\s+([0-9]+)\s*(?:days?|d))/i)
  if (m) {
    const d = Number(m[1])
    return new Date(now.getTime() + d * 86400 * 1000)
  }
  m = chunk.match(/(?:Resets?\s+in\s+([0-9]+)\s*(?:hours?|hrs?|h))/i)
  if (m) {
    const h = Number(m[1])
    return new Date(now.getTime() + h * 3600 * 1000)
  }
  return undefined
}

/** Pure parser half, exported for fixture tests. Null = signed out or the
 *  page no longer carries either usage section. */
export function parseMistralSubscriptionHtml(
  html: string,
  now = new Date()
): MistralWebSubscriptionResult | null {
  const unbrokenHtml = html.replace(/<!--[\s\S]*?-->/g, '')
  const text = normalizedRenderedPageText(unbrokenHtml).replace(/\s+/g, ' ')
  if (/sign in to your account/i.test(text)) return null

  const payloadText = normalizedScriptPayloadText(unbrokenHtml)
  const api =
    readMeter(text, API_HEADING, VIBE_HEADING, now) ??
    readMeter(payloadText, API_HEADING, VIBE_HEADING, now)
  const vibe =
    readMeter(text, VIBE_HEADING, API_HEADING, now) ??
    readMeter(payloadText, VIBE_HEADING, API_HEADING, now)
  if (!api && !vibe) return null

  const planPattern =
    /\bcurrent plan\s+(pro|team|enterprise|free)\b|\b(pro|team|enterprise|free)\s+active\b/i
  const planMatch = text.match(planPattern) ?? payloadText.match(planPattern)
  const currency = vibe?.currency ?? api?.currency ?? 'EUR'

  return {
    planName: planMatch?.[1] ?? planMatch?.[2],
    apiSpent: api?.spent,
    apiAllowance: api?.allowance,
    vibeSpent: vibe?.spent,
    vibeAllowance: vibe?.allowance,
    currency,
    ...(api && api.currency !== currency ? { apiCurrency: api.currency } : {}),
    periodEnd: vibe?.reset ?? api?.reset
  }
}

export async function fetchMistralWebSubscription(
  cookieHeader: string,
  now = new Date(),
  onCookieRotation?: (header: string) => void
): Promise<MistralWebSubscriptionResult | null> {
  try {
    const res = await fetch(MISTRAL_SUBSCRIPTION_URL, {
      headers: { Cookie: cookieHeader, ...BROWSER_HEADERS },
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })
    if (!res.ok) return null
    const html = await res.text()
    if (/sign in to your account/i.test(normalizedRenderedPageText(html))) return null
    if (onCookieRotation) {
      const rotated = mergeUsageWebSessionCookieHeader(
        cookieHeader,
        readSetCookieValues(res.headers),
        MISTRAL_SUBSCRIPTION_URL,
        ['mistral.ai'],
        now.getTime()
      )
      if (rotated) onCookieRotation(rotated)
    }
    return parseMistralSubscriptionHtml(html, now)
  } catch {
    return null
  }
}
