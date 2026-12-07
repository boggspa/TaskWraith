import type { ComposerStyle } from '../../../main/store/types'
import { isAntigravityComposerStyle } from './antigravityComposerShell'

export type ComposerVoicePlacement = 'permissions' | 'action-row' | 'send-cluster'

export function composerVoicePlacementForStyle(style: ComposerStyle): ComposerVoicePlacement {
  if (isAntigravityComposerStyle(style)) {
    return 'send-cluster'
  }
  switch (style) {
    // ChatGPT shell borrows Cursor's capsule body + satellite controls, so the
    // voice control lives in the permissions row exactly as Cursor's does.
    case 'claude':
    case 'gemini':
    case 'cursor':
    case 'chatgpt':
    case 'modular':
    case 'obsidian':
    case 'alabaster':
      return 'permissions'
    case 'codex':
    case 'antigravity':
      return 'send-cluster'
    case 'default':
    case 'grok':
    case 'kimi':
    case 'terminal':
    case 'stub':
    case 'satellite':
      return 'action-row'
  }
}
