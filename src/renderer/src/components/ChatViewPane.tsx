import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import type { ComposerStyle } from '../../../main/store/types'
import { TranscriptPanel, transcriptRunningChatIdsSignature } from './TranscriptPanel'
import { TranscriptStallNotice } from './TranscriptStallNotice'
import { Composer, type ComposerProps } from './Composer'
import { buildChatViewProps, type BuildChatViewPropsInput } from '../lib/buildChatViewProps'
import { useCurrentChatTranscriptWindow } from '../lib/currentChatTranscriptWindow'
import { shouldDeferTranscriptPresentation } from '../lib/approvalPresentationGate'
import { transcriptPendingApprovalsSignature } from '../lib/transcriptPanelMemoProps'
import type { MessageFeedbackDetails } from '../lib/messageFeedback'
import { FileMenuSelectionIcon } from './AppChromeSymbols'
import { MainPaneActionPill, type MainPaneActionPillHandle } from './MainPaneActionPill'
import { buildWorkspaceStatsContext, type WorkspaceStatsContext } from './workspaceStatsContext'
import { ProviderBrandLogoIcon } from './icons/ProviderBrandLogo'
import { TranscriptJumpToLatestPill } from './TranscriptJumpToLatestPill'
import {
  WelcomeUsageDashboard,
  WelcomeUsageDashboardLoadingShell
} from './WelcomeUsageDashboard'
import type { WelcomeUsageDashboardData } from '../lib/welcomeUsageDashboard'
import { bindComposerReservation } from '../lib/composerReservation'
import { useTranscriptScrollState } from '../app/state/useTranscriptScrollState'
import {
  type WorkspaceGitSnapshotStore,
  useWorkspaceGitSnapshot
} from '../lib/workspaceGitSnapshotStore'
import { type WorkspacePrCiStore, useWorkspacePrCi } from '../lib/workspacePrCiStore'
import {
  AgentAuraLayer,
  LivingWorkspaceLayer,
  RunDataVizLayer,
  SkyWeatherVisual,
  type AgentAuraProviderKey,
  type AgentAuraStatus,
  type AdvancedFxIntensity,
  type HostWeatherVisualState
} from './FxLayers'

/**
 * ChatViewPane — a pane-scoped Multiview chat surface. It renders the same
 * `.app-transcript` shell as the main pane and includes a first-class composer
 * module for every populated pane, so a secondary pane is not a read-only
 * viewer that has to be promoted before the user can write to it.
 *
 * Wrapped in React.memo with a custom comparator so a token landing in ANOTHER
 * pane (which re-creates the top-level `chats`/`runningChatIds` arrays every
 * frame) does NOT reconcile this pane — only a change to THIS chat's own
 * messages / run state does. The cost: a viewer's delegation-card live status
 * may lag a beat behind another chat's run, which is an accepted v1 tradeoff.
 */
export interface ChatViewPaneProps extends Omit<
  BuildChatViewPropsInput,
  'onDeleteMessage' | 'onTogglePinMessage' | 'onMessageFeedback' | 'onAddMessageToPrompt'
> {
  paneIndex: number
  /**
   * Pane-scoped Composer context. When supplied, the pane renders the SAME
   * `<Composer>` component as the focused main pane (built by App from the
   * shared `composerCtx` template with this pane's per-chat fields + pane-scoped
   * handlers overridden). Optional only so the prop-comparator/test fixtures
   * stay light; the live Multiview path always provides it.
   */
  composerProps?: ComposerProps
  /** Path-scoped live Git state; only this pane subscribes to its workspace. */
  gitSnapshotStore?: WorkspaceGitSnapshotStore
  gitSnapshotPath?: string | null
  /** Path-keyed PR/CI rollup; shares `gitSnapshotPath` as its partition key. */
  gitPrCiStore?: WorkspacePrCiStore
  /** appearance.composerStyle / interface style for the `interface-*` class. */
  interfaceStyle: ComposerStyle
  /** Provider (or Ollama brand) class for the `provider-*` tint. */
  providerClass: string
  isEnsemble?: boolean
  // ── Per-pane agent-aura (provider glow) ───────────────────────────────────
  // A non-focused pane renders its OWN `<AgentAuraLayer>` (the focused pane
  // already glows via App's inline `.app-transcript` FX layers). These mirror
  // App's app-global aura inputs but scoped to THIS pane's chat: `auraProvider`
  // is the pane's `auraProviderKey` ('ensemble' for ensemble chats, else the
  // provider); `auraStatus` is a per-pane `runFxStatus`; `auraIntensity` is the
  // app-global advanced-fx intensity. `showAura` gates on the same global
  // FX-enabled flag App uses for the focused aura — when false, no layer renders.
  // Optional so prop-comparator/test fixtures stay light; the live Multiview
  // path always supplies them.
  showAura?: boolean
  auraProvider?: AgentAuraProviderKey
  auraStatus?: AgentAuraStatus
  auraIntensity?: AdvancedFxIntensity
  // ── Per-pane run-data visualization ──────────────────────────────────────
  // This used to force the complete legacy host transcript over whichever
  // pane received focus. Keep the visual effect, but feed it this pane's own
  // queue/raw-event/approval state so focus never swaps runtime ownership.
  showRunDataViz?: boolean
  runDataVizQueueCount?: number
  runDataVizRawEventCount?: number
  runDataVizApprovalWaiting?: boolean
  // ── Per-pane sky + living-workspace FX ────────────────────────────────────
  // Each pane paints its OWN sky/living-workspace INLINE (behind its content,
  // on top of its own slab) so the FX show at ANY opacity (incl. fully-opaque
  // panes). App resolves these from the pane's effective sky toggle
  // (`paneFx[i]?.sky ?? globalSky`) — `showLivingWorkspace` additionally follows
  // the global living-workspace flag. `weather` is App's shared host weather and
  // `intensity` reuses the aura intensity. Optional so test fixtures stay light.
  showSky?: boolean
  showLivingWorkspace?: boolean
  weather?: HostWeatherVisualState | null
  intensity?: AdvancedFxIntensity
  welcomeWorkspaceName?: string | null
  welcomeIsGlobalChat?: boolean
  // ── Welcome usage dashboard (rendered by the pane shell, above the
  //    transcript/composer). The composer + its model/permission/workspace/
  //    attachment/goal/telemetry controls now live in the shared <Composer>
  //    (driven by `composerProps`), so those props were removed from this
  //    interface in the multiview composer-parity slice.
  welcomeUsageDashboardData?: WelcomeUsageDashboardData
  showWelcomeUsageDashboard?: boolean
  reserveWelcomeUsageDashboard?: boolean
  dashboardStatVisibility?: Record<string, boolean>
  dashboardWorkspacesTabEnabled?: boolean
  dashboardWorkspacesShown?: number
  dashboardProvidersTabEnabled?: boolean
  dashboardAutoCycleSeconds?: number
  topLeftChrome?: ReactNode
  topRightChrome?: ReactNode
  /** Focused-only legacy chrome that has not yet moved into a pane action. */
  topLeftChromeExtra?: ReactNode
  /**
   * Whether this pane answers keyboard scroll aimed at the document root.
   * Every mounted transcript sees those events, so the grid grants this to the
   * focused pane alone — otherwise one PageUp disengages follow in every pane.
   */
  ownsRootKeyboardScroll?: boolean
  topLeftChromeAction?: ChatViewPaneChromeAction
  topRightChromeActions?: ChatViewPaneChromeAction[]
  onDeleteMessage?: (paneIndex: number, chatId: string, messageId: string) => void
  onAddMessageToPrompt?: (
    paneIndex: number,
    chatId: string,
    messageId: string,
    content: string
  ) => void
  onTogglePinMessage?: (paneIndex: number, chatId: string, messageId: string) => void
  onMessageFeedback?: (
    paneIndex: number,
    chatId: string,
    messageId: string,
    vote: 'up' | 'down',
    details?: MessageFeedbackDetails
  ) => void
  /** Local pane activation. It never projects the chat into the App singleton. */
  onFocusPane?: (paneIndex: number, chatId: string) => void
  /** Non-destructive pane close. The thread remains available in the sidebar. */
  onClosePane?: (paneIndex: number, chatId: string) => void
  ariaLabel?: string
}

export interface ChatViewPaneChromeAction {
  id: string
  title: string
  icon: ReactNode
  ariaLabel?: string
  active?: boolean
  disabled?: boolean
  count?: number
  menu?: ReactNode
  menuOpen?: boolean
  onClick?: (paneIndex: number, chatId: string) => void
}

/**
 * App rebuilds the pane action registry while rendering the Multiview grid.
 * Compare the visible/actionable model instead of array, icon, and callback
 * identities so unrelated streaming frames can still hit ChatViewPane's memo
 * boundary. An open menu keeps node-identity comparison for correctness because
 * its target rows may change while visible.
 */
export function chatViewPaneChromeActionsEqual(
  a: ChatViewPaneChromeAction[] | undefined,
  b: ChatViewPaneChromeAction[] | undefined
): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  return a.every((left, index) => chatViewPaneChromeActionEqual(left, b[index]))
}

export function chatViewPaneChromeActionEqual(
  left: ChatViewPaneChromeAction | undefined,
  right: ChatViewPaneChromeAction | undefined
): boolean {
  if (left === right) return true
  if (!left || !right) return false
  const menuContentEqual =
    !left.menuOpen && !right.menuOpen
      ? Boolean(left.menu) === Boolean(right.menu)
      : left.menu === right.menu
  return (
    left.id === right.id &&
    left.title === right.title &&
    left.ariaLabel === right.ariaLabel &&
    left.active === right.active &&
    left.disabled === right.disabled &&
    left.count === right.count &&
    left.menuOpen === right.menuOpen &&
    menuContentEqual
  )
}

const WORKSPACE_POPOUT_ACTION_IDS = [
  'popout-workbench',
  'popout-diff-studio',
  'popout-file-editor'
] as const

export function chatViewPaneCanOpenWorkspacePopout(
  actions: ChatViewPaneChromeAction[] | undefined
): boolean {
  return WORKSPACE_POPOUT_ACTION_IDS.every((id) => {
    const action = actions?.find((candidate) => candidate.id === id)
    return Boolean(action?.onClick && !action.disabled)
  })
}

/**
 * Skip re-render unless something this pane actually displays changed. We
 * deliberately ignore the high-churn shared props (chats, runningChatIds)
 * and the stable App callbacks — see the component
 * doc for the tradeoff. EVERY render-affecting per-pane prop must be listed.
 */
export function chatViewPanePropsEqual(a: ChatViewPaneProps, b: ChatViewPaneProps): boolean {
  return (
    a.chat === b.chat &&
    a.messages === b.messages &&
    a.isThinking === b.isThinking &&
    a.runCompleteNotice === b.runCompleteNotice &&
    a.contextCompactionProgress === b.contextCompactionProgress &&
    a.isWelcomeChat === b.isWelcomeChat &&
    a.provider === b.provider &&
    a.providerLabel === b.providerLabel &&
    a.currentRun === b.currentRun &&
    a.currentWorkspacePath === b.currentWorkspacePath &&
    a.pendingPlanChoice === b.pendingPlanChoice &&
    a.pendingAgentQuestions === b.pendingAgentQuestions &&
    a.thinkingProviderLabel === b.thinkingProviderLabel &&
    a.thinkingProvider === b.thinkingProvider &&
    a.thinkingProviderClass === b.thinkingProviderClass &&
    a.thinkingModelBadge === b.thinkingModelBadge &&
    a.copiedId === b.copiedId &&
    a.compactDensity === b.compactDensity &&
    a.liveActivityViewport === b.liveActivityViewport &&
    a.fanoutLaneLayout === b.fanoutLaneLayout &&
    // Inherited from BuildChatViewPropsInput, so TypeScript never asked for it
    // here. Unlisted, a pane that is not the focused one keeps rendering the
    // OLD Appearance default until an unrelated prop happens to change.
    a.defaultTranscriptView === b.defaultTranscriptView &&
    // Inherited the same way, and worse to miss: this one resolves to the
    // number the pane's own virtualiser is calibrated for, so an unlisted pane
    // renders AND estimates at the old size while its neighbours move.
    a.transcriptTextSize === b.transcriptTextSize &&
    a.transcriptWidth === b.transcriptWidth &&
    a.interfaceStyle === b.interfaceStyle &&
    a.providerClass === b.providerClass &&
    a.isEnsemble === b.isEnsemble &&
    // The transcript's sub-thread rendering (fleet chips, sub-thread cards
    // routed through buildChatViewProps) depends on which child chats are
    // running. Compare by content signature so identity churn from other
    // panes still skips, while an active-child start/stop reconciles this
    // pane. (The old SubThreadStatusTicker was removed 2026-08-19; this
    // clause serves the transcript, not the ticker.)
    transcriptRunningChatIdsSignature(a.runningChatIds) ===
      transcriptRunningChatIdsSignature(b.runningChatIds) &&
    // Fleet elevated approvals — head/queue content + respond handler identity.
    transcriptPendingApprovalsSignature(
      a.pendingAgentApprovalByChatId,
      a.pendingApprovalQueueByChatId
    ) ===
      transcriptPendingApprovalsSignature(
        b.pendingAgentApprovalByChatId,
        b.pendingApprovalQueueByChatId
      ) &&
    a.onRespondAgentApproval === b.onRespondAgentApproval &&
    // Per-pane agent-aura — MUST be compared or the pane won't re-tint when its
    // own run/approval/queue state (auraStatus) or provider/intensity changes.
    a.showAura === b.showAura &&
    a.auraProvider === b.auraProvider &&
    a.auraStatus === b.auraStatus &&
    a.auraIntensity === b.auraIntensity &&
    a.showRunDataViz === b.showRunDataViz &&
    a.runDataVizQueueCount === b.runDataVizQueueCount &&
    a.runDataVizRawEventCount === b.runDataVizRawEventCount &&
    a.runDataVizApprovalWaiting === b.runDataVizApprovalWaiting &&
    // Per-pane sky + living-workspace — MUST be compared or a pane won't toggle
    // its own sky/ghost FX or re-paint when the weather/intensity changes.
    a.showSky === b.showSky &&
    a.showLivingWorkspace === b.showLivingWorkspace &&
    a.weather === b.weather &&
    a.intensity === b.intensity &&
    a.welcomeWorkspaceName === b.welcomeWorkspaceName &&
    a.welcomeIsGlobalChat === b.welcomeIsGlobalChat &&
    // Welcome usage dashboard (pane-shell-owned).
    a.welcomeUsageDashboardData === b.welcomeUsageDashboardData &&
    a.showWelcomeUsageDashboard === b.showWelcomeUsageDashboard &&
    a.reserveWelcomeUsageDashboard === b.reserveWelcomeUsageDashboard &&
    a.dashboardStatVisibility === b.dashboardStatVisibility &&
    a.dashboardWorkspacesTabEnabled === b.dashboardWorkspacesTabEnabled &&
    a.dashboardWorkspacesShown === b.dashboardWorkspacesShown &&
    a.dashboardProvidersTabEnabled === b.dashboardProvidersTabEnabled &&
    a.dashboardAutoCycleSeconds === b.dashboardAutoCycleSeconds &&
    // Chrome.
    a.topLeftChrome === b.topLeftChrome &&
    a.topRightChrome === b.topRightChrome &&
    a.topLeftChromeExtra === b.topLeftChromeExtra &&
    a.ownsRootKeyboardScroll === b.ownsRootKeyboardScroll &&
    chatViewPaneChromeActionEqual(a.topLeftChromeAction, b.topLeftChromeAction) &&
    chatViewPaneChromeActionsEqual(a.topRightChromeActions, b.topRightChromeActions) &&
    // Transcript handlers (the composer's own handlers moved into <Composer>).
    a.onAgentQuestionSubmit === b.onAgentQuestionSubmit &&
    a.onAgentQuestionDismiss === b.onAgentQuestionDismiss &&
    a.onEnsemblePollVote === b.onEnsemblePollVote &&
    a.onPlanChoiceSubmit === b.onPlanChoiceSubmit &&
    a.onOpenSubThreadInSidePanel === b.onOpenSubThreadInSidePanel &&
    a.onOpenSideChatFromMessage === b.onOpenSideChatFromMessage &&
    a.onMessageSelectionCandidate === b.onMessageSelectionCandidate &&
    a.onAddMessageToPrompt === b.onAddMessageToPrompt &&
    a.onDeleteMessage === b.onDeleteMessage &&
    a.onTogglePinMessage === b.onTogglePinMessage &&
    a.onMessageFeedback === b.onMessageFeedback &&
    a.refs === b.refs &&
    a.paneIndex === b.paneIndex &&
    // The shared <Composer> is driven entirely by this object; a new identity
    // (App rebuilds it per render with this pane's values) reconciles the pane.
    a.composerProps === b.composerProps &&
    a.gitSnapshotStore === b.gitSnapshotStore &&
    a.gitSnapshotPath === b.gitSnapshotPath &&
    a.gitPrCiStore === b.gitPrCiStore &&
    a.onFocusPane === b.onFocusPane &&
    a.onClosePane === b.onClosePane &&
    a.ariaLabel === b.ariaLabel
  )
}

interface ChatViewPaneChromeProps extends ChatViewPaneProps {
  actionPillRef: RefObject<MainPaneActionPillHandle | null>
  workspaceStats?: WorkspaceStatsContext
}

function ChatViewPaneChrome(props: ChatViewPaneChromeProps) {
  const [panePopoutMenuOpen, setPanePopoutMenuOpen] = useState(false)
  const panePopoutMenuRef = useRef<HTMLDivElement>(null)
  if (props.topLeftChrome || props.topRightChrome) {
    return (
      <>
        {props.topLeftChrome}
        {props.topRightChrome}
      </>
    )
  }
  const chatId = props.chat?.appChatId ?? ''
  const title = props.chat?.title || props.welcomeWorkspaceName || 'New Chat'
  const workspaceLabel = props.welcomeIsGlobalChat ? null : props.welcomeWorkspaceName
  const defaultLeftAction: ChatViewPaneChromeAction = {
    id: 'pane-chat',
    title: 'Focus pane',
    ariaLabel: 'Focus pane',
    icon: <FileMenuSelectionIcon />,
    onClick: props.onFocusPane
  }
  const leftAction = props.topLeftChromeAction || defaultLeftAction
  const actionById = new Map(
    (props.topRightChromeActions || []).map((action) => [action.id, action] as const)
  )
  const invokeAction = (action: ChatViewPaneChromeAction | undefined): void => {
    if (!action || action.disabled || !action.onClick || !chatId) return
    action.onClick(props.paneIndex, chatId)
  }
  const invokePopoutAction = (action: ChatViewPaneChromeAction | undefined): void => {
    setPanePopoutMenuOpen(false)
    invokeAction(action)
  }
  const skyAction = actionById.get('sky-weather')
  const ghostAction = actionById.get('ghost-companion')
  const changelogAction = actionById.get('changelog')
  const firstLaunchAction = actionById.get('help')
  const bugReportAction = actionById.get('bug-report')
  const popoutAction = actionById.get('popout-chat')
  const compactCompanionAction = actionById.get('compact-companion')
  const workbenchPopoutAction = actionById.get('popout-workbench')
  const diffStudioPopoutAction = actionById.get('popout-diff-studio')
  const fileEditorPopoutAction = actionById.get('popout-file-editor')
  const runAction = actionById.get('preview')
  const homeAction = actionById.get('home')
  const renderAction = (action: ChatViewPaneChromeAction) => {
    const button = (
      <button
        className={`chat-corner-btn${action.active ? ' active' : ''}`}
        type="button"
        title={action.title}
        aria-label={action.ariaLabel || action.title}
        aria-pressed={typeof action.active === 'boolean' ? action.active : undefined}
        aria-haspopup={action.menu ? 'menu' : undefined}
        aria-expanded={action.menu ? Boolean(action.menuOpen) : undefined}
        disabled={action.disabled || !action.onClick || !chatId}
        onClick={(event) => {
          event.stopPropagation()
          if (!chatId || action.disabled) return
          action.onClick?.(props.paneIndex, chatId)
        }}
      >
        {action.icon}
        {typeof action.count === 'number' && action.count > 0 && (
          <span className="chat-corner-count">{action.count > 99 ? '99+' : action.count}</span>
        )}
      </button>
    )
    if (action.menu) {
      return (
        <div
          key={action.id}
          className="side-chat-menu-wrap pane-preview-menu-wrap"
          data-preview-menu-root="true"
        >
          {button}
          {action.menu}
        </div>
      )
    }
    return (
      <button
      key={action.id}
      className={`chat-corner-btn${action.active ? ' active' : ''}`}
      type="button"
      title={action.title}
      aria-label={action.ariaLabel || action.title}
      aria-pressed={typeof action.active === 'boolean' ? action.active : undefined}
      disabled={action.disabled || !action.onClick || !chatId}
      onClick={(event) => {
        event.stopPropagation()
        if (!chatId || action.disabled) return
        action.onClick?.(props.paneIndex, chatId)
      }}
    >
      {action.icon}
      {typeof action.count === 'number' && action.count > 0 && (
        <span className="chat-corner-count">{action.count > 99 ? '99+' : action.count}</span>
      )}
    </button>
    )
  }

  return (
    <>
      <div className="chat-corner-controls chat-corner-controls-left multiview-pane-corner-controls">
        {renderAction(leftAction)}
        <div className="chat-corner-thread-context">
          <ProviderBrandLogoIcon provider={props.isEnsemble ? 'ensemble' : props.provider} />
          <span className="chat-corner-thread-title" title={title}>
            {title}
          </span>
          {workspaceLabel && workspaceLabel !== title && (
            <span className="chat-corner-workspace-name" title={workspaceLabel}>
              {workspaceLabel}
            </span>
          )}
        </div>
        {props.topLeftChromeExtra}
      </div>
      {props.topRightChromeActions && props.topRightChromeActions.length > 0 && (
        <MainPaneActionPill
          ref={props.actionPillRef}
          idScope={`multiview-pane-${props.paneIndex}`}
          className="multiview-pane-corner-controls"
          fxEnabled={Boolean(
            (skyAction || ghostAction) && !(skyAction?.disabled && ghostAction?.disabled)
          )}
          skyEnabled={Boolean(skyAction?.active)}
          ghostEnabled={Boolean(ghostAction?.active)}
          weatherDescription={props.weather?.description}
          onToggleSky={() => invokeAction(skyAction)}
          onToggleGhost={() => invokeAction(ghostAction)}
          changelogOpen={Boolean(changelogAction?.active)}
          firstLaunchOpen={Boolean(firstLaunchAction?.active)}
          bugReportOpen={Boolean(bugReportAction?.active)}
          onToggleChangelog={() => invokeAction(changelogAction)}
          onToggleFirstLaunch={() => invokeAction(firstLaunchAction)}
          onToggleBugReport={() => invokeAction(bugReportAction)}
          workspaceStats={props.workspaceStats}
          popoutMenuOpen={panePopoutMenuOpen}
          setPopoutMenuOpen={setPanePopoutMenuOpen}
          popoutMenuRef={panePopoutMenuRef}
          canOpenWorkspacePopout={chatViewPaneCanOpenWorkspacePopout(
            props.topRightChromeActions
          )}
          hasCurrentChat={Boolean(chatId)}
          onOpenWorkbench={() => invokePopoutAction(workbenchPopoutAction)}
          onOpenDiffStudio={() => invokePopoutAction(diffStudioPopoutAction)}
          onOpenFileEditor={() => invokePopoutAction(fileEditorPopoutAction)}
          onOpenChatPopout={() => invokePopoutAction(popoutAction)}
          onOpenCompactCompanion={() => invokePopoutAction(compactCompanionAction)}
          runTitle={runAction?.title || 'Preview unavailable'}
          runMenuOpen={Boolean(runAction?.menuOpen)}
          runHasMenu={Boolean(runAction?.menu)}
          runDisabled={!runAction || Boolean(runAction.disabled)}
          runMenu={runAction?.menu}
          onRun={() => invokeAction(runAction)}
          homeOpen={Boolean(homeAction?.active)}
          onToggleHome={() => invokeAction(homeAction)}
          onCloseThread={
            props.onClosePane && chatId
              ? () => props.onClosePane?.(props.paneIndex, chatId)
              : undefined
          }
          closeThreadLabel="Close pane"
        />
      )}
    </>
  )
}

function ChatViewPaneInner(props: ChatViewPaneProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const paneComposerAreaRef = useRef<HTMLDivElement | null>(null)
  const paneActionPillRef = useRef<MainPaneActionPillHandle>(null)
  const requestPaneWorkspaceStats = useCallback(
    () => paneActionPillRef.current?.openWorkspaceStats(),
    []
  )
  const chatId = props.chat?.appChatId ?? ''
  // Stage 1b parity — a paged shell strips `messages`/`runs` from the record
  // (chrome + store window by design). Read the loaded window for this pane's
  // chat, exactly as the focused surface does via the same hook: the window is
  // the transcript source, and a shell must never present as a welcome pane
  // (App derives pane welcome-ness from `messages.length === 0`, which reads
  // true for every shell). Subscribes only while the chat is actually paged.
  const paneTranscript = useCurrentChatTranscriptWindow(props.chat ?? null, {
    deferPresentation: shouldDeferTranscriptPresentation({
      running: props.isThinking === true,
      approvalOpen: Boolean(props.composerProps?.pendingAgentApproval)
    })
  })
  const paneMessages = paneTranscript.paged ? paneTranscript.messages : props.messages
  const paneIsWelcomeChat = props.isWelcomeChat && !paneTranscript.paged
  const paneGitSnapshot = useWorkspaceGitSnapshot(props.gitSnapshotStore, props.gitSnapshotPath)
  const panePrCi = useWorkspacePrCi(props.gitPrCiStore, props.gitSnapshotPath)
  const effectiveComposerProps = useMemo<ComposerProps | undefined>(() => {
    if (!props.composerProps || !props.gitSnapshotStore || !props.gitSnapshotPath) {
      return props.composerProps
    }
    return {
      ...props.composerProps,
      primaryGitSnapshot: paneGitSnapshot,
      workspaceDiffStats: paneGitSnapshot
        ? {
            filesChanged: paneGitSnapshot.counts?.changed ?? 0,
            additions: paneGitSnapshot.lineStats?.additions ?? 0,
            deletions: paneGitSnapshot.lineStats?.deletions ?? 0
          }
        : { filesChanged: 0, additions: 0, deletions: 0 },
      // Live path-keyed PR/CI overlay: the ctx seed App builds is a sync read,
      // so a rollup landing after that build must still reach this pane.
      ...(props.gitPrCiStore
        ? { primaryPr: panePrCi?.pr ?? null, primaryCi: panePrCi?.ci ?? null }
        : {})
    }
  }, [
    paneGitSnapshot,
    panePrCi,
    props.composerProps,
    props.gitPrCiStore,
    props.gitSnapshotPath,
    props.gitSnapshotStore
  ])
  const workspaceStats = buildWorkspaceStatsContext({
    chatId,
    baseWorkspacePath: props.currentWorkspacePath || props.chat?.workspacePath,
    worktreeSelection: effectiveComposerProps?.composerWorktreeSelection,
    snapshot: effectiveComposerProps?.primaryGitSnapshot,
    label: props.welcomeIsGlobalChat ? null : props.welcomeWorkspaceName,
    isGlobalChat: props.welcomeIsGlobalChat
  })
  const ownsDefaultActionPill = Boolean(
    !props.topLeftChrome && !props.topRightChrome && props.topRightChromeActions?.length
  )
  const canOpenPaneWorkspaceStats = ownsDefaultActionPill && Boolean(workspaceStats)
  const compactCompanionAction = props.topRightChromeActions?.find(
    (action) => action.id === 'compact-companion'
  )
  const canOpenPaneCompactChat = Boolean(
    chatId && compactCompanionAction?.onClick && !compactCompanionAction.disabled
  )
  const requestPaneCompactChat = useCallback(() => {
    const action = props.topRightChromeActions?.find(
      (candidate) => candidate.id === 'compact-companion'
    )
    if (!chatId || !action?.onClick || action.disabled) return
    action.onClick(props.paneIndex, chatId)
  }, [chatId, props.paneIndex, props.topRightChromeActions])
  const hasComposerProps = Boolean(effectiveComposerProps)
  const paneScrollState = useTranscriptScrollState({
    chatId: chatId || null,
    messages: paneMessages,
    runCompleteNotice: props.runCompleteNotice,
    transcriptMounted: !paneIsWelcomeChat,
    streamingActive: props.isThinking,
    ownsRootKeyboardScroll: props.ownsRootKeyboardScroll === true,
    transcriptScrollRef: props.refs.scrollRef,
    transcriptContentRef: props.refs.contentRef,
    autoFollowRef: props.refs.autoFollowRef,
    setAutoFollowRef: props.refs.setAutoFollow,
    chatScrollStateByIdRef: props.refs.chatScrollStateByIdRef
  })
  useLayoutEffect(
    () => props.refs.bindRelockToLatest(paneScrollState.relockToLatest),
    [paneScrollState.relockToLatest, props.refs]
  )
  useEffect(() => {
    const transcript = rootRef.current
    const composerArea = paneComposerAreaRef.current
    if (!transcript || !composerArea) return
    return bindComposerReservation({ transcript, composerArea })
  }, [chatId, hasComposerProps])
  // The composer is now the shared <Composer> (rendered below via
  // `props.composerProps`); all of this pane's composer state/handlers live in
  // that component. The retained body only drives the pane shell className,
  // transcript, shared welcome dashboard, and pane chrome.
  const className = [
    'app-transcript',
    'multiview-pane-transcript',
    `provider-${props.providerClass}`,
    props.isEnsemble ? 'chat-kind-ensemble' : '',
    props.welcomeIsGlobalChat ? 'chat-scope-global' : '',
    paneIsWelcomeChat ? 'welcome-mode' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      ref={rootRef}
      className={className}
      data-multiview-pane-chat-id={props.chat?.appChatId ?? undefined}
      role="group"
      aria-label={props.ariaLabel}
      onPointerDownCapture={() => {
        if (chatId) props.onFocusPane?.(props.paneIndex, chatId)
      }}
      onFocusCapture={() => {
        if (chatId) props.onFocusPane?.(props.paneIndex, chatId)
      }}
    >
      {/* Per-pane provider glow. First child so it sits behind pane content
       * (it's `position:absolute; inset:0; pointer-events:none`). The focused
       * and resting panes now share this same pane-owned path. The cell clips
       * the outer glow, so no effect can bleed into a sibling pane. */}
      {props.showAura && props.auraProvider && props.auraStatus && props.auraIntensity && (
        <AgentAuraLayer
          provider={props.auraProvider}
          status={props.auraStatus}
          intensity={props.auraIntensity}
          hasHandoff={false}
        />
      )}
      {props.showRunDataViz && props.auraStatus && props.auraIntensity && (
        <RunDataVizLayer
          provider={props.provider}
          intensity={props.auraIntensity}
          queueCount={props.runDataVizQueueCount ?? 0}
          rawEventCount={props.runDataVizRawEventCount ?? 0}
          approvalWaiting={props.runDataVizApprovalWaiting === true}
          status={props.auraStatus}
        />
      )}
      {/* Per-pane ambient FX — INLINE behind this pane's content (the layers are
       * `position:absolute; inset:0; pointer-events:none`), painted on top of
       * the pane's own slab so they show at ANY opacity. Gated by this pane's
       * effective sky toggle (living-workspace additionally follows the global
       * living flag). Replaces the old shared backdrop. */}
      {props.showLivingWorkspace && (
        <LivingWorkspaceLayer
          weather={props.weather ?? null}
          intensity={props.intensity ?? 'cinematic'}
        />
      )}
      {props.showSky && <SkyWeatherVisual weather={props.weather ?? null} />}
      <ChatViewPaneChrome
        {...props}
        actionPillRef={paneActionPillRef}
        composerProps={effectiveComposerProps}
        workspaceStats={workspaceStats}
      />
      {paneIsWelcomeChat &&
        !props.reserveWelcomeUsageDashboard &&
        props.showWelcomeUsageDashboard &&
        props.welcomeUsageDashboardData && (
          <div className="welcome-usage-region welcome-usage-region-small multiview-pane-welcome-usage">
            <WelcomeUsageDashboard
              data={props.welcomeUsageDashboardData}
              displayCurrency={props.currency}
              overestimatePercent={props.currencyOverestimatePercent}
              dashboardStatVisibility={props.dashboardStatVisibility}
              workspacesTabEnabled={props.dashboardWorkspacesTabEnabled}
              workspacesShown={props.dashboardWorkspacesShown}
              providersTabEnabled={props.dashboardProvidersTabEnabled}
              autoCycleSeconds={props.dashboardAutoCycleSeconds}
            />
          </div>
        )}
      {paneIsWelcomeChat && props.reserveWelcomeUsageDashboard && (
        <div
          className="welcome-usage-region welcome-usage-region-small welcome-usage-region-reserved multiview-pane-welcome-usage"
        >
          <WelcomeUsageDashboardLoadingShell
            workspacesTabEnabled={props.dashboardWorkspacesTabEnabled}
            providersTabEnabled={props.dashboardProvidersTabEnabled}
          />
        </div>
      )}
      {!paneIsWelcomeChat && (
        <div className="multiview-pane-content">
          <TranscriptStallNotice chatId={props.chat?.appChatId} />
          <TranscriptPanel
            {...buildChatViewProps({
              ...props,
              messages: paneMessages,
              isWelcomeChat: paneIsWelcomeChat,
              // Window runs back the run-evidence projections while paged; a
              // hydrated record keeps its own arrays (input default).
              runs: paneTranscript.paged ? paneTranscript.runs : undefined,
              autoFollowRef: paneScrollState.autoFollowRef,
              getUserScrollGestureLive: paneScrollState.getUserScrollGestureLive,
              externalRestoreAnchorMessageId: paneScrollState.externalRestoreAnchorMessageId,
              onManualTranscriptJump: paneScrollState.beginManualTranscriptJump,
              onJumpToLatest: paneScrollState.handleJumpToLatest,
              onProgrammaticScrollWrite: paneScrollState.markProgrammaticScroll,
              onDeleteMessage: (messageId) =>
                chatId && props.onDeleteMessage?.(props.paneIndex, chatId, messageId),
              onAddMessageToPrompt: props.onAddMessageToPrompt
                ? (messageId, content) =>
                    chatId &&
                    props.onAddMessageToPrompt?.(props.paneIndex, chatId, messageId, content)
                : undefined,
              onTogglePinMessage: props.onTogglePinMessage
                ? (messageId) =>
                    chatId && props.onTogglePinMessage?.(props.paneIndex, chatId, messageId)
                : undefined,
              onMessageFeedback: props.onMessageFeedback
                ? (messageId, vote, details) =>
                    chatId &&
                    props.onMessageFeedback?.(props.paneIndex, chatId, messageId, vote, details)
                : undefined
            })}
          />
        </div>
      )}
      <TranscriptJumpToLatestPill
        visible={!paneIsWelcomeChat && paneScrollState.showJumpToLatestPill}
        unreadCount={paneScrollState.unreadFromBottomCount}
        provider={props.provider}
        onJumpToLatest={paneScrollState.handleJumpToLatest}
      />
      {effectiveComposerProps && (
        <Composer
          {...effectiveComposerProps}
          composerAreaRef={paneComposerAreaRef}
          onOpenCompactChat={canOpenPaneCompactChat ? requestPaneCompactChat : undefined}
          onOpenWorkspaceStats={
            canOpenPaneWorkspaceStats ? requestPaneWorkspaceStats : undefined
          }
          showWelcomeNotifications={false}
        />
      )}
    </div>
  )
}

export const ChatViewPane = memo(ChatViewPaneInner, chatViewPanePropsEqual)
