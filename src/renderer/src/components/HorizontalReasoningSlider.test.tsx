import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  HorizontalReasoningSlider,
  horizontalLadderPointerFraction
} from './HorizontalReasoningSlider'

describe('HorizontalReasoningSlider', () => {
  it('maps horizontal pointer coordinates onto [0, 1] with inset', () => {
    const rail = { left: 100, width: 228 } // inset=14 => usable=200
    expect(horizontalLadderPointerFraction(114, rail, 14)).toBe(0)
    expect(horizontalLadderPointerFraction(214, rail, 14)).toBe(0.5)
    expect(horizontalLadderPointerFraction(314, rail, 14)).toBe(1)
    expect(horizontalLadderPointerFraction(50, rail, 14)).toBe(0)
    expect(horizontalLadderPointerFraction(400, rail, 14)).toBe(1)
  })

  it('renders the provider-accented horizontal dock with Fast toggle, readout, and Default reset', () => {
    const html = renderToStaticMarkup(
      createElement(HorizontalReasoningSlider, {
        provider: 'antigravity',
        modelId: 'gemini-4-neon',
        modelLabel: 'Gemini 4 Neon',
        ladder: {
          enabledIndices: [0, 1, 2, 3, 4, 7],
          enabledSet: new Set([0, 1, 2, 3, 4, 7]),
          valueByIndex: {
            0: 'none',
            1: 'low',
            2: 'medium',
            3: 'high',
            4: 'xhigh',
            7: 'ultraTask'
          },
          labelByIndex: {
            0: 'None',
            1: 'Low',
            2: 'Medium',
            3: 'High',
            4: 'Extra High',
            7: 'UltraTask'
          }
        },
        selectedIndex: 4,
        selectedReasoning: 'xhigh',
        defaultReasoningValue: 'medium',
        onSelectReasoning: () => undefined,
        fastModeRowVisible: true,
        fastModeCapable: true,
        fastModeEnabled: true,
        onToggleFastMode: () => undefined
      })
    )

    expect(html).toContain('--ladder-accent:var(--provider-antigravity-color, var(--accent))')
    expect(html).toContain('Extra High')
    expect(html).toContain('tw-picker-fast-pill is-on')
    expect(html).toContain('Default')
    expect(html).toContain('✦')
  })
})
