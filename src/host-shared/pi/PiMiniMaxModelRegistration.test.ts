import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { resolvePiReasoningSupport } from '../../shared/piReasoning'
import { writePiMiniMaxModelRegistration } from './PiMiniMaxModelRegistration'

it('registers the case-sensitive M4 route with adaptive thinking and leaves bundled models alone', () => {
  const isolatedHomeDir = mkdtempSync(join(tmpdir(), 'pi-minimax-registration-'))
  const modelsPath = join(isolatedHomeDir, 'models.json')
  try {
    expect(writePiMiniMaxModelRegistration({ isolatedHomeDir, modelId: 'MiniMax-M3' })).toBe(false)
    expect(existsSync(modelsPath)).toBe(false)
    const selection = { isolatedHomeDir, modelId: 'MiniMax-M4' }
    expect(writePiMiniMaxModelRegistration(selection)).toBe(true)

    const [model] = JSON.parse(readFileSync(modelsPath, 'utf8')).providers.minimax.models
    expect(model).toMatchObject({
      id: 'MiniMax-M4',
      api: 'anthropic-messages',
      input: ['text', 'image'],
      contextWindow: 1_000_000,
      maxTokens: 262_144,
      compat: { forceAdaptiveThinking: true }
    })
    expect(Object.values(model.thinkingLevelMap).filter(Boolean)).toEqual(
      resolvePiReasoningSupport('minimax/MiniMax-M4').efforts
    )
    expect(writePiMiniMaxModelRegistration.bind(null, selection)).toThrow()
  } finally {
    rmSync(isolatedHomeDir, { recursive: true, force: true })
  }
})
