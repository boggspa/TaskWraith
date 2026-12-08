import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PromptCacheSettingsSection } from './PromptCacheSettingsSection'

describe('PromptCacheSettingsSection (SSR)', () => {
  it('renders prompt caching section chrome', () => {
    const html = renderToStaticMarkup(<PromptCacheSettingsSection />)
    expect(html).toContain('Prompt caching')
    expect(html).toContain('prompt-cache-table-section')
    expect(html).toContain('Claude')
    expect(html).toContain('Codex')
    expect(html).not.toContain('Gemini')
  })

  it('drops its own title, group chrome and duplicate column strip when embedded in a row', () => {
    const html = renderToStaticMarkup(<PromptCacheSettingsSection embedded />)
    expect(html).toContain('prompt-cache-settings-embedded')
    expect(html).not.toContain('settings-group')
    expect(html).not.toContain('<h4')
    expect(html).not.toContain('model-usage-table-header')
    // The table's own column heads and every control stay.
    expect(html).toContain('<th scope="col">Transport / tier</th>')
    expect(html).toContain('Enable prompt cache policy')
    expect(html).toContain('>Refresh<')
  })
})