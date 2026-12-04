import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findPiStaticModel } from './PiModels'

/** Pi 0.84.2 predates Qwen4-Max. Register it against Pi's existing Token Plan endpoint. */
export function writePiQwenTokenPlanModelRegistration(input: {
  isolatedHomeDir: string
  modelId: string
}): boolean {
  if (input.modelId !== 'qwen4-max') return false
  const model = findPiStaticModel('qwen-token-plan/qwen4-max')
  if (!model) return false

  const config = {
    providers: {
      'qwen-token-plan': {
        baseUrl: 'https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1',
        models: [
          {
            id: model.modelId,
            name: model.label,
            api: 'openai-completions',
            reasoning: model.thinking,
            input: ['text', 'image'],
            contextWindow: model.contextWindow,
            maxTokens: model.maxOutputTokens,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            compat: {
              thinkingFormat: 'qwen',
              supportsDeveloperRole: false,
              supportsStore: false,
              supportsReasoningEffort: true
            },
            thinkingLevelMap: {
              minimal: null,
              low: 'low',
              medium: null,
              high: 'high',
              xhigh: 'xhigh',
              max: null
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
