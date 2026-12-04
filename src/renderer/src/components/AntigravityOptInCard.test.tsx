import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AntigravityOptInCard } from './AntigravityOptInCard'

describe('AntigravityOptInCard', () => {
  it('offers official CLI sign-in and upgrade immediately', () => {
    const html = renderToStaticMarkup(
      <AntigravityOptInCard
        cliAvailable
        onChange={() => {}}
        onOpenLogin={() => {}}
        onOpenUpgrade={() => {}}
        upgradeState="opened"
      />
    )

    expect(html).toContain('Official CLI installed')
    expect(html).toContain('<code>agy</code>')
    expect(html).toContain('Open Terminal to sign in')
    expect(html).toContain('Upgrade CLI…')
    expect(html).toContain('Upgrade terminal opened')
    expect(html).not.toContain('Disable AntiGravity')
    expect(html).not.toContain('Accept risk and enable')
  })

  it('keeps Gemini API disclosure separate and explicit inside the card', () => {
    const html = renderToStaticMarkup(
      <AntigravityOptInCard onChange={() => {}} />
    )

    expect(html).toContain('Gemini API (BYO key; separate billing)')
    expect(html).toContain('I understand the separate Gemini API billing')
    expect(html).toContain('type="password"')
    expect(html).not.toContain('apiKey')
  })

  it('defaults to the official CLI transport from a fresh profile', () => {
    const html = renderToStaticMarkup(
      <AntigravityOptInCard onChange={() => {}} />
    )

    expect(html).toContain('Transport')
    expect(html).toContain('Use the official ACP transport')
    expect(html).toContain('Uses the official agy CLI')
    // The existing format stays: the agy handoff is still offered untouched.
    expect(html).toContain('<code>agy</code>')
    expect(html).toContain('Open Terminal to sign in')
    const input = html.match(/<input[^>]*data-testid="antigravity-use-acp"[^>]*>/)?.[0]
    expect(input).toBeDefined()
    expect(input).not.toContain('checked')
  })

  it('reflects an ACP preference that runs the connected binary lane', () => {
    const html = renderToStaticMarkup(
      <AntigravityOptInCard
        cliAvailable
        antigravityUseAcp
        onChange={() => {}}
      />
    )

    const input = html.match(/<input[^>]*data-testid="antigravity-use-acp"[^>]*>/)?.[0]
    expect(input).toBeDefined()
    expect(input).toContain('checked')
    expect(html).toContain('Uses the Google-published ACP binary')
    expect(html).toContain('pins its hash')
    expect(html).toContain('checks it before launch')
    expect(html).not.toContain('risk acceptance')
    expect(html).not.toContain('not connected yet')
    expect(html).toContain('Official CLI installed')
  })

  it('presents the API-key lane as normal BYO-key setup without AGY risk framing', () => {
    const html = renderToStaticMarkup(
      <AntigravityOptInCard onChange={() => {}} />
    )
    const apiSection = html.match(
      /<section class="settings-antigravity-gemini-api-section"[\s\S]*?<\/section>/
    )?.[0]

    expect(apiSection).toBeDefined()
    expect(apiSection).toContain('BYO key; separate billing')
    expect(apiSection).not.toContain('Accept risk and enable')
    expect(apiSection).not.toContain('ban-risk')
    expect(apiSection).not.toContain('suspend or terminate')
    expect(apiSection).toContain('I understand the separate Gemini API billing')
  })
})
