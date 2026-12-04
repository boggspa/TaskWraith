import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { discoverAcpModels, type AcpAdvertisedModel } from '../AcpModelDiscovery'
import { RuntimeModelCatalog, runtimeModelCatalogFileIdentity } from '../RuntimeModelCatalog'
import type { RuntimeModelRow } from '../RuntimeModelOffers'
import {
  mistralVibeHome,
  readMistralVibeConfigModels,
  type MistralVibeConfigModel
} from './MistralVibeConfigModels'
import {
  MISTRAL_DEEPSEEK_MODEL_ID,
  MISTRAL_DEEPSEEK_VIBE_MODEL_ID,
  MISTRAL_LARGE_4_VIBE_MODEL_ID
} from '../../shared/mistralModels'
import { isPiModelRetired } from '../../shared/piModelLifecycle'
import {
  isMistralRuntimeWireId,
  mistralRuntimePickerModelId
} from '../../shared/mistralRuntimeModelId'

interface MistralRuntimeModel extends RuntimeModelRow {
  contextWindow?: number
}

const EXISTING_VIBE_ROWS = new Map([
  ['mistral-large-4', MISTRAL_LARGE_4_VIBE_MODEL_ID],
  ['mistral-large-4-0', MISTRAL_LARGE_4_VIBE_MODEL_ID],
  [MISTRAL_DEEPSEEK_MODEL_ID, MISTRAL_DEEPSEEK_VIBE_MODEL_ID],
  ['mistral-medium-3.5', 'mistral-medium-3.5'],
  ['mistral-vibe-cli-latest', 'mistral-medium-3.5'],
  ['glm-5-2', 'glm-5-2'],
  ['glm-5-3', 'glm-5-3']
])
const EXCLUDED_VIBE_IDS = new Set([
  'local',
  'devstral-small',
  'devstral-small-latest',
  'devstral-2512',
  'mistral-medium-2505',
  'mistral-medium-2508'
])

export function projectMistralVibeModels(
  rows: readonly AcpAdvertisedModel[],
  config: readonly MistralVibeConfigModel[]
): MistralRuntimeModel[] {
  const configured = new Map(config.map((row) => [row.alias, row]))
  return rows.flatMap((row) => {
    const local = configured.get(row.id)
    if (
      !isMistralRuntimeWireId(row.id) ||
      EXCLUDED_VIBE_IDS.has(row.id) ||
      (local?.provider && local.provider.toLowerCase() !== 'mistral')
    )
      return []
    const existingId = EXISTING_VIBE_ROWS.get(row.id)
    return [
      {
        id: existingId ?? mistralRuntimePickerModelId('vibe', row.id),
        label: existingId ? row.label : `${row.label} (Vibe)`,
        contextWindow: local?.contextWindow
      }
    ]
  })
}

interface MistralApiCard {
  id?: unknown
  name?: unknown
  capabilities?: { completion_chat?: boolean; function_calling?: boolean }
  aliases?: unknown
  internal?: boolean
  archived?: boolean
  deprecation?: string
  max_context_length?: number
}

export function projectMistralApiModels(
  value: unknown,
  curatedApiIds: readonly string[]
): MistralRuntimeModel[] {
  const data = (value as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) return []
  const curated = new Set(curatedApiIds)
  return (data.slice(0, 256) as MistralApiCard[]).flatMap((item) => {
    if (
      !isMistralRuntimeWireId(item?.id) ||
      item.internal ||
      isPiModelRetired(item.id) ||
      item.archived ||
      (item.deprecation && Date.parse(item.deprecation) <= Date.now()) ||
      !item.capabilities?.completion_chat ||
      !item.capabilities.function_calling
    )
      return []
    const aliases: unknown[] = Array.isArray(item.aliases) ? item.aliases : []
    const matched = [item.id, ...aliases].find(
      (id): id is string => typeof id === 'string' && curated.has(id)
    )
    const label = typeof item.name === 'string' ? item.name.trim().slice(0, 150) : ''
    return [
      {
        id: matched ?? mistralRuntimePickerModelId('api', item.id),
        label: `${label || item.id} (API)`,
        ...(Number.isSafeInteger(item.max_context_length) && item.max_context_length! > 0
          ? { contextWindow: item.max_context_length }
          : {})
      }
    ]
  })
}

/** Keep the curated lanes and their route IDs, then add fresh runtime-only entries. */
export function mergeMistralRuntimeModels<T extends { id: string }>(
  fallback: readonly T[],
  discovered: readonly MistralRuntimeModel[]
): Array<T | MistralRuntimeModel> {
  const live = new Map(discovered.map((row) => [row.id, row]))
  const rows: Array<T | MistralRuntimeModel> = fallback.map((row) => {
    const model = live.get(row.id)
    live.delete(row.id)
    return model?.contextWindow ? { ...row, contextWindow: model.contextWindow } : row
  })
  return [...rows, ...live.values()].slice(0, 128)
}

export function createMistralRuntimeModelCatalog() {
  const vibe = new RuntimeModelCatalog<AcpAdvertisedModel[]>()
  const api = new RuntimeModelCatalog<unknown>()
  return async (input: {
    binary: string
    env: NodeJS.ProcessEnv
    clientVersion: string
    apiKey?: string | null
    curatedApiIds: readonly string[]
  }): Promise<MistralRuntimeModel[]> => {
    const home = mistralVibeHome(input.env)
    const env = { ...input.env }
    for (const key of [
      'MISTRAL_API_KEY',
      'MISTRAL_TOKEN',
      'VIBE_MODELS',
      'VIBE_ACTIVE_MODEL',
      'VIBE_PROVIDERS'
    ])
      delete env[key]
    const identities = await Promise.all(
      [input.binary, join(home, 'config.toml'), join(home, '.env')].map(
        runtimeModelCatalogFileIdentity
      )
    )
    const key = input.apiKey
    const [config, vibeRows, apiPayload] = await Promise.all([
      readMistralVibeConfigModels(home, true),
      vibe.read(JSON.stringify(identities), async () => {
        const rows = await discoverAcpModels({
          binary: input.binary,
          args: [],
          env: { ...env, VIBE_SESSION_LOGGING: '{"enabled":false}' },
          clientVersion: input.clientVersion
        })
        return rows.length ? rows : undefined
      }),
      key
        ? api.read(createHash('sha256').update(key).digest('hex'), async () => {
            const response = await fetch('https://api.mistral.ai/v1/models', {
              headers: { Authorization: `Bearer ${key}` },
              redirect: 'error',
              signal: AbortSignal.timeout(5_000)
            })
            if (!response.ok) return undefined
            const result: unknown = await response.json()
            return Array.isArray((result as { data?: unknown } | null)?.data) ? result : undefined
          })
        : undefined
    ])
    return [
      ...projectMistralVibeModels(vibeRows ?? [], config),
      ...projectMistralApiModels(apiPayload, input.curatedApiIds)
    ]
  }
}
