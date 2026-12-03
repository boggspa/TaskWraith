import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TeamRoster } from './TeamRoster'

describe('Team roster', () => {
  it('offers independent enabled seats without assigning a manager or speaker', () => {
    const html = renderToStaticMarkup(
      <TeamRoster
        config={{
          enabled: true,
          maxParticipants: 2,
          collaborationMode: 'team',
          participants: ['left', 'right'].map((id, i) => ({
            id,
            provider: 'codex',
            role: 'Reviewer',
            instructions: '',
            order: i,
            enabled: i === 0
          }))
        }}
        selected="right"
        busy={false}
        onSelect={() => {}}
        onChange={() => {}}
      />
    )
    expect(html).toContain('Team peers')
    expect(html).toContain('Enable Reviewer · 1')
    expect(html).toContain('Enable Reviewer · 2')
    expect(html).toContain('Add peer')
    expect(html).not.toMatch(/Boss|Captain|Fan-Out|Speaking order/)
  })
})
