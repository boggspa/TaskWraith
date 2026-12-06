import type { ProviderId } from '../../../main/store/types'
import { parseProviderModelRoute, providerModelWireId } from '../../../shared/providerModelRoute'
import { modelRequiresApiKey } from '../../../shared/apiKeyModelIndicator'
import type { CombinedModelPickerModelOption } from './combinedModelPickerTypes'
import {
  formatContextTokens,
  isContextWindowProviderId,
  resolveContextWindow
} from './contextWindows'

export interface ModelPickerConnectionChoice {
  option: CombinedModelPickerModelOption
  label: string
  isSelected: boolean
  disabled: boolean
}

export interface GroupedModelPickerRow {
  /** Stable React key: `${provider}:${wireModelId}`. */
  key: string
  provider: ProviderId
  wireModelId: string
  /** Representative option for the row (selected route if any, else first route). */
  primaryOption: CombinedModelPickerModelOption
  /** Inline connection/account pills when routes carry connectionLabel or multiple routes exist. */
  connections: ModelPickerConnectionChoice[]
  /** Formatted official context window, e.g. '1M', '200K', '256K', or null for aliases. */
  contextWindowLabel: string | null
  supportsFast: boolean
  requiresApiKey: boolean
  isSelected: boolean
}

const ALIAS_MODEL_IDS = new Set(['auto', 'custom'])

export function resolvePickerContextWindowLabel(
  provider: ProviderId,
  wireModelId: string
): string | null {
  const normalized = wireModelId.trim().toLowerCase()
  if (!normalized || ALIAS_MODEL_IDS.has(normalized)) return null
  if (!isContextWindowProviderId(provider)) return null
  const tokens = resolveContextWindow(provider, wireModelId)
  if (!Number.isFinite(tokens) || tokens <= 0) return null
  const formatted = formatContextTokens(tokens)
  // Match compact uppercase display: 1.0M → 1M, 200k → 200K, 256k → 256K.
  return formatted.replace(/\.0([mMkK])$/, '$1').toUpperCase()
}

function compactConnectionLabel(option: CombinedModelPickerModelOption): string {
  const raw = (option.connectionLabel || '').trim()
  if (raw) {
    if (/^settings default$/i.test(raw)) return 'Default'
    return raw
  }
  const route = parseProviderModelRoute(option.id)
  if (!route) return 'Default'
  if (route.accountId) return route.accountId
  if (route.source === 'api-key') return 'API key'
  return 'Default'
}

/**
 * Group sibling options that represent different connections/accounts of the
 * same underlying wire model into a single visual row with inline account
 * radios. Non-routed single options keep `connections: []` unless they carry
 * an explicit `connectionLabel`.
 */
export function groupModelOptionsByWireId(params: {
  provider: ProviderId
  options: readonly CombinedModelPickerModelOption[]
  selectedProvider: ProviderId
  selectedModelId: string
  fastModeCapableModelIds?: ReadonlySet<string>
}): GroupedModelPickerRow[] {
  const { provider, options, selectedProvider, selectedModelId, fastModeCapableModelIds } = params
  const buckets = new Map<string, CombinedModelPickerModelOption[]>()
  const order: string[] = []

  for (const option of options) {
    const wireId = providerModelWireId(option.id)
    const existing = buckets.get(wireId)
    if (existing) {
      existing.push(option)
    } else {
      buckets.set(wireId, [option])
      order.push(wireId)
    }
  }

  return order.map((wireModelId) => {
    const group = buckets.get(wireModelId)!
    const selectedOption =
      provider === selectedProvider
        ? group.find((option) => option.id === selectedModelId)
        : undefined
    const primaryOption = selectedOption || group[0]!
    const isSelected = Boolean(selectedOption)

    const hasExplicitConnections =
      group.length > 1 || group.some((option) => Boolean(option.connectionLabel?.trim()))

    const connections: ModelPickerConnectionChoice[] = hasExplicitConnections
      ? group.map((option) => ({
          option,
          label: compactConnectionLabel(option),
          isSelected: provider === selectedProvider && option.id === selectedModelId,
          disabled: Boolean(option.disabled)
        }))
      : []

    const supportsFast = Boolean(
      group.some((option) => fastModeCapableModelIds?.has(option.id)) ||
      fastModeCapableModelIds?.has(wireModelId)
    )
    const route = parseProviderModelRoute(primaryOption.id)
    const requiresApiKey = route
      ? route.source === 'api-key'
      : modelRequiresApiKey(provider, primaryOption.id)

    return {
      key: `${provider}:${wireModelId}`,
      provider,
      wireModelId,
      primaryOption,
      connections,
      contextWindowLabel: resolvePickerContextWindowLabel(provider, wireModelId),
      supportsFast,
      requiresApiKey,
      isSelected
    }
  })
}

export function matchesModelSearch(params: {
  row: GroupedModelPickerRow
  providerName: string
  query: string
}): boolean {
  const needle = params.query.trim().toLowerCase()
  if (!needle) return true
  const { row, providerName } = params
  if (row.primaryOption.label.toLowerCase().includes(needle)) return true
  if (row.wireModelId.toLowerCase().includes(needle)) return true
  if (row.provider.toLowerCase().includes(needle)) return true
  if (providerName.toLowerCase().includes(needle)) return true
  if (row.connections.some((conn) => conn.label.toLowerCase().includes(needle))) return true
  return false
}
