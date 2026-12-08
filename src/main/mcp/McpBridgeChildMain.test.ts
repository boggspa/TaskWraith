import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '9.9.9-test' } }))
vi.mock('../devAppName', () => ({
  instanceResourceIdentity: { geminiMcpSocketPath: '/tmp/tw-test/taskwraith-gemini-mcp.sock' }
}))

import { createTaskWraithMcpToolDefinitions } from '../McpToolCatalog'
import { createMcpBridgeChildDeps, installBridgeChildPipeGuards } from './McpBridgeChildMain'
import { brokerRequest, mcpToolCallResponseFromBrokerResult } from './McpBridgeRuntime'

describe('createMcpBridgeChildDeps', () => {
  // These are exactly the dependencies index.ts's startGeminiMcpBridgeProcess
  // passed when the child still evaluated the full main graph.
  it('wires the same socket path, version, catalogue and broker functions as index.ts', () => {
    const deps = createMcpBridgeChildDeps()
    expect(deps.getDefaultSocketPath()).toBe('/tmp/tw-test/taskwraith-gemini-mcp.sock')
    expect(deps.getAppVersion()).toBe('9.9.9-test')
    expect(deps.getMcpToolDefinitions()).toEqual(createTaskWraithMcpToolDefinitions())
    expect(deps.brokerRequest).toBe(brokerRequest)
    expect(deps.mcpToolCallResponseFromBrokerResult).toBe(mcpToolCallResponseFromBrokerResult)
    expect(deps.argv).toBe(process.argv)
    expect(deps.env).toBe(process.env)
    expect(deps.stdin).toBe(process.stdin)
    expect(deps.stdout).toBe(process.stdout)
    expect(deps.pid?.()).toBe(process.pid)
    expect(deps.cwd?.()).toBe(process.cwd())
  })

  it('accepts overrides for tests', () => {
    const exit = vi.fn()
    const deps = createMcpBridgeChildDeps({ exit, argv: ['x'] })
    expect(deps.exit).toBe(exit)
    expect(deps.argv).toEqual(['x'])
  })
})

describe('installBridgeChildPipeGuards', () => {
  it('swallows EPIPE on stdout and stderr and rethrows anything else', () => {
    const stdout = new EventEmitter() as unknown as NodeJS.WritableStream
    const stderr = new EventEmitter() as unknown as NodeJS.WritableStream
    installBridgeChildPipeGuards({ stdout, stderr })

    const epipe = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })
    expect(() => stdout.emit('error', epipe)).not.toThrow()
    expect(() => stderr.emit('error', epipe)).not.toThrow()

    const other = Object.assign(new Error('write EIO'), { code: 'EIO' })
    expect(() => stdout.emit('error', other)).toThrow('write EIO')
    expect(() => stderr.emit('error', other)).toThrow('write EIO')
  })
})
