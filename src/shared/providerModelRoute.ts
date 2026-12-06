export interface ProviderModelRoute {
  provider: string
  source: 'cli' | 'api-key'
  accountId: string
  connectionRevision: string
  modelId: string
}

const PREFIX = 'provider-route:'
const ROUTE =
  // eslint-disable-next-line no-control-regex -- Model IDs must reject C0 controls and DEL.
  /^provider-route:([a-z][a-z0-9-]{0,31}):(cli|api-key):([a-z0-9-]{1,64}):([a-f0-9]{24}):([^\s\u0000-\u001f\u007f]{1,256})$/

export function isProviderModelRouteId(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(PREFIX)
}

export function providerModelRouteId(route: ProviderModelRoute): string {
  return `${PREFIX}${route.provider}:${route.source}:${route.accountId}:${route.connectionRevision}:${route.modelId}`
}

export function parseProviderModelRoute(value: unknown): ProviderModelRoute | null {
  if (!isProviderModelRouteId(value)) return null
  const match = ROUTE.exec(value)
  if (!match) return null
  const [, provider, source, accountId, connectionRevision, modelId] = match
  return {
    provider,
    source: source === 'cli' ? 'cli' : 'api-key',
    accountId,
    connectionRevision,
    modelId
  }
}

export function providerModelWireId(id: string): string {
  return parseProviderModelRoute(id)?.modelId ?? id
}

export function sameProviderConnection(a: unknown, b: unknown): boolean {
  const left = parseProviderModelRoute(a)
  const right = parseProviderModelRoute(b)
  if (!left || !right) return !left && !right
  return (
    left.provider === right.provider &&
    left.source === right.source &&
    left.accountId === right.accountId &&
    left.connectionRevision === right.connectionRevision
  )
}
