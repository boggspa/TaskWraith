import { describe, expect, it } from 'vitest'
import type { WorkingIndicatorPresentation } from '../lib/workingIndicatorPresentation'
import { workingAccentStyle, workingSeatTokenInput } from './TranscriptWorkingIndicator'

function presentation(
  overrides: Partial<WorkingIndicatorPresentation> = {}
): WorkingIndicatorPresentation {
  return {
    participantId: 'p1',
    runId: 'run-1',
    startedAt: '2026-09-05T10:00:00.000Z',
    modelId: 'model-1',
    providerLabel: 'Claude',
    provider: 'claude',
    providerClass: 'claude',
    roleLabel: 'Worker',
    modelBadge: 'Opus',
    activity: 'working',
    ...overrides
  }
}

describe('workingAccentStyle', () => {
  it('derives a provider-scoped accent variable with an accent fallback', () => {
    expect(workingAccentStyle(presentation())).toEqual({
      '--message-working-accent': 'var(--provider-claude-color, var(--accent))'
    })
  })

  it('strips characters that would break the custom property name', () => {
    const style = workingAccentStyle(presentation({ providerClass: 'op/en ai!' }))
    expect(style).toEqual({
      '--message-working-accent': 'var(--provider-openai-color, var(--accent))'
    })
  })

  it('returns undefined rather than an unresolvable variable when nothing identifies the provider', () => {
    expect(
      workingAccentStyle(presentation({ providerClass: null, provider: null }))
    ).toBeUndefined()
    expect(
      workingAccentStyle(presentation({ providerClass: '///', provider: null }))
    ).toBeUndefined()
  })
})

describe('workingSeatTokenInput', () => {
  it('meters nothing while a turn is transitioning between seats', () => {
    expect(
      workingSeatTokenInput(presentation({ activity: 'transitioning' }), undefined, 0)
    ).toBeNull()
  })

  it('forwards the run anchors and the supplied token target', () => {
    const seat = workingSeatTokenInput(
      presentation(),
      {
        tokenEpochKey: 'epoch-1',
        tokenEpochObservedAt: 42,
        contextBaselineTokens: 10,
        contextBaselineAvailable: true,
        contextState: 'ready',
        targetTokens: 100,
        estimatedCurrentTurnTokens: 5,
        estimatedToolResultTokens: 7
      } as never,
      0
    )

    expect(seat).not.toBeNull()
    expect(seat?.key).toBe('p1')
    expect(seat?.runId).toBe('run-1')
    expect(seat?.tokenEpochKey).toBe('epoch-1')
    expect(seat?.tokenEpochObservedAt).toBe(42)
    expect(seat?.contextBaselineAvailable).toBe(true)
    expect(seat?.fallbackTargetTokens).toBe(100)
    expect(seat?.estimatedToolResultTokens).toBe(7)
  })

  it('synthesises a seat-scoped token epoch key when no token target exists', () => {
    const seat = workingSeatTokenInput(presentation(), undefined, 0)

    expect(seat?.tokenEpochKey).toBe(JSON.stringify(['p1', 'claude', 'model-1']))
    expect(seat?.tokenEpochObservedAt).toBeNull()
    expect(seat?.contextState).toBe('unavailable')
    expect(seat?.fallbackTargetTokens).toBe(0)
  })

  it('labels a solo seat with unknown provider and model in the fallback epoch key', () => {
    const seat = workingSeatTokenInput(
      presentation({ participantId: null, provider: null, modelId: null }),
      undefined,
      3
    )

    expect(seat?.key).toBe('run-1')
    expect(seat?.tokenEpochKey).toBe(JSON.stringify(['solo', 'unknown-provider', 'unknown-model']))
  })
})
