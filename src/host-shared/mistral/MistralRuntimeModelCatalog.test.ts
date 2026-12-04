import { expect, it } from 'vitest'
import { modelRequiresApiKey } from '../../shared/apiKeyModelIndicator'
import { mistralRuntimeWireModelId } from '../../shared/mistralRuntimeModelId'
import {
  mergeMistralRuntimeModels,
  projectMistralApiModels,
  projectMistralVibeModels
} from './MistralRuntimeModelCatalog'

it('keeps same-name Vibe and API models on their own launch routes', () => {
  const api = projectMistralApiModels(
    {
      data: [
        {
          id: 'new-coder',
          name: 'New Coder',
          capabilities: { completion_chat: true, function_calling: true }
        },
        { id: 'fine-tune:one', capabilities: { completion_chat: true, function_calling: true } },
        { id: 'embed-only', capabilities: { embedding: true } },
        {
          id: 'retired',
          deprecation: '2020-01-01',
          capabilities: { completion_chat: true, function_calling: true }
        }
      ]
    },
    []
  )
  const vibe = projectMistralVibeModels(
    [
      { id: 'new-coder', label: 'New Coder', isDefault: false },
      { id: 'mistral-large-4-0', label: 'Large 4', isDefault: false },
      { id: 'other-route', label: 'Other route', isDefault: false }
    ],
    [{ alias: 'other-route', provider: 'llamacpp' }]
  )
  const rows = mergeMistralRuntimeModels(
    [{ id: 'mistral-large-4-hosted', label: 'Large 4 (Vibe Plan)' }],
    [...vibe, ...api]
  )
  expect(rows.map((row) => row.id)).toEqual([
    'mistral-large-4-hosted',
    'mistral-vibe:new-coder',
    'mistral-api:new-coder',
    'mistral-api:fine-tune:one'
  ])
  expect(modelRequiresApiKey('mistral', rows[1].id)).toBe(false)
  expect(modelRequiresApiKey('mistral', rows[2].id)).toBe(true)
  expect(mistralRuntimeWireModelId(rows[1].id, 'vibe')).toBe('new-coder')
  expect(mistralRuntimeWireModelId(rows[2].id, 'api')).toBe('new-coder')
})
