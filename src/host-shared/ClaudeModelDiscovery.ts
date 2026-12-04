import type { ModelInfo, query as claudeQuery } from '@anthropic-ai/claude-agent-sdk'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeRuntimePickerModelId } from '../shared/claudeRuntimeModelId'
import type { RuntimeModelRow } from './RuntimeModelOffers'

export interface ClaudeRuntimeModel extends RuntimeModelRow {
  supportsFastMode?: boolean
}

export function projectClaudeRuntimeModels(models: readonly ModelInfo[]): ClaudeRuntimeModel[] {
  const rows = new Map<string, ClaudeRuntimeModel>()
  for (const model of models.slice(0, 128)) {
    const id = claudeRuntimePickerModelId(model?.value)
    if (!id || rows.has(id)) continue
    const label =
      typeof model.displayName === 'string' ? model.displayName.trim().slice(0, 160) : ''
    const efforts = model.supportedEffortLevels ?? []
    rows.set(id, {
      id,
      label: label || id,
      description:
        typeof model.description === 'string' ? model.description.slice(0, 400) : undefined,
      isDefault: model.value === 'default',
      supportsFastMode: model.supportsFastMode === true,
      supportedReasoningEfforts: [...new Set(efforts)]
        .filter((effort) => /^(low|medium|high|xhigh|max)$/.test(effort))
        .map((reasoningEffort) => ({ reasoningEffort }))
    })
  }
  return [...rows.values()]
}

export async function discoverClaudeRuntimeModels(input: {
  binaryPath: string
  env: Record<string, string | undefined>
  query?: typeof claudeQuery
}): Promise<ClaudeRuntimeModel[] | undefined> {
  const query = input.query ?? (await import('@anthropic-ai/claude-agent-sdk')).query
  const cwd = await mkdtemp(join(tmpdir(), 'taskwraith-claude-models-'))
  const abortController = new AbortController()
  const timeout = setTimeout(() => abortController.abort(), 8_000)
  timeout.unref?.()
  let finishInput!: () => void
  const inputOpen = new Promise<void>((resolve) => {
    finishInput = resolve
  })
  // eslint-disable-next-line require-yield -- The SDK needs an open input stream without a prompt.
  async function* noPrompt() {
    await inputOpen
  }
  let session: ReturnType<typeof query> | undefined
  try {
    session = query({
      prompt: noPrompt(),
      options: {
        cwd,
        pathToClaudeCodeExecutable: input.binaryPath,
        env: input.env,
        settingSources: [],
        tools: [],
        mcpServers: {},
        strictMcpConfig: true,
        persistSession: false,
        permissionMode: 'plan',
        abortController
      }
    })
    const models = projectClaudeRuntimeModels(await session.supportedModels())
    return models.length ? models : undefined
  } finally {
    clearTimeout(timeout)
    finishInput()
    session?.close()
    await rm(cwd, { recursive: true, force: true }).catch(() => {})
  }
}
