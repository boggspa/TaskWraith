import { CODEX_63_ASTRA_MODEL } from './codexModelCatalog'

/**
 * Codex model lifecycle policy shared by main-process launch gates and the
 * renderer's pre-IPC fallback catalog.
 *
 * Two things put a date in this table, and they are not interchangeable:
 * an actual shutdown OpenAI published, or a retirement the user approved in
 * their own session. A model merely disappearing from `model/list` is neither:
 * discovery-hidden models can remain runnable when explicitly requested, which
 * is what CODEX_EXPLICITLY_RUNNABLE_MODEL_IDS was for. Say which of the two a
 * row is, inline, so a later session does not read a product decision as a
 * vendor fact and "correct" it.
 */
export const CODEX_MODEL_RETIREMENTS: Readonly<Record<string, string>> = Object.freeze({
  // Actual Codex-family shutdowns in OpenAI's 2026-04-22 deprecation notice.
  'gpt-5-codex': '2026-07-23',
  'gpt-5.1-codex': '2026-07-23',
  'gpt-5.1-codex-max': '2026-07-23',
  'gpt-5.1-codex-mini': '2026-07-23',
  'gpt-5.2-codex': '2026-07-23',
  // Historical dates stay here after hard retirement so diagnostics can name
  // the sunset that applied.
  'gpt-5.2': '2026-06-02',
  'gpt-5.3-codex': '2026-06-02',
  // USER-APPROVED retirements, 2026-09-18 — not vendor shutdowns. OpenAI has
  // published no sunset for any of the three and all three may still answer a
  // direct request; the user retired them from TaskWraith's lineup. They were
  // the entire contents of CODEX_EXPLICITLY_RUNNABLE_MODEL_IDS, which is why
  // that set is now empty rather than deleted. Reversing this is a product
  // decision: drop the row here and re-list the id there.
  'gpt-5.4': '2026-09-18',
  'gpt-5.4-mini': '2026-09-18',
  'gpt-5.3-codex-spark': '2026-09-18'
})

/** Models already known to reject new requests, retained for history only. */
export const CODEX_RETIRED_MODEL_IDS: ReadonlySet<string> = new Set(['gpt-5.2', 'gpt-5.3-codex'])

const ISO_CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function normalizeModelId(modelId?: string | null): string {
  return String(modelId || '')
    .trim()
    .toLowerCase()
}

function validIsoCalendarDate(value: string): boolean {
  const match = ISO_CALENDAR_DATE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  )
}

function localCalendarDate(now: Date): string | null {
  if (!Number.isFinite(now.getTime())) return null
  const year = String(now.getFullYear()).padStart(4, '0')
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Date-only provider sunsets take effect at the start of that calendar day in
 * the host's local timezone. Malformed dates fail open so bad metadata cannot
 * accidentally hide a runnable model.
 */
export function hasReachedCodexRetirementDate(
  retirementDate: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!retirementDate || !validIsoCalendarDate(retirementDate)) return false
  const today = localCalendarDate(now)
  return today !== null && today >= retirementDate
}

export function codexModelRetiresAt(modelId?: string | null): string | undefined {
  return CODEX_MODEL_RETIREMENTS[normalizeModelId(modelId)]
}

/** True at every new-run and offer surface once a hard or dated sunset applies. */
export function isCodexModelRetired(modelId?: string | null, now: Date = new Date()): boolean {
  const normalized = normalizeModelId(modelId)
  if (!normalized) return false
  if (CODEX_RETIRED_MODEL_IDS.has(normalized)) return true
  return hasReachedCodexRetirementDate(CODEX_MODEL_RETIREMENTS[normalized], now)
}

/**
 * Apply the lifecycle policy to picker/catalog rows: future sunsets receive a
 * warning date, while reached and hard-retired rows disappear automatically.
 */
export function activeCodexModelRows<T extends { id: string }>(
  models: readonly T[],
  now: Date = new Date()
): Array<T & { retiresAt?: string }> {
  const active: Array<T & { retiresAt?: string }> = []
  for (const model of models) {
    if (isCodexModelRetired(model.id, now)) continue
    const retiresAt = codexModelRetiresAt(model.id)
    active.push(retiresAt ? { ...model, retiresAt } : model)
  }
  return active
}

// Desktop and Host append these during staged CLI rollout when discovery omits them.
export const CODEX_STAGED_ROLLOUT_MODEL_IDS: ReadonlySet<string> = new Set([
  // GPT-6.3 Astra rolls out across eligible accounts. A live row takes precedence.
  CODEX_63_ASTRA_MODEL.id,
  // GPT-6 Astra (launched 2026-09-03). Codex CLI 0.153.1 bundles the catalog
  // entry, but the app-server withholds the row from `model/list` entirely
  // while rollout is per-organisation — verified 2026-09-03 against 0.153.1:
  // neither `includeHidden: false` nor `true` returns it. `thread/start`
  // nonetheless ACCEPTS the id and echoes it back, which is exactly what the
  // release note promises ("configurable ... without showing it in the model
  // picker"), so the append offers a model the seat can really select. The
  // CLI's own row wins the id-dedupe the day discovery starts returning it.
  'gpt-6-astra',
  // GPT-6 Sol and Luna (Codex changelog 2026-09-22, alongside Codex CLI
  // 0.155.0). The official model pages list both ids, but neither the account
  // catalog the installed 0.153.0 fetched that day nor upstream's bundled
  // catalog at rust-v0.155.1 carries the rows, and a ChatGPT-account turn on
  // 0.153.0 was refused with "model is not supported" — the same staged
  // rollout the 5.6 trio went through. The CLI's own row wins the id-dedupe
  // the day discovery returns it.
  'gpt-6-sol',
  'gpt-6-luna',
  // GPT-6.2 Astra and Sol (2026-11-17): the official model, pricing and Codex
  // models pages list both ids and say they are available in Codex on
  // supported plans, but the account catalog Codex CLI 0.159.0 fetched that
  // day carries neither row. The CLI's own row wins the id-dedupe the day
  // discovery returns it.
  'gpt-6.2-astra',
  'gpt-6.2-sol',
  // GPT-6.1 Sol left this set on 2026-10-07: it is GA and Codex's own default
  // model, and the private-home `models_cache.json` fetched by Codex CLI
  // 0.159.0 lists it first. A turn refused with "model is not supported" now
  // means the Codex CLI TaskWraith launched is outdated, not a rollout gap.
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.6-luna'
])

// Models the Codex CLI stopped returning from `model/list` but which still
// answer a direct request, re-appended so a discovery gap cannot silently empty
// a picker row. EMPTY since 2026-09-18: its three members — gpt-5.4,
// gpt-5.4-mini and gpt-5.3-codex-spark — were retired from the lineup by the
// user, so they are now dated rows in CODEX_MODEL_RETIREMENTS instead and
// `mergeCodexLiveModelRows` filters them out of the appends anyway. The set
// stays because the discovery-gap problem it solves is real and recurring; the
// next discovery-hidden-but-runnable model belongs here.
export const CODEX_EXPLICITLY_RUNNABLE_MODEL_IDS: ReadonlySet<string> = new Set<string>()
