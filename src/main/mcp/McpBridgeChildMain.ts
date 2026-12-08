import { app } from 'electron'
import { instanceResourceIdentity } from '../devAppName'
import { shouldSuppressMacAppPresentation } from '../HelperProcessPresentation'
import { setMacAppPresentation } from '../MacAppPresentation'
import { createTaskWraithMcpToolDefinitions } from '../McpToolCatalog'
import {
  applyMcpBridgeProfileArgvToEnv,
  brokerRequest,
  mcpToolCallResponseFromBrokerResult,
  startGeminiMcpBridgeProcess,
  type GeminiMcpBridgeProcessDeps
} from './McpBridgeRuntime'

/**
 * Entry for the stdio MCP bridge child (`<TaskWraith> --taskwraith-gemini-mcp-bridge …`).
 *
 * Every tool-capable provider run spawns this child; Claude starts it with
 * `alwaysLoad: true`, so `initialize` + `tools/list` sit on the first-word
 * critical path, and the child lives for the whole run. It used to reach its
 * bridge loop through `bootstrap -> import('./index')`, evaluating the entire
 * desktop main graph (store, providers, IPC, timers) only to answer two local
 * JSON-RPC calls and relay `tools/call` to the broker socket. bootstrap.ts now
 * routes the child here instead, so it loads only the bridge runtime and the
 * tool catalogue.
 *
 * The launch is unchanged: same binary, argv, env, broker socket, token and
 * tool catalogue, and still its own process. The dependencies below are
 * exactly what index.ts's `startGeminiMcpBridgeProcess` passed; plugin bundle
 * annotations never applied in the child because the plugin manager only
 * starts in the primary desktop process.
 */
export function createMcpBridgeChildDeps(
  overrides: Partial<GeminiMcpBridgeProcessDeps> = {}
): GeminiMcpBridgeProcessDeps {
  return {
    getDefaultSocketPath: () => instanceResourceIdentity.geminiMcpSocketPath,
    getAppVersion: () => app.getVersion(),
    getMcpToolDefinitions: () => createTaskWraithMcpToolDefinitions(),
    brokerRequest,
    mcpToolCallResponseFromBrokerResult,
    argv: process.argv,
    env: process.env,
    stdin: process.stdin,
    stdout: process.stdout,
    exit: (code?: number) => process.exit(code),
    cwd: () => process.cwd(),
    pid: () => process.pid,
    ...overrides
  }
}

/**
 * A closed parent pipe must not become Electron's fatal JavaScript-error
 * dialog. index.ts installs the same EPIPE guards at module load; the child no
 * longer evaluates index.ts, so it installs them itself.
 */
export function installBridgeChildPipeGuards(
  streams: { stdout: NodeJS.WritableStream; stderr: NodeJS.WritableStream } = {
    stdout: process.stdout,
    stderr: process.stderr
  }
): void {
  for (const stream of [streams.stderr, streams.stdout]) {
    stream.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EPIPE') return
      throw error
    })
  }
}

export function startMcpBridgeChildProcess(): void {
  if (shouldSuppressMacAppPresentation(process.argv, process.env)) {
    setMacAppPresentation(app, false)
  }
  installBridgeChildPipeGuards()
  // Profile/safety flags travel atomically in argv. Translate them once into the
  // environment consumed by tools/list and tools/call before the bridge starts.
  applyMcpBridgeProfileArgvToEnv(process.argv, process.env)
  startGeminiMcpBridgeProcess(createMcpBridgeChildDeps())
}
