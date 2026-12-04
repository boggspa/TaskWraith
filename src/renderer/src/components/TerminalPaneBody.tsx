import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

const TUI_TERMINAL_THEME = {
  background: '#05080d',
  foreground: '#d8e6ff',
  cursor: '#d8e6ff',
  cursorAccent: '#05080d',
  selectionBackground: 'rgba(90, 140, 255, 0.25)',
  selectionForeground: '#ffffff',
  black: '#141414',
  red: '#D45B62',
  green: '#55B985',
  yellow: '#D49A47',
  blue: '#5a8cff',
  magenta: '#986781',
  cyan: '#41c7e5',
  white: '#d8e6ff',
  brightBlack: '#3a3a3a',
  brightRed: '#e54d4d',
  brightGreen: '#4cc38a',
  brightYellow: '#f5a623',
  brightBlue: '#7aaaff',
  brightMagenta: '#b07a9a',
  brightCyan: '#6fd6f0',
  brightWhite: '#ffffff'
}

export default function TerminalPaneBody({ sessionId }: { sessionId: string }) {
  const terminalRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = terminalRef.current
    if (!host) return
    let disposed = false

    const terminal = new Terminal({
      cursorBlink: true,
      fontFamily: 'var(--font-mono)',
      fontSize: 14,
      theme: TUI_TERMINAL_THEME
    })

    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.open(host)
    fitAddon.fit()

    window.api.terminal
      .getScrollback(sessionId)
      .then((data) => {
        if (!disposed && data) terminal.write(data)
      })
      .catch(() => {})

    const disposableData = terminal.onData((data) => {
      window.api.terminal.write(sessionId, data)
    })

    const unsubscribeData = window.api.terminal.onData((eventSessionId, data) => {
      if (eventSessionId === sessionId) terminal.write(data)
    })

    const handleResize = (): void => {
      fitAddon.fit()
      window.api.terminal.resize(sessionId, terminal.cols, terminal.rows)
    }
    window.addEventListener('resize', handleResize)

    let pendingFrame: number | null = null
    const hostObserver = new ResizeObserver(() => {
      if (pendingFrame !== null) return
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = null
        if (!disposed) handleResize()
      })
    })
    hostObserver.observe(host)

    return () => {
      disposed = true
      window.api.terminal.detach(sessionId).catch(() => {})
      unsubscribeData()
      disposableData.dispose()
      terminal.dispose()
      window.removeEventListener('resize', handleResize)
      hostObserver.disconnect()
      if (pendingFrame !== null) cancelAnimationFrame(pendingFrame)
    }
  }, [sessionId])

  return <div ref={terminalRef} className="terminal-panel-body" />
}
