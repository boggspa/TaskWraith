import { renderToStaticMarkup } from 'react-dom/server'
import type { ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { RuntimeProfile, UserMcpServerConfig } from '../../../main/store/types'
import {
  SettingsPanel,
  buildRuntimeProfileFromForm,
  formatUserMcpServerClaudeJsonSnippet,
  formatUserMcpServerCodexTomlSnippet,
  formatUserMcpServerCursorJsonSnippet,
  formatUserMcpServersClaudeJson,
  formatUserMcpServersCodexToml,
  formatUserMcpServersCursorJson,
  formatUserMcpServersAuditJson,
  buildUserMcpServerFromForm,
  hasUserMcpServerNameConflict,
  parseUserMcpServersImportJson,
  userMcpServerReadiness,
  userMcpServerProviderExportLabels,
  userMcpServerMatchesQuery,
  userMcpServerStatusLabel,
  uncategorizedMcpToolsForSettings
} from './SettingsPanel'
import { SETTINGS_PROVIDER_LIST_ORDER } from './settings/settingsProviderList'
import { ProviderKeyAccountsSection } from './ProviderKeyAccountsSection'
import { DEFAULT_AGENTIC_SERVICES } from '../lib/agenticServicesDefaults'
import {
  TRANSCRIPT_TEXT_SIZE_OPTIONS,
  TRANSCRIPT_VIEW_OPTIONS,
  TRANSCRIPT_WIDTH_OPTIONS
} from './settings/settingsUiOptions'
import { TASKWRAITH_MCP_TOOLS } from '../../../main/TaskWraithMcpTools'
import {
  DEFAULT_APPROVAL_TIMEOUTS_MS,
  DEFAULT_MAIN_AUTHORITY_APPROVAL_TIMEOUT_MS
} from '../../../shared/interactionTimeouts'

type SettingsPanelProps = ComponentProps<typeof SettingsPanel>

function makeSettingsProps(overrides: Partial<SettingsPanelProps> = {}): SettingsPanelProps {
  return {
    mode: 'solid',
    visualEffectStyle: 'auto',
    themeAppearance: 'dark',
    themeCornerStyle: 'rounded',
    themeAccentColor: '#5A8CFF',
    diffStatColors: { additions: '#2DB777', deletions: '#EC3D35' },
    appIconVariant: 'regular',
    promptSurfaceStyle: 'theme',
    composerStyle: 'default',
    transcriptFontFamily: 'system',
    composerFontFamily: 'system',
    persistedTranscriptFontFamily: 'system',
    persistedComposerFontFamily: 'system',
    keyCommandBindings: {},
    reduceTransparency: false,
    reduceMotion: false,
    compactDensity: false,
    liveActivityViewport: true,
    sidebarOpacity: 100,
    mainPaneOpacity: 100,
    geminiCheckpointingEnabled: false,
    chatContextTurns: 6,
    currency: 'USD',
    currencyOverestimatePercent: 0,
    dashboardStatPrefs: {},
    welcomeHeatmapPrefs: {},
    kimiSanitiserEnabled: false,
    kimiSanitiserCustomKeywords: '',
    claudeBinaryPath: '',
    kimiBinaryPath: '',
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaDefaultModel: 'gpt-oss:20b',
    agenticServices: DEFAULT_AGENTIC_SERVICES,
    nativeSubAgentRequests: 'ask',
    agenticWorkspaceGrantCount: 0,
    agenticWorkspaceGrants: [],
    activeProvider: 'codex',
    providerCapabilities: null,
    providerCapabilitiesByProvider: {},
    mcpStatusByProvider: {},
    geminiMcpBridgeEnabled: false,
    codexSandboxFallback: 'ask_rerun',
    funFxEnabled: false,
    funFxMode: 'off',
    advancedFx: {
      agentAura: false,
      livingWorkspace: false,
      dataViz: false,
      refraction: false,
      intensity: 'subtle'
    },
    autoUpdateEnabled: true,
    updateChannel: 'stable',
    approvalTimeouts: {
      enabled: true,
      perProviderMs: { ...DEFAULT_APPROVAL_TIMEOUTS_MS },
      mainAuthorityMs: DEFAULT_MAIN_AUTHORITY_APPROVAL_TIMEOUT_MS
    },
    productOperationsStatus: null,
    auditRetention: {
      enabled: false,
      maxAgeDays: {
        approvalLedger: 365,
        runEvents: 180,
        workspaceChanges: 180,
        auditRuns: 365,
        messageFeedback: 365,
        externalPublish: 365,
        productCrashes: 90
      }
    },
    codexStatus: null,
    claudeAuthStatus: null,
    kimiAuthStatus: null,
    ollamaStatus: null,
    cursorProviderAvailable: true,
    grokProviderAvailable: true,
    providerCliUpgradeState: {},
    onInstallGeminiMcpBridge: () => {},
    onRefreshGeminiMcpBridgeStatus: () => {},
    onRefreshProductOperationsStatus: () => {},
    onExportProductDiagnostics: () => {},
    onExportProductAuditBundle: () => {},
    onVerifyProductAuditBundle: () => {},
    onDryRunAuditRetention: () => {},
    onPurgeAuditRetention: () => {},
    onRepairProductInstall: () => {},
    onChange: () => {},
    onClose: () => {},
    activeTab: 'providers',
    layout: 'takeover',
    ...overrides
  }
}

function makeRuntimeProfile(overrides: Partial<RuntimeProfile> = {}): RuntimeProfile {
  return {
    id: 'runtime-custom',
    name: 'Codex staging',
    provider: 'codex',
    scope: 'workspace',
    workspaceMode: 'local',
    env: {},
    networkPolicy: 'inherit',
    persistence: 'reusable',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides
  }
}

/** Provider row ids in render order (row header buttons carry data-provider). */
function providerRowOrder(html: string): string[] {
  return [
    ...html.matchAll(/class="settings-disclosure-row-header"[^>]*data-provider="([^"]+)"/g)
  ].map((match) => match[1])
}

/** One whole row header (logo, light, name, status), for dot / status / open assertions. */
function rowHeader(html: string, id: string): string {
  return (
    html.match(
      new RegExp(`<button[^>]*id="settings-providers-row-header-${id}"[^>]*>[\\s\\S]*?</button>`)
    )?.[0] ?? ''
  )
}

/** The open row: its header plus its body, up to the next row. */
function pane(html: string): string {
  const marker = 'class="settings-disclosure-row is-expanded" data-disclosure-row="'
  const start = html.indexOf(marker)
  if (start === -1) return ''
  const end = html.indexOf('data-disclosure-row="', start + marker.length)
  return html.slice(start, end === -1 ? undefined : end)
}

describe('SettingsPanel provider accounts', () => {
  it.each(['claude', 'codex', 'mistral', 'antigravity', 'devin'] as const)(
    'offers additional API keys for %s when the preload bridge is available',
    (provider) => {
      const api = {
        listProviderKeyAccounts: vi.fn(),
        addProviderKeyAccount: vi.fn(),
        removeProviderKeyAccount: vi.fn()
      }
      vi.stubGlobal('window', { api })
      try {
        const html = renderToStaticMarkup(<ProviderKeyAccountsSection provider={provider} />)
        expect(html).toContain('aria-label="Additional API keys"')
        expect(html).toContain('Add API key')
        expect(api.listProviderKeyAccounts).not.toHaveBeenCalled()
        expect(api.addProviderKeyAccount).not.toHaveBeenCalled()
        expect(api.removeProviderKeyAccount).not.toHaveBeenCalled()
      } finally {
        vi.unstubAllGlobals()
      }
    }
  )

  it('offers an Accounts block on the Claude and Codex panes only', () => {
    const claude = pane(
      renderToStaticMarkup(
        <SettingsPanel
          {...makeSettingsProps({ activeTab: 'providers', defaultProviderRailSelection: 'claude' })}
        />
      )
    )
    expect(claude).toContain('settings-disclosure-section-label"><span>Accounts<')
    expect(claude.indexOf('>Accounts<')).toBeLessThan(claude.indexOf('>Credential<'))
    const codex = pane(
      renderToStaticMarkup(
        <SettingsPanel
          {...makeSettingsProps({ activeTab: 'providers', defaultProviderRailSelection: 'codex' })}
        />
      )
    )
    expect(codex).toContain('settings-disclosure-section-label"><span>Accounts<')
    // Usage reporting: the Console / organisation admin key for the API bill
    // in Usage Credits sits on the same two panes, after Accounts, and is a
    // separate field from the seat's own credential.
    expect(claude).toContain('settings-disclosure-section-label"><span>Usage reporting<')
    expect(claude).toContain('settings-api-usage-key" data-provider="anthropic"')
    expect(claude).toContain('Anthropic Admin API key (usage reporting)')
    expect(claude.indexOf('>Credential<')).toBeLessThan(claude.indexOf('>Usage reporting<'))
    expect(codex).toContain('settings-disclosure-section-label"><span>Usage reporting<')
    expect(codex).toContain('settings-api-usage-key" data-provider="openai"')
    expect(codex).toContain('OpenAI admin API key (usage reporting)')
    expect(codex.indexOf('>Accounts<')).toBeLessThan(codex.indexOf('>Usage reporting<'))
    const kimi = pane(
      renderToStaticMarkup(
        <SettingsPanel
          {...makeSettingsProps({ activeTab: 'providers', defaultProviderRailSelection: 'kimi' })}
        />
      )
    )
    expect(kimi).not.toContain('>Accounts<')
    expect(kimi).not.toContain('>Usage reporting<')
  })
})

describe('SettingsPanel provider cards', () => {
  it('renders message bubble controls, theme cards, and adjustable diff colors on Appearance', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'appearance' })} />
    )

    expect(html).toContain('Diff stat colors')
    expect(html).toContain('Message bubble')
    expect(html).toContain('Bubble color')
    expect(html).toContain('Message bubble preview')
    expect(html).toContain('Message bubble corners')
    expect(html).toContain('Looks good — this color is your message bubble’s alone.')
    // This picker stopped driving the interface accent when --accent moved to
    // the OS accent, so the section must not still promise that it does.
    expect(html).toContain('follow your operating system’s accent color')
    expect(html).not.toContain('One shared color drives the interface accent')
    expect(html).toContain('Additions')
    expect(html).toContain('Deletions')
    expect(html).toContain('#2DB777')
    expect(html).toContain('#EC3D35')
    expect(html).toContain('HSL')
    expect(html).toContain('A perfectly normal “small cleanup”')
    expect(html).toContain('settings-diff-stat-preview-counts')
    expect(html).toContain('aria-label="Theme previews"')
    expect(html).toContain('data-theme-preview="system"')
    expect(html).toContain('data-theme-preview="forest"')
    expect(html).toContain('Theme-aware code diff')
    expect(html).toContain('--theme-preview-diff-additions:#2DB777')
    expect(html).toContain('--theme-preview-diff-deletions:#EC3D35')
    expect(html).not.toContain('settings-theme-option')
    expect(html).not.toContain('Tool-icon color')
    expect(html).not.toContain('Your chat bubble')
    expect(html).not.toContain('Selected accent')
  })

  it('renders the transcript text size control on Appearance, from the shared catalogue', () => {
    // Every other assertion about this control reads SettingsPanel.tsx as a
    // STRING, so the whole <label> block can be gated behind a condition that
    // is never true and the entire guard set stays green — the control renders
    // for nobody while the tests report a shipped setting. This is the only
    // assertion that it REACHES the Appearance tab and binds the value it was
    // given, and it is the assertion the Default-transcript-view slice below
    // already calls "the only assertion that it actually REACHES" for its own
    // control.
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'appearance', transcriptTextSize: 'large' })} />
    )

    expect(html).toContain('Transcript text size')
    // Read from the catalogue, so a second hard-coded copy of the wording
    // cannot satisfy it.
    for (const option of TRANSCRIPT_TEXT_SIZE_OPTIONS) {
      expect(html).toContain(`<option value="${option.value}"`)
      expect(html).toContain(`>${option.label}</option>`)
    }
    // The BINDING, not merely the presence of three options.
    const large = TRANSCRIPT_TEXT_SIZE_OPTIONS.find((option) => option.value === 'large')!
    expect(html).toContain(`<option value="large" selected="">${large.label}</option>`)

    // A second value, so the `selected` above is tracking the prop rather than
    // being the catalogue's own last entry.
    const small = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'appearance', transcriptTextSize: 'small' })} />
    )
    const smallOption = TRANSCRIPT_TEXT_SIZE_OPTIONS.find((option) => option.value === 'small')!
    expect(small).toContain(`<option value="small" selected="">${smallOption.label}</option>`)
    expect(small).not.toContain(`<option value="large" selected="">`)
  })

  it('renders the transcript width control on Appearance, from the shared catalogue', () => {
    // Same stake as the text-size test directly above: every other assertion
    // about this control reads SettingsPanel.tsx as a STRING, so the whole
    // <label> block could be gated behind a condition that is never true and
    // the entire guard set would stay green while the control rendered for
    // nobody. Order 10 shipped without one of these.
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'appearance', transcriptWidth: 'wide' })} />
    )

    expect(html).toContain('Transcript width')
    for (const option of TRANSCRIPT_WIDTH_OPTIONS) {
      expect(html).toContain(`<option value="${option.value}"`)
      expect(html).toContain(`>${option.label}</option>`)
    }
    // The BINDING, not merely the presence of three options.
    const wide = TRANSCRIPT_WIDTH_OPTIONS.find((option) => option.value === 'wide')!
    expect(html).toContain(`<option value="wide" selected="">${wide.label}</option>`)

    // A second value, so the `selected` above tracks the prop rather than being
    // the catalogue's own last entry — and specifically MEDIUM, because medium
    // is the value that stamps nothing on the transcript. A control that
    // silently refused to bind it would look identical in the app.
    const medium = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({ activeTab: 'appearance', transcriptWidth: 'medium' })}
      />
    )
    const mediumOption = TRANSCRIPT_WIDTH_OPTIONS.find((option) => option.value === 'medium')!
    expect(medium).toContain(`<option value="medium" selected="">${mediumOption.label}</option>`)
    expect(medium).not.toContain(`<option value="wide" selected="">`)
  })

  it('renders the default transcript view control on Appearance, from the shared catalogue', () => {
    // The control is a source-pinned seam everywhere else; this is the only
    // assertion that it actually REACHES the Appearance tab and selects the
    // value it was given.
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({ activeTab: 'appearance', defaultTranscriptView: 'minimal' })}
      />
    )

    expect(html).toContain('Default transcript view')
    // Labels come from the catalogue, so a second copy of the wording cannot
    // satisfy this — the expected strings are read from the catalogue itself.
    for (const option of TRANSCRIPT_VIEW_OPTIONS) {
      expect(html).toContain(`<option value="${option.value}"`)
      expect(html).toContain(`>${option.label}</option>`)
    }
    // The chosen value is marked selected, so this is the BINDING and not
    // merely the presence of three options.
    expect(html).toContain('<option value="minimal" selected="">Minimal</option>')

    const tools = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({ activeTab: 'appearance', defaultTranscriptView: 'tools' })}
      />
    )
    expect(tools).toContain('<option value="tools" selected="">Tools</option>')
    // The helper text follows the selection, straight from the catalogue.
    // (`TRANSCRIPT_VIEW_OPTIONS[1]` is the only one of the three whose helper
    // contains no character React escapes on the way out.)
    expect(tools).toContain(TRANSCRIPT_VIEW_OPTIONS[1].helper)
    // Negative with its positive control directly above: the same string is
    // present for `tools` and absent for `minimal`, so this cannot pass over a
    // page that simply never rendered the control.
    expect(html).not.toContain(TRANSCRIPT_VIEW_OPTIONS[1].helper)
  })

  it('binds the custom transcript-font input to the PERSISTED value (not appearance state)', () => {
    // Custom appearance value forces the <select> to "Custom…" so the
    // CommittedDraftField input renders; its initial value must mirror the
    // normalized PERSISTED setting so an in-progress draft is never clobbered.
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'appearance',
          transcriptFontFamily: 'ZZCustomStack, sans-serif',
          persistedTranscriptFontFamily: 'ZZCustomStack, sans-serif'
        })}
      />
    )
    expect(html).toContain('settings-font-custom-input')
    expect(html).toContain('ZZCustomStack, sans-serif')
  })

  it('resets the custom-font input to the default stack when the persisted value is empty', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'appearance',
          transcriptFontFamily: 'ZZCustomStack, sans-serif',
          persistedTranscriptFontFamily: ''
        })}
      />
    )
    // normalizeFontFamily('', taskwraith) → the TaskWraith default stack.
    expect(html).toContain('Avenir Next')
  })

  it('uses shared segmented controls for appearance mode choices', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'appearance',
          mode: 'soft_glass',
          funFxMode: 'cinematic',
          advancedFx: {
            agentAura: false,
            livingWorkspace: false,
            dataViz: false,
            refraction: false,
            intensity: 'cinematic'
          }
        })}
      />
    )

    expect(html).toContain('class="segmented-control segmented-control--compact settings-option-list settings-option-list-inline"')
    expect(html).toContain('role="radiogroup" aria-label="Window material"')
    expect(html).toContain('role="radio" aria-checked="true"')
    expect(html).toContain('aria-label="Epic FX mode"')
    expect(html).toContain('aria-label="FX Labs intensity"')
  })

  it('offers an Install button beside Copy for provider, host-tool, and model commands', () => {
    // The install commands are their own Command-line tools row.
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ defaultProviderRailSelection: 'cli-install' })} />
    )

    expect(pane(html)).toContain('Run the Codex install command in Terminal')
    const expectedHostCliPlatform =
      typeof navigator !== 'undefined' && /Win/i.test(navigator.platform || '')
        ? 'Windows'
        : 'macOS'
    expect(pane(html)).toContain(
      `Run the GitHub CLI (${expectedHostCliPlatform}) install command in Terminal`
    )
    expect(pane(html)).toContain('Run the Qwen 3 (4B Param) pull command in Terminal')
    expect(pane(html)).toContain('>Install<')
  })

  it('keeps CLI locations in its own row with the directory editor', () => {
    const enteredDirectory = '/opt/custom/bin'
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'cli-paths',
          cliPathDirectories: [enteredDirectory]
        })}
      />
    )
    expect(rowHeader(html, 'cli-paths')).toContain('1 extra directory searched first')
    expect(pane(html)).toContain('Only needed if a CLI you know is installed shows as')
    expect(pane(html)).toContain(enteredDirectory)
  })

  it('renders the Providers tab as Provider Hub rows, every row closed under SSR', () => {
    const html = renderToStaticMarkup(<SettingsPanel {...makeSettingsProps()} />)

    // One row per live provider in the canonical order, Connected first (only
    // the CLI-owned Grok sign-in reads ready in this fixture) then Available,
    // then the command-line and cross-provider rows. No retired Gemini
    // anywhere, no old rail.
    expect(html).toContain('data-settings-providers-page=""')
    expect(html).toContain('placeholder="Filter providers and settings"')
    expect(html).toContain('1 connected · 10 providers')
    expect(providerRowOrder(html)).toEqual([
      'grok',
      ...SETTINGS_PROVIDER_LIST_ORDER.filter((id) => id !== 'grok')
    ])
    expect(html).toContain('<h4>Connected</h4>')
    expect(html).toContain('<h4>Available</h4>')
    expect(html).toContain('<h4>Command-line tools</h4>')
    expect(html).toContain('<h4>Across providers</h4>')
    for (const id of [
      'cli-install',
      'cli-paths',
      'cli-tools',
      'api-usage',
      'prompt-cache',
      'agentic-services',
      'audit'
    ]) {
      expect(html).toContain(`data-disclosure-row="${id}"`)
    }
    expect(html.indexOf('data-disclosure-row="mistral"')).toBeLessThan(
      html.indexOf('data-disclosure-row="cli-install"')
    )
    expect(html).not.toContain('data-provider="gemini"')
    expect(html).not.toContain('settings-provider-rail')
    expect(html).not.toContain('role="tablist"')

    // Without storage (SSR) nothing is open: no body, no card, and Refresh
    // waits for an open provider.
    expect(html).not.toContain('aria-expanded="true"')
    expect(html).not.toContain('role="region"')
    expect(html).not.toContain('<article class="settings-provider-auth-card')
    expect(pane(html)).toBe('')
  })

  it('opens the row an explicit default names and labels its body from its header', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ defaultProviderRailSelection: 'devin' })} />
    )

    expect(rowHeader(html, 'devin')).toContain('aria-expanded="true"')
    expect(rowHeader(html, 'devin')).toContain('aria-controls="settings-providers-row-body-devin"')
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(1)
    expect(html).toContain('id="settings-providers-row-body-devin" role="region"')
    expect(html).toContain('aria-labelledby="settings-providers-row-header-devin"')
    expect(html.match(/<article class="settings-provider-auth-card/g)).toHaveLength(1)
    expect(pane(html)).toContain('data-provider="devin"')
    // An unknown default opens nothing rather than a stale pane.
    const fallback = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ defaultProviderRailSelection: 'gemini' })} />
    )
    expect(pane(fallback)).toBe('')
  })

  it('groups signed-in providers under Connected and marks paused ones', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          codexStatus: { available: true, authState: 'chatgpt', account: { planType: 'pro' } },
          providerRunPauses: { codex: { paused: true } }
        })}
      />
    )

    expect(html).toContain('2 connected · 10 providers')
    expect(providerRowOrder(html).slice(0, 2)).toEqual(['codex', 'grok'])
    expect(html.indexOf('<h4>Connected</h4>')).toBeLessThan(html.indexOf('data-disclosure-row="codex"'))
    expect(html.indexOf('data-disclosure-row="codex"')).toBeLessThan(html.indexOf('<h4>Available</h4>'))
    expect(rowHeader(html, 'codex')).toContain('Signed in (pro)')
    expect(rowHeader(html, 'codex')).toContain('settings-disclosure-trailing">Paused<')
    expect(rowHeader(html, 'codex')).not.toContain('is-dimmed')
    expect(rowHeader(html, 'claude')).toContain('settings-disclosure-trailing">Sign in<')
    expect(rowHeader(html, 'ollama')).toContain('settings-disclosure-trailing">Set up<')
  })

  it('keeps Grok sign-in and falls back from a stale Cursor settings tab', () => {
    const props = makeSettingsProps({
      onProviderLogin: () => {},
      onProviderLogout: () => {},
      onProviderUpgrade: () => {}
    })
    const cursorHtml = renderToStaticMarkup(
      <SettingsPanel {...props} defaultProviderRailSelection="cursor" />
    )
    const grokHtml = renderToStaticMarkup(
      <SettingsPanel {...props} defaultProviderRailSelection="grok" />
    )

    expect(rowHeader(cursorHtml, 'cursor')).toBe('')
    expect(pane(cursorHtml)).toBe('')
    expect(rowHeader(grokHtml, 'grok')).toContain('settings-provider-auth-status-dot-signed-in')
    expect(rowHeader(grokHtml, 'grok')).toContain('settings-disclosure-title">Grok<')
    expect(rowHeader(grokHtml, 'grok')).toContain('>Available · CLI sign-in<')
    expect(pane(grokHtml)).toContain('settings-provider-auth-card-partial provider-grok')
    expect(pane(grokHtml)).toContain('Available · CLI sign-in')
    expect(pane(grokHtml)).toContain('<code>grok login</code>')
    expect(cursorHtml).toContain('data-disclosure-row="agentic-services"')
    for (const html of [cursorHtml, grokHtml]) {
      expect(html).not.toContain('TASKWRAITH_DISABLE_CURSOR')
      expect(html).not.toContain('TASKWRAITH_DISABLE_GROK')
      expect(html).not.toContain('Managed runs unavailable')
    }
  })

  it('folds the Claude credential controls into the Claude pane', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'claude',
          claudeAuthStatus: {
            available: true,
            authState: 'logged in',
            apiKeyConfigured: false,
            encryptionAvailable: true,
            version: '2.1.0'
          }
        })}
      />
    )

    const claudePane = pane(html)
    expect(claudePane).toContain('data-provider="claude"')
    expect(claudePane).toContain('Login with Claude')
    // The former "Claude" settings group now lives under a CREDENTIAL label.
    expect(claudePane).toContain('settings-disclosure-section-label"><span>Credential<')
    expect(claudePane).toContain('● Authenticated')
    expect(claudePane).toContain('2.1.0')
    expect(claudePane).toContain('Anthropic API key')
    // The default connection is explicit: with no key stored the subscription
    // is selected and the API-key option is disabled and says why.
    expect(claudePane).toContain('data-testid="claude-auth-mode"')
    expect(claudePane).toContain('Default Claude connection')
    expect(claudePane).toMatch(/<option value="subscription" selected=""/)
    expect(claudePane).toMatch(/<option value="api-key" disabled=""[^>]*>Anthropic API key — save a key below first/)
    expect(claudePane).toContain('Default rows use the active Claude Code login.')
    expect(claudePane).toContain('Each named model row uses the connection shown in the picker.')

    const keyed = (claudeAuthMode?: 'subscription' | 'api-key') =>
      pane(
        renderToStaticMarkup(
          <SettingsPanel
            {...makeSettingsProps({
              defaultProviderRailSelection: 'claude',
              claudeAuthMode,
              claudeAuthStatus: {
                available: true,
                authState: 'api-key',
                apiKeyConfigured: true,
                encryptionAvailable: true
              }
            })}
          />
        )
      )
    // No recorded choice + a stored key = the pre-setting behaviour (key wins)…
    expect(keyed()).toMatch(/<option value="api-key" selected=""/)
    expect(keyed()).toContain('Default rows use the primary API key.')
    expect(keyed()).toContain('Each named model row uses the connection shown in the picker.')
    // …but an explicit Subscription choice keeps the key out of default rows.
    expect(keyed('subscription')).toMatch(/<option value="subscription" selected=""/)
    expect(keyed('subscription')).toContain('Default rows use the active Claude Code login.')
    expect(keyed('subscription')).not.toContain('Default rows use the primary API key.')
    expect(keyed('subscription')).not.toMatch(/<option value="api-key" disabled=""/)
    expect(claudePane).toContain('placeholder="sk-ant-..."')
    expect(claudePane).toContain(
      'Stored encrypted on this Mac. API key rows bill the Console organisation.'
    )
    expect(claudePane).toContain('Claude CLI binary')
    expect(claudePane).toContain('Optional path override.')
    // No stand-alone "Claude" group remains below the sign-in area.
    expect(html.match(/sidebar-section-title" style="margin:0">Claude</g)).toBeNull()
  })

  it('describes Kimi structural compatibility failures without a reviewed-roster gate', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'kimi',
          kimiAuthStatus: {
            available: false,
            authState: 'oauth',
            apiKeyConfigured: false,
            encryptionAvailable: true,
            binaryPath: '/opt/kimi',
            transportSupported: false
          }
        })}
      />
    )

    const kimiPane = pane(html)
    expect(kimiPane).toContain('data-provider="kimi"')
    // The former "Kimi" settings group is folded in under CREDENTIAL.
    expect(kimiPane).toContain('settings-disclosure-section-label"><span>Credential<')
    expect(kimiPane).toContain('>Kimi API key<')
    expect(kimiPane).toContain('Kimi CLI binary')
    expect(kimiPane).toContain('stable identity/startup/ACP compatibility checks failed')
    expect(kimiPane).toContain('Structural ACP admission is always enabled')
    expect(kimiPane).toContain('unattested-development')
    expect(html).not.toContain('reviewed ACP runtime admission')
    expect(html).not.toContain('reviewed runtime admission')
  })

  it('offers Kimi Sign out only while a `kimi login` OAuth token authenticates runs', () => {
    const kimiPaneFor = (authState: string): string =>
      pane(
        renderToStaticMarkup(
          <SettingsPanel
            {...makeSettingsProps({
              defaultProviderRailSelection: 'kimi',
              onProviderLogin: () => {},
              onProviderLogout: () => {},
              kimiAuthStatus: {
                available: true,
                authState,
                apiKeyConfigured: authState === 'api-key',
                encryptionAvailable: true,
                binaryPath: '/opt/kimi',
                transportSupported: true
              }
            })}
          />
        )
      )

    // The Settings key is a real run credential now, not a usage-only token.
    expect(kimiPaneFor('api-key')).toContain('Managed ACP authenticated (api-key)')
    expect(kimiPaneFor('api-key')).toContain('the key saved')
    expect(kimiPaneFor('api-key')).not.toContain('usage only')
    const signedIn = kimiPaneFor('oauth')
    expect(signedIn).toContain('Managed ACP authenticated (oauth)')
    expect(signedIn).toContain('>Sign out<')
    for (const authState of ['api-key', 'unknown', 'missing']) {
      const pane = kimiPaneFor(authState)
      expect(pane).toContain('Open Terminal to sign in')
      expect(pane).not.toContain('>Sign out<')
    }
  })

  it.each(['muse', 'devin'] as const)('gives the %s pane a real terminal sign-out action', (provider) => {
    const providerPane = pane(
      renderToStaticMarkup(
        <SettingsPanel
          {...makeSettingsProps({
            defaultProviderRailSelection: provider,
            onProviderLogin: () => {},
            onProviderLogout: () => {}
          })}
        />
      )
    )
    expect(providerPane).toContain(`data-provider="${provider}"`)
    expect(providerPane).toContain('Open Terminal to sign in')
    expect(providerPane).toContain('Open Terminal to sign out')
  })

  it('names the bounded grok login/logout verbs on the Grok pane', () => {
    const grokPane = pane(
      renderToStaticMarkup(
        <SettingsPanel
          {...makeSettingsProps({
            defaultProviderRailSelection: 'grok',
            onProviderLogin: () => {},
            onProviderLogout: () => {}
          })}
        />
      )
    )
    expect(grokPane).toContain('<code>grok login</code>')
    expect(grokPane).toContain('<code>grok logout</code>')
    expect(grokPane).toContain('Open Terminal to sign out')
  })

  it('renders the Ollama cloud sign-in card as the Ollama pane', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ defaultProviderRailSelection: 'ollama' })} />
    )

    // Ollama's sign-in card (filling the retired-Gemini slot) reports the
    // ollama.com account in the same vocabulary as every other provider —
    // before any status lands, that is the shared "not checked yet", never the
    // retired amber "setup optional". The rail dot agrees: neutral, not amber.
    expect(rowHeader(html, 'ollama')).toContain('settings-provider-auth-status-dot-not-signed-in')
    expect(rowHeader(html, 'ollama')).not.toContain('settings-provider-auth-status-dot-partial')
    const ollamaPane = pane(html)
    expect(ollamaPane).toContain('settings-provider-auth-card-not-signed-in provider-ollama')
    expect(ollamaPane).not.toContain('settings-provider-auth-card-partial provider-ollama')
    expect(html).not.toContain('Local setup optional')
    expect(ollamaPane).toContain('ollama signin')
    expect(ollamaPane).toContain('sign in or add a key for Ollama Cloud')
    expect(ollamaPane).toContain('Open Terminal to sign in')
    expect(ollamaPane).toContain('Ollama Cloud API key')
    // The former "Local / Ollama" group is folded into the same pane.
    expect(ollamaPane).toContain('settings-disclosure-section-label"><span>Local / Ollama<')
    expect(ollamaPane).toContain('Ollama endpoint')
    expect(ollamaPane).toContain('Default Ollama model')
  })

  it('reads a running but signed-out Ollama as ready, not as optional setup', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'ollama',
          ollamaStatus: {
            available: true,
            localAvailable: true,
            setupRequired: false,
            modelCount: 1,
            localModelCount: 1,
            cloudModelCount: 0,
            cloud: { supported: true, enabled: true, authenticated: false, models: [] },
            models: [{ id: 'qwen3.5:9b', label: 'Qwen 3.5 (9B Param)', source: 'local' }]
          }
        })}
      />
    )

    expect(rowHeader(html, 'ollama')).toContain('settings-provider-auth-status-dot-signed-in')
    expect(pane(html)).toContain('settings-provider-auth-card-signed-in provider-ollama')
    expect(pane(html)).toContain('Running · not signed in')
    expect(html).not.toContain('Local runtime ready')
    expect(html).not.toContain('Cloud sign-in optional')
    // The Local / Ollama section keeps the runtime signal, without amber.
    const localGroup = html.slice(html.indexOf('Local / Ollama'), html.indexOf('Ollama endpoint'))
    expect(localGroup).toContain('Local service reachable')
    expect(localGroup).toContain('Cloud not signed in')
    expect(localGroup).not.toContain('--color-warning')
  })

  it('keeps an Ollama with neither server nor account neutral, not red', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'ollama',
          ollamaStatus: {
            available: false,
            localAvailable: false,
            setupRequired: true,
            modelCount: 0,
            localModelCount: 0,
            cloudModelCount: 0,
            cloud: { supported: false, enabled: true, authenticated: null, models: [] }
          }
        })}
      />
    )

    expect(rowHeader(html, 'ollama')).not.toContain('settings-provider-auth-status-dot-not-available')
    expect(pane(html)).toContain('settings-provider-auth-card-not-signed-in provider-ollama')
    expect(pane(html)).not.toContain('settings-provider-auth-card-not-available provider-ollama')
    expect(pane(html)).toContain('Ollama not running')
    expect(html).not.toContain('Local setup optional')
    const localGroup = html.slice(html.indexOf('Local / Ollama'), html.indexOf('Ollama endpoint'))
    expect(localGroup).toContain('Local service not reachable')
    expect(localGroup).not.toContain('--color-warning')
    expect(localGroup).not.toContain('--color-danger')
  })

  it('separates authenticated Ollama Cloud models from installed local models', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'ollama',
          ollamaStatus: {
            available: true,
            setupRequired: false,
            modelCount: 2,
            localModelCount: 1,
            cloudModelCount: 1,
            cloud: {
              supported: true,
              enabled: true,
              authenticated: true,
              plan: 'pro',
              models: []
            },
            models: [
              {
                id: 'glm-5.2:cloud',
                label: 'GLM 5.2',
                source: 'cloud',
                isCloud: true,
                requiredPlan: 'pro',
                contextLength: 1_000_000
              },
              {
                id: 'qwen3.5:9b',
                label: 'Qwen 3.5 (9B Param)',
                source: 'local',
                installed: true,
                contextLength: 262_144
              }
            ]
          }
        })}
      />
    )

    const ollamaPane = pane(html)
    expect(ollamaPane).toContain('settings-provider-auth-card-signed-in provider-ollama')
    expect(ollamaPane).toContain('Signed in (pro)')
    expect(ollamaPane).toContain('Ollama Cloud</span>')
    expect(ollamaPane).toContain('Local models')
    expect(ollamaPane).toContain('glm-5.2:cloud')
    expect(ollamaPane).toContain('qwen3.5:9b')
    expect(ollamaPane).toContain('aria-label="Ollama Cloud model"')
    expect(ollamaPane).toContain('1000k ctx')
  })

  it('labels the direct API-key route without implying local-daemon auth', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'ollama',
          ollamaStatus: {
            available: true,
            localAvailable: false,
            setupRequired: false,
            modelCount: 1,
            localModelCount: 0,
            cloudModelCount: 1,
            cloud: {
              supported: true,
              enabled: true,
              authenticated: true,
              apiKeyConfigured: true,
              models: []
            },
            models: [
              {
                id: 'minimax-m3:cloud',
                label: 'MiniMax M3',
                source: 'cloud',
                isCloud: true
              }
            ]
          }
        })}
      />
    )

    expect(pane(html)).toContain('Cloud API key saved')
    expect(pane(html)).toContain('Cloud models use Ollama’s direct API')
    expect(pane(html)).toContain('Local service not reachable')
  })

  it('renders the Mistral Vibe plan setup card as the Mistral pane, with its usage meter and apart from Pi keys', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'mistral',
          providerStatusByProvider: {
            mistral: { available: true, authState: 'unknown' }
          },
          onProviderLogin: () => {},
          onProviderUpgrade: () => {}
        })}
      />
    )

    const mistralPane = pane(html)
    expect(mistralPane).toContain('data-provider="mistral"')
    expect(mistralPane).toContain('Mistral Vibe over managed ACP')
    expect(mistralPane).toContain('vibe --setup')
    expect(mistralPane).toContain('Open Terminal to sign in')
    expect(mistralPane).toContain('Upgrade CLI…')
    expect(mistralPane).not.toContain('Sign out')
    // The Mistral usage meter folds into the same pane, under the auth card.
    expect(mistralPane).toContain('Mistral usage meter')
    expect(mistralPane.indexOf('Mistral usage meter')).toBeGreaterThan(
      mistralPane.indexOf('vibe --setup')
    )
    // Pi keeps its own rail tab and pane; nothing of it leaks into Mistral's.
    expect(mistralPane).not.toContain('data-provider="pi"')
    expect(rowHeader(html, 'pi')).toContain('>Upstream API keys<')
  })

  it("renders Vibe's authenticated ACP status as a green signed-in card", () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'mistral',
          providerStatusByProvider: {
            mistral: {
              available: true,
              authState: 'authenticated',
              credentialPresent: true,
              authSource: 'os_keyring',
              probeStatus: 'verified'
            }
          }
        })}
      />
    )

    expect(rowHeader(html, 'mistral')).toContain('settings-provider-auth-status-dot-signed-in')
    expect(rowHeader(html, 'mistral')).toContain('>Mistral Vibe signed in<')
    const card = pane(html)
    expect(card).toContain('Mistral Vibe signed in')
    expect(card).toContain('settings-provider-auth-status-dot-signed-in')
    expect(card).toContain('did not read or store the credential')
    expect(card).not.toContain('sign-in status unavailable')
  })

  it('renders verified Muse login as a green configured card', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'muse',
          providerStatusByProvider: {
            muse: {
              available: true,
              setupRequired: false,
              authState: 'oauth',
              credentialPresent: true
            }
          }
        })}
      />
    )

    expect(rowHeader(html, 'muse')).toContain('settings-provider-auth-status-dot-signed-in')
    expect(rowHeader(html, 'muse')).toContain('>Muse Code configured<')
    const card = pane(html)
    expect(card).toContain('data-provider="muse"')
    expect(card).toContain('Muse Code configured')
    expect(card).toContain('settings-provider-auth-status-dot-signed-in')
    expect(card).not.toContain('setup unverified')
  })

  it('renders a windsurf-api-key Devin status as a green signed-in card', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'devin',
          providerStatusByProvider: {
            devin: {
              available: true,
              authState: 'windsurf-api-key',
              credentialPresent: false
            }
          }
        })}
      />
    )

    expect(rowHeader(html, 'devin')).toContain('settings-provider-auth-status-dot-signed-in')
    const card = pane(html)
    expect(card).toContain('data-provider="devin"')
    expect(card).toContain('Devin signed in')
    expect(card).toContain('settings-provider-auth-status-dot-signed-in')
    expect(card).toContain('Custom API server URL')
    expect(card).not.toContain('credential state not observed')
  })

  it('gives Pi its own provider row and API usage its own cross-provider row', () => {
    const piHtml = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ defaultProviderRailSelection: 'pi' })} />
    )
    expect(rowHeader(piHtml, 'pi')).toContain('aria-expanded="true"')
    expect(pane(piHtml)).toContain('data-provider="pi"')
    expect(pane(piHtml)).toContain('<strong>Pi</strong>')
    expect(pane(piHtml)).not.toContain('data-provider="api-usage"')

    // API usage spans several API providers, so it is its own entry with the
    // generic key glyph rather than a brand logo, and never hides under Pi.
    const usageHtml = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ defaultProviderRailSelection: 'api-usage' })} />
    )
    expect(rowHeader(usageHtml, 'api-usage')).toContain('settings-disclosure-generic-icon')
    expect(rowHeader(usageHtml, 'api-usage')).toContain(
      '>Usage and credit anchors for API-key accounts<'
    )
    expect(pane(usageHtml)).toContain('data-provider="api-usage"')
    expect(pane(usageHtml)).toContain('API usage and credit anchors')
    expect(pane(usageHtml)).toContain('<strong>DeepSeek</strong>')
    expect(pane(usageHtml)).not.toContain('data-provider="pi"')
  })

  it('features AntiGravity third and offers setup from a fresh profile', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ defaultProviderRailSelection: 'antigravity' })} />
    )
    // Grok reads ready in this fixture, so it sits under Connected; AntiGravity
    // is third among the providers still to set up.
    expect(providerRowOrder(html).filter((id) => id !== 'grok').slice(0, 3)).toEqual([
      'codex',
      'claude',
      'antigravity'
    ])
    const card = pane(html)
    expect(card).toContain('data-provider="antigravity"')
    expect(card).toContain('Open Terminal to sign in')
    expect(card).not.toContain('Accept risk and enable')
  })

  it('offers the shared CLI upgrade flow inside AntiGravity settings', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          defaultProviderRailSelection: 'antigravity',
          onProviderLogin: () => {},
          onProviderUpgrade: () => {},
          providerCliUpgradeState: { antigravity: 'opened' }
        })}
      />
    )

    const card = pane(html)
    expect(card).toContain('data-provider="antigravity"')
    expect(card).toContain('Open Terminal to sign in')
    expect(card).toContain('Upgrade CLI…')
    expect(card).toContain('Upgrade terminal opened')
  })

  it('does not render the retired Gemini sign-in card on the Providers tab', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ defaultProviderRailSelection: 'claude' })} />
    )

    // Gemini is RETIRED — its sign-in offer surface is gone (its chat history
    // and the deeper shared-bridge wiring stay preserved): no rail tab, no pane.
    expect(providerRowOrder(html)).not.toContain('gemini')
    expect(html).not.toContain('data-provider="gemini"')
    expect(html).not.toContain('Google Gemini profiles for OAuth')
    // Live providers still render their sign-in cards.
    expect(pane(html)).toContain('Login with Claude')
  })

  it('does not render the retired Gemini card in the MCP connected surfaces', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'mcp' })} />
    )

    // The connected-surfaces grid is an offer surface — no Gemini card, and it
    // drops out of the "providers reporting MCP/bridge status" denominator too.
    expect(html).not.toContain('settings-mcp-server-card provider-gemini')
    // Live providers still get their connected-surface cards.
    expect(html).toContain('settings-mcp-server-card provider-claude')
  })

  it('reports Pi and Mistral as first-class runtime availability, not delegated MCP seats', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp',
          providerStatusByProvider: {
            pi: { available: true },
            mistral: { available: true },
            devin: { available: true }
          },
          providerCapabilitiesByProvider: {
            pi: {
              mcp: {
                state: 'gated',
                source: 'taskwraith',
                available: true,
                enabled: true,
                installed: true,
                tools: ['ensemble_yield'],
                message: 'Per-run Pi coordination extension.'
              }
            } as any,
            mistral: {
              mcp: {
                state: 'delegated',
                source: 'bridge',
                available: true,
                enabled: true,
                installed: true,
                tools: [],
                message: 'Per-run Vibe broker.'
              }
            } as any
          }
        })}
      />
    )
    const card = (provider: string) => {
      const marker = `settings-mcp-server-card provider-${provider}`
      const start = html.indexOf(marker)
      expect(start).toBeGreaterThanOrEqual(0)
      const end = html.indexOf('settings-mcp-server-card provider-', start + marker.length)
      return html.slice(start, end === -1 ? undefined : end)
    }

    const pi = card('pi')
    const mistral = card('mistral')
    const devin = card('devin')
    for (const surface of [pi, mistral, devin]) {
      expect(surface).toContain('<span class="settings-mcp-state-pill">available</span>')
      expect(surface).toContain('<span>first-class runtime</span>')
      expect(surface).not.toContain('>delegated</span>')
      expect(surface).not.toContain('>gated</span>')
      expect(surface).not.toContain('Provider-managed MCP')
    }
    expect(pi).toContain('Pi runtime')
    expect(pi).toContain('first-class TaskWraith provider')
    expect(mistral).toContain('Mistral Vibe ACP')
    expect(mistral).toContain('first-class Mistral Vibe ACP provider')
    expect(devin).toContain('devin acp')
    expect(devin).toContain('first-class Devin ACP provider')
  })

  it('shows AntiGravity runtime status before setup', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'mcp' })} />
    )

    // AntiGravity is offered CONDITIONALLY, so with neither the agy risk opt-in
    // nor a configured Gemini API key it must not appear as an offer surface —
    // and must not inflate the "providers reporting MCP/bridge status" total.
    expect(html).toContain('settings-mcp-server-card provider-antigravity')
    expect(html).toContain('settings-mcp-server-card provider-claude')
  })

  it('reports an opted-in AntiGravity as runtime availability, not a delegated or gated seat', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp',
          providerStatusByProvider: {
            antigravity: { available: true, authState: 'oauth' }
          }
        })}
      />
    )

    const marker = 'settings-mcp-server-card provider-antigravity'
    const start = html.indexOf(marker)
    expect(start).toBeGreaterThanOrEqual(0)
    const end = html.indexOf('settings-mcp-server-card provider-', start + marker.length)
    const card = html.slice(start, end === -1 ? undefined : end)

    // The capability contract hard-codes an `unsupported` MCP block for this
    // provider; the card must not inherit it as a permanent provider-managed
    // "unavailable" that ignores whether the lane actually works.
    expect(card).toContain('<span class="settings-mcp-state-pill">available</span>')
    expect(card).not.toContain('>delegated</span>')
    expect(card).not.toContain('>gated</span>')
    expect(card).not.toContain('Provider-managed MCP')
    expect(card).toContain('agy CLI')
    expect(card).toContain('official agy CLI in print mode')
    // The agy transport genuinely gets no host tool surface.
    expect(card).toContain('<span>No tools</span>')
  })

  it('reports an unavailable AntiGravity as unavailable rather than gated', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp',
          providerStatusByProvider: {
            antigravity: { available: false, authState: 'unknown' }
          }
        })}
      />
    )

    const marker = 'settings-mcp-server-card provider-antigravity'
    const start = html.indexOf(marker)
    expect(start).toBeGreaterThanOrEqual(0)
    const end = html.indexOf('settings-mcp-server-card provider-', start + marker.length)
    const card = html.slice(start, end === -1 ? undefined : end)

    expect(card).toContain('<span class="settings-mcp-state-pill">unavailable</span>')
    expect(card).not.toContain('>gated</span>')
    expect(card).toContain('not available')
    expect(card).toContain('Set up the official agy CLI or configure a Gemini API key')
  })

  it('reports the AntiGravity Gemini API lane as a bridge-backed tool surface', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp',
          providerStatusByProvider: {
            antigravity: { available: true, authState: 'api-key', binarySource: 'gemini-api' }
          }
        })}
      />
    )

    const marker = 'settings-mcp-server-card provider-antigravity'
    const start = html.indexOf(marker)
    expect(start).toBeGreaterThanOrEqual(0)
    const end = html.indexOf('settings-mcp-server-card provider-', start + marker.length)
    const card = html.slice(start, end === -1 ? undefined : end)

    expect(card).toContain('<span class="settings-mcp-state-pill">available</span>')
    expect(card).toContain('Gemini API')
    expect(card).toContain('<span>bridge</span>')
    // The SDK lane really does receive the TaskWraith catalog as function
    // declarations and TaskWraith executes the calls, so it reports the catalog
    // size like every other bridge-backed seat.
    expect(card).toContain(`<span>${TASKWRAITH_MCP_TOOLS.length} tools</span>`)
    expect(card).not.toContain('Provider-managed MCP')
  })

  it('offers direct MCP server management actions from Provider Tools', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'mcp' })} />
    )

    expect(html).toContain('Provider tools and TaskWraith bridge')
    expect(html).toContain('User-managed MCP servers live in the')
    expect(html).toContain('Import config')
    expect(html).toContain('Add server')
    expect(html).toContain('Open MCP Servers')
  })

  it('renders SVG tool icons in the MCP tool catalog instead of text badges', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'mcp' })} />
    )

    expect(html).toContain('settings-mcp-tool-icon-svg')
    expect(html).not.toContain('>WO</span>')
    expect(html).not.toContain('>ID</span>')
    expect(html).toContain('<code>tool:workspace</code>')
  })

  it('renders dedicated Mesh Topology rows and icon references in Provider Tools', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'mcp' })} />
    )

    expect(html).toContain('<strong>Mesh Topology Convert</strong>')
    expect(html).toContain('<strong>Mesh Topology Inspect</strong>')
    expect(html).toContain('<strong>Mesh Topology Edit</strong>')
    expect(html).toContain('<code>tool:mesh-convert</code>')
    expect(html).toContain('<code>tool:mesh-inspect</code>')
    expect(html).toContain('<code>tool:mesh-edit</code>')
  })

  it('renders every canonical TaskWraith MCP tool in Provider Tools', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'mcp' })} />
    )

    expect(uncategorizedMcpToolsForSettings()).toEqual([])
    expect(html).toContain(`${TASKWRAITH_MCP_TOOLS.length} of ${TASKWRAITH_MCP_TOOLS.length} tools`)
    for (const tool of TASKWRAITH_MCP_TOOLS) {
      expect(html).toContain(`<code>TaskWraith__${tool}</code>`)
    }
  })

  it('groups recent MCP tool families under their product headers', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp',
          agenticServices: {
            ...DEFAULT_AGENTIC_SERVICES,
            mcpTools: 'allow',
            canvasInteraction: 'deny'
          }
        })}
      />
    )
    const groupSlice = (label: string, nextLabel: string) => {
      const start = html.indexOf(`<strong>${label}</strong>`)
      const end = html.indexOf(`<strong>${nextLabel}</strong>`, start + 1)
      expect(start).toBeGreaterThanOrEqual(0)
      expect(end).toBeGreaterThan(start)
      return html.slice(start, end)
    }

    expect(groupSlice('Canvas and launches', 'Ensemble and collaboration')).toContain(
      '<strong>Canvas Sketch Get</strong>'
    )
    const canvasGroup = groupSlice('Canvas and launches', 'Ensemble and collaboration')
    expect(canvasGroup).toContain('<strong>Open homebrew emulator</strong>')
    expect(canvasGroup).toContain('<strong>Observe homebrew emulator</strong>')
    expect(canvasGroup).toContain('<strong>Step homebrew emulator</strong>')
    expect(canvasGroup).toContain('no URL, ROM, or game override exists')
    expect(canvasGroup).toContain('raw emulator memory is never exposed')
    const toolSlice = (label: string) => {
      const start = html.indexOf(`<strong>${label}</strong>`)
      const end = html.indexOf('</article>', start)
      expect(start).toBeGreaterThanOrEqual(0)
      expect(end).toBeGreaterThan(start)
      return html.slice(start, end)
    }
    for (const label of [
      'Redeem permission opportunity',
      'Open homebrew emulator',
      'Observe homebrew emulator'
    ]) {
      expect(toolSlice(label)).toContain('Policy<code>Always allow</code>')
    }
    expect(toolSlice('Step homebrew emulator')).toContain('Policy<code>Block</code>')
    expect(groupSlice('Ensemble and collaboration', 'Goals and evidence')).toContain(
      '<strong>Ensemble Fanout</strong>'
    )
    expect(groupSlice('Goals and evidence', 'Recall and wakeups')).toContain(
      '<strong>Workspace Board Snapshot</strong>'
    )
    expect(groupSlice('Recall and wakeups', 'Media tools')).toContain(
      '<strong>Tw Recall Find</strong>'
    )
    expect(groupSlice('Media tools', 'Creative apps')).toContain('<strong>Audio Mix</strong>')
    expect(html).toContain('Redeem permission opportunity')
  })

  it('shows Codex TaskWraith bridge tools separately from app-server MCP inventory', () => {
    const codexTools = Object.fromEntries(
      Array.from({ length: 215 }, (_, index) => [`codex_tool_${index}`, {}])
    )
    const serverTools = (start: number, end?: number) =>
      Object.fromEntries(Object.entries(codexTools).slice(start, end))
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp',
          providerCapabilitiesByProvider: {
            codex: {
              mcp: {
                state: 'available',
                source: 'provider',
                available: true,
                enabled: true,
                installed: true,
                serverName: 'TaskWraith',
                tools: Object.keys(codexTools),
                message: '5 Codex MCP servers reported by app-server.'
              }
            } as any
          },
          mcpStatusByProvider: {
            codex: {
              available: true,
              data: [
                { name: 'server-1', tools: serverTools(0, 43) },
                { name: 'server-2', tools: serverTools(43, 86) },
                { name: 'server-3', tools: serverTools(86, 129) },
                { name: 'server-4', tools: serverTools(129, 172) },
                { name: 'server-5', tools: serverTools(172) }
              ]
            }
          }
        })}
      />
    )

    expect(html).toContain(`<span>bridge</span><span>${TASKWRAITH_MCP_TOOLS.length} tools</span>`)
    expect(html).toContain('Codex app-server also reports 5 MCP servers with 215 total tools.')
  })

  it('does not render the retired deeper Gemini auth/runtime config, but keeps the shared MCP bridge', () => {
    const providersHtml = renderToStaticMarkup(<SettingsPanel {...makeSettingsProps()} />)

    // The deeper Gemini offer surface (auth profiles, API-key/Vertex inputs, the
    // runtime picker, and the duplicate bridge row) is gone now Gemini is retired.
    expect(providersHtml).not.toContain('Gemini auth profile')
    expect(providersHtml).not.toContain('GEMINI_API_KEY')
    expect(providersHtml).not.toContain('Gemini runtime')

    // The shared TaskWraith MCP bridge control still lives on the MCP tab and
    // should describe active-provider broker wiring rather than retired Gemini setup.
    const mcpHtml = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'mcp' })} />
    )
    expect(mcpHtml).toContain('Enables TaskWraith&#x27;s bundled MCP broker')
    expect(mcpHtml).toContain('no manual Grok MCP install is required')
  })

  it('renders user-managed MCP servers on the dedicated MCP Servers page', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp-servers',
          userMcpServers: [
            {
              id: 'server-filesystem',
              name: 'filesystem',
              enabled: true,
              transport: 'stdio',
              command: 'npx',
              args: ['@modelcontextprotocol/server-filesystem', '/Users/chris/project'],
              env: { PROJECT_ROOT: '/Users/chris/project' }
            },
            {
              id: 'server-docs',
              name: 'docs',
              enabled: true,
              transport: 'http',
              url: 'https://example.test/mcp',
              headers: {
                Authorization: 'Bearer ${DOCS_TOKEN}'
              },
              bearerTokenEnvVar: 'DOCS_TOKEN'
            },
            {
              id: 'server-legacy',
              name: 'legacy',
              enabled: true,
              transport: 'sse',
              url: 'https://example.test/sse'
            }
          ]
        })}
      />
    )

    expect(html).toContain('MCP servers')
    expect(html).toContain('filesystem')
    expect(html).toContain('Search user MCP servers')
    expect(html).toContain('3 of 3 servers')
    expect(html).toContain('<span>enabled</span><span>stdio</span><span>npx</span>')
    expect(html).toContain('2 args')
    expect(html).toContain('1 env var')
    expect(html).toContain('1 header')
    expect(html).toContain('bearer env')
    expect(html).toContain('Import config')
    expect(html).toContain('Codex + Claude')
    expect(html).toContain('stdio/HTTP provider attachment')
    expect(html).toContain('<span>Active</span><strong>3</strong><small>active definitions</small>')
    expect(html).toContain(
      '<span>Ready</span><strong>3</strong><small>attachable on next launch</small>'
    )
    expect(html).toContain(
      '<span>Needs attention</span><strong>0</strong><small>enabled but incomplete</small>'
    )
    expect(html).toContain(
      '<span>Codex export</span><strong>2</strong><small>config-ready TOML entries</small>'
    )
    expect(html).toContain(
      '<span>Claude export</span><strong>3</strong><small>config-ready JSON entries</small>'
    )
    expect(html).toContain(
      '<span>Cursor export</span><strong>2</strong><small>mcp.json entries</small>'
    )
    expect(html).toContain('runtime: Codex + Claude')
    expect(html).toContain('runtime: Claude')
    expect(html).toContain('Ready for Codex + Claude')
    expect(html).toContain('Ready for Claude')
    expect(html).toContain(
      'remains available for configuration interchange outside TaskWraith.'
    )
    expect(html).toContain('SSE attaches to Claude only')
    expect(html).toContain('Codex TOML')
    expect(html).toContain('Claude JSON')
    expect(html).toContain('Cursor mcp.json')
    expect(html).toContain(
      'Config previews redact stored values. Provider copy buttons use the saved config; audit JSON stays redacted for review.'
    )
    expect(html).toContain('Audit JSON')
    expect(html).toContain('Provider config snippets')
    expect(html).toContain('Previews redact stored values. Copy buttons use the saved config.')
    expect(html).toContain('Copy Claude')
    expect(html).toContain('Copy Cursor')
    expect(html).toContain('Copy Codex')
    expect(html).toContain('All servers audit JSON')
    expect(html).toContain('Copy audit JSON')
    expect(html).toContain('Copy Claude JSON')
    expect(html).toContain('Claude config JSON')
    expect(html).toContain('Copy Cursor JSON')
    expect(html).toContain('Cursor config JSON')
    expect(html).toContain('Copy Codex TOML')
    expect(html).toContain('Codex config TOML')
    expect(html).toContain('&quot;command&quot;: &quot;npx&quot;')
    expect(html).toContain('&quot;PROJECT_ROOT&quot;: &quot;[stored in TaskWraith settings]&quot;')
    expect(html).not.toContain('&quot;PROJECT_ROOT&quot;: &quot;/Users/chris/project&quot;')
    expect(html).toContain('&quot;Authorization&quot;: &quot;[stored in TaskWraith settings]&quot;')
    expect(html).toContain('&quot;bearer_token_env_var&quot;: &quot;DOCS_TOKEN&quot;')
    expect(html).not.toContain('Bearer ${DOCS_TOKEN}')
    expect(html).toContain('Add server')
  })

  it('shows why enabled MCP server definitions are not launch-ready', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp-servers',
          userMcpServers: [
            {
              id: 'server-bad',
              name: 'bad remote',
              enabled: true,
              transport: 'http',
              url: 'ftp://example.test/mcp'
            }
          ]
        })}
      />
    )

    expect(html).toContain(
      '<span>Needs attention</span><strong>1</strong><small>enabled but incomplete</small>'
    )
    expect(html).toContain('Needs attention')
    expect(html).toContain('URL must use http:// or https://')
  })

  it('offers import from provider config in the empty MCP Servers state', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'mcp-servers', userMcpServers: [] })} />
    )

    expect(html).toContain('No MCP servers added')
    expect(html).toContain('import existing Claude, Cursor, or Codex config')
    expect(html).toContain('Add server')
    expect(html).toContain('Import config')
  })

  it('surfaces user-managed MCP servers in Safety & Privacy', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'safety-privacy',
          userMcpServers: [
            {
              id: 'server-docs',
              name: 'docs',
              enabled: true,
              transport: 'http',
              url: 'https://example.test/mcp',
              headers: {
                Authorization: 'Bearer ${DOCS_TOKEN}'
              }
            },
            {
              id: 'server-disabled',
              name: 'disabled',
              enabled: false,
              transport: 'stdio',
              command: 'node'
            },
            {
              id: 'server-bad',
              name: 'bad',
              enabled: true,
              transport: 'http',
              url: 'ftp://example.test/mcp'
            }
          ]
        })}
      />
    )

    expect(html).toContain('User MCP servers')
    expect(html).toContain('1 active definitions')
    expect(html).toContain('Provider tool surfaces')
    expect(html).toContain('Open Provider Tools')
    expect(html).toContain('User-managed MCP servers')
    expect(html).toContain('External MCP server commands, URLs, env vars, and headers')
    expect(html).toContain('Open MCP Servers')
  })

  it('protects the suggested policy posture behind the override hatch', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'safety-privacy' })} />
    )

    expect(html).toContain('Suggested defaults work with each seat')
    expect(html).toContain('Suggested defaults')
    expect(html).toContain('Override policies…')
    expect(html).toContain('data-policy-origin="suggested"')
    expect(html).not.toContain('aria-label="Shell commands policy"')
  })

  it('reports saved posture overrides before the hatch is opened', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'safety-privacy',
          agenticServices: {
            ...DEFAULT_AGENTIC_SERVICES,
            shellCommands: 'allow',
            fileChanges: 'allow'
          }
        })}
      />
    )

    expect(html).toContain('2 overrides')
    expect(html).toContain('Always allow')
    expect(html).toContain('>Override</span>')
  })

  it('gates the legacy Provider policy controls with the same hatch', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'providers',
          defaultProviderRailSelection: 'agentic-services'
        })}
      />
    )

    expect(html).toContain('Unlocking either surface unlocks both')
    expect(html).toContain('Override policies…')
    expect(html).toMatch(
      /<label class="settings-service-row"><span>Shell commands<\/span><select class="settings-select" disabled="">/
    )
    expect(html).toMatch(
      /<label class="settings-service-row"><span>Network access<\/span><select class="settings-select" disabled="">/
    )
    expect(html).toContain(
      'click and fill elements in a Canvas preview or advance a reviewed fixed emulator surface'
    )
  })

  it('does not render the retired auto-resume parent toggle', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'providers',
          defaultProviderRailSelection: 'agentic-services'
        })}
      />
    )

    // The sub-thread mailbox auto-dispatch legs were deleted in f3bedae3d, so
    // this switch drove nothing: a child return never starts a parent run now.
    // The SETTINGS FIELD survives for parse compatibility — only the row is
    // retired, and the rows that surrounded it stay put.
    expect(html).not.toContain('Auto-resume parent when sub-thread completes')
    expect(html).not.toContain('automatically continue the')
    expect(html).toContain('Media recording')
    expect(html).toMatch(/<label class="settings-service-row"><span>Network access<\/span>/)
  })

  it('keeps update controls out of General and tucks maintenance behind a disclosure', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'behavior' })} />
    )

    expect(html).toContain('Advanced troubleshooting &amp; audit data')
    expect(html).toContain('Updates are managed from the sidebar.')
    expect(html).toMatch(/<details class="settings-group span-all settings-user-mcp-config">/)
    expect(html).not.toContain('Enable Auto-Update')
    expect(html).not.toContain('Update channel')
    expect(html).not.toContain('Check for updates')
  })

  it('does not render Gemini checkpointing in General', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({ activeTab: 'behavior', geminiCheckpointingEnabled: true })}
      />
    )

    expect(html).not.toContain('Gemini checkpointing')
    expect(html).not.toContain('--checkpointing')
  })

  it('renders timeout controls for offered providers', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'behavior' })} />
    )

    for (const provider of [
      'Codex',
      'Claude',
      'Kimi',
      'Grok',
      'Ollama',
      'Pi',
      'Mistral',
      'Muse',
      'Devin'
    ]) {
      expect(html).toContain(
        `<span class="approval-timeout-field-label">${provider}</span>`
      )
    }
    for (const provider of ['Gemini', 'Cursor']) {
      expect(html).not.toContain(`<span class="approval-timeout-field-label">${provider}</span>`)
    }
    expect(html).toContain('value="60"')
    expect(html).toContain('value="240"')
    expect(html).toContain('Kimi, Mistral, and Main authority 120s')
  })

  it('shows the AntiGravity timeout control before setup', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'behavior'
        })}
      />
    )

    expect(html).toContain(
      '<span class="approval-timeout-field-label">Antigravity</span>'
    )
  })

  it('renders managed-policy status when organization controls are active', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'behavior',
          managedPolicyStatus: {
            active: true,
            organizationName: 'Acme Corp',
            source: 'signed-mdm-preferences',
            lockedSettings: ['agenticServices', 'approvalTimeouts'],
            enforcedSettings: ['approvalTimeouts'],
            errors: []
          }
        })}
      />
    )

    expect(html).toContain('Managed by organization')
    expect(html).toContain('Acme Corp is enforcing TaskWraith settings from signed-mdm-preferences.')
    expect(html).toContain('Locked controls: agenticServices, approvalTimeouts')
  })

  it('locks audit retention controls when organization policy owns them', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'behavior',
          managedPolicyStatus: {
            active: true,
            organizationName: 'Acme Corp',
            source: 'signed-mdm-preferences',
            lockedSettings: ['auditRetention'],
            enforcedSettings: ['auditRetention'],
            errors: []
          }
        })}
      />
    )

    expect(html).toContain('Audit retention settings are managed by organization policy.')
    expect(html).toMatch(
      /<label class="settings-service-row"><span>Enable audit retention purge<\/span><input type="checkbox" disabled=""/
    )
    expect(html).toMatch(
      /<input class="settings-input" type="number" min="1" max="3650" disabled="" style="width:84px" value="365"/
    )
    expect(html).toContain('Dry-run retention')
    expect(html).toContain('Purge expired evidence')
  })

  it('renders the latest signed audit bundle verification result', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'behavior',
          auditBundleVerificationResult: {
            ok: true,
            path: '/tmp/taskwraith-audit.json',
            manifest: {
              generatedAt: '2026-07-03T10:11:12.000Z',
              redactionMode: 'default',
              filters: { workspaceId: 'workspace-1' },
              tamperEvidence: 'local_hashes_signed'
            },
            verification: {
              ok: true,
              signaturePresent: true,
              payloadHashValid: true,
              signatureValid: true,
              sectionHashesValid: true,
              countsValid: true,
              keyId: 'local-key-1'
            }
          }
        })}
      />
    )

    expect(html).toContain('Latest audit bundle verification: passed')
    expect(html).toContain('/tmp/taskwraith-audit.json')
    expect(html).toContain('signed local hashes')
    expect(html).toContain('Signature: valid')
    expect(html).toContain('local-key-1')
    expect(html).toContain('payload hash: pass')
    expect(html).toContain('section hashes: pass')
    expect(html).toContain('counts: pass')
  })

  it('renders audit bundle verification failure details', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'behavior',
          auditBundleVerificationResult: {
            ok: false,
            error: 'Bundle sections were modified after signing.',
            verification: {
              ok: false,
              signaturePresent: true,
              payloadHashValid: true,
              signatureValid: false,
              sectionHashesValid: false,
              countsValid: true,
              reason: 'section hash mismatch'
            }
          }
        })}
      />
    )

    expect(html).toContain('Latest audit bundle verification: failed')
    expect(html).toContain('Signature: invalid')
    expect(html).toContain('section hashes: fail')
    expect(html).toContain('Reason: section hash mismatch')
  })

  it('renders redacted local feedback receipt status in product operations', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'behavior',
          productOperationsStatus: {
            overallStatus: 'ok',
            recentCrashes: [],
            releaseAutomation: {
              status: 'ok',
              notarization: { message: 'notarization ready' }
            },
            counts: {
              queuedRuns: 0,
              activeRuns: 0
            },
            auditReceipts: {
              counts: {
                messageFeedback: 4,
                messageFeedbackCastingSignals: 2,
                auditBundleVerifications: 3
              },
              hashes: {
                messageFeedback: 'a'.repeat(64),
                messageFeedbackCastingSignals: 'b'.repeat(64),
                auditBundleVerifications: 'c'.repeat(64)
              },
              recent: {
                auditBundleVerifications: [
                  {
                    idHash: 'd'.repeat(64),
                    verifiedAt: '2026-07-03T10:11:12.000Z',
                    ok: true,
                    bundlePathHash: 'e'.repeat(64),
                    hasBundlePathBasename: true,
                    tamperEvidence: 'local_hashes_signed',
                    signaturePresent: true,
                    signatureValid: true,
                    payloadHashValid: true,
                    sectionHashesValid: true,
                    countsValid: true
                  }
                ]
              }
            }
          } as any
        })}
      />
    )

    expect(html).toContain('Local feedback receipts: 4 ratings, 2 casting aggregates.')
    expect(html).toContain('feedback aaaaaaaaaaaa')
    expect(html).toContain('casting bbbbbbbbbbbb')
    expect(html).toContain('Free-text notes stay redacted')
    expect(html).toContain('. Audit bundle verification receipts: 3 retained; hash cccccccccccc')
    expect(html).toContain('Recent retained verification receipts are redacted')
    expect(html).toContain('Passed · 2026-07-03T10:11:12.000Z')
    expect(html).toContain('signature valid')
    expect(html).toContain('receipt dddddddddddd')
    expect(html).toContain('path eeeeeeeeeeee')
    expect(html).not.toContain('/Users/alice/private')
  })

  it('locks approval timeout controls when organization policy owns them', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'behavior',
          managedPolicyStatus: {
            active: true,
            organizationName: 'Acme Corp',
            source: 'signed-mdm-preferences',
            lockedSettings: ['approvalTimeouts'],
            enforcedSettings: ['approvalTimeouts'],
            errors: []
          }
        })}
      />
    )

    expect(html).toContain('Approval timeout settings are managed by organization policy.')
    expect(html).toMatch(/Auto-deny approvals after a timeout/)
    expect(html).toMatch(/<input type="checkbox" disabled="" checked=""/)
    expect(html).toMatch(/class="approval-timeout-field-input" disabled="" value="60"/)
  })

  it('locks agentic service controls when organization policy owns them', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'providers',
          defaultProviderRailSelection: 'agentic-services',
          managedPolicyStatus: {
            active: true,
            organizationName: 'Acme Corp',
            source: 'signed-mdm-preferences',
            lockedSettings: ['agenticServices'],
            enforcedSettings: ['agenticServices'],
            errors: []
          }
        })}
      />
    )

    expect(html).toContain('Agentic service policy is managed by organization policy.')
    expect(html).toMatch(
      /<label class="settings-service-row"><span>Shell commands<\/span><select class="settings-select" disabled="">/
    )
    expect(html).toMatch(
      /<label class="settings-service-row"><span>Network access<\/span><select class="settings-select" disabled="">/
    )
  })

  it('locks Codex sandbox fallback when organization policy owns it', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'providers',
          defaultProviderRailSelection: 'codex',
          managedPolicyStatus: {
            active: true,
            organizationName: 'Acme Corp',
            source: 'signed-mdm-preferences',
            lockedSettings: ['codexSandboxFallback'],
            enforcedSettings: ['codexSandboxFallback'],
            errors: []
          }
        })}
      />
    )

    expect(html).toContain('Codex sandbox fallback is managed by organization policy.')
    expect(html).toMatch(
      /<label class="settings-service-row"><span>Codex sandbox fallback<\/span><select class="settings-select" disabled="">/
    )
  })

  it('locks TaskWraith MCP bridge enablement when organization policy owns it', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp',
          geminiMcpBridgeEnabled: true,
          managedPolicyStatus: {
            active: true,
            organizationName: 'Acme Corp',
            source: 'signed-mdm-preferences',
            lockedSettings: ['geminiMcpBridgeEnabled'],
            enforcedSettings: ['geminiMcpBridgeEnabled'],
            errors: []
          }
        })}
      />
    )

    expect(html).toContain('TaskWraith MCP bridge enablement is managed by organization policy.')
    expect(html).toMatch(/<input type="checkbox" disabled="" checked=""/)
    expect(html).toContain('Install / repair')
    expect(html).toContain('Test')
  })

  it('reflects taskWraithMcpBrokerEnabled independently of legacy geminiMcpBridgeEnabled and honors taskWraithMcpBrokerEnabled policy lock', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp',
          geminiMcpBridgeEnabled: false,
          taskWraithMcpBrokerEnabled: true,
          managedPolicyStatus: {
            active: true,
            organizationName: 'Acme Corp',
            source: 'signed-mdm-preferences',
            lockedSettings: ['taskWraithMcpBrokerEnabled'],
            enforcedSettings: ['taskWraithMcpBrokerEnabled'],
            errors: []
          }
        })}
      />
    )

    expect(html).toContain('TaskWraith MCP bridge enablement is managed by organization policy.')
    expect(html).toMatch(/<input type="checkbox" disabled="" checked=""/)
  })

  it('locks user MCP server mutation controls when organization policy owns the setting', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'mcp-servers',
          managedPolicyStatus: {
            active: true,
            organizationName: 'Acme Corp',
            source: 'signed-mdm-preferences',
            lockedSettings: ['userMcpServers'],
            enforcedSettings: [],
            errors: []
          },
          userMcpServers: [
            {
              id: 'server-docs',
              name: 'docs',
              enabled: true,
              transport: 'http',
              url: 'https://example.test/mcp'
            }
          ]
        })}
      />
    )

    expect(html).toContain('User MCP server editing is managed by organization policy.')
    expect(html).toContain('<span class="settings-editable-pill">Managed</span>')
    expect(html).toMatch(
      /<button type="button" class="segmented-control-action segmented-control-action--compact" disabled="">Import config<\/button>/
    )
    expect(html).toMatch(
      /<button type="button" class="segmented-control-action segmented-control-action--compact segmented-control-action--primary" disabled="">Add server<\/button>/
    )
    expect(html).toMatch(/<input type="checkbox" disabled="" checked=""/)
    expect(html).toMatch(/<button type="button" class="segmented-control-action segmented-control-action--compact" disabled="">Edit<\/button>/)
    expect(html).toMatch(
      /<button type="button" class="segmented-control-action segmented-control-action--compact segmented-control-action--danger" disabled="">Delete<\/button>/
    )
    expect(html).toContain('Copy audit JSON')
  })

})

describe('parseUserMcpServersImportJson', () => {
  it('imports Claude/Cursor-style stdio MCP server definitions', () => {
    const result = parseUserMcpServersImportJson(
      JSON.stringify({
        mcpServers: {
          filesystem: {
            command: 'npx',
            args: ['@modelcontextprotocol/server-filesystem', '/repo'],
            env: {
              PROJECT_ROOT: '/repo',
              'bad-key': 'dropped'
            }
          }
        }
      })
    )

    expect(result.error).toBeUndefined()
    expect(result.skipped).toBe(0)
    expect(result.servers).toHaveLength(1)
    expect(result.servers[0]).toMatchObject({
      name: 'filesystem',
      enabled: true,
      transport: 'stdio',
      command: 'npx',
      args: ['@modelcontextprotocol/server-filesystem', '/repo'],
      env: { PROJECT_ROOT: '/repo' }
    })
    expect(result.servers[0].env).not.toHaveProperty('bad-key')
  })

  it('imports remote MCP servers and de-duplicates names against existing records', () => {
    const result = parseUserMcpServersImportJson(
      JSON.stringify({
        mcpServers: {
          docs: {
            type: 'streamableHttp',
            url: 'https://example.test/mcp',
            http_headers: {
              Authorization: 'Bearer ${DOCS_TOKEN}',
              'bad header': 'dropped'
            },
            bearer_token_env_var: 'DOCS_TOKEN',
            disabled: true
          }
        }
      }),
      [
        {
          id: 'existing-docs',
          name: 'docs',
          enabled: true,
          transport: 'stdio',
          command: 'node'
        }
      ]
    )

    expect(result.error).toBeUndefined()
    expect(result.servers).toHaveLength(1)
    expect(result.servers[0]).toMatchObject({
      name: 'docs 2',
      enabled: false,
      transport: 'http',
      url: 'https://example.test/mcp',
      headers: {
        Authorization: 'Bearer ${DOCS_TOKEN}'
      },
      bearerTokenEnvVar: 'DOCS_TOKEN'
    })
    expect(result.servers[0].headers).not.toHaveProperty('bad header')
  })

  it('imports obvious env secrets as encrypted refs instead of plaintext fields', () => {
    const result = parseUserMcpServersImportJson(
      JSON.stringify({
        mcpServers: {
          filesystem: {
            command: 'npx',
            env: {
              API_BASE_URL: 'http://127.0.0.1:3000',
              API_TOKEN: 'secret-token'
            }
          }
        }
      })
    )

    expect(result.error).toBeUndefined()
    const server = result.servers[0]
    expect(server.env).toEqual({ API_BASE_URL: 'http://127.0.0.1:3000' })
    expect(server.secretRefs).toEqual({ env: ['API_TOKEN'] })
    expect(result.secretValuesByServerId[server.id]).toEqual({
      env: { API_TOKEN: 'secret-token' },
      headers: {}
    })
  })

  it('imports obvious remote header secrets as encrypted refs instead of plaintext headers', () => {
    const result = parseUserMcpServersImportJson(
      JSON.stringify({
        mcpServers: {
          docs: {
            type: 'http',
            url: 'https://example.test/mcp',
            headers: {
              Authorization: 'Bearer secret-token',
              'X-Region': 'eu'
            }
          }
        }
      })
    )

    expect(result.error).toBeUndefined()
    const server = result.servers[0]
    expect(server.headers).toEqual({ 'X-Region': 'eu' })
    expect(server.secretRefs).toEqual({ headers: ['Authorization'] })
    expect(result.secretValuesByServerId[server.id]).toEqual({
      env: {},
      headers: { Authorization: 'Bearer secret-token' }
    })
  })

  it('skips imported remote MCP servers with non-http URLs', () => {
    const result = parseUserMcpServersImportJson(
      JSON.stringify({
        mcpServers: {
          good: {
            type: 'http',
            url: 'https://example.test/mcp'
          },
          bad: {
            type: 'http',
            url: 'ftp://example.test/mcp'
          }
        }
      })
    )

    expect(result.error).toBeUndefined()
    expect(result.skipped).toBe(1)
    expect(result.servers).toHaveLength(1)
    expect(result.servers[0]).toMatchObject({
      name: 'good',
      transport: 'http',
      url: 'https://example.test/mcp'
    })
  })

  it('imports Codex-style TOML MCP server snippets', () => {
    const result = parseUserMcpServersImportJson(`
      [mcp_servers.filesystem]
      command = "npx"
      args = ["@modelcontextprotocol/server-filesystem", "/repo"]
      env = { PROJECT_ROOT = "/repo", "bad-key" = "dropped" }

      [mcp_servers."figma-remote"]
      url = "https://mcp.figma.com/mcp"
      bearer_token_env_var = "FIGMA_OAUTH_TOKEN"
      http_headers = { "X-Figma-Region" = "eu", Authorization = "Bearer \${FIGMA_OAUTH_TOKEN}" }
    `)

    expect(result.error).toBeUndefined()
    expect(result.skipped).toBe(0)
    expect(result.servers).toHaveLength(2)
    expect(result.servers[0]).toMatchObject({
      name: 'filesystem',
      enabled: true,
      transport: 'stdio',
      command: 'npx',
      args: ['@modelcontextprotocol/server-filesystem', '/repo'],
      env: { PROJECT_ROOT: '/repo' }
    })
    expect(result.servers[0].env).not.toHaveProperty('bad-key')
    expect(result.servers[1]).toMatchObject({
      name: 'figma-remote',
      enabled: true,
      transport: 'http',
      url: 'https://mcp.figma.com/mcp',
      headers: {
        'X-Figma-Region': 'eu',
        Authorization: 'Bearer ${FIGMA_OAUTH_TOKEN}'
      },
      bearerTokenEnvVar: 'FIGMA_OAUTH_TOKEN'
    })
  })

  it('reports an error when no supported MCP server entries are present', () => {
    const result = parseUserMcpServersImportJson(
      JSON.stringify({ mcpServers: { empty: { args: ['missing-command'] } } })
    )

    expect(result.servers).toEqual([])
    expect(result.skipped).toBe(1)
    expect(result.error).toContain('No supported MCP servers found')
  })
})

describe('runtime profile secret helpers', () => {
  it('builds runtime profiles with encrypted env refs without storing secret values', () => {
    const result = buildRuntimeProfileFromForm({
      id: '',
      name: 'Codex staging',
      provider: 'codex',
      scope: 'workspace',
      workspaceMode: 'local',
      binaryPath: '/opt/homebrew/bin/codex',
      envText: 'API_BASE_URL=https://staging.example.test',
      envSecretText: 'API_TOKEN=secret-token',
      approvalMode: 'default',
      networkPolicy: 'inherit',
      persistence: 'reusable'
    })

    expect(result.error).toBeUndefined()
    expect(result.profile).toMatchObject({
      name: 'Codex staging',
      provider: 'codex',
      binaryPath: '/opt/homebrew/bin/codex',
      env: { API_BASE_URL: 'https://staging.example.test' },
      secretRefs: { env: ['API_TOKEN'] }
    })
    expect(result.profile?.env).not.toHaveProperty('API_TOKEN')
    expect(result.secretValues).toEqual({ env: { API_TOKEN: 'secret-token' } })
  })

  it('preserves blank existing encrypted env refs and reports removed refs', () => {
    const existing = makeRuntimeProfile({
      secretRefs: { env: ['API_TOKEN', 'OLD_TOKEN'] }
    })
    const result = buildRuntimeProfileFromForm(
      {
        id: existing.id,
        name: existing.name,
        provider: existing.provider,
        scope: existing.scope,
        workspaceMode: existing.workspaceMode,
        binaryPath: '',
        envText: '',
        envSecretText: 'API_TOKEN=',
        approvalMode: 'default',
        networkPolicy: 'inherit',
        persistence: 'reusable'
      },
      existing
    )

    expect(result.error).toBeUndefined()
    expect(result.profile?.secretRefs).toEqual({ env: ['API_TOKEN'] })
    expect(result.secretValues).toEqual({ env: {} })
    expect(result.removedSecretRefs).toEqual(['OLD_TOKEN'])
  })

  it('renders runtime profile encrypted env refs without exposing values', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({
          activeTab: 'runtime-profiles',
          runtimeProfiles: [
            makeRuntimeProfile({
              env: { API_BASE_URL: 'https://staging.example.test' },
              secretRefs: { env: ['API_TOKEN'] }
            })
          ]
        })}
      />
    )

    expect(html).toContain('Runtime profiles')
    expect(html).toContain('Codex staging')
    expect(html).toContain('1 encrypted env var')
    expect(html).toContain('Encrypted env')
    expect(html).not.toContain('secret-token')
  })
})

describe('user MCP server name/audit helpers', () => {
  it('builds user MCP servers with encrypted env refs without storing secret values', () => {
    const result = buildUserMcpServerFromForm({
      name: 'filesystem',
      description: '',
      transport: 'stdio',
      command: 'npx',
      url: '',
      argsText: '@modelcontextprotocol/server-filesystem\n/repo',
      envText: 'API_BASE_URL=http://127.0.0.1:3000',
      envSecretText: 'API_TOKEN=secret-token',
      headersText: '',
      headerSecretText: '',
      bearerTokenEnvVar: '',
      enabled: true
    })

    expect(result.error).toBeUndefined()
    expect(result.server).toMatchObject({
      name: 'filesystem',
      transport: 'stdio',
      command: 'npx',
      env: { API_BASE_URL: 'http://127.0.0.1:3000' },
      secretRefs: { env: ['API_TOKEN'] }
    })
    expect(result.server?.env).not.toHaveProperty('API_TOKEN')
    expect(result.secretValues).toEqual({
      env: { API_TOKEN: 'secret-token' },
      headers: {}
    })
  })

  it('builds remote MCP servers with encrypted header refs without storing header secrets', () => {
    const result = buildUserMcpServerFromForm({
      name: 'docs',
      description: '',
      transport: 'http',
      command: '',
      url: 'https://example.test/mcp',
      argsText: '',
      envText: '',
      envSecretText: '',
      headersText: 'X-Region=eu',
      headerSecretText: 'Authorization=Bearer secret-token',
      bearerTokenEnvVar: '',
      enabled: true
    })

    expect(result.error).toBeUndefined()
    expect(result.server).toMatchObject({
      name: 'docs',
      transport: 'http',
      url: 'https://example.test/mcp',
      headers: { 'X-Region': 'eu' },
      secretRefs: { headers: ['Authorization'] }
    })
    expect(result.server?.headers).not.toHaveProperty('Authorization')
    expect(result.secretValues).toEqual({
      env: {},
      headers: { Authorization: 'Bearer secret-token' }
    })
  })

  it('rejects secret refs that also appear in plaintext MCP fields', () => {
    const result = buildUserMcpServerFromForm({
      name: 'filesystem',
      description: '',
      transport: 'stdio',
      command: 'npx',
      url: '',
      argsText: '',
      envText: 'API_TOKEN=plain',
      envSecretText: 'API_TOKEN=secret',
      headersText: '',
      headerSecretText: '',
      bearerTokenEnvVar: '',
      enabled: true
    })

    expect(result.error).toContain('API_TOKEN is listed as both')
    expect(result.server).toBeUndefined()
  })

  it('preserves existing encrypted refs when edited with blank secret values', () => {
    const existing: UserMcpServerConfig = {
      id: 'docs',
      name: 'docs',
      enabled: true,
      transport: 'http',
      url: 'https://example.test/mcp',
      secretRefs: { headers: ['Authorization'] }
    }
    const result = buildUserMcpServerFromForm(
      {
        name: 'docs',
        description: '',
        transport: 'http',
        command: '',
        url: 'https://example.test/mcp',
        argsText: '',
        envText: '',
        envSecretText: '',
        headersText: '',
        headerSecretText: 'Authorization=',
        bearerTokenEnvVar: '',
        enabled: true
      },
      existing
    )

    expect(result.error).toBeUndefined()
    expect(result.server?.secretRefs).toEqual({ headers: ['Authorization'] })
    expect(result.secretValues).toEqual({ env: {}, headers: {} })
  })

  it('labels user MCP server launch readiness', () => {
    expect(
      userMcpServerStatusLabel({
        enabled: true,
        transport: 'stdio',
        command: 'npx'
      })
    ).toBe('enabled')
    expect(
      userMcpServerStatusLabel({
        enabled: false,
        transport: 'http',
        url: 'https://example.test/mcp'
      })
    ).toBe('disabled')
    expect(
      userMcpServerStatusLabel({
        enabled: true,
        transport: 'stdio'
      })
    ).toBe('needs command')
    expect(
      userMcpServerStatusLabel({
        enabled: true,
        transport: 'sse'
      })
    ).toBe('needs URL')
    expect(
      userMcpServerStatusLabel({
        enabled: true,
        transport: 'http',
        url: 'ftp://example.test/mcp'
      })
    ).toBe('needs valid URL')
  })

  it('audits per-server readiness with provider compatibility and blockers', () => {
    expect(
      userMcpServerReadiness({
        id: 'filesystem',
        name: 'filesystem',
        enabled: true,
        transport: 'stdio',
        command: 'npx'
      })
    ).toMatchObject({
      state: 'ready',
      label: 'Ready for Codex + Claude',
      providers: ['Codex', 'Claude'],
      blockers: []
    })
    expect(
      userMcpServerReadiness({
        id: 'bad-remote',
        name: 'bad remote',
        enabled: true,
        transport: 'http',
        url: 'ftp://example.test/mcp'
      })
    ).toMatchObject({
      state: 'blocked',
      label: 'Needs attention',
      providers: [],
      blockers: ['URL must use http:// or https://']
    })
    expect(
      userMcpServerReadiness({
        id: 'legacy',
        name: 'legacy',
        enabled: false,
        transport: 'sse',
        url: 'https://example.test/sse'
      })
    ).toMatchObject({
      state: 'disabled',
      label: 'Disabled',
      providers: [],
      blockers: ['Enable this server before it attaches to provider launches'],
      notes: ['SSE attaches to Claude only']
    })
  })

  it('labels per-server provider export compatibility', () => {
    expect(
      userMcpServerProviderExportLabels({
        id: 'filesystem',
        name: 'filesystem',
        enabled: true,
        transport: 'stdio',
        command: 'npx'
      })
    ).toEqual(['Codex TOML', 'Claude JSON', 'Cursor mcp.json'])
    expect(
      userMcpServerProviderExportLabels({
        id: 'legacy',
        name: 'legacy',
        enabled: true,
        transport: 'sse',
        url: 'https://example.test/sse'
      })
    ).toEqual(['Claude JSON'])
    expect(
      userMcpServerProviderExportLabels({
        id: 'disabled',
        name: 'disabled',
        enabled: false,
        transport: 'http',
        url: 'https://example.test/mcp'
      })
    ).toEqual([])
    expect(
      userMcpServerProviderExportLabels({
        id: 'bad-remote',
        name: 'bad remote',
        enabled: true,
        transport: 'http',
        url: 'ftp://example.test/mcp'
      })
    ).toEqual([])
  })

  it('matches user MCP server searches against safe management fields', () => {
    const server = {
      id: 'server-docs',
      name: 'Docs Search',
      description: 'Project reference docs',
      enabled: true,
      transport: 'http' as const,
      url: 'https://example.test/mcp',
      headers: {
        Authorization: 'Bearer ${DOCS_TOKEN}'
      },
      bearerTokenEnvVar: 'DOCS_TOKEN'
    }
    const bearerOnlyServer = {
      ...server,
      headers: undefined,
      bearerTokenEnvVar: 'DOCS_TOKEN'
    }

    expect(userMcpServerMatchesQuery(server, 'docs search')).toBe(true)
    expect(userMcpServerMatchesQuery(server, 'http')).toBe(true)
    expect(userMcpServerMatchesQuery(server, 'example.test')).toBe(true)
    expect(userMcpServerMatchesQuery(server, 'authorization')).toBe(true)
    expect(userMcpServerMatchesQuery(bearerOnlyServer, 'authorization')).toBe(true)
    expect(userMcpServerMatchesQuery(server, 'DOCS_TOKEN')).toBe(true)
    expect(userMcpServerMatchesQuery(server, 'claude json')).toBe(true)
    expect(userMcpServerMatchesQuery(bearerOnlyServer, 'Bearer')).toBe(false)
    expect(userMcpServerMatchesQuery(server, 'Bearer')).toBe(false)
    expect(userMcpServerMatchesQuery(server, 'filesystem')).toBe(false)
  })

  it('detects manual name conflicts case-insensitively while allowing the edited server', () => {
    const servers = [
      {
        id: 'server-docs',
        name: 'Docs',
        enabled: true,
        transport: 'http' as const,
        url: 'https://example.test/mcp'
      }
    ]

    expect(hasUserMcpServerNameConflict(servers, ' docs ')).toBe(true)
    expect(hasUserMcpServerNameConflict(servers, 'docs', 'server-docs')).toBe(false)
    expect(hasUserMcpServerNameConflict(servers, 'filesystem')).toBe(false)
  })

  it('keeps all entries in copy-all audit JSON when legacy duplicate names exist', () => {
    const audit = JSON.parse(
      formatUserMcpServersAuditJson([
        {
          id: 'server-docs-a',
          name: 'docs',
          enabled: true,
          transport: 'stdio',
          command: 'node'
        },
        {
          id: 'server-docs-b',
          name: 'docs',
          enabled: true,
          transport: 'http',
          url: 'https://example.test/mcp'
        }
      ])
    )

    expect(Object.keys(audit.mcpServers)).toEqual(['docs', 'docs 2'])
    expect(audit.mcpServers.docs.command).toBe('node')
    expect(audit.mcpServers['docs 2'].url).toBe('https://example.test/mcp')
    expect(audit.taskwraith.servers).toHaveLength(2)
  })

  it('skips invalid remote URLs from provider config exports', () => {
    const servers: UserMcpServerConfig[] = [
      {
        id: 'bad-remote',
        name: 'bad remote',
        enabled: true,
        transport: 'http',
        url: 'ftp://example.test/mcp'
      },
      {
        id: 'docs',
        name: 'docs',
        enabled: true,
        transport: 'http',
        url: 'https://example.test/mcp'
      }
    ]

    expect(formatUserMcpServersClaudeJson(servers)).toContain('"user_docs"')
    expect(formatUserMcpServersClaudeJson(servers)).not.toContain('bad_remote')
    expect(formatUserMcpServersCursorJson(servers)).toContain('"user_docs"')
    expect(formatUserMcpServersCursorJson(servers)).not.toContain('bad_remote')
    expect(formatUserMcpServersCodexToml(servers)).toContain('[mcp_servers.user_docs]')
    expect(formatUserMcpServersCodexToml(servers)).not.toContain('bad_remote')
  })

  it('formats enabled Codex-compatible servers as TOML and skips disabled or SSE entries', () => {
    const toml = formatUserMcpServersCodexToml([
      {
        id: 'filesystem',
        name: 'filesystem',
        enabled: true,
        transport: 'stdio',
        command: 'npx',
        args: ['@modelcontextprotocol/server-filesystem', '/repo'],
        env: { PROJECT_ROOT: '/repo' }
      },
      {
        id: 'docs',
        name: 'docs remote',
        enabled: true,
        transport: 'http',
        url: 'https://example.test/mcp',
        headers: {
          Authorization: 'Bearer ${DOCS_TOKEN}',
          'X-Region': 'eu'
        },
        bearerTokenEnvVar: 'DOCS_TOKEN'
      },
      {
        id: 'legacy',
        name: 'legacy',
        enabled: true,
        transport: 'sse',
        url: 'https://example.test/sse'
      },
      {
        id: 'disabled',
        name: 'disabled',
        enabled: false,
        transport: 'stdio',
        command: 'node'
      }
    ])

    expect(toml).toContain('[mcp_servers.user_filesystem]')
    expect(toml).toContain('command = "npx"')
    expect(toml).toContain('args = ["@modelcontextprotocol/server-filesystem", "/repo"]')
    expect(toml).toContain('env = { PROJECT_ROOT = "/repo" }')
    expect(toml).toContain('[mcp_servers.user_docs_remote]')
    expect(toml).toContain('url = "https://example.test/mcp"')
    expect(toml).toContain('bearer_token_env_var = "DOCS_TOKEN"')
    expect(toml).toContain(
      'http_headers = { Authorization = "Bearer ${DOCS_TOKEN}", X-Region = "eu" }'
    )
    expect(toml).not.toContain('legacy')
    expect(toml).not.toContain('disabled')
  })

  it('formats enabled Claude-compatible servers as provider JSON including SSE', () => {
    const json = JSON.parse(
      formatUserMcpServersClaudeJson([
        {
          id: 'filesystem',
          name: 'filesystem',
          enabled: true,
          transport: 'stdio',
          command: 'npx',
          args: ['@modelcontextprotocol/server-filesystem', '/repo'],
          env: { PROJECT_ROOT: '/repo' }
        },
        {
          id: 'docs',
          name: 'docs',
          enabled: true,
          transport: 'http',
          url: 'https://example.test/mcp',
          headers: {
            Authorization: 'Bearer ${DOCS_TOKEN}'
          },
          bearerTokenEnvVar: 'DOCS_TOKEN'
        },
        {
          id: 'legacy',
          name: 'legacy',
          enabled: true,
          transport: 'sse',
          url: 'https://example.test/sse'
        },
        {
          id: 'disabled',
          name: 'disabled',
          enabled: false,
          transport: 'stdio',
          command: 'node'
        }
      ])
    )

    expect(json).toEqual({
      mcpServers: {
        user_filesystem: {
          type: 'stdio',
          command: 'npx',
          args: ['@modelcontextprotocol/server-filesystem', '/repo'],
          env: { PROJECT_ROOT: '/repo' }
        },
        user_docs: {
          type: 'http',
          url: 'https://example.test/mcp',
          headers: {
            Authorization: 'Bearer ${DOCS_TOKEN}'
          }
        },
        user_legacy: {
          type: 'sse',
          url: 'https://example.test/sse'
        }
      }
    })
  })

  it('derives Claude and Cursor Authorization headers from bearer token env vars', () => {
    const servers: UserMcpServerConfig[] = [
      {
        id: 'docs',
        name: 'docs',
        enabled: true,
        transport: 'http',
        url: 'https://example.test/mcp',
        bearerTokenEnvVar: 'DOCS_TOKEN'
      }
    ]

    expect(JSON.parse(formatUserMcpServersClaudeJson(servers))).toEqual({
      mcpServers: {
        user_docs: {
          type: 'http',
          url: 'https://example.test/mcp',
          headers: {
            Authorization: 'Bearer ${DOCS_TOKEN}'
          }
        }
      }
    })
    expect(JSON.parse(formatUserMcpServersCursorJson(servers))).toEqual({
      mcpServers: {
        user_docs: {
          url: 'https://example.test/mcp',
          headers: {
            Authorization: 'Bearer ${DOCS_TOKEN}'
          }
        }
      }
    })
    expect(formatUserMcpServersClaudeJson(servers, { redactValues: true })).toContain(
      '"Authorization": "[stored in TaskWraith settings]"'
    )
  })

  it('redacts values in Claude JSON preview mode', () => {
    const json = formatUserMcpServersClaudeJson(
      [
        {
          id: 'filesystem',
          name: 'filesystem',
          enabled: true,
          transport: 'stdio',
          command: 'npx',
          env: { PROJECT_ROOT: '/repo' }
        }
      ],
      { redactValues: true }
    )

    expect(json).toContain('"PROJECT_ROOT": "[stored in TaskWraith settings]"')
    expect(json).not.toContain('/repo')
  })

  it('formats enabled Cursor-compatible servers as mcp.json and skips SSE', () => {
    const json = JSON.parse(
      formatUserMcpServersCursorJson([
        {
          id: 'filesystem',
          name: 'filesystem',
          enabled: true,
          transport: 'stdio',
          command: 'npx',
          args: ['@modelcontextprotocol/server-filesystem', '/repo'],
          env: { PROJECT_ROOT: '/repo' }
        },
        {
          id: 'docs',
          name: 'docs',
          enabled: true,
          transport: 'http',
          url: 'https://example.test/mcp',
          headers: {
            Authorization: 'Bearer ${DOCS_TOKEN}'
          },
          bearerTokenEnvVar: 'DOCS_TOKEN'
        },
        {
          id: 'legacy',
          name: 'legacy',
          enabled: true,
          transport: 'sse',
          url: 'https://example.test/sse'
        }
      ])
    )

    expect(json).toEqual({
      mcpServers: {
        user_filesystem: {
          command: 'npx',
          args: ['@modelcontextprotocol/server-filesystem', '/repo'],
          env: { PROJECT_ROOT: '/repo' }
        },
        user_docs: {
          url: 'https://example.test/mcp',
          headers: {
            Authorization: 'Bearer ${DOCS_TOKEN}'
          }
        }
      }
    })
    expect(json.mcpServers).not.toHaveProperty('legacy')
  })

  it('deduplicates provider export keys using runtime-style safe names', () => {
    const json = JSON.parse(
      formatUserMcpServersCursorJson([
        {
          id: 'a',
          name: 'Docs Search',
          enabled: true,
          transport: 'stdio',
          command: 'node'
        },
        {
          id: 'b',
          name: 'Docs Search',
          enabled: true,
          transport: 'http',
          url: 'https://example.test/mcp'
        }
      ])
    )

    expect(Object.keys(json.mcpServers)).toEqual(['user_docs_search', 'user_docs_search_2'])
  })

  it('keeps per-server provider snippets aligned with duplicate full-export names', () => {
    const servers: UserMcpServerConfig[] = [
      {
        id: 'server-docs-a',
        name: 'Docs Search',
        enabled: true,
        transport: 'stdio',
        command: 'node'
      },
      {
        id: 'server-docs-b',
        name: 'Docs Search',
        enabled: true,
        transport: 'http',
        url: 'https://example.test/mcp'
      }
    ]

    expect(formatUserMcpServersCursorJson(servers)).toContain('"user_docs_search_2"')
    expect(formatUserMcpServerClaudeJsonSnippet(servers, servers[1])).toContain(
      '"user_docs_search_2"'
    )
    expect(formatUserMcpServerCursorJsonSnippet(servers, servers[1])).toContain(
      '"user_docs_search_2"'
    )
    expect(formatUserMcpServerCodexTomlSnippet(servers, servers[1])).toContain(
      '[mcp_servers.user_docs_search_2]'
    )
  })

  it('supports redacted previews and unredacted per-server copy snippets', () => {
    const servers: UserMcpServerConfig[] = [
      {
        id: 'server-docs',
        name: 'Docs',
        enabled: true,
        transport: 'http',
        url: 'https://example.test/mcp',
        headers: {
          Authorization: 'Bearer ${DOCS_TOKEN}'
        },
        bearerTokenEnvVar: 'DOCS_TOKEN'
      }
    ]

    expect(
      formatUserMcpServerClaudeJsonSnippet(servers, servers[0], { redactValues: true })
    ).toContain('"Authorization": "[stored in TaskWraith settings]"')
    expect(formatUserMcpServerClaudeJsonSnippet(servers, servers[0])).toContain(
      '"Authorization": "Bearer ${DOCS_TOKEN}"'
    )
    expect(
      formatUserMcpServerCursorJsonSnippet(servers, servers[0], { redactValues: true })
    ).toContain('"Authorization": "[stored in TaskWraith settings]"')
    expect(formatUserMcpServerCursorJsonSnippet(servers, servers[0])).toContain(
      '"Authorization": "Bearer ${DOCS_TOKEN}"'
    )
    expect(
      formatUserMcpServerCodexTomlSnippet(servers, servers[0], { redactValues: true })
    ).toContain('Authorization = "[stored in TaskWraith settings]"')
    expect(formatUserMcpServerCodexTomlSnippet(servers, servers[0])).toContain(
      'Authorization = "Bearer ${DOCS_TOKEN}"'
    )
  })

  it('redacts values in Cursor JSON preview mode', () => {
    const json = formatUserMcpServersCursorJson(
      [
        {
          id: 'docs',
          name: 'docs',
          enabled: true,
          transport: 'http',
          url: 'https://example.test/mcp',
          headers: {
            Authorization: 'Bearer ${DOCS_TOKEN}'
          }
        }
      ],
      { redactValues: true }
    )

    expect(json).toContain('"Authorization": "[stored in TaskWraith settings]"')
    expect(json).not.toContain('Bearer ${DOCS_TOKEN}')
  })

  it('redacts values in Codex TOML preview mode', () => {
    const toml = formatUserMcpServersCodexToml(
      [
        {
          id: 'docs',
          name: 'docs',
          enabled: true,
          transport: 'http',
          url: 'https://example.test/mcp',
          headers: {
            Authorization: 'Bearer ${DOCS_TOKEN}'
          }
        }
      ],
      { redactValues: true }
    )

    expect(toml).toContain('Authorization = "[stored in TaskWraith settings]"')
    expect(toml).not.toContain('Bearer ${DOCS_TOKEN}')
  })
  it('renders the keep-awake toggle on General and binds it to the setting', () => {
    // Same reason the transcript-text-size slice above gives: every other
    // assertion about this control reads SettingsPanel.tsx as a STRING, so the
    // whole <label> can sit behind a never-true condition and stay green while
    // rendering for nobody. This is the only assertion that it REACHES the
    // General tab.
    const on = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'behavior', keepAwakeWhileWorking: true })} />
    )
    expect(on).toContain('Keep this Mac awake while agents are working')
    expect(on).toContain('type="checkbox" checked=""')

    // The BINDING, not merely the presence of a checkbox: an explicit false
    // must render unchecked.
    const off = renderToStaticMarkup(
      <SettingsPanel
        {...makeSettingsProps({ activeTab: 'behavior', keepAwakeWhileWorking: false })}
      />
    )
    expect(off).toContain('Keep this Mac awake while agents are working')
    const offRow = off.slice(0, off.indexOf('Keep this Mac awake while agents are working'))
    expect(offRow.slice(-220)).not.toContain('checked=""')

    // Absent means ON, matching `defaultSettings` — a settings file written
    // before this shipped must not read as an opt-out.
    const absent = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'behavior' })} />
    )
    const absentRow = absent.slice(
      0,
      absent.indexOf('Keep this Mac awake while agents are working')
    )
    expect(absentRow.slice(-220)).toContain('checked=""')

    // It is a GENERAL control: it must not leak onto Appearance.
    const appearance = renderToStaticMarkup(
      <SettingsPanel {...makeSettingsProps({ activeTab: 'appearance', keepAwakeWhileWorking: true })} />
    )
    expect(appearance).not.toContain('Keep this Mac awake while agents are working')
  })
})
