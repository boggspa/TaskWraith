import type { ComposerStyle } from '../../../main/store/types'
import { isAntigravityComposerStyle } from './antigravityComposerShell'

const COMPOSER_GIT_ACTION_ICON_STYLES = new Set<ComposerStyle>([
  'default',
  'codex',
  // ChatGPT inherits Codex's tucked-tab above-row, incl. its git-commit icon action.
  'chatgpt',
  'grok',
  'gemini',
  'kimi',
  'modular',
  'terminal',
  'stub',
  'satellite',
  'obsidian',
  'alabaster'
])

export function composerGitActionUsesCommitIcon(
  composerStyle: ComposerStyle | null | undefined
): boolean {
  if (isAntigravityComposerStyle(composerStyle)) return true
  return Boolean(composerStyle && COMPOSER_GIT_ACTION_ICON_STYLES.has(composerStyle))
}
