import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { resolvePiReasoningSupport } from '../../shared/piReasoning'
import { writePiQwenTokenPlanModelRegistration } from './PiQwenTokenPlanModelRegistration'

it('registers Qwen4-Max on the existing Token Plan route with its native effort levels', () => {
  const isolatedHomeDir = mkdtempSync(join(tmpdir(), 'pi-qwen-registration-'))
  const modelsPath = join(isolatedHomeDir, 'models.json')
  try {
    expect(writePiQwenTokenPlanModelRegistration({ isolatedHomeDir, modelId: 'qwen3.8-max' })).toBe(
      false
    )
    expect(existsSync(modelsPath)).toBe(false)
    const selection = { isolatedHomeDir, modelId: 'qwen4-max' }
    expect(writePiQwenTokenPlanModelRegistration(selection)).toBe(true)

    const provider = JSON.parse(readFileSync(modelsPath, 'utf8')).providers['qwen-token-plan']
    expect(provider.baseUrl).toBe(
      'https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1'
    )
    const [model] = provider.models
    expect(model).toMatchObject({
      id: 'qwen4-max',
      api: 'openai-completions',
      input: ['text', 'image'],
      contextWindow: 1_000_000,
      maxTokens: 131_072,
      compat: { thinkingFormat: 'qwen', supportsReasoningEffort: true }
    })
    expect(['off', ...Object.values(model.thinkingLevelMap).filter(Boolean)]).toEqual(
      resolvePiReasoningSupport('qwen-token-plan/qwen4-max').efforts
    )
    expect(() => writePiQwenTokenPlanModelRegistration(selection)).toThrow()
  } finally {
    rmSync(isolatedHomeDir, { recursive: true, force: true })
  }
})
