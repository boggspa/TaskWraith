/**
 * The model tables in the user's own Mistral Vibe config.
 *
 * Vibe merges `~/.vibe/config.toml` into its own catalogue. TaskWraith reads
 * the user-defined Large 4 context window for the desktop meter.
 *
 * The parse is a deliberately small TOML reader — only the `[[models]]`
 * array-of-tables and the scalar keys TaskWraith acts on. Anything else in
 * the file (`[tools.bash]` allowlists, `installed_agents`, the top-level
 * settings) is ignored rather than half-understood.
 */
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { MISTRAL_LARGE_4_MODEL_ID, MISTRAL_LARGE_4_VIBE_MODEL_ID } from '../../shared/mistralModels'

export interface MistralVibeConfigModel {
  /** The alias Vibe exposes the model under (`config.models[].alias`). */
  alias: string
  /** The upstream model id Vibe sends (`config.models[].name`). */
  name?: string
  /** The provider the entry points at. Vibe's default provider is `mistral`. */
  provider?: string
  /** The label the user's own config gives the model. */
  displayName?: string
  /** `max_context_length` from the entry, when it declares one. */
  contextWindow?: number
  /** `thinking` from the entry — the level the model opens at. */
  thinking?: string
  /** `supports_images` from the entry. */
  supportsImages?: boolean
}

const MODEL_TABLE_HEADER = /^\s*\[\[\s*models\s*\]\]\s*(?:#.*)?$/
const ANY_TABLE_HEADER = /^\s*\[/

/**
 * The Vibe home whose `config.toml` the child will read.
 *
 * Vibe resolves `VIBE_HOME` and falls back to `~/.vibe` (see
 * vibe/core/paths/_vibe_home.py). TaskWraith must read the SAME file the
 * child reads — the config that matters is the one the child will use, not
 * the one this process happens to sit next to (the same rule
 * `mistralCredentialStateEvidence` already follows for the seal).
 */
export function mistralVibeHome(
  environment: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): string {
  const override = environment.VIBE_HOME
  return typeof override === 'string' && override.trim() ? override.trim() : join(home, '.vibe')
}

function scalarValue(line: string): { key: string; value: string } | null {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.+?)\s*$/)
  if (!match) return null
  return { key: match[1], value: match[2] }
}

function stringValue(raw: string): string | undefined {
  const match = raw.match(/^"([^"]*)"$/) || raw.match(/^'([^']*)'$/)
  return match ? match[1] : undefined
}

function numberValue(raw: string): number | undefined {
  const match = raw.match(/^-?\d+(?:\.\d+)?$/)
  if (!match) return undefined
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : undefined
}

function booleanValue(raw: string): boolean | undefined {
  if (raw === 'true') return true
  if (raw === 'false') return false
  return undefined
}

/**
 * Parse the `[[models]]` entries out of a Vibe config body.
 *
 * Only Mistral-provider entries are returned: the `llamacpp` provider is a
 * local server the user runs, not a Mistral quota, and must never be treated
 * as one.
 */
export function parseMistralVibeConfigModels(
  configBody: string,
  includeOtherProviders = false
): MistralVibeConfigModel[] {
  const models: MistralVibeConfigModel[] = []
  let inModelTable = false
  let current: Record<string, string> | null = null

  const flush = (): void => {
    if (!current) return
    const alias = stringValue(current.alias ?? '')
    const provider = stringValue(current.provider ?? '') ?? 'mistral'
    if (alias && (includeOtherProviders || provider.toLowerCase() === 'mistral')) {
      const contextWindow = numberValue(current.max_context_length ?? '')
      const supportsImages = booleanValue(current.supports_images ?? '')
      models.push({
        alias,
        ...(stringValue(current.name ?? '') ? { name: stringValue(current.name ?? '') } : {}),
        provider,
        ...(stringValue(current.display_name ?? '')
          ? { displayName: stringValue(current.display_name ?? '') }
          : {}),
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(stringValue(current.thinking ?? '')
          ? { thinking: stringValue(current.thinking ?? '') }
          : {}),
        ...(supportsImages !== undefined ? { supportsImages } : {})
      })
    }
    current = null
  }

  for (const line of configBody.split(/\r?\n/)) {
    if (MODEL_TABLE_HEADER.test(line)) {
      flush()
      inModelTable = true
      current = {}
      continue
    }
    if (ANY_TABLE_HEADER.test(line)) {
      flush()
      inModelTable = false
      continue
    }
    if (!inModelTable || !current) continue
    const scalar = scalarValue(line)
    if (!scalar) continue
    current[scalar.key] = scalar.value
  }
  flush()
  return models
}

/**
 * Read the user's Vibe config and return its Mistral model entries.
 *
 * A missing, unreadable, or malformed config yields an empty list — never an
 * error. The caller treats that as "this user has no Vibe-config models",
 * which is the same answer as a config that holds none.
 */
export async function readMistralVibeConfigModels(
  vibeHome: string,
  includeOtherProviders = false
): Promise<MistralVibeConfigModel[]> {
  try {
    const body = await fs.readFile(join(vibeHome, 'config.toml'), 'utf8')
    return parseMistralVibeConfigModels(body, includeOtherProviders)
  } catch {
    return []
  }
}

/** The entry a user has configured for one alias, if any. */
export function mistralVibeConfigModelByAlias(
  models: readonly MistralVibeConfigModel[],
  alias: string
): MistralVibeConfigModel | undefined {
  const wanted = alias.trim().toLowerCase()
  return models.find((model) => model.alias.trim().toLowerCase() === wanted)
}

/** Apply the Large 4 Vibe context override to the existing catalogue row. */
export function withMistralVibeContextWindow<T extends { id: string }>(
  rows: readonly T[],
  vibeModels: readonly MistralVibeConfigModel[]
): Array<T | (T & { contextWindow: number })> {
  const contextWindow = mistralVibeConfigModelByAlias(
    vibeModels,
    MISTRAL_LARGE_4_MODEL_ID
  )?.contextWindow
  return rows.map((row) =>
    row.id === MISTRAL_LARGE_4_VIBE_MODEL_ID && contextWindow ? { ...row, contextWindow } : row
  )
}
