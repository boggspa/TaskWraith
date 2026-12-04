import { createHash } from 'node:crypto'
import { isAbsolute, parse, resolve } from 'node:path'

import {
  ANTIGRAVITY_EFFORT_ORDER,
  antigravityEffortForModelId,
  groupAntigravityModelRows
} from '../../shared/antigravityAgyModelGrouping'
import { ANTIGRAVITY_PROVIDER_ID } from '../../shared/retiredProviders'
import type {
  HostPermissionPostureOffer,
  HostProviderModelOffer,
  HostProviderOffersProjection,
  HostProviderReasoningOffer
} from '../../shared/hostSetupProtocol'

export const HOST_AGY_MODEL_DISCOVERY_ARGS = ['models'] as const

const MAX_PROBE_OUTPUT_BYTES = 256 * 1024
const MAX_MODEL_CHARS = 512
const MAX_MODELS = 128
const SAFE_MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,511}$/
// eslint-disable-next-line no-control-regex -- profile paths and model ids reject C0 controls.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/
// eslint-disable-next-line no-control-regex -- probe output strips C0 controls before parsing.
const CONTROL_CHARACTERS_GLOBAL = /[\u0000-\u001f\u007f]/g
// eslint-disable-next-line no-control-regex -- PTY output may contain ANSI escape sequences.
const ANSI_ESCAPE = /\u001b\[[0-?]*[ -/]*[@-~]/g
const SAFE_REASONING_LABELS: Readonly<Record<string, string>> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  on: 'On'
}

export const HOST_AGY_STRIPPED_CREDENTIAL_ENV_KEYS = [
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_OAUTH_ACCESS_TOKEN',
  'GOOGLE_ACCESS_TOKEN',
  'GOOGLE_CLOUD_ACCESS_TOKEN',
  'CLOUDSDK_AUTH_ACCESS_TOKEN'
] as const

const STRIPPED_ENV_KEYS = new Set<string>([
  ...HOST_AGY_STRIPPED_CREDENTIAL_ENV_KEYS,
  'TASKWRAITH_LOCK_OWNER_ID'
])

const ANTIGRAVITY_POSTURES: readonly HostPermissionPostureOffer[] = [
  {
    postureId: 'plan',
    label: 'Plan',
    available: true,
    requiresExplicitConsent: false,
    ceiling: 'read'
  },
  {
    postureId: 'read_only',
    label: 'Ask',
    available: false,
    requiresExplicitConsent: false,
    ceiling: 'read',
    detail: 'The standalone agy transport cannot resume a per-action permission prompt.'
  },
  {
    postureId: 'default',
    label: 'Accept Edits',
    available: false,
    requiresExplicitConsent: false,
    ceiling: 'workspace_write',
    detail: 'The standalone Host has not yet proved the agy write-approval bridge.'
  },
  {
    postureId: 'workspace_write',
    label: 'Full WS Access',
    available: false,
    requiresExplicitConsent: true,
    ceiling: 'workspace_write',
    detail: 'The standalone Host has not yet proved the agy write-approval bridge.'
  },
  {
    postureId: 'full_access',
    label: 'Full Access (YOLO)',
    available: false,
    requiresExplicitConsent: true,
    ceiling: 'full_access',
    detail: 'The official agy lane remains sandboxed; unrestricted Full Access is unavailable.'
  }
]

export interface HostStandaloneAgyModel {
  readonly id: string
  readonly label: string
}

export interface HostStandaloneAgyResolvedBinary {
  readonly binaryPath: string | null
  readonly error?: string
}

export interface HostStandaloneAgyCaptureResult {
  readonly stdout: string
  readonly stderr: string
  readonly code: number | null
  readonly timedOut?: boolean
  readonly error?: string
}

export interface HostStandaloneAntigravityAdmission {
  readonly providerId: typeof ANTIGRAVITY_PROVIDER_ID
  readonly binaryPath: string
  readonly models: readonly HostStandaloneAgyModel[]
  readonly offers: HostProviderOffersProjection
}

/**
 * `unknown` means `agy models` could not be read at all: it timed out,
 * crashed, exited non-zero or overflowed the output bound. That says nothing
 * about the account. `auth_required` is agy answering with no live models,
 * which is what signed out looks like.
 */
export type HostStandaloneAntigravityProbe =
  | {
      readonly status: 'ready'
      readonly admission: HostStandaloneAntigravityAdmission
      readonly detail: string
    }
  | {
      readonly status: 'unavailable' | 'auth_required' | 'unknown'
      readonly admission: null
      readonly detail: string
    }

export interface DiscoverHostStandaloneAntigravityInput {
  /** Historical input retained for profile-backed callers. */
  readonly profilePath?: string
  readonly resolveBinary: () =>
    | HostStandaloneAgyResolvedBinary
    | Promise<HostStandaloneAgyResolvedBinary>
  readonly capture: (
    command: string,
    args: readonly string[],
    options: HostStandaloneAgyCaptureOptions
  ) => HostStandaloneAgyCaptureResult | Promise<HostStandaloneAgyCaptureResult>
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly timeoutMs?: number
}

export interface HostStandaloneAgyCaptureOptions {
  readonly env: Record<string, string>
  readonly timeoutMs: number
}

/** Build the credential-stripped environment used only for `agy models`. */
export function hostStandaloneAgyProbeEnvironment(
  inherited: Readonly<Record<string, string | undefined>> = process.env
): Record<string, string> {
  const environment: Record<string, string> = {}
  for (const [key, value] of Object.entries(inherited)) {
    if (typeof value !== 'string' || STRIPPED_ENV_KEYS.has(key.toUpperCase())) continue
    environment[key] = value
  }
  environment.FORCE_COLOR = '0'
  environment.NO_COLOR = '1'
  return environment
}

function clean(value: string): string {
  return value.replace(ANSI_ESCAPE, '').replace(CONTROL_CHARACTERS_GLOBAL, '').trim()
}

function model(idValue: unknown, labelValue?: unknown): HostStandaloneAgyModel | null {
  if (typeof idValue !== 'string' && typeof idValue !== 'number') return null
  const id = clean(String(idValue)).slice(0, MAX_MODEL_CHARS)
  if (!id || !SAFE_MODEL_ID.test(id)) return null
  const label =
    typeof labelValue === 'string' || typeof labelValue === 'number'
      ? clean(String(labelValue)).slice(0, MAX_MODEL_CHARS) || id
      : id
  return { id, label }
}

function appendModel(
  models: HostStandaloneAgyModel[],
  seen: Set<string>,
  candidate: HostStandaloneAgyModel | null
): void {
  if (!candidate || models.length >= MAX_MODELS) return
  const key = candidate.id.toLowerCase()
  if (seen.has(key)) return
  seen.add(key)
  models.push(candidate)
}

function parseJsonModels(value: string): HostStandaloneAgyModel[] | null {
  const text = value.trim()
  if (!text || !/^[{[]/.test(text)) return null
  try {
    const parsed = JSON.parse(text) as unknown
    const rows = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? ((parsed as { models?: unknown; data?: unknown }).models ??
          (parsed as { data?: unknown }).data)
        : null
    if (!Array.isArray(rows)) return []
    const models: HostStandaloneAgyModel[] = []
    const seen = new Set<string>()
    for (const row of rows) {
      if (typeof row === 'string' || typeof row === 'number') {
        appendModel(models, seen, model(row))
      } else if (row && typeof row === 'object') {
        const record = row as Record<string, unknown>
        appendModel(
          models,
          seen,
          model(
            record.id ?? record.modelId ?? record.model ?? record.name,
            record.label ?? record.displayName ?? record.name
          )
        )
      }
    }
    return models
  } catch {
    return null
  }
}

function parsePlainModel(line: string): HostStandaloneAgyModel | null {
  const text = clean(line.replace(/\t+/g, '  ')).replace(/^(?:[-*•]\s*)+/, '')
  if (!text) return null
  if (
    /^(?:fetching|available\s+models?|models?|no\s+models?|not\s+(?:logged|authenticated)|please\s+(?:log|sign)|authenticate|error|failed|usage:|warning:)/i.test(
      text
    ) ||
    /\b(?:error|failed|not\s+(?:logged|authenticated)|log\s*in|authentication\s+required)\b/i.test(
      text
    )
  ) {
    return null
  }
  const dashed = text.match(/^([A-Za-z0-9][A-Za-z0-9._:/-]*)\s+-\s+(.+)$/)
  if (dashed) return model(dashed[1], dashed[2])
  const columns = text.match(/^([A-Za-z0-9][A-Za-z0-9._:/-]*)\s{2,}(.+)$/)
  if (columns) return model(columns[1], columns[2])
  return /\b(?:gemini|claude|gpt|flash|pro)\b/i.test(text) ? model(text) : null
}

/** Parse only real model rows; errors and unauthenticated prose yield none. */
export function parseHostStandaloneAgyModels(value: string): HostStandaloneAgyModel[] {
  const structured = parseJsonModels(value)
  if (structured) return structured
  const models: HostStandaloneAgyModel[] = []
  const seen = new Set<string>()
  for (const line of value.split(/\r\n|\r|\n/)) {
    appendModel(models, seen, parsePlainModel(line))
  }
  return models
}

function reasoning(reasoningId: string): HostProviderReasoningOffer {
  return {
    reasoningId,
    label: SAFE_REASONING_LABELS[reasoningId] ?? reasoningId,
    available: true
  }
}

type PreferredDefaultRow = { readonly label: string } | { readonly id: string }

/**
 * Default-row preference, newest Flash family first (lower-cased picker label
 * or bare wire id). The ranked list keeps an older live catalogue's default
 * stable when the newest family is absent from it; a catalogue matching none
 * of these falls back to its first row.
 */
const PREFERRED_DEFAULT_ROWS: readonly PreferredDefaultRow[] = [
  { label: 'gemini 3.8 flash' },
  { label: 'gemini 3.7 flash' },
  { id: 'flash-3.7' }
]

function preferredDefaultIndex(rows: ReadonlyArray<{ id: string; label: string }>): number {
  for (const preference of PREFERRED_DEFAULT_ROWS) {
    const index = rows.findIndex((row) =>
      'label' in preference
        ? row.label.toLowerCase() === preference.label
        : row.id.toLowerCase() === preference.id
    )
    if (index >= 0) return index
  }
  return -1
}

function offerRows(models: readonly HostStandaloneAgyModel[]): HostProviderModelOffer[] {
  const grouped = groupAntigravityModelRows(models)
  const defaultIndex = preferredDefaultIndex(grouped)
  return grouped.map((row, index) => {
    const variantEfforts = row.antigravityVariants?.map((variant) => variant.effort) ?? []
    const fixedEffort = antigravityEffortForModelId(row.id)
    const effortIds =
      variantEfforts.length > 0
        ? ANTIGRAVITY_EFFORT_ORDER.filter((effort) => variantEfforts.includes(effort))
        : fixedEffort
          ? [fixedEffort]
          : []
    const isDefault = index === defaultIndex
    return {
      modelId: row.id,
      label: row.label,
      available: true,
      ...(isDefault ? { default: true } : {}),
      reasoning: effortIds.map(reasoning),
      detail: 'Official agy CLI · live authenticated discovery'
    }
  })
}

/** Exact dynamic offers derived only from a successful live probe. */
export function hostStandaloneAntigravityOffers(
  models: readonly HostStandaloneAgyModel[]
): HostProviderOffersProjection {
  const projectedModels = offerRows(models)
  if (projectedModels.length > 0 && !projectedModels.some((entry) => entry.default)) {
    projectedModels[0] = { ...projectedModels[0], default: true }
  }
  const postures = ANTIGRAVITY_POSTURES.map((posture) => ({ ...posture }))
  const offerRevision = createHash('sha256')
    .update(JSON.stringify({ models: projectedModels, postures }))
    .digest('hex')
  return {
    providerId: ANTIGRAVITY_PROVIDER_ID,
    offerRevision,
    models: projectedModels,
    postures
  }
}

function canonicalBinaryPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 4_096 &&
    value.trim() === value &&
    isAbsolute(value) &&
    resolve(value) === value &&
    value !== parse(value).root &&
    !CONTROL_CHARACTERS.test(value)
  )
}

export async function discoverHostStandaloneAntigravity(
  input: DiscoverHostStandaloneAntigravityInput
): Promise<HostStandaloneAntigravityProbe> {
  let binary: HostStandaloneAgyResolvedBinary
  try {
    binary = await input.resolveBinary()
  } catch {
    return {
      status: 'unavailable',
      admission: null,
      detail: 'The official agy CLI could not be resolved.'
    }
  }
  if (!canonicalBinaryPath(binary.binaryPath)) {
    return {
      status: 'unavailable',
      admission: null,
      detail: 'The official agy CLI is not installed or its path is invalid.'
    }
  }
  let captured: HostStandaloneAgyCaptureResult | null
  try {
    captured = await input.capture(binary.binaryPath, HOST_AGY_MODEL_DISCOVERY_ARGS, {
      env: hostStandaloneAgyProbeEnvironment(input.env),
      timeoutMs: input.timeoutMs ?? 8_000
    })
  } catch {
    captured = null
  }
  if (!captured) {
    return {
      status: 'unknown',
      admission: null,
      detail: 'A live agy account could not be verified; sign in and retry.'
    }
  }
  if (
    Buffer.byteLength(captured.stdout || '', 'utf8') +
      Buffer.byteLength(captured.stderr || '', 'utf8') >
    MAX_PROBE_OUTPUT_BYTES
  ) {
    return {
      status: 'unknown',
      admission: null,
      detail: 'The agy account probe exceeded its bounded output limit.'
    }
  }
  if (captured.error || captured.timedOut || captured.code !== 0) {
    return {
      status: 'unknown',
      admission: null,
      detail: 'A live agy account could not be verified; sign in and retry.'
    }
  }
  const models = parseHostStandaloneAgyModels(captured.stdout || captured.stderr || '')
  if (models.length === 0) {
    return {
      status: 'auth_required',
      admission: null,
      detail: 'agy returned no live authenticated models; sign in and retry.'
    }
  }
  return {
    status: 'ready',
    admission: {
      providerId: ANTIGRAVITY_PROVIDER_ID,
      binaryPath: binary.binaryPath,
      models,
      offers: hostStandaloneAntigravityOffers(models)
    },
    detail: 'A live official agy account was verified.'
  }
}
