import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  SettingsDisclosureGlyph,
  SettingsDisclosureGroup,
  SettingsDisclosureRow,
  SettingsDisclosureSectionLabel,
  SettingsDisclosureToolbar
} from './SettingsDisclosureRows'

describe('SettingsDisclosureRow', () => {
  it('renders a closed row as one header button with mark, light, name, status and trailing note', () => {
    const html = renderToStaticMarkup(
      <SettingsDisclosureRow
        id="codex"
        idPrefix="p"
        provider="codex"
        mark={<span>logo</span>}
        light="signed-in"
        title="Codex"
        status="Signed in"
        trailing="Paused"
        expanded={false}
        onToggle={() => {}}
      >
        <p>Body</p>
      </SettingsDisclosureRow>
    )

    expect(html).toContain('class="settings-disclosure-row" data-disclosure-row="codex"')
    expect(html).toContain(`id="p-header-codex"`)
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain(`aria-controls="p-body-codex"`)
    expect(html).toContain('data-provider="codex"')
    expect(html).toContain('settings-provider-auth-status-dot-signed-in settings-disclosure-light')
    expect(html).toContain('settings-disclosure-title">Codex<')
    expect(html).toContain('settings-disclosure-status" data-tone="default">Signed in<')
    expect(html).toContain('settings-disclosure-trailing">Paused<')
    // A closed row never renders its body.
    expect(html).not.toContain('Body')
    expect(html).not.toContain('role="region"')
  })

  it('renders the open row body as a labelled region under the header', () => {
    const html = renderToStaticMarkup(
      <SettingsDisclosureRow
        id="audit"
        idPrefix="p"
        mark={<SettingsDisclosureGlyph kind="audit" />}
        title="Audit"
        status="Runs on the parent chat provider"
        statusTone="warning"
        accent="var(--provider-codex-color)"
        dimmed
        expanded
        onToggle={() => {}}
      >
        <p>Body</p>
      </SettingsDisclosureRow>
    )

    expect(html).toContain('class="settings-disclosure-row is-expanded"')
    expect(html).toContain('--settings-disclosure-accent:var(--provider-codex-color)')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('settings-disclosure-mark is-dimmed')
    expect(html).toContain('data-tone="warning"')
    expect(html).toContain(
      `id="p-body-audit" role="region" aria-labelledby="p-header-audit" data-provider-pane="audit"><p>Body</p>`
    )
    // No light without a status, and no trailing note unless given.
    expect(html).not.toContain('settings-disclosure-light')
    expect(html).not.toContain('settings-disclosure-trailing')
  })
})

describe('SettingsDisclosureGroup', () => {
  it('titles one panel of rows', () => {
    const html = renderToStaticMarkup(
      <SettingsDisclosureGroup title="Connected" detail="Open a provider.">
        <div>row</div>
      </SettingsDisclosureGroup>
    )
    expect(html).toContain('<section class="settings-disclosure-group" aria-label="Connected">')
    expect(html).toContain('<h4>Connected</h4><p>Open a provider.</p>')
    expect(html).toContain('<div class="settings-disclosure-panel"><div>row</div></div>')
  })
})

describe('SettingsDisclosureSectionLabel', () => {
  it('renders an uppercase-styled label with an optional trailing note', () => {
    expect(
      renderToStaticMarkup(
        <SettingsDisclosureSectionLabel>Accounts</SettingsDisclosureSectionLabel>
      )
    ).toBe('<div class="settings-disclosure-section-label"><span>Accounts</span></div>')
    expect(
      renderToStaticMarkup(
        <SettingsDisclosureSectionLabel trailing="2 keys">Keys</SettingsDisclosureSectionLabel>
      )
    ).toContain('<span>Keys</span><span>2 keys</span>')
  })
})

describe('SettingsDisclosureToolbar', () => {
  it('renders the filter, counts and a Refresh that can be disabled', () => {
    const html = renderToStaticMarkup(
      <SettingsDisclosureToolbar
        query=""
        onQueryChange={() => {}}
        placeholder="Filter providers and settings"
        summary="3 connected · 10 providers"
        onRefresh={() => {}}
        refreshDisabled
        refreshTitle="Open a provider to refresh its status"
      />
    )
    expect(html).toContain('placeholder="Filter providers and settings"')
    expect(html).toContain('aria-label="Filter providers and settings"')
    expect(html).toContain('settings-disclosure-stats">3 connected · 10 providers<')
    expect(html).toContain('disabled=""')
    expect(html).toContain('title="Open a provider to refresh its status"')
    expect(html).not.toContain('Clear filter')
  })

  it('offers a clear button only while filtering, and no Refresh without a handler', () => {
    const html = renderToStaticMarkup(
      <SettingsDisclosureToolbar query="cod" onQueryChange={() => {}} placeholder="Filter" />
    )
    expect(html).toContain('value="cod"')
    expect(html).toContain('aria-label="Clear filter"')
    expect(html).not.toContain('>Refresh<')
  })
})
