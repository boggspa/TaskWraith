const VIBE_PREFIX = 'mistral-vibe:'
const API_PREFIX = 'mistral-api:'

export function isMistralRuntimeWireId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(value)
}

export function mistralRuntimePickerModelId(lane: 'vibe' | 'api', model: string): string {
  return `${lane === 'vibe' ? VIBE_PREFIX : API_PREFIX}${model}`
}

export function mistralRuntimeWireModelId(
  model: string | null | undefined,
  lane: 'vibe' | 'api'
): string | null {
  const prefix = lane === 'vibe' ? VIBE_PREFIX : API_PREFIX
  if (!model?.startsWith(prefix)) return null
  const wireId = model.slice(prefix.length)
  return isMistralRuntimeWireId(wireId) ? wireId : null
}
