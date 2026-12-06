import { describe, expect, it } from 'vitest'
import { providerModelRouteId } from '../../../shared/providerModelRoute'
import { groupModelOptionsByWireId, matchesModelSearch } from './modelPickerRouteGrouping'

describe('modelPickerRouteGrouping', () => {
  it('collapses sibling account routes of the same wire model into inline connections', () => {
    const defaultRoute = providerModelRouteId({
      provider: 'claude',
      source: 'cli',
      accountId: 'default',
      connectionRevision: '0123456789abcdef01234567',
      modelId: 'claude-opus-4-7'
    })
    const boggspaRoute = providerModelRouteId({
      provider: 'claude',
      source: 'cli',
      accountId: 'boggspa',
      connectionRevision: '0123456789abcdef01234568',
      modelId: 'claude-opus-4-7'
    })

    const rows = groupModelOptionsByWireId({
      provider: 'claude',
      options: [
        { id: defaultRoute, label: 'Claude Opus 4.7', connectionLabel: 'Settings default' },
        { id: boggspaRoute, label: 'Claude Opus 4.7', connectionLabel: 'boggspa' }
      ],
      selectedProvider: 'claude',
      selectedModelId: boggspaRoute,
      fastModeCapableModelIds: new Set(['claude-opus-4-7'])
    })

    expect(rows).toHaveLength(1)
    expect(rows[0]!.isSelected).toBe(true)
    expect(rows[0]!.primaryOption.id).toBe(boggspaRoute)
    expect(rows[0]!.supportsFast).toBe(true)
    expect(rows[0]!.connections.map((c) => ({ label: c.label, isSelected: c.isSelected }))).toEqual(
      [
        { label: 'Default', isSelected: false },
        { label: 'boggspa', isSelected: true }
      ]
    )
  })

  it('matches model label, provider name, wire id, and connection labels in search', () => {
    const rows = groupModelOptionsByWireId({
      provider: 'antigravity',
      options: [{ id: 'gemini-4-neon', label: 'Gemini 4 Neon', connectionLabel: 'boggspa' }],
      selectedProvider: 'antigravity',
      selectedModelId: 'gemini-4-neon'
    })
    const row = rows[0]!

    expect(matchesModelSearch({ row, providerName: 'Antigravity', query: 'neon' })).toBe(true)
    expect(matchesModelSearch({ row, providerName: 'Antigravity', query: 'anti' })).toBe(true)
    expect(matchesModelSearch({ row, providerName: 'Antigravity', query: 'boggspa' })).toBe(true)
    expect(matchesModelSearch({ row, providerName: 'Antigravity', query: 'mistral' })).toBe(false)
  })
})
