import { createHash } from 'node:crypto'
import {
  HOST_SETUP_MAX_MODELS,
  type HostProviderOffersProjection
} from '../shared/hostSetupProtocol'

export interface RuntimeModelRow {
  id: string
  label: string
  description?: string
  isDefault?: boolean
  supportedReasoningEfforts?: Array<{ reasoningEffort: string }>
}

export function projectRuntimeModelOffers(
  base: HostProviderOffersProjection,
  rows: readonly RuntimeModelRow[]
): HostProviderOffersProjection {
  const byId = new Map(base.models.map((model) => [model.modelId, model]))
  const models = rows.slice(0, HOST_SETUP_MAX_MODELS).map((row) => {
    const previous = byId.get(row.id)
    return {
      modelId: row.id,
      label: row.label,
      available: true,
      default: row.isDefault === true,
      reasoning:
        row.supportedReasoningEfforts?.map(({ reasoningEffort }) => ({
          reasoningId: reasoningEffort,
          label:
            reasoningEffort === 'xhigh'
              ? 'Extra High'
              : reasoningEffort[0].toUpperCase() + reasoningEffort.slice(1),
          available: true
        })) ??
        previous?.reasoning ??
        []
    }
  })
  return {
    ...base,
    models,
    offerRevision: createHash('sha256')
      .update(base.offerRevision)
      .update(JSON.stringify(models))
      .digest('hex')
  }
}
