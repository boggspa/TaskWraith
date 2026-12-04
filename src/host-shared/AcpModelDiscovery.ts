import { withModelDiscoveryProcess } from './ModelDiscoveryProcess'

export interface AcpAdvertisedModel {
  id: string
  label: string
  description?: string
  isDefault: boolean
}

export function readAcpAdvertisedModels(result: unknown): AcpAdvertisedModel[] {
  const session = result as {
    configOptions?: unknown
    models?: { currentModelId?: unknown; availableModels?: unknown }
  } | null
  const model = Array.isArray(session?.configOptions)
    ? session.configOptions.find((item) => item?.id === 'model' || item?.category === 'model')
    : undefined
  const current = model?.currentValue ?? session?.models?.currentModelId
  const options = model?.options ?? session?.models?.availableModels
  if (!Array.isArray(options)) return []
  const rows = new Map<string, AcpAdvertisedModel>()
  for (const option of options.slice(0, 128)) {
    const id = option?.value ?? option?.modelId
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/.test(id)) continue
    rows.set(id, {
      id,
      label: typeof option.name === 'string' ? option.name.trim().slice(0, 160) || id : id,
      description:
        typeof option.description === 'string' ? option.description.slice(0, 256) : undefined,
      isDefault: id === current
    })
  }
  return [...rows.values()]
}

export function discoverAcpModels(input: {
  binary: string
  args: string[]
  env: NodeJS.ProcessEnv
  clientVersion: string
}): Promise<AcpAdvertisedModel[]> {
  return withModelDiscoveryProcess({ ...input, protocol: 'acp' }, async (request, cwd) => {
    const result = await request('session/new', { cwd, mcpServers: [] })
    return readAcpAdvertisedModels(result)
  })
}
