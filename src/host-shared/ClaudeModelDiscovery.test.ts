import { expect, it } from 'vitest'
import { projectClaudeRuntimeModels } from './ClaudeModelDiscovery'
import { claudeRuntimeWireModelId } from '../shared/claudeRuntimeModelId'

it('preserves provider-advertised aliases, concrete IDs, and effort values', () => {
  const models = projectClaudeRuntimeModels([
    { value: 'default', displayName: 'Account default', description: '' },
    { value: 'fable', displayName: 'Fable', description: '', supportedEffortLevels: ['max'] },
    { value: 'claude-next', displayName: 'Next', description: '', supportedEffortLevels: ['high'] },
    { value: 'opus[1m]', displayName: 'Opus (1M)', description: '' },
    { value: '--bad', displayName: 'Bad', description: '' }
  ])
  expect(models.map(({ id }) => id)).toEqual([
    'claude-cli:default',
    'claude-cli:fable',
    'claude-next',
    'claude-cli:opus[1m]'
  ])
  expect(models[0].isDefault).toBe(true)
  expect(models[1].supportedReasoningEfforts).toEqual([{ reasoningEffort: 'max' }])
  expect(claudeRuntimeWireModelId(models[1].id)).toBe('fable')
  expect(claudeRuntimeWireModelId(models[3].id)).toBe('opus[1m]')
})
