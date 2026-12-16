import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { EnsembleParticipant } from '../../../main/store/types'
import {
  EnsembleRosterStrip,
  EnsembleSoloRosterFooter,
  type EnsembleRosterStripProps
} from './EnsembleRosterStrip'

function seat(overrides: Partial<EnsembleParticipant>): EnsembleParticipant {
  return {
    id: 'planner',
    provider: 'claude',
    enabled: true,
    role: 'Planner',
    instructions: '',
    order: 1,
    model: 'claude-opus-4-7',
    permissionPresetId: 'read_only',
    ...overrides
  }
}

const participants = [
  seat({}),
  seat({ id: 'builder', provider: 'codex', role: 'Builder', model: 'gpt-5.5', order: 2 })
]

function stripProps(overrides: Partial<EnsembleRosterStripProps> = {}): EnsembleRosterStripProps {
  return {
    participants,
    selectedParticipantId: 'builder',
    onSelectParticipant: () => undefined,
    mode: 'panel',
    modeAvailable: true,
    modeChangeDisabled: false,
    onSetMode: () => undefined,
    confirmingOff: false,
    onRequestOff: () => undefined,
    onConfirmOff: () => undefined,
    onCancelOff: () => undefined,
    canAdd: true,
    addTitle: 'Add another participant',
    onAdd: () => undefined,
    removeControl: { disabled: false, title: 'Remove the selected participant' },
    onRemove: () => undefined,
    nameLocked: false,
    onPatchSelected: () => undefined,
    autoFocusName: false,
    view: 'model',
    onViewChange: () => undefined,
    ...overrides
  }
}

describe('EnsembleRosterStrip', () => {
  it('puts seats, add, presets, off, the selected name, mode, details and remove in one strip', () => {
    const html = renderToStaticMarkup(<EnsembleRosterStrip {...stripProps()} />)

    expect(html).toContain('aria-label="Configure Planner"')
    expect(html).toMatch(/data-participant-id="builder"[^>]*aria-pressed="true"/)
    expect(html).toMatch(/<button[^>]*aria-label="Add Panel participant"[^>]*>\+<\/button>/)
    expect(html).toContain('aria-label="Roster presets"')
    expect(html).toContain('aria-label="Turn Panel off"')
    expect(html).toContain('<span class="ensemble-above-overflow-label">Name</span>')
    expect(html).toContain('value="Builder"')
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>Panel<\/button>/)
    expect(html).toMatch(/role="radio" aria-checked="false"[^>]*>Team<\/button>/)
    expect(html).toContain('>Details</button>')
    expect(html).toMatch(
      /title="Remove the selected participant" aria-label="Remove Builder">−<\/button>/
    )
    // The add/presets/off controls come after the seat list.
    expect(html.indexOf('aria-label="Configure Builder"')).toBeLessThan(
      html.indexOf('aria-label="Add Panel participant"')
    )
  })

  it('disables add and remove with the reason the rules give', () => {
    const html = renderToStaticMarkup(
      <EnsembleRosterStrip
        {...stripProps({
          canAdd: false,
          addTitle: 'Panels support up to 18 participants.',
          removeControl: {
            disabled: true,
            title: 'Assign another Boss before removing this participant.'
          }
        })}
      />
    )

    expect(html).toMatch(
      /disabled="" title="Panels support up to 18 participants." aria-label="Add Panel participant"/
    )
    expect(html).toMatch(
      /disabled="" title="Assign another Boss before removing this participant." aria-label="Remove Builder"/
    )
  })

  it('hides the mode switch and Off where the chat mode cannot change', () => {
    const html = renderToStaticMarkup(
      <EnsembleRosterStrip {...stripProps({ modeAvailable: false })} />
    )

    expect(html).not.toContain('aria-label="Collaboration mode"')
    expect(html).not.toContain('Turn Panel off')
    expect(html).toContain('aria-label="Add Panel participant"')
  })

  it('blocks a mode change while a turn runs', () => {
    const html = renderToStaticMarkup(
      <EnsembleRosterStrip {...stripProps({ mode: 'team', modeChangeDisabled: true })} />
    )

    expect(html).toMatch(/role="radio" aria-checked="true" disabled="">Team<\/button>/)
    expect(html).toContain('title="Finish the current turn first to change chat mode."')
  })

  it('asks before turning the roster off', () => {
    const html = renderToStaticMarkup(
      <EnsembleRosterStrip {...stripProps({ mode: 'team', confirmingOff: true })} />
    )

    expect(html).toContain('role="alertdialog" aria-label="Turn Team off?"')
    expect(html).toContain('>Turn Team off</button>')
    expect(html).not.toContain('value="Builder"')
  })

  it('marks the open view on its toggle', () => {
    const html = renderToStaticMarkup(<EnsembleRosterStrip {...stripProps({ view: 'details' })} />)
    expect(html).toContain('data-roster-view="details"')
    expect(html).toMatch(/aria-pressed="true"[^>]*>Details<\/button>/)
  })
})

describe('EnsembleSoloRosterFooter', () => {
  it('offers + Team and + Panel', () => {
    const html = renderToStaticMarkup(
      <EnsembleSoloRosterFooter disabled={false} onStart={() => undefined} />
    )
    expect(html).toContain('>+ Team</button>')
    expect(html).toContain('>+ Panel</button>')
    expect(html).toContain('Applies instantly')
  })

  it('waits for the running turn', () => {
    const html = renderToStaticMarkup(
      <EnsembleSoloRosterFooter disabled onStart={() => undefined} />
    )
    expect(html).toMatch(
      /disabled="" title="Start a Team with this model as its first member">\+ Team/
    )
    expect(html).toContain('Finish the current turn to add members.')
  })
})

describe('Composer wiring', () => {
  const composerSource = readFileSync(new URL('./Composer.tsx', import.meta.url), 'utf8')

  it('lets a seat name follow a provider change made in the picker', () => {
    const branch = composerSource.match(
      /const handleCombinedProviderModelChange = \([\s\S]*?void handleProviderChange\(nextProvider, nextModel\)/
    )?.[0]
    expect(branch).toBeDefined()
    expect(branch).toContain('...buildProviderModelChangeParticipantPatch(')
    expect(branch).toContain('...resolveSeatIdentityFollowingProvider(')
  })

  it('builds the roster after the bindings its provider catalogue reads', () => {
    // The hook builds the provider catalogue during render, and that reads the
    // saved custom models. Calling it above their declaration threw a
    // "Cannot access before initialization" error and blanked the composer.
    const hookCall = composerSource.indexOf('const rosterPicker = useEnsembleRosterPicker(')
    expect(hookCall).toBeGreaterThan(-1)
    for (const binding of [
      'const savedCustomModelStore =',
      'const withSavedCustomModelRows =',
      'const buildUnifiedProviderModelGroups ='
    ]) {
      expect(composerSource.indexOf(binding)).toBeGreaterThan(-1)
      expect(composerSource.indexOf(binding)).toBeLessThan(hookCall)
    }
  })

  it('starts and stops a roster through the same mode toggle as the composer button', () => {
    const hook = composerSource.match(
      /const rosterPicker = useEnsembleRosterPicker\(\{[\s\S]*?\n {2}\}\)/
    )?.[0]
    expect(hook).toBeDefined()
    expect(hook).toContain('void handleToggleWelcomeEnsemble(enabled, mode)')
    expect(hook).toContain('modeChangeDisabled: Boolean(isCurrentChatRunning)')
  })
})
