import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  MemberActivityStrip,
  type MemberActivityStripRow,
  type MemberActivityTokenSeat
} from './MemberActivityStrip'

function row(overrides: Partial<MemberActivityStripRow> = {}): MemberActivityStripRow {
  return {
    id: 'p1',
    name: 'Mistral',
    providerClass: 'mistral',
    verb: 'Thinking…',
    subject: '',
    code: false,
    live: true,
    ...overrides
  }
}

function seat(overrides: Partial<MemberActivityTokenSeat> = {}): MemberActivityTokenSeat {
  return {
    key: 'p1',
    runId: null,
    provider: 'mistral',
    tokenEpochKey: 'epoch-p1',
    tokenEpochObservedAt: null,
    contextBaselineTokens: 0,
    contextBaselineAvailable: true,
    contextState: 'available',
    fallbackTargetTokens: 0,
    estimatedCurrentTurnTokens: 0,
    estimatedToolResultTokens: 0,
    ...overrides
  }
}

describe('MemberActivityStrip', () => {
  it('renders nothing without a working member', () => {
    expect(renderToStaticMarkup(<MemberActivityStrip rows={[]} tokenSeats={[]} />)).toBe('')
  })

  it('reads one member as a single line with no seat number, role or timer', () => {
    const html = renderToStaticMarkup(
      <MemberActivityStrip
        rows={[row({ verb: 'Running a command', subject: 'npm test', code: true })]}
        tokenSeats={[seat({ fallbackTargetTokens: 12_400 })]}
      />
    )
    expect(html).toContain('member-activity-line')
    expect(html).toContain('class="member-activity-name">Mistral</span>')
    expect(html).toContain('data-label="Running a command"')
    expect(html).toContain('member-activity-subject is-code">npm test</span>')
    expect(html).not.toContain('member-activity-toggle')
    expect(html).not.toContain('#1')
    expect(html).not.toContain('message-working-elapsed')
    expect(html).toContain('member-activity-tokens')
  })

  it('collapses several members to a count per state with each provider mark', () => {
    const html = renderToStaticMarkup(
      <MemberActivityStrip
        rows={[
          row({ id: 'a', name: 'Opus', providerClass: 'claude', verb: 'Waiting', live: false }),
          row({ id: 'b', name: 'Neon', providerClass: 'gemini', verb: 'Waiting', live: false }),
          row({ id: 'c', name: 'Chonkus', providerClass: 'chonkus' })
        ]}
        tokenSeats={[]}
      />
    )
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('aria-label="2 Waiting, Opus, Neon"')
    expect(html).toContain('class="member-activity-still">2 Waiting</span>')
    expect(html).toContain('data-label="1 Thinking"')
    expect(html.match(/class="member-activity-mark /g) || []).toHaveLength(3)
    // Collapsed: the individual lines stay hidden until expanded.
    expect(html).not.toContain('member-activity-lines')
  })

  it('expands back to the individual member lines', () => {
    const html = renderToStaticMarkup(
      <MemberActivityStrip
        defaultExpanded
        rows={[
          row({ id: 'a', name: 'Opus', verb: 'Waiting', subject: 'for p1 to exit', live: false }),
          row({ id: 'b', name: 'Chonkus' })
        ]}
        tokenSeats={[]}
      />
    )
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('member-activity-lines')
    expect(html).toContain('for p1 to exit')
    expect(html.match(/class="member-activity-name"/g) || []).toHaveLength(2)
  })

  it('sums every member into one right-aligned token total', () => {
    const html = renderToStaticMarkup(
      <MemberActivityStrip
        rows={[row({ id: 'a' }), row({ id: 'b', name: 'GLM' })]}
        tokenSeats={[
          seat({ key: 'a', fallbackTargetTokens: 100_000 }),
          seat({ key: 'b', fallbackTargetTokens: 62_300, estimatedCurrentTurnTokens: 1 })
        ]}
      />
    )
    expect(html).toContain('162,300 current-context tokens across 2 members')
    expect(html).toContain('<span class="sr-only">162.3k tokens</span>')
    expect(html).toContain('member-activity-tokens-estimate')
  })

  it('shows an unavailable total only when no member has token evidence', () => {
    const html = renderToStaticMarkup(
      <MemberActivityStrip
        rows={[row()]}
        tokenSeats={[seat({ contextBaselineAvailable: false, contextState: 'unavailable' })]}
      />
    )
    expect(html).toContain('member-activity-tokens is-unavailable')
    expect(html).toContain('— tokens')
  })

  it('wires a lane jump onto the member line', () => {
    const html = renderToStaticMarkup(
      <MemberActivityStrip
        rows={[row({ onJump: () => undefined, jumpTitle: "Go to Mistral's fan-out lane" })]}
        tokenSeats={[]}
      />
    )
    expect(html).toContain('<button type="button" class="member-activity-line is-jump"')
    expect(html).toContain('aria-label="Mistral Thinking…. Go to Mistral&#x27;s fan-out lane"')
  })
})
