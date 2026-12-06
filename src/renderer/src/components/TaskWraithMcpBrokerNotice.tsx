interface TaskWraithMcpBrokerNoticeProps {
  onOpenSetting: () => void
  onDismiss: () => void
}

export function TaskWraithMcpBrokerNotice({
  onOpenSetting,
  onDismiss
}: TaskWraithMcpBrokerNoticeProps) {
  return (
    <section
      className="audit-run-card taskwraith-mcp-broker-notice"
      role="status"
      aria-live="polite"
      aria-label="TaskWraith tools enabled notice"
    >
      <div className="audit-run-card-main">
        <header className="audit-run-card-header">
          <div>
            <span className="audit-run-kicker">TaskWraith MCP Broker</span>
            <h2>TaskWraith tools are now on for Claude</h2>
          </div>
        </header>
        <p className="taskwraith-mcp-broker-notice-body">
          The bundled TaskWraith MCP broker is now enabled by default so Claude can read files and
          run governed workspace tools without configuring Gemini CLI.
        </p>
      </div>
      <div className="taskwraith-mcp-broker-notice-actions">
        <button type="button" className="taskwraith-mcp-broker-notice-link" onClick={onOpenSetting}>
          Open MCP setting
        </button>
        <button
          type="button"
          className="audit-run-dismiss"
          onClick={onDismiss}
          title="Dismiss this notice"
          aria-label="Dismiss TaskWraith tools notice"
        >
          Dismiss
        </button>
      </div>
    </section>
  )
}
