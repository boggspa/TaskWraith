import {
  isOllamaCloudModelId,
  normalizeOllamaModelKey
} from '../../../shared/ollamaModelAvailability'
import type { CodexModelOption } from './providerModelDefaults'
import { OLLAMA_DEFAULT_MODELS } from './providerModelDefaults'
import { canonicalModelIdForProvider, humaniseModelId } from './modelDisplayName'

export function ollamaModelCatalogKey(modelId?: string | null): string {
  const canonical = canonicalModelIdForProvider('ollama', modelId)
  return normalizeOllamaModelKey(canonical || modelId)
}

function resolveOllamaCatalogLabel(model: CodexModelOption, previous?: CodexModelOption): string {
  const id = String(model.id || '').trim()
  const humanLabel = humaniseModelId('ollama', id)
  if (humanLabel && normalizeOllamaModelKey(humanLabel) !== normalizeOllamaModelKey(id)) {
    return humanLabel
  }
  return model.label || previous?.label || id
}

export function mergeOllamaModelCatalog(models?: CodexModelOption[] | null): CodexModelOption[] {
  const byKey = new Map<string, CodexModelOption>()
  const add = (model: CodexModelOption): void => {
    if (!model?.id || model.id === 'custom') return
    const key = ollamaModelCatalogKey(model.id)
    if (!key) return
    const previous = byKey.get(key)
    byKey.set(key, {
      ...previous,
      ...model,
      label: resolveOllamaCatalogLabel(model, previous)
    })
  }
  for (const model of OLLAMA_DEFAULT_MODELS) add({ ...model, source: 'suggested' })
  if (Array.isArray(models)) {
    for (const model of models) {
      add({
        ...model,
        source: model.source ?? (isOllamaCloudModelId(model.id) ? 'cloud' : 'local')
      })
    }
  }
  const rows = [...byKey.values()]
  const present = rows.filter((row) => row.source !== 'suggested')
  const defaultRow =
    present.find((row) => row.isDefault && !row.disabled) ??
    present.find((row) => !row.disabled) ??
    rows.find((row) => row.isDefault && !row.disabled)
  const suggestions = rows
    .filter((row) => row.source === 'suggested')
    .map((row) => ({
      ...row,
      label: `${(row.label ?? row.id).replace(/ · Suggested$/, '')} · Suggested`
    }))

  return [
    ...[...present, ...suggestions].map((row) => ({
      ...row,
      isDefault: row.id === defaultRow?.id
    })),
    OLLAMA_DEFAULT_MODELS.find((model) => model.id === 'custom') || {
      id: 'custom',
      label: 'Custom model ID'
    }
  ]
}
