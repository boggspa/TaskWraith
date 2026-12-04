import { activeCodexModelRows } from '../shared/codexModelLifecycle'
import { HOST_SETUP_MAX_MODELS } from '../shared/hostSetupProtocol'
import {
  codexReserveGrantActive,
  filterCodexDiscoverableModelRows
} from '../shared/codexReserveModel'

const MODEL_TEXT_CONTROL_CHARACTERS = new RegExp(String.raw`[\u0000-\u001f\u007f]`, 'g')

export type ModelDiscoveryRequest = (
  method: string,
  params: Record<string, unknown>
) => Promise<unknown>

export interface CodexRuntimeModel {
  id: string
  label: string
  description?: string
  hidden?: boolean
  isDefault: boolean
  supportedReasoningEfforts: Array<{ reasoningEffort: string; description?: string }>
  defaultReasoningEffort: string | null
  additionalSpeedTiers: string[]
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const stripped = value.replace(MODEL_TEXT_CONTROL_CHARACTERS, ' ').trim()
  return stripped ? stripped.slice(0, 512) : undefined
}

function projectModel(value: unknown): CodexRuntimeModel | undefined {
  const model = record(value)
  const id = model?.id
  if (!model || typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/.test(id))
    return undefined
  return {
    id,
    label: text(model.displayName) ?? text(model.model) ?? id,
    description: text(model.description),
    hidden: model.hidden === true,
    isDefault: model.isDefault === true,
    supportedReasoningEfforts: Array.isArray(model.supportedReasoningEfforts)
      ? model.supportedReasoningEfforts
          .flatMap((item: unknown) => {
            const effort = record(item)
            const reasoningEffort = text(effort?.reasoningEffort)
            return reasoningEffort
              ? [{ reasoningEffort, description: text(effort?.description) }]
              : []
          })
          .slice(0, 32)
      : [],
    defaultReasoningEffort: text(model.defaultReasoningEffort) ?? null,
    additionalSpeedTiers: Array.isArray(model.additionalSpeedTiers)
      ? model.additionalSpeedTiers.flatMap((tier: unknown) => text(tier) ?? []).slice(0, 16)
      : []
  }
}

/** Read the app server's exact selection IDs and its current entitlement hints. */
export async function discoverCodexRuntimeModels(
  request: ModelDiscoveryRequest
): Promise<CodexRuntimeModel[] | undefined> {
  const rateLimits = request('account/rateLimits/read', {}).catch(() => null)
  const rows = new Map<string, CodexRuntimeModel>()
  const seen = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < 8; page += 1) {
    const response = record(
      await request('model/list', { includeHidden: true, ...(cursor ? { cursor } : {}) })
    )
    if (!Array.isArray(response?.data)) return undefined
    for (const item of response.data.slice(0, 256)) {
      const model = projectModel(item)
      if (model && !rows.has(model.id)) rows.set(model.id, model)
    }
    if (response.nextCursor == null || response.nextCursor === '') {
      const models = activeCodexModelRows(
        filterCodexDiscoverableModelRows([...rows.values()], {
          reserveGrantActive: codexReserveGrantActive(await rateLimits)
        })
      )
      return models.length ? models.slice(0, HOST_SETUP_MAX_MODELS) : undefined
    }
    if (
      typeof response.nextCursor !== 'string' ||
      response.nextCursor.length > 4096 ||
      seen.has(response.nextCursor)
    )
      return undefined
    cursor = response.nextCursor
    seen.add(cursor)
  }
  return undefined
}
