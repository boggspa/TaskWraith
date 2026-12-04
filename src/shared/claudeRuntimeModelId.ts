const PREFIX = 'claude-cli:'
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}(?:\[1m\])?$/

/** Aliases keep their native meaning even when TaskWraith has a legacy alias mapping. */
export function claudeRuntimePickerModelId(value: unknown): string | null {
  if (typeof value !== 'string' || !MODEL_ID.test(value)) return null
  return value.startsWith('claude-') && !value.endsWith('-1m') ? value : `${PREFIX}${value}`
}

export function claudeRuntimeWireModelId(id: string): string | null {
  if (!id.startsWith(PREFIX)) return null
  const value = id.slice(PREFIX.length)
  return MODEL_ID.test(value) ? value : null
}
