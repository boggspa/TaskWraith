/**
 * Canonical style identifier and visual helpers for the AntiGravity composer shell.
 *
 * Kept in a focused module so `Composer.tsx`, `ComposerShellPreview.tsx`,
 * `CombinedPermissionsPicker.tsx`, `composerVoicePlacement.ts`, and
 * `composerChipFormat.ts` share one source of truth for the AntiGravity shell
 * layout, preview copy, and model-chip formatting.
 */
export const ANTIGRAVITY_COMPOSER_STYLE = 'antigravity' as const

export function isAntigravityComposerStyle(style: string | null | undefined): boolean {
  return style === ANTIGRAVITY_COMPOSER_STYLE
}

export const ANTIGRAVITY_PREVIEW_MODEL_ID = 'gemini-4-neon-xhigh'
export const ANTIGRAVITY_PREVIEW_PERMISSION_VALUE = 'default'
export const ANTIGRAVITY_PREVIEW_SELECTED_REASONING = 'xhigh'
export const ANTIGRAVITY_PREVIEW_REASONING_OPTIONS = [{ value: 'xhigh', label: 'Extra High' }]

/**
 * Per-shell preview copy. Lives here rather than in `ComposerShellPreview.tsx`
 * so lib modules reached by the Node typecheck (via `composerChipFormat.ts`)
 * never pull renderer UI into that program.
 */
export interface ComposerPreviewMeta {
  providerLabel: string
  modelLabel: string
  permissionLabel: string
  placeholder: string
}

export const ANTIGRAVITY_COMPOSER_PREVIEW_META: ComposerPreviewMeta = {
  providerLabel: 'AntiGravity',
  modelLabel: 'Gemini 4 Neon',
  permissionLabel: 'Turbo',
  placeholder: 'Ask anything, @ to mention, / for actions'
}

/**
 * AntiGravity's model chip renders the model name followed directly by a
 * space-separated muted effort suffix (e.g. `Gemini 4 Neon Extra High`),
 * without a middot separator.
 */
export function formatAntigravityComposerChip(modelLabel: string, reasoning: string): string {
  const trimmedModel = modelLabel.trim()
  const trimmedReasoning = reasoning.trim()
  if (!trimmedReasoning) return trimmedModel
  if (!trimmedModel) return trimmedReasoning
  return `${trimmedModel} ${trimmedReasoning}`
}
