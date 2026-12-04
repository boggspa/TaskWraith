import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { discoverAcpModels, type AcpAdvertisedModel } from '../AcpModelDiscovery'
import { RuntimeModelCatalog, runtimeModelCatalogFileIdentity } from '../RuntimeModelCatalog'
import {
  canonicalKimiTaskWraithModelId,
  isKimiManagedRuntimeModelId,
  isKimiK3Model
} from '../../shared/kimiModels'
import {
  parseKimiManagedModelAliases,
  projectKimiManagedModelRows,
  type KimiManagedModelRow
} from './KimiManagedModelCatalog'

export function projectKimiRuntimeModels(
  advertised: readonly AcpAdvertisedModel[],
  config: string,
  fallback: readonly KimiManagedModelRow[]
): KimiManagedModelRow[] {
  const aliases = parseKimiManagedModelAliases(config)
  const known = new Map(
    (projectKimiManagedModelRows(config, fallback) ?? fallback).map((row) => [row.id, row])
  )
  const rows = advertised.flatMap((option): KimiManagedModelRow[] => {
    if (!isKimiManagedRuntimeModelId(option.id) || isKimiK3Model(option.id)) return []
    const canonical = canonicalKimiTaskWraithModelId(option.id)
    const configRow = aliases.get(option.id)
    if (!configRow) return []
    const base = canonical ? known.get(canonical) : undefined
    const efforts = configRow.supportEfforts?.filter((effort) =>
      ['low', 'high', 'max'].includes(effort)
    )
    return [
      {
        ...base,
        id: canonical ?? option.id,
        label: base?.label ?? option.label,
        isDefault: option.isDefault,
        contextWindow: configRow.maxContextSize ?? base?.contextWindow,
        supportedReasoningEfforts: efforts?.length
          ? efforts.map((reasoningEffort) => ({ reasoningEffort }))
          : base?.supportedReasoningEfforts,
        defaultReasoningEffort:
          configRow.defaultEffort && efforts?.includes(configRow.defaultEffort)
            ? configRow.defaultEffort
            : base?.defaultReasoningEffort
      }
    ]
  })
  if (rows.length && !rows.some((row) => row.isDefault)) rows[0].isDefault = true
  return rows
}

export function createKimiRuntimeModelCatalog() {
  const catalog = new RuntimeModelCatalog<KimiManagedModelRow[]>()
  return async (input: {
    binary: string | null | undefined
    home: string
    env: NodeJS.ProcessEnv
    clientVersion: string
    fallback: readonly KimiManagedModelRow[]
  }): Promise<KimiManagedModelRow[] | null> => {
    try {
      const configPath = join(input.home, 'config.toml')
      const config = await readFile(configPath, 'utf8')
      const fallback = projectKimiManagedModelRows(config, input.fallback)
      if (!input.binary) return fallback
      const binary = input.binary
      const identity = await Promise.all(
        [binary, configPath, join(input.home, 'credentials')].map(runtimeModelCatalogFileIdentity)
      )
      const rows = await catalog.read(JSON.stringify(identity), async () => {
        const advertised = await discoverAcpModels({
          binary,
          args: ['acp'],
          env: { ...input.env, KIMI_CODE_HOME: input.home },
          clientVersion: input.clientVersion
        })
        const projected = projectKimiRuntimeModels(advertised, config, input.fallback)
        return projected.length ? projected : undefined
      })
      return rows ?? fallback
    } catch {
      return null
    }
  }
}
