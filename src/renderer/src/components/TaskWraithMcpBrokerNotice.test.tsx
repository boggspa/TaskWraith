import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TaskWraithMcpBrokerNotice } from './TaskWraithMcpBrokerNotice'

describe('TaskWraithMcpBrokerNotice', () => {
  it('renders the Claude tools notice copy with a direct setting action and dismiss button', () => {
    const onOpenSetting = vi.fn()
    const onDismiss = vi.fn()
    const html = renderToStaticMarkup(
      <TaskWraithMcpBrokerNotice onOpenSetting={onOpenSetting} onDismiss={onDismiss} />
    )

    expect(html).toContain('TaskWraith tools are now on for Claude')
    expect(html).toContain('Open MCP setting')
    expect(html).toContain('Dismiss')
    expect(html).toContain('without configuring Gemini CLI')
  })
})
