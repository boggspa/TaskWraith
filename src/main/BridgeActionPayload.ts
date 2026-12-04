/**
 * BridgeActionPayload — typed schema for the bytes inside `bridge.requestActionAck`.
 *
 * Today's wire format (Phase C-late slice 1):
 *   - iOS device serializes a `BridgeActionPayload` as UTF-8 JSON.
 *   - Swift bridge daemon base64-encodes those bytes in
 *     `bridge.requestActionAck`'s `payloadBase64` field.
 *   - Electron decodes base64 → UTF-8 → JSON → typed payload via
 *     `decodeBridgeActionPayload(...)`.
 *
 * Why typed (not opaque)?
 *   - Phase C4 gave us `RemoteWorkspaceAllowlist`, but
 *     `handleActionAck` couldn't consult it: opaque bytes carry no
 *     `workspaceId`. Every action variant in this schema embeds a
 *     `workspaceId` so the router can workspace-gate.
 *   - The Swift side stays untouched. The daemon does not decode
 *     payloads — it relays bytes. All payload-level semantics live in
 *     Electron, where RunService/ApprovalService/ChatService are.
 *   - Versioning by `kind` field rather than a top-level `v`: adding a
 *     new action variant is a new `kind`, and unknown `kind`s decode to
 *     `BridgeUnknownAction` so future iOS clients targeting newer
 *     Electron versions get a structured deny instead of a hard parse error.
 *
 * Variant catalog (covers Lunel's permissionReply + questionReply + prompt
 * model, plus cancel; matches our plan's iOS-minimal action set):
 *   - `approvalReply`    — user tapped accept/acceptForSession/decline
 *                          on a pending tool-call approval prompt.
 *   - `questionReply`    — user typed an answer to a tool-driven question.
 *   - `questionReject`   — user explicitly rejected a question without
 *                          providing an answer.
 *   - `composerPrompt`   — user sent a new message to an existing thread
 *                          via the iOS composer.
 *   - `cancelRun`        — user tapped "cancel" on an in-flight run.
 *   - `ensemble*`        — remote task-console controls for ensemble rounds,
 *                          wakeups, queued prompts, and steering.
 *
 * Most workspace-bound payloads MUST carry `workspaceId`. Workflow-control
 * actions are the deliberate exception: they carry only a `workflowId`, and
 * Electron resolves the canonical workspace/provider/posture from its own
 * workflow record before allowlist evaluation. Device-level system payloads
 * such as `registerApnsToken` are pair-scoped instead.
 */

import { THREAD_TITLE_MAX_CHARS } from '../shared/threadTitles'
import { MAX_ENSEMBLE_PARTICIPANTS } from '../shared/ensembleLimits'
import {
  parseRemoteImageAttachmentMeta,
  type RemoteImageMarkup
} from './RemoteAttachmentPersistence'
import {
  isReservedBranchName,
  isReservedWorktreeName
} from '../shared/worktreeNamespace'
import { isEnsembleSeatProvider } from '../shared/retiredProviders'
import type { ChatMessageOrigin } from '../shared/messageOrigin'

/** Wire mirror of the store's `AgentApprovalAction` — kept literal (this
 * module deliberately avoids store imports) with a lockstep test in
 * BridgeActionPayload.test.ts. The extended members matter: the projection
 * forwards each approval's `allowedActions` verbatim and iOS renders them
 * (`useProviderNative` as the PRIMARY button on sub-agent routing prompts),
 * so a decision the decoder rejects is a button that silently denies. The
 * per-approval `allowedActions` check inside `ApprovalService.resolve` stays
 * the real authority on which of these any given card may use. */
export const BRIDGE_APPROVAL_DECISIONS = [
  'accept',
  'acceptForSession',
  'acceptForWorkspace',
  'decline',
  'cancel',
  'useProviderNative',
  'useTaskWraithSubthread',
  'grantExternalPathRead',
  'grantExternalPathEdit',
  'declineExternalPath'
] as const

export type BridgeApprovalDecision = (typeof BRIDGE_APPROVAL_DECISIONS)[number]

export interface BridgeActionMetadata {
  /** Client-generated id for stale/replay protection. Optional so older
   * companion builds keep working; when present it must be unique per pair. */
  actionId?: string
  /** Client issuance timestamp (ms since epoch). Informational for now. */
  issuedAt?: number
  /** Client expiry timestamp (ms since epoch). Router denies when stale. */
  expiresAt?: number
}

const BRIDGE_QUESTION_ANSWER_MAX_CHARS = 8000
const BRIDGE_QUESTION_REJECT_MESSAGE_MAX_CHARS = 1000
/** Phone-originated sub-thread prompts remain below the worker-control cap.
 * The host applies its own admission, permission and delegation budgets before
 * a child is created. */
export const BRIDGE_CREATE_SUB_THREAD_PROMPT_MAX_CHARS = 20_000
const BRIDGE_QUESTION_RECEIPT_ID_MAX_CHARS = 512
const BRIDGE_THREAD_ROW_ID_MAX_CHARS = 4096
/** Matches MAX_THREAD_MESSAGE_CHARS so the phone cannot post a body the desktop
 *  would only truncate anyway — a rejection is clearer than a silent clamp. */
const BRIDGE_THREAD_MESSAGE_MAX_CHARS = 12_000
const BRIDGE_WORKSPACE_FILE_PATH_MAX_CHARS = 4096
const BRIDGE_WORKSPACE_FILE_WRITE_MAX_CHARS = 1_600_000
const BRIDGE_GOAL_OBJECTIVE_MAX_CHARS = 4000
const BRIDGE_GOAL_REASON_MAX_CHARS = 800
export const BRIDGE_WORKFLOW_ID_MAX_CHARS = 512
export interface BridgeApprovalReplyAction extends BridgeActionMetadata {
  kind: 'approvalReply'
  workspaceId: string
  threadId: string
  toolCallId: string
  decision: BridgeApprovalDecision
  /** Optional human-readable note (e.g. "approved from iPhone"). */
  message?: string
}

export interface BridgeQuestionReplyAction extends BridgeActionMetadata {
  kind: 'questionReply'
  workspaceId: string
  threadId: string
  runId?: string
  promptId: string
  /** Exact Host command receipt correlation. Absent on legacy client actions. */
  receiptId?: string
  answer: string
  /** True when the user typed a free-text answer; false when they tapped one
   * of the offered option chips. Absent on older phones — treated as true
   * (the pre-flag behavior, which labelled every remote answer custom). */
  isCustom?: boolean
}

export interface BridgeQuestionRejectAction extends BridgeActionMetadata {
  kind: 'questionReject'
  workspaceId: string
  threadId: string
  runId?: string
  promptId: string
  /** Exact Host command receipt correlation. Absent on legacy client actions. */
  receiptId?: string
  /** Optional rejection reason surfaced back into the chat as a system note. */
  message?: string
}

export interface BridgeComposerPromptAction extends BridgeActionMetadata {
  kind: 'composerPrompt'
  workspaceId: string
  threadId: string
  text: string
  /** Provider id. Required so the dispatcher can route to the right
   * provider adapter without inferring from the thread. Allowlist will
   * reject if not in the workspace's allowed-providers set. */
  provider: string
  /** Optional approval-mode override; allowlist will reject if not allowed. */
  approvalMode?: string
  /** Product workflow posture. `approvalMode:"plan"` + no workflowMode remains
   * the legacy/safe read-only floor; `workflowMode:"plan"` means the real Plan
   * workflow with approval-gated instruments. */
  workflowMode?: 'normal' | 'plan'
  /** Optional permission-preset override for single-provider composer runs.
   * `workspace_write` is workspace-bounded auto-edit; `full_access` is honored
   * only when the Mac already has a scoped Full Access receipt. The Mac
   * re-derives + signs the posture, so it is a user-intent grant, not an
   * unsigned escalation. Mirrors how a paired device sets a participant's
   * permissionPresetId on the ensemble roster. */
  permissionPresetId?: string
  /** Optional model override (provider-specific). */
  model?: string
  /** Shared reasoning effort override. Used by Codex, K3, and supported Grok models. */
  reasoningEffort?: string | null
  /** Claude-specific reasoning effort override. */
  claudeReasoningEffort?: string | null
  /** Grok-specific reasoning effort override. Valid only for supported Grok models. */
  grokReasoningEffort?: string | null
  /** Muse-specific reasoning effort override (minimal|low|medium|high|xhigh|max|ultra). */
  museReasoningEffort?: string | null
  /** Ollama boolean thinking (`off`/`on`) or GPT-OSS effort level. */
  ollamaReasoningEffort?: string | null
  /** Cursor-specific reasoning effort override. Valid only for supported Cursor Grok models. */
  cursorReasoningEffort?: string | null
  /** Cursor Fast tier toggle. Valid only for supported Cursor Grok models. */
  cursorFastMode?: boolean
  /** Claude Fast-mode toggle (SDK/CLI `--settings {fastMode}`). Supported Opus models only. */
  claudeFastMode?: boolean
  /** Codex service-tier override, e.g. `'fast'`. */
  codexServiceTier?: string | null
  /** K2.7 Coding Highspeed tier toggle. */
  kimiFastMode?: boolean
  /** Legacy Kimi thinking flag. Kimi thinking is always on; false is ignored. */
  kimiThinkingEnabled?: boolean
  /** Optional context-turn count (0–20 per the plan's standard payload). */
  contextTurns?: number
  /** Phone-attached images (downscaled JPEG/PNG, base64). The executor
   * writes them to temp files and forwards as AgentRunPayload.imagePaths
   * — the same attachment lane the desktop composer uses. Count matches
   * the desktop composer cap; each image stays independently bounded so
   * iOS cannot send an unbounded bridge payload. */
  imageAttachments?: BridgeImageAttachment[]
  /** Additional allowlisted workspaces granted to this run (the desktop's
   * secondary-workspace picker). The executor validates each against the
   * allowlist and resolves them to AgentRunPayload.externalPathGrants. */
  extraWorkspaceIds?: string[]
  /** Set ONLY by the iOS proposed-plan Approve flow — the id of the plan
   * message this run implements. The executor flips that plan's status to
   * 'approved' and dispatches ATOMICALLY, and refuses if the plan is no longer
   * pending, so a second device tapping Approve in the projection-latency
   * window cannot fire a duplicate write-capable implement run. */
  proposedPlanImplementOf?: string
  /** HOST-STAMPED provenance for a prompt that arrived through a machine
   * channel (the local-control socket). Never accepted from the wire —
   * `decodeBridgeActionPayload` strips it — so a paired device cannot dress
   * a send up as another process. The seeded user row carries it as
   * `metadata.origin`; see `ChatMessageOrigin`. */
  origin?: ChatMessageOrigin
}

export interface BridgeComposerQueuePromptAction
  extends Omit<BridgeComposerPromptAction, 'kind'> {
  kind: 'composerQueuePrompt'
}

export interface BridgeComposerSchedulePromptAction
  extends Omit<BridgeComposerPromptAction, 'kind'> {
  kind: 'composerSchedulePrompt'
  /** ISO8601 future timestamp for paired-device scheduled composer prompts. */
  scheduledRunAt: string
}

export type BridgeComposerQueuedPromptAction =
  | BridgeComposerQueuePromptAction
  | BridgeComposerSchedulePromptAction

/** Open an interactive PTY in a registered workspace's cwd — the paired
 * device's workspace terminal. TRIPLE-gated at execution: the workspace's
 * remote fileWrite capability, the standard shellCommands approval (Mac-
 * authoritative, phone-answerable, ledger-recorded), and the phone's own
 * elevation sheet whose acknowledgement must ride the frame. The phone
 * addresses the workspace by ID only — it can never supply a path. */
export interface BridgeTerminalOpenAction extends BridgeActionMetadata {
  kind: 'terminalOpen'
  workspaceId: string
  cols?: number
  rows?: number
  /** Must be literal true: the elevation sheet's receipt. */
  elevationAcknowledged: boolean
}

export interface BridgeTerminalInputAction extends BridgeActionMetadata {
  kind: 'terminalInput'
  workspaceId: string
  terminalId: string
  /** Raw keystroke bytes, base64. Bounded Mac-side (8KB). */
  dataBase64: string
}

export interface BridgeTerminalResizeAction extends BridgeActionMetadata {
  kind: 'terminalResize'
  workspaceId: string
  terminalId: string
  cols?: number
  rows?: number
}

export interface BridgeTerminalReadAction extends BridgeActionMetadata {
  kind: 'terminalRead'
  workspaceId: string
  terminalId: string
  afterSeq?: number
}

export interface BridgeTerminalCloseAction extends BridgeActionMetadata {
  kind: 'terminalClose'
  workspaceId: string
  terminalId: string
}

/** Read the durable approval ledger — the "why did this auto-deny at 02:14"
 * surface. Read-only; the Mac projects a BOUNDED record (no params/preview
 * blobs — those can carry command lines and paths) and the phone renders it.
 * A paired device that can grant postures must be able to audit outcomes. */
export interface BridgeApprovalLedgerListAction extends BridgeActionMetadata {
  kind: 'approvalLedgerList'
  workspaceId: string
  /** Restrict to one thread; absent = the workspace's recent decisions. */
  threadId?: string
  /** Row cap; the Mac clamps to [1, 200] with a 50 default. */
  limit?: number
}

/** Live mid-turn steer of an ACTIVE solo run — the paired-device twin of the
 * desktop composer's Steer button. The Mac mints the sealed solo-steer
 * transcript barrier itself and attempts in-turn delivery through the
 * provider's live transport; a refused or shape-blocked attempt releases the
 * exact same durable row to the natural-boundary queue, so a phone steer can
 * never strand or duplicate a user message. Solo chats only — ensembles have
 * `ensembleSteer`. */
export interface BridgeComposerSteerLiveAction extends BridgeActionMetadata {
  kind: 'composerSteerLive'
  workspaceId: string
  threadId: string
  text: string
}

export interface BridgeComposerQueueItemAction extends BridgeActionMetadata {
  kind: 'composerQueueItem'
  workspaceId: string
  threadId: string
  queueId: string
  textPrefix?: string
  op: 'steerNow' | 'remove'
}

export interface BridgeImageAttachment {
  /** Display name, e.g. "IMG_0123.jpg". */
  name?: string
  mimeType: string
  dataBase64: string
  /** Phone attachment identity. Required when `markup` is present. */
  id?: string
  /** Validated MarkupPayload mirror. Rejected unless schemaVersion is 1,
   * attachmentId is non-empty and matches `id`, coordinates are finite 0..1,
   * and the encoded JSON stays within 16 KiB. */
  markup?: RemoteImageMarkup
}

/** On-demand bounded transcript window for one thread. The phone sends
 * this when opening a chat outside the recent-N snapshot window (the
 * periodic snapshot only ships threadSnapshots for the most-recent few —
 * relay frame budget). Gated by the `monitor` capability. */
/**
 * Send a peer thread-to-thread message from the phone.
 *
 * DELIBERATELY has no `wake` field. A phone-issued wake is refused by
 * `ThreadMessagePermission` ('remote-wake') because a remote prompt must not be
 * able to start an unattended turn in another thread — so the payload cannot even
 * express the request, rather than carrying one that always fails.
 *
 * `toThreadId` is an exact id, never a title: title resolution belongs to the
 * desktop, where the chat list is authoritative, and an untrusted client must not
 * get to say "the thread called X".
 */
export interface BridgeThreadMessageSendAction extends BridgeActionMetadata {
  kind: 'threadMessage'
  workspaceId: string
  /** The thread the phone is sending FROM. */
  threadId: string
  /** Exact target chat id, resolved on the phone from the projection. */
  toThreadId: string
  message: string
  /** Optional. Reuse to make a retried tap idempotent rather than a second send. */
  idempotencyKey?: string
}

export interface BridgeThreadSnapshotRequestAction extends BridgeActionMetadata {
  kind: 'threadSnapshotRequest'
  workspaceId: string
  threadId: string
  /** Requested window size; initial hydration counts display viewports while
   * `beforeRowId` pagination counts raw rows. Clamped to 1–100 (default 40). */
  limit?: number
  /** Fetch rows immediately before this desktop message id. */
  beforeRowId?: string
}

/** Expand one clipped transcript row to (near) full text. Read-only —
 * the ack returns the re-projected row; nothing is broadcast. */
export interface BridgeThreadRowExpandAction extends BridgeActionMetadata {
  kind: 'threadRowExpand'
  workspaceId: string
  threadId: string
  /** Desktop `message.id` for the row to expand. */
  rowId: string
  /** Preview char ceiling (executor clamps 400–32000, default 32000). */
  maxChars?: number
}

/** Fetch bounded bytes for one transcript media item. The router gates this
 * like other transcript reads; the executor callback must still validate the
 * media id against the requested thread + row before returning bytes. */
export interface BridgeThreadMediaFetchAction extends BridgeActionMetadata {
  kind: 'threadMediaFetch'
  workspaceId: string
  threadId: string
  rowId: string
  mediaId: string
  variant?: 'thumbnail' | 'full'
  maxBytes?: number
  /** RANGE MODE (sha-addressed sources only): byte offset into the asset. Both
   * `offset` and `length` must be present together — see `isThreadMediaFetch`. */
  offset?: number
  /** RANGE MODE: requested byte count for this slice (server hard-clamps to
   * `THREAD_MEDIA_CHUNK_MAX_BYTES`). */
  length?: number
}

export interface BridgeWorkspaceFileListAction extends BridgeActionMetadata {
  kind: 'workspaceFileList'
  workspaceId: string
  /** Directory path relative to the workspace. Empty / omitted = root. */
  path?: string
  /** Optional bounded server-side path search. Does not read file contents. */
  query?: string
  /** Entry cap for directory/search responses; executor clamps defensively. */
  limit?: number
}

export interface BridgeWorkspaceFileReadAction extends BridgeActionMetadata {
  kind: 'workspaceFileRead'
  workspaceId: string
  path: string
}

export interface BridgeWorkspaceFileWriteAction extends BridgeActionMetadata {
  kind: 'workspaceFileWrite'
  workspaceId: string
  path: string
  content: string
  baseEtag: string
}

export interface BridgeWorkspaceFileDeleteAction extends BridgeActionMetadata {
  kind: 'workspaceFileDelete'
  workspaceId: string
  path: string
  baseEtag: string
}

/** On-demand bounded workspace diff (the iOS Diff Studio). Read-only —
 * the executor returns the bounded diff (files + hunks, hard-capped) in
 * the ack's data; nothing is broadcast. Gated by `diffReview`. */
export interface BridgeWorkspaceDiffAction extends BridgeActionMetadata {
  kind: 'workspaceDiff'
  workspaceId: string
}

/** Read-only git status for an allowlisted workspace — branch, ahead/behind,
 * change counts, capped file list. Returned in the ack's data. By default the
 * Mac also refreshes the remote git projection; callers that only need a local
 * response can set `publish: false`. Gated by `diffReview` (same read tier as
 * `workspaceDiff`). */
export interface BridgeGitSnapshotAction extends BridgeActionMetadata {
  kind: 'gitSnapshot'
  workspaceId: string
  publish?: boolean
}

/** `git add -A` for the workspace repo. Mutating — gated by `fileWrite`. */
export interface BridgeGitStageAllAction extends BridgeActionMetadata {
  kind: 'gitStageAll'
  workspaceId: string
}

/** `git add -- <paths>` for selected workspace-relative file paths.
 * Mutating — gated by `fileWrite`. */
export interface BridgeGitStagePathsAction extends BridgeActionMetadata {
  kind: 'gitStagePaths'
  workspaceId: string
  paths: string[]
}

/** `git reset -- <paths>` for selected workspace-relative file paths.
 * Mutating — gated by `fileWrite`. */
export interface BridgeGitUnstagePathsAction extends BridgeActionMetadata {
  kind: 'gitUnstagePaths'
  workspaceId: string
  paths: string[]
}

/** Commit staged changes with a user-entered message. The message must come
 * from an explicit phone UI field — never synthesized from agent prompt
 * text. Mutating — gated by `fileWrite`. */
export interface BridgeGitCommitAction extends BridgeActionMetadata {
  kind: 'gitCommit'
  workspaceId: string
  message: string
  /** Stage everything first (the phone's single "Stage all & Commit"
   * button — one round-trip instead of gitStageAll + gitCommit). */
  stageAll?: boolean
}

/** Push the current branch; `setUpstream` publishes a branch with no
 * upstream yet. External mutation — gated by `externalPublish`. */
export interface BridgeGitPushAction extends BridgeActionMetadata {
  kind: 'gitPush'
  workspaceId: string
  setUpstream?: boolean
}

/** List local branches and worktrees for the branch picker. Read-only —
 * gated by `diffReview`, the same tier as `gitSnapshot`. */
export interface BridgeGitBranchesAction extends BridgeActionMetadata {
  kind: 'gitBranches'
  workspaceId: string
}

/** Check out an existing local branch.
 *
 * Mutating — gated by `fileWrite`, because it rewrites the working tree just
 * as a commit does. NOT `externalPublish`: nothing leaves the machine.
 *
 * The executor MUST refuse on a dirty worktree. The desktop popover already
 * disables the control in that state, but a UI gate is not a gate: a phone is
 * an untrusted client and this repo routinely has concurrent desktop sessions
 * editing the same tree, so a checkout landing mid-edit would silently strand
 * or clobber another session's uncommitted work. The refusal is re-derived
 * server-side from a fresh snapshot at execution time. */
export interface BridgeGitCheckoutAction extends BridgeActionMetadata {
  kind: 'gitCheckout'
  workspaceId: string
  branch: string
}

/** Create a local branch (optionally from a start point) without checking it
 * out. Mutating — gated by `fileWrite`.
 *
 * Refuses the `taskwraith/` namespace: those branches belong to the automatic
 * thread/fan-out worktree allocators, which re-adopt by matching Git. */
export interface BridgeGitCreateBranchAction extends BridgeActionMetadata {
  kind: 'gitCreateBranch'
  workspaceId: string
  branch: string
  /** Existing ref to branch from. Omitted → current HEAD. */
  from?: string
}

/**
 * Create a linked worktree. Mutating — gated by `fileWrite`.
 *
 * THE DESTINATION-PATH CONTRACT. This action deliberately has NO `path` field.
 *
 * `GitService.createWorktree` accepts either a caller-supplied absolute `path`
 * or a `name` it resolves itself into
 * `<parent-of-repo>/.taskwraith-worktrees/<repo>/<safe-name>`. The path leg is
 * for the DESKTOP, where a human picked a folder in a file dialog and can see
 * what is already there. A phone can do neither, and an absolute path from a
 * remote device is a filesystem write target chosen by the client — the exact
 * shape the workspace allowlist exists to prevent.
 *
 * So the field is ABSENT from the type rather than present-and-ignored: there
 * is nothing to smuggle, nothing for a future edit to start honouring by
 * accident, and the type itself documents the rule. The Mac derives the
 * destination from `name` alone, and `safePathSegment` reduces it to a single
 * `[A-Za-z0-9._-]` segment, so traversal collapses to a harmless directory name
 * before it reaches git.
 *
 * Note the destination is a SIBLING of the repository, not a child — it is
 * outside the workspace root the `fileWrite` grant nominally covers. That is
 * deliberate (git refuses a worktree nested inside its own repo) and is judged
 * within the grant because the location is Mac-chosen and bounded to the
 * worktree root, and the content is a checkout of a repo the device already
 * holds `fileWrite` on. It is not general filesystem access.
 *
 * Worktree REMOVAL is not offered remotely at all: it is path-addressed and
 * deletes a checkout, so it stays desktop-only.
 */
export interface BridgeGitCreateWorktreeAction extends BridgeActionMetadata {
  kind: 'gitCreateWorktree'
  workspaceId: string
  /** Single path segment the Mac resolves into the worktree root. */
  name: string
  /** Branch to create/check out in the new worktree. Omitted → detached HEAD. */
  branch?: string
}

/** Start or stop watching a chat's pull request.
 *
 * Chat-scoped, not workspace-scoped: the watch descriptor lives on the chat
 * record (`chat.watchedPr`), mirroring the desktop satellite popover.
 *
 * Gated by `diffReview` rather than `pin`: what this really persists is a
 * standing PR *read* subscription, so the capability that gates the one-shot
 * reads (`githubPrStatus` / `githubPrReadiness`) must also gate subscribing to
 * them. Granting `pin` alone must not buy a device polling it could not
 * otherwise perform. `watch: false` clears the descriptor. */
export interface BridgeGithubWatchPrAction extends BridgeActionMetadata {
  kind: 'githubWatchPr'
  /** Carried so the action passes the workspace-allowlist gate like every
   * other chat-scoped variant (`toggleMessagePin`, `togglePinChat`). The
   * descriptor still lands on the chat. */
  workspaceId: string
  chatId: string
  watch: boolean
}

/** Read-only `gh pr view` summary for the current branch. Gated by
 * `diffReview`. */
export interface BridgeGithubPrStatusAction extends BridgeActionMetadata {
  kind: 'githubPrStatus'
  workspaceId: string
}

/** Read-only PR-readiness probe (can a PR be created, should we push
 * first, why not). Gated by `diffReview`. */
export interface BridgeGithubPrReadinessAction extends BridgeActionMetadata {
  kind: 'githubPrReadiness'
  workspaceId: string
}

/** Create a GitHub PR via `gh pr create`. External mutation — gated by
 * `externalPublish`. */
export interface BridgeGithubCreatePrAction extends BridgeActionMetadata {
  kind: 'githubCreatePr'
  workspaceId: string
  title?: string
  body?: string
  draft?: boolean
}

/** Merge the current branch's GitHub PR via `gh pr merge`.
 *
 * Destructive and irreversible from the phone — riding ordinary
 * `githubCreatePr` / `externalPublish` authority would be a security
 * defect. Dual-gated, matching `terminalOpen` / the deferred
 * `workflowDelete` elevation contract:
 *
 * 1. Phone confirmation sheet. `elevationAcknowledged: true` must ride
 *    the frame; decode refuses a missing or false receipt. This bit is
 *    the phone's claim that it showed the sheet. It is NOT host consent
 *    — a paired client can stamp `true` without any Mac involvement.
 * 2. Host-verified approval at execution. The executor calls an injected
 *    `requestGithubMergePrApprovalFn` that MUST go through
 *    `requestAgenticServiceApproval` (the same path `terminalOpen` uses
 *    for `shellCommands`). It must NOT use `beginExternalPublishReceipt`,
 *    which auto-allows `origin: 'ios-bridge'`. A wired `githubMergePrFn`
 *    without that host callback is refused; a forged phone bit never
 *    reaches the merge callback.
 *
 * The Mac derives the PR from the workspace's current branch. A payload
 * that names a PR number, URL, or path is REFUSED, not sanitised — the
 * phone is not entitled to pick a merge target.
 *
 * Host `githubMergePrFn` and `requestGithubMergePrApprovalFn` remain
 * optional on the executor type. Live `src/main/index.ts` injects both.
 * The executor still fail-closes if either is missing: `notWired`
 * (merge fn absent) or a refusal (approval fn absent). Phone merge
 * must stay hidden unless the projected `githubMergePr` capability is
 * true — derived from both callbacks AND workspace `externalPublish`. */
export interface BridgeGithubMergePrAction extends BridgeActionMetadata {
  kind: 'githubMergePr'
  workspaceId: string
  /** Phone confirmation-sheet claim. Must be literal true to decode.
   * Not host consent — see the dual-gate comment above. */
  elevationAcknowledged: boolean
}

/** Create an empty chat thread without starting a run. Used by the iOS
 * "New chat / New ensemble / New global" flows so the phone can land on
 * a welcome surface before the first prompt. */
export interface BridgeCreateThreadParticipant {
  provider: string
  /** Provider-specific model id ('cli-default' when omitted). */
  model?: string
  /** Role label; defaults to the Mac's default role for that provider. */
  role?: string
}

// Phone-side roster edits use the shared desktop ceiling. The bridge-named
// export remains for wire-contract callers and parity tests.
export const MAX_BRIDGE_ENSEMBLE_PARTICIPANTS = MAX_ENSEMBLE_PARTICIPANTS

export interface BridgeCreateThreadAction extends BridgeActionMetadata {
  kind: 'createThread'
  workspaceId: string
  variant: 'workspace' | 'single' | 'ensemble' | 'global' | 'workflow'
  /** Optional client-minted id (e.g. `ios-<uuid>`). When omitted the Mac
   * generates one. */
  threadId?: string
  /** Solo-chat provider when `variant` is `workspace`. */
  provider?: string
  /** Optional display title seed. */
  title?: string
  /** Ensemble roster override (variant 'ensemble'), in speaking order.
   * Omitted → the Mac's default roster. Capped at
   * MAX_BRIDGE_ENSEMBLE_PARTICIPANTS (the panel ceiling);
   * role/instructions default per provider from the Mac's role seeds. */
  participants?: BridgeCreateThreadParticipant[]
}

export interface BridgeRegisterApnsTokenAction extends BridgeActionMetadata {
  kind: 'registerApnsToken'
  /** Pair identifier this device token belongs to. iOS knows it from the
   * completed pairing exchange. */
  pairID: string
  /** Apple-issued push token (hex string). Rotates routinely per OS
   * behavior; iOS re-registers on each new token. */
  deviceToken: string
  /** Targeted APNs gateway. `sandbox` for DEBUG/device builds,
   * `production` for TestFlight/App Store builds. The desktop uses this
   * to pick the right gateway when sending pushes. */
  env: 'production' | 'sandbox'
  /** base64 raw X25519 push-agreement public key, derived on-device from the
   * identity seed. Optional (older app builds omit it); when present the Mac can
   * seal ENCRYPTED rich content for this device's pushes (see pushSeal.ts). */
  agreePub?: string
}

/**
 * A Live Activity push token, so the Mac can keep a lock-screen card fresh
 * after the phone stops being able to talk to it.
 *
 * SEPARATE from `registerApnsToken` on purpose. That one is a per-device
 * registration that rotates rarely and has retry logic wrapped around it; this
 * one fires whenever an activity starts or its token rotates, which is per-run
 * churn. Folding them together would make the registration retry loop fight
 * with routine activity traffic.
 *
 * The token is NOT an APNs device token — it is issued per activity by
 * ActivityKit and is only valid for that activity's topic.
 */
export interface BridgeRegisterLiveActivityTokenAction extends BridgeActionMetadata {
  kind: 'registerLiveActivityToken'
  pairID: string
  /** `'update'` (default) addresses ONE activity and needs `activityRef`.
   *  `'start'` is the app-wide push-to-start token (iOS 17.2+), which addresses
   *  no activity yet — it is what lets the Mac raise a card for a run begun
   *  while the phone app was not running. */
  tokenKind?: 'update' | 'start'
  /** Opaque per-activity handle the phone generated. Pairs a token with the
   *  activity it can update, and lets a later `revoked` message find it.
   *  Required for `update`, absent for `start`. */
  activityRef?: string
  /** `start` only: the phone's whole provider→0xRRGGBB accent table.
   *
   *  It travels because the MAC HAS NO SUCH TABLE — Swift's TWTheme has one and
   *  theme.css has one, and inventing a third here to colour a push-started
   *  activity is the duplicate-catalogue drift class this codebase has been
   *  bitten by. The device that owns the table ships it, so it cannot drift. */
  providerAccents?: Record<string, number>
  /** Hex. Absent means the activity ENDED on-device and the Mac should forget
   *  the token rather than keep pushing into a card that no longer exists. */
  token?: string
  /** Which thread this activity is showing. Mac-side only — it is deliberately
   *  NOT in the activity's content-state or attributes, so the push payload
   *  itself still carries no link back to a conversation. */
  threadId?: string
  /** Anonymous workspace-summary route. Mac-side only, mutually exclusive with
   *  `threadId`, and never copied into the ActivityKit payload. */
  workspaceId?: string
  env: 'production' | 'sandbox'
}

/** Save or delete an ensemble roster preset from a paired device (iOS Roster
 * page). GLOBAL — the preset store is renderer-local (localStorage), not
 * workspace-bound. The host forwards the mutation to the renderer (the source
 * of truth), which persists it and re-syncs the projected list. */
export interface BridgeEnsemblePresetMutateAction extends BridgeActionMetadata {
  kind: 'ensemblePresetMutate'
  op: 'save' | 'delete'
  /** save: the preset name. */
  name?: string
  /** save: participants in speaking order (reuses the roster-update shape). */
  participants?: BridgeRosterParticipant[]
  /** delete: the preset id to remove. */
  presetId?: string
}

/** QR-optional multi-host discovery (Slice 5e). An already-paired phone asks
 * THIS host (the "oracle") to enumerate the tailnet with its stored OAuth
 * credential and report which machines run TaskWraith. No parameters: the host
 * knows itself (own identity) and its paired devices, and drops both from the
 * result. Paired-device-level (like `registerApnsToken`) — not workspace-scoped
 * — and read-only (no desktop state changes). The result comes back UNICAST in
 * the action ack, not via a broadcast. */
export interface BridgeDiscoverTailnetHostsAction extends BridgeActionMetadata {
  kind: 'discoverTailnetHosts'
}

/** Pair-scoped read-only client-initiated full-projection resync. The phone
 * fires this on foreground/notification alive-wake (Slice 1/2) so it can pull
 * the current home projection itself rather than waiting for a Mac push it may
 * have missed while suspended. No workspaceId — it targets the whole visible
 * home projection, which the broadcaster builders already allowlist-filter. The
 * host re-pushes the current snapshot UNICAST to exactly the requesting device
 * (never a broadcast). Read-only: no desktop state changes. */
export interface BridgeFullProjectionResyncAction extends BridgeActionMetadata {
  kind: 'fullProjectionResync'
}

/** Pair-scoped read-only interest assertion from the phone. The host uses it
 * only to avoid encoding per-token run events for threads the phone cannot
 * currently display. `null` means the phone is on a non-thread surface. */
export interface BridgeSetWatchedThreadAction extends BridgeActionMetadata {
  kind: 'setWatchedThread'
  appChatId: string | null
}

export interface BridgeCancelRunAction extends BridgeActionMetadata {
  kind: 'cancelRun'
  workspaceId: string
  threadId: string
  /** Provider id (e.g. `'gemini'`, `'codex'`, `'claude'`, `'kimi'`). Required
   * so the executor can route to the right provider adapter without
   * scanning all of them. iOS knows the provider because it received it
   * with the run record. */
  provider: string
  runId: string
  /** Optional rationale; surfaces in audit logs. */
  message?: string
}

/** Enable or disable a saved workflow from a paired device. The phone MUST
 * NOT supply a workspace id or permission posture: the router derives both
 * from the Mac-owned workflow record before policy evaluation. */
export interface BridgeWorkflowSetEnabledAction extends BridgeActionMetadata {
  kind: 'workflowSetEnabled'
  workflowId: string
  enabled: boolean
}

/** Materialize one immediate occurrence of a saved workflow. As above, the
 * canonical workspace/provider/posture are server-derived from workflowId. */
export interface BridgeWorkflowRunNowAction extends BridgeActionMetadata {
  kind: 'workflowRunNow'
  workflowId: string
}

export interface BridgeEnsembleCancelRoundAction extends BridgeActionMetadata {
  kind: 'ensembleCancelRound'
  workspaceId: string
  threadId: string
  roundId?: string
  message?: string
}

export interface BridgeEnsembleSkipActiveParticipantAction extends BridgeActionMetadata {
  kind: 'ensembleSkipActiveParticipant'
  workspaceId: string
  threadId: string
  roundId?: string
  participantId?: string
  message?: string
}

export interface BridgeEnsembleWakeNowAction extends BridgeActionMetadata {
  kind: 'ensembleWakeNow'
  workspaceId: string
  threadId: string
  wakeupId: string
  message?: string
}

export interface BridgeEnsembleCancelWakeupAction extends BridgeActionMetadata {
  kind: 'ensembleCancelWakeup'
  workspaceId: string
  threadId: string
  wakeupId: string
  message?: string
}

export interface BridgeEnsembleQueuePromptAction extends BridgeActionMetadata {
  kind: 'ensembleQueuePrompt'
  workspaceId: string
  threadId: string
  roundId?: string
  text: string
  message?: string
}

/** One desired roster entry for ensembleRosterUpdate. Array order IS the
 * speaking order. `id` matches an existing participant (preserving its
 * runtime profile / permission / session fields); absent or unknown ids
 * mint a new participant seeded from the Mac's same-provider defaults. */
export interface BridgeRosterParticipant {
  id?: string
  provider: string
  model?: string
  role?: string
  /** Goal/brief — maps to the participant's instructions. */
  brief?: string
  enabled?: boolean
  /** Per-participant approval preset (read_only | default | workspace_write | …) —
   * lets remote clients set plan/default/full permission per participant. */
  permissionPresetId?: string
  /** Per-participant reasoning effort (generic; provider-interpreted: Codex/Grok
   * effort, Claude effort). */
  reasoningEffort?: string
  /** Codex/Kimi service tier or Claude fast mode. */
  fastModeEnabled?: boolean
  /** Kimi K2 thinking toggle. */
  thinkingEnabled?: boolean
  /** Staged fan-out stage ('scout' | 'worker' | 'reviewer' | 'background'); '' clears back
   * to permission-inferred scheduling; absent preserves the current value. */
  stageRole?: string
  /** Optional per-roster marker. Exactly one true value assigns Boss. */
  isBossman?: boolean
  /** Optional per-roster marker. Up to three true values assign Captains. */
  isSecondInCommand?: boolean
}

export interface BridgeSetThreadNotesAction extends BridgeActionMetadata {
  kind: 'setThreadNotes'
  workspaceId: string
  threadId: string
  /** Markdown thread notes; empty string clears. */
  notes: string
}

export interface BridgeSetThreadTitleAction extends BridgeActionMetadata {
  kind: 'setThreadTitle'
  workspaceId: string
  threadId: string
  /** Display name for the chat thread. Whitespace-only titles are rejected. */
  title: string
}

/** Solo→Ensemble seed participant for `setChatKind`. Mirrors the desktop
 * composer's `buildEnsembleSeedParticipantFromChat` output — the Mac's
 * `AppStore.setChatKind` requires the full participant core fields. */
export interface BridgeSetChatKindSeedParticipant {
  id: string
  provider: string
  enabled: boolean
  role: string
  instructions: string
  order: number
  model?: string
  runtimeProfileId?: string
  geminiAuthProfileId?: string | null
  permissionPresetId?: string
  reasoningEffort?: string
  fastModeEnabled?: boolean
  thinkingEnabled?: boolean
  serviceTier?: string
}

/** In-place mid-thread ensemble toggle — mirrors desktop `setChatKind` IPC. */
export interface BridgeSetChatKindAction extends BridgeActionMetadata {
  kind: 'setChatKind'
  workspaceId: string
  threadId: string
  targetKind: 'single' | 'ensemble'
  collaborationMode?: 'panel' | 'team'
  threadPermissionPresetId?: 'read_only' | 'default' | 'workspace_write'
  /** Solo→Ensemble: single seed participant (required unless roster restore applies). */
  seedParticipant?: BridgeSetChatKindSeedParticipant
  /** Ensemble→Solo: canonical provider chosen by the user. */
  canonicalProvider?: string
  canonicalProviderMetadata?: Record<string, unknown>
}

export type BridgeGoalUpdateOperation =
  | 'set'
  | 'edit'
  | 'clear'
  | 'pause'
  | 'resume'
  | 'complete'
  | 'block'

export interface BridgeGoalUpdateAction extends BridgeActionMetadata {
  kind: 'goalUpdate'
  workspaceId: string
  threadId: string
  op: BridgeGoalUpdateOperation
  objective?: string
  reason?: string
}

/** Phone-authored Ensemble blackboard note (desktop post-blackboard-entry parity). */
export interface BridgeBlackboardPostAction extends BridgeActionMetadata {
  kind: 'blackboardPost'
  workspaceId: string
  threadId: string
  value: string
  category?: string
  scope?: string
  key?: string
  /** Phone camera-roll images to attach (desktop picker parity). Persisted
   * Mac-side into the transcript media store, then ingested as the entry's
   * mediaRefs — never raw bytes on the entry itself. */
  imageAttachments?: BridgeImageAttachment[]
}

/** Cast (or move) the human vote on a durable blackboard poll — the phone
 * twin of the desktop BlackboardPollControls. The Mac applies the same
 * validated single-standing-vote semantics as the renderer IPC. */
export interface BridgeBlackboardPollVoteAction extends BridgeActionMetadata {
  kind: 'blackboardPollVote'
  workspaceId: string
  threadId: string
  pollId: string
  choice: string
}

export interface BridgeToggleMessagePinAction extends BridgeActionMetadata {
  kind: 'toggleMessagePin'
  workspaceId: string
  threadId: string
  messageId: string
  pinned: boolean
}

export interface BridgeToggleMessageFeedbackAction extends BridgeActionMetadata {
  kind: 'toggleMessageFeedback'
  workspaceId: string
  threadId: string
  messageId: string
  vote: 'up' | 'down'
  reason?: string
  note?: string
}

export interface BridgeDeleteTranscriptMessageAction extends BridgeActionMetadata {
  kind: 'deleteTranscriptMessage'
  workspaceId: string
  threadId: string
  messageId: string
}

/** Promote a queued Human People comment into a host-owned composer draft.
 * The phone sends identity only; the Mac re-reads and frames canonical content. */
export interface BridgePromoteCollaboratorCommentAction extends BridgeActionMetadata {
  kind: 'promoteCollaboratorComment'
  workspaceId: string
  threadId: string
  messageId: string
}

export interface BridgeProposedPlanDecisionAction extends BridgeActionMetadata {
  kind: 'proposedPlanDecision'
  workspaceId: string
  threadId: string
  /** Id of the assistant message the plan card anchors to (row.id). */
  messageId: string
  /** Status to stamp onto metadata.proposedPlan.status. Only 'dismissed' — the
   * Respond/Dismiss path. APPROVE no longer rides this action: it flips status to
   * 'approved' ATOMICALLY with the implement run inside composerPromptFn (via the
   * proposedPlanImplementOf marker), so there is no 'status flips with no run'
   * channel. The phone never sends a body — the Mac re-reads its canonical plan. */
  decision: 'dismissed'
}

/** Phone write-action on an open Canvas preview (P3): close it or reload its page.
 * The Mac owns the canvas by chatId; `threadId` (== app chat id) flows into the
 * CanvasService ownership ctx, so a phone can only act on its own chat's canvas. */
export interface BridgeCanvasActionAction extends BridgeActionMetadata {
  kind: 'canvasAction'
  workspaceId: string
  threadId: string
  canvasId: string
  action: 'close' | 'reload'
}

export interface BridgeCreateSideChatAction extends BridgeActionMetadata {
  kind: 'createSideChat'
  workspaceId: string
  /** Parent thread the side chat hangs off. */
  threadId: string
  provider?: string
  model?: string
  codexReasoningEffort?: string | null
  claudeReasoningEffort?: string | null
  grokReasoningEffort?: string | null
  museReasoningEffort?: string | null
  ollamaReasoningEffort?: string | null
  cursorReasoningEffort?: string | null
  cursorFastMode?: boolean
  mode?: 'singleProvider' | 'ensembleClone' | 'fanOut'
}

/**
 * Spawn one fresh, context-isolated child under an existing parent thread.
 *
 * provider is a phone proposal, not authority. The wire decoder admits only
 * known seat-provider identifiers, and the Mac MUST revalidate the proposal
 * against current provider admission, credentials, and delegation policy before
 * it creates a run. This action is intentionally spawn-only: a later recall
 * surface must use a distinct action rather than letting a phone supply an
 * arbitrary existing child id.
 */
export interface BridgeCreateSubThreadAction extends BridgeActionMetadata {
  kind: 'createSubThread'
  workspaceId: string
  /** Parent thread the new child belongs to. */
  threadId: string
  provider: string
  prompt: string
  /** Persist the terminal child result back into the parent mailbox. */
  returnResult?: boolean
}

export interface BridgeEnsembleQueueItemAction extends BridgeActionMetadata {
  kind: 'ensembleQueueItem'
  workspaceId: string
  threadId: string
  /** Index into the canonical queue (`queuedPrompts[]`, or legacy `queuedPrompt` fallback). */
  index: number
  /** Optional race guard — first chars of the expected text; the executor
   * rejects if the item at `index` no longer starts with it. */
  textPrefix?: string
  /** 'blackboard' consumes the queued item into a user-authored blackboard
   * note without interrupting the live round. */
  op: 'steerNow' | 'remove' | 'blackboard'
}

export interface BridgeEnsembleRosterUpdateAction extends BridgeActionMetadata {
  kind: 'ensembleRosterUpdate'
  workspaceId: string
  threadId: string
  participants: BridgeRosterParticipant[]
}

export interface BridgeEnsembleSettingsUpdateAction extends BridgeActionMetadata {
  kind: 'ensembleSettingsUpdate'
  workspaceId: string
  threadId: string
  orchestrationMode?: 'turn_bound' | 'continuous'
  maxContinuationHops?: number
  fanoutPolicy?:
    | 'off'
    | 'read_only'
    | 'all'
    | 'locked_writers_with_boss'
    | 'locked_writers_user_preflight'
  ensembleContextChars?: number
  /** Thread-wide Boss/Captain Auto Approvals consent. true = the device
   * showed the consent dialog and the user accepted (the handler stamps
   * mode/confirmedAt and requires exactly one assigned Boss); false =
   * clear the consent. */
  bossmanAutoApprovals?: boolean
}

export interface BridgeEnsembleSteerAction extends BridgeActionMetadata {
  kind: 'ensembleSteer'
  workspaceId: string
  threadId: string
  roundId?: string
  text: string
  message?: string
  /** Phone-attached images — same shape/caps as composerPrompt's. */
  imageAttachments?: BridgeImageAttachment[]
  /** HOST-STAMPED provenance; stripped from the wire exactly as on composerPrompt. */
  origin?: ChatMessageOrigin
}

export interface BridgeSetYoloModeAction extends BridgeActionMetadata {
  kind: 'setYoloMode'
  /** Used to gate this process-wide escalation through the remote
   * workspace allowlist. */
  workspaceId: string
  enabled: boolean
}

/** Pair-authenticated first-thread workspace consent. This deliberately
 * bypasses the workspace gate it creates, but can only name a workspace that
 * Electron already has in its registry. `enabled:false` records no grant and
 * never revokes an existing one; revocation remains a Settings action. */
export interface BridgeSetRemoteWorkspaceAccessAction extends BridgeActionMetadata {
  kind: 'setRemoteWorkspaceAccess'
  workspaceId: string
  enabled: boolean
}

/** Lane-scoped Full Access grant/revoke. The Mac resolves the canonical
 * chat/workspace/provider lane before touching its in-memory receipt store. */
export interface BridgeSetTrustedSessionAction extends BridgeActionMetadata {
  kind: 'setTrustedSession'
  workspaceId: string
  threadId: string
  provider: string
  enabled: boolean
  ensembleParticipantId?: string
  runtimeProfileId?: string
}

export interface BridgeTogglePinChatAction extends BridgeActionMetadata {
  kind: 'togglePinChat'
  workspaceId: string
  appChatId: string
  pinned: boolean
}

export interface BridgeTogglePinWorkspaceAction extends BridgeActionMetadata {
  kind: 'togglePinWorkspace'
  workspaceId: string
  pinned: boolean
}

/** Reversible chat archive/unarchive from a paired device. Same trust tier
 * as `togglePinChat` (organizational, non-destructive) — gated on the
 * existing `pin` capability by Boss ruling; destructive delete is a future
 * action behind its own default-off capability. */
export interface BridgeSetChatArchivedAction extends BridgeActionMetadata {
  kind: 'setChatArchived'
  workspaceId: string
  appChatId: string
  archived: boolean
}

/** Read-only full-markdown transcript request. Thin adapter over the SAME
 * main-process builder desktop's copy-transcript uses
 * (buildChatMarkdownTranscript) so the phone gets byte-identical output,
 * path scrubbing, and the same archived/empty/too-large failure shapes —
 * never a silently-truncated snapshot-window rebuild. */
export interface BridgeChatMarkdownTranscriptAction extends BridgeActionMetadata {
  kind: 'chatMarkdownTranscript'
  workspaceId: string
  appChatId: string
}

/** Read-only raw conversation-message transcript. Uses the desktop
 * buildChatMessageTranscript serializer: user/assistant text only, no labels,
 * tool rows, timestamps, metadata, or handoff annotations. */
export interface BridgeChatMessageTranscriptAction extends BridgeActionMetadata {
  kind: 'chatMessageTranscript'
  workspaceId: string
  appChatId: string
}

/** Fallback for any unrecognized `kind`. The router treats this as a
 * structured deny (no execution) but logs the original kind so we can
 * monitor schema drift between iOS and Electron versions. */
export interface BridgeUnknownAction {
  kind: 'unknown'
  /** Best-effort echo of whatever `kind` value arrived on the wire. */
  rawKind: string
  /** The original parsed object (after JSON parse but before type-gate). */
  raw: unknown
}

export type BridgeActionPayload =
  | BridgeApprovalReplyAction
  | BridgeQuestionReplyAction
  | BridgeQuestionRejectAction
  | BridgeComposerPromptAction
  | BridgeComposerQueuePromptAction
  | BridgeComposerSchedulePromptAction
  | BridgeComposerSteerLiveAction
  | BridgeApprovalLedgerListAction
  | BridgeTerminalOpenAction
  | BridgeTerminalInputAction
  | BridgeTerminalResizeAction
  | BridgeTerminalReadAction
  | BridgeTerminalCloseAction
  | BridgeComposerQueueItemAction
  | BridgeCreateThreadAction
  | BridgeThreadRowExpandAction
  | BridgeThreadMediaFetchAction
  | BridgeThreadSnapshotRequestAction
  | BridgeThreadMessageSendAction
  | BridgeWorkspaceFileListAction
  | BridgeWorkspaceFileReadAction
  | BridgeWorkspaceFileWriteAction
  | BridgeWorkspaceFileDeleteAction
  | BridgeWorkspaceDiffAction
  | BridgeGitSnapshotAction
  | BridgeGitStageAllAction
  | BridgeGitStagePathsAction
  | BridgeGitUnstagePathsAction
  | BridgeGitCommitAction
  | BridgeGitPushAction
  | BridgeGitBranchesAction
  | BridgeGitCheckoutAction
  | BridgeGitCreateBranchAction
  | BridgeGitCreateWorktreeAction
  | BridgeGithubWatchPrAction
  | BridgeGithubPrStatusAction
  | BridgeGithubPrReadinessAction
  | BridgeGithubCreatePrAction
  | BridgeGithubMergePrAction
  | BridgeCancelRunAction
  | BridgeWorkflowSetEnabledAction
  | BridgeWorkflowRunNowAction
  | BridgeEnsembleCancelRoundAction
  | BridgeEnsembleSkipActiveParticipantAction
  | BridgeEnsembleWakeNowAction
  | BridgeEnsembleCancelWakeupAction
  | BridgeEnsembleQueuePromptAction
  | BridgeEnsembleSteerAction
  | BridgeEnsembleRosterUpdateAction
  | BridgeEnsembleSettingsUpdateAction
  | BridgeEnsembleQueueItemAction
  | BridgeCreateSideChatAction
  | BridgeCreateSubThreadAction
  | BridgeSetThreadNotesAction
  | BridgeSetThreadTitleAction
  | BridgeSetChatKindAction
  | BridgeGoalUpdateAction
  | BridgeBlackboardPostAction
  | BridgeBlackboardPollVoteAction
  | BridgeToggleMessagePinAction
  | BridgeToggleMessageFeedbackAction
  | BridgeDeleteTranscriptMessageAction
  | BridgePromoteCollaboratorCommentAction
  | BridgeProposedPlanDecisionAction
  | BridgeCanvasActionAction
  | BridgeRegisterApnsTokenAction
  | BridgeRegisterLiveActivityTokenAction
  | BridgeEnsemblePresetMutateAction
  | BridgeDiscoverTailnetHostsAction
  | BridgeFullProjectionResyncAction
  | BridgeSetWatchedThreadAction
  | BridgeSetYoloModeAction
  | BridgeSetRemoteWorkspaceAccessAction
  | BridgeSetTrustedSessionAction
  | BridgeTogglePinChatAction
  | BridgeTogglePinWorkspaceAction
  | BridgeSetChatArchivedAction
  | BridgeChatMarkdownTranscriptAction
  | BridgeChatMessageTranscriptAction
  | BridgeUnknownAction

export interface DecodedActionPayload {
  payload: BridgeActionPayload
  /** Original raw JSON object (for diagnostics). */
  rawJson: unknown
}

/** Sentinel error type so callers (router) can distinguish decoder failure
 * from policy denial. */
export class BridgeActionPayloadDecodeError extends Error {
  readonly stage: 'base64' | 'utf8' | 'json' | 'shape'
  constructor(stage: BridgeActionPayloadDecodeError['stage'], message: string) {
    super(message)
    this.name = 'BridgeActionPayloadDecodeError'
    this.stage = stage
  }
}

/** Decode a base64-encoded UTF-8 JSON payload into a typed action.
 * Throws `BridgeActionPayloadDecodeError` on each failure stage so the
 * router can return a tailored deny reason ("malformed base64",
 * "malformed JSON", etc.). */
export function decodeBridgeActionPayload(payloadBase64: string): DecodedActionPayload {
  let bytes: Buffer
  try {
    bytes = Buffer.from(payloadBase64, 'base64')
  } catch (err) {
    throw new BridgeActionPayloadDecodeError(
      'base64',
      `Failed to base64-decode payload: ${err instanceof Error ? err.message : String(err)}`
    )
  }
  if (bytes.length === 0) {
    throw new BridgeActionPayloadDecodeError('base64', 'Payload is empty after base64 decode')
  }
  // Buffer.from('garbage!', 'base64') silently produces partial bytes — re-encoding
  // and checking for a mismatch catches obviously-non-base64 inputs. We compare
  // canonical forms (strip padding) since Buffer's output is always padded.
  const reencoded = bytes.toString('base64')
  const canonInput = payloadBase64.replace(/=+$/, '')
  const canonReencoded = reencoded.replace(/=+$/, '')
  if (canonInput !== canonReencoded) {
    throw new BridgeActionPayloadDecodeError(
      'base64',
      'Payload base64 does not round-trip — likely corrupted on the wire'
    )
  }

  let text: string
  try {
    text = bytes.toString('utf-8')
  } catch (err) {
    throw new BridgeActionPayloadDecodeError(
      'utf8',
      `Failed UTF-8 decode: ${err instanceof Error ? err.message : String(err)}`
    )
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new BridgeActionPayloadDecodeError(
      'json',
      `Malformed JSON in payload: ${err instanceof Error ? err.message : String(err)}`
    )
  }

  stripHostStampedFields(parsed)
  const payload = coerceToPayload(parsed)
  return { payload, rawJson: parsed }
}

/**
 * Fields the host stamps on an action AFTER decoding — provenance it observed
 * itself — must never arrive over the wire, or a paired device could claim
 * them. Stripped in place, before the type gate, so neither the payload nor
 * `rawJson` carries a value the sender chose.
 */
function stripHostStampedFields(parsed: unknown): void {
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    delete (parsed as Record<string, unknown>).origin
  }
}

/** Extract the workspace id from a payload variant for allowlist lookups.
 * Returns null for `unknown` actions (so callers can deny with
 * "unrecognized action") and for non-workspace-bound variants like
 * `registerApnsToken` (which are paired-device-level, not workspace-level).
 * Combine with `payloadRequiresWorkspaceGating` to decide whether a null
 * workspaceId is a legitimate skip or a malformed payload. */
export function workspaceIdFromPayload(payload: BridgeActionPayload): string | null {
  switch (payload.kind) {
    case 'approvalReply':
    case 'questionReply':
    case 'questionReject':
    case 'composerPrompt':
    case 'composerQueuePrompt':
    case 'composerSchedulePrompt':
    case 'composerSteerLive':
    case 'approvalLedgerList':
    case 'terminalOpen':
    case 'terminalInput':
    case 'terminalResize':
    case 'terminalRead':
    case 'terminalClose':
    case 'composerQueueItem':
    case 'createThread':
    case 'threadRowExpand':
    case 'threadMediaFetch':
    case 'threadSnapshotRequest':
    case 'threadMessage':
    case 'workspaceFileList':
    case 'workspaceFileRead':
    case 'workspaceFileWrite':
    case 'workspaceFileDelete':
    case 'workspaceDiff':
    case 'gitSnapshot':
    case 'gitStageAll':
    case 'gitStagePaths':
    case 'gitUnstagePaths':
    case 'gitCommit':
    case 'gitPush':
    case 'gitBranches':
    case 'gitCheckout':
    case 'gitCreateBranch':
    case 'gitCreateWorktree':
    case 'githubWatchPr':
    case 'githubPrStatus':
    case 'githubPrReadiness':
    case 'githubCreatePr':
    case 'githubMergePr':
    case 'cancelRun':
    case 'ensembleCancelRound':
    case 'ensembleSkipActiveParticipant':
    case 'ensembleWakeNow':
    case 'ensembleCancelWakeup':
    case 'ensembleQueuePrompt':
    case 'ensembleSteer':
    case 'ensembleRosterUpdate':
    case 'ensembleSettingsUpdate':
    case 'ensembleQueueItem':
    case 'createSideChat':
    case 'createSubThread':
    case 'setThreadNotes':
    case 'setThreadTitle':
    case 'setChatKind':
    case 'goalUpdate':
    case 'blackboardPost':
    case 'blackboardPollVote':
    case 'toggleMessagePin':
    case 'toggleMessageFeedback':
    case 'deleteTranscriptMessage':
    case 'promoteCollaboratorComment':
    case 'proposedPlanDecision':
    case 'canvasAction':
    case 'setYoloMode':
    case 'setRemoteWorkspaceAccess':
    case 'setTrustedSession':
    case 'togglePinChat':
    case 'togglePinWorkspace':
    case 'setChatArchived':
    case 'chatMarkdownTranscript':
    case 'chatMessageTranscript':
      return payload.workspaceId
    case 'workflowSetEnabled':
    case 'workflowRunNow':
    case 'registerApnsToken':
    case 'registerLiveActivityToken':
    case 'ensemblePresetMutate':
    case 'discoverTailnetHosts':
    case 'fullProjectionResync':
    case 'setWatchedThread':
    case 'unknown':
      return null
  }
}

export function actionIdFromPayload(payload: BridgeActionPayload): string | null {
  if (payload.kind === 'unknown') return null
  return payload.actionId ?? null
}

export function expiresAtFromPayload(payload: BridgeActionPayload): number | null {
  if (payload.kind === 'unknown') return null
  return payload.expiresAt ?? null
}

/** Whether a payload variant must pass the workspace-allowlist gate.
 * Most action kinds are workspace-bound; `registerApnsToken` is a
 * paired-device-level system action and bypasses (the pair gate at the
 * QUIC layer is the only authentication needed). */
export function payloadRequiresWorkspaceGating(payload: BridgeActionPayload): boolean {
  switch (payload.kind) {
    case 'approvalReply':
    case 'questionReply':
    case 'questionReject':
    case 'composerPrompt':
    case 'composerQueuePrompt':
    case 'composerSchedulePrompt':
    case 'composerSteerLive':
    case 'terminalOpen':
    case 'terminalInput':
    case 'terminalResize':
    case 'terminalRead':
    case 'terminalClose':
    case 'approvalLedgerList':
    case 'composerQueueItem':
    case 'createThread':
    case 'threadRowExpand':
    case 'threadMediaFetch':
    case 'threadSnapshotRequest':
    case 'threadMessage':
    case 'workspaceFileList':
    case 'workspaceFileRead':
    case 'workspaceFileWrite':
    case 'workspaceFileDelete':
    case 'workspaceDiff':
    case 'gitSnapshot':
    case 'gitStageAll':
    case 'gitStagePaths':
    case 'gitUnstagePaths':
    case 'gitCommit':
    case 'gitPush':
    case 'gitBranches':
    case 'gitCheckout':
    case 'gitCreateBranch':
    case 'gitCreateWorktree':
    case 'githubWatchPr':
    case 'githubPrStatus':
    case 'githubPrReadiness':
    case 'githubCreatePr':
    case 'githubMergePr':
    case 'cancelRun':
    case 'workflowSetEnabled':
    case 'workflowRunNow':
    case 'ensembleCancelRound':
    case 'ensembleSkipActiveParticipant':
    case 'ensembleWakeNow':
    case 'ensembleCancelWakeup':
    case 'ensembleQueuePrompt':
    case 'ensembleSteer':
    case 'ensembleRosterUpdate':
    case 'ensembleSettingsUpdate':
    case 'ensembleQueueItem':
    case 'createSideChat':
    case 'createSubThread':
    case 'setThreadNotes':
    case 'setThreadTitle':
    case 'setChatKind':
    case 'goalUpdate':
    case 'blackboardPost':
    case 'blackboardPollVote':
    case 'toggleMessagePin':
    case 'toggleMessageFeedback':
    case 'deleteTranscriptMessage':
    case 'promoteCollaboratorComment':
    case 'proposedPlanDecision':
    case 'canvasAction':
    case 'setYoloMode':
    case 'setTrustedSession':
    case 'togglePinChat':
    case 'togglePinWorkspace':
    case 'setChatArchived':
    case 'chatMarkdownTranscript':
    case 'chatMessageTranscript':
      return true
    case 'registerApnsToken':
      // falls through: ensemblePresetMutate is pair-gated only (no workspace
      // allowlist), like registerApnsToken. Roster presets are the user's OWN
      // global data and the QUIC pair binding authenticates the device as theirs.
      // APPLYING a preset is separately workspace-gated (ensembleRosterUpdate →
      // 'steer'), and any elevated per-participant permission is re-clamped at run
      // dispatch, so a preset write can't escalate privilege.
      // eslint-disable-next-line no-fallthrough
    case 'registerLiveActivityToken':
    case 'ensemblePresetMutate':
    case 'discoverTailnetHosts':
    case 'fullProjectionResync':
    case 'setWatchedThread':
    case 'setRemoteWorkspaceAccess':
      return false
    case 'unknown':
      // Unknown variants are rejected upstream; the gating question
      // doesn't apply. Return true so a stray unknown-with-workspaceId
      // still gets routed through the workspace path defensively.
      return true
  }
}

/** Legacy coarse classification for compatibility tests and older call sites.
 * The router now uses fine-grained allowlist capabilities, but this remains
 * useful for documenting which payloads mutate desktop-side state (kick off a
 * new run, cancel an in-flight one, inject input into an agent). The
 * non-mutating set — approvalReply, questionReject — is iOS responding to
 * desktop-initiated prompts.
 *
 * Notes on individual variants:
 *   - `approvalReply`: responding to an approval prompt the DESKTOP
 *     already surfaced. The decision itself doesn't initiate new work;
 *     it lets an already-pending tool call proceed. Allowed in read-only.
 *   - `questionReject`: declining to provide input. Strictly less
 *     mutating than answering. Allowed in read-only.
 *   - `questionReply`: provides TYPED INPUT to an in-flight agent. This
 *     is real data flowing into the workspace's state. Blocked in
 *     read-only.
 *   - `composerPrompt`: initiates a new turn. Clearly mutating.
 *   - `cancelRun`: terminates an in-flight run. Read-only blocks; the
 *     desktop user still has full control. (We might revisit this if
 *     "safety cancel from phone" becomes a desired feature, but the
 *     conservative read-only semantic is to deny.)
 *   - `registerApnsToken`: never reaches this check — it bypasses
 *     workspace gating entirely via `payloadRequiresWorkspaceGating`.
 *   - `unknown`: classify defensively as mutating so a forward-compat
 *     unknown action can't sneak past read-only gating.
 */
/**
 * Note on `threadMessage`: it writes into ANOTHER thread's durable inbox, so it
 * belongs in this list. Omitting it would classify a cross-thread write as
 * read-only — exactly what the list exists to prevent.
 */
export function payloadIsMutating(payload: BridgeActionPayload): boolean {
  switch (payload.kind) {
    case 'composerPrompt':
    case 'composerQueuePrompt':
    case 'composerSchedulePrompt':
    case 'composerSteerLive':
    case 'terminalOpen':
    case 'terminalInput':
    case 'terminalResize':
    case 'terminalClose':
    case 'composerQueueItem':
    case 'createThread':
    case 'threadMessage':
    case 'cancelRun':
    case 'workflowSetEnabled':
    case 'workflowRunNow':
    case 'questionReply':
    case 'ensembleCancelRound':
    case 'ensembleSkipActiveParticipant':
    case 'ensembleWakeNow':
    case 'ensembleCancelWakeup':
    case 'ensembleQueuePrompt':
    case 'ensembleSteer':
    case 'ensembleRosterUpdate':
    case 'ensembleSettingsUpdate':
    case 'ensembleQueueItem':
    case 'createSideChat':
    case 'createSubThread':
    case 'setThreadNotes':
    case 'setThreadTitle':
    case 'setChatKind':
    case 'goalUpdate':
    case 'blackboardPost':
    case 'blackboardPollVote':
    case 'toggleMessagePin':
    case 'toggleMessageFeedback':
    case 'deleteTranscriptMessage':
    case 'promoteCollaboratorComment':
    case 'proposedPlanDecision':
    case 'canvasAction':
    case 'setYoloMode':
    case 'setRemoteWorkspaceAccess':
    case 'setTrustedSession':
    case 'togglePinChat':
    case 'togglePinWorkspace':
    case 'setChatArchived':
    case 'workspaceFileWrite':
    case 'workspaceFileDelete':
    case 'gitStageAll':
    case 'gitStagePaths':
    case 'gitUnstagePaths':
    case 'gitCommit':
    case 'gitPush':
    case 'gitCheckout':
    case 'gitCreateBranch':
    case 'gitCreateWorktree':
    case 'githubWatchPr':
    case 'githubCreatePr':
    case 'githubMergePr':
    case 'registerApnsToken':
    case 'registerLiveActivityToken':
    case 'ensemblePresetMutate':
      return true
    case 'approvalReply':
    case 'questionReject':
    case 'threadSnapshotRequest':
    case 'threadRowExpand':
    case 'threadMediaFetch':
    case 'workspaceFileList':
    case 'workspaceFileRead':
    case 'workspaceDiff':
    case 'gitSnapshot':
    case 'gitBranches':
    case 'githubPrStatus':
    case 'githubPrReadiness':
    case 'discoverTailnetHosts':
    case 'fullProjectionResync':
    case 'setWatchedThread':
    case 'chatMarkdownTranscript':
    case 'chatMessageTranscript':
    case 'approvalLedgerList':
    case 'terminalRead':
      return false
    case 'unknown':
      return true
  }
}

// MARK: - Shape gates

function coerceToPayload(parsed: unknown): BridgeActionPayload {
  if (!isRecord(parsed) || typeof parsed.kind !== 'string') {
    return { kind: 'unknown', rawKind: '?', raw: parsed }
  }
  switch (parsed.kind) {
    case 'approvalReply':
      return isApprovalReply(parsed)
        ? (parsed as unknown as BridgeApprovalReplyAction)
        : { kind: 'unknown', rawKind: 'approvalReply', raw: parsed }
    case 'questionReply':
      return isQuestionReply(parsed)
        ? (parsed as unknown as BridgeQuestionReplyAction)
        : { kind: 'unknown', rawKind: 'questionReply', raw: parsed }
    case 'questionReject':
      return isQuestionReject(parsed)
        ? (parsed as unknown as BridgeQuestionRejectAction)
        : { kind: 'unknown', rawKind: 'questionReject', raw: parsed }
    case 'composerPrompt':
      return isComposerPrompt(parsed)
        ? (parsed as unknown as BridgeComposerPromptAction)
        : { kind: 'unknown', rawKind: 'composerPrompt', raw: parsed }
    case 'composerQueuePrompt':
      return isComposerPrompt(parsed)
        ? (parsed as unknown as BridgeComposerQueuePromptAction)
        : { kind: 'unknown', rawKind: 'composerQueuePrompt', raw: parsed }
    case 'composerSchedulePrompt':
      return isComposerPrompt(parsed)
        ? (parsed as unknown as BridgeComposerSchedulePromptAction)
        : { kind: 'unknown', rawKind: 'composerSchedulePrompt', raw: parsed }
    case 'composerSteerLive':
      return isComposerSteerLive(parsed)
        ? (parsed as unknown as BridgeComposerSteerLiveAction)
        : { kind: 'unknown', rawKind: 'composerSteerLive', raw: parsed }
    case 'terminalOpen':
      return isTerminalOpen(parsed)
        ? (parsed as unknown as BridgeTerminalOpenAction)
        : { kind: 'unknown', rawKind: 'terminalOpen', raw: parsed }
    case 'terminalInput':
      return isTerminalInput(parsed)
        ? (parsed as unknown as BridgeTerminalInputAction)
        : { kind: 'unknown', rawKind: 'terminalInput', raw: parsed }
    case 'terminalResize':
      return isTerminalResize(parsed)
        ? (parsed as unknown as BridgeTerminalResizeAction)
        : { kind: 'unknown', rawKind: 'terminalResize', raw: parsed }
    case 'terminalRead':
      return isTerminalRead(parsed)
        ? (parsed as unknown as BridgeTerminalReadAction)
        : { kind: 'unknown', rawKind: 'terminalRead', raw: parsed }
    case 'terminalClose':
      return isTerminalClose(parsed)
        ? (parsed as unknown as BridgeTerminalCloseAction)
        : { kind: 'unknown', rawKind: 'terminalClose', raw: parsed }
    case 'approvalLedgerList':
      return isApprovalLedgerList(parsed)
        ? (parsed as unknown as BridgeApprovalLedgerListAction)
        : { kind: 'unknown', rawKind: 'approvalLedgerList', raw: parsed }
    case 'composerQueueItem':
      return isComposerQueueItem(parsed)
        ? (parsed as unknown as BridgeComposerQueueItemAction)
        : { kind: 'unknown', rawKind: 'composerQueueItem', raw: parsed }
    case 'createThread':
      return isCreateThread(parsed)
        ? (parsed as unknown as BridgeCreateThreadAction)
        : { kind: 'unknown', rawKind: 'createThread', raw: parsed }
    case 'threadRowExpand':
      return isThreadRowExpand(parsed)
        ? (parsed as unknown as BridgeThreadRowExpandAction)
        : { kind: 'unknown', rawKind: 'threadRowExpand', raw: parsed }
    case 'threadMediaFetch':
      return isThreadMediaFetch(parsed)
        ? (parsed as unknown as BridgeThreadMediaFetchAction)
        : { kind: 'unknown', rawKind: 'threadMediaFetch', raw: parsed }
    case 'threadSnapshotRequest':
      return isThreadSnapshotRequest(parsed)
        ? (parsed as unknown as BridgeThreadSnapshotRequestAction)
        : { kind: 'unknown', rawKind: 'threadSnapshotRequest', raw: parsed }
    case 'threadMessage':
      return isThreadMessageSend(parsed)
        ? (parsed as unknown as BridgeThreadMessageSendAction)
        : { kind: 'unknown', rawKind: 'threadMessage', raw: parsed }
    case 'workspaceFileList':
      return isWorkspaceFileList(parsed)
        ? (parsed as unknown as BridgeWorkspaceFileListAction)
        : { kind: 'unknown', rawKind: 'workspaceFileList', raw: parsed }
    case 'workspaceFileRead':
      return isWorkspaceFileRead(parsed)
        ? (parsed as unknown as BridgeWorkspaceFileReadAction)
        : { kind: 'unknown', rawKind: 'workspaceFileRead', raw: parsed }
    case 'workspaceFileWrite':
      return isWorkspaceFileWrite(parsed)
        ? (parsed as unknown as BridgeWorkspaceFileWriteAction)
        : { kind: 'unknown', rawKind: 'workspaceFileWrite', raw: parsed }
    case 'workspaceFileDelete':
      return isWorkspaceFileDelete(parsed)
        ? (parsed as unknown as BridgeWorkspaceFileDeleteAction)
        : { kind: 'unknown', rawKind: 'workspaceFileDelete', raw: parsed }
    case 'workspaceDiff':
      return isWorkspaceDiff(parsed)
        ? (parsed as unknown as BridgeWorkspaceDiffAction)
        : { kind: 'unknown', rawKind: 'workspaceDiff', raw: parsed }
    case 'gitSnapshot':
      return isGitSnapshot(parsed)
        ? (parsed as unknown as BridgeGitSnapshotAction)
        : { kind: 'unknown', rawKind: 'gitSnapshot', raw: parsed }
    case 'gitStageAll':
      return isWorkspaceScopedGitRead(parsed)
        ? (parsed as unknown as BridgeGitStageAllAction)
        : { kind: 'unknown', rawKind: 'gitStageAll', raw: parsed }
    case 'gitStagePaths':
      return isGitPaths(parsed)
        ? (parsed as unknown as BridgeGitStagePathsAction)
        : { kind: 'unknown', rawKind: 'gitStagePaths', raw: parsed }
    case 'gitUnstagePaths':
      return isGitPaths(parsed)
        ? (parsed as unknown as BridgeGitUnstagePathsAction)
        : { kind: 'unknown', rawKind: 'gitUnstagePaths', raw: parsed }
    case 'gitCommit':
      return isGitCommit(parsed)
        ? (parsed as unknown as BridgeGitCommitAction)
        : { kind: 'unknown', rawKind: 'gitCommit', raw: parsed }
    case 'gitPush':
      return isGitPush(parsed)
        ? (parsed as unknown as BridgeGitPushAction)
        : { kind: 'unknown', rawKind: 'gitPush', raw: parsed }
    case 'gitBranches':
      return isWorkspaceScopedGitRead(parsed)
        ? (parsed as unknown as BridgeGitBranchesAction)
        : { kind: 'unknown', rawKind: 'gitBranches', raw: parsed }
    case 'gitCheckout':
      return isGitCheckout(parsed)
        ? (parsed as unknown as BridgeGitCheckoutAction)
        : { kind: 'unknown', rawKind: 'gitCheckout', raw: parsed }
    case 'gitCreateBranch':
      return isGitCreateBranch(parsed)
        ? (parsed as unknown as BridgeGitCreateBranchAction)
        : { kind: 'unknown', rawKind: 'gitCreateBranch', raw: parsed }
    case 'gitCreateWorktree':
      return isGitCreateWorktree(parsed)
        ? (parsed as unknown as BridgeGitCreateWorktreeAction)
        : { kind: 'unknown', rawKind: 'gitCreateWorktree', raw: parsed }
    case 'githubWatchPr':
      return isGithubWatchPr(parsed)
        ? (parsed as unknown as BridgeGithubWatchPrAction)
        : { kind: 'unknown', rawKind: 'githubWatchPr', raw: parsed }
    case 'githubPrStatus':
      return isWorkspaceScopedGitRead(parsed)
        ? (parsed as unknown as BridgeGithubPrStatusAction)
        : { kind: 'unknown', rawKind: 'githubPrStatus', raw: parsed }
    case 'githubPrReadiness':
      return isWorkspaceScopedGitRead(parsed)
        ? (parsed as unknown as BridgeGithubPrReadinessAction)
        : { kind: 'unknown', rawKind: 'githubPrReadiness', raw: parsed }
    case 'githubCreatePr':
      return isGithubCreatePr(parsed)
        ? (parsed as unknown as BridgeGithubCreatePrAction)
        : { kind: 'unknown', rawKind: 'githubCreatePr', raw: parsed }
    case 'githubMergePr':
      return isGithubMergePr(parsed)
        ? (parsed as unknown as BridgeGithubMergePrAction)
        : { kind: 'unknown', rawKind: 'githubMergePr', raw: parsed }
    case 'cancelRun':
      return isCancelRun(parsed)
        ? (parsed as unknown as BridgeCancelRunAction)
        : { kind: 'unknown', rawKind: 'cancelRun', raw: parsed }
    case 'workflowSetEnabled':
      return isWorkflowSetEnabled(parsed)
        ? (parsed as unknown as BridgeWorkflowSetEnabledAction)
        : { kind: 'unknown', rawKind: 'workflowSetEnabled', raw: parsed }
    case 'workflowRunNow':
      return isWorkflowRunNow(parsed)
        ? (parsed as unknown as BridgeWorkflowRunNowAction)
        : { kind: 'unknown', rawKind: 'workflowRunNow', raw: parsed }
    case 'ensembleCancelRound':
      return isEnsembleCancelRound(parsed)
        ? (parsed as unknown as BridgeEnsembleCancelRoundAction)
        : { kind: 'unknown', rawKind: 'ensembleCancelRound', raw: parsed }
    case 'ensembleSkipActiveParticipant':
      return isEnsembleSkipActiveParticipant(parsed)
        ? (parsed as unknown as BridgeEnsembleSkipActiveParticipantAction)
        : { kind: 'unknown', rawKind: 'ensembleSkipActiveParticipant', raw: parsed }
    case 'ensembleWakeNow':
      return isEnsembleWakeNow(parsed)
        ? (parsed as unknown as BridgeEnsembleWakeNowAction)
        : { kind: 'unknown', rawKind: 'ensembleWakeNow', raw: parsed }
    case 'ensembleCancelWakeup':
      return isEnsembleCancelWakeup(parsed)
        ? (parsed as unknown as BridgeEnsembleCancelWakeupAction)
        : { kind: 'unknown', rawKind: 'ensembleCancelWakeup', raw: parsed }
    case 'ensembleQueuePrompt':
      return isEnsembleQueuePrompt(parsed)
        ? (parsed as unknown as BridgeEnsembleQueuePromptAction)
        : { kind: 'unknown', rawKind: 'ensembleQueuePrompt', raw: parsed }
    case 'ensembleSteer':
      return isEnsembleSteer(parsed)
        ? (parsed as unknown as BridgeEnsembleSteerAction)
        : { kind: 'unknown', rawKind: 'ensembleSteer', raw: parsed }
    case 'ensembleRosterUpdate':
      return isEnsembleRosterUpdate(parsed)
        ? (parsed as unknown as BridgeEnsembleRosterUpdateAction)
        : { kind: 'unknown', rawKind: 'ensembleRosterUpdate', raw: parsed }
    case 'ensembleSettingsUpdate':
      return isEnsembleSettingsUpdate(parsed)
        ? (parsed as unknown as BridgeEnsembleSettingsUpdateAction)
        : { kind: 'unknown', rawKind: 'ensembleSettingsUpdate', raw: parsed }
    case 'ensembleQueueItem':
      return isEnsembleQueueItem(parsed)
        ? (parsed as unknown as BridgeEnsembleQueueItemAction)
        : { kind: 'unknown', rawKind: 'ensembleQueueItem', raw: parsed }
    case 'createSideChat':
      return isCreateSideChat(parsed)
        ? (parsed as unknown as BridgeCreateSideChatAction)
        : { kind: 'unknown', rawKind: 'createSideChat', raw: parsed }
    case 'createSubThread':
      return isCreateSubThread(parsed)
        ? (parsed as unknown as BridgeCreateSubThreadAction)
        : { kind: 'unknown', rawKind: 'createSubThread', raw: parsed }
    case 'setThreadNotes':
      return isSetThreadNotes(parsed)
        ? (parsed as unknown as BridgeSetThreadNotesAction)
        : { kind: 'unknown', rawKind: 'setThreadNotes', raw: parsed }
    case 'setThreadTitle':
      return isSetThreadTitle(parsed)
        ? (parsed as unknown as BridgeSetThreadTitleAction)
        : { kind: 'unknown', rawKind: 'setThreadTitle', raw: parsed }
    case 'setChatKind':
      return isSetChatKind(parsed)
        ? (parsed as unknown as BridgeSetChatKindAction)
        : { kind: 'unknown', rawKind: 'setChatKind', raw: parsed }
    case 'goalUpdate':
      return isGoalUpdate(parsed)
        ? (parsed as unknown as BridgeGoalUpdateAction)
        : { kind: 'unknown', rawKind: 'goalUpdate', raw: parsed }
    case 'blackboardPost':
      return isBlackboardPost(parsed)
        ? (parsed as unknown as BridgeBlackboardPostAction)
        : { kind: 'unknown', rawKind: 'blackboardPost', raw: parsed }
    case 'blackboardPollVote':
      return isBlackboardPollVote(parsed)
        ? (parsed as unknown as BridgeBlackboardPollVoteAction)
        : { kind: 'unknown', rawKind: 'blackboardPollVote', raw: parsed }
    case 'toggleMessagePin':
      return isToggleMessagePin(parsed)
        ? (parsed as unknown as BridgeToggleMessagePinAction)
        : { kind: 'unknown', rawKind: 'toggleMessagePin', raw: parsed }
    case 'toggleMessageFeedback':
      return isToggleMessageFeedback(parsed)
        ? (parsed as unknown as BridgeToggleMessageFeedbackAction)
        : { kind: 'unknown', rawKind: 'toggleMessageFeedback', raw: parsed }
    case 'deleteTranscriptMessage':
      return isDeleteTranscriptMessage(parsed)
        ? (parsed as unknown as BridgeDeleteTranscriptMessageAction)
        : { kind: 'unknown', rawKind: 'deleteTranscriptMessage', raw: parsed }
    case 'promoteCollaboratorComment':
      return isPromoteCollaboratorComment(parsed)
        ? (parsed as unknown as BridgePromoteCollaboratorCommentAction)
        : { kind: 'unknown', rawKind: 'promoteCollaboratorComment', raw: parsed }
    case 'proposedPlanDecision':
      return isProposedPlanDecision(parsed)
        ? (parsed as unknown as BridgeProposedPlanDecisionAction)
        : { kind: 'unknown', rawKind: 'proposedPlanDecision', raw: parsed }
    case 'canvasAction':
      return isCanvasAction(parsed)
        ? (parsed as unknown as BridgeCanvasActionAction)
        : { kind: 'unknown', rawKind: 'canvasAction', raw: parsed }
    case 'registerApnsToken':
      return isRegisterApnsToken(parsed)
        ? (parsed as unknown as BridgeRegisterApnsTokenAction)
        : { kind: 'unknown', rawKind: 'registerApnsToken', raw: parsed }
    case 'registerLiveActivityToken':
      return isRegisterLiveActivityToken(parsed)
        ? (parsed as unknown as BridgeRegisterLiveActivityTokenAction)
        : { kind: 'unknown', rawKind: 'registerLiveActivityToken', raw: parsed }
    case 'ensemblePresetMutate':
      return isEnsemblePresetMutate(parsed)
        ? (parsed as unknown as BridgeEnsemblePresetMutateAction)
        : { kind: 'unknown', rawKind: 'ensemblePresetMutate', raw: parsed }
    case 'discoverTailnetHosts':
      return isDiscoverTailnetHosts(parsed)
        ? (parsed as unknown as BridgeDiscoverTailnetHostsAction)
        : { kind: 'unknown', rawKind: 'discoverTailnetHosts', raw: parsed }
    case 'fullProjectionResync':
      return isFullProjectionResync(parsed)
        ? (parsed as unknown as BridgeFullProjectionResyncAction)
        : { kind: 'unknown', rawKind: 'fullProjectionResync', raw: parsed }
    case 'setWatchedThread':
      return isSetWatchedThread(parsed)
        ? (parsed as unknown as BridgeSetWatchedThreadAction)
        : { kind: 'unknown', rawKind: 'setWatchedThread', raw: parsed }
    case 'setYoloMode':
      return isSetYoloMode(parsed)
        ? (parsed as unknown as BridgeSetYoloModeAction)
        : { kind: 'unknown', rawKind: 'setYoloMode', raw: parsed }
    case 'setRemoteWorkspaceAccess':
      return isSetRemoteWorkspaceAccess(parsed)
        ? (parsed as unknown as BridgeSetRemoteWorkspaceAccessAction)
        : { kind: 'unknown', rawKind: 'setRemoteWorkspaceAccess', raw: parsed }
    case 'setTrustedSession':
      return isSetTrustedSession(parsed)
        ? (parsed as unknown as BridgeSetTrustedSessionAction)
        : { kind: 'unknown', rawKind: 'setTrustedSession', raw: parsed }
    case 'togglePinChat':
      return isTogglePinChat(parsed)
        ? (parsed as unknown as BridgeTogglePinChatAction)
        : { kind: 'unknown', rawKind: 'togglePinChat', raw: parsed }
    case 'togglePinWorkspace':
      return isTogglePinWorkspace(parsed)
        ? (parsed as unknown as BridgeTogglePinWorkspaceAction)
        : { kind: 'unknown', rawKind: 'togglePinWorkspace', raw: parsed }
    case 'setChatArchived':
      return isSetChatArchived(parsed)
        ? (parsed as unknown as BridgeSetChatArchivedAction)
        : { kind: 'unknown', rawKind: 'setChatArchived', raw: parsed }
    case 'chatMarkdownTranscript':
      return isChatMarkdownTranscript(parsed)
        ? (parsed as unknown as BridgeChatMarkdownTranscriptAction)
        : { kind: 'unknown', rawKind: 'chatMarkdownTranscript', raw: parsed }
    case 'chatMessageTranscript':
      return isChatMessageTranscript(parsed)
        ? (parsed as unknown as BridgeChatMessageTranscriptAction)
        : { kind: 'unknown', rawKind: 'chatMessageTranscript', raw: parsed }
    default:
      return { kind: 'unknown', rawKind: parsed.kind, raw: parsed }
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function isApprovalReply(v: Record<string, unknown>): boolean {
  const decision = v.decision
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.threadId === 'string' &&
    typeof v.toolCallId === 'string' &&
    isBridgeApprovalDecision(decision) &&
    (v.message === undefined || typeof v.message === 'string')
  )
}

function isBridgeApprovalDecision(value: unknown): value is BridgeApprovalDecision {
  return (BRIDGE_APPROVAL_DECISIONS as readonly unknown[]).includes(value)
}

function isQuestionReply(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    v.workspaceId.trim().length > 0 &&
    typeof v.threadId === 'string' &&
    v.threadId.trim().length > 0 &&
    (v.runId === undefined || (typeof v.runId === 'string' && v.runId.trim().length > 0)) &&
    typeof v.promptId === 'string' &&
    v.promptId.trim().length > 0 &&
    isOptionalQuestionReceiptId(v.receiptId) &&
    typeof v.answer === 'string' &&
    v.answer.length <= BRIDGE_QUESTION_ANSWER_MAX_CHARS &&
    (v.isCustom === undefined || typeof v.isCustom === 'boolean')
  )
}

function isQuestionReject(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    v.workspaceId.trim().length > 0 &&
    typeof v.threadId === 'string' &&
    v.threadId.trim().length > 0 &&
    (v.runId === undefined || (typeof v.runId === 'string' && v.runId.trim().length > 0)) &&
    typeof v.promptId === 'string' &&
    v.promptId.trim().length > 0 &&
    isOptionalQuestionReceiptId(v.receiptId) &&
    (v.message === undefined ||
      (typeof v.message === 'string' &&
        v.message.length <= BRIDGE_QUESTION_REJECT_MESSAGE_MAX_CHARS))
  )
}

function isOptionalQuestionReceiptId(value: unknown): boolean {
  return (
    value === undefined ||
    (typeof value === 'string' &&
      value.length > 0 &&
      value.length <= BRIDGE_QUESTION_RECEIPT_ID_MAX_CHARS &&
      value.trim() === value &&
      !hasAsciiControlCharacter(value))
  )
}

function hasAsciiControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0)
    return code <= 0x1f || code === 0x7f
  })
}

const MAX_IMAGE_ATTACHMENTS = 15
const MAX_IMAGE_ATTACHMENT_BASE64_CHARS = 460_000
const MAX_IMAGE_ATTACHMENT_COMBINED_BASE64 =
  MAX_IMAGE_ATTACHMENTS * MAX_IMAGE_ATTACHMENT_BASE64_CHARS

function isImageAttachments(value: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_IMAGE_ATTACHMENTS) {
    return false
  }
  let combined = 0
  for (const entry of value) {
    if (!isRecord(entry)) return false
    if (typeof entry.mimeType !== 'string' || !entry.mimeType.startsWith('image/')) return false
    if (typeof entry.dataBase64 !== 'string' || entry.dataBase64.length === 0) return false
    if (entry.dataBase64.length > MAX_IMAGE_ATTACHMENT_BASE64_CHARS) return false
    if (entry.name !== undefined && typeof entry.name !== 'string') return false
    const meta = parseRemoteImageAttachmentMeta(entry)
    if (!meta.ok) return false
    combined += entry.dataBase64.length
  }
  return combined <= MAX_IMAGE_ATTACHMENT_COMBINED_BASE64
}

function isComposerPrompt(v: Record<string, unknown>): boolean {
  const isScheduled = v.kind === 'composerSchedulePrompt'
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.threadId === 'string' &&
    typeof v.text === 'string' &&
    typeof v.provider === 'string' &&
    (v.approvalMode === undefined || typeof v.approvalMode === 'string') &&
    (v.workflowMode === undefined || v.workflowMode === 'normal' || v.workflowMode === 'plan') &&
    (v.model === undefined || typeof v.model === 'string') &&
    (v.reasoningEffort === undefined ||
      v.reasoningEffort === null ||
      typeof v.reasoningEffort === 'string') &&
    (v.claudeReasoningEffort === undefined ||
      v.claudeReasoningEffort === null ||
      typeof v.claudeReasoningEffort === 'string') &&
    (v.grokReasoningEffort === undefined ||
      v.grokReasoningEffort === null ||
      typeof v.grokReasoningEffort === 'string') &&
    (v.museReasoningEffort === undefined ||
      v.museReasoningEffort === null ||
      typeof v.museReasoningEffort === 'string') &&
    (v.ollamaReasoningEffort === undefined ||
      v.ollamaReasoningEffort === null ||
      typeof v.ollamaReasoningEffort === 'string') &&
    (v.cursorReasoningEffort === undefined ||
      v.cursorReasoningEffort === null ||
      typeof v.cursorReasoningEffort === 'string') &&
    (v.cursorFastMode === undefined || typeof v.cursorFastMode === 'boolean') &&
    (v.claudeFastMode === undefined || typeof v.claudeFastMode === 'boolean') &&
    (v.codexServiceTier === undefined ||
      v.codexServiceTier === null ||
      typeof v.codexServiceTier === 'string') &&
    (v.kimiFastMode === undefined || typeof v.kimiFastMode === 'boolean') &&
    (v.kimiThinkingEnabled === undefined || typeof v.kimiThinkingEnabled === 'boolean') &&
    (v.imageAttachments === undefined || isImageAttachments(v.imageAttachments)) &&
    (v.contextTurns === undefined ||
      (typeof v.contextTurns === 'number' &&
        Number.isInteger(v.contextTurns) &&
        v.contextTurns >= 0)) &&
    (v.extraWorkspaceIds === undefined ||
      (Array.isArray(v.extraWorkspaceIds) &&
        v.extraWorkspaceIds.length <= 2 &&
        v.extraWorkspaceIds.every(
          (id) => typeof id === 'string' && id.trim().length > 0
        ))) &&
    (v.proposedPlanImplementOf === undefined ||
      (typeof v.proposedPlanImplementOf === 'string' &&
        v.proposedPlanImplementOf.trim().length > 0)) &&
    (v.scheduledRunAt === undefined ||
      (isScheduled && typeof v.scheduledRunAt === 'string')) &&
    (!isScheduled ||
      (typeof v.scheduledRunAt === 'string' && v.scheduledRunAt.trim().length > 0))
  )
}

function isTerminalId(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 120
}

function isTerminalOpen(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    v.elevationAcknowledged === true &&
    (v.cols === undefined || typeof v.cols === 'number') &&
    (v.rows === undefined || typeof v.rows === 'number')
  )
}

function isTerminalInput(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    isTerminalId(v.terminalId) &&
    typeof v.dataBase64 === 'string' &&
    v.dataBase64.length > 0 &&
    v.dataBase64.length <= 16_000
  )
}

function isTerminalResize(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    isTerminalId(v.terminalId) &&
    (v.cols === undefined || typeof v.cols === 'number') &&
    (v.rows === undefined || typeof v.rows === 'number')
  )
}

function isTerminalRead(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    isTerminalId(v.terminalId) &&
    (v.afterSeq === undefined || typeof v.afterSeq === 'number')
  )
}

function isTerminalClose(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) && typeof v.workspaceId === 'string' && isTerminalId(v.terminalId)
  )
}

function isApprovalLedgerList(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    (v.threadId === undefined || typeof v.threadId === 'string') &&
    (v.limit === undefined || (typeof v.limit === 'number' && Number.isFinite(v.limit)))
  )
}

function isComposerSteerLive(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.threadId === 'string' &&
    typeof v.text === 'string' &&
    v.text.trim().length > 0 &&
    // A live steer is plain text by contract: attachments and directed
    // context are shape-changing and belong to the queued boundary path.
    v.text.length <= 16_000
  )
}

function isComposerQueueItem(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.threadId === 'string' &&
    typeof v.queueId === 'string' &&
    v.queueId.trim().length > 0 &&
    (v.textPrefix === undefined ||
      (typeof v.textPrefix === 'string' && v.textPrefix.length <= 120)) &&
    (v.op === 'steerNow' || v.op === 'remove')
  )
}

function isCreateThread(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    (v.variant === 'workspace' ||
      v.variant === 'single' ||
      v.variant === 'ensemble' ||
      v.variant === 'workflow' ||
      v.variant === 'global') &&
    (v.threadId === undefined || typeof v.threadId === 'string') &&
    (v.provider === undefined || typeof v.provider === 'string') &&
    (v.title === undefined || typeof v.title === 'string') &&
    (v.participants === undefined || isCreateThreadParticipants(v.participants))
  )
}

function isCreateThreadParticipants(value: unknown): boolean {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MAX_BRIDGE_ENSEMBLE_PARTICIPANTS
  ) {
    return false
  }
  return value.every(
    (entry) =>
      isRecord(entry) &&
      typeof entry.provider === 'string' &&
      entry.provider.trim().length > 0 &&
      (entry.model === undefined || typeof entry.model === 'string') &&
      (entry.role === undefined || typeof entry.role === 'string')
  )
}

function isThreadRowExpand(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.threadId === 'string' &&
    typeof v.rowId === 'string' &&
    (v.maxChars === undefined ||
      (typeof v.maxChars === 'number' && Number.isInteger(v.maxChars) && v.maxChars > 0))
  )
}

function isThreadMediaFetch(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.threadId === 'string' &&
    typeof v.rowId === 'string' &&
    typeof v.mediaId === 'string' &&
    v.mediaId.length > 0 &&
    v.mediaId.length <= BRIDGE_THREAD_ROW_ID_MAX_CHARS * 2 &&
    (v.variant === undefined || v.variant === 'thumbnail' || v.variant === 'full') &&
    (v.maxBytes === undefined ||
      (typeof v.maxBytes === 'number' && Number.isInteger(v.maxBytes) && v.maxBytes > 0)) &&
    // RANGE MODE = both offset+length present. If EITHER is present, BOTH must be
    // present and valid (offset integer ≥ 0, length integer ≥ 1); otherwise reject.
    // Neither present → whole-file mode (unchanged).
    isThreadMediaRangeFields(v)
  )
}

/** Both-or-neither range fields. Returns false when exactly one is present, or
 * when either is present but out of bounds (non-integer / offset < 0 / length < 1).
 * Returns true when both are absent (whole-file mode). */
function isThreadMediaRangeFields(v: Record<string, unknown>): boolean {
  const hasOffset = v.offset !== undefined
  const hasLength = v.length !== undefined
  if (!hasOffset && !hasLength) return true
  if (!hasOffset || !hasLength) return false
  return (
    typeof v.offset === 'number' &&
    Number.isInteger(v.offset) &&
    v.offset >= 0 &&
    typeof v.length === 'number' &&
    Number.isInteger(v.length) &&
    v.length >= 1
  )
}

function isThreadMessageSend(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.threadId === 'string' &&
    typeof v.toThreadId === 'string' &&
    Boolean(v.toThreadId) &&
    // A self-addressed message is refused here as well as in the shared model, so
    // a malformed client never reaches the store with one.
    v.toThreadId !== v.threadId &&
    typeof v.message === 'string' &&
    v.message.trim().length > 0 &&
    v.message.length <= BRIDGE_THREAD_MESSAGE_MAX_CHARS &&
    (v.idempotencyKey === undefined ||
      (typeof v.idempotencyKey === 'string' && v.idempotencyKey.length <= 256)) &&
    // No `wake` from a remote client: the gate refuses it, so accepting the field
    // would advertise a capability that can never succeed.
    v.wake === undefined
  )
}

function isThreadSnapshotRequest(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.threadId === 'string' &&
    (v.beforeRowId === undefined ||
      (typeof v.beforeRowId === 'string' &&
        v.beforeRowId.length <= BRIDGE_THREAD_ROW_ID_MAX_CHARS)) &&
    (v.limit === undefined ||
      (typeof v.limit === 'number' && Number.isInteger(v.limit) && v.limit > 0))
  )
}

function isWorkspaceFileList(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    (v.path === undefined ||
      (typeof v.path === 'string' && v.path.length <= BRIDGE_WORKSPACE_FILE_PATH_MAX_CHARS)) &&
    (v.query === undefined ||
      (typeof v.query === 'string' && v.query.length <= BRIDGE_WORKSPACE_FILE_PATH_MAX_CHARS)) &&
    (v.limit === undefined ||
      (typeof v.limit === 'number' && Number.isInteger(v.limit) && v.limit > 0))
  )
}

function isWorkspaceDiff(v: Record<string, unknown>): boolean {
  return hasValidActionMetadata(v) && typeof v.workspaceId === 'string'
}

/** Shared gate for the workspace-only git actions (gitSnapshot,
 * gitStageAll, githubPrStatus, githubPrReadiness). */
function isWorkspaceScopedGitRead(v: Record<string, unknown>): boolean {
  return hasValidActionMetadata(v) && typeof v.workspaceId === 'string'
}

function isGitSnapshot(v: Record<string, unknown>): boolean {
  return isWorkspaceScopedGitRead(v) && (v.publish === undefined || typeof v.publish === 'boolean')
}

const MAX_GIT_COMMIT_MESSAGE_LENGTH = 5_000
const MAX_GIT_PATHS_PER_ACTION = 50
const MAX_GITHUB_PR_TITLE_LENGTH = 300
const MAX_GITHUB_PR_BODY_LENGTH = 20_000

function isGitPaths(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    Array.isArray(v.paths) &&
    v.paths.length > 0 &&
    v.paths.length <= MAX_GIT_PATHS_PER_ACTION &&
    v.paths.every((path) => isWorkspaceRelativeFilePath(path))
  )
}

function isGitCommit(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.message === 'string' &&
    v.message.trim().length > 0 &&
    v.message.length <= MAX_GIT_COMMIT_MESSAGE_LENGTH &&
    (v.stageAll === undefined || typeof v.stageAll === 'boolean')
  )
}

function isGitPush(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    (v.setUpstream === undefined || typeof v.setUpstream === 'boolean')
  )
}

/** Git refname ceiling — well above any real branch, low enough that a
 *  pathological name can't ride the wire. */
const MAX_GIT_BRANCH_NAME_LENGTH = 255

/**
 * A branch name safe to hand to `git checkout`.
 *
 * Deliberately an allowlist, not a denylist. The executor passes the name as a
 * separate argv entry (no shell), so this is defence in depth rather than the
 * only barrier — but a refname is a constrained grammar and there is no reason
 * to accept anything outside it. Rejects the git-refname rules that matter
 * here: no leading `-` (would parse as a flag), no `..` or `@{`, no path
 * traversal, no whitespace or control characters, no `~^:?*[\` and no trailing
 * `.lock` or `/`.
 */
function isSafeGitBranchName(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const name = value.trim()
  if (!name || name.length > MAX_GIT_BRANCH_NAME_LENGTH) return false
  if (name !== value) return false
  if (name.startsWith('-') || name.startsWith('/') || name.endsWith('/')) return false
  if (name.endsWith('.') || name.endsWith('.lock')) return false
  if (name.includes('..') || name.includes('@{') || name.includes('//')) return false
  // Whitespace, ASCII control characters and DEL, plus git's own forbidden
  // refname set (`~^:?*[\`). Note `;` and `&` are NOT rejected — they are legal
  // refname characters, and the executor passes the name as its own argv entry
  // with no shell, so there is nothing for them to escape into.
  // eslint-disable-next-line no-control-regex
  if (/[\s~^:?*[\\\x00-\x1f\x7f]/.test(name)) return false
  return true
}

function isGitCheckout(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    isSafeGitBranchName(v.branch)
  )
}

/** Worktree NAME rules. Looser than a refname (it is a directory segment, and
 *  `safePathSegment` normalises it Mac-side) but still bounded and non-empty,
 *  and never in an allocator-owned namespace. */
const MAX_WORKTREE_NAME_LENGTH = 80

function isSafeWorktreeName(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const name = value.trim()
  if (!name || name !== value) return false
  if (name.length > MAX_WORKTREE_NAME_LENGTH) return false
  if (name === '.' || name === '..') return false
  if (isReservedWorktreeName(name)) return false
  // Single segment only. Separators would be flattened by safePathSegment
  // anyway, but accepting them here would make the wire lie about the shape.
  return /^[A-Za-z0-9._-]+$/.test(name)
}

function isGitCreateBranch(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    isSafeGitBranchName(v.branch) &&
    !isReservedBranchName(v.branch) &&
    (v.from === undefined || isSafeGitBranchName(v.from))
  )
}

function isGitCreateWorktree(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    isSafeWorktreeName(v.name) &&
    // No `path` — see BridgeGitCreateWorktreeAction. Reject rather than ignore
    // a payload carrying one, so a client that tries is told, not silently
    // redirected somewhere it did not ask for.
    v.path === undefined &&
    (v.branch === undefined ||
      (isSafeGitBranchName(v.branch) && !isReservedBranchName(v.branch)))
  )
}

function isGithubWatchPr(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.chatId === 'string' &&
    v.chatId.trim().length > 0 &&
    typeof v.watch === 'boolean'
  )
}

function isGithubCreatePr(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    (v.title === undefined ||
      (typeof v.title === 'string' && v.title.length <= MAX_GITHUB_PR_TITLE_LENGTH)) &&
    (v.body === undefined ||
      (typeof v.body === 'string' && v.body.length <= MAX_GITHUB_PR_BODY_LENGTH)) &&
    (v.draft === undefined || typeof v.draft === 'boolean')
  )
}

function isGithubMergePr(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    v.elevationAcknowledged === true &&
    v.prNumber === undefined &&
    v.number === undefined &&
    v.prUrl === undefined &&
    v.url === undefined &&
    v.path === undefined
  )
}

function isWorkspaceFileRead(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    isWorkspaceRelativeFilePath(v.path)
  )
}

function isWorkspaceFileWrite(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    isWorkspaceRelativeFilePath(v.path) &&
    typeof v.content === 'string' &&
    v.content.length <= BRIDGE_WORKSPACE_FILE_WRITE_MAX_CHARS &&
    typeof v.baseEtag === 'string' &&
    v.baseEtag.trim().length > 0
  )
}

function isWorkspaceFileDelete(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceFileRead(v) &&
    typeof v.baseEtag === 'string' &&
    v.baseEtag.trim().length > 0
  )
}

function isWorkspaceRelativeFilePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= BRIDGE_WORKSPACE_FILE_PATH_MAX_CHARS &&
    !value.includes('\u0000')
  )
}

function isCancelRun(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.threadId === 'string' &&
    typeof v.provider === 'string' &&
    typeof v.runId === 'string' &&
    (v.message === undefined || typeof v.message === 'string')
  )
}

function isWorkflowSetEnabled(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    hasOnlyKeys(v, ['kind', 'workflowId', 'enabled', 'actionId', 'issuedAt', 'expiresAt']) &&
    typeof v.workflowId === 'string' &&
    v.workflowId.length > 0 &&
    v.workflowId.length <= BRIDGE_WORKFLOW_ID_MAX_CHARS &&
    v.workflowId === v.workflowId.trim() &&
    typeof v.enabled === 'boolean'
  )
}

function isWorkflowRunNow(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    hasOnlyKeys(v, ['kind', 'workflowId', 'actionId', 'issuedAt', 'expiresAt']) &&
    typeof v.workflowId === 'string' &&
    v.workflowId.length > 0 &&
    v.workflowId.length <= BRIDGE_WORKFLOW_ID_MAX_CHARS &&
    v.workflowId === v.workflowId.trim()
  )
}

function hasOnlyKeys(v: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedKeys = new Set(allowed)
  return Object.keys(v).every((key) => allowedKeys.has(key))
}

function isWorkspaceThreadAction(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) && typeof v.workspaceId === 'string' && typeof v.threadId === 'string'
  )
}

function isEnsembleCancelRound(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    (v.roundId === undefined || typeof v.roundId === 'string') &&
    (v.message === undefined || typeof v.message === 'string')
  )
}

function isEnsembleSkipActiveParticipant(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    (v.roundId === undefined || typeof v.roundId === 'string') &&
    (v.participantId === undefined || typeof v.participantId === 'string') &&
    (v.message === undefined || typeof v.message === 'string')
  )
}

function isEnsembleWakeNow(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.wakeupId === 'string' &&
    v.wakeupId.length > 0 &&
    (v.message === undefined || typeof v.message === 'string')
  )
}

function isEnsembleCancelWakeup(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.wakeupId === 'string' &&
    v.wakeupId.length > 0 &&
    (v.message === undefined || typeof v.message === 'string')
  )
}

function isEnsembleQueuePrompt(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    (v.roundId === undefined || typeof v.roundId === 'string') &&
    typeof v.text === 'string' &&
    v.text.trim().length > 0 &&
    (v.message === undefined || typeof v.message === 'string')
  )
}

function isSetThreadNotes(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) && typeof v.notes === 'string' && v.notes.length <= 20_000
  )
}

function isSetThreadTitle(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.title === 'string' &&
    v.title.trim().length > 0 &&
    v.title.length <= THREAD_TITLE_MAX_CHARS
  )
}

function isSetChatKindSeedParticipant(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.id !== 'string' || value.id.trim().length === 0) return false
  if (typeof value.provider !== 'string' || value.provider.trim().length === 0) return false
  if (typeof value.enabled !== 'boolean') return false
  if (typeof value.role !== 'string' || value.role.length > 120) return false
  if (typeof value.instructions !== 'string' || value.instructions.length > 2000) return false
  if (
    typeof value.order !== 'number' ||
    !Number.isInteger(value.order) ||
    value.order < 0 ||
    value.order > 100
  ) {
    return false
  }
  if (value.model !== undefined && typeof value.model !== 'string') return false
  if (value.runtimeProfileId !== undefined && typeof value.runtimeProfileId !== 'string') {
    return false
  }
  if (
    value.geminiAuthProfileId !== undefined &&
    value.geminiAuthProfileId !== null &&
    typeof value.geminiAuthProfileId !== 'string'
  ) {
    return false
  }
  if (value.permissionPresetId !== undefined && typeof value.permissionPresetId !== 'string') {
    return false
  }
  if (value.reasoningEffort !== undefined && typeof value.reasoningEffort !== 'string') {
    return false
  }
  if (value.fastModeEnabled !== undefined && typeof value.fastModeEnabled !== 'boolean') {
    return false
  }
  if (value.thinkingEnabled !== undefined && typeof value.thinkingEnabled !== 'boolean') {
    return false
  }
  if (value.serviceTier !== undefined && typeof value.serviceTier !== 'string') return false
  return true
}

function isSetChatKind(v: Record<string, unknown>): boolean {
  const targetKind = v.targetKind
  if (
    !isWorkspaceThreadAction(v) ||
    (targetKind !== 'single' && targetKind !== 'ensemble')
  ) {
    return false
  }
  if (v.collaborationMode !== undefined && v.collaborationMode !== 'panel' && v.collaborationMode !== 'team') return false
  if (v.threadPermissionPresetId !== undefined &&
      (targetKind !== 'ensemble' || !['read_only', 'default', 'workspace_write'].includes(v.threadPermissionPresetId as string))) return false
  if (v.seedParticipant !== undefined && !isSetChatKindSeedParticipant(v.seedParticipant)) {
    return false
  }
  if (
    v.canonicalProvider !== undefined &&
    (typeof v.canonicalProvider !== 'string' || v.canonicalProvider.trim().length === 0)
  ) {
    return false
  }
  if (
    v.canonicalProviderMetadata !== undefined &&
    (!isRecord(v.canonicalProviderMetadata) || Array.isArray(v.canonicalProviderMetadata))
  ) {
    return false
  }
  return true
}

function isGoalUpdate(v: Record<string, unknown>): boolean {
  const op = v.op
  if (
    !isWorkspaceThreadAction(v) ||
    !(
      op === 'set' ||
      op === 'edit' ||
      op === 'clear' ||
      op === 'pause' ||
      op === 'resume' ||
      op === 'complete' ||
      op === 'block'
    )
  ) {
    return false
  }
  if (
    (op === 'set' || op === 'edit') &&
    !(
      typeof v.objective === 'string' &&
      v.objective.trim().length > 0 &&
      v.objective.length <= BRIDGE_GOAL_OBJECTIVE_MAX_CHARS
    )
  ) {
    return false
  }
  return (
    v.objective === undefined ||
    (typeof v.objective === 'string' && v.objective.length <= BRIDGE_GOAL_OBJECTIVE_MAX_CHARS)
  ) && (
    v.reason === undefined ||
    (typeof v.reason === 'string' && v.reason.length <= BRIDGE_GOAL_REASON_MAX_CHARS)
  )
}


const BRIDGE_BLACKBOARD_VALUE_MAX_CHARS = 1000
const BRIDGE_BLACKBOARD_KEY_MAX_CHARS = 80

function isBlackboardPollVote(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.pollId === 'string' &&
    v.pollId.trim().length > 0 &&
    typeof v.choice === 'string' &&
    v.choice.trim().length > 0 &&
    v.choice.length <= 200
  )
}

function isBlackboardPost(v: Record<string, unknown>): boolean {
  if (!isWorkspaceThreadAction(v)) return false
  if (v.imageAttachments !== undefined && !isImageAttachments(v.imageAttachments)) return false
  if (typeof v.value !== 'string' || v.value.trim().length === 0) return false
  if (v.value.length > BRIDGE_BLACKBOARD_VALUE_MAX_CHARS) return false
  if (
    v.category !== undefined &&
    !(
      v.category === 'decision' ||
      v.category === 'fact' ||
      v.category === 'risk' ||
      v.category === 'do-not-repeat' ||
      v.category === 'note'
    )
  ) {
    return false
  }
  if (
    v.scope !== undefined &&
    !(v.scope === 'round' || v.scope === 'session' || v.scope === 'chat')
  ) {
    return false
  }
  if (
    v.key !== undefined &&
    !(typeof v.key === 'string' && v.key.length <= BRIDGE_BLACKBOARD_KEY_MAX_CHARS)
  ) {
    return false
  }
  return true
}


function isToggleMessagePin(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.messageId === 'string' &&
    v.messageId.trim().length > 0 &&
    typeof v.pinned === 'boolean'
  )
}

function isToggleMessageFeedback(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.messageId === 'string' &&
    v.messageId.trim().length > 0 &&
    (v.vote === 'up' || v.vote === 'down') &&
    (v.reason === undefined || (typeof v.reason === 'string' && v.reason.length <= 80)) &&
    (v.note === undefined || (typeof v.note === 'string' && v.note.length <= 1000))
  )
}

function isDeleteTranscriptMessage(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.messageId === 'string' &&
    v.messageId.trim().length > 0
  )
}

function isPromoteCollaboratorComment(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.messageId === 'string' &&
    v.messageId.trim().length > 0
  )
}

function isProposedPlanDecision(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.messageId === 'string' &&
    v.messageId.trim().length > 0 &&
    v.decision === 'dismissed'
  )
}

function isCanvasAction(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.canvasId === 'string' &&
    v.canvasId.trim().length > 0 &&
    (v.action === 'close' || v.action === 'reload')
  )
}

function isCreateSideChat(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    (v.provider === undefined || typeof v.provider === 'string') &&
    (v.model === undefined || typeof v.model === 'string') &&
    (v.codexReasoningEffort === undefined ||
      v.codexReasoningEffort === null ||
      typeof v.codexReasoningEffort === 'string') &&
    (v.claudeReasoningEffort === undefined ||
      v.claudeReasoningEffort === null ||
      typeof v.claudeReasoningEffort === 'string') &&
    (v.mode === undefined ||
      v.mode === 'singleProvider' ||
      v.mode === 'ensembleClone' ||
      v.mode === 'fanOut')
  )
}

function isCreateSubThread(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.provider === 'string' &&
    isEnsembleSeatProvider(v.provider) &&
    typeof v.prompt === 'string' &&
    v.prompt.trim().length > 0 &&
    v.prompt.length <= BRIDGE_CREATE_SUB_THREAD_PROMPT_MAX_CHARS &&
    v.subThreadId === undefined &&
    (v.returnResult === undefined || typeof v.returnResult === 'boolean')
  )
}
function isEnsembleQueueItem(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    typeof v.index === 'number' &&
    Number.isInteger(v.index) &&
    v.index >= 0 &&
    v.index < 100 &&
    (v.textPrefix === undefined ||
      (typeof v.textPrefix === 'string' && v.textPrefix.length <= 120)) &&
    (v.op === 'steerNow' || v.op === 'remove' || v.op === 'blackboard')
  )
}

function isEnsembleRosterUpdate(v: Record<string, unknown>): boolean {
  if (!isWorkspaceThreadAction(v)) return false
  if (!Array.isArray(v.participants)) return false
  if (v.participants.length < 1 || v.participants.length > MAX_BRIDGE_ENSEMBLE_PARTICIPANTS) {
    return false
  }
  return v.participants.every((entry) => {
    if (!entry || typeof entry !== 'object') return false
    const e = entry as Record<string, unknown>
    if (typeof e.provider !== 'string' || e.provider.trim().length === 0) return false
    if (e.id !== undefined && typeof e.id !== 'string') return false
    if (e.model !== undefined && typeof e.model !== 'string') return false
    if (e.role !== undefined && (typeof e.role !== 'string' || e.role.length > 120)) return false
    if (e.brief !== undefined && (typeof e.brief !== 'string' || e.brief.length > 2000)) {
      return false
    }
    if (e.enabled !== undefined && typeof e.enabled !== 'boolean') return false
    if (e.permissionPresetId !== undefined && typeof e.permissionPresetId !== 'string') return false
    if (e.reasoningEffort !== undefined && typeof e.reasoningEffort !== 'string') return false
    if (e.fastModeEnabled !== undefined && typeof e.fastModeEnabled !== 'boolean') return false
    if (e.thinkingEnabled !== undefined && typeof e.thinkingEnabled !== 'boolean') return false
    // Staged fan-out stage (spike 4). '' means "clear back to
    // permission-inferred"; anything else must be one of the four declared stages.
    if (
      e.stageRole !== undefined &&
      e.stageRole !== '' &&
      e.stageRole !== 'scout' &&
      e.stageRole !== 'worker' &&
      e.stageRole !== 'reviewer' &&
      e.stageRole !== 'background'
    ) {
      return false
    }
    if (e.isBossman !== undefined && typeof e.isBossman !== 'boolean') return false
    if (e.isSecondInCommand !== undefined && typeof e.isSecondInCommand !== 'boolean') {
      return false
    }
    return true
  })
}

function isEnsembleSettingsUpdate(v: Record<string, unknown>): boolean {
  if (!isWorkspaceThreadAction(v)) return false
  const mode = v.orchestrationMode
  const hasMode = mode !== undefined
  const hasHops = v.maxContinuationHops !== undefined
  const fanoutPolicy = v.fanoutPolicy
  const hasFanoutPolicy = fanoutPolicy !== undefined
  const hasContextChars = v.ensembleContextChars !== undefined
  const hasAutoApprovals = v.bossmanAutoApprovals !== undefined
  if (hasAutoApprovals && typeof v.bossmanAutoApprovals !== 'boolean') return false
  if (!hasMode && !hasHops && !hasFanoutPolicy && !hasContextChars && !hasAutoApprovals) {
    return false
  }
  if (hasMode && mode !== 'turn_bound' && mode !== 'continuous') return false
  if (
    hasFanoutPolicy &&
    fanoutPolicy !== 'off' &&
    fanoutPolicy !== 'read_only' &&
    fanoutPolicy !== 'all' &&
    fanoutPolicy !== 'locked_writers_with_boss' &&
    fanoutPolicy !== 'locked_writers_user_preflight'
  ) {
    return false
  }
  if (hasHops) {
    const hops = v.maxContinuationHops
    if (typeof hops !== 'number' || !Number.isFinite(hops)) return false
  }
  if (hasContextChars) {
    const chars = v.ensembleContextChars
    if (typeof chars !== 'number' || !Number.isFinite(chars)) return false
  }
  return true
}

function isEnsembleSteer(v: Record<string, unknown>): boolean {
  return (
    isWorkspaceThreadAction(v) &&
    (v.roundId === undefined || typeof v.roundId === 'string') &&
    typeof v.text === 'string' &&
    v.text.trim().length > 0 &&
    (v.message === undefined || typeof v.message === 'string') &&
    (v.imageAttachments === undefined || isImageAttachments(v.imageAttachments))
  )
}

function isSetYoloMode(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) && typeof v.workspaceId === 'string' && typeof v.enabled === 'boolean'
  )
}

function isSetRemoteWorkspaceAccess(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    v.workspaceId.length > 0 &&
    typeof v.enabled === 'boolean'
  )
}

function isSetTrustedSession(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    v.workspaceId.length > 0 &&
    typeof v.threadId === 'string' &&
    v.threadId.length > 0 &&
    typeof v.provider === 'string' &&
    v.provider.length > 0 &&
    typeof v.enabled === 'boolean' &&
    (v.ensembleParticipantId === undefined ||
      (typeof v.ensembleParticipantId === 'string' && v.ensembleParticipantId.length > 0)) &&
    (v.runtimeProfileId === undefined ||
      (typeof v.runtimeProfileId === 'string' && v.runtimeProfileId.length > 0))
  )
}

function isTogglePinChat(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.appChatId === 'string' &&
    typeof v.pinned === 'boolean'
  )
}

function isTogglePinWorkspace(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) && typeof v.workspaceId === 'string' && typeof v.pinned === 'boolean'
  )
}

function isSetChatArchived(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.appChatId === 'string' &&
    typeof v.archived === 'boolean'
  )
}

function isChatMarkdownTranscript(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.workspaceId === 'string' &&
    typeof v.appChatId === 'string'
  )
}

function isChatMessageTranscript(v: Record<string, unknown>): boolean {
  return isChatMarkdownTranscript(v)
}

function isEnsemblePresetMutate(v: Record<string, unknown>): boolean {
  if (!hasValidActionMetadata(v)) return false
  if (v.op === 'save') {
    return (
      typeof v.name === 'string' &&
      v.name.trim().length > 0 &&
      Array.isArray(v.participants) &&
      v.participants.length > 0 &&
      v.participants.length <= MAX_BRIDGE_ENSEMBLE_PARTICIPANTS &&
      v.participants.every(
        (p) =>
          !!p &&
          typeof p === 'object' &&
          typeof (p as Record<string, unknown>).provider === 'string'
      )
    )
  }
  if (v.op === 'delete') {
    return typeof v.presetId === 'string' && v.presetId.length > 0
  }
  return false
}

function isRegisterApnsToken(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.pairID === 'string' &&
    v.pairID.length > 0 &&
    typeof v.deviceToken === 'string' &&
    // APNs device tokens are opaque, and Apple documents their length as NOT a
    // contract. Real devices mint 32 bytes today, but Apple-silicon SIMULATORS
    // mint 80-byte BAA tokens — an exact 64-hex check silently denied every
    // simulator registration as "unknown kind" and the phone re-armed forever
    // (closed-app push dead, 5s retries for the pairing's lifetime). Keep the
    // shape gate — pure hex, whole bytes, bounded — so a malformed/foreign
    // blob still can't be stored verbatim and routed to Apple.
    /^(?:[0-9a-fA-F]{2}){32,100}$/.test(v.deviceToken) &&
    (v.env === 'production' || v.env === 'sandbox') &&
    (v.agreePub === undefined || typeof v.agreePub === 'string')
  )
}

/** `{ "codex": 7363327 }` — bounded so a peer cannot push an unbounded map
 *  (or a non-colour) into the payload the Mac forwards to Apple. */
function isProviderAccentMap(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length === 0 || entries.length > 64) return false
  return entries.every(
    ([key, hex]) =>
      key.length > 0 &&
      key.length <= 40 &&
      typeof hex === 'number' &&
      Number.isInteger(hex) &&
      hex >= 0 &&
      hex <= 0xffffff
  )
}

function isRegisterLiveActivityToken(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    typeof v.pairID === 'string' &&
    v.pairID.length > 0 &&
    (v.tokenKind === undefined || v.tokenKind === 'update' || v.tokenKind === 'start') &&
    // A start token addresses the app, not an activity, so it carries no ref.
    // An update token without one could never be matched to anything.
    (v.tokenKind === 'start'
      ? v.activityRef === undefined
      : typeof v.activityRef === 'string' &&
        v.activityRef.length > 0 &&
        v.activityRef.length <= 64) &&
    (v.providerAccents === undefined || isProviderAccentMap(v.providerAccents)) &&
    // Absent = "this activity ended, forget it". Present must be hex, but NOT
    // the 64-char device-token length: an ActivityKit push token is its own
    // thing and is routinely a different size, so pinning 64 here would reject
    // every real token.
    (v.token === undefined ||
      (typeof v.token === 'string' && /^[0-9a-fA-F]{32,256}$/.test(v.token))) &&
    (v.threadId === undefined ||
      (typeof v.threadId === 'string' && v.threadId.length > 0 && v.threadId.length <= 512)) &&
    (v.workspaceId === undefined ||
      (typeof v.workspaceId === 'string' &&
        v.workspaceId.length > 0 &&
        v.workspaceId.length <= 512)) &&
    !(typeof v.threadId === 'string' && typeof v.workspaceId === 'string') &&
    (v.env === 'production' || v.env === 'sandbox')
  )
}

function isDiscoverTailnetHosts(v: Record<string, unknown>): boolean {
  // No payload fields beyond the shared metadata — the host derives everything
  // (own identity, paired devices, stored OAuth credential) locally.
  return hasValidActionMetadata(v)
}

function isFullProjectionResync(v: Record<string, unknown>): boolean {
  // No payload fields beyond the shared metadata — the host re-pushes the
  // current visible projection to the authenticated requesting device.
  return hasValidActionMetadata(v)
}

function isSetWatchedThread(v: Record<string, unknown>): boolean {
  return (
    hasValidActionMetadata(v) &&
    (v.appChatId === null || (typeof v.appChatId === 'string' && v.appChatId.length > 0))
  )
}

function hasValidActionMetadata(v: Record<string, unknown>): boolean {
  return (
    (v.actionId === undefined || (typeof v.actionId === 'string' && v.actionId.length > 0)) &&
    (v.issuedAt === undefined || (typeof v.issuedAt === 'number' && Number.isFinite(v.issuedAt))) &&
    (v.expiresAt === undefined || (typeof v.expiresAt === 'number' && Number.isFinite(v.expiresAt)))
  )
}
