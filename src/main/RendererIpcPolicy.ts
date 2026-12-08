/**
 * Channels a chat, editor, workbench, diff, or other secondary renderer may
 * invoke. Owner-scoped chat/workspace channels still enforce their narrower
 * authority in their domain handlers; membership here only lets the request
 * reach that handler.
 *
 * This list deliberately freezes the previously supported secondary-renderer
 * surface. New or misspelled channels fail closed in
 * `ipcChannelRequiresMainRenderer` until they are reviewed and added here.
 */
export const SECONDARY_RENDERER_SAFE_IPC_CHANNELS = new Set<string>([
  'add-or-update-workspace',
  'agentic-yolo-get',
  'agentic-yolo-set',
  'answer-agent-question',
  'answer-ensemble-poll',
  'app-shell-stats:snapshot',
  'audit-run:cancel',
  'audit-run:start',
  'blackboard-queued-ensemble-prompt',
  'cancel-agent-question',
  'cancel-agent-run',
  'cancel-scheduled-task',
  'cancel-ensemble-participant-wakeup',
  'cancel-ensemble-round',
  'cancel-gemini',
  'capture-snapshot',
  // Canvas utility pop-outs are main-created, chat-owned secondary renderers.
  // Every payload-bearing handler re-resolves that exact sender/chat binding;
  // WebContentsView ownership adds a second sender-id check for bounds/close.
  'canvas:open-popout',
  'canvas:dock-popout',
  'canvas:open-embedded',
  'canvas:open-sketch-embedded',
  'canvas:adopt-embedded',
  'canvas:set-bounds',
  'canvas:set-visible',
  'canvas:close',
  'canvas:close-chat',
  'canvas:navigate-chat',
  'canvas:list',
  'canvas:list-chat',
  'canvas:chart-document',
  'mesh-scene:list-chat',
  'mesh-scene:view',
  'mesh-scene:import-user-model',
  'mesh-scene:import-user-package',
  'mesh-scene:close-presentation',
  'mesh-scene:delete',
  'simulator-canvas:status',
  'simulator-canvas:claim-control',
  'simulator-canvas:release-control',
  'simulator-canvas:session',
  'simulator-canvas:open-app',
  'simulator-canvas:list-devices',
  'simulator-canvas:boot',
  'simulator-canvas:pick-app',
  'simulator-canvas:install',
  'simulator-canvas:launch',
  'simulator-canvas:terminate',
  'simulator-canvas:screenshot',
  'simulator-canvas:interaction-status',
  'simulator-canvas:tap',
  'simulator-canvas:type',
  'simulator-canvas:scroll',
  'simulator-canvas:inspect',
  'simulator-canvas:button',
  'simulator-canvas:rotate',
  'simulator-canvas:authorize-pasteboard-intent',
  'simulator-canvas:clipboard-push',
  'simulator-canvas:clipboard-pull',
  'simulator-control:setup-status',
  'changelog-snapshot',
  // Main may operate every Channel; chat renderers are narrowed again by the
  // persisted chat ownership resolved inside registerChannelHandlers.
  'channels:append',
  'channels:approve-human-review',
  'channels:audit',
  'channels:close',
  'channels:create',
  'channels:deny-human-review',
  'channels:human-reviews',
  'channels:issue-invite',
  'channels:list',
  'channels:migration-handoff',
  'channels:read',
  'channels:revoke-member',
  'check-trust',
  'clear-chats',
  'clear-blackboard-entries',
  'clear-workspaces',
  'closeout:summarize',
  'continuation:apply-title',
  'continuation:propose',
  'compact-provider-context',
  'compose-run',
  'composer-audio:transcribe',
  'copy-chat-messages',
  'compute-run-diff',
  'copy-chat-markdown-transcript',
  'download-chat-markdown-transcript',
  'create-chat',
  'create-ensemble-chat',
  'create-github-pr',
  'create-global-chat',
  'create-side-chat',
  'create-sub-thread',
  'delete-blackboard-entry',
  'delete-chat',
  'delete-evidence-pack',
  'delete-scheduled-task',
  'delete-workflow-definition',
  'delete-workspace-board',
  'delete-workspace-board-card',
  'delete-workspace-file',
  'discover-gemini-commands',
  'discover-gemini-memory',
  'dock-side-chat-popout',
  'external-path:pick-and-persist',
  'external-path:repair-stale',
  'external-path:revoke',
  'fallback-promoted-steer-job',
  'favicon:getForUrl',
  'fork-agent-thread',
  'fork:get-capability',
  'fx-rates:get',
  'get-agent-mcp-status',
  'get-agent-models',
  'get-agent-rate-limits',
  'get-agent-stats-summaries',
  'get-agent-status',
  'get-app-version',
  'get-approval-ledger',
  'get-audit-run',
  'get-audit-runs',
  'get-capability-ledger-snapshot',
  'get-chat',
  'get-chat-list',
  'get-chat-transcript-page',
  'thread-catalogue:read',
  'thread-catalogue:status',
  'get-chats',
  'get-workspace-commit-attributions',
  'unarchive-chat',
  'export-archived-chat',
  'get-claude-auth-status',
  'get-codex-usage-snapshot',
  'get-diff',
  'get-evidence-packs',
  'get-external-usage',
  'get-daily-usage-rollup',
  'get-file-icon',
  'get-gemini-auth-status',
  'get-gemini-capabilities',
  'get-gemini-version',
  'get-handoff-cards',
  'get-host-weather',
  'get-kimi-auth-status',
  'get-ollama-auth-status',
  'get-pinned-messages',
  'get-provider-adapters',
  'get-configured-provider-snapshot',
  'get-provider-capabilities',
  'get-repo-convention-indexes',
  'get-run-event-replay',
  'get-run-events',
  'get-tool-activity-details',
  'get-run-queue-jobs',
  'get-run-recovery-records',
  'get-runtime-profiles',
  'get-scheduled-tasks',
  'get-settings',
  'get-side-chats',
  'get-sub-threads',
  'get-usage',
  'get-workflow-definitions',
  'get-workflow-run-events',
  'get-workflow-run-summaries',
  'get-workspace-activity',
  'get-workspace-board-cards',
  'get-workspace-boards',
  'get-workspace-change-sets',
  'get-workspaces',
  'fanout-candidates:diff',
  'fanout-candidates:discard',
  'fanout-candidates:list',
  'fanout-candidates:promote',
  'git:checkout-branch',
  'git:commit',
  'git:create-branch',
  'git:create-worktree',
  'git:invalidate-snapshot',
  'git:list-branches',
  'git:list-worktrees',
  'git:push',
  'git:remove-worktree',
  'git:select-worktree',
  'git:snapshot',
  'git:unpushed-commits',
  'git:workspace-stats',
  'git:work-provenance',
  // Workspace Stats -> Contributions, alongside the 'git:workspace-stats' read
  // it is rendered from. The action channel takes the same write scope as
  // 'git:commit'/'git:push' above and, like them, is narrowed again inside
  // registerGitHandlers by gitPayloadPath's assertSenderScope on the exact
  // chat/workspace pair before any contribution is committed, undone, or
  // recovered.
  'git:shared-workspace',
  'git:contribution-preview',
  'git:contribution-action',
  'git:stage',
  'git:subscribe-snapshot',
  'git:unstage',
  'git:unsubscribe-snapshot',
  'work-locks:list',
  'work-locks:subscribe',
  'work-locks:unsubscribe',
  // Workspace-lock startup health. A popout whose edits are about to fail
  // closed has as much need to know as the main window, and the payload is
  // main-owned health only - no paths, chats, or identities.
  //
  // The retry is deliberately NOT in the same class as
  // 'work-locks:force-release-recovery' below. That one takes a lease away
  // from another owner on a human's say-so; this one re-runs the same
  // WorkspaceLockRuntime.open the boot path runs, under the same fence, and
  // concurrent calls coalesce in the supervisor. It cannot release anyone's
  // lease or bypass fencing, so restricting it would only produce a dead
  // button in a popout that is already showing the banner.
  'startup-authority:get',
  'startup-authority:retry',
  'github:ci-status',
  'github:create-commit-group-pr',
  'github:manage-pr',
  'github:pr-readiness',
  'github:pr-status',
  'github:pr-workspace',
  'github:set-watched-pr',
  'github:watch-pr-notify-ack',
  'grok-usage:probe',
  // Every renderer mounts the Host projection provider. These two read-only
  // channels keep popouts coherent; governed mutations remain main-only.
  'host-projection:snapshot',
  'host-projection:deltas-since',
  'human-collaboration-collaborator:append-comment',
  'human-collaboration-collaborator:load-older',
  'human-collaboration-collaborator:confirm',
  'human-collaboration-collaborator:join',
  'human-collaboration-collaborator:last-session',
  'human-collaboration-collaborator:leave',
  'human-collaboration-collaborator:reconnect',
  'human-collaboration-runtime:append-comment',
  'human-collaboration-runtime:begin-admission',
  'human-collaboration-runtime:confirm-sas',
  'human-collaboration-runtime:disconnect',
  'human-collaboration-runtime:receive-frame',
  'human-collaboration-runtime:subscribe-projection',
  'human-collaboration:append-comment',
  'human-collaboration:approve-contribution',
  'human-collaboration:audit-log',
  'human-collaboration:connected-chat-ids',
  'human-collaboration:consume-invite',
  'human-collaboration:copy-invite',
  'human-collaboration:create-share',
  'human-collaboration:deny-contribution',
  'human-collaboration:invite-health',
  'human-collaboration:list-pending-contributions',
  'human-collaboration:list-shares',
  'human-collaboration:projection',
  'human-collaboration:promote-comment',
  'human-collaboration:revoke-participant',
  'human-collaboration:revoke-share',
  'human-collaboration:session-status',
  'human-collaboration:set-host-review',
  'human-collaboration:set-full-history',
  'human-collaboration:update-share-rules',
  'image-generation:get-status',
  'launch-attempts-snapshot',
  'launch-start',
  'launch-stop',
  'launch-targets-snapshot',
  'lease-promoted-steer-job',
  'lease-run-queue-job',
  'list-agent-threads',
  'list-gemini-auth-profiles',
  'list-gemini-sessions',
  'list-workspace-files',
  'list-workspace-files-for-editor',
  'media-asset:open-in-studio',
  'media-asset:get-path',
  'media-asset:reveal',
  'media-asset:save-as',
  'media-asset:copy-image',
  'mistral-quota:get',
  'native-capabilities:snapshot',
  'open-workspace-popout',
  'plugins:get-activation',
  'post-blackboard-entry',
  'probe-external-path',
  'promote-queued-job-for-steer',
  'providerRates:get',
  'pty-resize',
  'pty-write',
  'read-image-preview',
  'read-workspace-file',
  'reap-abandoned-chats',
  'rebind-chat-workspace',
  'record-approval-elevation-ack',
  'record-product-crash',
  'record-usage',
  'remove-agentic-workspace-grant',
  'remove-queued-ensemble-prompt',
  'remove-workspace',
  'request-ensemble-participant-seat-change',
  'request-ensemble-user-roster-mutation',
  'request-run-queue-job',
  'resize-gemini-session',
  'get-pending-agent-approvals',
  'respond-agent-approval',
  'rollback-agent-thread',
  'run-agent',
  'run-analyst:analyze',
  'run-approved-host-command',
  'run-ensemble-round',
  'run-gemini',
  'run-workflow-now',
  'save-chat',
  'patch-chat-composer-selection',
  'mutate-chat-transcript',
  'save-clipboard-image-attachment',
  'set-chat-git-workflow',
  'save-evidence-pack',
  'save-repo-convention-index',
  'save-scheduled-task',
  'save-workflow-definition',
  'save-workspace-board',
  'save-workspace-board-card',
  'select-external-path-grant',
  'select-image-files',
  'select-workspace',
  'session-checkpoints:accept',
  'session-checkpoints:dismiss',
  'session-checkpoints:latest',
  'appearance:get-system-accent-color',
  'set-appearance-mode',
  'set-chat-kind',
  'set-workflow-unattended-elevation',
  'shell:open-link',
  'shell:reveal-in-finder',
  'sidebar:copy-chat-transcript-path',
  'sidebar:copy-chat-working-directory',
  'sidebar:copy-workspace-directory',
  'sidebar:show-chat-workspace-in-finder',
  'sidebar:show-workspace-in-finder',
  'skip-ensemble-participant',
  'skip-ensemble-read-fanout',
  'skip-ensemble-fanout-lane',
  'spellcheck:add-word-to-dictionary',
  'spellcheck:get-last-context',
  'spellcheck:replace-misspelling',
  'start-agent-review',
  'start-gemini-session',
  'start-pty',
  'steer-queued-ensemble-prompt',
  'stop-gemini-session',
  'stop-pty',
  'transition-run-queue-job',
  'truncate-chat',
  'trust-workspace',
  'trusted-session-get',
  'trusted-session-set',
  'update-scheduled-task',
  'update-snapshot',
  'update-workflow-definition',
  'update-workspace-board',
  'update-workspace-board-card',
  'upsert-agentic-workspace-grant',
  'wake-ensemble-participant-now',
  'write-gemini-input',
  'write-gemini-session',
  'write-workspace-file'
])

/**
 * Explicit inventory of the currently registered channels that always require
 * the main renderer. Runtime authority does not depend on this list: anything
 * absent from the secondary-safe allowlist also requires main. Keeping the
 * inventory lets tests force a conscious classification whenever the IPC
 * catalogue changes.
 */
export const MAIN_RENDERER_ONLY_IPC_CHANNELS = new Set<string>([
  // Only a main window created while main is still starting is told to wait
  // on this (src/shared/mainReadyGate.ts); no secondary renderer exists then.
  'startup:await-main-ready',
  // Opens a native picker and creates a process-global archived transcript.
  // Secondary chat/workspace windows receive no arbitrary local-file import.
  'import-external-provider-thread',
  // Mid-run steering is coordinated only by the primary App renderer. Both
  // handlers also assert renderer chat scope in main; listing them here records
  // the existing fail-closed boundary without widening secondary access.
  'steering:inject',
  'steering:cancel',
  // Main-process perf diagnostics (event-loop lag + persistence counters) are
  // a process-global observability surface for the primary app renderer; the
  // handler itself also gates on isMainRendererSender and returns null.
  'get-main-perf-snapshot',
  // Host commands and receipt correlation are currently presented only by
  // the primary app surface. Read-only projection continuity is safe above.
  'host-projection:command-submit',
  'host-projection:receipt-lookup',
  // Process-wide Host lifecycle is visible and mutable only from the primary
  // app surface. Popouts never gain an independent start/stop authority, and
  // the live inspect (pid, payload, clients) is the same privileged surface.
  'host-lifecycle:status',
  'host-lifecycle:set',
  'host-lifecycle:inspect',
  // Studio effect-preview state is process-wide and durable. Loading opens a
  // main-owned native file chooser, while clear/state mutate or project that
  // same privileged surface; popouts receive no independent LUT authority.
  'studio:effect-preview-load',
  'studio:effect-preview-clear',
  'studio:effect-preview-state',
  // The resource snapshot measures the one process-wide Companion that Main's
  // lifecycle selects; popouts gain no independent process observation.
  'studio:resource-snapshot',
  // Owner-signed agent membership and zero-click mention authority always
  // require the primary renderer plus a main-owned native confirmation sheet.
  'channels:agent:overview',
  'channels:agent:enroll',
  'channels:agent:grant',
  'channels:agent:revoke',
  'channels:agent:rotate',
  // A joined Channel is one process-global external membership. Only the
  // primary app surface may consume its invite, select it, or mutate its
  // replica; popouts receive no independent member authority.
  'channels:member:list',
  'channels:member:snapshot',
  'channels:member:begin-join',
  'channels:member:confirm-join',
  'channels:member:reconnect',
  'channels:member:append',
  'channels:member:resume',
  'channels:member:disconnect',
  'channels:member:reset-local-history',
  'channels:member:forget',
  // The Gemini API key is main-renderer-only; workspace popouts and utility
  // renderers must never be able to submit or clear credential material.
  'antigravity-gemini-api:get-secret-status',
  'antigravity-gemini-api:set-secret',
  'antigravity-gemini-api:clear-secret',
  // The discovery outcome describes that same credential's health, so it stays
  // on the identical main-renderer-only footing even though it carries no key.
  'antigravity-gemini-api:get-discovery-outcome',
  // About can open only build-generated, fixed resource paths. Utility/chat
  // renderers have no reason to launch host applications for legal notices.
  'licenses:get-status',
  'licenses:open-notice',
  'pi:get-key-status',
  'pi:set-upstream-key',
  'pi:clear-upstream-key',
  'pi:clear-all-keys',
  // This hook is credential-free, but it projects machine-wide quota and
  // billing readings from another local app. Only the primary Model Usage
  // surface may request that account-level telemetry.
  'quota-snapshot-hook:get',
  // These account-level browser imports capture and mutate encrypted console
  // credentials. Only the primary Settings/Model Usage surface may use them.
  'usage-web-session:get-status',
  'usage-web-session:import',
  'usage-web-session:clear',

  // Declaring the Mistral plan and anchoring the quota meter to a console
  // reading are Settings-level acts that rewrite how every seat's burn is
  // banded. Reading the meter (`mistral-quota:get`) stays secondary-safe;
  // rewriting its basis does not.
  'mistral-quota:set-plan',
  'mistral-quota:set-anchor',
  'mistral-quota:clear-anchor',
  // The Admin and direct BYOK API keys are credential material, so they sit on
  // the identical main-renderer-only footing as the Gemini and Pi keys above.
  // The refresh it authorises joins it: a popout must not be able to spend an org's admin key.
  'mistral-admin-key:status',
  'mistral-admin-key:set',
  'mistral-admin-key:clear',
  // Anthropic Admin / OpenAI admin usage-reporting keys: organisation
  // credentials, same footing — a popout must not read or rotate them.
  'api-usage-key:status',
  'api-usage-key:set',
  'api-usage-key:clear',
  'mistral-api-key:get-status',
  'mistral-api-key:set',
  'mistral-api-key:clear',
  'mistral-quota:refresh-admin',
  // Import Web Session mints a signed-in console cookie and stores it; status
  // and clear govern that credential. Same footing as the keys above.
  'mistral-web-session:import',
  'mistral-web-session:get-status',
  'mistral-web-session:clear',
  'get-kimi-web-session-status',
  'import-kimi-web-session',
  'clear-kimi-web-session',
  // Writing a captured Kimi console cookie is a credential mutation on the
  // same footing as the session channels above.
  'set-kimi-web-session',

  // Terminal sessions spawn host processes scoped to a registered workspace
  // and stream raw PTY data. Only the primary App renderer may create,
  // drive, resize, or read them; secondary renderers stay fail-closed.
  'terminal:create',
  'terminal:write',
  'terminal:resize',
  'terminal:detach',
  'terminal:kill',
  'terminal:list',
  'terminal:getScrollback',

  // Standalone page windows and the app-wide profile reset remain primary-only.
  // Embedded/dock transfer channels are secondary-safe above because their
  // handlers bind both the chat and exact renderer-owned WebContentsView.
  'canvas:open-window',
  // Fixed emulator startup is a primary human presentation action; pop-outs
  // may transfer an existing surface but cannot create a new emulator session.
  'canvas:open-emulator-embedded',
  'canvas:open-sketch-window',
  'canvas:clear-browser-profile',
  // Simulator control can install a local companion, so only the primary
  // settings/canvas renderer may begin setup. Read-only setup status is safe
  // in a Canvas pop-out and is classified above.
  'simulator-control:setup',

  // Office suite documents live in the main window's right dock only; there
  // is no office popout surface, so secondary renderers have no claim on
  // these channels. The handlers additionally assert workspace-file scope.
  'office:read-document',
  'office:write-document',
  'office:delete-document',
  'office:read-external-document',
  'office:write-external-document',
  'office:import-document',
  'office:reveal-document',
  'office:open-document-in-default-app',

  // Microsoft account credentials are managed from the main window only,
  // matching every other secret-bearing surface.
  'outlook:status',
  'outlook:start-sign-in',
  'outlook:poll-sign-in',
  'outlook:disconnect',

  // Project registry (Work surface): app-level organisational state managed
  // from the main window only; the domain handler asserts the same authority.
  'projects:snapshot',
  'projects:apply-op',
  'projects:set-home-chat',
  'projects:update-work-profile',
  'projects:reference-op',
  'projects:graph-edge-op',
  'projects:verify-reference',
  'projects:pick-reference-path',
  'projects:import-legacy',
  'projects:list-reference-proposals',
  'projects:review-reference-proposal',
  'projects:studio-generate',
  'projects:studio-save',
  'projects:studio-discard',
  'projects:studio-list',
  // Site logins grant and revoke the authority an agent has over a real
  // account. Main renderer only; a popout has no business reaching them.
  'web-login:list',
  'web-login:add',
  'web-login:update',
  'web-login:remove',
  'web-login:sign-in',
  'web-login:sign-out',
  'web-login:migration-candidates',
  'web-login:migration-dismiss',
  'web-login:clear-shared-jar',
  'projects:extract-reference',
  'projects:get-reference-extract',
  'projects:revoke-reference-extract',
  'projects:read-reference-extract-text',

  // Execution graphs are app-level orchestration state. Their domain handlers
  // repeat this assertion and resolve all workspace/chat authority in main.
  'execution-graphs:diagnostics',
  'execution-graphs:list',
  'execution-graphs:get',
  'execution-graphs:get-layout',
  'execution-graphs:save-layout',
  'execution-runs:list',
  'execution-runs:get',
  'execution-runs:events',
  'execution-runs:append-stack-step',
  'execution-runs:cancel',
  'execution-runs:resume',
  'execution-runs:archive',
  'execution-graphs:retry-recovery',
  'execution-runs:cancel-step',
  'execution-runs:formalize',

  // Global settings, runtime profiles, encrypted secrets, and handoff records.
  'command-rules:list',
  'command-rules:remove',
  'update-settings',
  'prompt-cache:get-policy',
  'prompt-cache:get-capabilities',
  'prompt-cache:get-diagnostics',
  'prompt-cache:save-policy',
  'set-bridge-daemon-enabled',
  'save-runtime-profile',
  'delete-runtime-profile',
  'get-extension-secret-status',
  'set-extension-secret',
  'clear-extension-secret',
  'get-managed-policy-status',
  'save-handoff-card',
  'update-handoff-card',
  'delete-handoff-card',

  // Plugin inventory, installation, and secret material.
  'plugins:get-catalog',
  'plugins:get-contributions',
  'plugins:get-secret-status',
  'plugins:set-secret',
  'plugins:clear-secret',
  'plugins:materialize-mcp-preset',
  'plugins:install',
  'plugins:set-enabled',
  'plugins:update',
  'plugins:uninstall',

  // Skills Settings + progressive skill discovery store.
  'skills:list-effective',
  'skills:list-user',
  'skills:list-workspace',
  'skills:upsert',
  'skills:delete',
  'skills:set-enabled',
  'skills:reveal-root',

  // Host shell hooks Settings + effective merge.
  'hooks:get-effective',
  'hooks:get-user',
  'hooks:get-workspace',
  'hooks:upsert',
  'hooks:delete',
  'hooks:set-enabled',
  'hooks:reveal-root',

  // Custom Instructions Settings (global document + per-run layer status).
  'instructions:get-global',
  'instructions:set-global',
  'instructions:resolve-status',

  // Provider credentials, login processes, and host-wide provider bridges.
  'store-claude-api-key',
  'clear-claude-api-key',
  'trigger-claude-login',
  'store-kimi-api-key',
  'clear-kimi-api-key',
  'store-ollama-api-key',
  'clear-ollama-api-key',
  // Import Web Session mints a signed-in ollama.com cookie and stores it;
  // set/clear govern that credential. Same footing as the keys around it.
  'import-ollama-web-session',
  'set-ollama-web-session',
  'clear-ollama-web-session',
  'save-gemini-auth-profile',
  'delete-gemini-auth-profile',
  'set-default-gemini-auth-profile',
  'start-gemini-oauth-login',
  'get-gemini-oauth-login-status',
  'cancel-gemini-oauth-login',
  'provider:open-login-terminal',
  'provider:open-logout-terminal',
  'provider:open-upgrade-terminal',
  'provider:open-kimi-upgrade-terminal',
  // Secondary provider accounts: a process-wide registry plus terminal
  // sign-ins and a native folder chooser — main window only.
  'provider-accounts:list',
  'provider-accounts:add',
  'provider-accounts:update',
  'provider-accounts:remove',
  'provider-accounts:set-active',
  'provider-accounts:open-login-terminal',
  'provider-accounts:pick-config-dir',
  'provider-accounts:auth-state',
  // Connection model routes and API key accounts are main-window operations.
  'provider-model-routes:list',
  'provider-key-accounts:list',
  'provider-key-accounts:add',
  'provider-key-accounts:remove',
  'host-tool:open-install-terminal',
  'host-tool:status',
  'install-command:open-terminal',
  'get-gemini-mcp-bridge-status',
  'install-gemini-mcp-bridge',
  'set-gemini-mcp-bridge-enabled',
  'set-taskwraith-mcp-broker-enabled',
  'import-codex-usage-credential',
  'clear-codex-usage-credential',

  // Session release lease. Granting one lets agents run release-class commands
  // unattended, so it stays on the main renderer only — never a secondary one.
  'release-lease-grant',
  'release-lease-status',
  'release-lease-revoke',

  // Mobile bridge, remote allowlist, pairing, and notification credentials.
  'bridge-allowlist-upsert',
  'bridge-allowlist-remove',
  'bridge-allowlist-clear',
  'bridge-begin-pairing',
  'bridge-finalize-pairing',
  'bridge-unpair-device',
  'ios-remote-tailscale-enable',
  'ios-remote-tailscale-test',
  'ios-remote-tailscale-disable',
  'ios-remote-tailscale-link',
  'ios-remote-tailscale-oauth-set',
  'ios-remote-tailscale-oauth-clear',
  'ios-remote-tailscale-status',
  'ios-remote-tailscale-oauth-status',
  'get-ios-remote-config',
  'set-ios-remote-config',
  'bridge-list-paired-devices',
  'bridge-networking-status',
  'bridge-allowlist-list',
  'select-apns-key-file',
  'get-apns-config',
  'set-apns-config',
  'clear-apns-config',
  'test-apns-push',

  // Host-wide generation credentials and capability toggles.
  'image-generation:set-enabled',
  'image-generation:set-key',
  'image-generation:clear-key',

  // Product update/install, diagnostics retention, and local process control.
  'check-for-updates',
  'download-update',
  'download-update-and-restart',
  'install-update-now',
  'mark-changelog-seen',
  'export-product-diagnostics',
  'export-product-audit-bundle',
  'verify-product-audit-bundle',
  'purge-product-audit-retention',
  'repair-product-install',
  'get-product-operations-status',
  'get-product-crashes',
  'record-renderer-diagnostic-sample',
  'record-renderer-error-boundary',
  'submit-bug-report',
  'local-servers-snapshot',
  'local-servers-refresh',
  'local-servers-stop',
  'local-servers-stop-all',

  // Memory-promotion review/apply and its schedule are Settings-only surfaces.
  'update-memory-proposal',
  'apply-memory-proposal',
  'supersede-memory-proposal',
  'run-manual-introspection',
  'update-introspection-schedule',
  'get-memory-proposal-packs',
  'get-memory-proposal-pack',
  'get-introspection-schedule',

  // Host-wide integrations and confidential channel history are Settings-only.
  'discord-context:list-targets',
  'discord-context:read-channel',
  'fx-rates:refresh',
  'providerRates:probe',

  // Global app/roster state and user-authorized desktop capture/attachment gates.
  'ensemble-roster-presets:sync',
  'ensemble:apply-roster-preset',
  'ensemble:update-live-round-config',
  'attach-window:pick',
  'attach-window:detach',
  'attach-window:control-session',
  'attach-window:status',
  'attach-window:preview-frame',
  'sticky-appwatch:get',
  'sticky-appwatch:stash',
  'sticky-appwatch:clear',
  'app:quit',

  // Peer thread-to-thread messages (S8). These were already main-renderer-only
  // via the fail-closed default below — listing them changes no behaviour, it
  // records the decision the classification test exists to force. Main-renderer
  // authority is load-bearing for `thread-message:send` in particular: a send
  // arriving on this channel is recorded as USER-AUTHORED, and a user-composed
  // message skips the approval prompt. Widening any of these to a secondary
  // renderer would widen a path that bypasses approval, so they stay here.
  'thread-message:targets',
  'thread-message:inbox',
  'thread-message:send',

  // Force-releasing a recovery-blocked acquisition is a native-confirmed,
  // host-wide recovery act. Projection reads stay secondary-safe; this does not.
  'work-locks:force-release-recovery'
])

export function ipcChannelRequiresMainRenderer(channel: string): boolean {
  return (
    MAIN_RENDERER_ONLY_IPC_CHANNELS.has(channel) ||
    !SECONDARY_RENDERER_SAFE_IPC_CHANNELS.has(channel)
  )
}
