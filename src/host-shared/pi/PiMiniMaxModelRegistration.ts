import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findPiStaticModel } from './PiModels'

/** Register M4 for the pinned Pi release, which predates the model. */
export function writePiMiniMaxModelRegistration(input: {
  isolatedHomeDir: string
  modelId: string
}): boolean {
  if (input.modelId !== 'MiniMax-M4') return false
  const model = findPiStaticModel(`minimax/${input.modelId}`)
  if (!model) return false

  const config = {
    providers: {
      minimax: {
        models: [
          {
            id: model.modelId,
            name: 'MiniMax M4',
            api: 'anthropic-messages',
            reasoning: model.thinking,
            input: ['text', 'image'],
            contextWindow: model.contextWindow,
            maxTokens: model.maxOutputTokens,
            cost: { input: 0.8, output: 3.1, cacheRead: 0.05, cacheWrite: 0 },
            // MiniMax requires adaptive thinking for M4 and rejects Off.
            compat: { forceAdaptiveThinking: true },
            thinkingLevelMap: {
              off: null,
              minimal: null,
              low: 'low',
              medium: 'medium',
              high: 'high',
              xhigh: 'xhigh',
              max: 'max'
            }
          }
        ]
      }
    }
  }
  writeFileSync(join(input.isolatedHomeDir, 'models.json'), JSON.stringify(config), {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx'
  })
  return true
}
