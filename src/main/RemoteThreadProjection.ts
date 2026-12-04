/**
 * 1.0.6-TV6 — RemoteThreadSnapshot projection (the iOS / Remote Console
 * contract).
 *
 * The Mac must project *bounded* transcript windows to a paired
 * iPhone/iPad, never a full chat dump (a long TaskWraith thread is many MB
 * of Ensemble rounds, tool traces, screenshots, diff cards). This pure,
 * renderer-free module is the seam the Remote Task Console (Codex's
 * R0–R12, task #198) builds against: given a thread's persisted
 * `messages` + `runs`, it returns a `RemoteThreadSnapshot` whose `rows`
 * are bounded *by construction* for every {@link RemoteProjectionMode}.
 *
 * Design contract (stable — Codex depends on it):
 *   - `threadId === appChatId` — the same id `BridgeRunEventSink`'s
 *     `extractThreadId` stamps on forwarded run events, so a snapshot
 *     and the live event stream address the same thread.
 *   - `row.id === message.id` — the persisted desktop message id, so a
 *     remote deep-link / "jump to row" resolves to the exact desktop
 *     row (the desktop side brings it in-window via TV4 `scrollToRow`).
 *   - Bounded: `latestN` caps to `n` rows; `latestViewportN` caps to `n`
 *     transcript display units (and may include multiple rows from one
 *     tool/thinking viewport); `aroundRow` caps to `2·radius+1`, `beforeRow`
 *     to `n`, `attention` to `maxAttentionRows`, `summaryOnly` to 0 rows.
 *   - Additive: this never replaces raw-event forwarding; the bridge
 *     emits a snapshot alongside the existing per-pair event fan-out.
 *
 * It is deliberately a sibling of `BridgeRunEventSink.ts` and imports
 * only `store/types`, so it stays unit-testable with no Electron / DOM
 * surface and no coupling to the renderer's `TranscriptVirtualWindow`.
 * The row-kind mapping mirrors that renderer module's classification so
 * a row's identity is consistent across desktop and remote.
 */

import type {
  BlackboardCategory,
  BlackboardEntry,
  BlackboardScope,
  ChatMessage,
  ChatRun,
  DiffFileStatus,
  DiffFileSummary,
  PooledAgentIdentitySnapshot,
  ProviderId,
  TranscriptMediaFormat,
  TranscriptMediaKind,
  TranscriptMediaSource,
  TranscriptMediaStatus,
  TranscriptMediaThumbnail,
  ToolActivity
} from './store/types'
import { isBlackboardEntryExpired } from './blackboard/Blackboard'
import { sanitizeBlackboardMediaRefs } from './blackboard/BlackboardMedia'
import {
  createToolResultMediaRefs,
  extractMcpImageBlocksFromRawResult
} from './services/TranscriptMediaService'
import { isRetiredExternalChannelInboundMessage } from './LegacyExternalChannelHistory'
import {
  EXTERNAL_SEAT_TURN_KIND,
  HUMAN_COLLABORATOR_COMMENT_KIND
} from './collaboration/HumanCollaboratorMessages'
import {
  groupFanoutLaneMessages,
  isEnsembleFanoutResultMessage,
  readEnsembleFanoutTranscriptParts,
  type EnsembleFanoutTranscriptPart
} from '../shared/fanoutLaneGrouping'
import { isTeamRoundId } from '../shared/ensembleRoundLifecycle'
import { isTeamDispatchNotice } from '../shared/ensembleTranscriptNoise'
import {
  matchOllamaBrand,
  resolveHealthEntryPresentation
} from '../shared/ollamaBrandTable'
import { resolveTaskWraithProviderPresentation } from '../shared/taskWraithProviderPresentation'
import { TASKWRAITH_CLOSEOUT_KIND } from '../shared/taskWraithCloseout'
import { isEnsembleParticipantAuthoredMessage } from '../shared/ensembleParticipantMessage'
import { isContinuationHopsChangePayload } from '../shared/continuationHopsChange'
import { isExecutionPlanChangePayload } from '../shared/executionPlanChange'
import { isMcpTransportWrapperActivity } from '../shared/toolInvocationPresentation'
import { isAutoApprovalsChangePayload } from '../shared/autoApprovalsChange'
import { isBlackboardChangePayload } from '../shared/blackboardChange'
import {
  usageCacheCreationInputTokens,
  usageCacheReadInputTokens,
  usageInputIncludesCache
} from '../shared/usageAccounting'
import {
  extractRemoteToolFilePath,
  extractRemoteToolUrls,
  projectRemoteToolDetail
} from './RemoteToolTargetProjection'

export type RemoteDisplayCurrency = 'USD' | 'GBP' | 'EUR'

export interface RemoteCostDisplayOptions {
  currency?: RemoteDisplayCurrency
  overestimatePercent?: number
  fxRatesPerUsd?: Partial<Record<RemoteDisplayCurrency, number>>
  /** ProviderRateService snapshot or already-unwrapped rate table map. */
  providerRates?: unknown
}

/** Bounded preview size for routine iOS snapshot pushes — large enough
 * for most turns on a phone screen without blowing the relay frame budget. */
export const REMOTE_IOS_PREVIEW_MAX = 2400
/** Upper bound when the phone explicitly expands a clipped row. */
export const REMOTE_IOS_ROW_EXPAND_MAX = 32000
/** Routine thinking trace cap. The expand-row path lifts this to the row ceiling. */
export const REMOTE_IOS_THINKING_MAX = 4000
/** Per-run summaries carried for mobile completion cards. Needs to cover a
 * full 20-seat ensemble round plus nearby runs without making snapshots
 * unbounded. */
export const REMOTE_RUN_SUMMARY_MAX = 48
/** Keep individual thread-snapshot payloads well below the relay's 1 MB
 * WebSocket frame cap once JSON-RPC/envelope overhead is added. */
export const REMOTE_THREAD_SNAPSHOT_WIRE_MAX_BYTES = 600_000

const PROVIDER_LABELS: Record<ProviderId, string> = {
  gemini: 'Gemini',
  codex: 'Codex',
  claude: 'Claude',
  kimi: 'Kimi',
  grok: 'Grok',
  cursor: 'Cursor',
  ollama: 'Ollama',
  antigravity: 'Antigravity',
  pi: 'Pi',
  mistral: 'Mistral',
  muse: 'Muse',
  devin: 'Devin'
}

const FALLBACK_FX_RATES_PER_USD: Record<RemoteDisplayCurrency, number> = {
  USD: 1,
  GBP: 0.79,
  EUR: 0.92
}

const COST_FLOORS: Record<RemoteDisplayCurrency, { threshold: number; label: string }> = {
  USD: { threshold: 0.01, label: '<$0.01' },
  GBP: { threshold: 0.01, label: '<£0.01' },
  EUR: { threshold: 0.01, label: '<€0.01' }
}

interface RemoteModelRate {
  modelId: string
  inputUsdPerMillion: number
  outputUsdPerMillion: number
  cachedInputUsdPerMillion?: number
  longContextThresholdTokens?: number
  longContextInputUsdPerMillion?: number
  longContextOutputUsdPerMillion?: number
  longContextCachedInputUsdPerMillion?: number
}

type RemoteProviderRates = Partial<Record<ProviderId, RemoteModelRate[]>>

interface RemoteUsageCounts {
  inputTokens: number
  billableInputTokens: number
  outputTokens: number
  totalTokens: number
  cacheReadInputTokens: number
  cacheCreationInputTokens: number
}

const isFiniteNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

const DEFAULT_RATE_MODEL_BY_PROVIDER: Partial<Record<ProviderId, string>> = {
  codex: 'gpt-6.1-sol',
  claude: 'claude-opus-5-5',
  gemini: 'gemini-3.1-flash-lite',
  kimi: 'kimi-k2.7-code',
  grok: 'grok-4.6',
  cursor: 'composer-2.5-fast',
  ollama: 'qwen3:4b-instruct'
}

const DEFAULT_MODEL_SENTINELS = new Set(['', 'default', 'cli-default', 'custom', 'best'])
const CODEX_DEFAULT_SENTINELS = new Set(['auto', 'pro', 'flash', 'flash-lite'])

function canonicalRateModelId(
  provider: ProviderId | undefined,
  model: string | undefined
): string {
  const trimmed = (model || '').trim()
  const key = trimmed.toLowerCase()
  const fallback = provider ? DEFAULT_RATE_MODEL_BY_PROVIDER[provider] : undefined
  if (!provider || !fallback) return trimmed
  if (DEFAULT_MODEL_SENTINELS.has(key)) return fallback
  if (provider === 'codex' && CODEX_DEFAULT_SENTINELS.has(key)) return fallback
  if (provider === 'gemini' && key === 'flash-lite') return fallback
  if (provider === 'grok' && (key === 'grok-build' || key === 'grok-build-0.1')) return fallback
  if (
    provider === 'cursor' &&
    (key === 'grok-4.6-fast' || /^cursor-grok-4\.6-(?:low|medium|high|xhigh)-fast$/.test(key))
  ) {
    return 'grok-4.6-fast'
  }
  if (
    provider === 'cursor' &&
    (key === 'grok-4.6' ||
      key === 'cursor-grok-4.6' ||
      /^cursor-grok-4\.6-(?:low|medium|high|xhigh)$/.test(key))
  ) {
    return 'grok-4.6'
  }
  if (
    provider === 'cursor' &&
    (key === 'cursor-grok-4.5' || key.startsWith('grok-4.5-fast-') || key.startsWith('grok-4.5-'))
  ) {
    return 'grok-4.5'
  }
  return trimmed
}

function numberFromStats(source: Record<string, unknown>, key: string): number {
  const value = source[key]
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.trunc(value)
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0
  }
  return 0
}

function firstNumberFromStats(source: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const value = numberFromStats(source, key)
    if (value > 0) return value
  }
  return 0
}

function normalizeRemoteProviderRates(raw: unknown): RemoteProviderRates {
  if (!raw || typeof raw !== 'object') return {}
  const envelope = raw as Record<string, unknown>
  const tables =
    envelope.baseline && typeof envelope.baseline === 'object'
      ? (envelope.baseline as Record<string, unknown>)
      : envelope
  const out: RemoteProviderRates = {}
  for (const [provider, table] of Object.entries(tables)) {
    const models = Array.isArray(table)
      ? table
      : table && typeof table === 'object'
        ? (table as Record<string, unknown>).models
        : undefined
    if (!Array.isArray(models)) continue
    const entries: RemoteModelRate[] = []
    for (const model of models) {
      if (!model || typeof model !== 'object') continue
      const m = model as Record<string, unknown>
      if (
        typeof m.modelId === 'string' &&
        isFiniteNonNegative(m.inputUsdPerMillion) &&
        isFiniteNonNegative(m.outputUsdPerMillion)
      ) {
        const entry: RemoteModelRate = {
          modelId: m.modelId,
          inputUsdPerMillion: m.inputUsdPerMillion,
          outputUsdPerMillion: m.outputUsdPerMillion
        }
        if (
          isFiniteNonNegative(m.cachedInputUsdPerMillion) &&
          m.cachedInputUsdPerMillion < m.inputUsdPerMillion
        ) {
          entry.cachedInputUsdPerMillion = m.cachedInputUsdPerMillion
        }
        if (
          isFiniteNonNegative(m.longContextThresholdTokens) &&
          m.longContextThresholdTokens > 0 &&
          isFiniteNonNegative(m.longContextInputUsdPerMillion) &&
          isFiniteNonNegative(m.longContextOutputUsdPerMillion) &&
          isFiniteNonNegative(m.longContextCachedInputUsdPerMillion) &&
          m.longContextCachedInputUsdPerMillion < m.longContextInputUsdPerMillion
        ) {
          entry.longContextThresholdTokens = m.longContextThresholdTokens
          entry.longContextInputUsdPerMillion = m.longContextInputUsdPerMillion
          entry.longContextOutputUsdPerMillion = m.longContextOutputUsdPerMillion
          entry.longContextCachedInputUsdPerMillion = m.longContextCachedInputUsdPerMillion
        }
        entries.push(entry)
      }
    }
    if (entries.length > 0) out[provider as ProviderId] = entries
  }
  return out
}

function resolveRemoteModelRate(
  rates: RemoteProviderRates,
  provider: ProviderId | undefined,
  model: string | undefined
): RemoteModelRate | null {
  if (!provider) return null
  const table = rates[provider]
  if (!table || table.length === 0) return null
  const wanted = canonicalRateModelId(provider, model).toLowerCase()
  if (wanted) {
    const exact = table.find((entry) => entry.modelId.toLowerCase() === wanted)
    if (exact) return exact
    const prefix = table.find((entry) => {
      const id = entry.modelId.toLowerCase()
      return wanted.startsWith(id) || id.startsWith(wanted)
    })
    if (prefix) return prefix
  }
  return table[0]
}

function clampOverestimate(percent: number | undefined): number {
  if (!Number.isFinite(percent ?? 0)) return 0
  return Math.max(0, Math.min(25, percent ?? 0))
}

function normaliseCurrency(currency: RemoteCostDisplayOptions['currency']): RemoteDisplayCurrency {
  return currency === 'GBP' || currency === 'EUR' ? currency : 'USD'
}

function formatRemoteCost(usd: number, display?: RemoteCostDisplayOptions): string {
  if (!Number.isFinite(usd) || usd <= 0) return ''
  const currency = normaliseCurrency(display?.currency)
  const bias = clampOverestimate(display?.overestimatePercent)
  const biasedUsd = bias > 0 ? usd * (1 + bias / 100) : usd
  const configuredRate = display?.fxRatesPerUsd?.[currency]
  const rate =
    typeof configuredRate === 'number' && Number.isFinite(configuredRate) && configuredRate > 0
      ? configuredRate
      : FALLBACK_FX_RATES_PER_USD[currency]
  const converted = biasedUsd * rate
  const floor = COST_FLOORS[currency]
  if (converted < floor.threshold) return floor.label
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(converted)
  } catch {
    const symbol = currency === 'USD' ? '$' : currency === 'GBP' ? '£' : '€'
    return `${symbol}${converted.toFixed(2)}`
  }
}

function extractRemoteUsageCounts(stats: Record<string, unknown>): RemoteUsageCounts {
  const inputBase = firstNumberFromStats(stats, [
    'input_tokens',
    'inputTokens',
    'prompt_tokens',
    'promptTokens',
    'input',
    'prompt'
  ])
  const inputAlreadyIncludesCache = usageInputIncludesCache(stats)
  const cacheReadInputTokens = usageCacheReadInputTokens(stats)
  const cacheCreationInputTokens = usageCacheCreationInputTokens(stats)
  const audioInputTokens = firstNumberFromStats(stats, ['input_audio_tokens', 'inputAudioTokens'])
  const outputTokens =
    firstNumberFromStats(stats, [
      'output_tokens',
      'outputTokens',
      'completion_tokens',
      'completionTokens',
      'output'
    ]) + firstNumberFromStats(stats, ['output_audio_tokens', 'outputAudioTokens'])
  const inputTokens = inputAlreadyIncludesCache
    ? inputBase
    : inputBase + cacheReadInputTokens + cacheCreationInputTokens + audioInputTokens
  const billableInputTokens = inputAlreadyIncludesCache
    ? Math.max(0, inputBase - cacheReadInputTokens - cacheCreationInputTokens)
    : inputBase + audioInputTokens
  const explicitTotal = firstNumberFromStats(stats, [
    'total_tokens',
    'totalTokens',
    'all_tokens',
    'total',
    'tokens'
  ])
  const totalTokens = explicitTotal > 0 ? explicitTotal : inputTokens + outputTokens

  return {
    inputTokens,
    billableInputTokens,
    outputTokens,
    totalTokens,
    cacheReadInputTokens,
    cacheCreationInputTokens
  }
}

function estimateRemoteRunCostUsd(
  costDisplay: RemoteCostDisplayOptions | undefined,
  provider: ProviderId | undefined,
  model: string | undefined,
  usage: RemoteUsageCounts
): number {
  const rates = normalizeRemoteProviderRates(costDisplay?.providerRates)
  const rate = resolveRemoteModelRate(rates, provider, model)
  if (!rate) return 0
  const promptTokens =
    usage.billableInputTokens + usage.cacheReadInputTokens + usage.cacheCreationInputTokens
  const useLongContextTier =
    typeof rate.longContextThresholdTokens === 'number' &&
    promptTokens >= rate.longContextThresholdTokens &&
    typeof rate.longContextInputUsdPerMillion === 'number' &&
    typeof rate.longContextOutputUsdPerMillion === 'number' &&
    typeof rate.longContextCachedInputUsdPerMillion === 'number'
  const inputRate = useLongContextTier
    ? rate.longContextInputUsdPerMillion!
    : rate.inputUsdPerMillion
  const outputRate = useLongContextTier
    ? rate.longContextOutputUsdPerMillion!
    : rate.outputUsdPerMillion
  const cachedInputRate = useLongContextTier
    ? rate.longContextCachedInputUsdPerMillion!
    : (rate.cachedInputUsdPerMillion ?? rate.inputUsdPerMillion)
  const usd =
    (usage.billableInputTokens / 1_000_000) * inputRate +
    (usage.cacheReadInputTokens / 1_000_000) * cachedInputRate +
    (usage.cacheCreationInputTokens / 1_000_000) * inputRate +
    (usage.outputTokens / 1_000_000) * outputRate
  return Number.isFinite(usd) && usd > 0 ? usd : 0
}

function shortModelLabel(model: string): string {
  const trimmed = model.trim()
  if (!trimmed) return ''
  if (trimmed.length <= 28) return trimmed
  const slash = trimmed.lastIndexOf('/')
  if (slash >= 0 && slash < trimmed.length - 1) {
    const tail = trimmed.slice(slash + 1).trim()
    if (tail.length > 0 && tail.length <= 28) return tail
  }
  return `${trimmed.slice(0, 25).trimEnd()}…`
}

/** Solo-chat speaker label — mirrors the desktop assistant header:
 * `Provider` or `Provider · Model` when the run/message carries one. */
export function soloSpeakerForMessage(
  chatProvider: ProviderId | undefined,
  runs: ChatRun[] | undefined
): (message: ChatMessage) => string | undefined {
  const runById = new Map(
    (Array.isArray(runs) ? runs : [])
      .filter((run) => run && typeof run.runId === 'string')
      .map((run) => [run.runId, run] as const)
  )
  return (message) => {
    if (message.role !== 'assistant' && message.role !== 'tool') return undefined
    if (message.metadata?.ensembleProvider) return undefined
    const run = typeof message.runId === 'string' ? runById.get(message.runId) : undefined
    const metadata = message.metadata as Record<string, unknown> | undefined
    const provider =
      (typeof metadata?.assistantProvider === 'string' ? metadata.assistantProvider : undefined) ??
      (typeof metadata?.provider === 'string' ? metadata.provider : undefined) ??
      run?.provider ??
      chatProvider
    if (!provider) return undefined
    const model =
      (typeof metadata?.providerModel === 'string'
        ? metadata.providerModel
        : undefined) ||
      (typeof message.metadata?.ensembleModel === 'string'
        ? message.metadata.ensembleModel
        : undefined) ||
      run?.actualModel ||
      run?.requestedModel
    const modelLabel =
      typeof metadata?.providerModelLabel === 'string' ? metadata.providerModelLabel : undefined
    const presentation = resolveTaskWraithProviderPresentation(provider, model, modelLabel)
    if (presentation.modelLabel) {
      const short = shortModelLabel(presentation.modelLabel)
      return short ? `${presentation.displayProvider} · ${short}` : presentation.displayProvider
    }
    return presentation.displayProvider
  }
}

export function remoteSpeakerForMessage(
  chat: {
    provider?: ProviderId
    ensemble?: { enabled?: boolean; participants?: unknown }
    runs?: ChatRun[]
  },
  ensembleSpeaker?: (message: ChatMessage) => string | undefined
): (message: ChatMessage) => string | undefined {
  if (chat.ensemble?.enabled && ensembleSpeaker) return ensembleSpeaker
  return soloSpeakerForMessage(chat.provider, chat.runs)
}

export type RemoteProjectionMode =
  | { kind: 'latestN'; n: number }
  | { kind: 'latestViewportN'; n: number }
  | { kind: 'beforeRow'; rowId: string; n: number }
  | { kind: 'aroundRow'; rowId: string; radius: number }
  | { kind: 'attention' }
  | { kind: 'summaryOnly' }

export type RemoteThreadRowKind =
  | 'user'
  | 'assistant'
  | 'tool'
  | 'runBoundary'
  | 'system'
  | 'error'
  | 'attention'
  | 'summary'

export type RemoteAttentionKind = 'planChoice' | 'agentQuestion' | 'approval'

export interface RemoteToolEntry {
  /** Raw tool identifier for remote icon-family parity. `name` stays the
   * human-facing display label. */
  toolName?: string
  name: string
  category: 'task' | 'read' | 'write' | 'search' | 'shell' | 'unknown'
  status: 'running' | 'success' | 'error'
  file?: string
  urls?: string[]
  additions?: number
  deletions?: number
  detail?: string
  detailTruncated?: boolean
}

export interface RemoteThinkingTrace {
  title: string
  preview: string
  truncated: boolean
  toolName?: string
  status?: 'running' | 'success' | 'error'
}

export interface RemoteParticipantHealthEntry {
  participantId: string
  provider: ProviderId
  /** Model id — lets the phone spoof the Ollama display brand (Qwen →
   * Alibaba) on the health chip, matching the desktop. */
  model?: string
  /** Frozen provider/brand label stamped when the round health card was written. */
  displayProviderLabel?: string
  /** Frozen hue class stamped when the round health card was written. */
  displayHueClass?: string
  role: string
  status: 'ok' | 'unreachable'
  reason?: string
  underlyingCode?: string
}

export interface RemoteParticipantHealthSummary {
  okCount: number
  totalCount: number
  entries: RemoteParticipantHealthEntry[]
}

/** Peer thread-message INBOX summary. It intentionally remains counts/names-only;
 * delivered bodies travel separately as trust-aware transcript rows. */
export interface RemoteThreadMessageInboxSummary {
  pendingCount: number
  hasWakeRequest: boolean
  /** Display titles of the sending threads, capped. */
  senders: string[]
  oldestPendingAt?: number
}

/** Structured containment metadata for a delivered peer thread message. The
 * body remains in the row preview, while this summary prevents clients from
 * laundering the untrusted prose through their generic tool/markdown path. */
export interface RemoteThreadMessageSummary {
  threadMessageId?: string
  fromChatId?: string
  fromChatTitle?: string
  origin: 'user' | 'agent'
  requestedDelivery: 'queue' | 'wake'
  trust: 'untrusted-thread-message'
  truncated?: boolean
}

/** Structured authority framing for Human People contributions. Queued comments
 * may offer an explicit host-owned draft action; delivered seat turns never do. */
export interface RemotePeopleContributionSummary {
  collaboratorDisplayName?: string
  delivery: 'queuedComment' | 'deliveredExternalSeat'
  intent: 'comment' | 'requestHostAction'
  sourceTrust: 'external_untrusted'
  outOfPosition?: boolean
  insertedAsDraft?: boolean
}

export interface RemoteSubThreadReturnSummary {
  subThreadId?: string
  provider?: ProviderId
  title?: string
  /** 'sideChat' when the returned child was a side-chat — the card then says
   * "Side-chat" instead of "Sub-thread". Absent (older Macs / sub-threads)
   * reads as sub-thread, the desktop's own default. */
  linkedChildRelation?: string
}

/** Structured TaskWraith sub-thread invocation metadata. Lifecycle is resolved
 * on the phone from the linked child task card; resultReturned is indexed
 * across sibling transcript rows so a completed return is not mistaken for an
 * ordinary terminal child run. */
export interface RemoteSubThreadDelegationSummary {
  subThreadId?: string
  parentProvider?: ProviderId
  targetProvider?: ProviderId
  title?: string
  promptPreview?: string
  returnResultToParent?: boolean
  resultReturned?: boolean
}

/** Structured identity for a mirrored guest-participant reply — lets remote
 * clients render the reply as a provider-tinted "Provider / Guest" bubble with
 * a model badge, matching the desktop guest-reply card. */
export interface RemoteGuestReplySummary {
  provider?: ProviderId
  role?: string
  model?: string
  guestChatId?: string
}

/** Structured Codex-style proposed-plan card — the desktop ProposedPlanCard's
 * persisted state (`metadata.proposedPlan`) projected for remote clients so the
 * phone renders the same inline collapsible plan card and can round-trip the
 * decision. The body is bounded INDEPENDENTLY of the row `preview` (which is the
 * already-block-stripped content) so a multi-paragraph plan isn't clipped to the
 * one-screen preview cap; `bodyTruncated` lets a client flag an over-long plan
 * rather than have the user approve a plan they can't fully read. */
export interface RemoteProposedPlan {
  title: string
  bodyPreview: string
  status: 'pending' | 'approved' | 'dismissed'
  artifactPath?: string
  bodyTruncated?: boolean
}

/**
 * Structured authoritative seat change — `metadata.seatChange` projected so a
 * remote client renders the same seat strip the desktop transcript row does
 * (provider, model, reasoning, permission tier, grants, #N role), with the same
 * before → after motion. The row stays kind 'system' and keeps its plain
 * sentence in `preview`, so a client without the strip is exactly as informed
 * as it was before this field existed.
 *
 * Field names mirror `SeatChangeSeatState` / `SeatChangePayload` in
 * `src/shared/seatChange.ts` 1:1 — the same shape the close-out link carries —
 * so one value type on the client decodes both surfaces.
 */
export interface RemoteSeatChangeSeat {
  provider: string
  model: string
  role?: string
  /** 1-based roster position, rendered as the "#N" prefix on the role. */
  seatNumber?: number
  reasoningEffort?: string
  /** Kimi's thinking toggle — a separate input from `reasoningEffort` that
   * produces the same chip suffix. */
  thinkingEnabled?: boolean
  permissionPresetId?: string
  /** Chat-level workspace grant count at emit time. */
  grantsCount?: number
  /** Stage identity (scout / worker / reviewer / background) — the glyph
   * beside the role name. Plain string on the wire: the seat is a RECORD, so
   * a stage a newer Mac invents still projects and the client degrades to no
   * glyph rather than failing the row. */
  stageRole?: string
  /** Chat-level authority at emit time (boss / captain). Outranks `stageRole`
   * for the glyph — a Boss who is also a Scout reads as the Boss. */
  authority?: string
}

export interface RemoteSeatChange {
  participantId: string
  /** Human seat label at emit time (role or provider). */
  label: string
  before: RemoteSeatChangeSeat
  after: RemoteSeatChangeSeat
  /** ISO timestamp of the LATEST coalesced adjustment. */
  appliedAt: string
  /** The seat's goal/brief text moved in this change. The flag says a brief
   * moved; it deliberately does not carry the text (paragraphs against the
   * row's one line). Without it a brief-only change projects two identical
   * sides — a strip saying a change happened without saying what. */
  briefUpdated?: true
  /** Final round-participation state when this row includes an enabled-state
   * toggle. Absent for every other seat change. */
  enabledChangedTo?: boolean
}

/** One seat of a roster-created stack — the change-seat shape plus its
 * durable participant id, flat, mirroring `SeatRosterSeat`. */
export interface RemoteSeatRosterSeat extends RemoteSeatChangeSeat {
  participantId?: string
}

/** Roster-created stack (desktop SeatRosterStack parity): every seat the
 * roster now has, in roster order — order IS the #N. Distinct from
 * `RemoteSeatChange`, which describes one seat moving; this row describes a
 * roster coming into being mid-round. */
export interface RemoteSeatRoster {
  /** Human summary used as the row's heading ("Ensemble roster applied — N
   * seats"). Carries the TRUE count even when `seats` was bounded. */
  label: string
  seats: RemoteSeatRosterSeat[]
  /** ISO timestamp of the LATEST fold into this row. */
  appliedAt: string
}

/** User-added participant mid-round (desktop SeatParticipantAddedRow parity):
 * a single seat with no before side, rendered as a first-class strip. Same
 * carrier and degradation story as `seatChange`; mutually exclusive by payload
 * shape. */
export interface RemoteSeatParticipantAdded {
  participantId: string
  /** Human seat label at emit time (role or provider). */
  label: string
  seat: RemoteSeatChangeSeat
  /** ISO timestamp of the LATEST coalesced adjustment. */
  appliedAt: string
}

/** Seat attribution on a close-out Participants / Commits row (same seat strip). */
export interface RemoteCloseoutSeatLink {
  participantId: string
  before: RemoteSeatChangeSeat
  after: RemoteSeatChangeSeat
}

/**
 * Structured Participants table for the iOS Task-complete epic stack.
 * Tombstoned on the close-out message; mirrors desktop closeoutParticipantTable.
 */
export interface RemoteCloseoutParticipantTable {
  rows: Array<{
    participantId: string
    seatText: string
    workLabel: string
    status: string
    seatLink?: RemoteCloseoutSeatLink
  }>
  totalWorkLabel: string
}

/** Structured Commits rows for the iOS Task-complete epic stack. */
export interface RemoteCloseoutCommitFile {
  path: string
  additions?: number
  deletions?: number
  hunks?: string
}

export interface RemoteCloseoutCommit {
  hash: string
  subject?: string
  stats?: string
  participantId?: string
  seatLink?: RemoteCloseoutSeatLink
  files?: RemoteCloseoutCommitFile[]
}

/** Slim File Changes rows for the iOS Task-complete epic stack (no diffText). */
export interface RemoteCloseoutFileChange {
  path: string
  status: string
  additions?: number
  deletions?: number
  owners?: Array<{
    provider?: string
    participantId?: string
    role?: string
    order?: number
  }>
}

/** One close-out Sub-threads row (desktop `closeoutSubagentDelegations`).
 * `status` is a plain string — a value a newer Mac invents degrades to the
 * neutral glyph on the phone rather than failing the decode. */
export interface RemoteCloseoutSubThread {
  subThreadId: string
  identitySeed?: string
  title?: string
  provider?: string
  parentProvider?: string
  status?: string
}

/** Cap matches desktop CLOSEOUT_COMMIT_TABLE_LIMIT. */
const REMOTE_CLOSEOUT_COMMIT_LIMIT = 8

/** Sub-threads rows per close-out; the desktop caps its display the same way. */
const REMOTE_CLOSEOUT_SUBTHREAD_LIMIT = 24

/** Cap matches desktop CLOSEOUT_FILE_CHANGES_LIMIT. */
const REMOTE_CLOSEOUT_FILE_CHANGES_LIMIT = 40

/** Structured `ask_user_question` prompt — the desktop AgentQuestionCard's data,
 * projected so the phone can render the question INLINE in the transcript
 * (anchored to its asking system message) instead of only in the top attention
 * banner. `promptId` === the registry questionId, so the inline card resolves the
 * SAME parked tool the banner does (the answer round-trip is unchanged — this
 * only moves the render home). The asking row also still carries `attention`
 * (kind 'agentQuestion') so older clients keep their banner. */
export interface RemoteAgentQuestion {
  promptId: string
  question: string
  options?: string[]
  context?: string
  /**
   * SETTLED state, so the phone can render the same tombstone the desktop does
   * once the question is over: the question, its options with the chosen one
   * ticked, and the outcome.
   *
   * Resolved MAC-SIDE rather than paired on the phone, because `buildRow` sees
   * one message at a time and the answer lives on a SEPARATE reply row — and
   * the wire has no `agentQuestionReply` row kind for the phone to pair on.
   * `outcome` is a plain string, never an enum, so a value a newer Mac invents
   * degrades instead of failing to decode.
   */
  answer?: string
  isCustomAnswer?: boolean
  /** Row id of the user-reply this card now reports, so the phone can stop
   *  rendering the answer twice. Named explicitly rather than matched on text —
   *  a user could legitimately send the same words again. */
  replyRowId?: string
  /**
   * `answered` | `unanswered`. Deliberately NOT `pending`/`skipped`: from the
   * transcript alone the Mac cannot tell an open question from a dismissed or
   * timed-out one — neither appends a message. The PHONE makes that call, since
   * its parked-tool registry knows whether the question is still live.
   *
   * Absent on older Macs; a value a newer one invents must degrade rather than
   * fail to decode, which is why this is a string and not an enum.
   */
  outcome?: string
  /**
   * The seat that asked, resolved MAC-SIDE from the RUN behind the marker —
   * both writers know only the provider, and (desktop measurement, 2026-08-06)
   * no marker carries a seat in its own metadata. Absent for solo/chat-level
   * turns and unresolvable runs; the phone then shows no asker at all, the
   * desktop card's own contract. Never carries `authority`: a run records no
   * boss/captain field, and an unknown is not a default.
   */
  seat?: RemoteSeatChangeSeat
}

/** Answer + custom flag, keyed by the ASKING message id. Built once per
 *  projection because a row builder cannot see its siblings. */
export type RemoteAgentQuestionAnswers = ReadonlyMap<
  string,
  { answer: string; isCustomAnswer: boolean; replyRowId: string }
>

/**
 * Index `agentQuestionReply` rows by the marker they answered.
 *
 * Mirrors `indexAgentQuestionReplies` in the renderer's agentQuestionTombstone
 * lib — the two must agree or the phone and the desktop disagree about whether
 * a question was answered. Keys on `respondedToMessageId` with the
 * `agent-question-<id>` shape as a fallback, since older replies carry only
 * `questionId`.
 */
export function indexRemoteAgentQuestionAnswers(
  messages: readonly ChatMessage[]
): RemoteAgentQuestionAnswers {
  const byMarker = new Map<
    string,
    { answer: string; isCustomAnswer: boolean; replyRowId: string }
  >()
  for (const message of messages) {
    const metadata = message.metadata as Record<string, unknown> | undefined
    if (metadata?.kind !== 'agentQuestionReply') continue
    const answer = stringField(message.content, 600)
    if (!answer) continue
    const entry = {
      answer,
      isCustomAnswer: metadata.isCustomAnswer === true,
      replyRowId: message.id
    }
    const marker =
      typeof metadata.respondedToMessageId === 'string'
        ? metadata.respondedToMessageId.trim()
        : ''
    if (marker) byMarker.set(marker, entry)
    const questionId = typeof metadata.questionId === 'string' ? metadata.questionId.trim() : ''
    if (questionId) byMarker.set(`agent-question-${questionId}`, entry)
  }
  return byMarker
}

/** One block of a fan-out lane's output, in production order — the wire form
 * of a desktop `ensembleFanoutTranscriptPart`, bounded for transport. A
 * 'content' part carries a sanitized prose block; a 'tools' part carries the
 * block's activity count/status plus capped per-tool entries (same
 * `RemoteToolEntry` shape the flat row `toolSummary` uses, so clients render
 * both through one tool idiom). A tools part whose entry budget ran out ships
 * count-only — the interleave SHAPE always survives even when detail cannot. */
export interface RemoteFanoutTranscriptPart {
  id: string
  kind: 'content' | 'tools'
  /** kind 'content': bounded prose block. */
  preview?: string
  truncated?: boolean
  /** kind 'tools': block's true activity count (kept even when `tools` is capped). */
  activityCount?: number
  status?: 'running' | 'success' | 'error' | 'mixed'
  tools?: RemoteToolEntry[]
}

/** Structured identity for an ensemble FAN-OUT lane result — the desktop
 * EnsembleFanoutResultCard's header data plus the lane's interleaved output,
 * projected so the phone renders the same distinct lane card (glyph, lane
 * label, provider badge, role, model, order) with the lane's prose and tool
 * blocks NESTED inside it in production order, instead of folding the lane
 * into an ordinary assistant bubble.
 *
 * `parts` is the bounded wire form of the desktop card's interleave. The flat
 * fallback still ships beside it (prose on the row `preview`, tools on
 * `toolSummary`) so older clients — and byte-pressure degraded snapshots,
 * which strip `parts` first — keep today's flattened-but-complete rendering.
 * `partCount` carries the full interleave depth; when it exceeds
 * `parts.length` the client should say earlier parts were elided (desktop
 * collapsed cards do the same), and when `parts` is absent entirely it lets
 * the card say the lane was flattened rather than silently reorder it.
 *
 * No `displayHueClass`: unlike the participant-health card (whose hue is frozen
 * at stamp time), the desktop card resolves its accent LIVE from (provider,
 * model) via `resolveProviderHueClass`, and iOS has the same resolver — so
 * shipping the pair and resolving on the phone is exact parity, not a guess. */
export interface RemoteEnsembleFanoutResult {
  laneId?: string
  /**
   * The seat that produced this lane. Lets a client join the card to
   * `RemoteEnsembleState.workingParticipantIds` and mark it as still running.
   *
   * Not derivable from `laneId` on the client: the desktop lane id is
   * `lane-${roundId}-${participantId}-${attempt}`, and since a participant id
   * may itself contain hyphens, splitting it back apart is guesswork.
   */
  participantId?: string
  /** Lane write-intent — drives the "Writer / Reader / Fan-out lane" label. */
  intent?: 'read' | 'write' | 'none'
  provider?: ProviderId
  role?: string
  model?: string
  order?: number
  /** Full interleave depth of the lane (content + tool blocks). Present only
   * when the lane interleaved (> 1) AND contains tool blocks — prose-only
   * lanes flatten losslessly, so they carry no depth note. With `parts`
   * shipped, the excess over `parts.length` is how many earlier blocks were
   * elided; without `parts` (older builder, or byte-pressure degradation), it
   * lets the card note the flattening. */
  partCount?: number
  /** The lane's output blocks in production order, tail-biased and bounded.
   * Present exactly when the interleave contains tool blocks — the structure
   * the flat preview/toolSummary form destroys. Absent for prose-only lanes
   * (flattening is lossless) and after byte-pressure degradation. */
  parts?: RemoteFanoutTranscriptPart[]
}

/** Structured provider run failure — the desktop ProviderRunFailureCard's
 * stderr snippet, projected so the phone renders the same alert card instead of
 * a bare error row. The renderer already bounds this hard at source
 * (`buildProviderRunFailureSnippet`: ≤6 lines, ≤600 chars each), so projecting
 * it whole is cheap; the caps here are defence against a hand-written or future
 * metadata shape, not an expected trim. */
export interface RemoteRunFailure {
  provider?: ProviderId
  /** Pre-composed "Provider / Role failed · exit 1" — already carries the
   * ensemble seat, so the card needs no separate role field. */
  headline: string
  exitCode?: number
  failureAt?: string
  lines: Array<{ text: string; timestamp?: string }>
  /** Actionable next step (e.g. the /compact escape hatch on a context wall),
   * rendered as a distinct footer row outside the stderr body. */
  hint?: string
}

export interface RemoteThreadRowMedia {
  id: string
  kind: TranscriptMediaKind
  format: TranscriptMediaFormat
  source: TranscriptMediaSource
  name: string
  alt?: string
  caption?: string
  mimeType: string
  width?: number
  height?: number
  byteLength?: number
  /** Duration in ms for audio/video refs — projected so iOS can render an mm:ss label. */
  durationMs?: number
  /** Codec descriptor for AV refs, e.g. "h264,aac" (informational). */
  codecs?: string
  status?: TranscriptMediaStatus
  thumbnail?: TranscriptMediaThumbnail
}

/** Assistant thumbs state. The Mac remains authoritative for toggling and
 * durable ledger receipts; the phone receives only bounded render state. */
export interface RemoteMessageFeedback {
  vote: 'up' | 'down'
  at: number
  reason?: string
  note?: string
}

export type RemotePooledAgentIdentity = PooledAgentIdentitySnapshot

export interface RemoteThreadRow {
  /** === desktop `message.id`, so remote deep-links resolve exactly. */
  id: string
  runId?: string
  /** Ensemble round this row belongs to, when projected from ensemble metadata. */
  ensembleRoundId?: string
  /** Durable ensemble seat that authored this row. Absent rows belong to the
   * transcript's System bucket (including user prompts). */
  ensembleParticipantId?: string
  role: ChatMessage['role']
  kind: RemoteThreadRowKind
  /** Ensemble identity of the authoring participant — the SAME form the
   * desktop transcript tag uses minus the #pN handle:
   * `Provider / Role (Model)`, model included only on same-provider-
   * duplicate panels. Absent for solo chats and user rows, so remote
   * clients render "Agent"/"You" exactly like a solo desktop chat. */
  speaker?: string
  /** Set on a SYSTEM-carrier row that the desktop transcript refuses to fold
   * into a "System · N system notices" one-liner (`plainSystemNoticeMessage`
   * excludes each of these by name). The value is the desktop metadata kind,
   * but remote clients should key on PRESENCE, not on the specific string:
   * that way a kind added here later inherits the standing on phones already
   * shipped. Absent for ordinary chrome, which folds as before. */
  noticeKind?: string
  /** Frozen model-aware presentation hue for a row whose runtime provider hides
   * the selected upstream (Pi/Ollama). Optional so older clients keep decoding;
   * ordinary providers receive their own id. */
  providerHueClass?: string
  /** Frozen pooled-Agent display identity for this row, when the Mac transcript
   * message was authored by a saved Agent Pool participant. */
  pooledAgentIdentity?: RemotePooledAgentIdentity
  /** Images attached to this message (desktop file-picker or phone
   * uploads — both land in message.metadata.imagePaths). Count only;
   * remote clients render an attachment chip when no thumbnail is present. */
  imageAttachmentCount?: number
  /** Small base64 JPEG previews of the attached images, built Mac-side at
   * message creation. Remote clients can't read the Mac-local `imagePaths`,
   * so this is the only way they can show the actual image inline. Capped at
   * 2; absent for historical messages persisted before this field existed
   * (those fall back to `imageAttachmentCount`). */
  imageThumbnails?: Array<{
    dataBase64: string
    mimeType: string
    width?: number
    height?: number
  }>
  /** First-class transcript media projected from validated message metadata.
   * Carries only bounded thumbnail bytes; full media fetch is a separate
   * capability-gated bridge action. */
  media?: RemoteThreadRowMedia[]
  /** Bounded + sanitized one-screen preview of the row body. */
  preview: string
  /** True when `preview` was clipped from a longer body. */
  truncated: boolean
  /** Present for tool rows — compact stand-in for the ActivityStack. */
  toolSummary?: {
    activityCount: number
    status: 'running' | 'success' | 'error' | 'mixed'
    /** Per-tool detail (desktop activity-card parity): name, category,
     * status, the touched file, +/− diff stats for edits, and a clipped
     * result line. Capped at 12 entries; activityCount stays the truth. */
    tools?: RemoteToolEntry[]
  }
  /** Distinct bounded thinking/reasoning trace for mobile's expandable viewport.
   * Older clients still see the same activity inside `toolSummary`. */
  thinking?: RemoteThinkingTrace
  /** Structured ensemble pre-flight participant reachability summary. */
  participantHealth?: RemoteParticipantHealthSummary
  /** Trust-aware framing for a delivered peer thread message. */
  threadMessage?: RemoteThreadMessageSummary
  /** Trust-aware framing for a Human People contribution. */
  peopleContribution?: RemotePeopleContributionSummary
  /** True when the desktop offers thumbs on this assistant row. */
  feedbackEligible?: true
  /** User thumbs state for a rateable assistant row. */
  feedback?: RemoteMessageFeedback
  /** Structured metadata for returned TaskWraith sub-thread output. */
  subThreadReturn?: RemoteSubThreadReturnSummary
  /** Structured metadata for a TaskWraith Agent Invocation card. */
  subThreadDelegation?: RemoteSubThreadDelegationSummary
  /** Present for a mirrored guest-participant reply — the guest's identity so
   * remote clients render it inline like the desktop guest bubble. */
  guestReply?: RemoteGuestReplySummary
  /** Present for a Codex-style proposed plan awaiting (or carrying) a decision —
   * drives the inline collapsible plan card + approve/respond/dismiss on remote
   * clients, mirroring the desktop ProposedPlanCard. */
  proposedPlan?: RemoteProposedPlan
  /** Present on an authoritative seat-change row — drives the remote seat strip
   * (desktop SeatChangeRow parity). The row stays kind 'system' with its plain
   * sentence in `preview`, so clients without the strip are unaffected. */
  seatChange?: RemoteSeatChange
  /** Present on a roster-created row — drives the remote roster stack
   * (desktop SeatRosterStack parity). Same carrier and degradation story as
   * `seatChange`; the two are mutually exclusive by payload shape. */
  seatRoster?: RemoteSeatRoster
  /** Present on a user-added-participant row — drives the remote added seat
   * strip (desktop SeatParticipantAddedRow parity). Same carrier and
   * degradation story as `seatChange`; mutually exclusive by payload shape. */
  seatParticipantAdded?: RemoteSeatParticipantAdded
  /**
   * TaskWraith close-out Participants table for the Task-complete epic stack.
   * Absent on older Macs and non-close-out rows; the phone falls back to the
   * legacy Run-details token grid when missing.
   */
  closeoutParticipantTable?: RemoteCloseoutParticipantTable
  /** TaskWraith close-out Commits rows for the Task-complete epic stack. */
  closeoutCommits?: RemoteCloseoutCommit[]
  /**
   * TaskWraith close-out File Changes rows for the Task-complete epic stack.
   * Absent on older Macs and non-close-out rows; never carries diffText.
   */
  closeoutFileChanges?: RemoteCloseoutFileChange[]
  /** Full valid-path count when closeoutFileChanges is a bounded prefix. */
  closeoutFileChangesTotal?: number
  /** TaskWraith close-out Sub-threads rows — the last epic-stack section that
   * was desktop-only. Bounded at 24 (the desktop caps its own display). */
  closeoutSubThreads?: RemoteCloseoutSubThread[]
  /**
   * True for the durable TaskWraith close-out carrier itself. Close-outs may
   * have no epic-table payload (or lose those payloads under wire pressure),
   * but they must still stay distinct from foldable system chrome on mobile.
   */
  isCloseout?: true
  /** Scope stamped by the close-out author. An ensemble-round close-out is
   * authoritative for the round outcome; a run-scoped close-out is not. */
  closeoutScope?: 'run' | 'ensembleRound'
  /** Exact round identity stamped on an ensemble-round close-out. Kept
   * separately from `ensembleRoundId` so stale generic metadata cannot
   * redirect the card to another round. */
  closeoutRoundId?: string
  /** Authoritative close-out outcome, including e.g. a cancelled round whose
   * final participant lane happened to succeed. */
  closeoutStatus?: string
  /** Authoritative close-out wall-clock duration in milliseconds. */
  closeoutDurationMs?: number
  /** Present on an ask_user_question asking message — drives the inline question
   * card (the same prompt the top attention banner shows) so remote clients can
   * answer it in place, matching the desktop AgentQuestionCard. */
  agentQuestion?: RemoteAgentQuestion
  /** Present for an ensemble fan-out lane result — drives the distinct lane card
   * (desktop EnsembleFanoutResultCard parity). The row stays kind 'assistant' so
   * clients without the card still render a provider-tinted bubble. */
  fanoutResult?: RemoteEnsembleFanoutResult
  /** Present for a provider run failure — drives the stderr alert card (desktop
   * ProviderRunFailureCard parity). The row stays kind 'error' so clients without
   * the card still render the failure text in the error style. */
  runFailure?: RemoteRunFailure
  /** Present on a context-compaction record — structural detection for the
   * phone's compaction card. Detection previously matched the English preview
   * prefix, so a Mac-side wording change silently killed the card. The row
   * stays kind 'system' with the formatted one-liner in `preview`; older
   * phones keep text-matching, older Macs simply omit the field. */
  contextCompaction?: { phase: 'started' | 'completed' | 'failed' }
  /** Present for rows that need the user — drives the remote action UI. */
  attention?: {
    kind: RemoteAttentionKind
    promptPreview: string
  }
  timestamp: string
}

export interface RemoteRunSummary {
  runId: string
  /** Ensemble round this participant run belongs to. Used by remote clients
   * to render one completion card at the round boundary instead of one after
   * every participant turn. */
  ensembleRoundId?: string
  /** Ensemble participant identity for per-round token tables. */
  ensembleParticipantId?: string
  ensembleRole?: string
  ensembleOrder?: number
  provider?: string
  model?: string
  status?: string
  exitCode?: number
  startedAt?: string
  endedAt?: string
  durationMs?: number
  /** Best-effort token tally pulled from `run.stats` when present. */
  totalTokens?: number
  tokensIn?: number
  tokensOut?: number
  /** Pre-formatted cost line (e.g. "$0.45") when the run reported one. */
  costText?: string
  /** File-change counts pulled from `run.runDiff` when present. */
  fileChanges?: RemoteRunFileChangeCounts
}

export interface RemoteRunFileChangeCounts {
  filesChanged: number
  additions: number
  deletions: number
  createdFiles?: number
  modifiedFiles?: number
  deletedFiles?: number
  preExistingFiles?: number
  workspaceCount?: number
  workspaces?: RemoteRunWorkspaceFileChanges[]
  /** Bounded per-file rows (desktop File-changes card parity) — remote
   * clients render path + status + ±stats per run. Overflow is derivable
   * from `filesChanged - files.length`. */
  files?: RemoteRunChangedFile[]
}

export interface RemoteRunChangedFile {
  path: string
  status?: string
  additions?: number
  deletions?: number
}

export interface RemoteRunWorkspaceFileChanges {
  workspacePath?: string
  filesChanged: number
  additions: number
  deletions: number
  createdFiles?: number
  modifiedFiles?: number
  deletedFiles?: number
  preExistingFiles?: number
}

export interface RemoteBlackboardEntry {
  id: string
  key: string
  value: string
  category: BlackboardCategory
  scope: BlackboardScope
  participantId?: string
  roundId?: string
  createdAt?: string
  expiresAt?: string
  valueTruncated?: boolean
  originalLength?: number
  images?: RemoteBlackboardImage[]
  /** Present when this entry is an interactive durable poll. Votes are the
   * full tally (bounded); `userChoice` is the human's own standing vote so
   * the phone can pre-select without scanning voter ids. */
  poll?: {
    options: string[]
    votes: Array<{ voterId: string; choice: string }>
    userChoice?: string
    userVotable?: boolean
  }
}

export interface RemoteBlackboardImage {
  attachmentId: string
  name: string
  mimeType: string
  byteLength?: number
  width?: number
  height?: number
  thumbnail?: TranscriptMediaThumbnail
}

export interface RemoteThreadSnapshot {
  /** appChatId — matches BridgeRunEventSink.extractThreadId. */
  threadId: string
  schemaVersion: 1
  mode: RemoteProjectionMode
  /** BOUNDED by `mode` — never an unrequested full-history dump. */
  rows: RemoteThreadRow[]
  /** Total projectable rows after fan-out and duplicate-restatement folding. */
  totalRows: number
  /** Index into the full thread of `rows[0]` (0 for filtered modes). */
  windowStartIndex: number
  hasMoreAbove: boolean
  hasMoreBelow: boolean
  runSummary?: RemoteRunSummary
  /** Conversation-level spend estimate, summed across every run in the thread. */
  conversationCostUsd?: number
  conversationCostText?: string
  /** Settings-driven visibility for Task Complete / Final Summary cards. */
  showRunCompleteSummary?: boolean
  /** Thread notes (chat.pinnedNotes), clipped. */
  notes?: string
  /** Pinned messages (metadata.pinnedAt), newest first, capped — these may
   * fall OUTSIDE the latestN row window so they ship separately. */
  pinnedRows?: RemoteThreadRow[]
  /** Ensemble blackboard entries, category-grouped and capped. Future solo/guest
   * session-memory notes can reuse the same remote panel shape. */
  blackboardEntries?: RemoteBlackboardEntry[]
  /** Per-run summaries (oldest→newest, capped) — remote clients interleave
   * Task-complete cards after each run's last transcript row. */
  runSummaries?: RemoteRunSummary[]
  /** Waiting peer thread messages. Counts and sender names only — see the type. */
  threadMessageInbox?: RemoteThreadMessageInboxSummary
  generatedAt: string
}

/** Sender names are display strings from another thread's title, so they are
 *  clipped and capped exactly like any other projected label. */
const MAX_REMOTE_THREAD_MESSAGE_SENDERS = 4

function projectThreadMessageInbox(input: {
  pendingCount: number
  hasWakeRequest: boolean
  senders: readonly string[]
  oldestPendingAt: number | null
}): RemoteThreadMessageInboxSummary {
  const senders = input.senders
    .map((sender) => sanitizePreview(sender, 80).preview)
    .filter((sender) => sender.length > 0)
    .slice(0, MAX_REMOTE_THREAD_MESSAGE_SENDERS)
  return {
    pendingCount: Math.max(0, Math.floor(input.pendingCount)),
    hasWakeRequest: input.hasWakeRequest === true,
    senders,
    ...(typeof input.oldestPendingAt === 'number' && input.oldestPendingAt > 0
      ? { oldestPendingAt: input.oldestPendingAt }
      : {})
  }
}

export interface RemoteProjectionOptions {
  /** Thread notes (chat.pinnedNotes) — projected onto snapshot.notes. */
  notes?: string
  /**
   * Caller-supplied peer-message inbox summary. Supplied rather than derived
   * because the inbox lives in its own ledger, not on ChatRecord — the same
   * reason `notes` and `blackboardEntries` come in this way.
   */
  threadMessageInbox?: {
    pendingCount: number
    hasWakeRequest: boolean
    senders: readonly string[]
    oldestPendingAt: number | null
  }
  /** Structured shared notes. Today this is `chat.ensemble.blackboard`;
   * later solo/guest chats can populate the same projection field. */
  blackboardEntries?: BlackboardEntry[]
  threadId: string
  mode: RemoteProjectionMode
  /** Max chars for `preview` / `promptPreview` (default 280). */
  previewMaxChars?: number
  /** Cap for `attention` mode (default 50). */
  maxAttentionRows?: number
  /**
   * Caller-supplied attention augment. The desktop surfaces plan
   * choices / pending approvals via transient state rather than a
   * persisted message marker; the bridge passes those message ids here
   * so the projection can flag them even before they carry metadata.
   * Auto-detected metadata markers are unioned with this set.
   */
  attentionRowIds?: ReadonlySet<string>
  /** Stable timestamp for `generatedAt` (tests pass a fixed value). */
  generatedAt?: string
  /** Currency-aware display options for run cost telemetry. */
  costDisplay?: RemoteCostDisplayOptions
  /** Settings-driven visibility for Task Complete / Final Summary cards. */
  showRunCompleteSummary?: boolean
  /** Ensemble speaker labeler — the bridge passes
   * `ensembleSpeakerForMessage(chat.ensemble.participants)` for ensemble
   * chats so each assistant row carries its participant identity. Solo
   * chats omit it (rows stay speaker-less). */
  speakerForMessage?: (message: ChatMessage) => string | undefined
  /** Single-provider fallback identity for rows that do not already carry
   * message-level pooled-agent metadata. Used by isolated side chats launched
   * from a pooled Agent participant. */
  pooledAgentIdentity?: PooledAgentIdentitySnapshot
}

const DEFAULT_PREVIEW_MAX = 280
const DEFAULT_MAX_ATTENTION_ROWS = 50
const REMOTE_BLACKBOARD_MAX_ENTRIES = 24
const REMOTE_BLACKBOARD_THUMBNAIL_BASE64 = 180_000
/** Cumulative caps (base64 chars) on attachment-thumbnail bytes shipped in
 * ONE snapshot. The relay drops frames over ~1MB (`maxFrameBytes`), so an
 * image-heavy thread could otherwise lose its entire snapshot. We keep
 * thumbnails on the most-recent rows (the just-sent image matters most) and
 * fall back to the count chip on older rows once the budget is spent. */
const MAX_SNAPSHOT_THUMBNAIL_BASE64 = 600_000
const MAX_PINNED_THUMBNAIL_BASE64 = 150_000

/** Drop `imageThumbnails` (keeping `imageAttachmentCount`) on the OLDEST rows
 * once the cumulative thumbnail payload would exceed `budget`. Walks
 * newest→oldest so recent attachments survive. Mutates + returns `rows`. */
function capRowThumbnails(
  rows: RemoteThreadRow[],
  budget = MAX_SNAPSHOT_THUMBNAIL_BASE64
): RemoteThreadRow[] {
  let remaining = budget
  for (let i = rows.length - 1; i >= 0; i--) {
    const thumbs = rows[i].imageThumbnails
    const mediaThumbs = rows[i].media?.map((media) => media.thumbnail).filter(Boolean) || []
    if (!thumbs?.length && mediaThumbs.length === 0) continue
    const cost =
      (thumbs || []).reduce((sum, t) => sum + (t.dataBase64?.length ?? 0), 0) +
      mediaThumbs.reduce((sum, t) => sum + (t?.dataBase64?.length ?? 0), 0)
    if (cost <= remaining) {
      remaining -= cost
    } else {
      delete rows[i].imageThumbnails
      if (rows[i].media?.length) {
        rows[i].media = rows[i].media?.map((media) => {
          if (!media.thumbnail) return media
          const { thumbnail: _thumbnail, ...rest } = media
          return rest
        })
      }
    }
  }
  return rows
}

function jsonByteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8')
}

function rowWithTransportLeanFields(row: RemoteThreadRow, previewMax: number): RemoteThreadRow {
  const { imageThumbnails: _imageThumbnails, media, toolSummary, preview, truncated, ...rest } = row
  const clipped = preview.length > previewMax
  const lean: RemoteThreadRow = {
    ...rest,
    preview: clipped ? preview.slice(0, previewMax).trimEnd() : preview,
    truncated: truncated || clipped
  }
  if (media?.length) {
    lean.media = media.map(({ thumbnail: _thumbnail, ...item }) => item)
  }
  if (toolSummary) {
    const { tools: _tools, ...summary } = toolSummary
    lean.toolSummary = summary
  }
  // Lane parts duplicate the prose already in `preview` plus tool entries —
  // the heaviest optional on a fan-out row. Under byte pressure the card
  // degrades to the flat header-only presentation (partCount keeps the
  // honesty note working), mirroring the toolSummary entry strip above.
  if (row.fanoutResult?.parts) {
    const { parts: _parts, ...fanout } = row.fanoutResult
    lean.fanoutResult = fanout
  }
  return lean
}

function rowWithTransportSkeleton(row: RemoteThreadRow): RemoteThreadRow {
  const preview = row.preview.length > 240 ? row.preview.slice(0, 240).trimEnd() : row.preview
  return {
    id: row.id,
    ...(row.runId ? { runId: row.runId } : {}),
    ...(row.ensembleRoundId ? { ensembleRoundId: row.ensembleRoundId } : {}),
    role: row.role,
    kind: row.kind,
    // A few bytes that decide whether the row keeps its standing at all. Drop
    // it under pressure and the degraded row folds into anonymous chrome —
    // the same reason `peopleContribution` is preserved here.
    ...(row.noticeKind ? { noticeKind: row.noticeKind } : {}),
    ...(row.isCloseout ? { isCloseout: true } : {}),
    ...(row.closeoutScope ? { closeoutScope: row.closeoutScope } : {}),
    ...(row.closeoutRoundId ? { closeoutRoundId: row.closeoutRoundId } : {}),
    ...(row.closeoutStatus ? { closeoutStatus: row.closeoutStatus } : {}),
    ...(row.closeoutDurationMs ? { closeoutDurationMs: row.closeoutDurationMs } : {}),
    ...(row.closeoutFileChangesTotal
      ? { closeoutFileChangesTotal: row.closeoutFileChangesTotal }
      : {}),
    ...(row.speaker ? { speaker: row.speaker } : {}),
    ...(row.threadMessage ? { threadMessage: row.threadMessage } : {}),
    ...(row.peopleContribution ? { peopleContribution: row.peopleContribution } : {}),
    ...(row.imageAttachmentCount ? { imageAttachmentCount: row.imageAttachmentCount } : {}),
    preview,
    truncated: row.truncated || preview.length < row.preview.length,
    timestamp: row.timestamp
  }
}

function trimOldestRowsForTransport<T extends RemoteThreadSnapshot>(
  snapshot: T,
  keepCount: number
): T {
  const rows = snapshot.rows.slice(-keepCount)
  const dropped = snapshot.rows.length - rows.length
  return {
    ...snapshot,
    rows,
    windowStartIndex: snapshot.windowStartIndex + Math.max(0, dropped),
    hasMoreAbove: snapshot.hasMoreAbove || dropped > 0
  }
}

export function fitRemoteThreadSnapshotToByteBudget<T extends RemoteThreadSnapshot>(
  snapshot: T,
  maxBytes = REMOTE_THREAD_SNAPSHOT_WIRE_MAX_BYTES
): T {
  if (jsonByteLength(snapshot) <= maxBytes) return snapshot

  const {
    notes: _notes,
    pinnedRows: _pinnedRows,
    blackboardEntries: _blackboardEntries,
    runSummaries: _runSummaries,
    ...withoutSidePanels
  } = snapshot
  let candidate = withoutSidePanels as T
  if (jsonByteLength(candidate) <= maxBytes) return candidate

  candidate = {
    ...candidate,
    rows: candidate.rows.map((row) => rowWithTransportLeanFields(row, 1200))
  }
  if (jsonByteLength(candidate) <= maxBytes) return candidate

  candidate = {
    ...candidate,
    rows: candidate.rows.map((row) => rowWithTransportLeanFields(row, 400))
  }
  while (candidate.rows.length > 1 && jsonByteLength(candidate) > maxBytes) {
    const keepCount = Math.max(1, Math.ceil(candidate.rows.length / 2))
    candidate = trimOldestRowsForTransport(candidate, keepCount)
  }
  if (jsonByteLength(candidate) <= maxBytes) return candidate

  const {
    runSummary: _runSummary,
    conversationCostText: _conversationCostText,
    conversationCostUsd: _conversationCostUsd,
    ...withoutSummary
  } = candidate
  candidate = {
    ...withoutSummary,
    rows: candidate.rows.map(rowWithTransportSkeleton)
  } as T
  while (candidate.rows.length > 1 && jsonByteLength(candidate) > maxBytes) {
    const keepCount = Math.max(1, Math.ceil(candidate.rows.length / 2))
    candidate = trimOldestRowsForTransport(candidate, keepCount)
  }
  if (jsonByteLength(candidate) <= maxBytes) return candidate

  return {
    ...withoutSummary,
    rows: [],
    windowStartIndex: snapshot.totalRows,
    hasMoreAbove: snapshot.totalRows > 0,
    hasMoreBelow: false
  } as unknown as T
}
const BLACKBOARD_CATEGORY_RANK: Record<BlackboardCategory, number> = {
  decision: 0,
  fact: 1,
  risk: 2,
  'do-not-repeat': 3,
  note: 4
}

/**
 * Collapse whitespace, strip control characters, and clip to `max`.
 * Returns the bounded preview plus whether it was truncated.
 */
export function sanitizePreview(
  raw: string | undefined,
  max: number = DEFAULT_PREVIEW_MAX
): { preview: string; truncated: boolean } {
  if (!raw) return { preview: '', truncated: false }
  // Replace C0 controls (incl. NUL), DEL, and C1 controls with a space —
  // EXCEPT newlines: line structure is what lets a remote client render
  // markdown blocks (headings/lists/fences/tables). Flattening to one
  // line shipped mashed paragraphs no renderer could recover.
  let cleaned = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    if (raw[i] === '\n') {
      cleaned += '\n'
    } else if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      cleaned += ' '
    } else {
      cleaned += raw[i]
    }
  }
  const collapsed = cleaned
    .replace(/[^\S\n]+/g, ' ') // collapse runs of spaces/tabs, keep newlines
    .replace(/ ?\n ?/g, '\n') // trim spaces hugging line breaks
    .replace(/\n{3,}/g, '\n\n') // cap blank-line runs
    .trim()
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : DEFAULT_PREVIEW_MAX
  if (collapsed.length <= limit) return { preview: collapsed, truncated: false }
  return { preview: `${collapsed.slice(0, Math.max(0, limit - 3)).trimEnd()}...`, truncated: true }
}

/** Bounded poll projection: ≤8 options (the validator's own ceiling), ≤128
 * votes, every string sanitized. Absent for ordinary notes. */
function projectBlackboardPoll(
  entry: BlackboardEntry
): { poll: NonNullable<RemoteBlackboardEntry['poll']> } | undefined {
  const poll = (entry as { poll?: unknown }).poll
  if (!poll || typeof poll !== 'object') return undefined
  const record = poll as {
    options?: unknown
    votes?: unknown
    userVotable?: unknown
  }
  if (!Array.isArray(record.options)) return undefined
  const options = record.options
    .map((option) => sanitizePreview(String(option ?? ''), 120).preview)
    .filter((option) => option.length > 0)
    .slice(0, 8)
  if (options.length < 2) return undefined
  const votes = (Array.isArray(record.votes) ? record.votes : [])
    .map((vote) => {
      const raw = vote as { voterId?: unknown; choice?: unknown }
      const voterId = sanitizePreview(String(raw?.voterId ?? ''), 80).preview
      const choice = sanitizePreview(String(raw?.choice ?? ''), 120).preview
      return voterId && choice && options.includes(choice) ? { voterId, choice } : null
    })
    .filter((vote): vote is { voterId: string; choice: string } => Boolean(vote))
    .slice(0, 128)
  const userChoice = votes.find((vote) => vote.voterId === 'user')?.choice
  return {
    poll: {
      options,
      votes,
      ...(userChoice ? { userChoice } : {}),
      ...(record.userVotable === false ? { userVotable: false } : {})
    }
  }
}

function projectBlackboardEntries(
  entries: BlackboardEntry[] | undefined,
  nowMs: number
): RemoteBlackboardEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return []
  const projected = entries
    .filter(
      (entry) =>
        typeof entry?.key === 'string' &&
        typeof entry.value === 'string' &&
        !isBlackboardEntryExpired(entry, nowMs)
    )
    .map((entry) => {
      const keySanitized = sanitizePreview(entry.key, 120)
      const valueSanitized = sanitizePreview(entry.value, 900)
      const images = sanitizeBlackboardMediaRefs(entry.mediaRefs).map((ref) => ({
        attachmentId: ref.id,
        name: sanitizePreview(ref.name, 160).preview || 'Blackboard image',
        mimeType: ref.mimeType,
        ...(ref.byteLength ? { byteLength: ref.byteLength } : {}),
        ...(ref.width ? { width: ref.width } : {}),
        ...(ref.height ? { height: ref.height } : {}),
        ...(ref.thumbnail ? { thumbnail: ref.thumbnail } : {})
      }))
      return {
        id: entry.id,
        key: keySanitized.preview,
        value: valueSanitized.preview,
        category: entry.category,
        scope: entry.scope,
        ...(entry.participantId
          ? { participantId: sanitizePreview(entry.participantId, 80).preview }
          : {}),
        ...(entry.roundId ? { roundId: entry.roundId } : {}),
        ...(entry.createdAt ? { createdAt: entry.createdAt } : {}),
        ...(entry.expiresAt && Number.isFinite(Date.parse(entry.expiresAt))
          ? { expiresAt: entry.expiresAt }
          : {}),
        ...(images.length > 0 ? { images } : {}),
        ...(valueSanitized.truncated
          ? { valueTruncated: true, originalLength: entry.value.length }
          : {}),
        ...(projectBlackboardPoll(entry) ?? {})
      }
    })
    .filter((entry) => entry.key && entry.value)
    .sort((a, b) => {
      const rank = BLACKBOARD_CATEGORY_RANK[a.category] - BLACKBOARD_CATEGORY_RANK[b.category]
      if (rank !== 0) return rank
      return (b.createdAt || '').localeCompare(a.createdAt || '')
    })
    .slice(0, REMOTE_BLACKBOARD_MAX_ENTRIES)

  let remainingThumbnailBase64 = REMOTE_BLACKBOARD_THUMBNAIL_BASE64
  for (const entry of projected) {
    for (const image of entry.images || []) {
      const cost = image.thumbnail?.dataBase64.length || 0
      if (cost <= 0) continue
      if (cost <= remainingThumbnailBase64) {
        remainingThumbnailBase64 -= cost
      } else {
        delete image.thumbnail
      }
    }
  }
  return projected
}

/**
 * Map a message to its remote row kind. Mirrors the renderer's
 * `classifyRowType` ordering (sub-thread cards reuse system/tool roles
 * with a metadata `kind`, so they must be detected before the plain
 * role mapping). Attention overrides are applied separately by the
 * projector after this base classification.
 */
export function classifyRemoteKind(message: ChatMessage): RemoteThreadRowKind {
  const metaKind = message.metadata?.kind
  if (message.role === 'system' && metaKind === 'subThreadDelegation') return 'system'
  if (metaKind === 'subThreadReturn') return 'tool'
  // Guest replies render as an assistant-style (provider-tinted) bubble, NOT a
  // tool row — classifying them 'assistant' keeps remote clients from folding
  // them into adjacent tool groups or suppressing them mid-stream.
  if (metaKind === 'guestParticipantReply') return 'assistant'
  // Like guest replies, inter-seat notes and yield handoffs have a machinery
  // carrier but are first-class participant conversation. Remote clients group
  // by `kind`, so promote them without rewriting persisted lifecycle semantics.
  if (isEnsembleParticipantAuthoredMessage(message)) return 'assistant'
  // Context-compaction cards degrade to a plain system row on the phone — the
  // message `content` carries the formatted "Context compacted · X → Y" summary.
  if (metaKind === 'contextCompaction') return 'system'
  if (message.role === 'tool') return 'tool'
  if (message.role === 'user') return 'user'
  if (message.role === 'error') return 'error'
  if (message.role === 'assistant') return 'assistant'
  return 'system'
}

/**
 * The system-carrier rows the desktop transcript keeps whole. Each of these is
 * excluded from `plainSystemNoticeMessage` by name, but none of them carries a
 * structured card field, so on the wire they were indistinguishable from
 * round-close chrome and the phone folded them into an anonymous
 * "System · N system notices".
 *
 * Deliberately a stamp rather than a per-kind field: presence is the whole
 * contract, so a kind added here reaches phones that shipped before it existed.
 */
function distinguishedNoticeKind(
  metadata: Record<string, unknown> | undefined
): string | undefined {
  if (!metadata) return undefined
  if (metadata.kind === 'fleetWave') return 'fleetWave'
  if (metadata.kind === 'ensembleBossmanPoll') return 'ensembleBossmanPoll'
  // Structure-checked, exactly like the desktop: a malformed payload keeps the
  // carrier sentence's plain standing instead of being promoted on a bad field.
  if (isContinuationHopsChangePayload(metadata.continuationHopsChange)) {
    return 'continuationHopsChange'
  }
  if (isExecutionPlanChangePayload(metadata.executionPlanChange)) {
    return 'executionPlanChange'
  }
  if (isAutoApprovalsChangePayload(metadata.autoApprovalsChange)) {
    return 'autoApprovalsChange'
  }
  if (isBlackboardChangePayload(metadata.blackboardChange)) {
    return 'blackboardChange'
  }
  return undefined
}

/** Auto-detected attention from a message's own metadata. */
function detectMessageAttention(message: ChatMessage): RemoteAttentionKind | null {
  const metaKind = message.metadata?.kind
  if (message.role === 'system' && metaKind === 'agentQuestion') return 'agentQuestion'
  if (metaKind === 'planChoice') return 'planChoice'
  if (metaKind === 'approval' || metaKind === 'pendingApproval') return 'approval'
  return null
}

function buildToolSummary(message: ChatMessage): RemoteThreadRow['toolSummary'] | undefined {
  // Ordinary tool rows, PLUS ensemble fan-out lane results. A fan-out result is
  // an ASSISTANT message that carries its lane's tool activities on itself (the
  // desktop card renders them inline via ActivityStack); without this widening
  // the phone dropped every fan-out tool call on the floor and showed prose only.
  if (message.role !== 'tool' && !isFanoutResultMessage(message)) return undefined
  const activities = presentableToolActivities(message.toolActivities || [])
  if (activities.length === 0) return undefined
  let running = 0
  let success = 0
  let error = 0
  for (const a of activities) {
    if (a.status === 'running' || a.status === 'pending') running++
    else if (a.status === 'error') error++
    else success++
  }
  let status: 'running' | 'success' | 'error' | 'mixed'
  if (running > 0) status = 'running'
  else if (error > 0 && success > 0) status = 'mixed'
  else if (error > 0) status = 'error'
  else status = 'success'
  const tools: RemoteToolEntry[] = activities.slice(0, 12).map(toolEntryFromActivity)
  return { activityCount: activities.length, status, tools }
}

function presentableToolActivities(activities: readonly ToolActivity[]): ToolActivity[] {
  return activities.filter((activity) => !isMcpTransportWrapperActivity(activity))
}

function isMcpWrapperOnlyToolMessage(message: ChatMessage): boolean {
  const activities = message.toolActivities || []
  return (
    message.role === 'tool' &&
    activities.length > 0 &&
    activities.every(isMcpTransportWrapperActivity)
  )
}

function toolEntryFromActivity(activity: ToolActivity): RemoteToolEntry {
  const entry: RemoteToolEntry = {
    toolName: activity.toolName,
    name: activity.displayName || activity.toolName,
    category: activity.category ?? 'unknown',
    status:
      activity.status === 'running' || activity.status === 'pending'
        ? 'running'
        : activity.status === 'error'
          ? 'error'
          : 'success'
  }
  const file = extractRemoteToolFilePath(activity)
  if (file) entry.file = file
  const urls = extractRemoteToolUrls(activity)
  if (urls.length > 0) entry.urls = urls
  const singleDiffFile =
    Array.isArray(activity.diffSummary?.files) && activity.diffSummary.files.length === 1
      ? activity.diffSummary.files[0]
      : null
  if (typeof activity.diffSummary?.additions === 'number') {
    entry.additions = activity.diffSummary.additions
  } else if (typeof singleDiffFile?.additions === 'number') {
    entry.additions = singleDiffFile.additions
  }
  if (typeof activity.diffSummary?.deletions === 'number') {
    entry.deletions = activity.diffSummary.deletions
  } else if (typeof singleDiffFile?.deletions === 'number') {
    entry.deletions = singleDiffFile.deletions
  }
  // Desktop parity: an edit card is one line — "Edited <file> +N −M" —
  // with no result text underneath. Write entries that carry ± chips
  // drop their detail (often a raw MCP result envelope); everything
  // else keeps the one-line summary.
  const hasDiffChips =
    entry.category === 'write' && ((entry.additions ?? 0) > 0 || (entry.deletions ?? 0) > 0)
  const detail = projectRemoteToolDetail(activity)
  if (detail.detail && !hasDiffChips) {
    entry.detail = detail.detail
    if (detail.truncated) entry.detailTruncated = true
  }
  return entry
}

function fanoutToolPartStatus(
  activities: readonly ToolActivity[]
): 'running' | 'success' | 'error' | 'mixed' {
  let running = 0
  let success = 0
  let error = 0
  for (const a of activities) {
    if (a.status === 'running' || a.status === 'pending') running++
    else if (a.status === 'error') error++
    else success++
  }
  if (running > 0) return 'running'
  if (error > 0 && success > 0) return 'mixed'
  if (error > 0) return 'error'
  return 'success'
}

function normalizedToolName(toolName: string | undefined): string {
  return (toolName || '').trim().toLowerCase().replace(/^mcp__[^_]+__/i, '')
}

function isThinkingTraceToolName(toolName: string | undefined): boolean {
  const name = normalizedToolName(toolName)
  return (
    name === 'thinking' ||
    name === 'reasoning' ||
    name.endsWith('_thinking') ||
    name.endsWith('_reasoning')
  )
}

function buildThinkingTrace(
  message: ChatMessage,
  previewMax: number
): RemoteThreadRow['thinking'] | undefined {
  if (message.role !== 'tool') return undefined
  const activities = (message.toolActivities || []).filter((entry) =>
    isThinkingTraceToolName(entry.toolName)
  )
  if (activities.length === 0) return undefined
  // Concatenate EVERY thinking segment in order. A turn that reasons between
  // tool calls emits several; taking only the last (`.slice(-1)`) silently
  // dropped all the earlier reasoning on iOS. Desktop renders each as its own
  // chronological segment — the phone still shows one merged viewport, but no
  // longer loses the earlier thinking. The 32k expand budget holds the full
  // trace when the row is expanded; collapsed rows truncate as before.
  const raw = activities
    .map((entry) => (entry.resultSummary || entry.outputPreview || '').trim())
    .filter(Boolean)
    .join('\n\n')
  if (!raw.trim()) return undefined
  const limit =
    previewMax >= REMOTE_IOS_ROW_EXPAND_MAX ? REMOTE_IOS_ROW_EXPAND_MAX : REMOTE_IOS_THINKING_MAX
  const { preview, truncated } = sanitizePreview(raw, limit)
  if (!preview) return undefined
  // Title/toolName from the latest segment (matches the single-segment case);
  // status aggregates so a still-streaming segment keeps the row "running".
  const last = activities[activities.length - 1]
  const status = activities.some((a) => a.status === 'running' || a.status === 'pending')
    ? 'running'
    : activities.some((a) => a.status === 'error')
      ? 'error'
      : 'success'
  return {
    title: last.displayName || 'Thinking',
    preview,
    truncated,
    toolName: last.toolName,
    status
  }
}

function stringField(value: unknown, max = 160): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return sanitizePreview(trimmed, max).preview
}

function providerField(value: unknown): ProviderId | undefined {
  if (typeof value !== 'string') return undefined
  const candidate = value.trim().toLowerCase()
  return candidate in PROVIDER_LABELS ? (candidate as ProviderId) : undefined
}

function normalizePooledAgentIdentity(
  raw: unknown,
  fallbackAgentId?: unknown
): RemotePooledAgentIdentity | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as Record<string, unknown>
  const agentId = stringField(fallbackAgentId, 160) ?? stringField(record.agentId, 160)
  const nickname = stringField(record.nickname, 80)
  const iconKind = record.iconKind
  const hue = Number(record.hue)
  if (
    !agentId ||
    !nickname ||
    !Number.isFinite(hue) ||
    (iconKind !== 'named' && iconKind !== 'seed' && iconKind !== 'asset')
  ) {
    return undefined
  }
  const identity: RemotePooledAgentIdentity = {
    schemaVersion: 1,
    agentId,
    nickname,
    iconKind,
    hue: ((Math.round(hue) % 360) + 360) % 360
  }
  const brightness = Number(record.brightness)
  if (Number.isFinite(brightness)) {
    identity.brightness = Math.max(0, Math.min(100, Math.round(brightness)))
  }
  const accent = stringField(record.accent, 24)
  if (accent) identity.accent = accent
  const slug = stringField(record.slug, 120)
  if (slug) identity.slug = slug
  const assetKey = stringField(record.assetKey, 180)
  if (assetKey) identity.assetKey = assetKey
  const seed = stringField(record.seed, 180)
  if (seed) identity.seed = seed
  if (typeof record.hueEnabled === 'boolean') identity.hueEnabled = record.hueEnabled
  return identity
}

function buildPooledAgentIdentity(
  metadata: Record<string, unknown> | undefined
): RemotePooledAgentIdentity | undefined {
  return normalizePooledAgentIdentity(metadata?.pooledAgentIdentity, metadata?.pooledAgentId)
}

function buildParticipantHealth(
  message: ChatMessage
): RemoteThreadRow['participantHealth'] | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  if (metadata?.kind !== 'ensembleParticipantHealth') return undefined
  const rawEntries = Array.isArray(metadata.entries) ? metadata.entries : []
  const entries: RemoteParticipantHealthEntry[] = rawEntries.flatMap((raw, index) => {
    if (!raw || typeof raw !== 'object') return []
    const entry = raw as Record<string, unknown>
    const provider = providerField(entry.provider)
    if (!provider) return []
    const status = entry.status === 'ok' ? 'ok' : 'unreachable'
    const participantId =
      stringField(entry.participantId, 80) ?? `${provider}-${stringField(entry.role, 80) ?? index}`
    const healthEntry: RemoteParticipantHealthEntry = {
      participantId,
      provider,
      role: stringField(entry.role, 80) ?? PROVIDER_LABELS[provider],
      status
    }
    const model = stringField(entry.model, 120)
    if (model) healthEntry.model = model
    const displayProviderLabel = stringField(entry.displayProviderLabel, 80)
    if (displayProviderLabel) healthEntry.displayProviderLabel = displayProviderLabel
    const displayHueClass = stringField(entry.displayHueClass, 40)
    if (displayHueClass) healthEntry.displayHueClass = displayHueClass
    const reason = stringField(entry.reason, 220)
    if (reason) healthEntry.reason = reason
    const underlyingCode = stringField(entry.underlyingCode, 80)
    if (underlyingCode) healthEntry.underlyingCode = underlyingCode
    return [healthEntry]
  })
  if (entries.length === 0) return undefined
  const okCount =
    typeof metadata.okCount === 'number' && Number.isFinite(metadata.okCount)
      ? Math.max(0, Math.trunc(metadata.okCount))
      : entries.filter((entry) => entry.status === 'ok').length
  const totalCount =
    typeof metadata.totalCount === 'number' && Number.isFinite(metadata.totalCount)
      ? Math.max(entries.length, Math.trunc(metadata.totalCount))
      : entries.length
  return {
    okCount: Math.min(okCount, totalCount),
    totalCount,
    entries
  }
}

function subThreadReturnBody(content: string): string {
  const tagged = content.match(/<subthread_result(?:\s[^>]*)?>\n?([\s\S]*?)\n?<\/subthread_result>/)
  if (tagged) return tagged[1].trim()
  const lines = content.split(/\r?\n/)
  if (!lines[0]?.startsWith('↩ Result from ')) return content
  const bodyStart = lines[1]?.trim() === '' ? 2 : 1
  return lines.slice(bodyStart).join('\n').trimStart()
}

function buildThreadMessage(
  message: ChatMessage
): RemoteThreadMessageSummary | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  if (metadata?.kind !== 'threadMessage') return undefined
  const summary: RemoteThreadMessageSummary = {
    origin: metadata.threadMessageOrigin === 'user' ? 'user' : 'agent',
    requestedDelivery: metadata.threadMessageRequestedDelivery === 'wake' ? 'wake' : 'queue',
    trust: 'untrusted-thread-message'
  }
  const threadMessageId = stringField(metadata.threadMessageId, 160)
  if (threadMessageId) summary.threadMessageId = threadMessageId
  const fromChatId = stringField(metadata.threadMessageFromChatId, 160)
  if (fromChatId) summary.fromChatId = fromChatId
  const fromChatTitle = stringField(metadata.threadMessageFromChatTitle, 160)
  if (fromChatTitle) summary.fromChatTitle = fromChatTitle
  if (metadata.threadMessageTruncated === true) summary.truncated = true
  return summary
}

function buildPeopleContribution(
  message: ChatMessage
): RemotePeopleContributionSummary | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  const isQueued = metadata?.kind === HUMAN_COLLABORATOR_COMMENT_KIND
  const isDelivered = metadata?.kind === EXTERNAL_SEAT_TURN_KIND
  if (!isQueued && !isDelivered) return undefined

  const summary: RemotePeopleContributionSummary = {
    delivery: isQueued ? 'queuedComment' : 'deliveredExternalSeat',
    intent:
      isQueued && metadata.contributionKind === 'requestHostAction'
        ? 'requestHostAction'
        : 'comment',
    sourceTrust: 'external_untrusted'
  }
  const collaboratorDisplayName = stringField(metadata.collaboratorDisplayName, 120)
  if (collaboratorDisplayName) summary.collaboratorDisplayName = collaboratorDisplayName
  if (isDelivered && metadata.outOfPosition === true) summary.outOfPosition = true
  if (isQueued && typeof metadata.promotedAt === 'number') summary.insertedAsDraft = true
  return summary
}

function buildSubThreadReturn(
  message: ChatMessage
): { summary: RemoteSubThreadReturnSummary; body: string } | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  if (metadata?.kind !== 'subThreadReturn') return undefined
  const summary: RemoteSubThreadReturnSummary = {}
  const subThreadId = stringField(metadata.subThreadId, 120)
  if (subThreadId) summary.subThreadId = subThreadId
  const provider = providerField(metadata.subThreadProvider)
  if (provider) summary.provider = provider
  const title = stringField(metadata.subThreadTitle, 160)
  if (title) summary.title = title
  const linkedChildRelation = stringField(metadata.linkedChildRelation, 40)
  if (linkedChildRelation) summary.linkedChildRelation = linkedChildRelation
  return { summary, body: subThreadReturnBody(message.content || '') }
}

function buildSubThreadDelegation(
  message: ChatMessage,
  returnedSubThreadIds?: ReadonlySet<string>
): RemoteSubThreadDelegationSummary | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  // The child run's own first USER prompt also carries this metadata kind.
  // Desktop selects only the parent transcript's SYSTEM projection, so remote
  // clients must make the same distinction.
  if (message.role !== 'system' || metadata?.kind !== 'subThreadDelegation') return undefined
  const summary: RemoteSubThreadDelegationSummary = {}
  const subThreadId = stringField(metadata.subThreadId, 120)
  if (subThreadId) {
    summary.subThreadId = subThreadId
    if (returnedSubThreadIds?.has(subThreadId)) summary.resultReturned = true
  }
  const parentProvider = providerField(metadata.parentProvider)
  if (parentProvider) summary.parentProvider = parentProvider
  const targetProvider = providerField(metadata.subThreadProvider)
  if (targetProvider) summary.targetProvider = targetProvider
  const title = stringField(metadata.subThreadTitle, 160)
  if (title) summary.title = title
  const promptPreview =
    stringField(metadata.delegationPromptPreview, 240) ||
    stringField(metadata.delegationPrompt, 240)
  if (promptPreview) summary.promptPreview = promptPreview
  if (metadata.returnResultToParent === true) summary.returnResultToParent = true
  return summary
}

function buildGuestReply(
  message: ChatMessage
): { summary: RemoteGuestReplySummary; speaker?: string } | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  if (metadata?.kind !== 'guestParticipantReply') return undefined
  const summary: RemoteGuestReplySummary = {}
  const provider = providerField(metadata.guestProvider)
  if (provider) summary.provider = provider
  const role = stringField(metadata.guestRole, 60)
  if (role) summary.role = role
  const model = stringField(metadata.guestModel, 120)
  if (model) summary.model = model
  const guestChatId = stringField(metadata.guestChatId, 120)
  if (guestChatId) summary.guestChatId = guestChatId
  // Graceful-degradation speaker for the existing provider-tinted label path
  // ("Provider / Role"), so even clients without a dedicated guest card tint +
  // attribute the reply instead of rendering a bare "System" row.
  let speaker: string | undefined
  if (provider) {
    let label = PROVIDER_LABELS[provider] ?? provider
    if (provider === 'ollama' && model) {
      const brand = matchOllamaBrand(model)
      if (brand) label = brand.providerLabel
    }
    speaker = role ? `${label} / ${role}` : label
  }
  return { summary, speaker }
}

/** The renderer's own `isEnsembleFanoutResultMessage` predicate (imported from
 * shared/, not mirrored): an assistant participant message stamped with a
 * non-empty lane id. Shared by the card builder and the tool-summary widening
 * so a row can never get fan-out tool activities without the fan-out card that
 * frames them (or vice versa). */
const isFanoutResultMessage = isEnsembleFanoutResultMessage

/** Ship at most this many lane blocks per card — the desktop's own collapsed
 * part limit (`COLLAPSED_FANOUT_PART_LIMIT`), tail-biased the same way. */
const REMOTE_FANOUT_PART_MAX = 24
/** Per-part tool-entry cap, matching the flat row `toolSummary` cap. */
const REMOTE_FANOUT_PART_TOOL_ENTRY_MAX = 12
/** Whole-lane tool-entry budget across every part — twice the flat cap, spent
 * newest-first. Parts past the budget ship count-only. */
const REMOTE_FANOUT_TOOL_ENTRY_TOTAL_MAX = 24
/** Expand-row fetches (the phone's "Show more", previewMax ≥ the expand
 * ceiling) are single-row snapshots, so the caps lift with the prose budget —
 * otherwise Show more could never restore the elided head of a long lane. */
const REMOTE_FANOUT_PART_EXPANDED_MAX = 96
const REMOTE_FANOUT_TOOL_ENTRY_TOTAL_EXPANDED_MAX = 96

/** Bounded wire form of a lane's interleaved output.
 *
 * The desktop pipeline groups adjacent tool messages BEFORE folding lanes, so
 * a burst of consecutive tool calls reaches its card as one block; the
 * projection folds raw fragments, so the same coalescing happens here.
 * Budgets are spent from the newest part backwards — on a phone the tail of a
 * lane is what the user is watching — and once the prose budget is exhausted
 * the remaining OLDER parts drop entirely (partCount still carries the truth)
 * rather than shipping an interleave with silent holes in the middle. */
function buildFanoutParts(
  message: ChatMessage,
  previewMax: number
): { parts: RemoteFanoutTranscriptPart[]; totalParts: number; hasToolsBlock: boolean } | undefined {
  const raw = readEnsembleFanoutTranscriptParts(message)
  if (raw.length === 0) return undefined
  const coalesced: EnsembleFanoutTranscriptPart[] = []
  for (const part of raw) {
    if (part.kind === 'content') {
      if (!part.content.trim()) continue
      coalesced.push(part)
      continue
    }
    const activities = presentableToolActivities(part.toolActivities)
    if (activities.length === 0) continue
    const previous = coalesced[coalesced.length - 1]
    if (previous?.kind === 'tools') {
      coalesced[coalesced.length - 1] = {
        ...previous,
        toolActivities: [...previous.toolActivities, ...activities]
      }
      continue
    }
    coalesced.push({ ...part, toolActivities: activities })
  }
  const totalParts = coalesced.length
  if (totalParts === 0) return undefined

  const expanded = previewMax >= REMOTE_IOS_ROW_EXPAND_MAX
  const tail = coalesced.slice(-(expanded ? REMOTE_FANOUT_PART_EXPANDED_MAX : REMOTE_FANOUT_PART_MAX))
  let contentBudget = Number.isFinite(previewMax) && previewMax > 0 ? previewMax : 0
  let toolEntryBudget = expanded
    ? REMOTE_FANOUT_TOOL_ENTRY_TOTAL_EXPANDED_MAX
    : REMOTE_FANOUT_TOOL_ENTRY_TOTAL_MAX
  const reversed: RemoteFanoutTranscriptPart[] = []
  for (let i = tail.length - 1; i >= 0; i -= 1) {
    const part = tail[i]
    if (part.kind === 'tools') {
      const wirePart: RemoteFanoutTranscriptPart = {
        id: part.id,
        kind: 'tools',
        activityCount: part.toolActivities.length,
        status: fanoutToolPartStatus(part.toolActivities)
      }
      const entryCount = Math.min(
        part.toolActivities.length,
        REMOTE_FANOUT_PART_TOOL_ENTRY_MAX,
        toolEntryBudget
      )
      if (entryCount > 0) {
        wirePart.tools = part.toolActivities.slice(0, entryCount).map(toolEntryFromActivity)
        toolEntryBudget -= entryCount
      }
      reversed.push(wirePart)
      continue
    }
    if (contentBudget <= 0) break
    const { preview, truncated } = sanitizePreview(part.content, contentBudget)
    if (!preview) break
    contentBudget -= preview.length
    reversed.push({ id: part.id, kind: 'content', preview, ...(truncated ? { truncated } : {}) })
  }
  reversed.reverse()
  return {
    parts: reversed,
    totalParts,
    // From the COALESCED truth, not the shipped tail: a tools block elided by
    // the budget still means the flat form would misorder this lane.
    hasToolsBlock: coalesced.some((part) => part.kind === 'tools')
  }
}

function buildFanoutResult(
  message: ChatMessage,
  previewMax: number
): RemoteEnsembleFanoutResult | undefined {
  if (!isFanoutResultMessage(message)) return undefined
  const metadata = message.metadata as Record<string, unknown>
  const laneId = stringField(metadata.ensembleLaneId, 120)
  if (!laneId) return undefined
  const result: RemoteEnsembleFanoutResult = { laneId }
  const participantId = stringField(metadata.ensembleParticipantId, 160)
  if (participantId) result.participantId = participantId
  const intent = metadata.ensembleLaneIntent
  if (intent === 'read' || intent === 'write' || intent === 'none') result.intent = intent
  const provider = providerField(metadata.ensembleProvider)
  if (provider) result.provider = provider
  const role = stringField(metadata.ensembleRole, 80)
  if (role) result.role = role
  const model = stringField(metadata.ensembleModel, 120)
  if (model) result.model = model
  const order = metadata.ensembleOrder
  if (typeof order === 'number' && Number.isFinite(order)) {
    result.order = Math.trunc(order)
  }
  const built = buildFanoutParts(message, previewMax)
  if (built) {
    // Parts carry their weight exactly when the interleave contains tool
    // blocks — the structure the flat form (prose→preview, tools→toolSummary)
    // actually destroys. A prose-only lane flattens LOSSLESSLY (the joined
    // preview keeps block order as paragraphs), so it ships neither parts nor
    // the flatten note.
    if (built.hasToolsBlock) {
      result.parts = built.parts
      if (built.totalParts > 1) result.partCount = built.totalParts
    }
  } else {
    // Metadata parts the reader rejected wholesale (foreign/malformed shape):
    // keep the honesty count so the card can still say it flattened.
    const parts = metadata.ensembleFanoutTranscriptParts
    if (Array.isArray(parts) && parts.length > 1) result.partCount = parts.length
  }
  return result
}

/** Upper bounds on a projected stderr snippet. The renderer already clamps to
 * 6 lines / 600 chars; these only stop a malformed or future metadata shape
 * from turning one failed run into an unbounded snapshot. */
const REMOTE_RUN_FAILURE_MAX_LINES = 8
const REMOTE_RUN_FAILURE_LINE_MAX_CHARS = 600

function buildRunFailure(message: ChatMessage): RemoteRunFailure | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  if (metadata?.kind !== 'providerRunFailure') return undefined
  const provider = providerField(metadata.provider)
  const exitCode =
    typeof metadata.exitCode === 'number' && Number.isFinite(metadata.exitCode)
      ? Math.trunc(metadata.exitCode)
      : undefined
  const lines: RemoteRunFailure['lines'] = []
  if (Array.isArray(metadata.lines)) {
    for (const raw of metadata.lines) {
      if (lines.length >= REMOTE_RUN_FAILURE_MAX_LINES) break
      if (!raw || typeof raw !== 'object') continue
      const record = raw as Record<string, unknown>
      const text = stringField(record.text, REMOTE_RUN_FAILURE_LINE_MAX_CHARS)
      if (!text) continue
      const timestamp = stringField(record.timestamp, 40)
      lines.push(timestamp ? { text, timestamp } : { text })
    }
  }
  // Headline is the card's only always-present label, so never let a missing
  // stamp render a blank alert — rebuild the desktop's own fallback wording.
  const providerLabel = provider ? PROVIDER_LABELS[provider] : 'Provider'
  const headline =
    stringField(metadata.headline, 200) ??
    (exitCode === 130 ? `${providerLabel} cancelled` : `${providerLabel} failed`)
  const failure: RemoteRunFailure = { headline, lines }
  if (provider) failure.provider = provider
  if (exitCode !== undefined) failure.exitCode = exitCode
  const failureAt = stringField(metadata.failureAt, 40) ?? stringField(message.timestamp, 40)
  if (failureAt) failure.failureAt = failureAt
  const hint = stringField(metadata.hint, 400)
  if (hint) failure.hint = hint
  return failure
}

/** Generous body cap for a projected plan — large enough that the overwhelming
 * majority of plans ship whole, bounded so a runaway plan can't bloat the
 * snapshot. Over-long plans set `bodyTruncated` so the client can offer a full
 * fetch instead of approving blind. */
const REMOTE_PROPOSED_PLAN_BODY_MAX = 2000
const PROPOSED_PLAN_STATUSES = new Set(['pending', 'approved', 'dismissed'])

/**
 * Project a Codex-style proposed plan from `metadata.proposedPlan`.
 * PRESENCE-detected on the `proposedPlan` object itself — UNLIKE the
 * subThreadReturn/guestReply/health builders, the renderer never stamps a
 * `metadata.kind` for a proposed plan (App.tsx capture), so gating on `kind`
 * here would silently never fire. Ensemble chats never carry a plan (the
 * renderer refuses to capture one for chatKind 'ensemble'); the ensembleRoundId
 * guard keeps the two platforms from diverging even if a future path writes it.
 */
function buildProposedPlan(message: ChatMessage): RemoteProposedPlan | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  const raw = metadata?.proposedPlan
  if (!raw || typeof raw !== 'object') return undefined
  // Mirror the single writer: the renderer only ever stamps metadata.proposedPlan
  // on an assistant turn, so a plan blob on a tool/system/user row is malformed —
  // don't render a phantom card from it.
  if (message.role !== 'assistant') return undefined
  if (typeof metadata?.ensembleRoundId === 'string' && metadata.ensembleRoundId.trim()) {
    return undefined
  }
  const plan = raw as Record<string, unknown>
  const status = typeof plan.status === 'string' ? plan.status : undefined
  if (!status || !PROPOSED_PLAN_STATUSES.has(status)) return undefined
  const title = stringField(plan.title, 160)
  const bodyRaw = typeof plan.body === 'string' ? plan.body : ''
  const { preview: bodyPreview, truncated } = sanitizePreview(bodyRaw, REMOTE_PROPOSED_PLAN_BODY_MAX)
  // Neither a usable title nor a body — nothing worth a card.
  if (!title && !bodyPreview) return undefined
  const artifactPath = stringField(plan.artifactPath, 260)
  const result: RemoteProposedPlan = {
    title: title ?? 'Proposed plan',
    bodyPreview,
    status: status as RemoteProposedPlan['status']
  }
  if (artifactPath) result.artifactPath = artifactPath
  if (truncated) result.bodyTruncated = true
  return result
}

/** A seat carries a whole configuration, none of it free text the user typed —
 * ids, a role name and two small integers. The caps are containment against a
 * malformed blob, not a preview budget. */
const REMOTE_SEAT_FIELD_MAX = 120
const REMOTE_SEAT_NUMBER_MAX = 999
const REMOTE_SEAT_GRANTS_MAX = 9999

/**
 * Project one side of a seat change. `provider` is the only required field:
 * without it there is no seat to draw, and a strip with a blank provider is
 * worse than the plain sentence the row already carries.
 *
 * Deliberately NOT `providerField`-validated: the seat is a RECORD of what the
 * round actually ran with, so a provider this build has since retired (or one a
 * newer Mac added) must still project. The client resolves an unknown provider
 * to a neutral dot and its raw name, which is the honest degradation.
 */
function buildSeatChangeSeat(raw: unknown): RemoteSeatChangeSeat | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const seat = raw as Record<string, unknown>
  const provider = stringField(seat.provider, REMOTE_SEAT_FIELD_MAX)
  if (!provider) return undefined
  const result: RemoteSeatChangeSeat = {
    provider,
    model: stringField(seat.model, REMOTE_SEAT_FIELD_MAX) ?? ''
  }
  const role = stringField(seat.role, REMOTE_SEAT_FIELD_MAX)
  if (role) result.role = role
  const seatNumber = boundedSeatCount(seat.seatNumber, 1, REMOTE_SEAT_NUMBER_MAX)
  if (seatNumber !== undefined) result.seatNumber = seatNumber
  const reasoningEffort = stringField(seat.reasoningEffort, REMOTE_SEAT_FIELD_MAX)
  if (reasoningEffort) result.reasoningEffort = reasoningEffort
  if (typeof seat.thinkingEnabled === 'boolean') result.thinkingEnabled = seat.thinkingEnabled
  const permissionPresetId = stringField(seat.permissionPresetId, REMOTE_SEAT_FIELD_MAX)
  if (permissionPresetId) result.permissionPresetId = permissionPresetId
  const grantsCount = boundedSeatCount(seat.grantsCount, 0, REMOTE_SEAT_GRANTS_MAX)
  if (grantsCount !== undefined) result.grantsCount = grantsCount
  const stageRole = stringField(seat.stageRole, REMOTE_SEAT_FIELD_MAX)
  if (stageRole) result.stageRole = stageRole
  const authority = stringField(seat.authority, REMOTE_SEAT_FIELD_MAX)
  if (authority) result.authority = authority
  return result
}

function boundedSeatCount(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const rounded = Math.trunc(value)
  if (rounded < min || rounded > max) return undefined
  return rounded
}

/**
 * Project the authoritative seat-change row from `metadata.seatChange`. Gated
 * on the writer's own stamp (role 'system' + `kind === 'ensembleSeatChange'` —
 * EnsembleOrchestrator.appendSeatChange is the single writer) so a seat blob on
 * any other row can never grow a phantom strip.
 *
 * A change with no resolvable AFTER seat projects nothing; a missing BEFORE
 * falls back to the after side, which is the same "nothing to roll"
 * degradation the close-out link applies to an unchanged seat.
 */
function buildSeatChange(message: ChatMessage): RemoteSeatChange | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  if (message.role !== 'system' || metadata?.kind !== 'ensembleSeatChange') return undefined
  const raw = metadata.seatChange
  if (!raw || typeof raw !== 'object') return undefined
  const payload = raw as Record<string, unknown>
  const participantId = stringField(payload.participantId, REMOTE_SEAT_FIELD_MAX)
  const after = buildSeatChangeSeat(payload.after)
  if (!participantId || !after) return undefined
  const before = buildSeatChangeSeat(payload.before) ?? after
  return {
    participantId,
    label: stringField(payload.label, REMOTE_SEAT_FIELD_MAX) ?? after.role ?? after.provider,
    before,
    after,
    appliedAt: stringField(payload.appliedAt, 40) ?? message.timestamp,
    // The shared coalescer already ORed the flag across the flurry; project
    // strictly `true` so the wire never carries a junk value.
    ...(payload.briefUpdated === true ? { briefUpdated: true as const } : {}),
    // Both boolean values are meaningful; project only real booleans and do
    // not truthiness-drop the Disabled (`false`) state.
    ...(typeof payload.enabledChangedTo === 'boolean'
      ? { enabledChangedTo: payload.enabledChangedTo }
      : {})
  }
}

/** Roster stacks per wire row. Far above any real roster (8-member channel
 * ceiling, ~50-seat ensembles at the extreme); the label keeps the true
 * count when this ever bounds. */
const REMOTE_SEAT_ROSTER_MAX = 64

/**
 * Project the roster-created stack from the SAME `metadata.seatChange`
 * carrier (both writers stamp `kind: 'ensembleSeatChange'`; the payload
 * shape is the discriminator, exactly as `isSeatRosterPayload` reads it —
 * `Array.isArray(seats)`, deliberately not truthiness, because this reads
 * persisted metadata). A roster payload has no `participantId`/`after`, so
 * `buildSeatChange` can never claim it and vice versa.
 */
function buildSeatRoster(message: ChatMessage): RemoteSeatRoster | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  if (message.role !== 'system' || metadata?.kind !== 'ensembleSeatChange') return undefined
  const raw = metadata.seatChange
  if (!raw || typeof raw !== 'object') return undefined
  const payload = raw as Record<string, unknown>
  if (!Array.isArray(payload.seats)) return undefined
  const seats: RemoteSeatRosterSeat[] = []
  for (const rawSeat of payload.seats) {
    if (seats.length >= REMOTE_SEAT_ROSTER_MAX) break
    const seat = buildSeatChangeSeat(rawSeat)
    if (!seat) continue
    const participantId =
      rawSeat && typeof rawSeat === 'object'
        ? stringField((rawSeat as Record<string, unknown>).participantId, REMOTE_SEAT_FIELD_MAX)
        : undefined
    seats.push(participantId ? { ...seat, participantId } : seat)
  }
  if (seats.length === 0) return undefined
  return {
    label: stringField(payload.label, REMOTE_SEAT_FIELD_MAX) ?? 'Ensemble roster applied',
    seats,
    appliedAt: stringField(payload.appliedAt, 40) ?? message.timestamp
  }
}

/**
 * Project the user-added-participant strip from the SAME `metadata.seatChange`
 * carrier. The discriminator is a single `seat` object (not an array and not
 * an `after` side), so `buildSeatChange` and `buildSeatRoster` can never claim
 * it.
 */
function buildSeatParticipantAdded(message: ChatMessage): RemoteSeatParticipantAdded | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  if (message.role !== 'system' || metadata?.kind !== 'ensembleSeatChange') return undefined
  const raw = metadata.seatChange
  if (!raw || typeof raw !== 'object') return undefined
  const payload = raw as Record<string, unknown>
  if (Array.isArray(payload.seats) || 'after' in payload) return undefined
  const participantId = stringField(payload.participantId, REMOTE_SEAT_FIELD_MAX)
  const seat = buildSeatChangeSeat(payload.seat)
  if (!participantId || !seat) return undefined
  return {
    participantId,
    label: stringField(payload.label, REMOTE_SEAT_FIELD_MAX) ?? seat.role ?? seat.provider,
    seat,
    appliedAt: stringField(payload.appliedAt, 40) ?? message.timestamp
  }
}

function buildCloseoutSeatLink(raw: unknown): RemoteCloseoutSeatLink | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const payload = raw as Record<string, unknown>
  const participantId = stringField(payload.participantId, REMOTE_SEAT_FIELD_MAX)
  const after = buildSeatChangeSeat(payload.after)
  if (!participantId || !after) return undefined
  const before = buildSeatChangeSeat(payload.before) ?? after
  return { participantId, before, after }
}

function buildCloseoutParticipantTable(
  metadata: Record<string, unknown> | undefined
): RemoteCloseoutParticipantTable | undefined {
  const raw = metadata?.closeoutParticipantTable
  if (!raw || typeof raw !== 'object') return undefined
  const table = raw as Record<string, unknown>
  if (!Array.isArray(table.rows)) return undefined
  const rows: RemoteCloseoutParticipantTable['rows'] = []
  for (const entry of table.rows) {
    if (!entry || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    const participantId = stringField(row.participantId, REMOTE_SEAT_FIELD_MAX)
    const seatText = stringField(row.seatText, 400) ?? ''
    const workLabel = stringField(row.workLabel, 120) ?? '—'
    const status = stringField(row.status, 40) ?? 'idle'
    if (!participantId) continue
    const projected: RemoteCloseoutParticipantTable['rows'][number] = {
      participantId,
      seatText,
      workLabel,
      status
    }
    const seatLink = buildCloseoutSeatLink(row.seatLink)
    if (seatLink) projected.seatLink = seatLink
    rows.push(projected)
  }
  if (rows.length === 0) return undefined
  return {
    rows,
    totalWorkLabel: stringField(table.totalWorkLabel, 120) ?? '—'
  }
}

function buildCloseoutSubThreads(
  metadata: Record<string, unknown> | undefined
): RemoteCloseoutSubThread[] | undefined {
  const raw = metadata?.closeoutSubagentDelegations
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const rows: RemoteCloseoutSubThread[] = []
  for (const entry of raw.slice(0, REMOTE_CLOSEOUT_SUBTHREAD_LIMIT)) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const subThreadId = stringField(record.subThreadId, 120)
    if (!subThreadId) continue
    const row: RemoteCloseoutSubThread = { subThreadId }
    const identitySeed = stringField(record.identitySeed, 120)
    if (identitySeed) row.identitySeed = identitySeed
    const title = stringField(record.title, 160)
    if (title) row.title = title
    const provider = stringField(record.provider, 40)
    if (provider) row.provider = provider
    const parentProvider = stringField(record.parentProvider, 40)
    if (parentProvider) row.parentProvider = parentProvider
    const status = stringField(record.status, 24)
    if (status) row.status = status
    rows.push(row)
  }
  return rows.length ? rows : undefined
}

function buildCloseoutCommits(
  metadata: Record<string, unknown> | undefined
): RemoteCloseoutCommit[] | undefined {
  const raw = metadata?.closeoutCommits
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const commits: RemoteCloseoutCommit[] = []
  for (const entry of raw.slice(0, REMOTE_CLOSEOUT_COMMIT_LIMIT)) {
    if (!entry || typeof entry !== 'object') continue
    const commit = entry as Record<string, unknown>
    const hash = stringField(commit.hash, 64)
    if (!hash) continue
    const projected: RemoteCloseoutCommit = { hash }
    const subject = stringField(commit.subject, 240)
    if (subject) projected.subject = subject
    const stats = stringField(commit.stats, 120)
    if (stats) projected.stats = stats
    const participantId = stringField(commit.participantId, REMOTE_SEAT_FIELD_MAX)
    if (participantId) projected.participantId = participantId
    const seatLink = buildCloseoutSeatLink(commit.seatLink)
    if (seatLink) projected.seatLink = seatLink
    const files = buildCloseoutCommitFiles(commit.files)
    if (files) projected.files = files
    commits.push(projected)
  }
  return commits.length > 0 ? commits : undefined
}

function buildCloseoutCommitFiles(
  raw: unknown
): RemoteCloseoutCommitFile[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const files: RemoteCloseoutCommitFile[] = []
  for (const entry of raw.slice(0, REMOTE_CLOSEOUT_FILE_CHANGES_LIMIT)) {
    if (!entry || typeof entry !== 'object') continue
    const file = entry as Record<string, unknown>
    const path = stringField(file.path, 260)
    if (!path) continue
    const projected: RemoteCloseoutCommitFile = { path }
    if (typeof file.additions === 'number' && Number.isFinite(file.additions)) {
      projected.additions = file.additions
    }
    if (typeof file.deletions === 'number' && Number.isFinite(file.deletions)) {
      projected.deletions = file.deletions
    }
    const hunks = stringField(file.hunks, 8000)
    if (hunks) projected.hunks = hunks
    files.push(projected)
  }
  return files.length > 0 ? files : undefined
}

function clipCloseoutFilePath(path: string): string {
  return path.length > 200 ? `…${path.slice(-199)}` : path
}

function buildCloseoutFileChangeOwners(
  raw: unknown
): RemoteCloseoutFileChange['owners'] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const owners: NonNullable<RemoteCloseoutFileChange['owners']> = []
  for (const entry of raw.slice(0, 8)) {
    if (!entry || typeof entry !== 'object') continue
    const owner = entry as Record<string, unknown>
    const projected: NonNullable<RemoteCloseoutFileChange['owners']>[number] = {}
    const provider = stringField(owner.provider, 40)
    if (provider) projected.provider = provider
    const participantId = stringField(owner.participantId, REMOTE_SEAT_FIELD_MAX)
    if (participantId) projected.participantId = participantId
    const role = stringField(owner.role, REMOTE_SEAT_FIELD_MAX)
    if (role) projected.role = role
    if (typeof owner.order === 'number' && Number.isFinite(owner.order)) {
      projected.order = Math.floor(owner.order)
    }
    if (Object.keys(projected).length === 0) continue
    owners.push(projected)
  }
  return owners.length > 0 ? owners : undefined
}

function buildCloseoutFileChanges(
  metadata: Record<string, unknown> | undefined
): RemoteCloseoutFileChange[] | undefined {
  const raw = metadata?.closeoutFileChanges
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const files: RemoteCloseoutFileChange[] = []
  for (const entry of raw.slice(0, REMOTE_CLOSEOUT_FILE_CHANGES_LIMIT)) {
    if (!entry || typeof entry !== 'object') continue
    const file = entry as Record<string, unknown>
    const pathRaw = stringField(file.path, 2000)
    const status = stringField(file.status, 40)
    if (!pathRaw || !status) continue
    const projected: RemoteCloseoutFileChange = {
      path: clipCloseoutFilePath(pathRaw),
      status
    }
    if (typeof file.additions === 'number' && Number.isFinite(file.additions)) {
      projected.additions = Math.max(0, Math.floor(file.additions))
    }
    if (typeof file.deletions === 'number' && Number.isFinite(file.deletions)) {
      projected.deletions = Math.max(0, Math.floor(file.deletions))
    }
    const owners = buildCloseoutFileChangeOwners(file.owners)
    if (owners) projected.owners = owners
    files.push(projected)
  }
  return files.length > 0 ? files : undefined
}

/**
 * Project an ask_user_question prompt from its asking message. The renderer
 * stamps `metadata.kind === 'agentQuestion'` (+ questionId / agentQuestion /
 * agentQuestionOptions / agentQuestionContext) ONLY on the asking SYSTEM message
 * (App.tsx capture), so gate on role==='system' && that kind. promptId is the
 * registry questionId — the inline card resolves the same parked tool the banner
 * does. Options are capped at 4 (the tool's ceiling).
 */
/**
 * The remote twin of the renderer's `seatFromChatRun`: both provider AND
 * model required (an empty model renders as a seat with no model rather than
 * the absent seat it actually is), stageRole carried, authority never claimed.
 */
function questionSeatFromRun(run: ChatRun): RemoteSeatChangeSeat | undefined {
  const snapshot = run?.ensembleSeatSnapshot
  if (!snapshot) return undefined
  const provider = stringField(snapshot.provider, REMOTE_SEAT_FIELD_MAX)
  const model = stringField(snapshot.model, REMOTE_SEAT_FIELD_MAX)
  if (!provider || !model) return undefined
  const result: RemoteSeatChangeSeat = { provider, model }
  const role = stringField(run.ensembleRole, REMOTE_SEAT_FIELD_MAX)
  if (role) result.role = role
  const seatNumber = boundedSeatCount(run.ensembleOrder, 1, REMOTE_SEAT_NUMBER_MAX)
  if (seatNumber !== undefined) result.seatNumber = seatNumber
  const stageRole = stringField(run.ensembleStageRole, REMOTE_SEAT_FIELD_MAX)
  if (stageRole) result.stageRole = stageRole
  const reasoningEffort = stringField(snapshot.reasoningEffort, REMOTE_SEAT_FIELD_MAX)
  if (reasoningEffort) result.reasoningEffort = reasoningEffort
  if (typeof snapshot.thinkingEnabled === 'boolean') {
    result.thinkingEnabled = snapshot.thinkingEnabled
  }
  // Seal before config, exactly as the renderer does. The snapshot's preset is
  // what the seat was CONFIGURED as; `permissionPosture.presetId` is the signed
  // value the run actually executed under. Reading config here would have let
  // the phone inherit the desktop's wrong badge — a lane sealed read_only
  // wearing its roster's wider tier. Falls back to the snapshot so rows
  // predating recorded postures still project nothing rather than a guess.
  const permissionPresetId = run.permissionPosture?.signaturePresent
    ? stringField(run.permissionPosture.presetId, REMOTE_SEAT_FIELD_MAX)
    : stringField(run.permissionPosture?.presetId, REMOTE_SEAT_FIELD_MAX) ||
      stringField(snapshot.configuredPermissionPresetId, REMOTE_SEAT_FIELD_MAX)
  if (permissionPresetId) result.permissionPresetId = permissionPresetId
  return result
}

function buildAgentQuestion(
  message: ChatMessage,
  answers?: RemoteAgentQuestionAnswers,
  questionSeatsByRunId?: ReadonlyMap<string, RemoteSeatChangeSeat>
): RemoteAgentQuestion | undefined {
  const metadata = message.metadata as Record<string, unknown> | undefined
  if (message.role !== 'system' || metadata?.kind !== 'agentQuestion') return undefined
  const promptId = typeof metadata.questionId === 'string' ? metadata.questionId.trim() : ''
  const question = stringField(metadata.agentQuestion, 600)
  if (!promptId || !question) return undefined
  const result: RemoteAgentQuestion = { promptId, question }
  const rawOptions = metadata.agentQuestionOptions
  if (Array.isArray(rawOptions)) {
    const options = rawOptions
      .map((option) => stringField(option, 200))
      .filter((option): option is string => Boolean(option))
      .slice(0, 4)
    if (options.length) result.options = options
  }
  const context = stringField(metadata.agentQuestionContext, 600)
  if (context) result.context = context
  // Absent index (older callers) leaves outcome undefined, which the phone
  // reads as pending — the behaviour before this field existed.
  if (answers) {
    const settled = answers.get(message.id)
    if (settled) {
      result.answer = settled.answer
      result.isCustomAnswer = settled.isCustomAnswer
      result.replyRowId = settled.replyRowId
      result.outcome = 'answered'
    } else {
      // No reply row: either still open, dismissed, or timed out. Dismissal and
      // the timeout both append nothing, so the transcript cannot separate the
      // three — say only what is true here and let the phone's registry decide.
      result.outcome = 'unanswered'
    }
  }
  const seat = message.runId ? questionSeatsByRunId?.get(message.runId) : undefined
  if (seat) result.seat = seat
  return result
}

const REMOTE_MEDIA_SOURCES = new Set<TranscriptMediaSource>([
  'generated',
  'workspace_path',
  'upload',
  'tool_result'
])
const REMOTE_MEDIA_FORMATS = new Set<TranscriptMediaFormat>(['raster', 'svg', 'container'])
const REMOTE_MEDIA_KINDS = new Set<TranscriptMediaKind>(['image', 'audio', 'video'])
const REMOTE_MEDIA_STATUSES = new Set<TranscriptMediaStatus>([
  'available',
  'missing',
  'denied',
  'unsafe_svg',
  'too_large',
  'unsupported'
])
const REMOTE_THUMBNAIL_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const REMOTE_MEDIA_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/svg+xml',
  // Audio/video (S0d) — projected so iOS shows a poster thumbnail (the poster
  // itself is still a raster image, gated by REMOTE_THUMBNAIL_MIME_TYPES). Real
  // playback fetch is S6; no path/bytes are carried to the phone here.
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/flac',
  'audio/x-flac',
  'video/mp4',
  'video/quicktime',
  'video/webm'
])
const REMOTE_MAX_MEDIA_REFS_PER_ROW = 8
const REMOTE_MAX_MEDIA_THUMB_BASE64 = 180_000

function positiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : undefined
}

function validRemoteThumbnail(raw: unknown): TranscriptMediaThumbnail | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const dataBase64 = typeof record.dataBase64 === 'string' ? record.dataBase64 : ''
  const mimeType = typeof record.mimeType === 'string' ? record.mimeType.toLowerCase() : ''
  if (!dataBase64 || dataBase64.length > REMOTE_MAX_MEDIA_THUMB_BASE64) return undefined
  if (!REMOTE_THUMBNAIL_MIME_TYPES.has(mimeType)) return undefined
  const thumbnail: TranscriptMediaThumbnail = { dataBase64, mimeType }
  const width = positiveNumber(record.width)
  const height = positiveNumber(record.height)
  if (width !== undefined) thumbnail.width = width
  if (height !== undefined) thumbnail.height = height
  return thumbnail
}

function buildRowMedia(metadata: Record<string, unknown> | undefined): RemoteThreadRowMedia[] {
  const rawRefs = metadata?.mediaRefs
  if (!Array.isArray(rawRefs)) return []
  const media: RemoteThreadRowMedia[] = []
  for (const raw of rawRefs) {
    if (media.length >= REMOTE_MAX_MEDIA_REFS_PER_ROW) break
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const record = raw as Record<string, unknown>
    const kind = record.kind as TranscriptMediaKind
    if (!REMOTE_MEDIA_KINDS.has(kind)) continue
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    const name = typeof record.name === 'string' ? record.name.trim() : ''
    const mimeType = typeof record.mimeType === 'string' ? record.mimeType.trim().toLowerCase() : ''
    const source = record.source as TranscriptMediaSource
    const format = record.format as TranscriptMediaFormat
    if (!id || !name || !REMOTE_MEDIA_SOURCES.has(source)) continue
    if (!REMOTE_MEDIA_FORMATS.has(format)) continue
    if (!REMOTE_MEDIA_MIME_TYPES.has(mimeType)) continue
    const status = record.status as TranscriptMediaStatus | undefined
    if (status !== undefined && !REMOTE_MEDIA_STATUSES.has(status)) continue
    const item: RemoteThreadRowMedia = {
      id,
      kind,
      format,
      source,
      name,
      mimeType,
      status: status || 'available'
    }
    const alt = typeof record.alt === 'string' ? record.alt.trim() : ''
    const caption = typeof record.caption === 'string' ? record.caption.trim() : ''
    const width = positiveNumber(record.width)
    const height = positiveNumber(record.height)
    const byteLength = positiveNumber(record.byteLength)
    const durationMs = positiveNumber(record.durationMs)
    const codecs = typeof record.codecs === 'string' ? record.codecs.trim().slice(0, 40) : ''
    const thumbnail = validRemoteThumbnail(record.thumbnail)
    if (alt) item.alt = alt
    if (caption) item.caption = caption
    if (width !== undefined) item.width = width
    if (height !== undefined) item.height = height
    if (byteLength !== undefined) item.byteLength = byteLength
    if (durationMs !== undefined) item.durationMs = durationMs
    if (codecs) item.codecs = codecs
    if (thumbnail) item.thumbnail = thumbnail
    media.push(item)
  }
  return media
}

function buildToolActivityMedia(message: ChatMessage): RemoteThreadRowMedia[] {
  if (!Array.isArray(message.toolActivities) || message.toolActivities.length === 0) return []
  const mediaRefs = message.toolActivities.flatMap((activity) => {
    const blocks = extractMcpImageBlocksFromRawResult(activity.rawResultEvent)
    if (blocks.length === 0) return []
    return createToolResultMediaRefs({
      messageId: `${message.id}:${activity.id}`,
      runId: message.runId,
      toolName: activity.displayName || activity.toolName,
      blocks,
      maxRefs: REMOTE_MAX_MEDIA_REFS_PER_ROW
    })
  })
  return buildRowMedia({ mediaRefs })
}

/** Seat identity for ensemble SYSTEM rows (participant yielded/skipped/failed
 * status codas, side messages, compaction notices). The orchestrator stamps
 * `ensembleProvider`/`ensembleRole` (and compaction's `displayParticipantLabel`)
 * at event time, so the label is FROZEN — a later seat rename does not rewrite
 * history, which is exactly the renamed-from identity iOS needs. Assistant rows
 * are untouched: the bridge's `ensembleSpeakerForMessage` resolver owns those
 * (it returns undefined for system rows, and the projectRemoteThread caller
 * never clears a speaker buildRow seeded). */
function ensembleSystemSeatLabel(
  metadata: Record<string, unknown> | undefined
): string | undefined {
  if (!metadata) return undefined
  const frozen = stringField(metadata.displayParticipantLabel, 120)
  if (frozen) return frozen
  const provider = providerField(metadata.ensembleProvider)
  if (!provider) return undefined
  let label = PROVIDER_LABELS[provider]
  const model = stringField(metadata.ensembleModel, 120)
  if (provider === 'ollama' && model) {
    const brand = matchOllamaBrand(model)
    if (brand) label = brand.providerLabel
  }
  const role = stringField(metadata.ensembleRole, 80)
  return role ? `${label} / ${role}` : label
}

function messageProviderHueClass(
  metadata: Record<string, unknown> | undefined
): string | undefined {
  if (!metadata) return undefined
  // Blackboard calls intentionally carry no `ensembleProvider`: that field
  // would make iOS render a seat-name speaker header. Preserve provider
  // attribution through the validated glyph/row hue alone.
  if (isBlackboardChangePayload(metadata.blackboardChange)) {
    return metadata.blackboardChange.displayHueClass
  }
  const provider =
    providerField(metadata.ensembleProvider) || providerField(metadata.guestProvider)
  if (!provider) return undefined
  const model =
    stringField(metadata.ensembleModel, 120) || stringField(metadata.guestModel, 120)
  return resolveHealthEntryPresentation(
    provider,
    model,
    PROVIDER_LABELS[provider] ?? provider
  ).displayHueClass
}

function ensembleParticipantIdForMessage(message: ChatMessage): string | undefined {
  const direct = stringField(message.metadata?.ensembleParticipantId, 160)
  if (direct) return direct
  for (const activity of message.toolActivities || []) {
    const activityParticipantId = stringField(activity.metadata?.ensembleParticipantId, 160)
    if (activityParticipantId) return activityParticipantId
  }
  return undefined
}

function buildMessageFeedback(message: ChatMessage): RemoteMessageFeedback | undefined {
  if (message.role !== 'assistant' || message.metadata?.kind === 'channelInbound') return undefined
  const raw = message.metadata?.feedback
  if (!raw || (raw.vote !== 'up' && raw.vote !== 'down')) return undefined
  const at = Number(raw.at)
  if (!Number.isFinite(at) || at < 0) return undefined
  const feedback: RemoteMessageFeedback = { vote: raw.vote, at }
  const reason = stringField(raw.reason, 80)
  const note = stringField(raw.note, 1000)
  if (reason) feedback.reason = reason
  if (note) feedback.note = note
  return feedback
}

function buildRow(
  message: ChatMessage,
  previewMax: number,
  attentionKind: RemoteAttentionKind | null,
  fallbackPooledAgentIdentity?: RemotePooledAgentIdentity,
  questionAnswers?: RemoteAgentQuestionAnswers,
  runProviderHueClasses?: ReadonlyMap<string, string>,
  returnedSubThreadIds?: ReadonlySet<string>,
  questionSeatsByRunId?: ReadonlyMap<string, RemoteSeatChangeSeat>
): RemoteThreadRow {
  const threadMessage = buildThreadMessage(message)
  const peopleContribution = buildPeopleContribution(message)
  const subThreadReturn = buildSubThreadReturn(message)
  const subThreadDelegation = buildSubThreadDelegation(message, returnedSubThreadIds)
  const guestReply = buildGuestReply(message)
  const feedback = buildMessageFeedback(message)
  const { preview, truncated } = sanitizePreview(subThreadReturn?.body ?? message.content, previewMax)
  const row: RemoteThreadRow = {
    id: message.id,
    role: message.role,
    kind: attentionKind ? 'attention' : classifyRemoteKind(message),
    preview,
    truncated,
    timestamp: message.timestamp
  }
  if (typeof message.runId === 'string') row.runId = message.runId
  const metadata = message.metadata as Record<string, unknown> | undefined
  const noticeKind = distinguishedNoticeKind(metadata)
  if (noticeKind) row.noticeKind = noticeKind
  const ensembleParticipantId = ensembleParticipantIdForMessage(message)
  if (ensembleParticipantId) row.ensembleParticipantId = ensembleParticipantId
  const providerHueClass =
    messageProviderHueClass(metadata) ||
    (message.runId && message.role !== 'user' && message.role !== 'system'
      ? runProviderHueClasses?.get(message.runId)
      : undefined)
  if (providerHueClass) row.providerHueClass = providerHueClass
  if (metadata?.kind === TASKWRAITH_CLOSEOUT_KIND) {
    row.isCloseout = true
    row.speaker = 'TaskWraith'
    const closeoutRoundId = stringField(metadata.closeoutRoundId, 160)
    if (closeoutRoundId) row.closeoutRoundId = closeoutRoundId
    const closeoutScope = metadata.closeoutScope
    if (closeoutScope === 'run' || closeoutScope === 'ensembleRound') {
      row.closeoutScope = closeoutScope
    } else if (closeoutRoundId) {
      // Historical round close-outs predate the explicit scope stamp, but
      // `closeoutRoundId` itself is unambiguous round authority.
      row.closeoutScope = 'ensembleRound'
    }
    const closeoutStatus = stringField(metadata.closeoutStatus, 80)
    if (closeoutStatus) row.closeoutStatus = closeoutStatus
    const closeoutDurationMs = positiveNumber(metadata.closeoutDurationMs)
    if (closeoutDurationMs) row.closeoutDurationMs = closeoutDurationMs
    // Associate an ensemble-ROUND close-out with its round so the iOS
    // completion (Task-complete) card anchors AFTER the close-out, not before
    // it. A round close-out carries `closeoutRoundId` (not `ensembleRoundId`),
    // so it would otherwise project round-less; iOS anchors the card to the
    // round's last *tagged* row, and an untagged close-out then renders after
    // the card. Run-scoped close-outs already carry the run's `runId`, so they
    // are the run's last row and need no help here.
    if (closeoutRoundId) {
      row.ensembleRoundId = closeoutRoundId
    }
    // Epic-stack tables live on the close-out row so Task-complete can render
    // Participants → File changes → Commits without reparsing markdown.
    const participantTable = buildCloseoutParticipantTable(metadata)
    if (participantTable) row.closeoutParticipantTable = participantTable
    const fileChanges = buildCloseoutFileChanges(metadata)
    if (fileChanges) row.closeoutFileChanges = fileChanges
    const closeoutFileChangesTotal = positiveNumber(metadata.closeoutFileChangesTotal)
    if (closeoutFileChangesTotal && closeoutFileChangesTotal > (fileChanges?.length || 0)) {
      row.closeoutFileChangesTotal = closeoutFileChangesTotal
    }
    const commits = buildCloseoutCommits(metadata)
    if (commits) row.closeoutCommits = commits
    const subThreads = buildCloseoutSubThreads(metadata)
    if (subThreads) row.closeoutSubThreads = subThreads
  }
  const rowMedia = [...buildRowMedia(metadata), ...buildToolActivityMedia(message)].slice(
    0,
    REMOTE_MAX_MEDIA_REFS_PER_ROW
  )
  if (rowMedia.length > 0) {
    row.media = rowMedia
  }
  if (
    !row.closeoutRoundId &&
    typeof metadata?.ensembleRoundId === 'string' &&
    metadata.ensembleRoundId.trim()
  ) {
    row.ensembleRoundId = metadata.ensembleRoundId
  }
  const pooledAgentIdentity =
    buildPooledAgentIdentity(metadata) ||
    ((message.role === 'assistant' || message.role === 'tool')
      ? fallbackPooledAgentIdentity
      : undefined)
  if (pooledAgentIdentity) {
    row.pooledAgentIdentity = pooledAgentIdentity
    row.speaker = pooledAgentIdentity.nickname
  }
  const imagePaths = metadata?.imagePaths
  if (Array.isArray(imagePaths) && imagePaths.length > 0) {
    row.imageAttachmentCount = imagePaths.length
  }
  const imageAttachments = metadata?.imageAttachments
  if (
    row.imageAttachmentCount === undefined &&
    Array.isArray(imageAttachments) &&
    imageAttachments.length > 0
  ) {
    row.imageAttachmentCount = imageAttachments.length
  }
  const imageThumbnails = metadata?.imageThumbnails
  if (Array.isArray(imageThumbnails) && imageThumbnails.length > 0) {
    const validThumbs = imageThumbnails
      .filter(
        (t): t is { dataBase64: string; mimeType: string; width?: number; height?: number } => {
          if (!t || typeof t !== 'object') return false
          const rec = t as Record<string, unknown>
          return typeof rec.dataBase64 === 'string' && rec.dataBase64.length > 0
        }
      )
      .slice(0, 2)
      .map((t) => ({
        dataBase64: t.dataBase64,
        mimeType: typeof t.mimeType === 'string' ? t.mimeType : 'image/jpeg',
        ...(typeof t.width === 'number' ? { width: t.width } : {}),
        ...(typeof t.height === 'number' ? { height: t.height } : {})
      }))
    if (validThumbs.length > 0) {
      row.imageThumbnails = validThumbs
      // Keep the count consistent even if only thumbnails were persisted.
      if (row.imageAttachmentCount === undefined) {
        row.imageAttachmentCount = validThumbs.length
      }
    }
  }
  if (rowMedia.length > 0) {
    if (row.imageAttachmentCount === undefined) {
      row.imageAttachmentCount = rowMedia.length
    }
    if (!row.imageThumbnails?.length) {
      const mediaThumbs = rowMedia
        .map((media) => media.thumbnail)
        .filter((thumb): thumb is TranscriptMediaThumbnail => Boolean(thumb))
        .slice(0, 2)
      if (mediaThumbs.length > 0) {
        row.imageThumbnails = mediaThumbs
      }
    }
  }
  const toolSummary = buildToolSummary(message)
  if (toolSummary) row.toolSummary = toolSummary
  const thinking = buildThinkingTrace(message, previewMax)
  if (thinking) row.thinking = thinking
  const participantHealth = buildParticipantHealth(message)
  if (participantHealth) row.participantHealth = participantHealth
  if (threadMessage) {
    row.threadMessage = {
      ...threadMessage,
      ...(threadMessage.truncated || truncated ? { truncated: true } : {})
    }
  }
  if (peopleContribution) row.peopleContribution = peopleContribution
  if (message.role === 'assistant' && metadata?.kind !== 'channelInbound') {
    row.feedbackEligible = true
  }
  if (feedback) row.feedback = feedback
  if (subThreadReturn) row.subThreadReturn = subThreadReturn.summary
  if (subThreadDelegation) row.subThreadDelegation = subThreadDelegation
  if (guestReply) {
    row.guestReply = guestReply.summary
    // soloSpeakerForMessage skips system rows, so the caller never sets a
    // speaker for a guest reply — seed it here (the caller only overwrites
    // when its own resolver returns a truthy speaker, never clears this).
    if (guestReply.speaker) row.speaker = guestReply.speaker
  }
  // C4 (iOS transcript parity): ensemble system rows (yielded/skipped/failed
  // status codas, side messages, compaction notices) carry seat identity in
  // metadata but previously projected speaker-less, so iOS rendered a generic
  // "System" header. Seed the frozen-at-stamp-time seat label; the closeout /
  // pooled-agent / guest speakers above win, and the caller's resolver never
  // clears a seeded speaker.
  if (
    !row.speaker &&
    (message.role === 'system' ||
      (message.role === 'tool' && isTeamRoundId(metadata?.ensembleRoundId)))
  ) {
    const seatLabel = ensembleSystemSeatLabel(metadata)
    if (seatLabel) row.speaker = seatLabel
  }
  const proposedPlan = buildProposedPlan(message)
  if (proposedPlan) row.proposedPlan = proposedPlan
  const seatChange = buildSeatChange(message)
  if (seatChange) row.seatChange = seatChange
  const seatRoster = buildSeatRoster(message)
  if (seatRoster) row.seatRoster = seatRoster
  const seatParticipantAdded = buildSeatParticipantAdded(message)
  if (seatParticipantAdded) row.seatParticipantAdded = seatParticipantAdded
  if (metadata?.kind === 'contextCompaction') {
    // Mirror the renderer's mapping (ContextCompactionCard): 'failed' and
    // 'started' pass through, anything else — including record kinds a
    // future Mac writes that this build has never seen — reads 'completed'.
    const recordKind =
      metadata.contextCompaction && typeof metadata.contextCompaction === 'object'
        ? (metadata.contextCompaction as { kind?: unknown }).kind
        : undefined
    row.contextCompaction = {
      phase: recordKind === 'failed' ? 'failed' : recordKind === 'started' ? 'started' : 'completed'
    }
  }
  const agentQuestion = buildAgentQuestion(message, questionAnswers, questionSeatsByRunId)
  if (agentQuestion) row.agentQuestion = agentQuestion
  const fanoutResult = buildFanoutResult(message, previewMax)
  if (fanoutResult) row.fanoutResult = fanoutResult
  const runFailure = buildRunFailure(message)
  if (runFailure) row.runFailure = runFailure
  if (attentionKind) {
    row.attention = {
      kind: attentionKind,
      promptPreview: sanitizePreview(message.content, previewMax).preview
    }
  }
  return row
}

function parseTime(value?: string): number {
  if (!value) return NaN
  const t = Date.parse(value)
  return Number.isFinite(t) ? t : NaN
}

/** Best-effort run summary from the most recent run. */
export function buildRunSummary(
  runs: ChatRun[] | undefined,
  costDisplay?: RemoteCostDisplayOptions,
  messages?: ChatMessage[]
): RemoteRunSummary | undefined {
  if (!Array.isArray(runs) || runs.length === 0) return undefined
  const last = runs[runs.length - 1]
  // An ensemble round dispatches one run per participant (all sharing an
  // `ensembleRoundId`). The headline Task-complete card renders at the round
  // boundary, so it must reflect the WHOLE round — summed tokens/cost, unioned
  // file changes, the round's wall-clock span — not just whichever participant
  // finished last. Continuous ensembles (many rounds) made the last-only tally
  // badly understate the round.
  if (last && typeof last.ensembleRoundId === 'string' && last.ensembleRoundId) {
    const roundRuns = runs.filter(
      (run) => typeof run?.runId === 'string' && run.ensembleRoundId === last.ensembleRoundId
    )
    if (roundRuns.length > 1) {
      const aggregate = summarizeEnsembleRound(roundRuns, costDisplay, messages)
      if (aggregate) return aggregate
    }
  }
  return summarizeRun(last, costDisplay, messages)
}

/** Per-run projection — powers the per-run Task-complete cards. */
export function summarizeRun(
  run: ChatRun | undefined,
  costDisplay?: RemoteCostDisplayOptions,
  messages?: ChatMessage[]
): RemoteRunSummary | undefined {
  if (!run || typeof run.runId !== 'string') return undefined
  const summary: RemoteRunSummary = { runId: run.runId }
  if (run.ensembleRoundId) summary.ensembleRoundId = run.ensembleRoundId
  if (run.ensembleParticipantId) summary.ensembleParticipantId = run.ensembleParticipantId
  if (run.ensembleRole) summary.ensembleRole = run.ensembleRole
  if (typeof run.ensembleOrder === 'number' && Number.isFinite(run.ensembleOrder)) {
    summary.ensembleOrder = run.ensembleOrder
  }
  if (run.provider) summary.provider = run.provider
  const model = run.actualModel || run.requestedModel
  if (model) summary.model = model
  if (run.status) summary.status = run.status
  if (typeof run.exitCode === 'number') summary.exitCode = run.exitCode
  if (run.startedAt) summary.startedAt = run.startedAt
  if (run.endedAt) summary.endedAt = run.endedAt
  const started = parseTime(run.startedAt)
  const ended = parseTime(run.endedAt)
  if (Number.isFinite(started) && Number.isFinite(ended) && ended >= started) {
    summary.durationMs = ended - started
  }
  // `stats` is loosely typed; pull token/cost telemetry where exposed
  // (canonical keys per the desktop usage aggregator: inputTokens /
  // outputTokens / totalTokens; cost via cost_usd / total_cost_usd).
  const stats = run.stats as Record<string, unknown> | undefined
  if (stats) {
    const usage = extractRemoteUsageCounts(stats)
    if (usage.inputTokens > 0) summary.tokensIn = usage.inputTokens
    if (usage.outputTokens > 0) summary.tokensOut = usage.outputTokens
    if (usage.totalTokens > 0) summary.totalTokens = usage.totalTokens
    const { usd: costUsd, estimated: costEstimated } = extractRunCostUsd(run, costDisplay)
    if (costUsd > 0) {
      const formatted = formatRemoteCost(costUsd, costDisplay)
      if (formatted) summary.costText = costEstimated ? `~${formatted}` : formatted
    }
  }
  const fileChanges = summarizeRunFileChanges(run, messages)
  if (fileChanges) summary.fileChanges = fileChanges
  return summary
}

/** Numeric run cost in USD + whether it was estimated (vs reported). Shared by
 * the per-run summary and the ensemble-round fold so costs can be summed before
 * formatting. Mirrors summarizeRun's cost logic exactly. */
function extractRunCostUsd(
  run: ChatRun | undefined,
  costDisplay?: RemoteCostDisplayOptions
): { usd: number; estimated: boolean } {
  if (!run) return { usd: 0, estimated: false }
  const stats = run.stats as Record<string, unknown> | undefined
  if (!stats) return { usd: 0, estimated: false }
  const num = (...keys: string[]): number | undefined => {
    for (const key of keys) {
      const v = stats[key]
      if (typeof v === 'number' && Number.isFinite(v)) return v
      if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
    }
    return undefined
  }
  const explicit = num('cost_usd', 'total_cost_usd', 'costUsd', 'totalCostUsd')
  if (explicit !== undefined && explicit > 0) return { usd: explicit, estimated: false }
  const usage = extractRemoteUsageCounts(stats)
  const statsRateModel =
    typeof stats._taskwraith_cost_rate_model === 'string'
      ? stats._taskwraith_cost_rate_model.trim()
      : ''
  const model = statsRateModel || run.actualModel || run.requestedModel
  const estimated = estimateRemoteRunCostUsd(costDisplay, run.provider, model, usage)
  return estimated > 0 ? { usd: estimated, estimated: true } : { usd: 0, estimated: false }
}

function buildConversationCostSummary(
  runs: ChatRun[] | undefined,
  costDisplay?: RemoteCostDisplayOptions
): { usd: number; text: string; estimated: boolean } | undefined {
  if (!Array.isArray(runs) || runs.length === 0) return undefined
  let costUsd = 0
  let anyEstimated = false
  for (const run of runs) {
    const { usd, estimated } = extractRunCostUsd(run, costDisplay)
    if (usd <= 0) continue
    costUsd += usd
    if (estimated) anyEstimated = true
  }
  if (costUsd <= 0) return undefined
  const formatted = formatRemoteCost(costUsd, costDisplay)
  if (!formatted) return undefined
  return { usd: costUsd, text: anyEstimated ? `~${formatted}` : formatted, estimated: anyEstimated }
}

/** Fold every participant run of one ensemble round into a single headline
 * summary. Tokens and cost are SUMMED across participants, file changes are
 * UNIONED, and the duration spans the whole round (earliest start → latest
 * end). The round-boundary (last) run supplies the representative
 * runId/provider/model/status/exitCode. */
export function summarizeEnsembleRound(
  roundRuns: ChatRun[],
  costDisplay?: RemoteCostDisplayOptions,
  messages?: ChatMessage[]
): RemoteRunSummary | undefined {
  const perRun = roundRuns
    .map((run) => summarizeRun(run, costDisplay, messages))
    .filter((entry): entry is RemoteRunSummary => Boolean(entry))
  if (perRun.length === 0) return undefined
  const base = summarizeRun(roundRuns[roundRuns.length - 1], costDisplay, messages)
  if (!base) return undefined
  const summary: RemoteRunSummary = { ...base }

  // Summed token tallies across every participant.
  const sumTokens = (key: 'tokensIn' | 'tokensOut' | 'totalTokens'): number =>
    perRun.reduce((acc, entry) => acc + (typeof entry[key] === 'number' ? entry[key]! : 0), 0)
  const tokensIn = sumTokens('tokensIn')
  const tokensOut = sumTokens('tokensOut')
  const totalTokens = sumTokens('totalTokens')
  if (tokensIn > 0) summary.tokensIn = tokensIn
  else delete summary.tokensIn
  if (tokensOut > 0) summary.tokensOut = tokensOut
  else delete summary.tokensOut
  if (totalTokens > 0) summary.totalTokens = totalTokens
  else delete summary.totalTokens

  // Summed cost (numeric, formatted once). "~" if ANY participant was estimated.
  let costUsd = 0
  let anyEstimated = false
  for (const run of roundRuns) {
    const { usd, estimated } = extractRunCostUsd(run, costDisplay)
    if (usd > 0) {
      costUsd += usd
      if (estimated) anyEstimated = true
    }
  }
  if (costUsd > 0) {
    const formatted = formatRemoteCost(costUsd, costDisplay)
    if (formatted) summary.costText = anyEstimated ? `~${formatted}` : formatted
    else delete summary.costText
  } else {
    delete summary.costText
  }

  // Wall-clock span across the round.
  let minStart = Number.POSITIVE_INFINITY
  let maxEnd = Number.NEGATIVE_INFINITY
  let minStartStr: string | undefined
  let maxEndStr: string | undefined
  for (const run of roundRuns) {
    const started = parseTime(run.startedAt)
    const ended = parseTime(run.endedAt)
    if (Number.isFinite(started) && started < minStart) {
      minStart = started
      minStartStr = run.startedAt
    }
    if (Number.isFinite(ended) && ended > maxEnd) {
      maxEnd = ended
      maxEndStr = run.endedAt
    }
  }
  if (minStartStr) summary.startedAt = minStartStr
  if (maxEndStr) summary.endedAt = maxEndStr
  if (Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd >= minStart) {
    summary.durationMs = maxEnd - minStart
  } else {
    delete summary.durationMs
  }

  // Unioned file changes across participants.
  const merged = mergeEnsembleFileChanges(
    perRun
      .map((entry) => entry.fileChanges)
      .filter((entry): entry is RemoteRunFileChangeCounts => Boolean(entry))
  )
  if (merged) summary.fileChanges = merged
  else delete summary.fileChanges

  return summary
}

/** Union per-participant file-change tallies for an ensemble round: per-file
 * rows dedupe by path (churn from the same file across participants folds into
 * one row with summed ±), per-workspace rows dedupe by workspacePath, and the
 * scalar counts sum. */
function mergeEnsembleFileChanges(
  parts: RemoteRunFileChangeCounts[]
): RemoteRunFileChangeCounts | undefined {
  if (parts.length === 0) return undefined
  const sumKey = (key: keyof RemoteRunFileChangeCounts): number =>
    parts.reduce((acc, part) => acc + (typeof part[key] === 'number' ? (part[key] as number) : 0), 0)
  const sumOptional = (key: keyof RemoteRunFileChangeCounts): number | undefined => {
    let total = 0
    let present = false
    for (const part of parts) {
      const v = part[key]
      if (typeof v === 'number') {
        total += v
        present = true
      }
    }
    return present ? total : undefined
  }

  const fileByPath = new Map<string, RemoteRunChangedFile>()
  for (const part of parts) {
    for (const file of part.files ?? []) {
      const existing = fileByPath.get(file.path)
      if (!existing) {
        fileByPath.set(file.path, { ...file })
      } else {
        if (typeof file.additions === 'number') {
          existing.additions = (existing.additions ?? 0) + file.additions
        }
        if (typeof file.deletions === 'number') {
          existing.deletions = (existing.deletions ?? 0) + file.deletions
        }
        if (!existing.status && file.status) existing.status = file.status
      }
    }
  }

  const workspaceByPath = new Map<string, RemoteRunWorkspaceFileChanges>()
  for (const part of parts) {
    for (const workspace of part.workspaces ?? []) {
      const key = workspace.workspacePath ?? ''
      const existing = workspaceByPath.get(key)
      if (!existing) {
        workspaceByPath.set(key, { ...workspace })
      } else {
        existing.filesChanged += workspace.filesChanged
        existing.additions += workspace.additions
        existing.deletions += workspace.deletions
        const addOpt = (a?: number, b?: number): number | undefined =>
          a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0)
        existing.createdFiles = addOpt(existing.createdFiles, workspace.createdFiles)
        existing.modifiedFiles = addOpt(existing.modifiedFiles, workspace.modifiedFiles)
        existing.deletedFiles = addOpt(existing.deletedFiles, workspace.deletedFiles)
        existing.preExistingFiles = addOpt(existing.preExistingFiles, workspace.preExistingFiles)
      }
    }
  }

  const merged: RemoteRunFileChangeCounts = {
    // Unique files across the round when per-file rows are present; otherwise
    // fall back to the summed per-run counts.
    filesChanged: fileByPath.size > 0 ? fileByPath.size : sumKey('filesChanged'),
    additions: sumKey('additions'),
    deletions: sumKey('deletions')
  }
  const createdFiles = sumOptional('createdFiles')
  if (createdFiles !== undefined) merged.createdFiles = createdFiles
  const modifiedFiles = sumOptional('modifiedFiles')
  if (modifiedFiles !== undefined) merged.modifiedFiles = modifiedFiles
  const deletedFiles = sumOptional('deletedFiles')
  if (deletedFiles !== undefined) merged.deletedFiles = deletedFiles
  const preExistingFiles = sumOptional('preExistingFiles')
  if (preExistingFiles !== undefined) merged.preExistingFiles = preExistingFiles
  if (fileByPath.size > 0) merged.files = [...fileByPath.values()]
  if (workspaceByPath.size > 0) {
    merged.workspaces = [...workspaceByPath.values()]
    merged.workspaceCount = workspaceByPath.size
  }
  return merged
}

function summarizeRunFileChanges(
  run: ChatRun,
  messages?: ChatMessage[]
): RemoteRunSummary['fileChanges'] | undefined {
  const workspaces: RemoteRunWorkspaceFileChanges[] = []
  const changedFiles: DiffFileSummary[] = []
  const primaryPath = primaryRunDiffWorkspacePath(run)
  if (isRunDiffResult(run.runDiff)) {
    workspaces.push(summarizeRunDiffFiles(run.runDiff, primaryPath))
    changedFiles.push(
      ...safeDiffList(run.runDiff.createdFiles),
      ...safeDiffList(run.runDiff.modifiedFiles),
      ...safeDiffList(run.runDiff.deletedFiles)
    )
  }
  const byPath = run.runDiffByPath ?? {}
  for (const [workspacePath, files] of Object.entries(byPath)) {
    if (!Array.isArray(files)) continue
    if (primaryPath && workspacePath === primaryPath) continue
    workspaces.push(summarizeDiffFileList(files, workspacePath))
    changedFiles.push(...files)
  }
  if (workspaces.length > 0) {
    const total = workspaces.reduce<RemoteRunFileChangeCounts>(
      (acc, workspace) => {
        acc.filesChanged += workspace.filesChanged
        acc.additions += workspace.additions
        acc.deletions += workspace.deletions
        acc.createdFiles = (acc.createdFiles ?? 0) + (workspace.createdFiles ?? 0)
        acc.modifiedFiles = (acc.modifiedFiles ?? 0) + (workspace.modifiedFiles ?? 0)
        acc.deletedFiles = (acc.deletedFiles ?? 0) + (workspace.deletedFiles ?? 0)
        acc.preExistingFiles = (acc.preExistingFiles ?? 0) + (workspace.preExistingFiles ?? 0)
        return acc
      },
      {
        filesChanged: 0,
        additions: 0,
        deletions: 0,
        createdFiles: 0,
        modifiedFiles: 0,
        deletedFiles: 0,
        preExistingFiles: 0
      } satisfies RemoteRunFileChangeCounts
    )
    total.workspaceCount = workspaces.length
    total.workspaces = workspaces
    if (changedFiles.length > 0) total.files = boundRunChangedFiles(changedFiles)
    return total
  }

  // Legacy records from before RunDiffResult used aggregate fields.
  const legacy = run.runDiff as
    | { filesChanged?: number; additions?: number; deletions?: number; files?: unknown[] }
    | undefined
  if (!legacy) return summarizeRunToolFileChanges(run, messages)
  const filesChanged =
    typeof legacy.filesChanged === 'number'
      ? legacy.filesChanged
      : Array.isArray(legacy.files)
        ? legacy.files.length
        : 0
  return {
    filesChanged,
    additions: typeof legacy.additions === 'number' ? legacy.additions : 0,
    deletions: typeof legacy.deletions === 'number' ? legacy.deletions : 0
  }
}

const TOOL_FILE_STATUS_PRIORITY: Record<DiffFileStatus, number> = {
  created: 3,
  deleted: 2,
  renamed: 1,
  modified: 0,
  untracked: 0,
  binary: 0,
  too_large: 0,
  hidden_sensitive: 0,
  noise: 0
}

function normalizeToolFileStatus(
  raw: string | undefined,
  fallback: DiffFileStatus
): DiffFileStatus {
  const value = (raw || '').toLowerCase()
  if (value === 'add' || value === 'create' || value === 'created' || value === 'new') {
    return 'created'
  }
  if (value === 'delete' || value === 'deleted' || value === 'remove' || value === 'removed') {
    return 'deleted'
  }
  if (value === 'rename' || value === 'renamed') return 'renamed'
  if (
    value === 'modify' ||
    value === 'modified' ||
    value === 'edit' ||
    value === 'update' ||
    value === 'updated' ||
    value === 'unknown'
  ) {
    return 'modified'
  }
  return value in TOOL_FILE_STATUS_PRIORITY ? (value as DiffFileStatus) : fallback
}

function isDeleteToolName(toolName: string | undefined): boolean {
  const value = (toolName || '').toLowerCase()
  return (
    value === 'delete_file' ||
    value === 'deletefile' ||
    value === 'delete_path' ||
    value === 'deletepath' ||
    value.endsWith('__delete_file') ||
    value.endsWith('__delete_path')
  )
}

function toolNameFallbackStatus(toolName: string | undefined): DiffFileStatus {
  const value = (toolName || '').toLowerCase()
  if (isDeleteToolName(value)) return 'deleted'
  if (value.includes('create') || value === 'write_file' || value.endsWith('__write_file')) {
    return 'created'
  }
  return 'modified'
}

function reconcileToolFileStatus(
  status: DiffFileStatus,
  fallbackStatus: DiffFileStatus,
  diffSource: NonNullable<ToolActivity['diffSummary']>['source'] | undefined
): DiffFileStatus {
  if (status !== 'deleted') return status
  if (fallbackStatus === 'deleted' || diffSource === 'patch_preview') return 'deleted'
  return 'modified'
}

function toolStringField(record: Record<string, unknown> | undefined, keys: string[]): string {
  if (!record) return ''
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

function normalizeToolPath(path: string): string {
  return path.trim().replace(/\\/g, '/')
}

function mergeOptionalCount(lhs: number | undefined, rhs: number | undefined): number | undefined {
  if (rhs === undefined) return lhs
  if (lhs === undefined) return rhs
  return lhs + rhs
}

function mergeToolStatus(lhs: DiffFileStatus | undefined, rhs: DiffFileStatus): DiffFileStatus {
  if (!lhs) return rhs
  return (TOOL_FILE_STATUS_PRIORITY[rhs] ?? 0) > (TOOL_FILE_STATUS_PRIORITY[lhs] ?? 0)
    ? rhs
    : lhs
}

function addToolFileChange(
  changes: Map<string, DiffFileSummary>,
  input: {
    path: string
    status: DiffFileStatus
    additions?: number
    deletions?: number
  }
): void {
  const path = normalizeToolPath(input.path)
  if (!path) return
  const existing = changes.get(path)
  changes.set(path, {
    path,
    status: mergeToolStatus(existing?.status, input.status),
    additions: mergeOptionalCount(existing?.additions, input.additions),
    deletions: mergeOptionalCount(existing?.deletions, input.deletions),
    previewKind: 'none'
  })
}

function summarizeRunToolFileChanges(
  run: ChatRun,
  messages?: ChatMessage[]
): RemoteRunSummary['fileChanges'] | undefined {
  if (!run.runId || !Array.isArray(messages) || messages.length === 0) return undefined
  const changes = new Map<string, DiffFileSummary>()

  for (const message of messages) {
    if (message.runId !== run.runId) continue
    for (const activity of message.toolActivities ?? []) {
      addActivityFileChanges(changes, activity)
    }
  }

  const files = Array.from(changes.values()).filter((file) => file.status !== 'noise')
  if (files.length === 0) return undefined
  return {
    filesChanged: files.length,
    additions: sumDiffFiles(files, 'additions'),
    deletions: sumDiffFiles(files, 'deletions'),
    createdFiles: files.filter((file) => file.status === 'created' || file.status === 'untracked')
      .length,
    modifiedFiles: files.filter(
      (file) => file.status !== 'created' && file.status !== 'untracked' && file.status !== 'deleted'
    ).length,
    deletedFiles: files.filter((file) => file.status === 'deleted').length,
    files: boundRunChangedFiles(files)
  }
}

function addActivityFileChanges(
  changes: Map<string, DiffFileSummary>,
  activity: ToolActivity
): void {
  if (!activity || activity.status === 'error') return
  const fallbackStatus = toolNameFallbackStatus(activity.toolName)
  const fallbackPath =
    activity.filePath ||
    activity.affectedFilePath ||
    toolStringField(activity.parameters, [
      'file_path',
      'filePath',
      'path',
      'target',
      'target_file',
      'target_file_path'
    ])

  const files = activity.diffSummary?.files
  if (Array.isArray(files) && files.length > 0) {
    for (const file of files) {
      const path = typeof file.path === 'string' && file.path.trim() ? file.path : fallbackPath
      if (!path) continue
      const status = normalizeToolFileStatus(file.status, fallbackStatus)
      addToolFileChange(changes, {
        path,
        status: reconcileToolFileStatus(status, fallbackStatus, activity.diffSummary?.source),
        additions: typeof file.additions === 'number' ? file.additions : undefined,
        deletions: typeof file.deletions === 'number' ? file.deletions : undefined
      })
    }
    return
  }

  if (!fallbackPath || (activity.category !== 'write' && !activity.diffSummary)) return
  addToolFileChange(changes, {
    path: fallbackPath,
    status: fallbackStatus,
    additions:
      typeof activity.diffSummary?.additions === 'number'
        ? activity.diffSummary.additions
        : undefined,
    deletions:
      typeof activity.diffSummary?.deletions === 'number'
        ? activity.diffSummary.deletions
        : undefined
  })
}

function isRunDiffResult(value: ChatRun['runDiff']): value is NonNullable<ChatRun['runDiff']> {
  return Boolean(
    value &&
    Array.isArray(value.createdFiles) &&
    Array.isArray(value.modifiedFiles) &&
    Array.isArray(value.deletedFiles) &&
    Array.isArray(value.preExistingFiles)
  )
}

function summarizeRunDiffFiles(
  runDiff: NonNullable<ChatRun['runDiff']>,
  workspacePath: string | undefined
): RemoteRunWorkspaceFileChanges {
  const changedFiles = [
    ...safeDiffList(runDiff.createdFiles),
    ...safeDiffList(runDiff.modifiedFiles),
    ...safeDiffList(runDiff.deletedFiles)
  ]
  const summary: RemoteRunWorkspaceFileChanges = {
    filesChanged: changedFiles.length,
    additions: sumDiffFiles(changedFiles, 'additions'),
    deletions: sumDiffFiles(changedFiles, 'deletions'),
    createdFiles: safeDiffList(runDiff.createdFiles).length,
    modifiedFiles: safeDiffList(runDiff.modifiedFiles).length,
    deletedFiles: safeDiffList(runDiff.deletedFiles).length,
    preExistingFiles: safeDiffList(runDiff.preExistingFiles).length
  }
  if (workspacePath) summary.workspacePath = workspacePath
  return summary
}

function summarizeDiffFileList(
  files: DiffFileSummary[],
  workspacePath: string
): RemoteRunWorkspaceFileChanges {
  let createdFiles = 0
  let modifiedFiles = 0
  let deletedFiles = 0
  for (const file of files) {
    if (file.status === 'created' || file.status === 'untracked') createdFiles++
    else if (file.status === 'deleted') deletedFiles++
    else modifiedFiles++
  }
  const summary: RemoteRunWorkspaceFileChanges = {
    filesChanged: files.length,
    additions: sumDiffFiles(files, 'additions'),
    deletions: sumDiffFiles(files, 'deletions'),
    createdFiles,
    modifiedFiles,
    deletedFiles,
    preExistingFiles: 0
  }
  if (workspacePath) summary.workspacePath = workspacePath
  return summary
}

function safeDiffList(files: DiffFileSummary[] | undefined): DiffFileSummary[] {
  return Array.isArray(files) ? files : []
}

/** Clip the per-run file list for the wire: 12 rows (desktop card cap),
 * lean fields only, long paths tail-preserved (remote clients head-truncate). */
function boundRunChangedFiles(files: DiffFileSummary[]): RemoteRunChangedFile[] {
  return files.slice(0, 12).map((file) => ({
    path: file.path.length > 200 ? `…${file.path.slice(-199)}` : file.path,
    ...(file.status ? { status: file.status } : {}),
    ...(typeof file.additions === 'number' ? { additions: file.additions } : {}),
    ...(typeof file.deletions === 'number' ? { deletions: file.deletions } : {})
  }))
}

function sumDiffFiles(files: DiffFileSummary[], key: 'additions' | 'deletions'): number {
  return files.reduce((total, file) => total + (file[key] ?? 0), 0)
}

function primaryRunDiffWorkspacePath(run: ChatRun): string | undefined {
  return (
    run.runDiff?.postSnapshot?.workspacePath ||
    run.runDiff?.preSnapshot?.workspacePath ||
    run.effectiveWorkspacePath
  )
}

function clampIndex(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo
  return Math.min(hi, Math.max(lo, Math.floor(value)))
}

/**
 * iOS folds adjacent tool/thinking rows with the same run + speaker into one
 * settled viewport. Return that viewport key for rows eligible for the fold,
 * or null when the row consumes its own display-unit slot.
 *
 * This mirrors `twCanCollapseIntoStack` + `toolBurstKey` without projecting
 * every historical row first. Structured cards stay standalone even when
 * persisted on a tool row, matching the phone's unfoldable-card guard.
 */
function activityViewportKey(
  message: ChatMessage,
  fallbackPooledAgentIdentity: RemotePooledAgentIdentity | undefined,
  speakerForMessage: ((message: ChatMessage) => string | undefined) | undefined
): string | null {
  if (message.role !== 'tool') return null
  if ((buildToolSummary(message)?.activityCount ?? 0) === 0) return null
  if (
    buildAgentQuestion(message) ||
    buildProposedPlan(message) ||
    buildParticipantHealth(message) ||
    buildSubThreadReturn(message) ||
    isFanoutResultMessage(message) ||
    buildRunFailure(message)
  ) {
    return null
  }

  const metadata = message.metadata as Record<string, unknown> | undefined
  const pooledAgentIdentity = buildPooledAgentIdentity(metadata) || fallbackPooledAgentIdentity
  const speaker = pooledAgentIdentity?.nickname || speakerForMessage?.(message) || ''
  return `${message.runId ?? `row:${message.id}`}|${speaker}`
}

/**
 * Find the oldest raw row belonging to the latest `n` iOS display units.
 * Adjacent activity rows sharing a viewport key consume one unit together;
 * ordinary transcript rows and structured cards each consume one.
 */
function latestViewportWindowStart(
  messages: readonly ChatMessage[],
  rawN: number,
  viewportKeyFor: (message: ChatMessage) => string | null
): number {
  const n = clampIndex(rawN, 0, messages.length)
  if (n === 0) return messages.length

  let start = messages.length
  let units = 0
  let newerViewportKey: string | null = null
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const viewportKey = viewportKeyFor(messages[index])
    const continuesNewerViewport = viewportKey !== null && viewportKey === newerViewportKey
    if (!continuesNewerViewport) {
      if (units >= n) break
      units += 1
    }
    start = index
    newerViewportKey = viewportKey
  }
  return start
}

/**
 * True only for a plain assistant text bubble carrying NO structured payload —
 * the one row kind safe to fold as a duplicate restatement. Mirrors buildRow's
 * structure detection exactly so a row with a tool card, sub-thread return,
 * guest reply, image, health badge, or attention flag is never collapsed.
 */
function isPlainAssistantTextMessage(
  message: ChatMessage,
  attentionFor: (m: ChatMessage) => RemoteAttentionKind | null
): boolean {
  if (message.role !== 'assistant') return false
  if (classifyRemoteKind(message) !== 'assistant') return false
  if (attentionFor(message)) return false
  if (buildToolSummary(message)) return false
  if (buildSubThreadReturn(message)) return false
  if (buildGuestReply(message)) return false
  if (buildParticipantHealth(message)) return false
  if (buildProposedPlan(message)) return false
  const md = message.metadata as Record<string, unknown> | undefined
  const imagePaths = md?.imagePaths
  if (Array.isArray(imagePaths) && imagePaths.length > 0) return false
  const imageThumbnails = md?.imageThumbnails
  if (Array.isArray(imageThumbnails) && imageThumbnails.length > 0) return false
  const mediaRefs = md?.mediaRefs
  if (Array.isArray(mediaRefs) && mediaRefs.length > 0) return false
  return true
}

/**
 * Collapse runs of CONSECUTIVE byte-identical assistant restatements from the
 * SAME speaker into a single row (keeping the first). An ensemble participant
 * stuck in a continuation loop — repeatedly queueing follow-up rounds with
 * no new work — persists the same reply as N separate messages (one per
 * round), which the remote projection would otherwise fan out into N identical
 * bubbles. The desktop concatenates these into one bubble; this gives every
 * remote client the same hygiene. Deliberately conservative: only adjacent,
 * same-speaker, exact-content (full text, not the truncated preview),
 * structure-free, non-attention assistant rows fold — anything with a tool
 * call, diff, sub-thread return, guest reply, image, or distinct text survives.
 * Keeping the FIRST occurrence means the surviving id is stable, so a client
 * anchoring an aroundRow/beforeRow window never references a dropped row.
 */
export function collapseConsecutiveAssistantRestatements(
  messages: ChatMessage[],
  speakerFor: (m: ChatMessage) => string | undefined,
  attentionFor: (m: ChatMessage) => RemoteAttentionKind | null
): ChatMessage[] {
  const out: ChatMessage[] = []
  for (const message of messages) {
    const prev = out[out.length - 1]
    if (
      prev &&
      !isTeamRoundId(prev.metadata?.ensembleRoundId) &&
      !isTeamRoundId(message.metadata?.ensembleRoundId) &&
      isPlainAssistantTextMessage(prev, attentionFor) &&
      isPlainAssistantTextMessage(message, attentionFor) &&
      speakerFor(prev) === speakerFor(message)
    ) {
      const a = (prev.content ?? '').trim()
      const b = (message.content ?? '').trim()
      if (a.length > 0 && a === b) {
        continue // identical restatement — keep the first, drop this one
      }
    }
    out.push(message)
  }
  return out
}

/**
 * Project a thread's messages + runs into a bounded snapshot for the
 * Remote Console. Pure: same inputs → same output (pass `generatedAt`
 * for determinism). `latestViewportN` may return more than `n` rows only when
 * those rows form one of its bounded activity viewports.
 */
export function projectRemoteThread(
  messages: ChatMessage[],
  runs: ChatRun[] | undefined,
  opts: RemoteProjectionOptions
): RemoteThreadSnapshot {
  const all = Array.isArray(messages)
    ? messages.filter(
        (m) =>
          m &&
          typeof m.id === 'string' &&
          !isRetiredExternalChannelInboundMessage(m) &&
          !isMcpWrapperOnlyToolMessage(m)
      )
    : []
  const previewMax = opts.previewMaxChars ?? DEFAULT_PREVIEW_MAX
  const generatedAt = opts.generatedAt ?? new Date().toISOString()
  const fallbackPooledAgentIdentity = normalizePooledAgentIdentity(opts.pooledAgentIdentity)
  const runProviderHueClasses = new Map<string, string>()
  for (const run of runs ?? []) {
    if (!run?.runId || (run.provider !== 'pi' && run.provider !== 'ollama')) continue
    runProviderHueClasses.set(
      run.runId,
      resolveHealthEntryPresentation(
        run.provider,
        run.actualModel || run.requestedModel,
        PROVIDER_LABELS[run.provider] ?? run.provider
      ).displayHueClass
    )
  }
  const runSummary = buildRunSummary(runs, opts.costDisplay, all)
  const conversationCost = buildConversationCostSummary(runs, opts.costDisplay)
  const runSummaries = (runs ?? [])
    .slice(-REMOTE_RUN_SUMMARY_MAX)
    .map((run) => summarizeRun(run, opts.costDisplay, all))
    .filter((entry): entry is RemoteRunSummary => Boolean(entry))
  const blackboardEntries = projectBlackboardEntries(
    opts.blackboardEntries,
    Date.parse(generatedAt)
  )
  // Built once over the WHOLE message list: buildRow sees one message at a
  // time, and a question's answer lives on a separate reply row.
  const questionAnswers = indexRemoteAgentQuestionAnswers(all)
  // The desktop's agentQuestionSeatsByRunId, resolved Mac-side: the marker
  // names only the provider, the RUN knows the seat.
  const questionSeatsByRunId = new Map<string, RemoteSeatChangeSeat>()
  for (const run of runs ?? []) {
    if (!run?.runId) continue
    const seat = questionSeatFromRun(run)
    if (seat) questionSeatsByRunId.set(run.runId, seat)
  }
  const returnedSubThreadIds = new Set(
    all
      .filter((message) => message.metadata?.kind === 'subThreadReturn')
      .map((message) => stringField(message.metadata?.subThreadId, 120))
      .filter((id): id is string => Boolean(id))
  )

  const pinnedRows = capRowThumbnails(
    all
      .filter(
        (message) =>
          typeof (message.metadata as Record<string, unknown> | undefined)?.pinnedAt === 'number'
      )
      .sort(
        (a, b) =>
          Number((b.metadata as Record<string, unknown>).pinnedAt) -
          Number((a.metadata as Record<string, unknown>).pinnedAt)
      )
      .slice(0, 12)
      .map((message) =>
        buildRow(
          message,
          previewMax,
          null,
          fallbackPooledAgentIdentity,
          questionAnswers,
          runProviderHueClasses,
          returnedSubThreadIds,
          questionSeatsByRunId
        )
      ),
    MAX_PINNED_THUMBNAIL_BASE64
  )

  const attentionFor = (message: ChatMessage): RemoteAttentionKind | null => {
    const detected = detectMessageAttention(message)
    if (detected) return detected
    if (opts.attentionRowIds?.has(message.id)) return 'agentQuestion'
    return null
  }

  // Fold each fan-out lane's persisted fragments (assistant content flushes +
  // ensembleParticipantTools rows, interleaved in production order) into ONE
  // synthetic lane message — the SAME fold the desktop renderer applies before
  // it draws EnsembleFanoutResultCard, imported from shared/. Without it the
  // phone received the raw fragments: one lane card per content flush with
  // loose unbranded tool rows between them. The merged message carries
  // `ensembleFanoutTranscriptParts`, which buildFanoutResult projects as the
  // card's nested `parts`. Row id = the lane's first fragment id (what the
  // desktop uses), so deep links and expand fetches resolve on both platforms.
  // Then fold consecutive identical assistant restatements (an ensemble
  // continuation loop persists the same reply once per round) before any
  // windowing — so totalRows and the window indices below all describe the
  // collapsed view the client actually sees. Pinned rows + run summaries above
  // intentionally stay on the raw `all` (the user may have pinned a specific
  // occurrence, and run summaries resolve their own run→message associations).
  const visible = collapseConsecutiveAssistantRestatements(
    groupFanoutLaneMessages(all.filter((message) => !isTeamDispatchNotice(message))),
    (m) => opts.speakerForMessage?.(m),
    attentionFor
  )
  const totalRows = visible.length

  // The single most-recent assistant reply rides at full length (up to the
  // Show-more ceiling) so a just-finished answer doesn't visibly shrink to a
  // short preview the instant it settles. Exactly ONE row per snapshot is
  // enlarged (bounded payload growth); older long messages still collapse
  // behind "Show more". Resolved off `visible` — the collapse keeps the FIRST
  // of a run of identical restatements, so that id is the one the client
  // actually renders. Scoped to the routine latest-window pushes: `aroundRow`/
  // `beforeRow` are targeted fetches whose caller sets the cap deliberately
  // (e.g. Show-more sends its own 32000), and the latest reply never falls in
  // a `beforeRow` (load-older) window — so the bump belongs only here.
  let latestAssistantRowId: string | null = null
  if (opts.mode.kind === 'latestN' || opts.mode.kind === 'latestViewportN') {
    for (let i = visible.length - 1; i >= 0; i -= 1) {
      if (classifyRemoteKind(visible[i]) === 'assistant') {
        latestAssistantRowId = visible[i].id
        break
      }
    }
  }

  const toRow = (message: ChatMessage, att: RemoteAttentionKind | null): RemoteThreadRow => {
    const rowPreviewMax =
      message.id === latestAssistantRowId
        ? Math.max(previewMax, REMOTE_IOS_ROW_EXPAND_MAX)
        : previewMax
    const row = buildRow(
      message,
      rowPreviewMax,
      att,
      fallbackPooledAgentIdentity,
      questionAnswers,
      runProviderHueClasses,
      returnedSubThreadIds,
      questionSeatsByRunId
    )
    const speaker = row.pooledAgentIdentity?.nickname || opts.speakerForMessage?.(message)
    if (speaker) row.speaker = speaker
    return row
  }

  const base = {
    threadId: opts.threadId,
    schemaVersion: 1 as const,
    mode: opts.mode,
    totalRows,
    generatedAt,
    ...(runSummary ? { runSummary } : {}),
    ...(conversationCost
      ? {
          conversationCostUsd: conversationCost.usd,
          conversationCostText: conversationCost.text
        }
      : {}),
    showRunCompleteSummary: opts.showRunCompleteSummary !== false,
    ...(typeof opts.notes === 'string' && opts.notes.trim()
      ? { notes: sanitizePreview(opts.notes, 4000).preview }
      : {}),
    ...(blackboardEntries.length > 0 ? { blackboardEntries } : {}),
    ...(pinnedRows.length > 0 ? { pinnedRows } : {}),
    ...(runSummaries.length > 0 ? { runSummaries } : {}),
    // Emitted whenever the CALLER supplied inbox data, including at zero. Unlike
    // every neighbouring optional, absence here does not mean "empty" — it means
    // "this projection does not carry inbox data" (the aroundRow sites pass
    // nothing). Remote clients merge snapshots field-by-field with
    // `incoming ?? existing`, so omitting a zero would leave a drained inbox
    // showing its old count forever: messages clear on the target's next turn,
    // and that turn's snapshot is exactly the one that would have to say so.
    ...(opts.threadMessageInbox
      ? { threadMessageInbox: projectThreadMessageInbox(opts.threadMessageInbox) }
      : {})
  }

  if (opts.mode.kind === 'summaryOnly') {
    return {
      ...base,
      rows: [],
      windowStartIndex: totalRows,
      hasMoreAbove: totalRows > 0,
      hasMoreBelow: false
    }
  }

  if (opts.mode.kind === 'attention') {
    const cap = opts.maxAttentionRows ?? DEFAULT_MAX_ATTENTION_ROWS
    const rows: RemoteThreadRow[] = []
    let matched = 0
    for (const message of visible) {
      const att = attentionFor(message)
      if (!att) continue
      matched++
      if (rows.length < cap) rows.push(toRow(message, att))
    }
    return {
      ...base,
      rows,
      windowStartIndex: 0,
      hasMoreAbove: false,
      hasMoreBelow: matched > rows.length
    }
  }

  if (opts.mode.kind === 'aroundRow') {
    const { rowId, radius: rawRadius } = opts.mode
    const radius = clampIndex(rawRadius, 0, totalRows)
    const targetIndex = visible.findIndex((m) => m.id === rowId)
    if (targetIndex < 0) {
      // Unknown row → empty window anchored at the end; the caller can
      // fall back to latestN.
      return {
        ...base,
        rows: [],
        windowStartIndex: totalRows,
        hasMoreAbove: totalRows > 0,
        hasMoreBelow: false
      }
    }
    const start = clampIndex(targetIndex - radius, 0, totalRows)
    const end = clampIndex(targetIndex + radius + 1, start, totalRows)
    const slice = visible.slice(start, end)
    return {
      ...base,
      rows: capRowThumbnails(slice.map((m) => toRow(m, attentionFor(m)))),
      windowStartIndex: start,
      hasMoreAbove: start > 0,
      hasMoreBelow: end < totalRows
    }
  }

  if (opts.mode.kind === 'beforeRow') {
    const { rowId, n: rawN } = opts.mode
    const n = clampIndex(rawN, 0, totalRows)
    const targetIndex = visible.findIndex((m) => m.id === rowId)
    if (targetIndex < 0) {
      return {
        ...base,
        rows: [],
        windowStartIndex: totalRows,
        hasMoreAbove: totalRows > 0,
        hasMoreBelow: false
      }
    }
    const start = clampIndex(targetIndex - n, 0, totalRows)
    const end = clampIndex(targetIndex, start, totalRows)
    const slice = visible.slice(start, end)
    return {
      ...base,
      rows: capRowThumbnails(slice.map((m) => toRow(m, attentionFor(m)))),
      windowStartIndex: start,
      hasMoreAbove: start > 0,
      hasMoreBelow: end < totalRows
    }
  }

  if (opts.mode.kind === 'latestViewportN') {
    const start = latestViewportWindowStart(visible, opts.mode.n, (message) =>
      activityViewportKey(message, fallbackPooledAgentIdentity, opts.speakerForMessage)
    )
    const slice = visible.slice(start)
    return {
      ...base,
      rows: capRowThumbnails(slice.map((m) => toRow(m, attentionFor(m)))),
      windowStartIndex: start,
      hasMoreAbove: start > 0,
      hasMoreBelow: false
    }
  }

  // latestN
  const n = clampIndex(opts.mode.n, 0, totalRows)
  const start = Math.max(0, totalRows - n)
  const slice = visible.slice(start)
  return {
    ...base,
    rows: capRowThumbnails(slice.map((m) => toRow(m, attentionFor(m)))),
    windowStartIndex: start,
    hasMoreAbove: start > 0,
    hasMoreBelow: false
  }
}
