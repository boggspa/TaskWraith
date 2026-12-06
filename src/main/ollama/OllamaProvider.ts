import { execFile } from 'child_process'
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  type BigIntStats
} from 'node:fs'
import { promisify } from 'util'
import { normalizeProviderUsage } from '../ProviderRunStats'
import { emitWirePromptCapture } from '../run/WirePromptEvents'
import { buildProviderCapabilityContract } from '../ProviderCapabilities'
import {
  normalizePortableEnsembleControlArguments,
  type TaskWraithMcpToolName
} from '../TaskWraithMcpTools'
import { resolveToolDispatchContractStrict } from '../../shared/providerActionTaxonomy'
import {
  CAPABILITY_GATEWAY_TOOL_NAMES,
  gatewayToolDefinitions,
  isCapabilityGatewayToolName,
  type CapabilityGatewayToolName
} from '../mcp/McpToolGateway'
import { isTaskWraithMcpToolName } from '../mcp/McpResultHelpers'
import type { McpToolResultImage } from '../mcp/McpToolResultImages'
import type { AgentRunPayload, AgentRunRoute } from '../run/AgentRunTypes'
import { hasUltraTaskDelegationAutoAllow } from '../UltraTaskDelegationConsent'
import { MAX_DURABLE_ATTACHMENT_REFS } from '../ScheduledAttachmentDurability'
import { TRANSCRIPT_MEDIA_MAX_FULL_IMAGE_BYTES } from '../services/TranscriptMediaAssetStore'
import type { HostCommandProjectionHandle } from '../run/HostCommandOperationRegistry'
import type { LiveSteerReservation, RunManager, RunSessionStatus } from '../RunManager'
import { formatSteeringInjection } from '../steering/BrokerSteerTransport'
import { buildEstimatedStreamUsage, visiblePayloadChars } from '../../shared/tokenEstimate'
import {
  isOllamaCloudModelId,
  normalizeOllamaModelKey,
  ollamaCloudBaseModelId,
  ollamaCloudModelDisplayName
} from '../../shared/ollamaModelAvailability'
import { ollamaToolLoopRetryCeilingEnabled } from '../../shared/ollamaLoopProtectionPolicy'
import type {
  AppSettings,
  OllamaToolControlTier,
  ProviderCapabilityContract,
  TaskWraithMcpProfileId
} from '../store/types'
import {
  evaluateOllamaModelPreflight,
  ollamaModelPreflightKey,
  shouldRunOllamaModelPreflight,
  type OllamaModelPreflightResult
} from './OllamaModelPreflight'
import {
  compactOllamaEnsemblePromptText,
  resolveOllamaEnsemblePromptShellChars,
  resolveOllamaEnsembleTranscriptCharsForBudget
} from './OllamaEnsembleContext'
import {
  appendOllamaTrajectoryEntry,
  compressOllamaMessagesWithWorkingMemory,
  pruneOllamaSessionMemoryForPersist,
  shouldCompressOllamaMessagesForPressure,
  type OllamaSessionMemory
} from './OllamaRunMemory'
import { ollamaPrefersJsonToolProtocol } from './OllamaModelProtocol'
import { discoverOllamaCloud, type OllamaCloudDiscoverySnapshot } from './OllamaCloudCatalog'
import {
  applyRememberedOllamaCliSignIn,
  normalizeOllamaCliSignIn,
  OLLAMA_CLOUD_PROBE_TIMEOUT_MS
} from './OllamaCliSignInMemory'
import { OLLAMA_CLOUD_API_BASE_URL, ollamaCloudApiHeaders } from './OllamaCloudApi'
import { resolveOllamaTurnNumPredict, type OllamaThinkingSetting } from './OllamaRunProfiles'
import {
  createOllamaHarnessRunState,
  evaluateOllamaHarnessGate,
  ollamaEnsembleHarnessKickoffPrompt,
  ollamaHarnessKickoffPrompt,
  ollamaHarnessToolFollowUpPrompt,
  recordOllamaHarnessToolResult,
  takeOllamaHarnessTodoAdvisory,
  type OllamaHarnessRunState
} from './OllamaHarnessGates'
import {
  resolveOllamaToolResultLimits,
  summarizeOllamaToolResult,
  type OllamaToolResultLimits
} from './OllamaToolResultSummary'
import type { CanvasEvalApprovalReceipt } from '../canvas/canvasTypes'
import type { OllamaPromptIntent } from './OllamaPromptIntent'
import {
  appendOllamaStickyAskRemnant,
  boundOllamaStickyAskExcerpt,
  extractOllamaStickyAskText
} from './OllamaStickyAsk'

export {
  appendOllamaStickyAskRemnant,
  boundOllamaStickyAskExcerpt,
  extractOllamaStickyAskText,
  OLLAMA_STICKY_ASK_MAX_CHARS
} from './OllamaStickyAsk'
import { ollamaLocalToolSystemPrompt } from './OllamaModelProfiles'
import { buildOllamaWorkspaceIndexBlock } from './OllamaWorkspaceIndex'
import {
  OLLAMA_TOOL_HELP_NAME,
  mergeOllamaModelShow,
  ollamaModelIdsMatch,
  ollamaSessionMemoryKeyForParticipant,
  ollamaToolCallFormatSchema,
  resolveOllamaFinalLaunchPlan,
  resolveOllamaRequestedWireModel
} from './OllamaLaunchPlan'
import {
  isOllamaRunRead,
  readOllamaModelShowForRun,
  recentOllamaCatalog,
  rememberOllamaCatalog,
  rememberOllamaModelShow,
  withinOllamaRunReads
} from './OllamaDaemonReadReuse'
import {
  describeOllamaTransportFailure,
  isLikelyOllamaMemoryPressureFailure,
  unloadOllamaModel
} from './OllamaUnload'

export { ollamaLocalToolSystemPrompt } from './OllamaModelProfiles'
export {
  OLLAMA_TOOL_HELP_NAME,
  extractOllamaShowContextLength,
  ollamaModelSupportsNativeTools,
  ollamaToolCallFormatSchema
} from './OllamaLaunchPlan'
import {
  OLLAMA_ADVERTISED_TOOL_NAMES,
  OLLAMA_KNOWN_TOOL_NAMES,
  ollamaAdvertisedToolNames,
  ollamaToolIntent,
  ollamaToolNamesForTier,
  type OllamaToolName
} from './OllamaToolTiers'

export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434'
const OLLAMA_MEMORY_POLL_INTERVAL_MS = 5_000
const execFileAsync = promisify(execFile)

export interface OllamaModelInfo {
  id: string
  label: string
  description?: string
  isDefault?: boolean
  source?: 'local' | 'cloud'
  isCloud?: boolean
  installed?: boolean
  disabled?: boolean
  disabledReason?: string
  sizeBytes?: number
  digest?: string
  format?: string
  family?: string
  families?: string[]
  embeddingLength?: number
  contextLength?: number
  parameterSize?: string
  quantizationLevel?: string
  capabilities?: string[]
  maxOutputTokens?: number
  requiredPlan?: string
  show?: OllamaModelShowInfo
}

export interface OllamaModelShowInfo {
  license?: string
  modelfile?: string
  parameters?: string
  template?: string
  details?: {
    format?: string
    family?: string
    families?: string[]
    parameter_size?: string
    quantization_level?: string
    context_length?: number
  }
  model_info?: Record<string, unknown>
  capabilities?: string[]
}

export interface OllamaStatusSnapshot {
  available: boolean
  localAvailable: boolean
  setupRequired: boolean
  baseUrl: string
  modelCount: number
  localModelCount: number
  cloudModelCount: number
  defaultModel?: string
  models?: OllamaModelInfo[]
  localModels?: OllamaModelInfo[]
  cloudModels?: OllamaModelInfo[]
  cloud: OllamaCloudDiscoverySnapshot
  error?: string
}

export interface OllamaModelCatalogSnapshot {
  models: OllamaModelInfo[]
  localModels: OllamaModelInfo[]
  cloudModels: OllamaModelInfo[]
  cloud: OllamaCloudDiscoverySnapshot
  localReachable: boolean
  localError?: string
}

export interface OllamaProcessMemoryEntry {
  pid: number
  rssBytes: number
  command: string
}

export interface OllamaProcessMemorySnapshot {
  sampledAt: string
  processCount: number
  rssBytes: number
  rssGb: number
  processes: OllamaProcessMemoryEntry[]
}

export interface OllamaProviderDeps {
  getSettings: () => Pick<
    AppSettings,
    | 'ollamaBaseUrl'
    | 'ollamaDefaultModel'
    | 'ollamaModelPreflightAt'
    | 'agenticServices'
    | 'taskWraithMcpBrokerEnabled'
    | 'geminiMcpBridgeEnabled'
    | 'codexSandboxFallback'
  >
  /** Decrypt on demand; the value is used only for direct ollama.com requests. */
  getCloudApiKey?: () => string | null
  getTotalMemoryBytes?: () => number
  markOllamaModelPreflightComplete?: (modelId: string) => void
  /**
   * Persist a daemon-measured context length for this model so synchronous
   * consumers can read it later (see `AppSettings.ollamaModelContextTokens`).
   * Implementations must write only on change — this is called per run.
   */
  recordOllamaModelContextTokens?: (modelId: string, contextTokens?: number | null) => void
  emitOllamaModelPreflight?: (
    sender: Electron.WebContents,
    result: OllamaModelPreflightResult,
    route?: AgentRunRoute | null
  ) => void
  sendAgentCompatLine: (
    sender: Electron.WebContents,
    provider: 'ollama',
    payload: any,
    route?: AgentRunRoute | null
  ) => void
  sendAgentCompatError: (
    sender: Electron.WebContents,
    provider: 'ollama',
    error: string,
    route?: AgentRunRoute | null
  ) => void
  sendAgentCompatExit: (
    sender: Electron.WebContents,
    provider: 'ollama',
    code: number | null,
    route?: AgentRunRoute | null
  ) => void
  reportWorkingTokenUsage?: (
    stats: Record<string, unknown>,
    context: { ensembleRun: boolean; route: AgentRunRoute }
  ) => void
  runManager: Pick<
    RunManager<any>,
    | 'attachAbortController'
    | 'canAdmitTransport'
    | 'getClaimedTerminalStatus'
    | 'finish'
    | 'confirmTerminalStatus'
  >
  emitProviderCapabilityWarnings?: (
    sender: Electron.WebContents,
    provider: 'ollama',
    workspacePath: string | undefined,
    approvalMode: string | undefined,
    route?: AgentRunRoute | null,
    options?: { excludeIds?: string[] }
  ) => Promise<void>
  executeTool?: (request: OllamaToolExecutionRequest) => Promise<OllamaToolExecutionResult>
  createHostCommandProjection?: (
    request: OllamaToolExecutionRequest
  ) => HostCommandProjectionHandle | null
  getOllamaSessionMemory?: (
    chatId: string,
    memoryKey?: string
  ) => OllamaSessionMemory | null | undefined
  saveOllamaSessionMemory?: (
    chatId: string,
    memory: OllamaSessionMemory,
    memoryKey?: string
  ) => void
  /**
   * Test seam for the already-main-authorized image paths on this run. The
   * production default opens each exact path and enforces the shared media
   * byte ceiling before reading it.
   */
  readImageAttachment?: (imagePath: string) => Promise<Buffer>
  /**
   * Mid-turn steering (broker-injection): reserve steer text the
   * SteeringOrchestrator armed on this run's session. The provider commits
   * the reservation only after the carrying HTTP turn succeeds.
   */
  reservePendingSteerText?: (appRunId: string) => LiveSteerReservation | null
  /**
   * Exact provider-owned boundary after a complete tool-request batch has
   * executed and every result has been appended for the next model request.
   * Return true to stop this run before that request so a queued structured
   * steer can resume from the completed boundary.
   */
  onToolBatchBoundary?: (appRunId: string) => boolean | Promise<boolean>
}

interface OllamaTagsResponse {
  models?: Array<{
    name?: string
    model?: string
    size?: number
    digest?: string
    remote_model?: string
    remote_host?: string
    details?: {
      format?: string
      family?: string
      families?: string[]
      parameter_size?: string
      quantization_level?: string
      context_length?: number
      embedding_length?: number
    }
    capabilities?: string[]
  }>
}

type OllamaTagModel = NonNullable<OllamaTagsResponse['models']>[number]

interface OllamaNativeToolCall {
  function?: {
    name?: string
    /** Ollama returns parsed arguments as an object, but some builds emit a
     * JSON string. Accept both. */
    arguments?: Record<string, unknown> | string
  }
}

interface OllamaChatChunk {
  model?: string
  created_at?: string
  message?: {
    role?: string
    content?: string
    // Harmony-format models (e.g. gpt-oss) stream their answer into a
    // separate reasoning channel. Ollama surfaces it as `thinking`.
    thinking?: string
    // Models with native tool support (gpt-oss, qwen, etc.) return structured
    // calls here when the request includes a `tools` array.
    tool_calls?: OllamaNativeToolCall[]
  }
  done?: boolean
  /** Why generation stopped. `length` means the num_predict budget ran out. */
  done_reason?: string
  error?: string
  prompt_eval_count?: number
  eval_count?: number
  total_duration?: number
  load_duration?: number
  prompt_eval_duration?: number
  eval_duration?: number
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  /** Ollama REST vision input: raw image bytes encoded as base64. */
  images?: string[]
  /** Echoed back on an assistant turn that made native tool calls so the model
   * keeps a coherent transcript across the stateless HTTP loop. */
  tool_calls?: OllamaNativeToolCall[]
  /** Names the tool a `role: 'tool'` result message answers. */
  tool_name?: string
}

interface OllamaChatTurnResult {
  content: string
  /** Accumulated harmony reasoning text (gpt-oss et al.), used as a fallback
   * when a model emits its answer into the thinking channel and leaves
   * `message.content` empty. */
  thinking: string
  /** Native structured tool calls (Ollama `tools` API). Preferred over the
   * legacy JSON-in-prose protocol when present. */
  toolCalls: OllamaToolRequest[]
  /** Names of native tool_calls that were DROPPED because the name is not a
   * known/callable tool (a hallucinated tool). Surfaced so the run loop can send
   * a name-specific "that tool doesn't exist" repair instead of a generic nudge. */
  droppedNativeToolNames: string[]
  lastDone: OllamaChatChunk | null
  parseErrors: string[]
  streamedContent: string
  streamedThinking: string
}

interface OllamaChatTurnStreamCallbackInput {
  delta: string
  content: string
  chunk: OllamaChatChunk
}

interface OllamaChatTurnThinkingCallbackInput {
  delta: string
  thinking: string
  content: string
  chunk: OllamaChatChunk
}

interface OllamaChatRetryCallbackInput {
  attempt: number
  maxAttempts: number
  delayMs: number
  error: string
}

// `tool_help` is a virtual, Ollama-only meta tool (NOT in the shared catalog):
// it returns one catalog tool's arg schema on demand so a text-protocol local
// model can look up a long-tail tool's exact arguments without the full doc.
// Native-calling models receive the compact direct schemas inline. Legacy
// tool_help remains a schema lookup, but hidden targets execute through
// capability_invoke rather than widening the callable name surface.
export type OllamaCallableToolName =
  | TaskWraithMcpToolName
  | typeof OLLAMA_TOOL_HELP_NAME
  | CapabilityGatewayToolName

const OLLAMA_CAPABILITY_GATEWAY_PROMPT =
  'For an uncommon capability, call capability_search with {"query":"what you need","limit":4}; then call capability_invoke with {"name":"exact_tool_name","arguments":{...}}. The target keeps its own permissions and approval policy. The legacy tool_help lookup remains available.'

export interface OllamaToolExecutionRequest {
  toolName: OllamaCallableToolName
  arguments: Record<string, unknown>
  workspacePath: string
  appChatId?: string
  appRunId?: string
  toolControlTier?: OllamaToolControlTier
  /** Main-derived from the HMAC-signed UltraTask delegation consent. */
  ultraTaskDelegationAutoAllow?: boolean
  /** Immutable MCP catalogue receipt for profile-aware tool_help lookup. */
  taskWraithMcpProfileId?: TaskWraithMcpProfileId | null
  /**
   * True only for a LOCAL model at or below the small-model parameter ceiling.
   * Resolved once by the launch plan and carried here so the executor's
   * argument hook uses the SAME verdict the advertised schema was built from,
   * rather than re-deriving it from the model id alone.
   */
  smallLocalModel?: boolean
}

export interface OllamaToolExecutionResult {
  ok: boolean
  output: string
  /** Transient vision input; never included in text summaries or session memory. */
  images?: McpToolResultImage[]
  structuredContent?: unknown
  /** Out-of-band approval proof for privacy-safe durable canvas_eval memory. */
  canvasEvalApproval?: CanvasEvalApprovalReceipt
  tierBumpRequired?: boolean
  /** Set when the call failed pre-execution arg validation (missing required
   * field) — the run loop routes this to a narrow schema-repair nudge, distinct
   * from a genuine tool failure. */
  validationError?: boolean
}

export interface OllamaToolRequest {
  toolName: OllamaCallableToolName
  arguments: Record<string, unknown>
}

export function ollamaSessionMemoryKeyForRun(payload: AgentRunPayload): string | undefined {
  return ollamaSessionMemoryKeyForParticipant(payload.ensembleRun?.participantId) ?? undefined
}

const OLLAMA_TOOL_RESULT_MAX_CHARS = 8000
// Finalize gracefully after this many CONSECUTIVE non-productive turns (empty,
// reasoning-only, malformed tool JSON, tool-intent stub, arg-invalid, degenerate)
// instead of nudging the model forever.
// Exported for the scheduled-occurrence seal evidence layer, which must bind
// the exact runtime constants dispatch enforces rather than duplicating them.
export const OLLAMA_MAX_CONSECUTIVE_NON_PRODUCTIVE_TURNS = 4
// Runaway breaker for error loops: a tool that EXECUTES but keeps failing the
// SAME way stops counting as progress after this many identical consecutive
// failures, so the retry ceiling above can finalize the run instead of the
// loop grinding until the user cancels (2026-07-28 QA: an 82-minute
// shell-error loop with no ceiling). Distinct failures — a model genuinely
// iterating on an error — keep resetting the streak, and any success clears it.
export const OLLAMA_MAX_CONSECUTIVE_IDENTICAL_TOOL_FAILURES = 3
// Backstop for the breaker above. "Identical" is keyed on the identical CALL
// (tool + arguments + failure head), so a model that varies its arguments while
// failing every time never repeats a key and the identical streak alone can no
// longer bound it. Count consecutive failures regardless of key so a run that
// only ever fails still reaches the retry ceiling instead of grinding.
export const OLLAMA_MAX_CONSECUTIVE_TOOL_FAILURES = 8
// A turn cut off by the per-turn generation budget (`done_reason: 'length'`)
// with nothing emitted is TaskWraith's limit, not the model failing to
// converge — a max-effort reasoner can spend a whole budget in the think
// stream. Forgive this many per run before such turns feed the ceiling, so one
// truncation does not cost a quarter of the retry budget, while a model that
// truncates forever is still bounded.
export const OLLAMA_MAX_FORGIVEN_TRUNCATED_TURNS = 2
export const OLLAMA_CHAT_TRANSPORT_RETRY_DELAYS_MS = [250, 750]
const OLLAMA_LOCAL_TOOL_SERVER = 'TaskWraith-local'

export interface OllamaOpeningMessagesInput {
  toolProtocolEnabled: boolean
  harnessEnabled: boolean
  promptIntent: OllamaPromptIntent
  toolControlTier: OllamaToolControlTier | string | undefined | null
  networkAccess?: string | null
  readOnly?: boolean
  plan?: boolean
  /** Main-derived from the HMAC-signed UltraTask delegation consent. */
  ultraTaskDelegationAutoAllow?: boolean
  taskWraithMcpProfileId?: TaskWraithMcpProfileId | null
  /** True only for a LOCAL model at or below the small-model parameter ceiling. */
  smallLocalModel?: boolean
  model: string
  workspaceIndexBlock: string
  userPrompt: string
  ensembleRun?: boolean
}

export const OLLAMA_IMAGE_MAX_ATTACHMENTS = MAX_DURABLE_ATTACHMENT_REFS
export const OLLAMA_IMAGE_MAX_BYTES = TRANSCRIPT_MEDIA_MAX_FULL_IMAGE_BYTES

export class OllamaImageAttachmentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OllamaImageAttachmentError'
  }
}

/** `/api/show` is the authority for the exact runnable artifact. */
export function ollamaModelShowSupportsVision(show?: OllamaModelShowInfo | null): boolean {
  return Boolean(
    show?.capabilities?.some(
      (capability) => typeof capability === 'string' && capability.trim().toLowerCase() === 'vision'
    )
  )
}

function sameOllamaImageFileIdentity(
  left: { dev: bigint; ino: bigint },
  right: { dev: bigint; ino: bigint }
): boolean {
  return left.dev === right.dev && left.ino === right.ino
}

export interface OllamaDescriptorImageReadHooks {
  /** Test-only synchronization point after descriptor identity validation. */
  afterOpen?: (fd: number) => void
}

export async function readBoundedOllamaImageAttachment(
  imagePath: string,
  hooks: OllamaDescriptorImageReadHooks = {}
): Promise<Buffer> {
  const noFollowFlag =
    typeof fsConstants.O_NOFOLLOW === 'number' && fsConstants.O_NOFOLLOW > 0
      ? fsConstants.O_NOFOLLOW
      : 0
  let expectedIdentity: BigIntStats | null = null
  const captureFallbackIdentity = (): void => {
    expectedIdentity = lstatSync(imagePath, { bigint: true })
    if (expectedIdentity.isSymbolicLink()) {
      throw new Error('the selected image cannot be a symlink')
    }
  }
  let fd: number
  if (noFollowFlag === 0) {
    captureFallbackIdentity()
    fd = openSync(imagePath, fsConstants.O_RDONLY)
  } else {
    try {
      fd = openSync(imagePath, fsConstants.O_RDONLY | noFollowFlag)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code !== 'EINVAL' && code !== 'ENOTSUP' && code !== 'EOPNOTSUPP') throw error
      captureFallbackIdentity()
      fd = openSync(imagePath, fsConstants.O_RDONLY)
    }
  }
  try {
    const before = fstatSync(fd, { bigint: true })
    if (!before.isFile()) {
      throw new Error('the selected path is not a regular file')
    }
    if (expectedIdentity && !sameOllamaImageFileIdentity(expectedIdentity, before)) {
      throw new Error('the selected image changed identity while it was being opened')
    }
    if (before.size <= 0n) {
      throw new Error('the selected image is empty')
    }
    if (before.size > BigInt(OLLAMA_IMAGE_MAX_BYTES)) {
      throw new Error(
        `the selected image is ${before.size} bytes; the per-image limit is ${OLLAMA_IMAGE_MAX_BYTES} bytes`
      )
    }
    hooks.afterOpen?.(fd)
    const buffer = readFileSync(fd)
    const after = fstatSync(fd, { bigint: true })
    if (
      !sameOllamaImageFileIdentity(before, after) ||
      before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs ||
      BigInt(buffer.byteLength) !== before.size
    ) {
      throw new Error('the selected image changed while it was being read')
    }
    return buffer
  } finally {
    try {
      closeSync(fd)
    } catch {
      // Never reopen a pathname merely because descriptor cleanup failed.
    }
  }
}

/**
 * Load every authorized attachment as one ordered, all-or-nothing batch. A
 * failing item aborts before `/api/chat`; it is never dropped while its peers
 * are silently sent.
 */
export async function loadOllamaImageAttachmentBase64(
  imagePaths: readonly string[],
  readImageAttachment: (imagePath: string) => Promise<Buffer> = readBoundedOllamaImageAttachment
): Promise<string[]> {
  if (imagePaths.length > OLLAMA_IMAGE_MAX_ATTACHMENTS) {
    throw new OllamaImageAttachmentError(
      `Ollama received ${imagePaths.length} image attachments, above TaskWraith's ${OLLAMA_IMAGE_MAX_ATTACHMENTS}-image limit. The run was not dispatched with a partial image set.`
    )
  }
  const images: string[] = []
  for (const rawPath of imagePaths) {
    const imagePath = typeof rawPath === 'string' ? rawPath : ''
    if (!imagePath.trim()) {
      throw new OllamaImageAttachmentError(
        'An Ollama image attachment had no usable path. The run was not dispatched with a partial image set.'
      )
    }
    let buffer: Buffer
    try {
      buffer = await readImageAttachment(imagePath)
    } catch (error) {
      throw new OllamaImageAttachmentError(
        `The attached image could not be read for Ollama (${imagePath}): ${
          error instanceof Error ? error.message : String(error)
        }. The run was not dispatched with a partial image set.`
      )
    }
    if (buffer.byteLength <= 0 || buffer.byteLength > OLLAMA_IMAGE_MAX_BYTES) {
      throw new OllamaImageAttachmentError(
        `The attached image is empty or exceeds TaskWraith's ${OLLAMA_IMAGE_MAX_BYTES}-byte per-image limit (${imagePath}). The run was not dispatched with a partial image set.`
      )
    }
    images.push(buffer.toString('base64'))
  }
  return images
}

/** Opening transcript for a local run. Workspace intent gets the full harness
 * scaffold (workflow system line, workspace index, todo-first kickoff after
 * the request); conversational intent gets only the tool catalog and the
 * user's words, so small models answer the person instead of the harness. */
export function buildOllamaOpeningMessages(input: OllamaOpeningMessagesInput): OllamaChatMessage[] {
  const workspaceIntent = input.promptIntent === 'workspace'
  const systemPromptParts = [
    input.toolProtocolEnabled
      ? [
          ollamaLocalToolSystemPrompt(input.toolControlTier, input.model, {
            intent: input.promptIntent,
            networkAccess: input.networkAccess,
            readOnly: input.readOnly,
            plan: input.plan,
            ultraTaskDelegationAutoAllow: input.ultraTaskDelegationAutoAllow,
            taskWraithMcpProfileId: input.taskWraithMcpProfileId,
            smallLocalModel: input.smallLocalModel
          }),
          OLLAMA_CAPABILITY_GATEWAY_PROMPT
        ].join('\n')
      : '',
    // Prompt economy (2026-07): the explore→read→edit workflow line used to live
    // here AND in the harness kickoff message below — triplicated with the family
    // lines. The anchored kickoff (which references the user's actual request) is
    // the single source now, so the standalone system line is dropped.
    workspaceIntent ? input.workspaceIndexBlock : ''
  ].filter(Boolean)
  return [
    ...(systemPromptParts.length
      ? [{ role: 'system' as const, content: systemPromptParts.join('\n\n') }]
      : []),
    { role: 'user' as const, content: input.userPrompt },
    ...(input.harnessEnabled && workspaceIntent
      ? [
          {
            role: 'user' as const,
            content: input.ensembleRun
              ? ollamaEnsembleHarnessKickoffPrompt(input.toolControlTier)
              : ollamaHarnessKickoffPrompt(input.toolControlTier)
          }
        ]
      : [])
  ]
}

export function truncateOllamaToolResultOutput(
  output: string,
  limits: number | OllamaToolResultLimits = OLLAMA_TOOL_RESULT_MAX_CHARS,
  toolName?: OllamaToolName | string
): string {
  if (toolName) return summarizeOllamaToolResult(toolName, output, limits)
  const maxChars = typeof limits === 'number' ? limits : limits.maxChars
  const value = String(output || '')
  if (value.length <= maxChars) return value
  return `${value.slice(0, maxChars)}\n[tool result truncated for selected Ollama context budget]`
}

/**
 * Order-independent JSON serialization so two tool calls with the same
 * arguments in a different key order still hash to the same key.
 */
function ollamaCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(ollamaCanonicalJson).join(',')}]`
  const obj = value as Record<string, unknown>
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${ollamaCanonicalJson(obj[k])}`)
    .join(',')}}`
}

/**
 * Argument keys carrying model-authored narration rather than call identity.
 * `ollamaToolRequiresIntent` makes one of these REQUIRED on every file-edit,
 * shell, remote-git and process-control tool, so they are free prose the model
 * rewrites at will — see `ollamaToolFailureCallKey`.
 */
const OLLAMA_TOOL_NARRATION_ARG_KEYS = ['intent', 'summary', 'reason', 'description'] as const

/**
 * Call key for the identical-failure breaker. Narration is stripped first: a
 * model that reworded its required `intent` each turn while re-issuing the SAME
 * failing command would otherwise mint a fresh key every time and never trip
 * the breaker. Identity is the tool plus its operative arguments.
 */
export function ollamaToolFailureCallKey(toolName: string, args: Record<string, unknown>): string {
  const identity: Record<string, unknown> = { ...(args || {}) }
  for (const key of OLLAMA_TOOL_NARRATION_ARG_KEYS) delete identity[key]
  return ollamaToolCallKey(toolName, identity)
}

/** Stable per-run key for a (toolName, arguments) pair. */
export function ollamaToolCallKey(toolName: string, args: Record<string, unknown>): string {
  return `${toolName}\u0001${ollamaCanonicalJson(args || {})}`
}

/**
 * Cheap change-detecting signature of a tool result. Length-prefixed
 * FNV-1a (32-bit) — collisions are astronomically unlikely for the
 * "did this file/result change between two identical calls" question,
 * and it avoids retaining full result bodies in memory.
 */
export function ollamaToolResultSignature(output: string): string {
  const value = String(output || '')
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${value.length}:${(hash >>> 0).toString(16)}`
}

export interface OllamaToolCallSignatureEntry {
  signature: string
  /** Compression epoch the result was last served in (see the run loop). */
  epoch: number
}

export interface OllamaRepeatedToolCallEvaluation {
  repeated: boolean
  /**
   * The identical result was last served BEFORE a transcript compression, so
   * the raw content no longer survives in the message list. A nudge here would
   * claim the model already has content it cannot see — re-serve instead.
   */
  compactedAway: boolean
}

/**
 * Detect a no-op repeated tool call: the SAME tool + SAME arguments
 * returning the SAME result as an earlier call this run. Records the
 * signature on first/changed calls so a later re-read after an edit
 * (different result) is correctly treated as fresh, not a repeat. The
 * passed map is the per-run signature store and is mutated in place.
 *
 * `compressionEpoch` counts transcript compressions in the run loop. Each
 * entry remembers the epoch its result was last served in; a repeat from an
 * older epoch means compression removed the raw content from the messages, so
 * the caller must re-serve it rather than nudge (re-serving also refreshes the
 * entry's epoch, so the SECOND identical repeat in the new epoch nudges again).
 */
export function evaluateOllamaRepeatedToolCall(
  signatures: Map<string, OllamaToolCallSignatureEntry>,
  toolName: string,
  args: Record<string, unknown>,
  output: string,
  compressionEpoch = 0
): OllamaRepeatedToolCallEvaluation {
  const key = ollamaToolCallKey(toolName, args)
  const signature = ollamaToolResultSignature(output)
  const previous = signatures.get(key)
  signatures.set(key, { signature, epoch: compressionEpoch })
  if (previous !== undefined && previous.signature === signature) {
    return { repeated: true, compactedAway: previous.epoch < compressionEpoch }
  }
  return { repeated: false, compactedAway: false }
}

/**
 * Redirect fed to a local model that just repeated an identical tool
 * call. Enforces in code the "do not repeat an identical tool call"
 * rule that otherwise only lived in the system prompt — small models
 * (e.g. a 9B) ignore the soft rule and burn their whole tool-loop
 * budget re-reading the same file before they ever edit.
 *
 * Served ONLY when the earlier result genuinely survives in the message list
 * (same compression epoch) — the "still above in this conversation" claim must
 * be true; a compacted-away repeat re-serves the content instead.
 */
export function ollamaRepeatedToolCallNudge(
  toolName: string,
  options?: OllamaRetryPromptOptions
): string {
  return appendOllamaStickyAskRemnant(
    [
      `You already called \`${toolName}\` with these exact arguments earlier this run and got the same result; its full output is still above in this conversation.`,
      'Do NOT call it again.',
      ...ollamaEnsembleRetryReminder(options),
      options?.ensembleRun
        ? 'Act on what you have now inside your assigned ensemble slice: make only the edits your role owns, or give your final answer for this turn.'
        : 'Act on what you have now: make the edits the task needs (edit_file / write_file), or give your final answer.',
      'Repeating identical reads wastes your limited local tool budget and will end the run with no result.'
    ].join(' '),
    options?.currentRequestExcerpt
  )
}

/**
 * Prefix for re-serving a repeated result whose earlier copy was compacted out
 * of the transcript by a working-memory compression. Without this the repeat
 * guard withheld content the model no longer had, while telling it to edit
 * with an exact old_string from that content — an unwinnable read loop.
 */
export function ollamaCompactedRepeatToolCallPreamble(toolName: string): string {
  return [
    `You already called \`${toolName}\` with these exact arguments and the result is unchanged,`,
    'but the earlier copy was compacted out of your context, so the full result is re-served below.',
    'Do not call it again — act on this content now.'
  ].join(' ')
}

const OLLAMA_GOAL_LIFECYCLE_TOOL_NAMES = new Set([
  'goal_update',
  'update_goal',
  'goal_complete',
  'goal_blocked'
])

export function isOllamaNoActiveGoalToolResult(
  toolName: string,
  result: Pick<OllamaToolExecutionResult, 'ok' | 'output'>
): boolean {
  return (
    !result.ok &&
    OLLAMA_GOAL_LIFECYCLE_TOOL_NAMES.has(toolName) &&
    result.output.includes('No active TaskWraith goal is set')
  )
}

export function ollamaNoActiveGoalToolNudge(
  toolName: string,
  options: { repeated?: boolean } & OllamaRetryPromptOptions = {}
): string {
  const prefix = options.repeated
    ? `You already retried \`${toolName}\`, but TaskWraith still has no active thread goal.`
    : `TaskWraith reported there is no active thread goal, so \`${toolName}\` cannot help this request.`
  return appendOllamaStickyAskRemnant(
    [
      prefix,
      'Do NOT call goal_complete or goal_blocked again in this run.',
      'Those two only change the lifecycle of an existing TaskWraith goal; they are not todo lists, progress notes, or planning tools. If this thread genuinely needs a durable objective, call update_goal once WITH an objective and it will create one.',
      ...ollamaEnsembleRetryReminder(options),
      options.ensembleRun
        ? 'Continue inside your assigned ensemble slice with the available workspace tools, or give a normal final answer with the next local step.'
        : 'Continue the user request with the available workspace tools, or give a normal final answer with the next local step.'
    ].join(' '),
    options.currentRequestExcerpt
  )
}

export function normalizeOllamaBaseUrl(value?: string | null): string {
  const raw = String(value || '').trim() || DEFAULT_OLLAMA_BASE_URL
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return DEFAULT_OLLAMA_BASE_URL
    url.pathname = ''
    url.search = ''
    url.hash = ''
    return url.toString().replace(/\/+$/, '')
  } catch {
    return DEFAULT_OLLAMA_BASE_URL
  }
}

function endpoint(baseUrl: string | undefined | null, path: string): string {
  return `${normalizeOllamaBaseUrl(baseUrl)}${path.startsWith('/') ? path : `/${path}`}`
}

function unknownErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : ''
}

function errorCauseCode(error: unknown): string {
  const cause = recordFromUnknown((error as { cause?: unknown } | null)?.cause)
  const code = cause && typeof cause.code === 'string' ? cause.code : ''
  return code.toUpperCase()
}

function isAbortLikeError(error: unknown): boolean {
  return errorName(error) === 'AbortError' || errorCauseCode(error) === 'ABORT_ERR'
}

type OllamaTransportLaunchAuthority = () => boolean

class OllamaTransportLaunchDeniedError extends Error {
  constructor() {
    super('Ollama run cancelled before transport launch.')
    this.name = 'AbortError'
  }
}

class OllamaChatRejectedBeforeAdmissionError extends Error {}

// Only statuses with stable request-refusal semantics are replay-safe. Keep
// proxy/client-close and uncommon extension codes ambiguous unless qualified.
const OLLAMA_DEFINITIVE_REQUEST_REJECTION_STATUSES = new Set([
  400, 401, 403, 404, 405, 409, 413, 415, 422, 429
])

function assertOllamaTransportLaunchAuthorized(
  signal: AbortSignal,
  launchAuthorized?: OllamaTransportLaunchAuthority
): void {
  if (signal.aborted || launchAuthorized?.() === false) {
    throw new OllamaTransportLaunchDeniedError()
  }
}

function isOllamaTransportError(error: unknown): boolean {
  if (isAbortLikeError(error)) return false
  // Shared classifier also covers OOM/runner-kill transport drops.
  return isLikelyOllamaMemoryPressureFailure(error)
}

export function ollamaRunFailureMessage(
  error: unknown,
  baseUrl: string,
  options: { unloadAttempted?: boolean } = {}
): string {
  if (isOllamaTransportError(error)) {
    return describeOllamaTransportFailure(
      normalizeOllamaBaseUrl(baseUrl),
      unknownErrorMessage(error),
      { unloadAttempted: options.unloadAttempted }
    )
  }
  return unknownErrorMessage(error)
}

function waitForOllamaRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
  return new Promise((resolve, reject) => {
    let timer: NodeJS.Timeout | null = null
    const cleanup = () => {
      if (timer) clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      cleanup()
      reject(new DOMException('Aborted', 'AbortError'))
    }
    timer = setTimeout(() => {
      cleanup()
      resolve()
    }, delayMs)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export function humanizeOllamaModelId(model: string): string {
  const id = model.trim()
  const key = id.toLowerCase()
  const cloudDisplayName = ollamaCloudModelDisplayName(id)
  if (cloudDisplayName) return cloudDisplayName
  if (key === 'qwen3:4b-instruct') return 'Qwen 3 (4B Param)'
  if (key === 'qwen3.5:2b' || key.startsWith('qwen3.5:2b-')) {
    return 'Qwen 3.5 (2B Param)'
  }
  if (key === 'qwen3.5:4b' || key.startsWith('qwen3.5:4b-')) {
    return 'Qwen 3.5 (4B Param)'
  }
  if (key === 'qwen3.5:9b' || key.startsWith('qwen3.5:9b-')) {
    return 'Qwen 3.5 (9B Param)'
  }
  if (key === 'qwen3.6:35b' || key.startsWith('qwen3.6:35b-')) {
    return 'Qwen 3.6 (35B-A3B)'
  }
  if (key === 'qwen3.8:27b-mlx' || key.startsWith('qwen3.8:27b-mlx-')) {
    return 'Qwen 3.8 (27B-MLX)'
  }
  if (key === 'qwen3.8-flash-next:125b-mlx' || key.startsWith('qwen3.8-flash-next:125b-mlx-')) {
    return 'Qwen 3.8 Flash Next (125B-MLX)'
  }
  if (key === 'gemma3:4b' || key.startsWith('gemma3:4b-')) {
    return 'Gemma 3 (4B Param)'
  }
  if (key === 'gemma4:12b' || key.startsWith('gemma4:12b-')) {
    return 'Gemma 4 (12B Param)'
  }
  if (
    key === 'ornith' ||
    key === 'ornith:latest' ||
    key === 'ornith:9b' ||
    key.startsWith('ornith:9b-')
  ) {
    return 'Ornith 1.0 (9B Param)'
  }
  if (key === 'ornith:35b' || key.startsWith('ornith:35b-')) {
    return 'Ornith 1.0 (35B Param)'
  }
  if (key === 'ornith-1.5:9b' || key.startsWith('ornith-1.5:9b-')) {
    return 'Ornith 1.5 (9B Param)'
  }
  if (key === 'ornith-1.5:9b' || key.startsWith('ornith-1.5:9b-')) {
    return 'ornith_9b'
  }
  if (key === 'ornith-1.5:35b' || key.startsWith('ornith-1.5:35b-')) {
    return 'Ornith 1.5 (35B Param)'
  }
  if (key === 'laguna-xs-2.1:q8_0') {
    return 'Laguna XS 2.1 (33B-A3B Q8)'
  }
  if (
    key === 'gpt-oss' ||
    key === 'gpt-oss:20b' ||
    key === 'gpt-oss:latest' ||
    key === 'openai/gpt-oss-20b'
  ) {
    return 'GPT OSS (20B Param)'
  }
  if (key === 'lfm2.5-thinking:1.2b' || key.startsWith('lfm2.5-thinking:1.2b-')) {
    return 'LFM 2.5 Thinking (1.2B Param)'
  }
  if (key === 'minicpm-v4.5:8b' || key.startsWith('minicpm-v4.5:8b-')) {
    return 'MiniCPM-V 4.5 (8B Param)'
  }
  if (key === 'granite4:3b' || key.startsWith('granite4:3b-')) {
    return 'Granite 4.0 (3B Param)'
  }
  if (key === 'granite4.1:3b' || key.startsWith('granite4.1:3b-')) {
    return 'Granite 4.1 (3B Param)'
  }
  if (key === 'granite4.1:30b' || key.startsWith('granite4.1:30b-')) {
    return 'Granite 4.1 (30B Param)'
  }
  if (key === 'granite4.2:3b' || key.startsWith('granite4.2:3b-')) {
    return 'Granite 4.2 (3B Param)'
  }
  if (
    key === 'granite4.2' ||
    key === 'granite4.2:latest' ||
    key === 'granite4.2:8b' ||
    key.startsWith('granite4.2:8b-')
  ) {
    return 'Granite 4.2 (8B Param)'
  }
  if (key === 'granite4.2:30b' || key.startsWith('granite4.2:30b-')) {
    return 'Granite 4.2 (30B Param)'
  }
  if (key === 'tev1:0.8b' || key.startsWith('tev1:0.8b-')) {
    return 'Tev1 (0.8B Param)'
  }
  if (key === 'tev1' || key === 'tev1:latest' || key === 'tev1:4b' || key.startsWith('tev1:4b-')) {
    return 'Tev1 (4B Param)'
  }
  if (
    key === 'nimble' ||
    key === 'nimble:latest' ||
    key === 'nimble:9b' ||
    key.startsWith('nimble:9b-')
  ) {
    return 'Nimble (9B Param)'
  }
  if (
    key === 'clef-flash' ||
    key === 'clef-flash:latest' ||
    key === 'clef-flash:9b' ||
    key.startsWith('clef-flash:9b-')
  ) {
    return 'Clef Flash (9B Param)'
  }
  if (
    key === 'clef' ||
    key === 'clef:latest' ||
    key === 'clef:27b' ||
    key.startsWith('clef:27b-')
  ) {
    return 'Clef (27B Param)'
  }
  if (key === 'nemotron-3-nano:4b' || key.startsWith('nemotron-3-nano:4b-')) {
    return 'Nemotron 3 Nano (4B Param)'
  }
  if (key === 'nemotron3:33b' || key.startsWith('nemotron3:33b-')) {
    return 'Nemotron 3 Nano Omni (33B Param)'
  }
  if (
    key === 'nemotron-3.5-lightning:30b-mlx' ||
    key.startsWith('nemotron-3.5-lightning:30b-mlx-')
  ) {
    return 'Nemotron 3.5 Lightning (30B-MLX)'
  }
  if (key === 'devstral-small-2:24b' || key.startsWith('devstral-small-2:24b-')) {
    return 'Devstral Small 2 (24B Param)'
  }
  if (
    key === 'mistral-medium-3.5' ||
    key === 'mistral-medium-3.5:latest' ||
    key === 'mistral-medium-3.5:128b' ||
    key.startsWith('mistral-medium-3.5:128b-')
  ) {
    return 'Mistral Medium 3.5 (128B Param)'
  }
  if (key === 'ministral-3:3b' || key.startsWith('ministral-3:3b-')) {
    return 'Ministral 3 (3B Param)'
  }
  if (key === 'ministral-3:14b' || key.startsWith('ministral-3:14b-')) {
    return 'Ministral 3 (14B Param)'
  }
  if (key === 'muse-glimmer:30b-mlx' || key.startsWith('muse-glimmer:30b-mlx-')) {
    return 'Muse Glimmer (30B-MLX)'
  }
  if (key === 'llama3.1:8b' || key.startsWith('llama3.1:8b-')) {
    return 'Llama 3.1 (8B Param)'
  }
  if (key === 'deepseek-r1:1.5b' || key.startsWith('deepseek-r1:1.5b-')) {
    return 'R1 (1.5B Param)'
  }
  if (key === 'deepseek-r1:8b' || key.startsWith('deepseek-r1:8b-')) {
    return 'R1 (8B Param)'
  }
  if (key === 'rnj-1' || key === 'rnj-1:latest' || key === 'rnj-1:8b') {
    return 'Rnj-1 (8B Param)'
  }
  if (key === 'glm-4.7-flash:q4_k_m' || key.startsWith('glm-4.7-flash:q4_k_m-')) {
    return 'GLM-4.7-Flash (30B-A3B Q4)'
  }
  if (key === 'north-mini-code-1.0:q4_k_m' || key.startsWith('north-mini-code-1.0:q4_k_m-')) {
    return 'North Mini Code 1.0 (30B-A3B Q4)'
  }
  if (key === 'llama3.2:3b' || key.startsWith('llama3.2:3b-')) {
    return 'Llama 3.2 (3B Param)'
  }
  return id
    .split(':')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(':')
}

function modelDescription(model: OllamaTagModel): string | undefined {
  const details = model.details || {}
  const pieces = [
    details.family,
    details.parameter_size,
    details.quantization_level,
    typeof details.context_length === 'number'
      ? `${details.context_length.toLocaleString()} ctx`
      : ''
  ].filter(Boolean)
  return pieces.length > 0 ? pieces.join(' · ') : undefined
}

export function normalizeOllamaModels(
  response: OllamaTagsResponse,
  defaultModel?: string | null
): OllamaModelInfo[] {
  const seen = new Set<string>()
  const selectedDefault = String(defaultModel || '').trim()
  const normalized: OllamaModelInfo[] = []
  for (const entry of Array.isArray(response.models) ? response.models : []) {
    const id = String(entry.model || entry.name || '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const cloud = isOllamaCloudModelId(id) || Boolean(entry.remote_host)
    const info: OllamaModelInfo = {
      id,
      label: humanizeOllamaModelId(cloud ? ollamaCloudBaseModelId(id) : id),
      source: cloud ? 'cloud' : 'local',
      isCloud: cloud,
      installed: !cloud,
      isDefault: selectedDefault ? ollamaModelIdsMatch(id, selectedDefault) : seen.size === 1
    }
    const description = modelDescription(entry)
    if (description) info.description = description
    if (typeof entry.size === 'number') info.sizeBytes = entry.size
    if (typeof entry.digest === 'string' && entry.digest.trim()) info.digest = entry.digest.trim()
    if (entry.details?.format) info.format = entry.details.format
    if (entry.details?.family) info.family = entry.details.family
    if (Array.isArray(entry.details?.families)) {
      const families = entry.details.families.filter(
        (item): item is string => typeof item === 'string' && item.trim().length > 0
      )
      if (families.length > 0) info.families = families
    }
    if (typeof entry.details?.context_length === 'number') {
      info.contextLength = entry.details.context_length
    }
    if (typeof entry.details?.embedding_length === 'number') {
      info.embeddingLength = entry.details.embedding_length
    }
    if (entry.details?.parameter_size) info.parameterSize = entry.details.parameter_size
    if (entry.details?.quantization_level) {
      info.quantizationLevel = entry.details.quantization_level
    }
    if (Array.isArray(entry.capabilities)) {
      const capabilities = entry.capabilities.filter(
        (item): item is string => typeof item === 'string'
      )
      if (capabilities.length > 0) info.capabilities = capabilities
    }
    normalized.push(info)
  }
  return normalized
}

function isOllamaModelRuntimeCommand(command: string): boolean {
  const lower = command.toLowerCase()
  if (lower.includes('llama-server')) return true
  if (lower.includes('ollama_llama_server')) return true
  return lower.includes('ollama') && lower.includes('runner')
}

export function parseOllamaMemoryPsOutput(
  stdout: string,
  sampledAt = new Date().toISOString()
): OllamaProcessMemorySnapshot | null {
  const processes: OllamaProcessMemoryEntry[] = []
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const match = line.match(/^(\d+)\s+(\d+)\s+(.+)$/)
    if (!match) continue
    const command = match[3].trim()
    if (!isOllamaModelRuntimeCommand(command)) continue
    const pid = Number(match[1])
    const rssKb = Number(match[2])
    if (!Number.isFinite(pid) || !Number.isFinite(rssKb) || rssKb <= 0) continue
    processes.push({
      pid,
      rssBytes: Math.round(rssKb * 1024),
      command
    })
  }
  if (processes.length === 0) return null
  const rssBytes = processes.reduce((sum, process) => sum + process.rssBytes, 0)
  return {
    sampledAt,
    processCount: processes.length,
    rssBytes,
    rssGb: rssBytes / 1_000_000_000,
    processes
  }
}

export async function sampleOllamaLlamaServerMemory(): Promise<OllamaProcessMemorySnapshot | null> {
  try {
    const { stdout } = await execFileAsync('ps', ['-axo', 'pid=,rss=,command='], {
      timeout: 2_000,
      maxBuffer: 1024 * 1024
    })
    return parseOllamaMemoryPsOutput(String(stdout))
  } catch {
    return null
  }
}

function ollamaHardwareStats(
  latest: OllamaProcessMemorySnapshot | null,
  peak: OllamaProcessMemorySnapshot | null,
  sampleCount: number
): Record<string, unknown> {
  if (!latest && !peak) return {}
  const selectedPeak = peak || latest
  const selectedLatest = latest || peak
  if (!selectedLatest || !selectedPeak) return {}
  return {
    ollamaMemoryRssBytes: selectedLatest.rssBytes,
    ollamaMemoryRssGb: selectedLatest.rssGb,
    ollamaMemoryPeakRssBytes: selectedPeak.rssBytes,
    ollamaMemoryPeakRssGb: selectedPeak.rssGb,
    ollamaMemoryProcessCount: selectedPeak.processCount,
    ollamaMemorySampleCount: sampleCount,
    ollamaMemorySampledAt: selectedPeak.sampledAt,
    hardware: {
      ram: {
        process: 'llama-server',
        rssBytes: selectedLatest.rssBytes,
        rssGb: selectedLatest.rssGb,
        peakRssBytes: selectedPeak.rssBytes,
        peakRssGb: selectedPeak.rssGb,
        processCount: selectedPeak.processCount,
        sampleCount,
        sampledAt: selectedPeak.sampledAt
      }
    }
  }
}

function createOllamaMemoryMonitor(intervalMs = OLLAMA_MEMORY_POLL_INTERVAL_MS) {
  let timer: NodeJS.Timeout | null = null
  let latest: OllamaProcessMemorySnapshot | null = null
  let peak: OllamaProcessMemorySnapshot | null = null
  let sampleCount = 0
  let inflight: Promise<void> | null = null

  const sample = async (): Promise<void> => {
    if (inflight) return inflight
    inflight = sampleOllamaLlamaServerMemory()
      .then((snapshot) => {
        if (!snapshot) return
        latest = snapshot
        sampleCount += 1
        if (!peak || snapshot.rssBytes > peak.rssBytes) {
          peak = snapshot
        }
      })
      .catch(() => {})
      .finally(() => {
        inflight = null
      })
    return inflight
  }

  return {
    start(): void {
      void sample()
      timer = setInterval(() => void sample(), intervalMs)
      timer.unref?.()
    },
    async stop(): Promise<Record<string, unknown>> {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
      await sample()
      if (inflight) await inflight
      return ollamaHardwareStats(latest, peak, sampleCount)
    }
  }
}

/**
 * The local model list hit OUR deadline. Kept distinct from a transport
 * refusal on purpose: a daemon that is present but slow — or a main loop too
 * stalled to read the socket — must not be scored as an absent daemon by the
 * callers deciding whether the remembered Cloud sign-in may stand in.
 */
export class OllamaProbeTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Ollama model list timed out after ${timeoutMs} ms.`)
    this.name = 'OllamaProbeTimeoutError'
  }
}

export async function fetchOllamaLocalModels(
  settings: Pick<AppSettings, 'ollamaBaseUrl' | 'ollamaDefaultModel'>,
  options: { signal?: AbortSignal; timeoutMs?: number } = {}
): Promise<OllamaModelInfo[]> {
  const timeoutMs = options.timeoutMs ?? 3_000
  const controller = new AbortController()
  let deadlineFired = false
  const timer = setTimeout(() => {
    deadlineFired = true
    controller.abort()
  }, timeoutMs)
  const signal = options.signal || controller.signal
  try {
    const response = await fetch(endpoint(settings.ollamaBaseUrl, '/api/tags'), { signal })
    if (!response.ok) {
      throw new Error(`Ollama model list failed with HTTP ${response.status}.`)
    }
    const json = (await response.json()) as OllamaTagsResponse
    return normalizeOllamaModels(json, settings.ollamaDefaultModel)
  } catch (error) {
    // The deadline governs the request only when no caller signal replaced it.
    if (deadlineFired && !options.signal) throw new OllamaProbeTimeoutError(timeoutMs)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

function cloudRecommendationModels(
  cloud: OllamaCloudDiscoverySnapshot,
  defaultModel?: string | null
): OllamaModelInfo[] {
  const selectedDefault = String(defaultModel || '').trim()
  return cloud.models.map((recommendation) => {
    const info: OllamaModelInfo = {
      id: recommendation.model,
      label: humanizeOllamaModelId(ollamaCloudBaseModelId(recommendation.model)),
      description: recommendation.description,
      source: 'cloud',
      isCloud: true,
      installed: false,
      isDefault: selectedDefault
        ? ollamaModelIdsMatch(recommendation.model, selectedDefault)
        : false,
      disabled: cloud.authenticated !== true
    }
    if (cloud.authenticated !== true) {
      info.disabledReason =
        cloud.authenticated === false
          ? 'Sign in with `ollama signin` or add an Ollama Cloud API key.'
          : 'Ollama Cloud account status is unavailable.'
    }
    if (recommendation.contextLength) info.contextLength = recommendation.contextLength
    if (recommendation.maxOutputTokens) {
      info.maxOutputTokens = recommendation.maxOutputTokens
    }
    if (recommendation.requiredPlan) info.requiredPlan = recommendation.requiredPlan
    return info
  })
}

export function mergeOllamaLocalAndCloudModels(
  localModels: readonly OllamaModelInfo[],
  cloud: OllamaCloudDiscoverySnapshot,
  defaultModel?: string | null,
  localState: { reachable?: boolean; error?: string } = {}
): OllamaModelCatalogSnapshot {
  const byKey = new Map<string, OllamaModelInfo>()
  const cloudModels = cloudRecommendationModels(cloud, defaultModel)
  for (const model of [...cloudModels, ...localModels]) {
    const key = normalizeOllamaModelKey(model.id)
    const previous = byKey.get(key)
    byKey.set(key, previous ? { ...previous, ...model } : { ...model })
  }
  const models = [...byKey.values()]
  const configuredDefault = String(defaultModel || '').trim()
  const defaultId =
    (configuredDefault
      ? models.find((model) => ollamaModelIdsMatch(model.id, configuredDefault))?.id
      : '') ||
    models.find((model) => model.source === 'local' && model.isDefault)?.id ||
    models.find((model) => !model.disabled)?.id
  for (const model of models) model.isDefault = Boolean(defaultId && model.id === defaultId)
  return {
    models,
    localModels: models.filter((model) => model.source !== 'cloud'),
    cloudModels: models.filter((model) => model.source === 'cloud'),
    cloud,
    localReachable: localState.reachable !== false,
    ...(localState.error ? { localError: localState.error } : {})
  }
}

interface OllamaModelCatalogOptions {
  signal?: AbortSignal
  timeoutMs?: number
  launchAuthorized?: OllamaTransportLaunchAuthority
  cloudApiKey?: string | null
}

type OllamaModelCatalogSettings = Pick<
  AppSettings,
  'ollamaBaseUrl' | 'ollamaDefaultModel' | 'ollamaCliSignIn'
>

const ollamaCatalogFlights = new Map<string, Promise<OllamaModelCatalogSnapshot>>()

/**
 * Only a plain read may share a flight. A caller with its own signal, launch
 * authority or deadline keeps its own round trip, so a cancelled run can never
 * abort a status card's request, nor the reverse. A read that carries a Cloud
 * API key keeps its own round trip too: a flight opened with the old key must
 * never answer a caller who has since replaced it, and leaving keyed reads out
 * keeps the key, and anything derived from it, out of this map.
 */
function ollamaCatalogFlightKey(
  settings: OllamaModelCatalogSettings,
  options: OllamaModelCatalogOptions
): string | null {
  if (
    options.signal ||
    options.launchAuthorized ||
    options.timeoutMs !== undefined ||
    options.cloudApiKey
  ) {
    return null
  }
  return JSON.stringify([
    normalizeOllamaBaseUrl(settings.ollamaBaseUrl),
    String(settings.ollamaDefaultModel || ''),
    normalizeOllamaCliSignIn(settings.ollamaCliSignIn)
  ])
}

/** Each reader of a shared flight owns its rows, so decorating them cannot leak into another. */
function cloneOllamaModelCatalogSnapshot(
  snapshot: OllamaModelCatalogSnapshot
): OllamaModelCatalogSnapshot {
  const rows = (models: readonly OllamaModelInfo[]): OllamaModelInfo[] =>
    models.map((model) => ({ ...model }))
  return {
    ...snapshot,
    models: rows(snapshot.models),
    localModels: rows(snapshot.localModels),
    cloudModels: rows(snapshot.cloudModels),
    cloud: { ...snapshot.cloud, models: snapshot.cloud.models.map((model) => ({ ...model })) }
  }
}

/**
 * Concurrent catalog readers share one daemon round trip. The renderer's
 * status, capability and model refreshes for Ollama land in the same tick, and
 * the daemon log recorded those bursts as three `/api/tags` and eight `/api/me`
 * requests inside seven seconds, every one racing the same stalled event loop.
 *
 * Every plain read reaches the daemon and its answer is remembered for runs; a
 * read made for a launching run (see `withinOllamaRunReads`) reuses an answer
 * from moments ago instead.
 */
export async function fetchOllamaModelCatalog(
  settings: OllamaModelCatalogSettings,
  options: OllamaModelCatalogOptions = {}
): Promise<OllamaModelCatalogSnapshot> {
  const key = ollamaCatalogFlightKey(settings, options)
  if (key === null) return fetchOllamaModelCatalogOnce(settings, options)
  const recent = isOllamaRunRead()
    ? recentOllamaCatalog<OllamaModelCatalogSnapshot>(key)
    : undefined
  if (recent) return cloneOllamaModelCatalogSnapshot(recent)
  const shared = ollamaCatalogFlights.get(key)
  if (shared) return shared.then(cloneOllamaModelCatalogSnapshot)
  const flight = fetchOllamaModelCatalogOnce(settings, options)
  ollamaCatalogFlights.set(key, flight)
  const release = (): void => {
    if (ollamaCatalogFlights.get(key) === flight) ollamaCatalogFlights.delete(key)
  }
  flight.then(
    (snapshot) => {
      release()
      rememberOllamaCatalog(key, snapshot)
    },
    () => {
      release()
      rememberOllamaCatalog(key, null)
    }
  )
  return flight.then(cloneOllamaModelCatalogSnapshot)
}

/**
 * The runnable models for a launching run. The run's admission preflight read
 * the catalog moments ago, so a remembered answer that lists the model the run
 * names is reused. Any other case, including a run that names no model, reads
 * the daemon on the run's own signal as before.
 */
async function fetchOllamaRunModels(
  settings: OllamaModelCatalogSettings,
  options: OllamaModelCatalogOptions & { signal: AbortSignal },
  requestedModel: string | null | undefined
): Promise<OllamaModelInfo[]> {
  const key = options.cloudApiKey ? null : ollamaCatalogFlightKey(settings, {})
  const named = resolveOllamaRequestedWireModel(requestedModel, settings.ollamaDefaultModel, [])
  const recent = key ? recentOllamaCatalog<OllamaModelCatalogSnapshot>(key) : undefined
  const runnable = recent?.models.filter((model) => !model.disabled) ?? []
  if (named && runnable.some((model) => ollamaModelIdsMatch(model.id, named))) {
    assertOllamaTransportLaunchAuthorized(options.signal, options.launchAuthorized)
    return runnable.map((model) => ({ ...model }))
  }
  const catalog = await fetchOllamaModelCatalog(settings, options)
  if (key && !options.signal.aborted && options.launchAuthorized?.() !== false) {
    rememberOllamaCatalog(key, catalog)
  }
  return catalog.models.filter((model) => !model.disabled)
}

async function fetchOllamaModelCatalogOnce(
  settings: OllamaModelCatalogSettings,
  options: OllamaModelCatalogOptions
): Promise<OllamaModelCatalogSnapshot> {
  const baseUrl = normalizeOllamaBaseUrl(settings.ollamaBaseUrl)
  let localModels: OllamaModelInfo[] = []
  let localReachable = true
  let localError = ''
  try {
    localModels = await fetchOllamaLocalModels({ ...settings, ollamaBaseUrl: baseUrl }, options)
  } catch (error) {
    localReachable = false
    localError = unknownErrorMessage(error)
    if (!options.cloudApiKey) throw error
  }
  const cloud =
    options.signal?.aborted || options.launchAuthorized?.() === false
      ? {
          supported: false,
          enabled: true,
          authenticated: null,
          models: []
        }
      : await discoverOllamaCloud(baseUrl, {
          signal: options.signal,
          timeoutMs: Math.min(
            options.timeoutMs ?? OLLAMA_CLOUD_PROBE_TIMEOUT_MS,
            OLLAMA_CLOUD_PROBE_TIMEOUT_MS
          ),
          apiKey: options.cloudApiKey
        })
  // Repair BEFORE the merge: the merge is what disables every Cloud row when
  // `authenticated !== true`, so a remembered sign-in applied afterwards would
  // fix the card and still leave the models unrunnable. `localReachable` tells
  // the memory the daemon served `/api/tags` moments ago, so an account probe
  // that then went unanswered is transient rather than "no daemon".
  const rememberedCloud = applyRememberedOllamaCliSignIn(
    cloud,
    normalizeOllamaCliSignIn(settings.ollamaCliSignIn),
    { localReachable }
  )
  return mergeOllamaLocalAndCloudModels(localModels, rememberedCloud, settings.ollamaDefaultModel, {
    reachable: localReachable,
    error: localError
  })
}

/** Models that can be dispatched now: installed local tags plus signed-in Cloud rows. */
export async function fetchOllamaModels(
  settings: Pick<AppSettings, 'ollamaBaseUrl' | 'ollamaDefaultModel' | 'ollamaCliSignIn'>,
  options: {
    signal?: AbortSignal
    timeoutMs?: number
    launchAuthorized?: OllamaTransportLaunchAuthority
    cloudApiKey?: string | null
  } = {}
): Promise<OllamaModelInfo[]> {
  const catalog = await fetchOllamaModelCatalog(settings, options)
  return catalog.models.filter((model) => !model.disabled)
}

async function fetchOllamaModelShow(
  baseUrl: string,
  model: string,
  options: {
    signal?: AbortSignal
    timeoutMs?: number
    launchAuthorized?: OllamaTransportLaunchAuthority
    apiKey?: string | null
  } = {}
): Promise<OllamaModelShowInfo | null> {
  const timeoutMs = options.timeoutMs ?? 2_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const signal = options.signal || controller.signal
  try {
    assertOllamaTransportLaunchAuthorized(signal, options.launchAuthorized)
    const response = await fetch(endpoint(baseUrl, '/api/show'), {
      method: 'POST',
      signal,
      headers: options.apiKey
        ? ollamaCloudApiHeaders(options.apiKey, { json: true })
        : { 'content-type': 'application/json' },
      body: JSON.stringify({ model })
    })
    if (!response.ok) return null
    const parsed = (await response.json()) as OllamaModelShowInfo
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch (error) {
    // Status discovery treats an unavailable `/api/show` endpoint as optional,
    // but a provider run's exact Stop/terminal signal must cross this helper
    // instead of being mistaken for absent model metadata.
    if (options.signal?.aborted || error instanceof OllamaTransportLaunchDeniedError) throw error
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** The digest is the one `/api/tags` reported, so a re-pulled tag is a new key. */
function ollamaModelShowKey(baseUrl: string, model: string, digest?: string): string {
  return JSON.stringify([normalizeOllamaBaseUrl(baseUrl), model, digest || ''])
}

/**
 * The launch plan's `/api/show`: shared with concurrent runs of the same model
 * and reused for a short while (see `readOllamaModelShowForRun`). A keyed
 * Cloud read is never shared, like a keyed catalog read.
 */
async function fetchOllamaRunModelShow(
  baseUrl: string,
  model: string,
  options: {
    signal: AbortSignal
    launchAuthorized?: OllamaTransportLaunchAuthority
    apiKey?: string | null
    digest?: string
  }
): Promise<OllamaModelShowInfo | null> {
  const { digest, ...request } = options
  if (request.apiKey) return fetchOllamaModelShow(baseUrl, model, request)
  assertOllamaTransportLaunchAuthorized(request.signal, request.launchAuthorized)
  return readOllamaModelShowForRun(
    ollamaModelShowKey(baseUrl, model, digest),
    () => fetchOllamaModelShow(baseUrl, model, request),
    request.signal
  )
}

async function enrichOllamaModelsWithShowInfo(
  baseUrl: string,
  models: OllamaModelInfo[],
  cloudApiKey?: string | null
): Promise<OllamaModelInfo[]> {
  const targets = models.filter((model) => !model.contextLength && !model.disabled).slice(0, 16)
  if (targets.length === 0) return models
  const showResults = await Promise.all(
    targets.map(async (model) => {
      const directCloud = model.source === 'cloud' && Boolean(cloudApiKey)
      const show = await fetchOllamaModelShow(
        directCloud ? OLLAMA_CLOUD_API_BASE_URL : baseUrl,
        directCloud ? ollamaCloudBaseModelId(model.id) : model.id,
        {
          timeoutMs: 750,
          ...(directCloud ? { apiKey: cloudApiKey } : {})
        }
      )
      // This read always reaches the daemon, so what it found is what the
      // next run of this model reuses, or, when it failed, must ask again for.
      if (!directCloud) {
        rememberOllamaModelShow(ollamaModelShowKey(baseUrl, model.id, model.digest), show)
      }
      return { id: model.id, show }
    })
  )
  const showById = new Map(showResults.map((result) => [result.id, result.show]))
  return models.map((model) => mergeOllamaModelShow(model, showById.get(model.id) || null) || model)
}

/**
 * `modelShow: false` leaves out each model's `/api/show` metadata (context
 * window, capabilities), which only the per-model rows carry; availability,
 * counts and the error are the same either way.
 */
export async function getOllamaStatusSnapshot(
  settings: Pick<AppSettings, 'ollamaBaseUrl' | 'ollamaDefaultModel' | 'ollamaCliSignIn'>,
  options: { cloudApiKey?: string | null; modelShow?: boolean } = {}
): Promise<OllamaStatusSnapshot> {
  const baseUrl = normalizeOllamaBaseUrl(settings.ollamaBaseUrl)
  try {
    const catalog = await fetchOllamaModelCatalog(
      { ...settings, ollamaBaseUrl: baseUrl },
      { cloudApiKey: options.cloudApiKey }
    )
    const models =
      options.modelShow === false
        ? catalog.models
        : await enrichOllamaModelsWithShowInfo(baseUrl, catalog.models, options.cloudApiKey)
    const localModels = models.filter((model) => model.source !== 'cloud')
    const cloudModels = models.filter((model) => model.source === 'cloud')
    const runnableCloudModelCount = catalog.cloud.authenticated
      ? cloudModels.filter((model) => !model.disabled).length
      : 0
    const modelCount = localModels.length + runnableCloudModelCount
    const defaultModel =
      String(settings.ollamaDefaultModel || '').trim() ||
      models.find((model) => model.isDefault)?.id
    return {
      available: catalog.localReachable || runnableCloudModelCount > 0,
      localAvailable: catalog.localReachable,
      setupRequired: modelCount === 0,
      baseUrl,
      modelCount,
      localModelCount: localModels.length,
      cloudModelCount: cloudModels.length,
      defaultModel,
      models,
      localModels,
      cloudModels,
      cloud: catalog.cloud,
      ...(modelCount === 0
        ? {
            error:
              cloudModels.length > 0 && catalog.cloud.authenticated === false
                ? 'Sign in with `ollama signin` or add an Ollama Cloud API key, or pull a local model.'
                : catalog.cloud.enabled === false
                  ? 'Ollama is reachable, but Cloud is disabled and no local models are installed.'
                  : 'Ollama is reachable, but no local models are installed and no signed-in Cloud model is available.'
          }
        : {})
    }
  } catch (error) {
    // The daemon did not list its models, so availability stays honestly dark.
    // The account half is still answered from the remembered sign-in when the
    // failure was OUR deadline rather than a refused connection: that is the
    // relaunch window in which main's event loop is too busy to read the
    // socket, and a fabricated `authenticated: null` here is what disabled
    // every Cloud row on every launch.
    const timedOut = error instanceof OllamaProbeTimeoutError
    const fallbackCloud: OllamaCloudDiscoverySnapshot = {
      supported: false,
      enabled: true,
      authenticated: null,
      models: []
    }
    return {
      available: false,
      localAvailable: false,
      setupRequired: true,
      baseUrl,
      modelCount: 0,
      localModelCount: 0,
      cloudModelCount: 0,
      cloud: applyRememberedOllamaCliSignIn(
        fallbackCloud,
        normalizeOllamaCliSignIn(settings.ollamaCliSignIn),
        { timedOut }
      ),
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function getOllamaCapabilityContract(
  deps: Pick<OllamaProviderDeps, 'getSettings' | 'getCloudApiKey'>,
  request: { workspacePath?: string; approvalMode?: string; networkAccess?: string | null } = {}
): Promise<ProviderCapabilityContract> {
  const settings = deps.getSettings()
  const approvalMode = request.approvalMode || 'plan'
  const networkAccess = request.networkAccess || settings.agenticServices?.networkAccess
  // Tier retirement (2026-07): the surface is always full; 'provider_parity' is a
  // fixed placeholder for the (tier-agnostic) name resolver.
  const toolNames = ollamaToolNamesForTier('provider_parity', { networkAccess })
  // The contract reads availability, never per-model metadata. Each run reads
  // the contract twice (admission and capability warnings), and the show for
  // every installed model each time was eight of a run's nine `/api/show`s.
  const status = await getOllamaStatusSnapshot(settings, {
    cloudApiKey: deps.getCloudApiKey?.(),
    modelShow: false
  })
  return buildProviderCapabilityContract({
    provider: 'ollama',
    settings,
    workspacePath: request.workspacePath,
    approvalMode,
    status,
    mcpStatus: {
      available: Boolean(request.workspacePath) && settings.agenticServices?.mcpTools !== 'deny',
      enabled: settings.agenticServices?.mcpTools !== 'deny',
      installed: true,
      serverName: OLLAMA_LOCAL_TOOL_SERVER,
      tools:
        Boolean(request.workspacePath) && settings.agenticServices?.mcpTools !== 'deny'
          ? toolNames
          : [],
      message:
        Boolean(request.workspacePath) && settings.agenticServices?.mcpTools !== 'deny'
          ? 'Ollama local mode uses the full TaskWraith tool surface, governed by the run permission role.'
          : 'Ollama tools require a workspace thread and enabled TaskWraith MCP/tool policy.'
    }
  })
}

/** Map an Ollama chat `done` chunk to canonical run stats (snake_case +
 * camelCase) so ensemble participant token chips, usage recording, and the
 * composer thread tally all read the same fields. */
export function ollamaUsageStats(chunk: OllamaChatChunk): Record<string, unknown> {
  const inputTokens =
    typeof chunk.prompt_eval_count === 'number' && Number.isFinite(chunk.prompt_eval_count)
      ? Math.max(0, Math.trunc(chunk.prompt_eval_count))
      : 0
  const outputTokens =
    typeof chunk.eval_count === 'number' && Number.isFinite(chunk.eval_count)
      ? Math.max(0, Math.trunc(chunk.eval_count))
      : 0
  const durationMs =
    typeof chunk.total_duration === 'number' && chunk.total_duration > 0
      ? Math.max(0, Math.round(chunk.total_duration / 1_000_000))
      : 0
  if (inputTokens <= 0 && outputTokens <= 0 && durationMs <= 0) return {}
  return normalizeProviderUsage('ollama', {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: inputTokens + outputTokens,
    duration_ms: durationMs,
    inputTokens,
    outputTokens,
    totalDurationNs: chunk.total_duration,
    loadDurationNs: chunk.load_duration,
    promptEvalDurationNs: chunk.prompt_eval_duration,
    evalDurationNs: chunk.eval_duration
  })
}

export function accumulateOllamaUsageStats(
  accumulated: Record<string, unknown> | undefined,
  chunk: OllamaChatChunk
): Record<string, unknown> | undefined {
  const next = ollamaUsageStats(chunk)
  if (!next || Object.keys(next).length === 0) return accumulated
  if (!accumulated) return { ...next }
  const sum = (key: 'input_tokens' | 'output_tokens' | 'total_tokens' | 'duration_ms') => {
    const left = Number(accumulated[key])
    const right = Number(next[key])
    return (Number.isFinite(left) ? left : 0) + (Number.isFinite(right) ? right : 0)
  }
  const inputTokens = sum('input_tokens')
  const outputTokens = sum('output_tokens')
  const totalTokens = sum('total_tokens')
  const durationMs = sum('duration_ms')
  return normalizeProviderUsage('ollama', {
    ...accumulated,
    ...next,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: totalTokens,
    duration_ms: durationMs,
    inputTokens,
    outputTokens
  })
}

function recordFromUnknown(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function parseJsonObject(candidate: string): unknown | null {
  try {
    return JSON.parse(candidate)
  } catch {
    return null
  }
}

/** Escape backslashes that are NOT part of a valid JSON escape sequence so a
 * tolerant re-parse can recover. Models frequently embed source code in a tool
 * call's string arguments (e.g. Swift's `\(date)` interpolation, Windows paths,
 * LaTeX), which is invalid JSON — strict `JSON.parse` throws and the whole tool
 * call would otherwise leak to the user as raw text. The negative lookahead
 * leaves real escapes (`\n`, `\"`, `\\`, `\uXXXX`, …) untouched. */
export function sanitizeLooseJsonEscapes(candidate: string): string {
  // Consume valid escape pairs atomically (so the char after a real `\\` isn't
  // misread), and double any remaining lone backslash.
  return candidate.replace(/\\(["\\/bfnrtu])|\\/g, (_match, valid) =>
    valid ? `\\${valid}` : '\\\\'
  )
}

/** Strict JSON parse, falling back to a tolerant re-parse that repairs invalid
 * backslash escapes (the common failure when models embed code in string args). */
export function parseJsonObjectLoose(candidate: string): unknown | null {
  const strict = parseJsonObject(candidate)
  if (strict !== null) return strict
  return parseJsonObject(sanitizeLooseJsonEscapes(candidate))
}

function jsonCandidatesFromText(text: string): string[] {
  const candidates: string[] = []
  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]?.trim()) candidates.push(match[1].trim())
  }
  const trimmed = text.trim()
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    candidates.push(trimmed)
  }
  const keyIndex = trimmed.indexOf('"taskwraith_tool"')
  if (keyIndex >= 0) {
    const start = trimmed.lastIndexOf('{', keyIndex)
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) candidates.push(trimmed.slice(start, end + 1))
  }
  return [...new Set(candidates)]
}

function ollamaAvailableToolNameSet(availableToolNames?: readonly string[]): ReadonlySet<string> {
  return new Set(
    availableToolNames ?? [
      ...OLLAMA_ADVERTISED_TOOL_NAMES,
      ...CAPABILITY_GATEWAY_TOOL_NAMES,
      OLLAMA_TOOL_HELP_NAME
    ]
  )
}

function resolveOllamaToolRequestIdentity(
  rawName: string,
  args: Record<string, unknown>,
  availableToolNames?: readonly string[]
): OllamaToolRequest | null {
  if (!rawName || rawName !== rawName.toLowerCase()) return null
  if (!ollamaAvailableToolNameSet(availableToolNames).has(rawName)) return null
  if (rawName === OLLAMA_TOOL_HELP_NAME) {
    return { toolName: OLLAMA_TOOL_HELP_NAME, arguments: args }
  }
  const contract = resolveToolDispatchContractStrict(rawName, args)
  if (
    !contract.ok ||
    (!isTaskWraithMcpToolName(contract.toolName) && !isCapabilityGatewayToolName(contract.toolName))
  ) {
    return null
  }
  return {
    toolName: contract.toolName,
    arguments: recordFromUnknown(normalizePortableEnsembleControlArguments(rawName, args)) || args
  }
}

export function parseOllamaToolRequest(
  text: string,
  availableToolNames?: readonly string[]
): OllamaToolRequest | null {
  for (const candidate of jsonCandidatesFromText(text)) {
    const parsed = recordFromUnknown(parseJsonObjectLoose(candidate))
    if (!parsed) continue
    const wrapper = recordFromUnknown(parsed.taskwraith_tool) || recordFromUnknown(parsed.tool)
    if (!wrapper) continue
    const rawName = typeof wrapper.name === 'string' ? wrapper.name.trim() : ''
    const args = recordFromUnknown(wrapper.arguments) || recordFromUnknown(wrapper.args) || {}
    const request = resolveOllamaToolRequestIdentity(rawName, args, availableToolNames)
    if (request) return request
  }
  return null
}

export interface OllamaNativeToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: {
      type: 'object'
      properties: Record<string, unknown>
      required?: string[]
    }
  }
}

const STRING = { type: 'string' as const }

function ollamaNativeToolParameters(
  toolName: OllamaToolName,
  compact = false
): {
  description: string
  properties: Record<string, unknown>
  required: string[]
} {
  switch (toolName) {
    case 'read_file':
      return {
        description: compact
          ? 'Read workspace file.'
          : 'Read a UTF-8 text file inside the active workspace.',
        properties: {
          path: {
            ...STRING,
            description: compact ? 'Relative path.' : 'Workspace-relative file path.'
          },
          startLine: { type: 'number', description: 'Optional 1-based first line to read.' },
          endLine: { type: 'number', description: 'Optional 1-based last line to read.' },
          maxLines: { type: 'number', description: 'Optional maximum number of lines to return.' }
        },
        required: ['path']
      }
    case 'list_directory':
      return {
        description: compact
          ? 'List workspace directory.'
          : 'List the entries of a directory inside the active workspace.',
        properties: {
          path: {
            ...STRING,
            description: compact
              ? 'Relative path ("." for root).'
              : 'Workspace-relative directory path. Use "." for the root.'
          }
        },
        required: ['path']
      }
    case 'find_files':
      return compact
        ? {
            description: 'Find workspace files by glob.',
            properties: {
              pattern: { ...STRING, description: 'Filename/path glob.' },
              path: { ...STRING, description: 'Optional subdirectory.' }
            },
            required: ['pattern']
          }
        : {
            description: 'Find files by filename or path glob inside the active workspace.',
            properties: {
              pattern: {
                ...STRING,
                description: 'Filename/path glob such as package.json, *.test.ts, or **/*.tsx.'
              },
              path: { ...STRING, description: 'Optional subdirectory to scope the search.' },
              maxResults: { type: 'number', description: 'Maximum files to return.' },
              includeHidden: {
                type: 'boolean',
                description: 'Include hidden files. Defaults to false.'
              }
            },
            required: ['pattern']
          }
    case 'todo_write':
      return {
        description: compact
          ? 'Update your step checklist.'
          : 'Write or update a multi-step checklist to coordinate your run.',
        properties: {
          merge: {
            type: 'boolean',
            description:
              'When true, merges items into the existing list. When false, replaces the whole list.'
          },
          todos: {
            type: 'array',
            description: 'Goal steps for this run.',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Stable identifier for this step.' },
                content: { type: 'string', description: 'Short human-readable step label.' },
                status: {
                  type: 'string',
                  enum: ['pending', 'in_progress', 'completed', 'cancelled'],
                  description: 'Current state of the step.'
                }
              },
              required: ['id', 'content', 'status']
            }
          }
        },
        required: ['todos']
      }
    case 'workspace_search':
      return compact
        ? {
            description: 'Search workspace text/regex.',
            properties: {
              query: { ...STRING, description: 'Search text or regex.' },
              path: { ...STRING, description: 'Optional subdirectory.' }
            },
            required: ['query']
          }
        : {
            description: 'Search the workspace tree for text or a regular expression.',
            properties: {
              query: { ...STRING, description: 'Text or regex to search for.' },
              path: { ...STRING, description: 'Optional subdirectory to scope the search.' },
              maxResults: { type: 'number', description: 'Maximum matches to return.' },
              contextLines: { type: 'number', description: 'Lines of context around each match.' }
            },
            required: ['query']
          }
    case 'web_search':
      return {
        description: compact
          ? 'Search the live web.'
          : 'Search the live web. Returns a ranked list of result titles and URLs. Use this for current events, weather, prices, or anything not answerable from memory.',
        properties: {
          query: {
            ...STRING,
            description: compact ? 'Search query.' : 'What to search the web for.'
          }
        },
        required: ['query']
      }
    case 'web_fetch':
      return {
        description: compact
          ? 'Fetch readable page text from a URL.'
          : 'Download a web page and return its readable text (HTML stripped) so you can summarize it.',
        properties: {
          url: {
            ...STRING,
            description: compact ? 'http(s) URL.' : 'Absolute http(s) URL to fetch.'
          }
        },
        required: ['url']
      }
    case 'git_log':
      return compact
        ? {
            description: 'Read recent git commits.',
            properties: {
              path: { ...STRING, description: 'Optional relative path.' },
              maxCount: { type: 'number', description: 'Maximum commits.' }
            },
            required: []
          }
        : {
            description: 'Read bounded structured commit history for the active workspace.',
            properties: {
              ref: { ...STRING, description: 'Optional branch, tag, or commit ref.' },
              path: { ...STRING, description: 'Optional workspace-relative path filter.' },
              maxCount: { type: 'number', description: 'Maximum commits to return.' },
              grep: { ...STRING, description: 'Optional commit-message grep.' },
              author: { ...STRING, description: 'Optional author filter.' }
            },
            required: []
          }
    case 'git_show':
      return {
        description: compact
          ? 'Inspect a git commit/ref.'
          : 'Inspect metadata, stats, or patch for a git ref.',
        properties: {
          ref: {
            ...STRING,
            description: compact ? 'Commit/ref.' : 'Commit, tag, or git ref to inspect.'
          },
          path: { ...STRING, description: 'Optional workspace-relative path filter.' },
          includePatch: { type: 'boolean', description: 'Include patch output.' },
          stat: { type: 'boolean', description: 'Include diffstat.' }
        },
        required: ['ref']
      }
    case 'git_blame':
      return {
        description: compact
          ? 'Blame file lines.'
          : 'Read bounded git blame information for a workspace file.',
        properties: {
          path: {
            ...STRING,
            description: compact ? 'Relative file path.' : 'Workspace-relative file path.'
          },
          startLine: { type: 'number', description: 'Optional first line.' },
          endLine: { type: 'number', description: 'Optional last line.' },
          maxLines: { type: 'number', description: 'Maximum lines to return.' }
        },
        required: ['path']
      }
    case 'git_push':
      return {
        description: compact
          ? 'Push current branch (intent required).'
          : 'Push the current git branch. Requires a short intent.',
        properties: {
          remote: {
            ...STRING,
            description: compact
              ? 'Optional remote.'
              : 'Optional remote name. Defaults to upstream or origin.'
          },
          setUpstream: {
            type: 'boolean',
            description: 'Push with -u even when an upstream exists.'
          },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for publishing code.'
          }
        },
        required: ['intent']
      }
    case 'git_create_pr':
      return {
        description: compact
          ? 'Create GitHub PR (intent required).'
          : 'Create a GitHub pull request using gh. Requires a short intent.',
        properties: {
          title: { ...STRING, description: 'Pull request title.' },
          body: { ...STRING, description: 'Pull request body.' },
          draft: { type: 'boolean', description: 'Create as draft.' },
          base: { ...STRING, description: 'Optional base branch.' },
          head: { ...STRING, description: 'Optional head branch.' },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for publishing a pull request.'
          }
        },
        required: ['intent']
      }
    case 'github_ci_status':
      return {
        description: compact
          ? 'Read GitHub CI status.'
          : 'Read GitHub Actions / PR check state for this repo through the shared Git service. Optionally fetch bounded failed logs for repair planning.',
        properties: {
          pr: { ...STRING, description: 'Optional PR number, URL, or branch selector.' },
          branch: { ...STRING, description: 'Optional branch. Defaults to the current branch.' },
          commitSha: { ...STRING, description: 'Optional commit SHA to bind checks.' },
          includeFailedLogs: { type: 'boolean', description: 'Fetch bounded failed job logs.' },
          maxRuns: { type: 'number', description: 'Maximum workflow runs to inspect.' },
          repairAttempt: { type: 'number', description: 'Current repair attempt count.' },
          maxRepairPushes: { type: 'number', description: 'Stop after this many repair pushes.' }
        },
        required: []
      }
    case 'write_file':
      return {
        description: compact
          ? 'Write workspace file (intent required).'
          : 'Create or overwrite a workspace file. Requires a short intent.',
        properties: {
          path: {
            ...STRING,
            description: compact ? 'Relative path.' : 'Workspace-relative file path.'
          },
          content: {
            ...STRING,
            description: compact ? 'File contents.' : 'Full new file contents.'
          },
          intent: {
            ...STRING,
            description: compact
              ? 'Short reason.'
              : 'Short reason for the change (shown in the approval modal).'
          }
        },
        required: ['path', 'content', 'intent']
      }
    case 'replace':
      return {
        description: compact
          ? 'Replace text in file (intent required).'
          : 'Replace an exact substring within a workspace file. Requires a short intent.',
        properties: {
          path: {
            ...STRING,
            description: compact ? 'Relative path.' : 'Workspace-relative file path.'
          },
          old_string: {
            ...STRING,
            description: compact ? 'Text to replace.' : 'Exact text to replace.'
          },
          new_string: { ...STRING, description: compact ? 'Replacement.' : 'Replacement text.' },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for the change.'
          }
        },
        required: ['path', 'old_string', 'new_string', 'intent']
      }
    case 'create_directory':
      return {
        description: compact
          ? 'Create directory (intent required).'
          : 'Create a directory inside the active workspace. Requires a short intent.',
        properties: {
          path: {
            ...STRING,
            description: compact ? 'Relative directory.' : 'Workspace-relative directory path.'
          },
          recursive: {
            type: 'boolean',
            description: 'Create parent directories. Defaults to true.'
          },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for the change.'
          }
        },
        required: ['path', 'intent']
      }
    case 'delete_path':
      return {
        description: compact
          ? 'Delete file/empty dir (intent required).'
          : 'Delete a file or empty directory inside the active workspace. Recursive deletion is not supported. Requires a short intent.',
        properties: {
          path: {
            ...STRING,
            description: compact
              ? 'Relative path.'
              : 'Workspace-relative file or empty directory path.'
          },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for the deletion.'
          }
        },
        required: ['path', 'intent']
      }
    case 'move_path':
      return {
        description: compact
          ? 'Move path (intent required).'
          : 'Move a file or directory inside the active workspace. Requires a short intent.',
        properties: {
          from: {
            ...STRING,
            description: compact ? 'Source path.' : 'Workspace-relative source path.'
          },
          to: {
            ...STRING,
            description: compact ? 'Destination path.' : 'Workspace-relative destination path.'
          },
          overwrite: {
            type: 'boolean',
            description: 'Replace an existing destination. Defaults to false.'
          },
          createParents: {
            type: 'boolean',
            description: 'Create missing destination parent directories. Defaults to false.'
          },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for the move.'
          }
        },
        required: ['from', 'to', 'intent']
      }
    case 'rename_path':
      return {
        description: compact
          ? 'Rename path (intent required).'
          : 'Rename a file or directory within its current parent directory. Requires a short intent.',
        properties: {
          path: {
            ...STRING,
            description: compact ? 'Source path.' : 'Workspace-relative source path.'
          },
          newName: {
            ...STRING,
            description: compact ? 'New basename.' : 'New basename only, not a path.'
          },
          overwrite: {
            type: 'boolean',
            description: 'Replace an existing destination. Defaults to false.'
          },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for the rename.'
          }
        },
        required: ['path', 'newName', 'intent']
      }
    case 'apply_patch':
      return {
        description: compact
          ? 'Apply unified diff (intent required).'
          : 'Apply a unified diff to the workspace. Requires a short intent.',
        properties: {
          patch: { ...STRING, description: compact ? 'Unified diff.' : 'Unified diff text.' },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for the change.'
          }
        },
        required: ['patch', 'intent']
      }
    case 'run_shell_command':
      return {
        description: compact
          ? 'Run shell command (intent required).'
          : 'Run a shell command in the workspace. Requires a short intent.',
        properties: {
          command: { ...STRING, description: compact ? 'Command.' : 'Exact command to run.' },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for running it.'
          }
        },
        required: ['command', 'intent']
      }
    case 'get_diagnostics':
      return {
        description: compact
          ? 'Run diagnostics (intent required).'
          : 'Run fixed workspace diagnostics. Requires a short intent.',
        properties: {
          source: {
            ...STRING,
            description: compact
              ? 'typescript|eslint|all.'
              : 'Diagnostic source: typescript, eslint, or all.'
          },
          path: {
            ...STRING,
            description: compact
              ? 'Optional relative path.'
              : 'Optional workspace-relative file or directory filter.'
          },
          project: {
            ...STRING,
            description: compact
              ? 'Optional tsconfig.'
              : 'Optional workspace-relative tsconfig path.'
          },
          maxDiagnostics: { type: 'number', description: 'Maximum diagnostics to return.' },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for running diagnostics.'
          }
        },
        required: ['intent']
      }
    case 'canvas_sketch_open':
      return {
        description: compact
          ? 'Open/restore this chat’s Sketch Canvas.'
          : 'Open or restore this chat’s structured Sketch Canvas. Read-only-safe; returns canvasId.',
        properties: {
          width: { type: 'number', description: 'Optional viewport width in CSS pixels.' },
          height: { type: 'number', description: 'Optional viewport height in CSS pixels.' }
        },
        required: []
      }
    case 'canvas_sketch_get':
      return {
        description: compact
          ? 'Read a Sketch Canvas document.'
          : 'Read the title, viewport, updatedAt version, and structured elements in a Sketch Canvas.',
        properties: {
          canvasId: { ...STRING, description: 'Sketch Canvas id returned by canvas_sketch_open.' }
        },
        required: ['canvasId']
      }
    case 'canvas_sketch_update':
      return {
        description: compact
          ? 'Edit structured Sketch elements. Gated.'
          : 'Append, replace, clear, or delete structured Sketch elements. Plan asks the user; writable roles follow their Sketch policy. Retry user_busy and reread after stale_document.',
        properties: {
          canvasId: { ...STRING, description: 'Sketch Canvas id.' },
          mode: {
            ...STRING,
            enum: ['append', 'replace', 'clear', 'delete'],
            description: 'Mutation mode. Defaults to append.'
          },
          title: { ...STRING, description: 'Optional canvas title.' },
          expectedUpdatedAt: {
            ...STRING,
            description: 'Optional updatedAt concurrency guard from canvas_sketch_get.'
          },
          elementIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Element ids for delete mode.'
          },
          elements: {
            type: 'array',
            description: 'Structured elements for append or replace.',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                kind: {
                  type: 'string',
                  enum: ['rect', 'ellipse', 'line', 'arrow', 'text', 'path']
                },
                x: { type: 'number' },
                y: { type: 'number' },
                width: { type: 'number' },
                height: { type: 'number' },
                x1: { type: 'number' },
                y1: { type: 'number' },
                x2: { type: 'number' },
                y2: { type: 'number' },
                points: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { x: { type: 'number' }, y: { type: 'number' } },
                    required: ['x', 'y']
                  }
                },
                d: { type: 'string' },
                text: { type: 'string' },
                fill: { type: 'string' },
                stroke: { type: 'string' },
                strokeWidth: { type: 'number' },
                fontSize: { type: 'number' },
                opacity: { type: 'number' }
              },
              required: ['kind']
            }
          }
        },
        required: ['canvasId']
      }
    case 'delegate_to_subthread':
      return {
        description: compact
          ? 'Spawn or recall one isolated worker; returns subThreadId.'
          : 'Spawn one context-isolated TaskWraith worker, or recall a prior worker by subThreadId. UltraTask selection pre-authorizes the delegation route; call ensemble_await with the returned subThreadId.',
        properties: {
          provider: { ...STRING, description: 'Selectable target provider.' },
          prompt: { ...STRING, description: 'Focused worker task.' },
          model: { ...STRING, description: 'Optional spawn-only target model.' },
          reasoningEffort: {
            ...STRING,
            enum: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultracode'],
            description: 'Optional spawn-only target reasoning effort.'
          },
          kimiThinking: { type: 'boolean', description: 'Optional legacy Kimi thinking flag.' },
          returnResult: { type: 'boolean', description: 'Return the typed result to this parent.' },
          subThreadId: {
            ...STRING,
            description: 'Optional prior worker id for recall; omit to spawn fresh.'
          }
        },
        required: ['provider', 'prompt']
      }
    case 'delegate_wave':
      return {
        description: compact
          ? 'Spawn an isolated worker wave; returns waveId.'
          : 'Spawn an ephemeral or durable wave of isolated TaskWraith workers. UltraTask selection pre-authorizes the delegation route; call ensemble_await with the returned waveId.',
        properties: {
          lifecycle: {
            ...STRING,
            enum: ['ephemeral', 'durable'],
            description: 'Ephemeral workers die on return; durable workers remain recallable.'
          },
          allowMultiProvider: {
            type: 'boolean',
            description: 'Set true only when the user requested a multi-provider fleet.'
          },
          workers: {
            type: 'array',
            minItems: 1,
            maxItems: 64,
            description: 'Fresh worker specifications.',
            items: {
              type: 'object',
              properties: {
                provider: { type: 'string', description: 'Optional target provider.' },
                prompt: { type: 'string', description: 'Focused worker task.' },
                role: { type: 'string', enum: ['scout', 'worker', 'reviewer'] },
                label: { type: 'string', description: 'Optional short display label.' },
                model: { type: 'string', description: 'Optional target model.' },
                reasoningEffort: {
                  type: 'string',
                  enum: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultracode']
                },
                kimiThinking: { type: 'boolean' }
              },
              required: ['prompt']
            }
          },
          join: {
            type: 'object',
            description: 'Optional quorum/deadline policy; TaskWraith binds the waveId.',
            properties: {
              required: { type: 'boolean' },
              quorum: { type: 'number' },
              deadlineMs: { type: 'number' },
              debounceMs: { type: 'number' }
            }
          }
        },
        required: ['workers']
      }
    case 'ultra_task':
      return {
        description: compact
          ? 'Start a staged UltraTask graph this thread owns; await its executionId.'
          : 'Start a durable staged UltraTask graph (scouts, worker, review, synthesis) at the highest supported reasoning tier. Your thread stays accountable for it: call ensemble_await with the returned executionId and do not report completion before its result reaches you.',
        properties: {
          task: { ...STRING, minLength: 1, description: 'Primary task for the graph.' },
          provider: { ...STRING, description: 'Optional target provider.' },
          model: { ...STRING, description: 'Optional target model.' },
          enableFanout: { type: 'boolean', description: 'Enable researcher fan-out.' },
          enableReview: { type: 'boolean', description: 'Enable the reviewer layer.' },
          maxWorkers: {
            type: 'number',
            description: 'Requested durable scout stages (2-64, clamped to 6, default: 3).',
            minimum: 2,
            maximum: 64
          },
          reasoningEffort: {
            ...STRING,
            enum: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultracode']
          },
          returnResult: { type: 'boolean' }
        },
        required: ['task']
      }
    case 'list_subthreads':
      return {
        description: compact
          ? 'List child workers or poll a wave.'
          : 'List lifecycle-aware child workers; pass waveId to poll a delegated wave.',
        properties: {
          parentChatId: { ...STRING, description: 'Optional parent chat id.' },
          includeArchived: { type: 'boolean' },
          includePrompt: { type: 'boolean' },
          waveId: { ...STRING, description: 'Optional delegated wave id.' }
        },
        required: []
      }
    case 'read_subthread_result':
      return {
        description: compact
          ? 'Read one child worker result.'
          : 'Read lifecycle, result, bounded transcript, or events from one child worker.',
        properties: {
          subThreadId: { ...STRING, description: 'Child worker id.' },
          depth: {
            ...STRING,
            enum: ['summary', 'final-only', 'full', 'events-only'],
            description: 'Requested result detail.'
          },
          includeRuns: { type: 'boolean' },
          includeMessages: { type: 'boolean' },
          includeEvents: { type: 'boolean' },
          messageLimit: { type: 'number' },
          eventLimit: { type: 'number' }
        },
        required: ['subThreadId']
      }
    case 'cancel_subthread':
      return {
        description: compact
          ? 'Cancel one owned child worker.'
          : 'Cancel queued follow-ups and the active run for one child worker owned by this parent.',
        properties: {
          subThreadId: { ...STRING, description: 'Child worker id.' },
          reason: { ...STRING, description: 'Optional cancellation reason.' }
        },
        required: ['subThreadId']
      }
    case 'claim_fleet_wave':
      return {
        description: compact
          ? 'Claim, release, or inspect a wave lease.'
          : 'Manage the advisory ownership lease for a delegated wave so panel seats do not double-adopt results.',
        properties: {
          waveId: { ...STRING, description: 'Delegated wave id.' },
          action: { ...STRING, enum: ['claim', 'release', 'status'] },
          takeover: { type: 'boolean' },
          ttlMinutes: { type: 'number' }
        },
        required: ['waveId']
      }
    case 'list_active_runs':
      return {
        description: compact
          ? 'List active runs.'
          : 'List TaskWraith-owned active runs and queued run jobs.',
        properties: {
          provider: {
            ...STRING,
            description: compact ? 'Optional provider.' : 'Optional provider filter.'
          },
          chatId: {
            ...STRING,
            description: compact ? 'Optional chat id.' : 'Optional chat id filter.'
          },
          includeEvents: {
            type: 'boolean',
            description: compact
              ? 'Include recent events.'
              : 'Include bounded recent durable events.'
          }
        },
        required: []
      }
    case 'cancel_active_run':
      return {
        description: compact
          ? 'Cancel active run (intent required).'
          : 'Request cancellation of one TaskWraith-owned active run. Requires a short intent.',
        properties: {
          provider: {
            ...STRING,
            description: compact ? 'Provider.' : 'Provider that owns the run.'
          },
          runId: {
            ...STRING,
            description: compact
              ? 'Run id.'
              : 'TaskWraith app run id. Required when multiple runs match.'
          },
          chatId: {
            ...STRING,
            description: compact ? 'Optional chat id.' : 'Optional chat id to narrow the target.'
          },
          intent: {
            ...STRING,
            description: compact ? 'Short reason.' : 'Short reason for cancelling the run.'
          }
        },
        required: ['provider', 'intent']
      }
    case 'ensemble_control':
    case 'ensemble_bossman_control':
      return {
        description:
          "Boss/Captain Ensemble control. Set action and put only that action's fields in params.",
        properties: {
          action: {
            ...STRING,
            description: compact ? 'Boss action.' : 'Boss/Captain action, such as set_round_plan.'
          },
          params: {
            type: 'object',
            description:
              'Action fields, for example {"goal":"Review."} or {"targetParticipantId":"...","reason":"..."}.'
          }
        },
        required: ['action']
      }
    case 'blackboard_post':
      return {
        description: compact
          ? 'Post a shared Ensemble blackboard entry.'
          : 'Post a shared Ensemble blackboard entry. key and value must be non-empty; optional attachmentIds or workspaceImagePaths attach up to four raster images.',
        properties: {
          key: {
            ...STRING,
            minLength: 1,
            description: compact
              ? 'Short stable key.'
              : 'Short stable topic/key for the shared entry.'
          },
          value: {
            ...STRING,
            minLength: 1,
            description: compact
              ? 'Fact, decision, risk, or note.'
              : 'The fact, decision, risk, or note to share.'
          },
          category: {
            ...STRING,
            enum: ['decision', 'fact', 'risk', 'do-not-repeat', 'note'],
            description: 'Entry category.'
          },
          scope: {
            ...STRING,
            enum: ['round', 'session', 'chat'],
            description: 'Visibility lifetime.'
          },
          ttlMinutes: { type: 'number', description: 'Optional expiry in minutes (1–10080).' },
          pollOptions: {
            type: 'array',
            items: { type: 'string' },
            minItems: 2,
            maxItems: 6,
            description: 'Optional 2–6 plain-text poll choices.'
          },
          attachmentIds: {
            type: 'array',
            items: { type: 'string' },
            maxItems: 4,
            description: 'Optional current-chat attachment ids.'
          },
          workspaceImagePaths: {
            type: 'array',
            items: { type: 'string' },
            maxItems: 4,
            description: 'Optional active-workspace raster image paths.'
          }
        },
        required: ['key', 'value']
      }
    case 'blackboard_read':
      return {
        description: compact
          ? 'Read the shared Ensemble blackboard; bare {} returns newest entries.'
          : 'Read bounded shared Ensemble blackboard entries. A bare call returns the newest entries.',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: 'Optional entry ids.' },
          keys: { type: 'array', items: { type: 'string' }, description: 'Optional entry keys.' },
          category: {
            ...STRING,
            enum: ['decision', 'fact', 'risk', 'do-not-repeat', 'note'],
            description: 'Optional category filter.'
          },
          unseenOnly: {
            type: 'boolean',
            description: 'Only entries not yet seen by this participant.'
          },
          first: { type: 'number', description: 'Optional oldest-entry limit.' },
          last: { type: 'number', description: 'Optional newest-entry limit.' }
        },
        required: []
      }
    default:
      return {
        description: `Invoke the TaskWraith ${toolName} tool using its documented MCP argument schema.`,
        properties: {},
        required: []
      }
  }
}

/** Build OpenAI-style function definitions for the tools allowed in `tier`, to
 * pass via Ollama's native `tools` request field. Models with native tool
 * support (gpt-oss, qwen, etc.) emit structured `tool_calls` against these. */
export function ollamaNativeToolDefinitions(
  _tier: OllamaToolControlTier | string | undefined | null,
  options?: {
    compact?: boolean
    networkAccess?: string | null
    readOnly?: boolean
    plan?: boolean
    /** Main-derived from the HMAC-signed UltraTask delegation consent. */
    ultraTaskDelegationAutoAllow?: boolean
    taskWraithMcpProfileId?: TaskWraithMcpProfileId | null
    /** True only for a LOCAL model at or below the small-model parameter ceiling. */
    smallLocalModel?: boolean
  }
): OllamaNativeToolDefinition[] {
  // A small local model always gets the compact schemas: the terse descriptions
  // are the same saving as the narrowed set, applied per definition.
  const compact = Boolean(options?.compact) || options?.smallLocalModel === true
  // Advertise the immutable gateway-v9 direct set as native function defs (not
  // the full catalogue). The tail remains executable through capability_invoke
  // and discoverable through the gateway or legacy tool_help. Read-only receives
  // the shared safe set; Plan additionally receives its approval-gated instruments.
  const defs: OllamaNativeToolDefinition[] = ollamaAdvertisedToolNames({
    networkAccess: options?.networkAccess,
    readOnly: options?.readOnly,
    plan: options?.plan,
    ultraTaskDelegationAutoAllow: options?.ultraTaskDelegationAutoAllow,
    taskWraithMcpProfileId: options?.taskWraithMcpProfileId,
    smallLocalModel: options?.smallLocalModel
  }).map((toolName) => {
    const { description, properties, required } = ollamaNativeToolParameters(toolName, compact)
    return {
      type: 'function',
      function: {
        name: toolName,
        description,
        parameters: { type: 'object', properties, ...(required.length ? { required } : {}) }
      }
    }
  })
  // Progressive-disclosure tools are virtual (not in the canonical catalogue)
  // but native Ollama models still need their exact function schemas.
  for (const definition of gatewayToolDefinitions()) {
    const schema = recordFromUnknown(definition.inputSchema) || {}
    const properties = recordFromUnknown(schema.properties) || {}
    const required = Array.isArray(schema.required)
      ? schema.required.filter((name): name is string => typeof name === 'string')
      : []
    defs.push({
      type: 'function',
      function: {
        name: definition.name,
        description: definition.description || `Invoke the ${definition.name} gateway tool.`,
        parameters: {
          type: 'object',
          properties,
          ...(required.length ? { required } : {})
        }
      }
    })
  }
  // tool_help remains as a backwards-compatible Ollama-only lookup alongside
  // the provider-neutral capability gateway.
  defs.push({
    type: 'function',
    function: {
      name: OLLAMA_TOOL_HELP_NAME,
      description:
        'Get the exact arguments/schema for any TaskWraith tool (or pass an empty name to list every tool). Invoke a hidden result through capability_invoke.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Tool name, or empty to list all tools.' }
        }
      }
    }
  })
  return defs
}

/** Normalize a single native tool call from an Ollama stream chunk into the
 * internal request shape, or null when the name is unknown / unparseable. */
export function normalizeOllamaNativeToolCall(
  call: OllamaNativeToolCall,
  availableToolNames?: readonly string[]
): OllamaToolRequest | null {
  const rawName = typeof call.function?.name === 'string' ? call.function.name.trim() : ''
  const rawArgs = call.function?.arguments
  let args: Record<string, unknown> = {}
  if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    args = rawArgs as Record<string, unknown>
  } else if (typeof rawArgs === 'string' && rawArgs.trim()) {
    args = recordFromUnknown(parseJsonObjectLoose(rawArgs)) || {}
  }
  return resolveOllamaToolRequestIdentity(rawName, args, availableToolNames)
}

export function ollamaToolResultFollowUpPrompt(input: {
  toolName: OllamaCallableToolName
  output: string
  ok: boolean
  currentRequestExcerpt?: string
}): string {
  const blackboardHint = !input.ok
    ? ollamaBlackboardFailureRepairHint(input.toolName, input.output)
    : null
  const body = [
    `TaskWraith executed ${input.toolName}.`,
    input.ok ? 'Tool status: success.' : 'Tool status: error.',
    'Tool result:',
    input.output,
    '',
    input.ok
      ? [
          'Continue the task using this result.',
          'If you still need more information to fully complete what the user asked, call another TaskWraith tool now (use different arguments than before).',
          'When you have everything you need, give your complete final answer to the user in normal assistant prose.',
          'Do not repeat an identical tool call, and only output JSON when you are requesting another TaskWraith tool.'
        ].join(' ')
      : [
          blackboardHint || 'The tool failed.',
          blackboardHint
            ? 'Retry the corrected blackboard call now instead of answering as if the post or read already succeeded.'
            : 'If this was bad or missing arguments, re-issue the same tool with corrected args from the error. Otherwise try a different allowed TaskWraith tool, or explain the limitation.'
        ].join(' ')
  ].join('\n')
  return input.ok ? body : appendOllamaStickyAskRemnant(body, input.currentRequestExcerpt)
}

function ollamaToolSchemaRepairExample(name: string, argsJson: string): string {
  return `Retry with a concrete call such as {"taskwraith_tool":{"name":"${name}","arguments":${argsJson}}}.`
}

/** Exact JSON recovery examples for load-bearing tools. Kept short so capsule
 *  seats can copy-paste a valid call without reloading the Rules encyclopaedia. */
export function ollamaToolSchemaRepairHint(toolName: string): string | null {
  switch (toolName) {
    case 'read_file':
      return [
        'read_file requires a non-empty string path.',
        ollamaToolSchemaRepairExample('read_file', '{"path":"README.md"}')
      ].join(' ')
    case 'list_directory':
      return [
        'list_directory requires a non-empty string path (use "." for workspace root).',
        ollamaToolSchemaRepairExample('list_directory', '{"path":"."}')
      ].join(' ')
    case 'find_files':
      return [
        'find_files requires a non-empty pattern (filename/path glob).',
        ollamaToolSchemaRepairExample('find_files', '{"pattern":"**/*.ts"}')
      ].join(' ')
    case 'workspace_search':
      return [
        'workspace_search requires a non-empty query string.',
        ollamaToolSchemaRepairExample('workspace_search', '{"query":"TODO"}')
      ].join(' ')
    case 'write_file':
      return [
        'write_file requires path, content, and intent (short reason).',
        ollamaToolSchemaRepairExample(
          'write_file',
          '{"path":"notes.txt","content":"hello\\n","intent":"add a short note file"}'
        )
      ].join(' ')
    case 'replace':
      return [
        'replace requires path, old_string, new_string, and intent.',
        ollamaToolSchemaRepairExample(
          'replace',
          '{"path":"src/app.ts","old_string":"const x = 1","new_string":"const x = 2","intent":"bump constant"}'
        )
      ].join(' ')
    case 'run_shell_command':
      return [
        'run_shell_command requires command and intent.',
        ollamaToolSchemaRepairExample(
          'run_shell_command',
          '{"command":"ls","intent":"list workspace root"}'
        )
      ].join(' ')
    case 'todo_write':
      return [
        'todo_write expects a todos array of {id, content, status}; merge:true patches by id.',
        ollamaToolSchemaRepairExample(
          'todo_write',
          '{"merge":true,"todos":[{"id":"1","content":"Search then read","status":"in_progress"}]}'
        )
      ].join(' ')
    case 'blackboard_post':
      return [
        'Blackboard posting requires BOTH non-empty string fields: key and value.',
        ollamaToolSchemaRepairExample(
          'blackboard_post',
          '{"key":"short-key","value":"shared fact or decision"}'
        ),
        'To read the current board first, call blackboard_read with {}.'
      ].join(' ')
    case 'blackboard_read':
      return 'A bare blackboard_read call is valid and returns the newest entries: {"taskwraith_tool":{"name":"blackboard_read","arguments":{}}}.'
    case 'blackboard_delete':
      return [
        'blackboard_delete retires entries by ids, keys, category, and/or all:true; pass arrays for ids/keys.',
        ollamaToolSchemaRepairExample('blackboard_delete', '{"keys":["stale-decision"]}')
      ].join(' ')
    default:
      return null
  }
}

function ollamaBlackboardFailureRepairHint(toolName: string, output: string): string | null {
  const normalized = String(output || '').toLowerCase()
  if (
    toolName === 'blackboard_post' &&
    (normalized.includes('non-empty') ||
      normalized.includes('key and value') ||
      normalized.includes('required argument'))
  ) {
    return ollamaToolSchemaRepairHint(toolName)
  }
  if (
    toolName === 'blackboard_read' &&
    (normalized.includes('argument') ||
      normalized.includes('array') ||
      normalized.includes('filter'))
  ) {
    return ollamaToolSchemaRepairHint(toolName)
  }
  return null
}

export function ollamaToolArgumentRepairPrompt(
  input: {
    toolName: OllamaCallableToolName
    output: string
  } & OllamaRetryPromptOptions
): string {
  return appendOllamaStickyAskRemnant(
    [
      `TaskWraith rejected ${input.toolName} before execution because its arguments did not match the required schema.`,
      'Validation error:',
      input.output,
      '',
      `Re-issue the same ${input.toolName} tool call with the missing required argument set.`,
      ollamaToolSchemaRepairHint(input.toolName) || '',
      'Do not describe the tool call in prose, and do not answer as if the tool already ran.',
      ...ollamaEnsembleRetryReminder(input)
    ]
      .filter(Boolean)
      .join('\n'),
    input.currentRequestExcerpt
  )
}

/** Directed strategy-change nudge when the same executed failure has stopped
 *  counting as progress. Does not reset streak/ceiling counters — recovery
 *  channel only; the non-productive ceiling still finalizes if the model loops. */
export function ollamaIdenticalFailureStrategyNudge(
  input: {
    toolName: OllamaCallableToolName | string
    output: string
  } & OllamaRetryPromptOptions
): string {
  return appendOllamaStickyAskRemnant(
    [
      `TaskWraith executed ${input.toolName} and it failed the same way repeatedly.`,
      'Tool result:',
      input.output,
      '',
      'Do not repeat that identical call.',
      'Change approach now: different arguments, a different allowed tool, or give your final answer for this turn with what you already know.',
      ...ollamaEnsembleRetryReminder(input)
    ]
      .filter(Boolean)
      .join('\n'),
    input.currentRequestExcerpt
  )
}

export function ollamaGoalLifecycleStopContent(toolName: string): string | null {
  if (toolName === 'goal_complete') {
    return 'Goal marked complete. I will stop here so the active objective stays closed.'
  }
  if (toolName === 'goal_blocked') {
    return 'Goal marked blocked. I will stop here so the handoff stays explicit.'
  }
  return null
}

export function shouldStopOllamaAfterGoalLifecycleTool(toolName: string, ok: boolean): boolean {
  return ok && ollamaGoalLifecycleStopContent(toolName) !== null
}

interface OllamaRetryPromptOptions {
  ensembleRun?: boolean
  /** Optional head of the current user/request text for sticky-ask recovery nudges. */
  currentRequestExcerpt?: string
}

function ollamaEnsembleRetryReminder(options?: OllamaRetryPromptOptions): string[] {
  return options?.ensembleRun
    ? [
        "For this ensemble run, answer only as your assigned local seat and stay inside your role / authority boundary from the capsule; do not invent peers or broaden into another participant's slice."
      ]
    : []
}

/** Terminal content emitted when the retry ceiling fires. Solo runs get a
 * user-facing "rephrase" instruction; an ensemble seat gets panel-voiced text
 * with no user directive (it defers to the panel rather than telling the user
 * what to do — that's the orchestrator's job, not one seat's). */
export function ollamaCeilingFinalizeContent(options?: OllamaRetryPromptOptions): string {
  return options?.ensembleRun
    ? 'I could not converge on a usable result for my assigned slice this round after several attempts, so I am stopping here and deferring to the panel.'
    : 'I could not produce a valid tool call or a usable answer after several attempts, so I am stopping instead of looping. Please rephrase or narrow the request.'
}

export function ollamaEmptyToolResponseRetryPrompt(options?: OllamaRetryPromptOptions): string {
  return appendOllamaStickyAskRemnant(
    [
      'Your previous response was empty after TaskWraith returned tool results.',
      'Do not request another tool unless it is strictly required.',
      ...ollamaEnsembleRetryReminder(options),
      options?.ensembleRun
        ? 'Answer now in normal assistant prose, summarizing the tool results inside your assigned ensemble slice.'
        : 'Answer the original user now in normal assistant prose, summarizing the tool results you already received.'
    ].join(' '),
    options?.currentRequestExcerpt
  )
}

export function ollamaEmptyResponseRetryPrompt(options?: OllamaRetryPromptOptions): string {
  return appendOllamaStickyAskRemnant(
    [
      'Your previous response was empty.',
      ...ollamaEnsembleRetryReminder(options),
      options?.ensembleRun
        ? 'Answer the current ensemble turn now in normal assistant prose from your assigned participant role.'
        : 'Answer the original user request now in normal assistant prose.',
      'Put your final answer in your normal response, not only in hidden reasoning.'
    ].join(' '),
    options?.currentRequestExcerpt
  )
}

/** Max generated tokens that still counts as a degenerate ensemble/solo turn. */
export const OLLAMA_DEGENERATE_OUTPUT_TOKEN_MAX = 1

/** Max visible chars for a stub fragment ("The", "I", …) worth re-prompting. */
export const OLLAMA_DEGENERATE_STUB_MAX_CHARS = 24

export function ollamaDegenerateResponseNudgePrompt(options?: OllamaRetryPromptOptions): string {
  return appendOllamaStickyAskRemnant(
    [
      'Your previous reply was too short to count as a turn (often caused by running out of context window).',
      ...ollamaEnsembleRetryReminder(options),
      options?.ensembleRun
        ? 'Answer the current ensemble turn in full assistant prose now, or call a TaskWraith tool if your assigned slice needs workspace facts.'
        : 'Answer the current request in full assistant prose now, or call a TaskWraith tool if you need workspace facts.',
      'Do not stop after a single word or fragment.'
    ].join(' '),
    options?.currentRequestExcerpt
  )
}

export function looksLikeDegenerateOllamaStub(visibleText: string): boolean {
  const text = (visibleText || '').trim()
  if (!text) return false
  if (text.length > OLLAMA_DEGENERATE_STUB_MAX_CHARS) return false
  const wordCount = text.split(/\s+/).filter(Boolean).length
  return wordCount <= 2 && !/[.!?]/.test(text)
}

export function isDegenerateOllamaTurn(
  turn: { content: string; thinking?: string },
  visibleText: string,
  toolRequestCount: number,
  outputTokens: number | null
): boolean {
  if (toolRequestCount > 0) return false
  if (outputTokens !== null && outputTokens <= OLLAMA_DEGENERATE_OUTPUT_TOKEN_MAX) return true
  const thinking = (turn.thinking || '').trim()
  if (looksLikeDegenerateOllamaStub(visibleText) && thinking.length < 80) return true
  return false
}

/** Nudge for harmony-format models (gpt-oss) that emit a plan into their hidden
 * reasoning channel without producing a final answer or an actual tool call.
 * We must not surface chain-of-thought as the answer, so push the model to act. */
/**
 * Nudge for a turn the GENERATION CAP cut off (`done_reason: 'length'`) before
 * it emitted anything. That is TaskWraith's per-turn budget running out inside
 * the think stream, not the model failing to converge, so the steer names the
 * real constraint instead of telling the model it "said nothing".
 */
export function ollamaTruncatedTurnNudgePrompt(options?: OllamaRetryPromptOptions): string {
  return appendOllamaStickyAskRemnant(
    [
      'Your previous turn hit this run per-turn generation limit while still reasoning, so nothing was delivered.',
      'Think briefly, then act: issue ONE tool call, or give your answer directly.',
      ...ollamaEnsembleRetryReminder(options),
      'Keep this turn short enough to finish inside the budget.'
    ].join(' '),
    options?.currentRequestExcerpt
  )
}

export function ollamaReasoningOnlyNudgePrompt(options?: OllamaRetryPromptOptions): string {
  return appendOllamaStickyAskRemnant(
    [
      'You produced internal reasoning but no final answer and no tool call.',
      'If you need external data (web pages, files, search results), call one of the available tools now.',
      ...ollamaEnsembleRetryReminder(options),
      options?.ensembleRun
        ? 'Otherwise, write your final answer for this ensemble turn in normal assistant prose from your assigned participant role.'
        : 'Otherwise, write your final answer for the user in normal assistant prose.',
      'Do not leave your response only in hidden reasoning.'
    ].join(' '),
    options?.currentRequestExcerpt
  )
}

/** Nudge for models (notably gpt-oss) that ANNOUNCE a tool in prose
 * ("We need to use web_search", "Let's do web_search") but never emit an
 * actual structured tool call, then stop — handing an intent stub back to the
 * user instead of acting. Push them to emit the real call (or, if no tool is
 * actually needed, to answer) rather than describing the call in prose. */
export function ollamaToolIntentNudgePrompt(
  toolNames: string[] = [],
  options?: OllamaRetryPromptOptions
): string {
  const available = toolNames.filter(Boolean)
  return appendOllamaStickyAskRemnant(
    [
      'You described using a tool in prose but did not actually call one.',
      'Stop announcing the tool and emit a real tool call now (a structured function call), not a description of it.',
      available.length ? `Available tools: ${available.join(', ')}.` : '',
      ...ollamaEnsembleRetryReminder(options),
      options?.ensembleRun
        ? 'If you do not actually need a tool, give your complete final answer for this ensemble turn from your assigned participant role instead.'
        : 'If you do not actually need a tool, give your complete final answer to the user in normal assistant prose instead.'
    ]
      .filter(Boolean)
      .join(' '),
    options?.currentRequestExcerpt
  )
}

/** Nudge for a model that emitted a native tool call naming a tool that does
 * is not directly callable — the call is dropped before execution, so instead
 * of misreading the turn as empty we list the compact surface and point at the
 * gateway for the hidden tail. */
export function ollamaUnknownToolNameNudgePrompt(
  droppedNames: string[],
  toolNames: string[] = [],
  options?: OllamaRetryPromptOptions
): string {
  const invalid = [...new Set(droppedNames.filter(Boolean))]
  const available = toolNames.filter(Boolean)
  return appendOllamaStickyAskRemnant(
    [
      invalid.length
        ? `The tool ${invalid.map((n) => `"${n}"`).join(', ')} is not directly callable in this compact TaskWraith profile, so that call did nothing.`
        : 'That tool call is not directly callable in this compact TaskWraith profile, so it did nothing.',
      available.length ? `Available tools: ${available.join(', ')}.` : '',
      'Use capability_search for a hidden capability, then capability_invoke with its exact name and arguments. Legacy tool_help can also fetch one schema.',
      'Re-issue a call through an available direct tool or capability_invoke, or answer in normal prose if no tool is needed.',
      ...ollamaEnsembleRetryReminder(options)
    ]
      .filter(Boolean)
      .join(' '),
    options?.currentRequestExcerpt
  )
}

/** Detect a leaked tool-protocol attempt: the model tried to emit the
 * `{"taskwraith_tool":{...}}` JSON contract in prose but it could not be parsed
 * into a real request (e.g. invalid JSON escapes that even the tolerant parser
 * couldn't repair). We must not show this raw blob to the user as the answer. */
export function looksLikeLeakedOllamaToolProtocol(text: string): boolean {
  const value = (text || '').trim()
  if (!value) return false
  return value.includes('"taskwraith_tool"') || value.includes('"tool"')
    ? /\{[\s\S]*"(?:taskwraith_tool|tool)"[\s\S]*\}/.test(value)
    : false
}

/** Nudge for a malformed/leaked tool-call JSON that couldn't be parsed. */
export function ollamaMalformedToolJsonNudgePrompt(options?: OllamaRetryPromptOptions): string {
  return appendOllamaStickyAskRemnant(
    [
      'Your previous tool request could not be parsed as valid JSON.',
      'If a string argument contains source code or backslashes, escape them correctly (for example, a literal backslash must be written as \\\\, and embedded double quotes as \\").',
      ...ollamaEnsembleRetryReminder(options),
      'Re-issue the tool call now as a single valid JSON object (or emit a native tool call). Do not output the tool request as plain prose.',
      options?.ensembleRun
        ? 'If this tool is no longer required for your assigned participant slice, answer from your assigned role instead.'
        : ''
    ]
      .filter(Boolean)
      .join(' '),
    options?.currentRequestExcerpt
  )
}

/** Heuristic: does this turn's visible `content` merely ANNOUNCE a tool call
 * (without an accompanying structured tool call) rather than answer the user?
 * Used to re-prompt instead of finalizing an intent stub like
 * "We need to use web_search tool." Conservative: requires a short response
 * that names an available tool AND uses an action cue, so substantive answers
 * that merely mention a tool aren't misclassified. */
export function looksLikeOllamaToolIntent(content: string, toolNames: string[]): boolean {
  const text = (content || '').trim().toLowerCase()
  if (!text) return false
  // Intent stubs are short; a real answer that happens to mention a tool is not.
  if (text.length > 400) return false
  const names = (toolNames || []).map((name) => (name || '').trim().toLowerCase()).filter(Boolean)
  const mentionsToolName = names.some((name) => name && text.includes(name))
  const mentionsGenericTool = /\b(tool|function call|function)\b/.test(text)
  if (!mentionsToolName && !mentionsGenericTool) return false
  // Action cue announcing an intent to act. `\buse\b` deliberately does not
  // match "used" so past-tense summaries of completed calls don't trigger.
  const actionCue =
    /\b(use|using|call|calling|invoke|invoking|run|running|perform|performing|let'?s|lets|let us|need to|needs to|should|going to|gonna|will|i'?ll|we'?ll|proceed to|do)\b/.test(
      text
    )
  return actionCue
}

export function unwrapOllamaStructuredResponseText(text: string): string {
  const trimmed = (text || '').trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return text
  const parsed = recordFromUnknown(parseJsonObject(trimmed))
  const response = typeof parsed?.response === 'string' ? parsed.response : ''
  return response.trim() ? response : text
}

/** Resolve the text TaskWraith should treat as the model's turn output.
 * Prefers the normal `content` channel; falls back to harmony reasoning
 * (`thinking`) so models like gpt-oss that emit their answer into the
 * reasoning channel still produce a visible response instead of nothing. */
export function resolveOllamaVisibleText(turn: { content: string; thinking?: string }): string {
  const content = unwrapOllamaStructuredResponseText(turn.content)
  if (content.trim()) return content
  const thinking = unwrapOllamaStructuredResponseText(turn.thinking || '')
  return looksLikeOllamaPromptRestatement(thinking) ? '' : thinking
}

export function looksLikeOllamaPromptRestatement(text: string): boolean {
  const value = (text || '').trim().toLowerCase()
  if (!value) return false
  return (
    /\bwe need to (?:respond|reply|answer|produce (?:a )?response|provide (?:a )?response) as ollama\b/.test(
      value
    ) ||
    /\bwe are #p\d+\b/.test(value) ||
    /\bprior participants?\b/.test(value) ||
    /\bturn-bound round\b/.test(value) ||
    /\bthe system (?:says|said|message|prompt)\b/.test(value) ||
    /\bparticipant health\b/.test(value) ||
    /\bthe user (says|said|asked|asks|wants|requested|request is)\b/.test(value) ||
    /\bworkspace coding task\b/.test(value) ||
    /\byour task is the user request in the previous message\b/.test(value) ||
    /\buse todo_write only\b/.test(value) ||
    /\bsuggested todos\b/.test(value)
  )
}

/**
 * Whether a turn's reasoning (`thinking`) channel should be surfaced as a
 * separate streamed reasoning note.
 *
 * Ollama's thinking stream is unusually prone to echoing the system/harness
 * prompt immediately before a tool call ("Workspace coding task...", "the user
 * says..."). Keep those internal: they remain available to the model for the
 * next turn, but they are not useful transcript content. If a model emits its
 * final answer only through `thinking`, `resolveOllamaVisibleText` still
 * promotes that text to the assistant reply; this helper only controls the
 * separate activity row.
 */
export function shouldEmitOllamaReasoning(
  turn: { content: string; thinking?: string },
  toolRequestCount: number
): boolean {
  const reasoningText = (turn.thinking || '').trim()
  if (!reasoningText) return false
  if (toolRequestCount > 0) return false
  const reasoningIsAnswer = toolRequestCount === 0 && !turn.content.trim()
  if (reasoningIsAnswer) return false
  return !looksLikeOllamaPromptRestatement(reasoningText)
}

export function ollamaPreToolContentText(
  turn: { content: string; thinking?: string },
  usingNativeToolCalls: boolean
): string {
  if (!usingNativeToolCalls) return ''
  const content = unwrapOllamaStructuredResponseText(turn.content).trim()
  if (!content) return ''
  if (looksLikeOllamaPromptRestatement(content)) return ''
  if (looksLikeLeakedOllamaToolProtocol(content)) return ''
  return content
}

function estimateOllamaContextTokens(input: {
  messages: OllamaChatMessage[]
  tools?: OllamaNativeToolDefinition[]
}): number {
  const messageChars = input.messages.reduce(
    (sum, message) =>
      sum +
      message.content.length +
      (message.tool_calls ? JSON.stringify(message.tool_calls).length : 0) +
      (message.tool_name ? message.tool_name.length : 0),
    0
  )
  const toolChars = input.tools?.length ? JSON.stringify(input.tools).length : 0
  return Math.ceil((messageChars + toolChars) / 3.6)
}

function roundOllamaContext(tokens: number): number {
  const quantum = 4096
  return Math.ceil(tokens / quantum) * quantum
}

function resolveOllamaNumCtx(input: {
  messages: OllamaChatMessage[]
  tools?: OllamaNativeToolDefinition[]
  modelInfo?: OllamaModelInfo | null
  contextCapTokens?: number
  reserveTokens?: number
}): number | undefined {
  const limit = resolveOllamaRuntimeContextLimit(input)
  const required = estimateOllamaContextTokens(input) + (input.reserveTokens || 4096)
  const rounded = roundOllamaContext(Math.max(8192, required))
  return Math.min(limit, rounded)
}

export function resolveOllamaRuntimeContextLimit(input: {
  modelInfo?: OllamaModelInfo | null
  contextCapTokens?: number
}): number {
  const modelLimit =
    typeof input.modelInfo?.contextLength === 'number' && input.modelInfo.contextLength > 0
      ? input.modelInfo.contextLength
      : undefined
  const profileLimit =
    typeof input.contextCapTokens === 'number' && input.contextCapTokens > 0
      ? input.contextCapTokens
      : undefined
  return Math.min(modelLimit || profileLimit || 131_072, profileLimit || modelLimit || 65_536)
}

export function prepareOllamaEnsemblePromptForRuntime(input: {
  prompt: string
  modelId: string
  modelInfo?: OllamaModelInfo | null
  contextCapTokens?: number
  configuredContextChars?: number
  configuredContextTurns?: number
  toolsEnabled?: boolean
}): string {
  const shellChars = resolveOllamaEnsemblePromptShellChars(input.prompt)
  const runtimeContextLimit = resolveOllamaRuntimeContextLimit({
    modelInfo: input.modelInfo,
    contextCapTokens: input.contextCapTokens
  })
  const budget = resolveOllamaEnsembleTranscriptCharsForBudget({
    configuredChars: input.configuredContextChars,
    configuredTurns: input.configuredContextTurns,
    promptWithoutTranscriptChars: shellChars,
    modelId: input.modelId,
    contextLength: runtimeContextLimit,
    toolsEnabled: input.toolsEnabled
  })
  const maxPromptChars = shellChars + budget.contextChars + 2_400
  return compactOllamaEnsemblePromptText(input.prompt, maxPromptChars)
}

function shouldHoldOllamaContentForPublicStream(input: {
  content: string
  availableToolNames: string[]
}): boolean {
  const trimmed = input.content.trimStart()
  if (!trimmed) return true
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('```')) return true
  if (/taskwraith_tool/i.test(trimmed)) return true
  if (looksLikeLeakedOllamaToolProtocol(trimmed)) return true
  if (looksLikeDegenerateOllamaStub(trimmed)) return true
  return looksLikeOllamaToolIntent(trimmed, input.availableToolNames)
}

async function fetchOllamaChatResponseWithRetry(input: {
  baseUrl: string
  apiKey?: string | null
  signal: AbortSignal
  request: Record<string, unknown>
  launchAuthorized?: OllamaTransportLaunchAuthority
  onRetry?: (input: OllamaChatRetryCallbackInput) => void
  onRequestAttempted?: () => void
  /** First valid model output proves the carrying steer was admitted. */
  onProviderResponseEvidence?: () => void
  retryTransportFailures?: boolean
}): Promise<Response> {
  const maxAttempts =
    input.retryTransportFailures === false ? 1 : OLLAMA_CHAT_TRANSPORT_RETRY_DELAYS_MS.length + 1
  let lastError: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      // This check and the fetch invocation are deliberately adjacent with no
      // await between them. The AbortSignal owns cancellation after launch;
      // RunManager's terminal claim owns admission before launch.
      assertOllamaTransportLaunchAuthorized(input.signal, input.launchAuthorized)
      input.onRequestAttempted?.()
      return await fetch(endpoint(input.baseUrl, '/api/chat'), {
        method: 'POST',
        signal: input.signal,
        headers: input.apiKey
          ? ollamaCloudApiHeaders(input.apiKey, { json: true })
          : { 'content-type': 'application/json' },
        body: JSON.stringify(input.request)
      })
    } catch (error) {
      lastError = error
      const retryDelay = OLLAMA_CHAT_TRANSPORT_RETRY_DELAYS_MS[attempt - 1]
      if (
        attempt >= maxAttempts ||
        retryDelay === undefined ||
        input.signal.aborted ||
        !isOllamaTransportError(error)
      ) {
        throw error
      }
      input.onRetry?.({
        attempt,
        maxAttempts,
        delayMs: retryDelay,
        error: unknownErrorMessage(error)
      })
      await waitForOllamaRetry(retryDelay, input.signal)
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError || 'Ollama fetch failed.'))
}

export function shouldReleaseOllamaContentDelta(input: {
  content: string
  pending: string
  streamed: string
  jsonToolFallback: boolean
  toolProtocolEnabled: boolean
  availableToolNames: string[]
}): boolean {
  if (!input.pending) return false
  if (input.jsonToolFallback) return false
  if (
    shouldHoldOllamaContentForPublicStream({
      content: input.content,
      availableToolNames: input.availableToolNames
    })
  ) {
    return false
  }
  if (!input.toolProtocolEnabled) return true
  // Tool-capable turn: gate ONLY the first exposure so a fallback JSON/tool
  // stub can't flash. The hold-guard above already vets the cumulative content
  // on every chunk; once prose has begun streaming (streamed non-empty) the
  // turn is classified as ordinary assistant text, so release per token.
  // Otherwise the gate re-buffers ~24 chars after every short sentence (the
  // threshold is relative to total visible length, which a short `streamed`
  // keeps resetting) — the source of Ollama's uniquely choppy cadence in
  // tool turns.
  if (input.streamed.length > 0) return true
  // First exposure (streamed empty): require enough prose, or a sentence end,
  // before showing anything.
  return input.pending.length >= 24 || /[.!?\n]\s*$/.test(input.content)
}

function shouldReleaseOllamaThinkingUpdate(input: {
  thinking: string
  streamedContent: string
  toolProtocolEnabled: boolean
}): boolean {
  const thinking = input.thinking.trim()
  if (!thinking) return false
  if (input.toolProtocolEnabled) return false
  if (!input.streamedContent) return false
  if (looksLikeOllamaPromptRestatement(thinking)) return false
  if (looksLikeDegenerateOllamaStub(thinking)) return false
  return thinking.length >= OLLAMA_DEGENERATE_STUB_MAX_CHARS || /[.!?\n]\s*$/.test(input.thinking)
}

/**
 * JSON schema for the text-protocol tool-call envelope, passed as Ollama's
 * `format` so llama.cpp compiles a GBNF grammar and the model CANNOT decode a
 * wrong wrapper key or a hallucinated tool name — it can only emit
 * {"taskwraith_tool":{"name":<one of the advertised names>,"arguments":{...}}}.
 * This is used only on the json-tool-fallback path (which already expects a tool
 * call, not prose), so constraining the envelope is a strict tightening of the
 * old bare `format:'json'`. `arguments` is intentionally left an open object —
 * per-tool arg schemas can't be applied until `name` decodes, and required-field
 * / enum checks are enforced separately by validateOllamaToolArguments.
 */
// Per-tool aliases the current local/shared executors already tolerate. Keep
// this narrow: a broad "directory means path everywhere" table would accept
// calls that the eventual executor still rejects.
const OLLAMA_ARG_SYNONYMS_BY_TOOL: Partial<Record<OllamaToolName, Record<string, string[]>>> = {
  // Paging aliases are load-bearing, not politeness. `tool_help` and the
  // generated resources/Tools.md tell every model to page with `offset`/`limit`
  // (that IS the vocabulary the MCP read_file honours), while this lane's
  // native schema declares startLine/endLine/maxLines. Unaliased, `offset` was
  // accepted by validation and silently DROPPED by the executor, so every
  // "next page" re-returned lines 1-N — identical bytes the repeat guard then
  // correctly scored as a loop. The snake_case forms are worse: they normalize
  // to their camelCase twin at edit distance ZERO and were still rejected, one
  // per turn, burning three of the four ceiling turns on a single call.
  read_file: {
    path: ['file_path'],
    startLine: ['start_line', 'offset', 'lineStart'],
    endLine: ['end_line', 'lineEnd'],
    maxLines: ['max_lines', 'limit']
  },
  list_directory: { path: ['directory'] },
  find_files: {
    pattern: ['patterns', 'glob', 'globs'],
    maxResults: ['max_results'],
    includeHidden: ['include_hidden']
  },
  workspace_search: {
    query: ['pattern'],
    maxResults: ['max_results'],
    contextLines: ['context_lines']
  },
  git_blame: {
    path: ['file'],
    startLine: ['start_line', 'offset', 'lineStart'],
    endLine: ['end_line', 'lineEnd'],
    maxLines: ['max_lines', 'limit']
  },
  write_file: { path: ['file_path'] },
  replace: {
    path: ['file_path'],
    old_string: ['oldString'],
    new_string: ['newString']
  },
  create_directory: { path: ['directory'] },
  delete_path: { path: ['file', 'directory', 'file_path'] },
  move_path: {
    from: ['source', 'sourcePath', 'path'],
    to: ['destination', 'destinationPath', 'target']
  },
  rename_path: {
    path: ['from', 'source'],
    newName: ['name']
  },
  apply_patch: { patch: ['diff'] },
  todo_write: { todos: ['items'] }
}

function ollamaArgPresent(
  toolName: OllamaToolName,
  args: Record<string, unknown>,
  field: string
): boolean {
  for (const key of [field, ...(OLLAMA_ARG_SYNONYMS_BY_TOOL[toolName]?.[field] || [])]) {
    const value = args[key]
    if (value === undefined || value === null) continue
    if (typeof value === 'string' && value.trim().length === 0) continue
    if (
      Array.isArray(value) &&
      value.every(
        (item) =>
          item === undefined ||
          item === null ||
          (typeof item === 'string' && item.trim().length === 0)
      )
    ) {
      continue
    }
    return true
  }
  return false
}

// Resolve an argument value through the tool's synonyms (first non-null key wins).
function ollamaResolvedArgValue(
  toolName: OllamaToolName,
  args: Record<string, unknown>,
  field: string
): unknown {
  for (const key of [field, ...(OLLAMA_ARG_SYNONYMS_BY_TOOL[toolName]?.[field] || [])]) {
    const value = args[key]
    if (value !== undefined && value !== null) return value
  }
  return undefined
}

function ollamaArgTypeMatches(expected: 'string' | 'array', value: unknown): boolean {
  return expected === 'array' ? Array.isArray(value) : typeof value === 'string'
}

// Curated (tool → field → type) checks for load-bearing args where a wrong type
// is unambiguously fatal at execution. Deliberately narrow: only fields with NO
// string-or-array synonym variance (e.g. find_files' pattern accepts a glob
// LIST via the `globs` synonym, so it is intentionally absent) — a pre-execution
// gate must never false-positive a call the executor would run. Presence/required
// is handled separately; this only fires on a PRESENT arg of the wrong shape.
const OLLAMA_ARG_TYPE_CHECKS: Partial<Record<OllamaToolName, Record<string, 'string' | 'array'>>> =
  {
    read_file: { path: 'string' },
    write_file: { path: 'string', content: 'string' },
    replace: { path: 'string', old_string: 'string', new_string: 'string' },
    create_directory: { path: 'string' },
    delete_path: { path: 'string' },
    move_path: { from: 'string', to: 'string' },
    rename_path: { path: 'string', newName: 'string' },
    run_shell_command: { command: 'string' },
    workspace_search: { query: 'string' },
    delegate_to_subthread: { provider: 'string', prompt: 'string', subThreadId: 'string' },
    delegate_wave: { workers: 'array' },
    ultra_task: { task: 'string' },
    read_subthread_result: { subThreadId: 'string' },
    cancel_subthread: { subThreadId: 'string' },
    claim_fleet_wave: { waveId: 'string' },
    todo_write: { todos: 'array' },
    blackboard_post: {
      key: 'string',
      value: 'string',
      attachmentIds: 'array',
      workspaceImagePaths: 'array'
    },
    blackboard_read: { ids: 'array', keys: 'array' },
    blackboard_delete: { ids: 'array', keys: 'array' }
  }

function ollamaArgValueAbsent(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string' && value.trim().length === 0) return true
  if (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item === undefined ||
        item === null ||
        (typeof item === 'string' && item.trim().length === 0)
    )
  ) {
    return true
  }
  return false
}

/**
 * Host-side soft coerce before validate/execute: copy non-empty synonym values
 * onto canonical schema keys, promote intent aliases, and wrap single-string
 * blackboard selectors into arrays. Does not invent missing values.
 */
export function canonicalizeOllamaToolArguments(
  toolName: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  if (toolName === OLLAMA_TOOL_HELP_NAME) return args
  if (!OLLAMA_KNOWN_TOOL_NAMES.has(toolName as OllamaToolName)) return args
  const typedToolName = toolName as OllamaToolName
  const out: Record<string, unknown> = { ...args }

  const synonyms = OLLAMA_ARG_SYNONYMS_BY_TOOL[typedToolName]
  if (synonyms) {
    for (const [canonical, aliases] of Object.entries(synonyms)) {
      if (!ollamaArgValueAbsent(out[canonical])) continue
      for (const alias of aliases) {
        if (ollamaArgValueAbsent(out[alias])) continue
        out[canonical] = out[alias]
        break
      }
    }
  }

  if (ollamaArgValueAbsent(out.intent)) {
    for (const alias of ['summary', 'reason', 'description'] as const) {
      const value = out[alias]
      if (typeof value === 'string' && value.trim().length > 0) {
        out.intent = value
        break
      }
    }
  }

  if (typedToolName === 'blackboard_read' || typedToolName === 'blackboard_delete') {
    for (const field of ['ids', 'keys'] as const) {
      const value = out[field]
      if (typeof value === 'string' && value.trim().length > 0) {
        out[field] = [value.trim()]
      }
    }
  }

  return out
}

/**
 * Validate a tool call's arguments against the tool's declared schema BEFORE
 * execution — specifically the required fields (the tools declare no enums).
 * Conservative by design: only catalog tools with a known schema are checked,
 * required fields are synonym-tolerant, and a genuinely-missing field yields a
 * SPECIFIC, repairable message ("missing required argument: path"). This turns a
 * malformed call into a narrow repair prompt (see the run loop) instead of a
 * deep, unhelpful executor error the model can't distinguish from a real failure.
 *
 * The `intent` field is checked through the executor's own `ollamaToolIntent`
 * (intent/summary/reason/description) so the validator and the runtime
 * `assertOllamaMutationIntent` gate agree exactly — a mutation call that supplies
 * `reason:"…"` instead of `intent:"…"` must NOT be flagged, or we'd reject a call
 * the executor would happily run.
 */
function ollamaArgEditDistance(a: string, b: string): number {
  if (!a) return b.length
  if (!b) return a.length
  const matrix: number[][] = []
  for (let i = 0; i <= a.length; i++) matrix[i] = [i]
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      )
    }
  }
  return matrix[a.length][b.length]
}

export function validateOllamaToolArguments(
  toolName: string,
  args: Record<string, unknown>
): { ok: true } | { ok: false; message: string } {
  if (toolName === OLLAMA_TOOL_HELP_NAME) return { ok: true }
  if (!OLLAMA_KNOWN_TOOL_NAMES.has(toolName as OllamaToolName)) return { ok: true }
  const typedToolName = toolName as OllamaToolName
  const { required, properties } = ollamaNativeToolParameters(typedToolName)
  const missing = required.filter((field) => {
    if (field === 'intent' && !ollamaToolIntent(args)) {
      args.intent = 'Local model action'
    }
    return field === 'intent'
      ? !ollamaToolIntent(args)
      : !ollamaArgPresent(typedToolName, args, field)
  })
  if (missing.length > 0) {
    const fields = missing.join(', ')
    const examples = missing
      .slice(0, 2)
      .map((field) => {
        const prop = properties[field] as any
        let val = '"..."'
        if (prop?.type === 'string') val = '"example"'
        if (prop?.type === 'number') val = '1'
        if (prop?.type === 'boolean') val = 'true'
        if (prop?.type === 'array') val = '["example"]'
        return `"${field}": ${val}`
      })
      .join(', ')
    const hint = examples ? ` (e.g. {${examples}})` : ''
    return {
      ok: false,
      message: `Your ${toolName} call is missing required argument${
        missing.length > 1 ? 's' : ''
      }: ${fields}. Re-issue the ${toolName} tool call with ${missing
        .map((field) => `"${field}"`)
        .join(', ')} set.${hint}`
    }
  }

  const synonyms = OLLAMA_ARG_SYNONYMS_BY_TOOL[typedToolName] || {}
  const synonymAliases = Object.values(synonyms).flat()
  const validKeys = new Set([
    ...Object.keys(properties),
    ...synonymAliases,
    'intent',
    'summary',
    'reason',
    'description'
  ])
  const suppliedKeys = Object.keys(args)
  const unknownKeys = suppliedKeys.filter((k) => !validKeys.has(k))

  if (unknownKeys.length > 0) {
    const validCanonicalKeys = Object.keys(properties)
    for (const unknown of unknownKeys) {
      let closestMatch = ''
      let minDistance = Infinity
      for (const valid of validCanonicalKeys) {
        const distWithoutSeparators = ollamaArgEditDistance(
          unknown.toLowerCase().replace(/[_-]/g, ''),
          valid.toLowerCase().replace(/[_-]/g, '')
        )
        if (distWithoutSeparators < minDistance && distWithoutSeparators <= 2) {
          minDistance = distWithoutSeparators
          closestMatch = valid
        }
      }
      if (!closestMatch) {
        for (const valid of validCanonicalKeys) {
          const dist = ollamaArgEditDistance(unknown.toLowerCase(), valid.toLowerCase())
          if (dist < minDistance && dist <= 3) {
            minDistance = dist
            closestMatch = valid
          }
        }
      }
      if (closestMatch) {
        return {
          ok: false,
          message: `Your ${toolName} call included an unknown argument "${unknown}". Did you mean "${closestMatch}"?`
        }
      }
    }
  }
  const typeChecks = OLLAMA_ARG_TYPE_CHECKS[typedToolName]
  if (typeChecks) {
    for (const [field, expected] of Object.entries(typeChecks)) {
      const value = ollamaResolvedArgValue(typedToolName, args, field)
      if (value === undefined) continue
      if (!ollamaArgTypeMatches(expected, value)) {
        const got = Array.isArray(value) ? 'a list' : `a ${typeof value}`
        return {
          ok: false,
          message: `Your ${toolName} call has the wrong type for "${field}": it must be ${
            expected === 'array' ? 'a list' : `a ${expected}`
          }, but you sent ${got}. Re-issue the ${toolName} tool call with "${field}" as ${
            expected === 'array' ? 'a list' : `a ${expected}`
          }.`
        }
      }
    }
  }
  return { ok: true }
}

async function runOllamaChatTurn(input: {
  baseUrl: string
  model: string
  apiKey?: string | null
  cloudModel?: boolean
  messages: OllamaChatMessage[]
  signal: AbortSignal
  tools?: OllamaNativeToolDefinition[]
  temperature?: number
  jsonToolFallback?: boolean
  think?: OllamaThinkingSetting
  numCtx?: number
  numPredict?: number
  keepAlive?: string
  toolProtocolEnabled?: boolean
  availableToolNames?: string[]
  // Exact compact callable names used by constrained decoding. Hidden target
  // names live inside capability_invoke arguments rather than this enum.
  formatToolNames?: string[]
  /** Exact pre-resolved first-turn request body from OllamaFinalLaunchPlan. */
  request?: Record<string, unknown>
  launchAuthorized?: OllamaTransportLaunchAuthority
  onRetry?: (input: OllamaChatRetryCallbackInput) => void
  onRequestAttempted?: () => void
  /** First valid model output proves the carrying steer was admitted. */
  onProviderResponseEvidence?: () => void
  retryTransportFailures?: boolean
  onContentDelta?: (input: OllamaChatTurnStreamCallbackInput) => void
  onThinkingUpdate?: (input: OllamaChatTurnThinkingCallbackInput) => void
  onGeneratedOutputChars?: (chars: number) => void
}): Promise<OllamaChatTurnResult> {
  const options: Record<string, unknown> = {
    temperature: input.temperature ?? 0.2
  }
  if (typeof input.numCtx === 'number' && Number.isFinite(input.numCtx)) {
    options.num_ctx = Math.max(1024, Math.trunc(input.numCtx))
  }
  if (typeof input.numPredict === 'number' && Number.isFinite(input.numPredict)) {
    options.num_predict = Math.max(1, Math.trunc(input.numPredict))
  }
  const response = await fetchOllamaChatResponseWithRetry({
    baseUrl: input.baseUrl,
    apiKey: input.apiKey,
    signal: input.signal,
    launchAuthorized: input.launchAuthorized,
    onRetry: input.onRetry,
    onRequestAttempted: input.onRequestAttempted,
    retryTransportFailures: input.retryTransportFailures,
    request: input.request ?? {
      model: input.model,
      stream: true,
      messages: input.messages,
      ...(input.tools && input.tools.length ? { tools: input.tools } : {}),
      // Constrained decoding: on the json-tool-fallback path, pass a JSON SCHEMA
      // (envelope + tool-name enum) as `format`, not the bare 'json' string — the
      // model then cannot emit a wrong wrapper key or an invalid tool name.
      ...(input.jsonToolFallback
        ? {
            // Grammar and direct advertisement share the same immutable profile;
            // capability_invoke carries hidden target names as ordinary args.
            format: input.formatToolNames?.length
              ? ollamaToolCallFormatSchema(input.formatToolNames)
              : input.availableToolNames?.length
                ? ollamaToolCallFormatSchema(input.availableToolNames)
                : 'json'
          }
        : {}),
      ...(input.think !== undefined ? { think: input.think } : {}),
      ...(input.keepAlive ? { keep_alive: input.keepAlive } : {}),
      options
    }
  })

  if (!response.ok) {
    let detail = ''
    try {
      const body = (await response.text()).slice(0, 2_000)
      const parsed = JSON.parse(body) as { error?: unknown; message?: unknown }
      const candidate = parsed.error ?? parsed.message
      if (typeof candidate === 'string') detail = candidate.trim().slice(0, 500)
    } catch {
      // The HTTP status remains actionable when an older daemon sends no JSON.
    }
    const message =
      input.cloudModel && response.status === 401
        ? 'Ollama Cloud authentication failed. Replace the API key or run `ollama signin` in Settings → Providers, then refresh models.'
        : `Ollama chat failed with HTTP ${response.status}.${detail ? ` ${detail}` : ''}`
    if (OLLAMA_DEFINITIVE_REQUEST_REJECTION_STATUSES.has(response.status)) {
      throw new OllamaChatRejectedBeforeAdmissionError(message)
    }
    throw new Error(message)
  }
  if (!response.body) {
    throw new Error('Ollama chat returned no response body.')
  }

  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let pendingStreamContent = ''
  let streamedContent = ''
  let thinking = ''
  let streamedThinking = ''
  const toolCalls: OllamaToolRequest[] = []
  const droppedNativeToolNames: string[] = []
  let lastDone: OllamaChatChunk | null = null
  const parseErrors: string[] = []
  const handleChunk = (chunk: OllamaChatChunk) => {
    if (chunk.error) {
      throw new Error(chunk.error)
    }
    const contentDelta = chunk.message?.content || ''
    const thinkingDelta = chunk.message?.thinking || ''
    const generatedOutputChars =
      contentDelta.length + thinkingDelta.length + visiblePayloadChars(chunk.message?.tool_calls)
    if (generatedOutputChars > 0) {
      input.onProviderResponseEvidence?.()
      input.onGeneratedOutputChars?.(generatedOutputChars)
    }
    content += contentDelta
    if (contentDelta && input.onContentDelta) {
      pendingStreamContent += contentDelta
      if (
        shouldReleaseOllamaContentDelta({
          content,
          pending: pendingStreamContent,
          streamed: streamedContent,
          jsonToolFallback: input.jsonToolFallback === true,
          toolProtocolEnabled: input.toolProtocolEnabled === true,
          availableToolNames: input.availableToolNames || []
        })
      ) {
        const delta = pendingStreamContent
        pendingStreamContent = ''
        streamedContent += delta
        input.onContentDelta({ delta, content, chunk })
      }
    }
    thinking += thinkingDelta
    if (
      thinkingDelta &&
      input.onThinkingUpdate &&
      shouldReleaseOllamaThinkingUpdate({
        thinking,
        streamedContent,
        toolProtocolEnabled: input.toolProtocolEnabled === true
      })
    ) {
      const delta = thinking.slice(streamedThinking.length)
      if (delta) {
        streamedThinking = thinking
        input.onThinkingUpdate({ delta, thinking, content, chunk })
      }
    }
    for (const call of chunk.message?.tool_calls || []) {
      const normalized = normalizeOllamaNativeToolCall(call, input.availableToolNames)
      if (normalized) {
        toolCalls.push(normalized)
      } else {
        // Hallucinated / unknown tool name — record it so the run loop can send a
        // specific repair rather than silently dropping the call and misreading
        // the turn as empty/reasoning-only.
        const droppedName = typeof call.function?.name === 'string' ? call.function.name.trim() : ''
        if (droppedName) droppedNativeToolNames.push(droppedName)
      }
    }
    if (chunk.done) {
      lastDone = chunk
    }
  }
  const handleLine = (line: string) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let parsed: OllamaChatChunk
    try {
      parsed = JSON.parse(trimmed) as OllamaChatChunk
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      parseErrors.push(`Malformed Ollama stream chunk ignored: ${message}`)
      return
    }
    handleChunk(parsed)
  }

  for await (const value of response.body as any as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) {
      handleLine(line)
    }
  }
  const trailing = buffer.trim()
  if (trailing) {
    handleLine(trailing)
  }
  if (!lastDone) {
    throw new Error('Ollama chat stream ended before its terminal done chunk.')
  }
  return {
    content,
    thinking,
    toolCalls,
    droppedNativeToolNames,
    lastDone,
    parseErrors,
    streamedContent,
    streamedThinking
  }
}

export async function runOllamaProvider(
  deps: OllamaProviderDeps,
  event: Electron.IpcMainInvokeEvent,
  payload: AgentRunPayload,
  route: AgentRunRoute
): Promise<void> {
  const settings = deps.getSettings()
  const ultraTaskDelegationAutoAllow = hasUltraTaskDelegationAutoAllow(payload.effectivePermissions)
  const baseUrl = normalizeOllamaBaseUrl(settings.ollamaBaseUrl)
  const cloudApiKey = deps.getCloudApiKey?.() || null
  const controller = new AbortController()
  let memoryMonitor: ReturnType<typeof createOllamaMemoryMonitor> | null = null
  let terminalStatus: RunSessionStatus = 'failed'
  let terminalProjectionStarted = false
  let directCloudRun = false
  // Captured after launch so the catch path can unload on transport/OOM failure.
  let launchedModel: string | null = null
  deps.runManager.attachAbortController(route.appRunId!, controller)
  const launchAuthorized = (): boolean =>
    !controller.signal.aborted && deps.runManager.canAdmitTransport(route.appRunId, true)
  // The launch plan's model list, so its show read can key on the tag's digest.
  let launchModels: readonly OllamaModelInfo[] = []
  const reportWorkingTokenUsage = (stats: Record<string, unknown>): void => {
    try {
      deps.reportWorkingTokenUsage?.(stats, {
        ensembleRun: Boolean(payload.ensembleRun),
        route
      })
    } catch {
      // Ephemeral display telemetry must never change the provider outcome.
    }
  }

  try {
    const launchPlan = await resolveOllamaFinalLaunchPlan(
      {
        baseUrl,
        directCloudApiBaseUrl: cloudApiKey ? OLLAMA_CLOUD_API_BASE_URL : null,
        requestedModel: payload.model,
        configuredDefaultModel: settings.ollamaDefaultModel,
        prompt: payload.prompt,
        scope: payload.scope,
        workspacePath: payload.workspace,
        toolExecutionAvailable: Boolean(deps.executeTool),
        mcpToolsPolicy: settings.agenticServices?.mcpTools,
        configuredNetworkAccess: settings.agenticServices?.networkAccess,
        effectiveNetworkAccess: payload.effectivePermissions?.networkAccess,
        readOnly: payload.effectivePermissions?.readOnly === true,
        plan: payload.effectivePermissions?.presetId === 'plan',
        ultraTaskDelegationAutoAllow,
        ollamaRunProfile: payload.ollamaRunProfile,
        reasoningEffort: payload.reasoningEffort,
        taskWraithMcpAdvertised: payload.taskWraithMcpAdvertised,
        taskWraithMcpProfileId: payload.taskWraithMcpProfileId,
        chatId: route.appChatId || payload.appChatId,
        ensemble: {
          enabled: Boolean(payload.ensembleRun),
          participantId: payload.ensembleRun?.participantId,
          contextChars: payload.ensembleRun?.ensembleContextChars,
          contextTurns: payload.ensembleRun?.ensembleContextTurns
        }
      },
      {
        loadInstalledModels: async () =>
          (launchModels = await fetchOllamaRunModels(
            { ...settings, ollamaBaseUrl: baseUrl },
            { signal: controller.signal, launchAuthorized, cloudApiKey },
            payload.model
          )),
        loadModelShow: (model, transport) =>
          fetchOllamaRunModelShow(transport.baseUrl, transport.wireModel, {
            signal: controller.signal,
            launchAuthorized,
            digest: launchModels.find((entry) => ollamaModelIdsMatch(entry.id, model))?.digest,
            ...(transport.directCloudApi ? { apiKey: cloudApiKey } : {})
          }),
        modelLabel: humanizeOllamaModelId,
        buildNativeToolDefinitions: (input) =>
          ollamaNativeToolDefinitions('provider_parity', input),
        getSessionMemory: (chatId, memoryKey) => deps.getOllamaSessionMemory?.(chatId, memoryKey),
        prepareEnsemblePrompt: prepareOllamaEnsemblePromptForRuntime,
        buildWorkspaceIndexBlock: buildOllamaWorkspaceIndexBlock,
        buildOpeningMessages: buildOllamaOpeningMessages,
        resolveNumCtx: resolveOllamaNumCtx
      }
    )
    if (!launchPlan) {
      terminalStatus = 'failed'
      terminalProjectionStarted = true
      deps.sendAgentCompatError(
        event.sender,
        'ollama',
        cloudApiKey
          ? 'No runnable Ollama Cloud model was returned for this API key. Check the key and account plan in Settings → Providers, or install a local model.'
          : 'Ollama is reachable, but no local model is installed. Open Settings → Providers → Ollama models for the verified pull/run commands (or start with `ollama pull llama3.2:3b`), then refresh models.',
        route
      )
      deps.sendAgentCompatExit(event.sender, 'ollama', 1, route)
      return
    }
    const {
      installedModels: models,
      model,
      wireModel,
      directCloudApi,
      baseUrl: transportBaseUrl,
      modelLabel,
      toolProtocolEnabled,
      toolControlTier,
      runProfile,
      nativeToolsSupported,
      oneToolAtATime,
      ultraTaskDelegationAutoAllow: plannedUltraTaskDelegationAutoAllow,
      nativeToolDefinitions: nativeToolDefs,
      availableToolNames,
      formatToolNames,
      temperature: modelTemperature,
      thinkingLevel,
      harnessEnabled
    } = launchPlan
    const cloudModel = isOllamaCloudModelId(model)
    directCloudRun = directCloudApi
    launchedModel = cloudModel ? null : model
    const modelInfo = launchPlan.modelManifest.merged
    const requestedImagePaths = payload.imagePaths || []
    const exactModelSupportsVision = ollamaModelShowSupportsVision(launchPlan.modelManifest.show)
    let imageAttachmentWarning: string | null = null
    let toolImageWarningSent = false
    let imageAttachmentBase64: string[] = []
    if (requestedImagePaths.length > 0) {
      if (exactModelSupportsVision) {
        imageAttachmentBase64 = await loadOllamaImageAttachmentBase64(
          requestedImagePaths,
          deps.readImageAttachment
        )
      } else {
        const noun = requestedImagePaths.length === 1 ? 'image' : 'images'
        imageAttachmentWarning =
          `${modelLabel}'s exact /api/show response did not advertise the vision capability, ` +
          `so the ${requestedImagePaths.length} attached ${noun} will not be sent to Ollama. ` +
          'Continuing with the text request only.'
      }
    }
    // Tool-result truncation scales to the daemon-measured window (bounded by
    // the profile cap); an unmeasured window keeps the conservative floor.
    const toolResultLimits = resolveOllamaToolResultLimits({
      measuredContextTokens: modelInfo?.contextLength,
      contextCapTokens: runProfile.contextCapTokens
    })
    // Defined only when the daemon measured this model's window; transcript
    // compression then keys on real context pressure instead of a turn cadence.
    const measuredRuntimeContextTokens =
      typeof modelInfo?.contextLength === 'number' && modelInfo.contextLength > 0
        ? resolveOllamaRuntimeContextLimit({
            modelInfo,
            contextCapTokens: runProfile.contextCapTokens
          })
        : undefined
    const ensembleRun = Boolean(payload.ensembleRun)
    const currentRequestExcerpt = boundOllamaStickyAskExcerpt(
      extractOllamaStickyAskText(launchPlan.userPrompt)
    )
    const stickyRetryOptions: OllamaRetryPromptOptions = {
      ensembleRun,
      currentRequestExcerpt: currentRequestExcerpt || undefined
    }
    const chatId = route.appChatId || payload.appChatId
    const memoryKey = launchPlan.memoryKey ?? undefined
    let sessionMemory = JSON.parse(JSON.stringify(launchPlan.sessionMemory)) as OllamaSessionMemory
    const messages = JSON.parse(JSON.stringify(launchPlan.openingMessages)) as OllamaChatMessage[]
    const retainedToolImageMessages: OllamaChatMessage[] = []
    if (imageAttachmentBase64.length > 0) {
      const initialUserMessage = messages.find((message) => message.role === 'user')
      if (!initialUserMessage) {
        throw new OllamaImageAttachmentError(
          'Ollama could not bind the image attachment batch to the initial user message. The run was not dispatched with the images silently omitted.'
        )
      }
      initialUserMessage.images = imageAttachmentBase64
    }
    const firstRequest: Record<string, unknown> = {
      ...launchPlan.firstRequest,
      // Share the exact turn-0 array rather than duplicating a potentially
      // large base64 image batch. The request is serialized before this array can be
      // extended by a later tool turn.
      messages
    }
    // Turn-0 wire capture: the host-constructed system/user/kickoff messages
    // as the first /api/chat request will carry them. Later requests in the
    // tool loop append tool results to this same array; the turn-0 shape is
    // the host-authored part worth evidencing. The second user message, when
    // present, is the harness kickoff (see buildOllamaOpeningMessages).
    {
      let userMessagesSeen = 0
      for (const message of messages) {
        const isKickoff = message.role === 'user' && userMessagesSeen > 0
        if (message.role === 'user') userMessagesSeen += 1
        emitWirePromptCapture({
          appRunId: route.appRunId,
          appChatId: chatId,
          provider: 'ollama',
          transport: 'ollama-api',
          part: isKickoff ? 'kickoff' : message.role,
          text: message.content,
          transforms:
            message.role === 'system'
              ? ['local tool system prompt + capability gateway + workspace index block']
              : isKickoff
                ? ['harness kickoff construction']
                : message.images?.length
                  ? ['base64 image array appended after exact /api/show vision negotiation']
                  : []
        })
      }
    }
    // Cache the daemon's own context length for this model, keyed on the plain
    // model id (not the preflight key, which folds in a digest). Recorded on every
    // run rather than only inside the preflight gate below, because that gate is
    // one-shot per model+digest and a model whose preflight already ran would
    // otherwise never publish its window. The implementation writes only on change.
    deps.recordOllamaModelContextTokens?.(model, modelInfo?.contextLength)
    const preflightKey = ollamaModelPreflightKey(model, modelInfo)
    if (
      shouldRunOllamaModelPreflight(settings.ollamaModelPreflightAt, preflightKey) &&
      deps.emitOllamaModelPreflight
    ) {
      const preflight = evaluateOllamaModelPreflight({
        modelId: model,
        modelLabel,
        modelInfo,
        installedModelIds: models.map((entry) => entry.id),
        totalMemoryBytes: deps.getTotalMemoryBytes?.() || 16 * 1024 ** 3
      })
      deps.emitOllamaModelPreflight(event.sender, preflight, route)
      deps.markOllamaModelPreflightComplete?.(preflightKey)
    }
    if (!cloudModel) {
      memoryMonitor = createOllamaMemoryMonitor()
      memoryMonitor.start()
    }

    // The warnings read the capability contract through provider-generic code;
    // marking the call lets that read reuse the catalog this launch just read.
    await withinOllamaRunReads(() =>
      deps.emitProviderCapabilityWarnings?.(
        event.sender,
        'ollama',
        payload.workspace,
        // Tier retirement (2026-07): report the run's actual permission role, not a
        // hardcoded 'plan' — Ollama now honors Plan/Ask/Accept Edits/Full Access like
        // every provider, so capability warnings must reflect the real posture.
        payload.approvalMode || 'default',
        route
      )
    )

    deps.sendAgentCompatLine(
      event.sender,
      'ollama',
      {
        type: 'init',
        session_id: `ollama://${model}`,
        model,
        modelLabel,
        timestamp: new Date().toISOString()
      },
      route
    )
    if (imageAttachmentWarning) {
      deps.sendAgentCompatLine(
        event.sender,
        'ollama',
        {
          type: 'provider_warning',
          id: 'ollama-image-attachments-no-vision',
          severity: 'warning',
          title: 'Ollama model does not advertise vision',
          message: imageAttachmentWarning
        },
        route
      )
    }

    let harnessState: OllamaHarnessRunState = createOllamaHarnessRunState()
    let lastDone: OllamaChatChunk | null = null
    let runUsageStats: Record<string, unknown> | undefined
    let estimatedOutputChars = 0
    const reportGeneratedOutputChars = (chars: number): void => {
      if (!Number.isFinite(chars) || chars <= 0) return
      estimatedOutputChars += chars
      reportWorkingTokenUsage(buildEstimatedStreamUsage({ outputChars: estimatedOutputChars }))
    }
    let toolCallCount = 0
    // Retry ceiling: a local model can get stuck emitting empty / malformed /
    // reasoning-only / arg-invalid turns and receive nudge after nudge forever
    // (the loop below has no natural cap). Count CONSECUTIVE non-productive turns
    // and finalize gracefully after this many, instead of looping until the user
    // cancels. Reset to 0 whenever the model does something productive (a tool
    // executes, or it answers).
    let consecutiveNonProductiveTurns = 0
    // Budget-truncated turns forgiven so far. See
    // OLLAMA_MAX_FORGIVEN_TRUNCATED_TURNS.
    let truncatedTurnsForgiven = 0
    let forceJsonToolFallback =
      toolProtocolEnabled && (!nativeToolsSupported || runProfile.protocolMode === 'json_only')
    // Per-run (toolName+args) → result-signature store for the
    // repeated-tool-call guard: a model that re-issues an identical call
    // with an unchanged result gets a redirect instead of the re-dumped
    // output, so it stops burning its tool-loop budget re-reading files.
    const toolCallSignatures = new Map<string, OllamaToolCallSignatureEntry>()
    // Bumped on every transcript compression; lets the repeat guard tell
    // "still in context" apart from "compacted away" (see the entry type).
    let compressionEpoch = 0
    // Identical-failure streak for the runaway breaker (see
    // OLLAMA_MAX_CONSECUTIVE_IDENTICAL_TOOL_FAILURES). Keyed on tool name +
    // the failure output's head so the same tool failing with a NEW error —
    // real iteration — restarts the streak. Spans turns; any success clears.
    let lastToolFailureKey: string | null = null
    let identicalToolFailureStreak = 0
    // Key-independent failure count, cleared by any success. See
    // OLLAMA_MAX_CONSECUTIVE_TOOL_FAILURES.
    let consecutiveToolFailures = 0
    const emitOllamaContent = (text: string): void => {
      if (!text) return
      deps.sendAgentCompatLine(
        event.sender,
        'ollama',
        {
          type: 'content',
          text,
          model,
          modelLabel,
          timestamp: new Date().toISOString()
        },
        route
      )
    }
    const unstreamedOllamaContent = (text: string, streamed: string): string => {
      if (!streamed) return text
      if (text === streamed) return ''
      if (text === streamed.trimEnd()) return ''
      if (text.startsWith(streamed)) return text.slice(streamed.length)
      const trimmedStreamed = streamed.trimEnd()
      if (trimmedStreamed && text.startsWith(trimmedStreamed)) {
        return text.slice(trimmedStreamed.length).trimStart()
      }
      return text
    }
    for (let turnIndex = 0; ; turnIndex += 1) {
      assertOllamaTransportLaunchAuthorized(controller.signal, launchAuthorized)
      // Named Ollama Cloud seats are exempt: reasoning-only turns there are
      // not a stuck local-model loop, and the ceiling's panel-defer text is a
      // false stop. Local models and other Cloud rows still finalize here.
      if (
        ollamaToolLoopRetryCeilingEnabled(model) &&
        consecutiveNonProductiveTurns >= OLLAMA_MAX_CONSECUTIVE_NON_PRODUCTIVE_TURNS
      ) {
        emitOllamaContent(ollamaCeilingFinalizeContent(stickyRetryOptions))
        break
      }
      const jsonToolFallback =
        turnIndex === 0
          ? Object.prototype.hasOwnProperty.call(firstRequest, 'format')
          : forceJsonToolFallback ||
            runProfile.protocolMode === 'json_fallback' ||
            (nativeToolDefs.length === 0 &&
              toolProtocolEnabled &&
              ollamaPrefersJsonToolProtocol(model, modelInfo))
      const numPredict = resolveOllamaTurnNumPredict({
        toolCallCount,
        thinkingLevel,
        profile: runProfile
      })
      const reasoningId = `ollama-thinking-${route.appRunId || 'run'}-${turnIndex}`
      let streamedThinkingStarted = false
      let streamedThinkingText = ''
      const emitOllamaThinkingUpdate = (thinkingText: string): void => {
        if (!thinkingText) return
        if (!streamedThinkingStarted) {
          deps.sendAgentCompatLine(
            event.sender,
            'ollama',
            {
              type: 'tool_use',
              tool_id: reasoningId,
              tool_name: 'ollama_thinking',
              kind: 'think',
              parameters: { title: 'Thinking' },
              provider: 'ollama',
              server: OLLAMA_LOCAL_TOOL_SERVER
            },
            route
          )
          streamedThinkingStarted = true
        }
        streamedThinkingText = thinkingText
        deps.sendAgentCompatLine(
          event.sender,
          'ollama',
          {
            type: 'tool_result',
            tool_id: reasoningId,
            tool_name: 'ollama_thinking',
            status: 'success',
            output: thinkingText,
            provider: 'ollama',
            server: OLLAMA_LOCAL_TOOL_SERVER
          },
          route
        )
      }
      // Mid-turn steering (broker-injection): text the SteeringOrchestrator
      // armed on this run's session is reserved here — the last seam before
      // the request body is composed — and delivered as a framed user
      // message the model reads this very call. Turn 0 is skipped because
      // its request is the pre-resolved `firstRequest`, whose message list was
      // snapshotted at compose time; reserving there would
      // claim text the outgoing body cannot carry. Text never reserved here
      // stays owned by the durable boundary queue.
      let steerReservation: LiveSteerReservation | null = null
      if (turnIndex > 0 && route.appRunId) {
        steerReservation = deps.reservePendingSteerText?.(route.appRunId) || null
        const pendingSteerText = steerReservation?.text
        if (pendingSteerText) {
          messages.push({ role: 'user', content: formatSteeringInjection(pendingSteerText) })
        }
      }
      let turn: OllamaChatTurnResult
      let steerRequestAttempted = false
      const commitSteerOnResponseEvidence = (): void => {
        if (!steerReservation) return
        steerReservation.commit()
        steerReservation = null
      }
      try {
        turn = await runOllamaChatTurn({
          baseUrl: transportBaseUrl,
          model: wireModel,
          cloudModel,
          ...(directCloudApi ? { apiKey: cloudApiKey } : {}),
          messages,
          signal: controller.signal,
          tools: jsonToolFallback ? [] : nativeToolDefs,
          jsonToolFallback,
          ...(modelTemperature != null ? { temperature: modelTemperature } : {}),
          ...(thinkingLevel !== null ? { think: thinkingLevel } : {}),
          numCtx: resolveOllamaNumCtx({
            messages,
            tools: jsonToolFallback ? [] : nativeToolDefs,
            modelInfo,
            contextCapTokens: runProfile.contextCapTokens,
            reserveTokens: runProfile.numPredictFinal
          }),
          ...(numPredict ? { numPredict } : {}),
          ...(runProfile.keepAlive ? { keepAlive: runProfile.keepAlive } : {}),
          toolProtocolEnabled,
          availableToolNames,
          formatToolNames,
          request: turnIndex === 0 ? firstRequest : undefined,
          launchAuthorized,
          onRetry: ({ attempt, maxAttempts, delayMs, error }) => {
            deps.sendAgentCompatLine(
              event.sender,
              'ollama',
              {
                type: 'provider_warning',
                id: 'ollama-chat-transport-retry',
                severity: 'warning',
                title: 'Retrying Ollama connection',
                message: `Ollama dropped the ${directCloudApi ? 'Cloud' : 'local'} chat request (${error}). Retrying ${attempt + 1}/${maxAttempts} in ${delayMs}ms.`
              },
              route
            )
          },
          onRequestAttempted: () => {
            steerRequestAttempted = true
          },
          onProviderResponseEvidence: commitSteerOnResponseEvidence,
          // A dropped response cannot tell us whether Ollama admitted the
          // request. Replaying a turn that carries a steer could inject the
          // same instruction twice, so leave that receipt ambiguous instead
          // of using the ordinary transport retry loop.
          retryTransportFailures: !steerReservation,
          onContentDelta: ({ delta }) => {
            emitOllamaContent(delta)
          },
          onThinkingUpdate: ({ thinking }) => {
            emitOllamaThinkingUpdate(thinking)
          },
          onGeneratedOutputChars: reportGeneratedOutputChars
        })
        commitSteerOnResponseEvidence()
      } catch (error) {
        if (!steerRequestAttempted || error instanceof OllamaChatRejectedBeforeAdmissionError) {
          steerReservation?.rollback()
        } else {
          steerReservation?.ambiguous(
            `Ollama steering request failed after admission became uncertain: ${
              error instanceof Error ? error.message : String(error)
            }`
          )
        }
        throw error
      }
      // A response body can resolve re-entrantly with Stop/history-clear
      // projection. Re-check the exact run before interpreting that resolved
      // turn or dispatching any tool it requested.
      assertOllamaTransportLaunchAuthorized(controller.signal, launchAuthorized)
      for (const parseError of turn.parseErrors.slice(0, 3)) {
        deps.sendAgentCompatLine(
          event.sender,
          'ollama',
          {
            type: 'provider_warning',
            id: 'ollama-stream-parse-warning',
            severity: 'warning',
            title: 'Ollama stream chunk skipped',
            message: parseError
          },
          route
        )
      }
      if (turn.lastDone) {
        lastDone = turn.lastDone
        runUsageStats = accumulateOllamaUsageStats(runUsageStats, turn.lastDone)
      }
      // gpt-oss and other harmony-format models emit their answer into the
      // reasoning (`thinking`) channel and may leave `content` empty; fall
      // back so the run still produces a visible reply instead of nothing.
      const visibleText = resolveOllamaVisibleText(turn)
      // Prefer native structured tool calls (Ollama `tools` API). Models that
      // ignore the schema and instead embed the legacy JSON-in-prose protocol
      // still work via the fallback parser.
      const nativeCalls = toolProtocolEnabled ? turn.toolCalls : []
      const usingNativeToolCalls = nativeCalls.length > 0
      const fallbackRequest =
        !usingNativeToolCalls && toolProtocolEnabled
          ? parseOllamaToolRequest(visibleText, availableToolNames)
          : null
      let toolRequests: OllamaToolRequest[] = usingNativeToolCalls
        ? nativeCalls
        : fallbackRequest
          ? [fallbackRequest]
          : []
      if (oneToolAtATime && toolRequests.length > 1) {
        toolRequests = toolRequests.slice(0, 1)
      }
      // Surface the model's reasoning (`thinking`) channel as a streamed
      // reasoning note so it renders inside the live activity viewport — except
      // when thinking is being promoted to the visible answer (no content + no
      // tool call), where emitting it here would duplicate the final reply.
      const hasReasoningTrace = turn.thinking.trim().length > 0
      const reasoningIsVisibleAnswer = toolRequests.length === 0 && !turn.content.trim()
      const emitVisibleReasoning = shouldEmitOllamaReasoning(turn, toolRequests.length)
      if (hasReasoningTrace && !reasoningIsVisibleAnswer && emitVisibleReasoning) {
        if (streamedThinkingStarted) {
          if (turn.thinking !== streamedThinkingText) {
            deps.sendAgentCompatLine(
              event.sender,
              'ollama',
              {
                type: 'tool_result',
                tool_id: reasoningId,
                tool_name: 'ollama_thinking',
                status: 'success',
                output: turn.thinking,
                provider: 'ollama',
                server: OLLAMA_LOCAL_TOOL_SERVER
              },
              route
            )
          }
        } else {
          deps.sendAgentCompatLine(
            event.sender,
            'ollama',
            {
              type: 'tool_use',
              tool_id: reasoningId,
              tool_name: 'ollama_thinking',
              kind: 'think',
              parameters: { title: 'Thinking' },
              provider: 'ollama',
              server: OLLAMA_LOCAL_TOOL_SERVER
            },
            route
          )
          deps.sendAgentCompatLine(
            event.sender,
            'ollama',
            {
              type: 'tool_result',
              tool_id: reasoningId,
              tool_name: 'ollama_thinking',
              status: 'success',
              output: turn.thinking,
              provider: 'ollama',
              server: OLLAMA_LOCAL_TOOL_SERVER
            },
            route
          )
        }
      }
      if (toolRequests.length === 0) {
        // No structured tool call this turn. Every branch below either nudges
        // and `continue`s (non-productive — count it toward the ceiling) or
        // emits a final answer and `break`s (loop ends, counter irrelevant).
        //
        // One exception, checked BEFORE the counter moves: a turn the
        // generation cap cut off mid-thought. `done_reason: 'length'` with
        // nothing emitted is our budget running out, not the model failing to
        // converge, and charging it to the ceiling is how a coherent
        // max-effort reasoner got finalized as a "success" four turns later.
        if (
          turn.lastDone?.done_reason === 'length' &&
          !turn.content.trim() &&
          truncatedTurnsForgiven < OLLAMA_MAX_FORGIVEN_TRUNCATED_TURNS
        ) {
          truncatedTurnsForgiven += 1
          messages.push({
            role: 'user',
            content: ollamaTruncatedTurnNudgePrompt(stickyRetryOptions)
          })
          continue
        }
        consecutiveNonProductiveTurns += 1
        const hasContent = turn.content.trim().length > 0
        // Hallucinated native tool name: the model DID try to call a tool, but
        // the name isn't real, so it was dropped. Give a name-specific repair
        // (not the generic empty/reasoning steer) so it fixes the name or uses
        // tool_help, instead of being told it "said nothing".
        if (toolProtocolEnabled && turn.droppedNativeToolNames.length > 0) {
          forceJsonToolFallback = true
          messages.push({
            role: 'user',
            content: ollamaUnknownToolNameNudgePrompt(
              turn.droppedNativeToolNames,
              availableToolNames,
              stickyRetryOptions
            )
          })
          continue
        }
        // Reasoning-only (or empty) turn while tools are available: nudge the
        // model to either call a tool or answer in prose rather than surfacing
        // hidden chain-of-thought as the final answer.
        if (!hasContent && toolProtocolEnabled) {
          messages.push({
            role: 'user',
            content:
              toolCallCount > 0
                ? ollamaEmptyToolResponseRetryPrompt(stickyRetryOptions)
                : ollamaReasoningOnlyNudgePrompt(stickyRetryOptions)
          })
          continue
        }
        if (!visibleText.trim()) {
          messages.push({
            role: 'user',
            content:
              toolCallCount > 0
                ? ollamaEmptyToolResponseRetryPrompt(stickyRetryOptions)
                : ollamaEmptyResponseRetryPrompt(stickyRetryOptions)
          })
          continue
        }
        // Leaked tool protocol: the model tried to emit the taskwraith_tool
        // JSON contract but it couldn't be parsed (e.g. invalid escapes from
        // embedded source code). Re-prompt to re-issue valid JSON rather than
        // leaking the raw blob to the user as the final answer.
        if (hasContent && toolProtocolEnabled && looksLikeLeakedOllamaToolProtocol(turn.content)) {
          forceJsonToolFallback = true
          messages.push({ role: 'assistant', content: turn.content })
          messages.push({
            role: 'user',
            content: ollamaMalformedToolJsonNudgePrompt(stickyRetryOptions)
          })
          continue
        }
        // Tool-intent stub: the model announced a tool in prose ("We need to
        // use web_search") but emitted no structured tool call, then stopped.
        // Re-prompt it to actually call the tool instead of handing the stub
        // back to the user.
        if (
          hasContent &&
          toolProtocolEnabled &&
          looksLikeOllamaToolIntent(turn.content, availableToolNames)
        ) {
          forceJsonToolFallback = true
          messages.push({ role: 'assistant', content: turn.content })
          messages.push({
            role: 'user',
            content: ollamaToolIntentNudgePrompt(availableToolNames, stickyRetryOptions)
          })
          continue
        }
        const outputTokens = typeof lastDone?.eval_count === 'number' ? lastDone.eval_count : null
        if (isDegenerateOllamaTurn(turn, visibleText, toolRequests.length, outputTokens)) {
          if (turn.content.trim()) {
            messages.push({ role: 'assistant', content: turn.content })
          }
          messages.push({
            role: 'user',
            content: ollamaDegenerateResponseNudgePrompt(stickyRetryOptions)
          })
          continue
        }
        if (visibleText) {
          emitOllamaContent(unstreamedOllamaContent(visibleText, turn.streamedContent))
        }
        break
      }
      // Echo the assistant's native tool-call turn so the model keeps a coherent
      // transcript across the stateless HTTP loop.
      let goalLifecycleStopContent: string | null = null
      const preToolContent = ollamaPreToolContentText(turn, usingNativeToolCalls)
      if (preToolContent) {
        emitOllamaContent(unstreamedOllamaContent(preToolContent, turn.streamedContent))
      }
      let nativeToolCallMessage: OllamaChatMessage | undefined
      if (usingNativeToolCalls) {
        nativeToolCallMessage = {
          role: 'assistant',
          content: turn.content || '',
          tool_calls: toolRequests.map((request) => ({
            function: { name: request.toolName, arguments: request.arguments }
          }))
        }
        messages.push(nativeToolCallMessage)
      }
      // Reset the ceiling only when a tool actually executes (not when the
      // model just re-emits an arg-invalid call that fails pre-execution).
      let productiveToolRanThisTurn = false
      for (const toolRequest of toolRequests) {
        toolCallCount += 1
        const toolId = `ollama-tool-${route.appRunId || Date.now()}-${toolCallCount}`
        deps.sendAgentCompatLine(
          event.sender,
          'ollama',
          {
            type: 'tool_use',
            tool_id: toolId,
            tool_name: toolRequest.toolName,
            parameters: toolRequest.arguments,
            provider: 'ollama',
            server: OLLAMA_LOCAL_TOOL_SERVER
          },
          route
        )
        let toolResult: OllamaToolExecutionResult
        let noActiveGoalToolResult = false
        let identicalFailureStrategyNudge = false
        let repeat: OllamaRepeatedToolCallEvaluation = { repeated: false, compactedAway: false }
        const toolExecutionRequest: OllamaToolExecutionRequest = {
          toolName: toolRequest.toolName,
          arguments: toolRequest.arguments,
          workspacePath: payload.workspace!,
          appChatId: route.appChatId || payload.appChatId,
          appRunId: route.appRunId || payload.appRunId,
          toolControlTier,
          ultraTaskDelegationAutoAllow: plannedUltraTaskDelegationAutoAllow,
          taskWraithMcpProfileId: payload.taskWraithMcpProfileId,
          smallLocalModel: launchPlan.smallLocalModel
        }
        const hostCommandProjection = deps.createHostCommandProjection?.(toolExecutionRequest)
        const harnessGate = harnessEnabled
          ? evaluateOllamaHarnessGate({
              modelId: model,
              workspacePath: payload.workspace,
              tier: toolControlTier,
              state: harnessState,
              toolName: toolRequest.toolName,
              args: toolRequest.arguments
            })
          : { blocked: false as const }
        try {
          if (harnessGate.blocked) {
            toolResult = {
              ok: false,
              output: harnessGate.message || 'Harness gate blocked this tool call.'
            }
          } else {
            const executeTool = () => {
              // Host-command projection may synchronously trigger Stop before
              // invoking this callback. Keep the final claim fence adjacent to
              // the actual tool dispatch.
              assertOllamaTransportLaunchAuthorized(controller.signal, launchAuthorized)
              return deps.executeTool!(toolExecutionRequest)
            }
            toolResult = hostCommandProjection
              ? await hostCommandProjection.run(executeTool)
              : await executeTool()
          }
          // Stop can land while a brokered/local tool is awaiting approval or
          // completion. Do not publish its result into a new model turn, and
          // do not allow the next `/api/chat` continuation to cross the
          // already-claimed terminal boundary.
          assertOllamaTransportLaunchAuthorized(controller.signal, launchAuthorized)
          noActiveGoalToolResult = isOllamaNoActiveGoalToolResult(toolRequest.toolName, toolResult)
          // Repeated-tool-call guard: if this exact call already returned the
          // same result earlier this run, feed the model a redirect (or, after
          // a compression, re-serve the content) instead of re-dumping
          // identical output. The UI tool_result + trajectory below still
          // record the real read; only the model-facing follow-up changes.
          // A fresh screenshot can change while its text metadata stays the
          // same, so visual observations bypass this text-only comparison.
          repeat =
            (toolResult.ok || noActiveGoalToolResult) && !toolResult.images?.length
              ? evaluateOllamaRepeatedToolCall(
                  toolCallSignatures,
                  toolRequest.toolName,
                  toolRequest.arguments,
                  toolResult.output,
                  compressionEpoch
                )
              : { repeated: false, compactedAway: false }
          // Progress = a tool that ACTUALLY executed. A harness-gate block and an
          // arg-invalid (validationError) result are both pre-execution redirects
          // with their own repair message — no tool ran, so they count as
          // non-productive and feed the retry ceiling. Otherwise a model that
          // re-hits the harness gate every turn would reset the counter forever.
          if (!harnessGate.blocked && !toolResult.validationError) {
            if (toolResult.ok) {
              // A tool that worked is not a failure, even when the repeat guard
              // declines to credit it as progress below.
              consecutiveToolFailures = 0
              if (!repeat.repeated) {
                lastToolFailureKey = null
                identicalToolFailureStreak = 0
                productiveToolRanThisTurn = true
              }
              // An identical call returning an identical result is not
              // progress — nudged or re-served — so it feeds the retry
              // ceiling instead of resetting it. Otherwise a model alternating
              // re-reads with failed edits (or granted a re-serve every
              // compression epoch) loops forever.
            } else {
              // An executed-but-failed tool is progress the first couple of
              // times (compile error → read → fix is a legitimate loop). The
              // SAME failure over and over is not — stop crediting it so the
              // retry ceiling can finalize instead of looping for hours.
              //
              // "Identical" means the identical CALL, not merely a matching
              // error head. Several refusals in this tree carry a fixed
              // preamble longer than the 160-char head — an oversized-file
              // read, a declined approval, or a bare `Exit code: 1` from a
              // shell command that printed nothing — so keying on the output
              // alone collapsed three DIFFERENT failing calls into one streak
              // and finalized runs that were still making progress. Three
              // no-match greps are three failures, not a loop. The arguments
              // are the discriminator that tells them apart.
              const failureCallKey = ollamaToolFailureCallKey(
                toolRequest.toolName,
                toolRequest.arguments
              )
              const failureKey = `${failureCallKey}\n${String(toolResult.output || '').slice(0, 160)}`
              identicalToolFailureStreak =
                failureKey === lastToolFailureKey ? identicalToolFailureStreak + 1 : 1
              lastToolFailureKey = failureKey
              consecutiveToolFailures += 1
              if (
                identicalToolFailureStreak < OLLAMA_MAX_CONSECUTIVE_IDENTICAL_TOOL_FAILURES &&
                consecutiveToolFailures < OLLAMA_MAX_CONSECUTIVE_TOOL_FAILURES
              ) {
                productiveToolRanThisTurn = true
              } else {
                // Once identical failures stop counting as progress, keep the
                // directed strategy nudge for the rest of that streak so later
                // ceiling turns do not fall back to "re-issue the same tool".
                identicalFailureStrategyNudge = true
              }
            }
          }
          if (harnessEnabled) {
            harnessState = recordOllamaHarnessToolResult(
              harnessState,
              toolRequest.toolName,
              toolRequest.arguments,
              toolResult.ok,
              payload.workspace
            )
          }
          deps.sendAgentCompatLine(
            event.sender,
            'ollama',
            {
              type: 'tool_result',
              tool_id: toolId,
              tool_name: toolRequest.toolName,
              status: toolResult.ok ? 'success' : 'error',
              output: toolResult.output,
              result: toolResult.structuredContent,
              provider: 'ollama',
              server: OLLAMA_LOCAL_TOOL_SERVER
            },
            route
          )
        } finally {
          hostCommandProjection?.complete()
        }
        const truncatedOutput = truncateOllamaToolResultOutput(
          toolResult.output,
          toolResultLimits,
          toolRequest.toolName
        )
        let modelFacingOutput = truncatedOutput
        if (noActiveGoalToolResult) {
          modelFacingOutput = ollamaNoActiveGoalToolNudge(toolRequest.toolName, {
            repeated: repeat.repeated,
            ...stickyRetryOptions
          })
        } else if (toolResult.validationError) {
          modelFacingOutput = ollamaToolArgumentRepairPrompt({
            toolName: toolRequest.toolName,
            output: truncatedOutput,
            ...stickyRetryOptions
          })
        } else if (identicalFailureStrategyNudge) {
          modelFacingOutput = ollamaIdenticalFailureStrategyNudge({
            toolName: toolRequest.toolName,
            output: truncatedOutput,
            ...stickyRetryOptions
          })
        } else if (repeat.repeated && !repeat.compactedAway) {
          modelFacingOutput = ollamaRepeatedToolCallNudge(toolRequest.toolName, stickyRetryOptions)
        } else if (repeat.repeated && repeat.compactedAway) {
          modelFacingOutput = `${ollamaCompactedRepeatToolCallPreamble(toolRequest.toolName)}\n${truncatedOutput}`
        } else if (harnessEnabled && toolResult.ok) {
          // One-shot todo encouragement on the first CLEAN tool result — never
          // on a turn already carrying a corrective nudge, where it would
          // dilute the correction. Appended (not substituted) so the model
          // keeps the result it asked for; take* stamps the state so it can
          // never fire twice. This is the un-nerfed replacement for the
          // retired requireTodoScaffold hard block.
          const todoAdvisory = takeOllamaHarnessTodoAdvisory(
            harnessState,
            toolControlTier,
            toolRequest.toolName
          )
          if (todoAdvisory) {
            modelFacingOutput = `${modelFacingOutput}\n\n${todoAdvisory}`
          }
        }
        sessionMemory = appendOllamaTrajectoryEntry(sessionMemory, {
          toolName: toolRequest.toolName,
          args: toolRequest.arguments,
          ok: toolResult.ok,
          resultSummary: truncatedOutput,
          canvasEvalApproval: toolResult.canvasEvalApproval
        })
        const toolImages = toolResult.images ?? []
        const modelImages = exactModelSupportsVision ? toolImages.map((image) => image.data) : []
        if (toolImages.length > 0 && !exactModelSupportsVision) {
          const warning =
            `${modelLabel}'s exact /api/show response did not advertise the vision capability. ` +
            'Tool-result images were not sent to Ollama; only the tool text is available.'
          modelFacingOutput = `${modelFacingOutput}\n\n${warning}`
          if (!toolImageWarningSent) {
            toolImageWarningSent = true
            deps.sendAgentCompatLine(
              event.sender,
              'ollama',
              {
                type: 'provider_warning',
                id: 'ollama-tool-images-no-vision',
                severity: 'warning',
                title: 'Ollama model does not advertise vision',
                message: warning
              },
              route
            )
          }
        }
        goalLifecycleStopContent = toolResult.ok
          ? ollamaGoalLifecycleStopContent(toolRequest.toolName)
          : null
        if (goalLifecycleStopContent) {
          deps.sendAgentCompatLine(
            event.sender,
            'ollama',
            {
              type: 'content',
              text: goalLifecycleStopContent,
              model,
              modelLabel,
              timestamp: new Date().toISOString()
            },
            route
          )
          break
        }
        if (
          shouldCompressOllamaMessagesForPressure({
            estimatedPromptTokens: estimateOllamaContextTokens({
              messages,
              tools: nativeToolDefs
            }),
            usableContextTokens: measuredRuntimeContextTokens,
            toolTurnCount: sessionMemory.toolTurnCount
          })
        ) {
          // Preserve the pending native call and any earlier results from this
          // same batch. The next tool reply must not lose its assistant pairing.
          const nativeBatchStart = nativeToolCallMessage
            ? messages.indexOf(nativeToolCallMessage)
            : -1
          const currentNativeBatch = nativeBatchStart >= 0 ? messages.slice(nativeBatchStart) : []
          messages.splice(
            0,
            messages.length,
            ...(compressOllamaMessagesWithWorkingMemory(
              messages,
              sessionMemory.workingMemory
            ) as OllamaChatMessage[]),
            ...currentNativeBatch
          )
          compressionEpoch += 1
        }
        if (usingNativeToolCalls) {
          // Native protocol: feed the result back as a `role: 'tool'` message
          // so the model resumes naturally on the next turn.
          messages.push({
            role: 'tool',
            content: modelFacingOutput,
            ...(modelImages.length ? { images: modelImages } : {}),
            tool_name: toolRequest.toolName
          })
        } else {
          messages.push({
            role: 'assistant',
            content: `Requested TaskWraith tool ${toolRequest.toolName}.`
          })
          messages.push({
            role: 'user',
            ...(modelImages.length ? { images: modelImages } : {}),
            content:
              toolResult.validationError || identicalFailureStrategyNudge
                ? modelFacingOutput
                : harnessEnabled
                  ? ollamaHarnessToolFollowUpPrompt({
                      toolName: toolRequest.toolName,
                      output: modelFacingOutput,
                      ok: toolResult.ok,
                      state: harnessState,
                      tier: toolControlTier,
                      ...stickyRetryOptions
                    })
                  : ollamaToolResultFollowUpPrompt({
                      toolName: toolRequest.toolName,
                      output: modelFacingOutput,
                      ok: toolResult.ok,
                      currentRequestExcerpt: stickyRetryOptions.currentRequestExcerpt
                    })
          })
        }
        if (modelImages.length) {
          // Image tokens are model-specific and absent from our text estimate.
          // Bound replay to the latest two tool observations, retaining their
          // message/call pairing and leaving initial user attachments intact.
          retainedToolImageMessages.push(messages[messages.length - 1])
          while (retainedToolImageMessages.length > 2) {
            delete retainedToolImageMessages.shift()!.images
          }
        }
      }
      if (productiveToolRanThisTurn) {
        consecutiveNonProductiveTurns = 0
      } else {
        consecutiveNonProductiveTurns += 1
      }
      if (goalLifecycleStopContent) {
        break
      }
      if (route.appRunId && (await deps.onToolBatchBoundary?.(route.appRunId))) {
        break
      }
    }

    if (chatId && deps.saveOllamaSessionMemory && sessionMemory.toolTurnCount > 0) {
      deps.saveOllamaSessionMemory(
        chatId,
        pruneOllamaSessionMemoryForPersist(sessionMemory),
        memoryKey
      )
    }

    const hardwareStats = memoryMonitor ? await memoryMonitor.stop() : {}
    memoryMonitor = null
    assertOllamaTransportLaunchAuthorized(controller.signal, launchAuthorized)
    terminalStatus = 'completed'
    terminalProjectionStarted = true
    if (runUsageStats) {
      reportWorkingTokenUsage(runUsageStats)
    }
    deps.sendAgentCompatLine(
      event.sender,
      'ollama',
      {
        type: 'result',
        status: 'success',
        model,
        modelLabel,
        stats: {
          ...(runUsageStats || {}),
          ...(toolCallCount > 0 ? { taskWraithToolCalls: toolCallCount } : {}),
          ...hardwareStats
        }
      },
      route
    )
    deps.sendAgentCompatExit(event.sender, 'ollama', 0, route)
  } catch (error) {
    // Terminal projectors are outside provider execution. If one throws, keep
    // the outcome already selected and let the sole finally settlement run;
    // do not recursively project a contradictory second terminal outcome.
    if (terminalProjectionStarted) throw error
    if (memoryMonitor) {
      await memoryMonitor.stop().catch(() => {})
      memoryMonitor = null
    }
    const aborted = controller.signal.aborted || isAbortLikeError(error)
    const claimedTerminalStatus = deps.runManager.getClaimedTerminalStatus(route.appRunId)
    terminalStatus = claimedTerminalStatus ?? (aborted ? 'cancelled' : 'failed')
    terminalProjectionStarted = true
    const cancelled = terminalStatus === 'cancelled'
    let unloadAttempted = false
    // After a launch, best-effort unload helps avoid stuck memory-pressure
    // states after transport drops and user-cancelled runs.
    if (launchedModel && (isOllamaTransportError(error) || cancelled)) {
      unloadAttempted = true
      await unloadOllamaModel({ baseUrl, model: launchedModel }).catch(() => {})
    }
    const message = cancelled
      ? 'Ollama run cancelled.'
      : directCloudRun
        ? unknownErrorMessage(error).startsWith('Ollama Cloud')
          ? unknownErrorMessage(error)
          : `Ollama Cloud request failed. ${unknownErrorMessage(error)}`
        : ollamaRunFailureMessage(error, baseUrl, { unloadAttempted })
    deps.sendAgentCompatError(event.sender, 'ollama', message, route)
    deps.sendAgentCompatExit(event.sender, 'ollama', cancelled ? 130 : 1, route)
  } finally {
    const effectiveTerminalStatus =
      deps.runManager.getClaimedTerminalStatus(route.appRunId) ?? terminalStatus
    try {
      deps.runManager.finish(route.appRunId, effectiveTerminalStatus)
    } finally {
      deps.runManager.confirmTerminalStatus(route.appRunId, effectiveTerminalStatus)
    }
  }
}
