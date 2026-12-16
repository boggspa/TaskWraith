import { describe, expect, it } from 'vitest'
import { MainSourceProbe } from '../../../main/mainSourceProbe.testutil'

// The popover only renders once its own `open` state is set, which SSR never
// does, so these pin the wiring of the roster strip's three picker slots.
// The strip and its rules are tested in EnsembleRosterStrip.test.tsx and
// lib/ensembleRosterEditing.test.ts.
describe('CombinedModelPicker roster slots', () => {
  const probe = new MainSourceProbe(
    'CombinedModelPicker.tsx',
    new URL('./CombinedModelPicker.tsx', import.meta.url)
  )
  const picker = probe.fn('CombinedModelPicker')

  it('opens once per new openRequest and never for the initial value', () => {
    expect(probe.text(picker)).toContain(
      'const [handledOpenRequest, setHandledOpenRequest] = useState(openRequest)'
    )
    const request = probe.guard(picker, 'openRequest !== handledOpenRequest')
    expect(probe.callsTo(request, 'setHandledOpenRequest')).toHaveLength(1)
    expect(probe.text(probe.guard(request, 'openRequest !== undefined && !disabled'))).toBe(
      'setOpen(true)'
    )
  })

  it('keeps arrow keys off the hidden model list while a details view is open', () => {
    const arrowHandler = probe.fn('handleArrowKey')
    expect(probe.text(probe.guard(arrowHandler, 'bodyOverrideActive'))).toBe('return')
  })

  it('swaps the model browser, not the seat strip, for the details view', () => {
    const text = probe.text(picker).replace(/\s+/g, ' ')
    expect(text).toContain(
      '{bodyOverrideActive && <div className="tw-picker-body-override">{bodyOverride}</div>}'
    )
    expect(text).toContain("bodyOverrideActive ? 'has-body-override' : ''")
    expect(text).toContain(
      '{isUnifiedProviderPicker && !bodyOverrideActive && ( <div ref={providerTabsRef}'
    )
    expect(text).toContain(
      '{showReasoningSidecar && isUnifiedProviderPicker && !bodyOverrideActive && ('
    )
    expect(text).toContain('<div className="tw-picker-seat-strip-host">{bottomContent}</div>')
    expect(text).toContain(
      '<div className="tw-picker-card-footer tw-picker-roster-footer">{footerContent}</div>'
    )
  })
})
