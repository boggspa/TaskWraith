/**
 * AntiGravity picker grouping: the agy catalogue (live discovery AND the
 * static floor) prints one bare wire id per reasoning variant —
 * `gemini-3.6-flash-high/-medium/-low` — with labels equal to ids. The
 * composer picker instead lists each HOST model once with a human-readable
 * name and drives the variant through the shared reasoning slider.
 *
 * The grouping is PATTERN-based (a recognized reasoning suffix),
 * not a static relabel table, so live-discovered future variants group the
 * same way and an unknown id degrades to a prettified passthrough row.
 * `-thinking` is deliberately NOT an effort suffix — it names a distinct
 * model. Dispatch, persistence, pricing and context-window accounting all
 * keep seeing the CONCRETE variant id: the grouped row's id simply follows
 * the currently-selected variant of its family (falling back to the
 * catalogue-first variant), so selecting a row or moving the slider only
 * ever swaps which concrete id is selected.
 */

import { ANTIGRAVITY_GEMINI_API_MODEL_ID_PREFIX } from './antigravityGeminiApiModelNaming'

/**
 * Official-ACP catalogue namespace. Shared cannot import main's `ACP_TOKEN`
 * / `ANTIGRAVITY_ACP_MODEL_ID_PREFIX`; persisted picker ids freeze
 * `antigravity-acp:` the same way `gemini-api:` is mirrored in this module.
 * Strip before display-name and grouping so ACP rows read and group like
 * their CLI counterparts. Do not strip `gemini-api:` — that lane keeps its
 * own curated labels.
 */
const ANTIGRAVITY_ACP_MODEL_ID_PREFIX = 'antigravity-acp:'

function stripAntigravityAcpModelNamespace(modelId: string): string {
  const trimmed = modelId.trim()
  const lower = trimmed.toLowerCase()
  if (lower.startsWith(ANTIGRAVITY_ACP_MODEL_ID_PREFIX)) {
    return trimmed.slice(ANTIGRAVITY_ACP_MODEL_ID_PREFIX.length)
  }
  return trimmed
}

export type AntigravityEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export type AntigravityReasoningEffort = AntigravityEffort | 'on'

/** Slider presentation order (matches the Grok/Cursor ladder, low → high). */
export const ANTIGRAVITY_EFFORT_ORDER: readonly AntigravityEffort[] = [
  'low',
  'medium',
  'high',
  'xhigh',
  'max'
]

export function normalizeAgyReasoningEffort(
  value: string | null | undefined
): AntigravityEffort | null {
  if (typeof value !== 'string') return null
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/^(?:extra|x)[-_ ]?high$/, 'xhigh')
  return ANTIGRAVITY_EFFORT_ORDER.find((effort) => effort === normalized) ?? null
}

const VARIANT_EFFORT_SUFFIX = /-(extra[-_]?high|x[-_]?high|max|high|medium|low)$/
export const FAST_MODEL_IDS = new Set(['flash-3.7', 'flash-3.6', 'flash-3.5'])

const FIXED_REASONING_MODELS: Record<string, AntigravityReasoningEffort> = {
  'claude-sonnet-4-6': 'on',
  'claude-sonnet-4-6-thinking': 'on',
  'claude-opus-4-6': 'on',
  'claude-opus-4-6-thinking': 'on',
  'gpt-oss-120b-medium': 'medium'
}

export function antigravityEffortForModelId(modelId: string): AntigravityReasoningEffort | null {
  const normalized = stripAntigravityAcpModelNamespace(modelId).toLowerCase()
  if (normalized.startsWith(ANTIGRAVITY_GEMINI_API_MODEL_ID_PREFIX)) return null
  const match = VARIANT_EFFORT_SUFFIX.exec(normalized)
  if (match) return normalizeAgyReasoningEffort(match[1])
  if (normalized.endsWith('-thinking')) return 'on'
  return FIXED_REASONING_MODELS[normalized] ?? null
}

function collectDisplayNameTokens(modelId: string): string[] {
  const normalized = modelId.trim().toLowerCase()
  const fixedEffort = FIXED_REASONING_MODELS[normalized]
  const suffixToStrip = fixedEffort === 'on' ? '-thinking' : fixedEffort ? `-${fixedEffort}` : ''
  const baseId =
    suffixToStrip && normalized.endsWith(suffixToStrip)
      ? normalized.slice(0, -suffixToStrip.length)
      : normalized
  const tokens = baseId.split('-').filter(Boolean)
  const words: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    const lower = token.toLowerCase()
    if (lower === 'gpt' && tokens[i + 1]?.toLowerCase() === 'oss') {
      words.push('GPT-OSS')
      i += 1
      continue
    }
    // Consecutive bare integers are a dotted version: sonnet-4-6 → 4.6.
    if (/^\d+$/.test(token)) {
      const parts = [token]
      while (/^\d+$/.test(tokens[i + 1] || '')) {
        parts.push(tokens[i + 1])
        i += 1
      }
      words.push(parts.join('.'))
      continue
    }
    // Parameter-size tokens keep their magnitude: 120b → 120B.
    const sizeMatch = /^(\d+(?:\.\d+)?)b$/.exec(lower)
    if (sizeMatch) {
      words.push(`${sizeMatch[1]}B`)
      continue
    }
    // Dotted versions pass through: 3.6 → 3.6.
    if (/^\d+(?:\.\d+)+$/.test(token)) {
      words.push(token)
      continue
    }
    words.push(token.charAt(0).toUpperCase() + token.slice(1))
  }
  if (FAST_MODEL_IDS.has(normalized)) {
    words.push('Fast')
  }
  return words
}

export interface AntigravityVariantGroup {
  baseId: string
  displayName: string
  /** Present variants in ascending effort order. */
  variants: Array<{ effort: AntigravityEffort; id: string; ultraTaskSupported?: boolean }>
  /** Catalogue-first variant — what a fresh click on the row selects. */
  defaultId: string
}

export interface AntigravityGroupedModelRow {
  id: string
  label: string
  ultraTaskSupported?: boolean
  /** Concrete wire-model variants retained for a consumer that needs to
   * switch the family through the reasoning ladder. */
  antigravityVariants?: AntigravityVariantGroup['variants']
}

interface CatalogueOptionLike {
  id: string
  label?: string
  ultraTaskSupported?: boolean
}

/** Human-readable name for a bare agy id ('gemini-3.6-flash' → 'Gemini 3.6
 * Flash', 'claude-sonnet-4-6' → 'Claude Sonnet 4.6', 'gpt-oss-120b' →
 * 'GPT-OSS 120B'). Generic word rules plus a tiny exception map; an unknown
 * id still comes out readable. */
export function antigravityDisplayName(baseId: string): string {
  const normalized = stripAntigravityAcpModelNamespace(baseId).toLowerCase()
  if (normalized === 'claude-sonnet-4-6' || normalized === 'claude-sonnet-4-6-thinking')
    return 'Sonnet 4.6'
  if (normalized === 'claude-opus-4-6' || normalized === 'claude-opus-4-6-thinking')
    return 'Opus 4.6'
  if (normalized.startsWith('gpt-oss-120b')) return 'GPT-OSS (120B Param)'
  return collectDisplayNameTokens(normalized).join(' ')
}

function collectGroups(options: ReadonlyArray<CatalogueOptionLike>): {
  groupsByBase: Map<string, AntigravityVariantGroup>
  orderedEntries: Array<
    | { kind: 'group'; baseId: string }
    | { kind: 'single'; id: string; label?: string; ultraTaskSupported?: boolean }
  >
} {
  const groupsByBase = new Map<string, AntigravityVariantGroup>()
  const orderedEntries: Array<
    | { kind: 'group'; baseId: string }
    | { kind: 'single'; id: string; label?: string; ultraTaskSupported?: boolean }
  > = []
  for (const option of options) {
    const id = option.id
    if (id === 'custom') continue
    // The Gemini API lane is a different namespace with its own CURATED
    // labels (antigravityGeminiApiModelNaming) and no effort-suffix
    // convention — those rows pass through completely untouched. Grouping
    // and prettifying apply to the agy CLI lane's bare ids only.
    if (id.startsWith(ANTIGRAVITY_GEMINI_API_MODEL_ID_PREFIX)) {
      orderedEntries.push({
        kind: 'single',
        id,
        label: option.label,
        ultraTaskSupported: option.ultraTaskSupported
      })
      continue
    }
    const semanticId = stripAntigravityAcpModelNamespace(id)
    const normalized = semanticId.toLowerCase()
    const match = FIXED_REASONING_MODELS[normalized] ? null : VARIANT_EFFORT_SUFFIX.exec(normalized)
    const effort = normalizeAgyReasoningEffort(match?.[1])
    if (!match || !effort) {
      // A curated label (differing from the id) is authored — keep it.
      const curated =
        option.label && option.label !== id && option.label !== semanticId
          ? option.label
          : undefined
      orderedEntries.push({
        kind: 'single',
        id,
        label: curated,
        ultraTaskSupported: option.ultraTaskSupported
      })
      continue
    }
    const baseId = normalized.slice(0, match.index)
    // Each namespace represents a different executable route.
    const groupKey = id.trim().toLowerCase().startsWith(ANTIGRAVITY_ACP_MODEL_ID_PREFIX)
      ? `${ANTIGRAVITY_ACP_MODEL_ID_PREFIX}${baseId}`
      : baseId
    let group = groupsByBase.get(groupKey)
    if (!group) {
      group = {
        baseId,
        displayName: antigravityDisplayName(baseId),
        variants: [],
        defaultId: id
      }
      groupsByBase.set(groupKey, group)
      orderedEntries.push({ kind: 'group', baseId: groupKey })
    }
    if (!group.variants.some((variant) => variant.id === id)) {
      group.variants.push({
        effort,
        id,
        ...(typeof option.ultraTaskSupported === 'boolean'
          ? { ultraTaskSupported: option.ultraTaskSupported }
          : {})
      })
    }
  }
  for (const group of groupsByBase.values()) {
    group.variants.sort(
      (a, b) =>
        ANTIGRAVITY_EFFORT_ORDER.indexOf(a.effort) - ANTIGRAVITY_EFFORT_ORDER.indexOf(b.effort)
    )
  }
  return { groupsByBase, orderedEntries }
}

/** One picker row per host model, catalogue order preserved by first
 * appearance. A grouped row's id follows the selected variant of its family
 * so the picker's `id === selectedModelId` check works unchanged. */
export function groupAntigravityModelRows(
  options: ReadonlyArray<CatalogueOptionLike>,
  selectedModelId?: string
): AntigravityGroupedModelRow[] {
  const { groupsByBase, orderedEntries } = collectGroups(options)
  return orderedEntries.map((entry) => {
    if (entry.kind === 'single') {
      return {
        id: entry.id,
        label: entry.label ?? antigravityDisplayName(entry.id),
        ...(typeof entry.ultraTaskSupported === 'boolean'
          ? { ultraTaskSupported: entry.ultraTaskSupported }
          : {})
      }
    }
    const group = groupsByBase.get(entry.baseId)!
    const selected = selectedModelId
      ? group.variants.find((variant) => variant.id === selectedModelId)
      : undefined
    const resolved = selected ?? group.variants.find((variant) => variant.id === group.defaultId)!
    return {
      id: resolved.id,
      label: group.displayName,
      antigravityVariants: group.variants,
      ...(typeof resolved.ultraTaskSupported === 'boolean'
        ? { ultraTaskSupported: resolved.ultraTaskSupported }
        : {})
    }
  })
}

/** Ladder label for one antigravity stop. The fixed-reasoning rows carry `on`,
 * which reads as "Thinking" — it is a mode, not an effort level. */
export function antigravityEffortLabel(effort: AntigravityReasoningEffort): string {
  if (effort === 'on') return 'Thinking'
  if (effort === 'xhigh') return 'Extra High'
  return effort.charAt(0).toUpperCase() + effort.slice(1)
}

export interface AntigravityReasoningLadderOption {
  value: string
  label: string
}

/** The variant family containing `modelId`, or null for suffix-less models. */
export function antigravityVariantGroupForModel(
  options: ReadonlyArray<CatalogueOptionLike>,
  modelId: string
): AntigravityVariantGroup | null {
  const { groupsByBase } = collectGroups(options)
  for (const group of groupsByBase.values()) {
    if (group.variants.some((variant) => variant.id === modelId)) return group
  }
  return null
}

/**
 * The wire model UltraTask rides on for `modelId`. A variant family maps onto
 * its highest present variant. A
 * fixed-reasoning row is already at its ceiling and maps onto itself. Null when
 * the model has no reasoning of its own for UltraTask to sit on top of.
 */
export function antigravityUltraTaskTargetId(
  options: ReadonlyArray<CatalogueOptionLike>,
  modelId: string
): string | null {
  const group = antigravityVariantGroupForModel(options, modelId)
  if (group) return group.variants[group.variants.length - 1]?.id ?? null
  return antigravityEffortForModelId(modelId) ? modelId : null
}

/**
 * The reasoning stops one AntiGravity model offers. The composer and both seat
 * editors all derive their ladder here so the stop a picker shows is always the
 * stop that dispatches.
 *
 * - A variant family (`gemini-3.8-flash-low|-medium|-high`) offers its present
 *   variants; choosing one swaps the concrete wire id.
 * - A fixed-reasoning row (`claude-sonnet-4-6`, `claude-opus-4-6-thinking`,
 *   `gpt-oss-120b-medium`) offers its ONE real stop, labelled Thinking/Medium.
 *   It is deliberately NOT seeded with an `off` bottom stop: these models
 *   cannot stop reasoning, so an Off stop would be a lie.
 * - Anything with no reasoning of its own (the `gemini-api:` lane, the Fast
 *   rows) offers nothing; UltraTask alone still gets an `off` bottom stop so it
 *   stays opt-in rather than becoming the ladder's only — and therefore locked
 *   — value.
 */
export function antigravityReasoningLadderOptions(
  options: ReadonlyArray<CatalogueOptionLike>,
  modelId: string,
  ultraTaskSupported: boolean
): AntigravityReasoningLadderOption[] {
  const group = antigravityVariantGroupForModel(options, modelId)
  const fixedEffort = group ? null : antigravityEffortForModelId(modelId)
  const stops: AntigravityReasoningLadderOption[] = group
    ? [...new Set(group.variants.map((variant) => variant.effort))].map((effort) => ({
        value: effort,
        label: antigravityEffortLabel(effort)
      }))
    : fixedEffort
      ? [{ value: fixedEffort, label: antigravityEffortLabel(fixedEffort) }]
      : []
  if (!ultraTaskSupported) return stops
  const ultraTaskStop = { value: 'ultraTask', label: 'UltraTask' }
  return antigravityUltraTaskTargetId(options, modelId)
    ? [...stops, ultraTaskStop]
    : [{ value: 'off', label: 'Off' }, ultraTaskStop]
}
