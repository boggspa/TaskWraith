# Changelog

Notable changes to TaskWraith, the desktop workbench for running and reviewing
AI coding agents from multiple providers. Entries are user-facing highlights;
TaskWraith's orchestration, local history, and workspace authority stay on your
machine, while selected cloud providers still receive the prompt and run
context needed to answer.

## 0.1.3 - 2026-12-16

### Desktop

- The model picker edits the whole Team or Panel roster in place: add,
  remove and rename seats, change each seat's mode, and apply presets.
- The sidebar's Code | Terminal picker adds Home, which opens Thread Home (or
  the primary pane's Home in a split view).
- Panel and Team rounds no longer freeze the app before the first seat runs
  in a workspace holding a very large number of untracked files.
- GPT-6.3 Astra shows its own usage cost estimate.

### macOS download

- The universal macOS installer supports Apple Silicon and Intel Macs. Download
  the DMG and install it manually.

## 0.1.2 - 2026-12-11

### Desktop performance

- The main window opens earlier, and reopening a thread loads its transcript
  in pages. The app schedules fewer background updates while idle.
- The sidebar adds one-click thread creation and direct access to Code and
  Terminal. The composer shows member activity during Team and Panel rounds.

### Providers and companion

- Provider settings put sign-in, connection status and configuration in rows
  that can be filtered. Pi's model catalogue adds OpenRouter Tinsel Alpha and
  MiniMax M4.
- The iOS companion reconnects more reliably and restores the selected thread.
  Concurrent desktop saves preserve local transcript edits.

### macOS download

- The universal macOS installer supports Apple Silicon and Intel Macs. Download
  the DMG and install it manually.

## 0.1.1 - 2026-12-04

### Collaboration and performance

- Panels and Teams have a simpler collaboration composer. Team participants
  stream into the shared transcript, and queued follow-ups reach the intended
  teammate.
- Startup and chat navigation do less work up front. The desktop Host starts
  without waiting for model discovery, and the renderer loads Mesh Canvas and
  terminal components on demand.

### Providers and models

- Model pickers and rosters share refreshed runtime catalogues, with better
  handling of provider-specific model identifiers, effort levels and limits.
  Discovery expands for Codex, Claude, Kimi, AntiGravity, Mistral, Pi and Ollama.
- AntiGravity is now a first-class provider. Cursor is retired from live runs,
  and existing Cursor chats remain available in history.

### Downloads

- The GitHub release includes a notarized DMG for Apple Silicon Macs. Download
  and install it manually.

## 1.9.9 - 2026-10-09

The detailed validation notes below retain their source-specific measurements.
They are not an installed-artifact or migration pass for a later release build.

### Models, Accounts and Usage

- **Updated model catalogues.** GPT-6.1 Sol and Claude Opus 5.5 become the
  Codex and Claude defaults. The pickers, New Additions and companion catalogues
  include Claude Sonnet 5.5 and Haiku 5.5, Grok 4.7 and 4.7 Fast, Mistral
  Large 4 and GLM-5.3, alongside the expanded Pi and Ollama choices. Provider
  access, subscription and API-key requirements still apply.
- **Multiple Claude and Codex accounts.** Add secondary accounts beside the
  primary sign-in and see their usage separately. Claude's subscription and
  API-key run lanes are explicit choices.
- **Clearer provider settings and usage.** Provider settings use an icon rail
  and one focused pane. Plan limits are grouped by period; API credit and
  reporting-key spend appear under Usage Credits. Muse subscription usage comes
  from its CLI usage panel.
- **Ensemble and Host visibility.** New Ensembles start with fan-out enabled.
  Dispatch failures report their cause, and the Host settings pane exposes its
  status and transport diagnostics. Transcript appearance controls include a
  discoverable default view.

### Thread Custody and Orphan Recovery

Thread custody and barrier durability now default on following installed-build QA.
The existing `TASKWRAITH_THREAD_LOG_AUTHORITY` and
`TASKWRAITH_THREAD_BARRIER_DURABILITY` switches each accept the exact token `0`
to opt out. Other independent-thread programme switches retain their existing
defaults and compatibility rules. On the recorded performance build, the enabled
path meets the 50 ms user-barrier and 250 ms run-final p95 gates (see the last item).

- **Orphan reservation custody.** A dead writer's thread is recovered under one registry-held custody handle that spans reservation, fold preparation, durable adoption, conditional mark retirement and directory sync. Claims, Host writes and publications are refused while custody is held. A failed directory sync is repaid by a directory sync alone, never another unlink.
- **Orphan fold.** The Host folds a dead writer's log above its full copy through `fold-owned-log`, outside command admission, preserving content, head revision and timestamps. A refused or failed adoption discards its fold. Missing canonical sources stay unresolved rather than being recreated. An unrelated live desktop no longer blocks recovery of a dead writer's thread.
- **Desktop ownership activation.** With both flags on, the app claims a thread over a dedicated authenticated desktop connection once the exact admitted head is confirmed in Host storage by the command that carried it. It then writes and syncs the authority mark, enables owned appends and replays pending saves. A grant lost to a disconnect or Host restart lapses ownership at once, and saves go back to waiting for Host storage. Before ownership, user saves stay pending until Host storage confirms them.
- **Explicit per-thread takeover.** The registered desktop can take over one thread's pending recovery hold over the authenticated maintenance channel. Holds on other threads, live work and orphan-fold custody are left alone.
- **History erasure.** Each catalogue fence is recorded durably in the deletion intent as it rises, and Host-side writers (publication permits, log followers, orphan folds) are invalidated and joined before sources are removed. The fence is lifted only after a clean, verified deletion; a failed or interrupted deletion keeps it.
- **Durability syncs off the main thread.** Thread barrier file and directory syncs run on a dedicated worker. If the worker is lost, the syncs it owed fail and later syncs run inline. Paying an owned journal waits only for barriers raised after its last change.
- **Fewer main-thread file calls.** The session checkpoint archive is rewritten only when its records change, an absent erasure fence is read with one call, and catalogue publication remembers the directories it has already made.
- **Measured against the gates.** At `c24fc0373`, a qualified six-capture off/on pair on the `many_agents_live` workload passes every durability exit. Ownership was active in each enabled capture, with authority marks for all three chats and 385 receipt entries. On all three enabled runs, user-facing barrier p95 falls in [20, 50) ms and run-final p95 in [100, 250) ms. There were no thread-store or unnamed main-thread syncs, no synchronous waits, and no missing or overdue ticket gates. Main-thread busy time per model turn was 0.31 of the flags-off figure. Results are histogram intervals, not exact percentiles. The captures were deliberately non-authoritative: `--skip-build` ran on a prebuilt isolated worktree, and live-round workloads never claim an authoritative baseline. An earlier pair at `97f0da18f` failed both gates.

### Bug Fixes and Cleanups

- `AdoptThreadRecord`'s identity check now matches a tampered or moved staged file before the rename, not after. `ThreadCatalogueRecoveryController.endOrphan` captures the pending entry before deleting it so the timer and release closure outlive the delete. A retirement refused under custody now reports the specific `erasing` or `live_writer` reason instead of collapsing to `damaged`. `IncrementalChatJournal`'s stats shape now includes the cancellation, completion, deadline, failure, refusal and start counts the pool tracks.
- The rate table for `minimax/MiniMax-M2.7-highspeed` is verified and corrected to 0.6 / 2.4 / 0.06 USD per million tokens against `platform.minimax.io/docs/guides/pricing-paygo` — the highspeed variant is billed at 2x the standard token rates (M2.7's 0.3 / 1.2 was the placeholder and was wrong for highspeed; cached-input stays 0.06).
- Three pre-existing test failures that were unrelated to I7 are fixed: a test pin for the renamed `persistThreadRecordWithCommit` writer, `IncrementalChatJournal.debtCompaction` tests updated to `toMatchObject` for the new stats shape, and a missing rate row for `MiniMax-M2.7-highspeed`.
- `scripts/perf/runT2Baseline.cjs` accepts `PERF_REPO_ROOT` so the perf harness can run from an isolated worktree without touching the main checkout.
- The perf harness's main-process CPU profile no longer closes the shared inspector when it stops, which had made the later persistence-stats collection time out.
- The perf harness's main-thread sync attribution recognises `node:internal/fs/promises` frames and names settings saves (`updateSettings`). Before this, it reported both as unnamed syncs.

### Composition Wiring

Receipt hydration now precedes save-intent consumers and dependent desktop
startup; committed Host evidence is forwarded into the durable receipt store.
The coordinator can be constructed from injected Host/journal seams. The two
thread-custody defaults above have completed installed-build QA. The release
candidate and updater handoff still require their separate artifact verification.

### Final beta and public-release bridge

- **A safe route into 0.1.0.** Existing beta installs first update to 1.9.9.
  The bridge verifies the exact size and SHA-256 of its pinned public installer,
  resumes interrupted downloads, and preserves the existing profile. Both
  identities retain Windows installation registration; Linux launches the
  retained AppImage with its extraction fallback.
- **Independent public updates.** The public identity uses its own Release feed.
  GitHub Latest stays on the final beta so late beta upgraders can still reach
  the bridge. An incomplete beta receipt no longer blocks a public app's updater.
- **Full Access honors your selection.** Available native tools are enabled and
  TaskWraith permissions are accepted automatically for the verified run,
  including preview models and desktop global chats. Restricted tiers retain their
  controls, and stopped runs cannot acquire fresh approval authority.
  Paired-device global chats retain their separate read-only remote policy.
- **Muse approvals settle reliably.** Duplicate and superseded requests share
  the correct lifecycle, provider resolutions withdraw pending cards, and audit
  records distinguish permission from actual execution. Restricted turns cannot
  resume a provider session carrying Full Access grants.
- **Recovery no longer leaves dead Ensemble seats working.** Exact terminal
  runs reconcile their participant and lane displays after restart. Event
  queries filter during streaming and avoid retaining full unrelated records.
- **The two QA-approved persistence defaults are on.** Thread barrier durability
  and thread-log authority default on, with exact `0` opt-outs. Legacy flushers,
  checkpoint publication and other independent programme switches retain their
  previous defaults.
- **Release scope.** Windows installers are unsigned. TaskWraith Studio is
  excluded from these desktop packages; Diff Studio remains included.

## 0.1.0 - 2026-10-09

### Public identity

- **The first public version uses the same frozen source as the final beta.**
  It packages the public application identity and an independent Release feed,
  with the features and reliability changes described in the
  [1.9.9 release notes](https://github.com/boggspa/TaskWraith/releases/tag/v1.9.9).
- **Existing work stays in place.** The product/profile name remains TaskWraith;
  migration does not copy or rewrite chats, settings, journals, pairings or
  encrypted secrets. Operating-system keychain access may need reconfirmation
  when the application identity changes.
- **Future versions move forward from 0.1.x.** Public updates use the public
  feed, while the beta bridge and its pinned installers remain available for
  late upgrades and repair.

## 1.9.8 - 2026-09-15

### New Models and Provider Seats

- **Mistral Vibe 2.25 lineup.** Mistral Medium 3.5 is now the Vibe seat default,
  matching Vibe CLI 2.25. Hosted Devstral Small and Devstral 2 are gone from the
  picker (API retirement; Vibe no longer lists them). Stale stored ids remap to
  Medium 3.5 so old threads still launch. GLM-5.2 (Mistral Hosted) stays on the
  subscription lane. Local Devstral remains Ollama's `devstral-small-2:24b`.
- **Gemini 3.8 Flash in AntiGravity.** The official `agy` catalogue now offers
  Gemini 3.8 Flash with Low, Medium, and High reasoning. TaskWraith groups the
  exact variants under one picker row, retains them in the consent-gated
  fallback, makes the family the standalone Host's default AntiGravity row,
  and leads New Additions with it.
- **Muse Spark 1.3 and Muse Contributor Spark 1.3.** Meta's newest Spark joins
  the Muse seat in every picker — provider/model/reasoning, Ensemble add
  participant, the standalone Host, TUI, and iOS offers. Regular Spark 1.3
  gains Meta's newly public Max tier between Extra High and Ultra; the
  Contributor route and Spark 1.2 retain their existing ladders. Pricing stays
  at $1.25/$4.25 per Mtok (Contributor $0.10/$0.20 with the
  product-improvement data-use notice). Muse Spark 1.2 stays the seat default,
  and New Additions leads Muse with 1.3.

### Cursor Path-B

- **Solo Cursor file-routing and honest UltraTask names.** A broker-active
  Path-B write seat now gets the same TaskWraith file-routing envelope as
  Ensemble, without duplicating it. UltraTask priority names on Ensemble
  Cursor seats follow the pinned MCP receipt even when the orchestrator
  omits an explicit listed-tools argument.
- **Settings can see Cursor elicit and the last broker failure.** Path-B
  Cursor advertises `ask_user_question` as a TaskWraith bridge capability.
  An MCP enable, ready-probe, or registry failure stays visible in Settings
  until the next active-broker launch, without reclassifying Cursor shell
  or file tools as bridge-backed.

### Updates and Restart

- **A queued restart says what it is waiting for.** Choosing Restart after an
  update downloads now names the live agent runs, scheduled tasks, workflows,
  or Host runs holding it, in both the sidebar pill and the update sheet. The
  wait gives up after 30 minutes instead of silently forever, and a new
  **Restart anyway** action installs immediately when you decide the work can
  be interrupted. A Host that TaskWraith adopted from the TUI or another
  process no longer blocks the restart; it is left running.
- **Updates never move you backwards.** Version comparison now stays strictly
  forward even though electron-updater's channel selection re-enables
  downgrades by default, so a mis-pointed "Latest" release can no longer
  install an older build. The identity-handoff gate checks the source for it.
- **Nightly no longer sticks on "Update issue".** When a release publishes no
  nightly feed, the Nightly channel follows the stable feed for that check and
  says so, instead of failing every check.
- **Quitting cannot hang on a stuck save.** The quit-time chat flush is capped
  at 30 seconds, so an update restart or a plain quit completes even when the
  disk is full or persistence stalls.
- Removed the unused install-on-quit updater channel, which electron-updater
  never honoured.

### Ollama

- **Named Cloud seats are not stopped by the local-model retry ceiling.**
  GLM 5.3 / 5.3 Flash / 5.1, DeepSeek V4 Flash / V4 Pro, Gemma 4, Mistral
  Large 3 (675B), GPT OSS (120B), Nemotron 3 Ultra, Kimi K2.6 / K2.7 Code /
  K3, and MiniMax M2.7 / M3 no longer get finalized with "deferring to the
  panel" after a handful of reasoning-only turns. Local models and other
  Cloud rows keep the breaker.

### Muse

- **No more `xcrun` cache warnings from Muse shells.** macOS resolves
  `/usr/bin/git` through an `xcrun` stub whose lookup cache lives in the
  per-user temp dir, which Muse's shell sandbox does not allow; Muse seats now
  get the active developer tools bin first on `PATH`, so `git` resolves to the
  same binary without the stub or its warning on every call.
- **The MSP lane is the default Muse transport.** Muse seats now run over
  `muse serve` with app-managed approvals, resume, images, a live window, and
  a durable per-chat seat home so a session actually resumes where it left
  off. An acknowledgment arrives before the working phase, provider reasoning
  shows in the shared Thinking transcript, and working turns survive a native
  session resume.
- **Silent connections explain themselves.** A connection that acknowledges
  but never speaks now surfaces diagnostics instead of a blank wait; the
  inactivity deadline widened from 3 to 15 minutes so long tool turns are
  not cut off. A turn that reaches for a tool unannounced is asked for an
  opening, an approval decision that failed on a transient fault is retried,
  the doubled TaskWraith MCP rows on the MSP lane are collapsed, and Max is
  no longer upgraded to Ultra on MSP.

### Models and provider seats

- **Kimi K2.8 Preview, Ollama DeepSeek V4.1 Flash, and the Sakana Fugu pair**
  join the pickers; fresh Kimi setups follow the current catalogue, Ensemble
  panels seed Kimi with K2.8, and a recorded Kimi identity is preserved across
  model migration.
- **Devin SWE-2 family.** The Devin seat gains the SWE-2 models on the effort
  slider alongside SWE-1.6.
- **Cerebras Gemma 4 and Qwen 3.8** on the Pi lane, priced from the published
  Developer Tier table; the unserved Gemma 4 31B preview route is dropped
  (mirrored in the iOS catalogue).
- **Mercury 2.5 and the Nex-N2.5 Mini/Pro pair** via OpenRouter, admitted at
  the policy wall and leading New Additions.
- **Saved custom model IDs.** Settings keeps a per-provider list of custom
  model IDs, the composer lists them in the model picker, and the custom-ID
  field is visible in every composer shell.
- **Ollama thinking.** Qwen 3.8 27B MLX's `thinking` field and inline
  `<think>` blocks render as reasoning; inline reasoning content is extracted
  from the answer instead of leaking into it.
- **Mistral** negotiates guarded HTTP MCP without depending on an app
  executable, separates the acknowledgment from the working ACP turn, keeps
  native permission identity correlated, and audits host refusals separately
  from human decisions.
- **Kimi** verifies the served tools before ACP work starts and reports the
  exact run tools it was given; **AntiGravity** records which native `agy`
  tools actually ran, evidences every denial, restores its permission overlay
  even when the drain fails, and no longer routes publish commands through
  `externalPublish`; **Cursor** stops describing TaskWraith's own retired
  server ids as someone else's.
- **Rates**: `gpt-6-astra` is priced from the published OpenAI table,
  DeepSeek from the vendor page (dropping V4 Pro's phantom Low stop), and the
  fallback rate row is flagged instead of relying on table order.

### Composer and pickers

- **One send, one run.** A send is idempotent and carries a draft revision
  with a one-shot submit ledger, so a held Enter no longer dispatches a burst
  of runs into a chat; the latch queues instead of dropping.
- **Selections stick.** A model, seat, or permission pick is held until its
  durable write answers, is routed to the slice the picker reads, no longer
  forces a whole-record save, and an unhydrated catalogue is not treated as
  evidence against it. A stored reasoning effort is judged by its own
  provider's ladder, and every rung the pickers offer is accepted.
- **Seat-navigator rail** in the model and permission pickers; Ensemble rows
  minimise after the first prompt; the extended-selection overlay is readable
  again, and the Codex context donut is back in the composer preview.

### Ensemble

- **Muse awaits stay inside Muse's MCP budget.** A Muse seat's `ensemble_await`
  is capped at 240 s per call (every other provider keeps the 10-minute
  ceiling) because Muse drops its MCP stdio server when one tool call outlives
  its own budget; the seat is told to re-invoke instead of losing every later
  brokered call to "MCP stdio connection is closed".
- **Yield to the roster spelling.** `ensemble_yield("Muse / Work 2")` lands on
  that one seat: provider + role is now a mention alias and the slash is a
  separator, so a shared provider no longer reads as ambiguous.
- **`ensemble_fanout_all` is described as what it is.** The Boss prompt now says
  it is discovered through `capability_search` and called through
  `capability_invoke` rather than "listed", so a seat no longer reports it
  missing from its tool surface.
- **Panel edits no longer revert.** Canonical state stops dropping panel
  edits, a queued preset or unclaimed lanes cannot undo user changes, and a
  roster Save that fails says so instead of failing silently.
- **Each fan-out lane gets its own brief** instead of one broadcast; Scout
  briefs and Blackboard update bursts render as grouped stacks.
- **Honest mode switching.** A refused mode switch says why, a lost one no
  longer wedges the toggle, serial order is followed when no explicit handoff
  resolves, directed-seat admission is restored in auto-continue, and phantom
  undeletable queued rows are gone.

### Host, persistence, and reliability

- **Pathspec commits carry the seat's lock owner.** `git_commit(mode="pathspec")`
  now hands git `TASKWRAITH_LOCK_OWNER_ID` exactly as the private-index path
  already did, so the pre-commit hook matches the seat's own runtime claim
  instead of blocking the seat on its own marker.
- **Contribution capture budget raised to 15 s.** The bound on journalling a
  brokered `write_file` / `replace` was 1.5 s, which a busy round breached and
  silently turned a reviewable contribution into an unrecorded write; the
  bound is now one shared constant and still bounded.
- **Edits that came back are fixed at the source.** Chat-update patches are
  built from the acknowledged baseline, same-revision invalidations collapse,
  large checkpoints defer off the save path, a stale save or revision-only
  reconcile can no longer regress the transcript, and a revision-stale
  whole-record save no longer deletes a durable goal.
- **Host-owned runs are first-class.** They appear in Active Runs with a
  round stop, stay live through the merge gate, keep their lane tool rows,
  and the live Ensemble state survives the Host and renderer boundary.
- **Threads recover instead of waiting forever.** A lost recovery reply is
  reclaimed or expired, an unacknowledged cancel no longer holds a thread's
  gate, a failed listing resumes, APFS directory-loss and publication
  retirement races are recovered, and refused sends, blank opens, or stale
  chips no longer read as success. The Host loop is not wedged by large
  record persists, and the durable-start poll stops re-reading whole threads.
- Shared-identity clients no longer narrow the Desktop session for everyone;
  run-queue changes reach chat pop-outs; the shared-workspace contribution
  channels are registered in both IPC registries.

### Performance

- **Boot**: pre-window sweeps are bounded by recency, full sweeps defer past
  first paint, the history recovery drain runs in the worker's background
  lane, launch-history indexing moved out of the main process, chat journals
  open lazily, and the parsed chat-record cache is bounded by bytes.
- **Transcript**: appended rows are pushed rather than pulled, only rows that
  change are sent, the delivered window is anchored so big threads patch
  instead of snapshot, the tail lane is routed by interest, and a stall is
  visible instead of silent. Oversized chats snapshot as a transcript page.
- **Renderer**: live timecodes advance without re-rendering, the scheduled
  and goal clocks are extracted leaves, live timers revive on paged threads
  and summary rows, approval overlays no longer sample the transcript through
  blur, and CLI stream turns yield past the lag budget.
- Host loop lag is reported per capture interval, and inventory broadcasts,
  the welcome dashboard, and first-launch counts are served from projections
  without reading chat records.

### Transcript and review

- **Exports name Mistral, Muse, and Devin seats.** Markdown transcript exports
  used a private provider table that predated those seats and printed
  "Unknown provider / Whizz"; the export now uses the canonical provider labels
  and fails typecheck if a future provider is left out.
- **Tool rows brand themselves.** The run model is stamped on solo,
  bridge-lane, and execution-graph tool rows, and activity rows are branded
  from store-backed runs rather than the retained chat.
- Provider mirrors coalesce inside a single tool message, the compat wire's
  error flag is honoured in the legacy tool lane, the dual-lane skip no longer
  deletes the assistant answer, a preserved first prompt returns to the head,
  preserved live rows return to their position, and the inline prompt editor
  matches the prompt bubble width.
- **Execution map** gets a theme-true surface with vertical stages and
  wave-style cards; the provider-failure card survives a stale delivery.

### Outside agents, TUI, and windows

- **`tw threads`, `tw send`, and `tw read`.** An outside agent can list,
  message, and read threads back through the CLI, and the same verbs are
  served as MCP tools over `tw mcp`. Prompts arriving over the local-control
  socket carry a host-authored origin, the transcript names the sender
  **External Agent** with the tool as a badge, and inter-seat notes name both
  ends instead of burying the route in prose.
- TUI usage errors exit 2, control bytes are rejected in profile paths, the
  root bin wrapper selects the CLI package profile, and the Node runtime
  policy allows a 60-day-old runtime.
- **Multiple app windows** with focused native menu actions, contextual chat
  actions routed from the menu, and a standalone updater page.

### Security and sandbox

- **AntiGravity read tools run on read lanes.** Native `view_file`,
  `find_by_name`, and the other read-class tools were refused as "denied by a
  pre-tool hook" because the approval bridge answered them with an empty
  no-decision reply; it now answers an explicit allow while agy's own settings
  layer keeps bounding what those tools may touch.
- The workspace shell sandbox no longer denies keychain reads, and macOS
  keychain access is grafted into isolated terminal homes.
- Renderer attachment authorization filters and continues instead of failing
  the whole batch; a release-authorization lease no longer blocks notarize
  and push commands; a new tool generation cannot erase broker wiring it never
  re-proved, and receipts no longer claim closure they never established.
- Dependency audit findings in Hono, YAML, and Vitest are resolved.

### iOS companion (build 99)

- **Reconnect storms are fixed at the root.** Opening the app from the Home
  Screen or a notification no longer tears a healthy session down while the
  Mac is still streaming: the transport credits any authenticated inbound
  frame as proof of life, and a silent Mac behind a live socket holds the
  session instead of re-dialling.
- **Connection log.** Settings → Remote records every reconnect decision,
  dial, establish, and liveness probe on the device, with Copy for bug
  reports. Catalogue mirrors track the desktop (K3 route labels, Gemma 4 31B
  removal).

## 1.9.7 - 2026-09-02

### New Models and Provider Seats

- **Devin Integration Complete.** The Devin provider seat is now fully active for new runs. It authenticates through `WINDSURF_API_KEY` / `DEVIN_API_KEY` or the credentials file, providing access to SWE-1.6 Slow by default.
- **Claude Fable 5.1.** Added to the Claude picker, with the previous Fable 5 relabeled as Legacy.
- **GLM-5.2 (Mistral Hosted).** Added as a subscription seat model with full thinking ladder support and 1M context via Mistral.

### Ensemble Orchestration

- **Continuous-only Orchestration.** The mode picker and chars slider have been retired in favor of continuous-only orchestration and an On/Off fan-out row. Ingest budgets are now window-derived per-seat.

### Provider setup and run control

- **Kimi K3 routes are distinct and plan-aware.** K3 now offers the regular
  plan-dependent route (up to 1M context) and the quota-efficient fixed-256K
  route as separate model choices. Both retain Low/High/Max thinking and stay
  independent of K2.7 Coding's Standard/Highspeed Fast toggle; TaskWraith reads
  the installed Kimi catalog without inspecting provider credentials.

### Emulator Canvas

- **A fixed homebrew demo, not a ROM loader.** Canvas can now host one reviewed
  packaged homebrew demo in the active chat. Its agent reuses an attached live
  Canvas when present; otherwise the workflow is `open` → atomic `observe` →
  bounded `step`. Observations return a safe mapped state and one PNG frame,
  while steps require the current observation token and report whether every
  requested frame completed. There is no arbitrary game or ROM input, URL
  override, raw-RAM interface, or cheat surface.
- **Control stays on the reviewed surface.** Agent steps require an exact-
  surface Canvas/AppDrive approval or grant, and direct human play makes the
  agent stand down rather than taking over the same session. Thread Home opens
  the fixed demo as its own full pane; for an active Inspector Canvas dock
  session, **Pop Out** and **Dock** reparent that session instead of restarting
  it.

### Transcript, export, and review

- **Multiview goes to eight.** Four full-height columns and a 4×2 eight-pane
  grid join the layout picker; opening more work grows through the new shapes,
  while closing or shrinking parks surviving panes rather than losing them.
- **Every thread pane gets a home and an exit.** The top-right glass pill now
  closes a thread view without deleting its history, draft, or active run.
  Single-pane closes reveal Thread Home; empty Multiview panes use the same
  home to reopen visible or running threads and launch independent Charts,
  Browser, Mesh, Sketch, Media, or Simulator surfaces without changing the
  inspector dock.

### Authorized site sessions

- **Saved web sessions have a named boundary.** Work → Logins keeps each user-
  selected site in its own persistent browser partition, with explicit Off,
  Read only, or Can act access. TaskWraith stores the site catalogue and
  encrypted browser-managed session state, never a site password.
- **Sign-in remains human-only.** A dedicated sign-in window keeps credentials
  outside agent tools, while site-bound Canvas surfaces refuse navigation,
  snapshots, and actuation outside the user's approved origins. Expired sessions
  are named in the transcript instead of being retried blindly.
- **Web-login tools are narrowly scoped.** `web_login_list` and
  `web_login_open` use the selected site's partition and expiring access lease;
  read-only sites cannot be turned into actuation by a tool call. Cross-origin
  subframes are fenced to the site's explicitly allowed origins.
- **Canvas eval consent follows the live surface.** The first permitted eval on
  a Canvas shows its exact script on desktop and clearly offers a 12-hour window
  for that canvas. Accepting lets later scripts on the same live surface proceed
  across navigation and later turns without repeated prompts; other canvases and
  app restarts require a new decision. The per-surface eval ceiling now matches the
  8,000-step Canvas interaction ceiling for long browser-work sessions.

### Approvals, shell, and Blackboard

- **Approvals can name exact commands.** A new allowlist UI approves an exact
  command rather than a broad pattern, backed by signed exact-command rules
  enforced at the Host. Permission opportunities surfaced by providers can be
  redeemed, and run-scoped grants are labelled truthfully about their scope.
- **Shell inspection stays workspace-bound.** Prompt-free workspace inspection
  is confined to the workspace, including git reads via `-C`, so agent tooling
  cannot point shell helpers at arbitrary paths.
- **Workspace git snapshots have a compiled, auto-running recipe.** The shell
  recipe that captures a workspace git snapshot is now compiled into the
  governed command path and dispatched automatically, so a snapshot lands
  without a per-call approval card while the same workspace-only containment
  and audit trail still apply.
- **Detached provider sign-in windows.** The TUI opens a provider's auth flow
  in a detached window, so long sign-ins no longer block the terminal session.
- **The TUI names the model a thread actually runs.** Thread rows now carry the
  thread's own model, reasoning effort, and permission preset instead of
  borrowing the first inventory row, which had labelled every Mistral thread
  as Codestral and let a blind Enter reconfigure it for real. Mistral Vibe
  sessions resume across turns with their memory intact, and a failed run says
  why on the transcript instead of a bare FAILED.
- **Kimi MCP waits survive long tool calls.** MCP timeouts use the supported
  override, and long TaskWraith MCP waits are preserved instead of being cut
  short.
- **Blackboard updates arrive as notifications.** Stack Blackboard updates are
  modelled losslessly, styled by category, and surfaced as notifications so
  participants see shared-state changes as they land.
- **UltraTask graphs report honest progress.** Durable graphs run beside their
  parent thread, dispatch ready roots concurrently, and expose progress without
  leaking transcripts.

### Durable work and Host startup

- **The terminal client is packageable as a real command.** A thin npm distribution now maps both
  `taskwraith` and `tw` to the TUI, carries the pure-Node production Host, and uses the installing
  machine's ordinary Node 22+ runtime without weakening the desktop package's pinned-runtime
  boundary. Its smoke test performs a disposable global install, renders demo and live Host
  snapshots, and authenticates a clean Host shutdown. The package is not yet published to
  npm.
- **Execution Graphs now have an accountable owner.** Durable graph work binds
  to its owning thread, pauses instead of dispatching when ownership is absent,
  and delivers settled results to that thread exactly once. Work exposes the
  execution list and route to the graph map without treating ordinary chat sends
  as graph steps.
- **Startup explains degraded authority.** Workspace-lock checkpoints, WAL
  recovery, persistence-revision rebasing, and record quarantine keep one bad
  or oversized chat from disabling the rest of the launch. Startup milestones
  and the degraded-authority banner identify what the Host could and could not
  recover.
- **The Host and Thread Home stay in control.** Host-backed persistence, live
  mission/round projections, and Thread Home surface the available terminal,
  Mission Control, and other work surfaces without silently respawning a stopped
  Host or treating stale records as live work.

### Provider and local-model currency

- **Ollama reports the model it can actually run.** Cloud discovery, remembered
  CLI sign-in, provider-owned reasoning ladders, capacity admission, and paid
  cloud spend now stay distinct from local model state; a model that cannot
  think at a requested level is not promised that control.
- **The local catalogue grows with its real families.** Qwen 3.8 Flash Next,
  Granite 4.2, and Mistral Medium 3.5 128B receive model-aware context and
  reasoning profiles, while Pi's OpenRouter namespace and per-route reasoning
  metadata are canonicalised before dispatch.

### iOS companion parity

- **The companion follows current Host state.** iOS projection and presentation
  now reconcile Host liveness, active terminal runs, feedback actions, and
  recovered transcript state without retaining retired surfaces. This release
  ships companion build 98 to TestFlight.

## 1.9.6 - 2026-08-19

### TaskWraith Studio

- **A native media workspace.** Studio is a macOS companion window that holds
  every viewer in one place instead of scattering them: a semantic viewer deck,
  a committed timeline you can play, and review and grading routes reachable
  from the product rather than from a test harness. Two viewer routes share a
  single playback authority and one media decoder, so switching between them
  keeps position instead of reloading.
- **A transcript band you can work in.** Speech is recognised into a band under
  the timeline, reachable by keyboard as well as pointer, and trimming is
  proposal-first — Studio shows you the edit it intends to make and waits,
  rather than cutting and asking you to undo.
- **Grading preview with an honest bypass.** Current/Proposed renders two real
  pictures split on the same frame, with a true bypass rather than a re-render
  of the same path, and an operator LUT control. External LUTs are bounded at
  the host boundary.
- **Diagnostics that can fail.** Route health and sync state are exposed
  directly, the HUD timecode is read from the same transport snapshot the
  renderer draws from, and the A/V sync meter is capable of reporting a
  failure instead of always reading green.
- **Audio that follows the picture.** Sound is addressed by timeline position
  rather than elapsed wall clock, switches correctly at cuts, and a clip that
  is no longer on screen falls silent instead of playing on underneath.

### Provider setup and run control

- **Web Session Quota Tracking.** You can now import Mistral and Ollama web sessions into TaskWraith to accurately track API Usage, Vibe Usage, 5H quotas, and Weekly consumption. Cookies are securely encrypted into the OS keychain and never appear in terminal history.
- **Ollama Cloud.** TaskWraith discovers the cloud models on your Ollama
  account and runs keyed models directly. The API key is held in the operating
  system's secure storage, and if that is unavailable TaskWraith declines to
  save the key rather than falling back to plain text. Cloud models are
  distinguished from local ones in the pickers, named readably, and branded by
  the maker that actually built them. Qwen 3.8 (27B-MLX) joins the local
  catalogue.
- **A current AntiGravity catalogue.** Dead 2.5 and 2.0 rows are retired, the
  current floor is priced, non-text output modalities are kept out of the
  picker, and a cached catalogue is retained so a launch without a Host
  baseline no longer empties the model list. Native `agy` seats gain a
  compaction lifecycle, streamed planner traces, exact command trails, and
  recovery when the native process times out or exits without a final.
- **More Mistral through Pi.** The Mistral API catalogue is expanded with
  additional deployments, and a keyed catalogue now hydrates eagerly rather
  than on first use.
- **Truthful quota and overage meters.** Provider quotas are collected
  in-house, manual refreshes are honoured, DeepSeek overage meters and
  depletion-based credit budgets survive a refresh, and expanded meters keep a
  stable order.
- **Grok 4.6 in Grok and Cursor.** Direct Grok now follows the CLI's advertised
  4.6 default with Low through Extra High reasoning, while Cursor exposes its
  exact 4.6 Standard/Fast variants behind one provider-facing row. Grok 4.5 is
  retained on both providers; plan and quota eligibility remains provider-owned.
- **Gemini 3.7 Flash in AntiGravity.** The official `agy` catalogue now offers
  Gemini 3.7 Flash with Low, Medium, and High reasoning. TaskWraith groups the
  exact variants under one picker row, retains them in the consent-gated
  fallback, and leads New Additions with the new family.
- **Local models are trusted to do the work.** Ollama seats no longer meet a
  retrieval-first hard gate or get told to defer work they are capable of
  doing, and a first tool result carries a single todo-scaffolding tip rather
  than repeated nagging. Local lanes are admitted against a real capacity
  probe, so distinct models queue instead of oversubscribing the machine, and
  a local lane's deadline starts when it is admitted rather than when it was
  dispatched.
- **AntiGravity seats reach TaskWraith's own tools.** The official `agy` lane
  now carries the TaskWraith MCP gateway surface, with its permission layer
  open while the hook gate rides and its tool transport gated at that bridge.
  `agy` lanes also run in parallel rather than single-file, and a lane no
  longer reports that no hook is attached when one is.
- **Kimi sessions resumed natively keep their tools.** A session resumed by
  the provider whose gateway bridge came back dark is reminted rather than
  left toolless for the rest of the run.
- **Quota snapshots for more providers.** DeepSeek, Meta, and Cerebras join
  the snapshot, imported web sessions are metered directly (Mistral dual
  bars, Ollama 5H and Weekly), and DeepSeek balance checks name what failed
  instead of reporting a bare mismatch.

### Permissions and approvals

- **Consequential web actions are confirmed before dispatch.** A canvas action
  that changes something outside TaskWraith now asks before it runs, rather
  than after the fact.
- **Read-only inspection is recognised as read-only.** A compound shell
  pipeline that only inspects — a grep piped into a counter, for instance — is
  proven read-only and allowed under an inspection grant instead of being
  escalated as a write. Approval prompts also state the effective Ensemble
  posture rather than the seat's nominal one, and approval and question
  timeouts are doubled so a prompt does not lapse while you are reading it.
- **Auto-approvals stop elevating when a seat cannot be identified.** Ensemble auto-approvals depend on knowing which authorities are external people, because an external never receives an approval prompt. When that list cannot be read — a degraded Channels launch, or a channel whose recovery has not completed — TaskWraith now asks you instead of approving on an authority it could not verify. You may see an approval prompt where a run previously proceeded unattended.
- **A session release-authorization lease.** Releasing is an explicit,
  time-bounded grant with its own control in Approvals & Grants, rather than
  something a seat can reach through an unguarded route. Previously dead
  approval routes are wired, and `git_push` carries an explicit refspec
  instead of pushing whatever the branch points at.
- **The approvals ledger stops growing without bound.** Per-call auto-allow
  audit rows age out, with live grants backstopped so an aged row cannot
  revoke a grant still in force.

### Ensembles and fan-out

- **Group mentions.** Mention a group and the prompt fans out to every seat in
  it. Groups appear in the mention menu alongside individual seats, and a
  neutral group tag routes without implying one seat owns the reply.
- **Bounded final synthesis.** A round can close with a synthesis pass that is
  bounded rather than open-ended, with its own lifecycle rather than an extra
  turn that looks indistinguishable from a participant's.
- **Summaries addressed to you.** A participant's summary is preserved and
  delivered to User as a side message, with a defined audience, instead of
  being folded into the round and lost.
- **Prompt-replay receipts.** Replayed prompts persist a receipt and a cost
  summary, so a re-run is attributable and its spend is visible rather than
  silently added to the round.
- **Three concurrent fan-outs.** Up to three fan-out calls can now run at once.
- **Honest between-turn status.** The gap between two seats now says what is
  actually happening and who owns the turn, on desktop and on iPhone, instead
  of showing an idle transcript while work is in flight.
- **Routed work belongs to the seat that received it.** A seat handed work by
  routing no longer bounces it back on a role boundary, and verification only
  counts when a different seat does it. Managed goals are open to Captain
  seats and to lanes without goal tools.
- **Rounds settle when you get control back.** A round now closes at
  yield-to-user instead of waiting out the provider transport, an authority
  routing checkpoint is bounded so an unresolvable one cannot spin the round,
  and a superseded run's lingering transport is reaped on a grace timer.
- **Sub-thread returns no longer start runs on their own.** A delegate's
  return is recorded and delivered as context rather than auto-dispatching a
  fresh round, so a wave that finishes hands control back to you instead of
  continuing unattended.
- **Delegate waves report their own completion.** A parent polling a delegate
  wave can see it finish, and returns reach the parent in the order the
  producer sent them, so a clustered set of sibling returns no longer
  rewrites the transcript out of order.
- **Fan-out backpressure says what it is.** When a fan-out is capped by local
  capacity, the refusal names that cause rather than reading as a generic
  limit.

### Transcript, export, and review

- **Scoped streaming exports.** Export a transcript by lane or by run rather
  than all-or-nothing, with a round scope picker, streamed to disk instead of
  assembled in memory. A handoff downloads as a titled `.md`.
- **Traceable commits.** Commit hashes preview in place, and a revision review
  sidebar loads historical commit and PR revisions for review without leaving
  the transcript.
- **Expanded cards you can actually read.** The compact trace gets an
  expanded-card redesign, trace expansion and compact-group/spawn-block
  disclosure move into the panel's own state, live viewport expansion is
  split per segment kind, and a revealed detail grows the collapsed clamp to
  fit instead of being cut off.
- **One tool card per call.** Claude, Kimi, and Ollama calls brokered through
  MCP no longer render a second, duplicate card.
- **Truthful edit labels.** A camelCase replacement is labelled as a string
  replacement, and file-edit diffs still read when an agent omits the raw
  input.
- **Stale-run cards collapse.** A sweep now leaves one card per chat rather
  than one per run.
- **Commit receipts survive detail offload.** Close-out commit receipts stay
  harvestable when tool detail is externalized, and tombstone repair is armed
  on the real record rather than its summary row, so a thread's Commits card
  fills in on open instead of staying empty.
- **One transcript answers a keyboard scroll.** In Multiview, PageUp or End
  now acts on the focused pane alone instead of disengaging follow in every
  pane at once, and a terminal-resize drag is released when its pane
  unmounts.
- **The sub-thread status strip is gone.** Fleet activity reads from the ghost
  strip, which now renders at every density tier rather than only on large
  waves, so a wave of twenty agents or fewer is no longer silent. Provider
  cards in Settings are trimmed to controls rather than explainer prose.

### Performance on long threads

- **Incremental persistence.** Chat saves now replay exact mutations through a
  journal instead of rewriting the whole thread on every save, with a
  dual-write cutover and parity checks behind it. Terminal runs compact once
  rather than repeatedly.
- **Transcript deltas from the producer.** The producer authors live transcript
  operations and carries delta metadata through delivery, so the renderer
  applies a change rather than re-deriving the thread.
- **Tool detail on demand.** Tool detail is hydrated when you open it and
  stored as durable artifact batches, so a thread heavy with tool calls no
  longer pays for all of them up front.
- **Paged history.** Unpushed commit reads and historical transcript pages are
  bounded rather than read whole.
- **Saves stop re-sending the whole thread.** The producer envelope rides the
  save input itself and chat updaters honour a no-op contract, so a thread
  that has not changed no longer pushes a full snapshot roughly once a
  second. Ensemble identity stays stable across no-change streaming flushes.
- **The chat list stops rewriting itself.** The chat-list index no longer
  appends on every write door, and tool-output signature strings are not
  rebuilt from scratch on each flush.
- **Less work per save.** Journal writes are tiered by how much durability
  they need, sealed jumbo tool detail is externalized mid-run rather than
  held, and a fan-out wave is seeded through one composed save instead of
  many.
- **Multiview panes do less work per frame.** Pane top-left chrome is no
  longer rebuilt every render and the per-pane live file-change projection is
  memoized.
- **Main-process health is observable.** An event-loop lag meter and a
  pollable performance snapshot are written from a utility process, so a
  stall can be seen rather than inferred.

### Channels and collaboration

- **A shared chat is no longer treated as an abandoned draft.** Create-time cleanup protects chats it can see are shared, but that list was still read from the retired People records, so a chat shared to a Channel — with no messages yet, still on its default title, and nobody joined — could be swept away. Sharing is now read from the channels themselves, and when that cannot be read at all, cleanup protects everything rather than guessing.
- **Your collaboration history survives a failed Channels start.** Sharing is now Channel-native throughout, but the previous collaboration layer is deliberately kept as a fallback rather than deleted. If Channels cannot start on a launch — an unreadable pinned identity key after a keychain reset, for instance — collaborators can still reconnect and history still reads, even though no new sharing changes are accepted until Channels come back. A transient failure clears itself on the next launch.

### Host authority and companion parity

- **A Host you control.** TaskWraith now says plainly that Host runs only while the app is open and offers visible Stop Host / Start Host controls. An intentional stop reads “Stopped by you,” restart obtains a fresh supervised owner, failures stay visible, and nothing installs or silently respawns as a background daemon.
- **Governed Channel administration.** Mission Control carries compact Channel/member state and routes owner revoke/close actions through Host commands and durable receipts without copying invite secrets or message history into Host.
- **Host from the terminal.** The `tw` TUI can launch and attach to the app's
  Host, run it without a desktop window under an explicit headless lifetime
  policy, and answer Host approvals and questions from the terminal. A
  windowless Host shuts down cleanly rather than leaving an orphan.

### Git, missions, and provenance

- **Repository capabilities are verified, not assumed.** Git actions honour
  what the repository actually supports instead of attempting an operation the
  checkout cannot perform.
- **An append-only fact ledger.** Mission facts are recorded append-only, with
  legacy surfaces shadowed into the ledger so history reads from one place.
  Close-out metrics are receipt-backed, and metrics authored by a provider
  rather than by TaskWraith are rejected rather than trusted.

## 1.9.5 - 2026-08-12

### Meta Muse Code

- **A Meta Muse Code seat.** Meta's Muse Code CLI joins the provider lineup alongside the other CLI seats, with its own containment, session metering, and fail-closed credential probe. Sign in, sign out, and run the official installer's upgrade path from Settings; TaskWraith never repackages the CLI or reads Meta credentials.
- **Muse effort levels.** Meta's `/effort` setting maps onto the same reasoning ladder every other provider uses, so a Muse seat carries its effort through solo runs, Ensemble rounds, and the composer chip — Extra High included.
- **Muse spend and Meta credits.** Model Usage gains a Muse spend card with an advisory $15 monthly soft cap that resets on the 1st, and Meta API Credits now reach the sidebar limit meters instead of being dropped.
- **Muse work is visible in the transcript.** Muse's native edit, patch, delete, and shell tool calls project into the Activity stack from its own session log, with honest per-tool labelling rather than a generic verb.
- **Correct Muse model resolution.** A Muse seat no longer resolves another provider's model list, a model-less start no longer labels the transcript "unknown", and Muse carries the Meta brand hue.

### Provider setup and run control

- **Mid-turn steering.** A Steer control sits beside Stop while a solo chat is running, so a follow-up no longer has to wait for the turn to end. How far it reaches depends on the provider: Pi, Cursor, and Ollama take the text into the turn in progress; Kimi, Mistral, and Grok interrupt the in-flight prompt and immediately re-prompt with it; Claude, Codex, AntiGravity, and Muse deliver at the next turn boundary. Anything a transport cannot confirm falls back to boundary delivery rather than being lost.
- **AntiGravity work is visible while it happens.** The `agy` CLI publishes no tool stream of its own, so headless runs used to finish with a blank transcript even though files changed on disk. Arbitrated shell and write calls now project live through the permission bridge, and read-side views, greps, and directory listings are recovered from AntiGravity's own transcript afterwards — bringing it to tool-call parity with the other seats.
- **AntiGravity launch honesty.** Cold-start project launches report liveness instead of appearing hung, approved headless shell commands are honoured, and a launch aborts outright when its permission lease fails rather than proceeding with no allow rules.
- **AntiGravity refuses only on evidence.** Ensemble treats a claimed permission block as real only when a failed tool result supports it; if official `agy` stops on an unsupported refusal, TaskWraith corrects its in-workspace context and retries that seat once instead of stalling the round.
- **AntiGravity CLI maintenance.** Settings can open the official user-installed `agy` updater. TaskWraith does not download or repackage the CLI, access provider credentials, or change AntiGravity's separate consent and availability requirements.
- **New local models.** Ollama gains Nemotron 3.5 Lightning (30B-MLX) and Meta Muse Glimmer (30B-MLX) with correct context windows and brand tinting, and the New Additions card leads with the current Muse, Ollama, and Mistral Vibe rows.
- **Write-capable Kimi permissions.** Kimi seats now properly honor write-capable file permissions instead of degrading.
- **Kimi brokering fixes.** Kimi resolves TaskWraith MCP tools by identity before falling back on tool kind, defers broker tool approval to the main process, and collapses a Mesh approval into a single card.
- **Steadier provider metadata.** Mistral Vibe's sparse broker tool metadata is recognised and correlated, image-attachment support is stated accurately per provider, and the opt-in compatibility prompt filter now covers the Pi upstreams that need it.

### Permissions and approvals

- **One ladder for the standard tools.** Shell, file changes, publishing, MCP, delegation, the canvases, media editing, and web browsing now follow a single permission ladder: Ask and Plan always present the approval modal, and Accept Edits and above authorize them for the run without a second decision — read-only search inspection included.
- **Read-only scouting stays prompt-free.** Strictly classified inspection commands and Git reads share one fail-closed proof across native and broker paths, so Codex scouts don't show duplicate approvals while mutations and ambiguous shell syntax still ask or deny.
- **A simpler permission picker.** Per-tool grant toggles are gone from the composer and participant permission pickers; the tier alone now says what a seat may do.
- **Publishing still asks under Accept Edits.** Staging and committing inside the workspace are allowed at Accept Edits, but pushing and opening pull requests keep prompting until you move to a higher tier, and unattended runs lost their standing grant exceptions.
- **The approval card names who is asking.** The "Requested by" row now renders the same seat element the close-out table and fan-out cards use — role in the seat's accent, provider, model, reasoning, and the permission tier, with Boss/Captain authority shown as a glyph.
- **A posture override hatch in Settings.** Policy postures can be overridden from Settings behind a risk acknowledgement, and workspace edit-consent acknowledgements now persist correctly instead of being replaced wholesale.
- **Failover keeps its posture.** Automatic provider failover preserves Accept Edits, verifies posture across reroutes, and binds retries to source proof.
- **No impossible retries.** A lane blocked by a permission its seat can never obtain is no longer offered as a retry.

### Channels and collaboration

- **Safer People-to-Channel migration.** Existing conversations can preserve member presentation and invitation handoffs while migrated posts remain available for host review. Startup migration is fenced, restart-safe, and completed before the channel serves the migrated data.
- **Channels replaces People across the app.** The sidebar section, chat-header sharing controls, join flow, and Settings tab now speak the channel runtime directly: share any chat from its Channel panel, join by pasting an invite there, and manage every channel — members, revoke, close, audit — from Settings → Channels. The legacy People share surfaces are retired. A channel is reachable only while the host Mac is online.
- **Agents can hold a Channel seat.** After an accepted security review, a Channel can admit agent members with stable, owner-signed identities. A durable message that mentions a granted agent starts it without a second local confirmation, bounded by an owner-signed grant that names the eligible mentioners, workspace, run posture, expiry, and dispatch budget. Manage, confirm, and revoke agent seats from the Channel host panel; the eight-member ceiling counts humans and agents together.
- **Agent dispatch survives a restart.** Signed dispatches ride a crash-safe journal, so an agent turn triggered by a mention is recovered and finished after a restart rather than silently lost, and each agent's provider history stays isolated from the others.
- **Windows durability stays cross-platform.** Crash-safe Channel and authority writes now flush their temporary files correctly on Windows and avoid unsupported directory-fsync and POSIX-mode checks there, while retaining the stricter durability path on POSIX systems.
- **Host and member panels.** Channels ship a host panel and a primary member panel with durable member replicas, closed-member controls, host-shown admission codes, and readable history for members whose access was revoked.
- **Erasable Channel history.** Deleting Channel history is replay-safe and settles globally after the runtime quiesces, so an erasure cannot be undone by a late write or a reconnecting member.
- **A Channel fault no longer blocks launch.** A failed Channels bootstrap degrades to a reduced Channels experience instead of blocking the app, and expired invite checkpoints are recovered rather than stranding the invite.
- **Blackboard images.** Ensemble blackboard entries can carry bounded image attachments — posted, inspected, and rendered in the panel — instead of text only.

### Ensemble and Orchestration

- **Provider-aware starter rosters.** Fresh roster stores now include editable 3-, 4-, 5-, 6-, 8-, and 10-seat panels spanning Orchestrator, Advisor, Boardmaster, Scout, Worker, and Challenger roles. They use only the user's configured providers and those providers' default models, repeat providers as needed, and seed every seat at Accept Edits without Full WS Access, Full Access, or custom overrides.
- **Boss post-Round 1 handoff rule.** Boss and Captain seats must make explicit routing decisions with `ensemble_yield` or `ensemble_fanout` after the first continuous pass instead of silently dropping the turn.
- **Ephemeral fleets from one delegation.** `delegate_wave` can spawn a short-lived fleet of up to 64 workers with roles, a shared provider default, and a die-on-return lifecycle, tracked in the transcript by a single live progress card. Only one ephemeral fleet runs per parent at a time, and a fleet that hangs is failed by its own join deadline rather than wedging the parent.
- **Fleet approvals answer in bulk.** Pending approvals from fleet children surface on the wave card, and Allow-all accepts every request sharing one scope in dispatch order — including the shell command preview in the scope key, so unrelated requests are never swept in.
- **Honest fleet posture, and isolation when it's safe.** Approval copy names the wave's lifecycle, role, and whether workers run read-only or under a demoted writer clamp. A sole ephemeral writer can be upgraded to its own isolated git worktree, promoted or discarded on return; waves with multiple writer seats stay read-only so they cannot race in one checkout.
- **A wave says why a lane stopped.** Wave completion names skipped and failed lanes with their recorded terminal reasons, counts failures apart from returns, and reserves "stopped" for genuinely cancelled lanes — so an authority seat no longer re-dispatches a permission-walled seat into the same wall.
- **Late roster trims are honoured.** A Boss keep-list that arrives after every named seat has already dispatched is queued and applied to the next Continuous pass instead of dead-ending.
- **No stale Continuous passes.** A Continuous round no longer drains work queued by a pass that has already ended.
- **Hop-limit changes are on the record.** Editing a round's continuation hop limit is persisted as a transcript event and animates in place, so the roster's remaining budget is visible rather than inferred.
- **A richer add-participant picker.** Adding a seat mid-round offers a fuller provider/model picker inline in the participants row.
- **Clearer seat guidance.** Captain role stages stay active through the round, and briefings carry advisory guidance on taking over another seat's work across every prompt transport.

### Custom Instructions and the Prompt Inspector

- **Custom Instructions.** A user-owned global instruction document and a provider-neutral `TASKWRAITH.md` per workspace now layer into every run, editable from Settings → Custom Instructions with an apply toggle, a byte meter, and a per-layer status preview that says plainly when a layer was applied, absent, or skipped and why. Session-carrying providers receive a replacement block when the text changes rather than a session restart; revoking sends an explicit disregard note.
- **See the exact prompt.** The Inspector gains a Prompt tab: a Layers view over the run's composed envelope with per-layer digests, and a Wire view showing the text actually dispatched at each transport's launch boundary. Labels state precisely what is being shown — provider-owned native context is never claimed as TaskWraith's.

### Git, commits, and pull requests

- **A commits view in the Inspector.** The right dock gains a selectable commits view over your unpushed commit stack, with per-commit attribution, and the Task Complete stack links into it.
- **Group commits into a pull request.** Selected commits can be assembled into a pull request and managed from the Inspector — open, update, and track a grouped PR through an audited GitHub lifecycle, with group membership persisted and every publish recorded on the external-publish receipt ledger.
- **Open changed files straight into the diff studio.** The composer's workspace diff-stats control now opens the changed-file set in the Inspector instead of being a bare count.
- **Git refusals say why.** A rejected workspace-scoped git action reports its cause instead of failing opaquely.

### Workspace, panes, and startup

- **Split panes are real threads.** Each Multiview pane now hydrates and runs as its own durable thread, independent of which pane has focus, so a background pane keeps streaming, keeps its composer, and keeps its own workspace context. Side chats and popouts hydrate independently too; sidebar chats open into the focused pane, and empty panes are explicit targets.
- **Per-pane pull-request and CI status.** Every visible pane reports its own workspace's PR and CI rollup instead of both being suppressed in split mode.
- **New Chat opens where you were.** Startup opens a new chat in your last workspace and project context, and the initial route is committed before the window paints rather than flickering through a default.
- **Adding a workspace opens a new thread.** The sidebar `+` and Settings → Add workspace used to silently rebind whichever chat was focused, mid-round included. They now open the new workspace as its own fresh thread; only the composer's workspace switcher rebinds the current chat.
- **Attach a folder.** The composer plus menu accepts folder references alongside files, with scoped reads carried through solo and Ensemble runs.
- **Stable sidebar ordering.** Ensembles and every other thread list keep a stable recency fallback, so live rounds no longer make entries leapfrog each other.
- **Reopening the window during startup is safe.** Relaunching TaskWraith, or choosing Show TaskWraith from the menu-bar icon while the app is still finishing startup, no longer opens a window before the main process can serve it — the window opens as soon as startup completes.

### Host authority and companion parity

- **Mission Control everywhere.** Desktop, the terminal, and paired iOS now consume coherent Host generations/cursors for live missions, rounds, participants, outcomes, and reconnect state instead of independently reconstructing them.
- **One question receipt across clients.** Answers and dismissals carry the exact durable Host command ID through the paired bridge, registry transition, ordered delta, Desktop Mission Control, terminal JSON, and iOS projection without exposing answer bodies.
- **Terminal flight recorder.** `tw` gains an 80×24-friendly live mission view, filters, stable JSON projection, and deterministic `.twmission` export/replay with integrity and corruption checks.
- **Production Host hardening.** Real-socket mutation tests cover authority, Bridge execution, receipts, snapshots, and deltas; slow-client isolation, turn-scoped chat-list coalescing, and port-backed capability offers keep the service responsive and honest.

### Simulator Canvas

- **Gestures land the first time.** Simulator taps, swipes, and typing go through the companion's pinned gRPC channel directly, with the companion pre-warmed and its invocations serialised — ending the races that made the first gesture of a session miss.
- **Guided control setup.** Settings walks you through installing and enabling simulator control, detects a Homebrew 6 layout, and reports what is still missing rather than failing at first gesture.
- **Explicit actuation gating.** Human and agent actuation of the simulator are gated separately, so the agent HID tools and your own taps can be authorized independently.
- **Copy and paste across the bezel.** The host clipboard syncs with the simulator, and typed keystrokes are coalesced so text entry keeps up.

### Mesh Canvas topology authoring

- **Create and remodel geometry directly.** Agents can start from Mesh Canvas primitives or safely convert an imported OBJ/glTF/GLB node, then atomically edit stable vertices, edges, face loops, per-loop UVs, sculpt strokes, bones, weights, and poses. Complete internal geometry replacement is validated and never mutates the imported workspace source.
- **Conflict-safe collaboration.** Topology edits carry expected revisions, idempotent mutation ids, and participant attribution, so solo and Ensemble seats refine the same chat-owned object without silent last-writer overwrites.
- **Editable topology in the dock.** The Three.js viewer renders the current topology and exposes Surface, Edges, Vertices, and Rig overlays with live geometry counts.
- **Permission parity across seats.** Ask and Plan remain per-call/request-only; Accept Edits, Full WS Access, and Full Access auto-allow Mesh work for all supported seats, including Pi's run-bound extension. Fresh v15 provider sessions receive direct topology tools; older frozen receipts keep their original catalogue.
- **Mesh scenes are dismissed, not deleted.** Closing a Mesh canvas dismisses the view and leaves the scene intact — it can be recalled from another thread in the same workspace — and a scene that fails to load shows the actual error instead of an empty panel.

### First-class Canvas Browser

- **Ask once, then watch it happen.** A request such as “search Google for Cambridge weather and open the BBC forecast” now opens the Canvas Browser in the active task's dock. Under Accept Edits and higher, ordinary navigation, clicks, and non-secret typing run without per-action approval cards; Ask and Plan remain attended per invocation.
- **A durable TaskWraith profile.** Cookies, sign-ins, and site storage now survive app restarts in one TaskWraith-owned browser profile. It stays isolated from Safari, Chrome, and provider credentials, while shared Electron-session routing preserves the existing SSRF, permission, download, and containment policy for every Canvas surface.
- **Human credential handoff.** Password, one-time-code, and credential-marked fields remain non-actuatable by agents. The Canvas stays open for the user to complete sign-in, and ordinary agent work can resume afterward without accessing a credential store.
- **Human-only reset.** The new profile menu can close browser tabs across all tasks and clear cookies, sign-ins, site data, and cache. It preserves Sketch, Mesh, Simulator, rendered HTML, image, and device canvases and is intentionally absent from the agent/MCP surface.
- **Calmer browser-first dock.** The default Canvas view is now a focused New tab surface with compact surface and privacy menus instead of a stack of setup options, while Browser, Sketch, Mesh, and Simulator remain one control away.

### Canvas charts and previews

- **Charts, drawn in the transcript and the dock.** A validated chart document format renders as SVG from a fenced ```chart block inline in any reply, at every permission tier and with no round-trip. Agents can also render one through `canvas_render_chart`, which Ask and Plan seats meet as an approval modal rather than a hard deny, and multiple charts host as tabs in the Canvas dock.
- **Agent previews land in the dock.** Canvas gains a presentation intent separate from embedding, so an agent preview or a running launch preview opens as a dock tab instead of being inlined, and composer-opened canvases follow the same path.
- **Agents can see the live browser.** The composed prompt carries the current Canvas Browser state, so an agent knows what page is open instead of navigating blind.

### Appearance

- **See a theme before you pick it.** Settings → Appearance and the first-launch sheet show live visual previews of each theme instead of a list of names.
- **One accent across the app.** A shared accent colour persists and drives the chat bubble and accent controls together, rather than being set in two places.
- **Activity accents come from the provider.** Tool-call and activity accents are derived from provider branding, and the user-defined tool-call accent control is retired. Collapsed System notices keep neutral chrome, and provider hue survives grouped system summaries.
- **A Light Monoline app icon.** A new app-icon variant ships, padded to the macOS icon grid so the Dock tile matches its neighbours.
- **A consistent popover material.** Popovers across the app share one glass material and typographic grammar; the branch/worktree popover matches composer width, and Workspace Stats keeps its glass sampling and portal geometry.
- **Diff previews in Settings.** Settings previews how diff stats and tool-call diff colours will render, including very large change counts.
- **A tidier installer window.** The macOS DMG honours its explicit Finder window bounds and tolerates a resize without bleeding.

### iOS companion

- **A home-screen widget.** A small and medium Glance widget shows running and recently finished runs with provider accents and diff colours, dimming with a "no contact" caption when the Mac has been quiet.
- **A workspace terminal from your phone, triple-gated.** A real interactive shell in a registered workspace's directory, reachable from the paired device only behind three independent gates: the workspace's remote write capability, the standard shell-command approval answered Mac-side and recorded in the ledger, and a per-device toggle with an explicit elevation acknowledgement.
- **A read-only approval ledger.** Settings → Approvals lists each visible workspace's approval decisions — identity, outcome, decision source, granted scope, and clocks — so you can see why something auto-denied while you were away. Request parameters and previews never cross the wire.
- **Safety & Capabilities.** A new inspector segment shows the permission tier, workflow mode, sandbox derivation, trusted-session state, and the full capability list in force — read-only by construction.
- **Blackboard participation.** The phone can vote in ensemble polls and post camera-roll images to the blackboard, not just watch.
- **Steer a live solo run.** A Steer chip appears during a live solo run, using the same per-provider delivery strategies as the desktop; a mid-run send no longer silently downgrades to boundary-only delivery.
- **Transcript parity closes.** Agent questions are attributed to the seat that asked, the full seat-change vocabulary projects, close-out Sub-threads render in desktop order, context-compaction cards survive Mac-side rewording, and People contributions and peer messages no longer collapse into a "System · N notices" fold.
- **Shared tasks survive the Channels migration.** The Home "Shared" section reads the active-channel set, so it no longer goes dark the moment the People-to-Channel migration commits.
- **Mission control completes.** Round rows carry per-provider terminal outcomes and a recent question-receipts section, closing the last Host families the phone decoded but never rendered.
- **Notifications without provider credentials.** Completion notifications can route through an optional project relay for users who have not configured their own push credentials, with signed, content-free triggers — engaged only when a gateway URL is configured.

### Performance

- **A calmer renderer.** Chat hydration reads are shared across surfaces, byte accounting is cached, transcript layout measurement is gated, historical seat animations rest, provider metadata warms at idle, and pane focus changes no longer re-render the rest of the window.
- **Less git and lock churn.** Git snapshot invalidation is isolated per pane and no longer feeds back on itself, work-lock projection polling is shared from cache, workspace-stats provenance refreshes only when asked, and late quota refreshes stop retrying forever.
- **Faster transcript updates.** Chat updates acknowledge before the frame merges and reuse their baseline metadata, so a busy transcript stays responsive under streaming.

### Review and usage polish

- **Richer close-out commit review.** Historical commit files and per-file change summaries now load into close-out views, with clearer loading-failure feedback and more room for change totals.
- **File changes stop burying the commits table.** A close-out's File changes card opens on the first ten rows with a "Show N more…" toggle; the header still counts and sums every change, so the totals describe the whole close-out.
- **Diff previews that hold still.** Hovering a changed file in Task Complete opens a sticky diff preview that survives the trip to it, with filename bubbles reconnected and a longer close delay.
- **Commits found from shell receipts.** A close-out detects commits made through shell tool calls, not only those it made directly, with a run-window fallback for single-provider extraction.
- **Readable usage summaries.** Compact usage and spend displays stay legible for larger currency values and provider lists.
- **Live token estimates keep moving.** The working-row telemetry no longer stalls mid-turn.
- **Dashboard swipe settles.** Cycling dashboard tabs releases its swipe transform instead of leaving the pane offset.

### Security and containment hardening

- **Tighter run isolation.** Run events are delivered only to the audiences entitled to them, each delegated dispatch is authorized at its final launch boundary, and steering IPC is restricted to the main-renderer channel.
- **Work claims recover honestly.** Stale workspace locks are recovered before they are projected, so an abandoned claim no longer blocks a live seat.

## 1.9.4 - 2026-08-08

### Work Project references

- **Discover → review → import.** Agents can `project_reference_list` and propose sources with optional claimed preview snippets; the Work Refs dock accepts drag/drop, paste, and GitHub connectors for human-owned catalogue adds.
- **Consentful extracts.** Explicit Extract… saves a readable URL/PDF/Office text copy into the Project; Use next can inject bounded extract bodies. Catalogue rows still grant no live access; revoke deletes the local extract (provider history may retain disclosed text).
- **Ensemble Use next.** Ensemble rounds can carry a Project reference selection; seats get catalogue disclosure, and non-BG seats may receive extract bodies. BG lanes stay catalogue-only.
- **Studio-lite keepables.** Briefing / FAQ / Decision log drafts from ready extracts save into the Project library as ordinary file references.
- **Citation chips.** Assistant `⟦pref:…⟧` tokens render as chips in markdown (open-to-viewer wiring optional).

### Host authority and companion parity

- **Host Arc capture and export.** The production Host path now exposes authenticated transport, durable command/receipt routing, and `.twmission` capture/export with redacted, fail-closed bundles.
- **Swift protocol parity.** TaskWraithKit gains the Host protocol's full family of frames and bounded decoders, keeping the companion aligned with the desktop Host contract.
- **Lifecycle and projection honesty.** Host supervision preserves prototype authority methods, reports offline/connecting health accurately, and keeps malformed or unavailable Host data out of projections.

### Skills, Hooks, and harness posture

- **Skills / Hooks Settings.** User- and workspace-scoped skill libraries and host shell hook configs are editable in Settings, with IPC + preload bridges (`skills:*` / `hooks:*`) over `SkillsStore` / `HooksStore`.
- **Host shell hooks.** Settings-authored SessionStart / PreToolUse / PostToolUse / Stop commands run through `HostShellHookRunner` (capped SessionStart stdout for prompt injection). Compose awaits SessionStart once per workspace into the same turn; Stop fires on run terminal. User-scoped hooks run by default; workspace `.taskwraith/hooks.json` stays off until Settings → Hooks → Trust workspace hooks (`trustWorkspaceHooks`). Optional Ask before hook commands (`askBeforeHookCommands`, default off) gates Pre/Post/Stop via shell-command approval; SessionStart ask-before currently deny-closes. Hook lifecycle events append durable run-events when a run id is known. Hook env is scrubbed; PreToolUse exceptions fail closed.
- **`skill_list` / `skill_read` MCP.** Progressive skill discovery: seats see a compact prompt catalog, then pull metadata or full bodies via read-only MCP tools (gateway v14 / auto-allowed reads).
- **Skill Patch Manager.** Approved Thread Introspection `skill_patch` proposals can apply into TaskWraith-owned skills (user/workspace) with rollback via the Settings apply path — still no MCP apply tool.
- **Provider harness posture.** Per-provider passthrough controls for native skill/hook harness surfaces (Claude / Cursor / Pi / Kimi) so TaskWraith-owned skills/hooks and provider-native ones can coexist without silent double-injection.

### Ensemble Continuous ownership

- **Continuous Boss ownership.** In Continuous mode, an acting Boss/Captain with remaining serial seats must make an explicit routing decision (`select_participants` / skip / summon, targeted yield, unique foreground `@mention`, or accepted fan-out) before ordinary writers advance; a quiet answer re-summons authority. Continuous pass 1 may select/skip; Turn-bound still preserves the full first pass.
- **Review wave Continuous continue.** A closing Review wave no longer Task-Completes a Continuous round while hops remain when the pass produced only skipped/empty lane output; the next pass returns to authority, and completed fan-out markers are cleared at each Continuous pass boundary so prior wave seats are not skipped as permanently handled.
- **Goal-terminal queue pre-emption.** When a goal completes, blocks, or pauses mid-round, remaining ordinary serial seats are skipped in Continuous and Turn-bound alike, with the skipped status persisted on the durable round projection.
- **Authority-directed Continuous auto-continue.** When `assign_work` was never used, Continuous continuation passes prefer directed seats (prior speakers, fan-out/yield-return targets) plus Boss/acting Captain instead of re-dispatching the full roster; an empty admit set fail-opens to the full roster.
- **User Fan-Out steer / retry.** Composer steer and participant Retry open or continue a User Fan-Out lane instead of rewriting the active round or spawning a fresh round.
- **Transcript / close-out polish.** Task Complete epic nesting, per-seat working rows, stream-reveal and paint fencing, iPad transcript/composer/fan-out fixes, ACP transient prompt retry, and history-deletion / reap performance.

### Simulator Canvas

- **Simulator Canvas dock.** Optional chat-owned iOS Simulator preview via Composer → Canvas → Open Simulator Canvas; `simctl` screenshots for the bezel; human tap/type/swipe and Home/Lock/Rotate via idb when a controller lease is held and idb is ready; agent HID tools (`simulator_tap` / `type` / `scroll` / `button` / `rotate`) under the `simulatorCanvas` policy; absolute orientations (`PORTRAIT` / `PORTRAIT_UPSIDE_DOWN` / `LANDSCAPE_LEFT` / `LANDSCAPE_RIGHT`); human lease release on dock close (see `ADVANCED_OPTIONAL_SETUP.md`).

## 1.9.3 - 2026-08-07

1.9.3 is a broad platform-integration and release-hardening cycle. The Host
authority path moves closer to production, Ensemble grows into a larger and
more resilient workspace, iOS catches up across the transcript and collaboration
surfaces, and the release floor gets more evidence around the bytes it ships.

### A governed Host path reaches the desktop and terminal

The desktop Host now has a production composition path with authenticated
projection, command and receipt routing, deferred approvals, provider admission,
and real-socket smoke coverage. The terminal surface follows the same authority
path for Host snapshots and mutations, while approval decisions bind to the
command that requested them instead of relying on loose UI state.

### Ensemble scales without losing the thread

- **50-seat rosters.** Ensemble capacity now reaches 50 participants across desktop, iOS, presets, bridge validation, agent schemas, and orchestration. The transcript's compact participant filter rail keeps that full roster to two 25-seat columns.
- **Fan-out remains legible.** Two-column lane cards, bounded result viewports, agent-built roster rows, working-seat navigation, and settled question/answer preservation keep a busy round readable while it is still moving.
- **Continuity survives change.** Mid-round steering and queue delivery now absorb late settlements without cancelling live work; seat controls, permissions, effort, and Fast carry across provider changes; and blackboard workflows recover cleanly across supported native tools.

### Ensemble save-path performance

- **Per-chat flush scheduler.** The 250 ms flush timer moved from per-run to per-chat (`EnsembleChatFlushScheduler`). All lanes' deltas for the same chat batch into one `saveChat`, removing the N× multiplier on fan-out.
- **`readAll()` off the save path.** `saveChat` now uses `readEntry(chatId)` (O(1) on warm cache). The whole-index `readAll()` is cached on mtime+size and only re-parsed when the file actually changes.
- **Lean ensemble in index entries.** Ensemble rows in `chat-list-index.jsonl` now carry a lean roster (~5.3 KB: participant identities + `activeRound`, no instructions/roundSummaries/blackboard) instead of the full ~89 KB blob. The store uses an explicit `__chatListProjection` flag to discriminate lean from legacy fat lines; fat lines compact once, then the trigger is silent. Post-compaction: ~5.3 KB per index entry (94% smaller than the ~89 KB legacy blob). A 200-entry index shrinks from ~17.4 MB to ~1.15 MB in one compaction pass.
- **Utility-process durable write (dark).** The write+fsync+rename+dir-fsync tail of a ~70–77 ms large-chat save (~40 ms, ~57%) can now move off the main thread into a dedicated long-lived utility process behind `TASKWRAITH_UTILITY_WRITE=1`. Serialize (~30 ms) stays on main by design — the queue serializes the record once on enqueue (the seam passes the record, not a pre-serialized string). The flag is **off by default** and there is no composition-root wiring yet (zero production `registerPersistenceWriteEnqueue` call sites), so this changes nothing in a real app run today. While enabled with a registered writer, uncontended barriers still write synchronously on main; a barrier for a chat that already has a queued job routes through the queue (ordering over sync durability) rather than overtaking it. Crash-fallback drains remain the queue's responsibility. The worker deliberately copies only half the existing-worker pattern — the fork/lifecycle but not the one-shot promise — because a fork per chat save would cost more than the fsync being removed. The queue owns its own FIFO fallback rather than handing "you fall back" to N callers, because N independent fallbacks race and an out-of-order whole-file write is permanent history loss.

### The Canvas is now a first-class browser

The Canvas web preview grew real browser chrome. Web canvases in the right dock
get a single-pane browser: back and forward with live history depth, reload
that flips to stop while a page loads, an editable address bar that accepts
`example.com` or `localhost:3000` as readily as a full URL, a secure-page
indicator, a loading shimmer, and one-click open in your default browser.
Links that ask for a new window navigate the pane in place — nothing escapes
the canvas. Every navigation still passes the same hardened policy the preview
always had: http(s) only, link-local and cloud-metadata addresses blocked,
private hosts only by allowlist, an isolated ephemeral session, and no
downloads or permission prompts.

Agents meet the same browser through one new verb, `canvas_navigate` — go to a
URL (auto-opening the Canvas Browser when none is open), back, forward, reload,
or stop — made for presentation walk-throughs, website previews, and live web
research, then reading the page with the existing snapshot tools. It is
governed by a new dedicated **Browser navigation** permission service: Default
Approval prompts and can be granted for a session or workspace, Read-Only
(Recon) and Plan now offer browsing as a per-invocation ask instead of a silent
dead end (grants never auto-allow it there), Trusted Session auto-allows, and
the global kill switch still wins everywhere. Clicking, typing, and script
evaluation are untouched — they keep their own stricter Canvas interaction and
signed-elevated eval gates. Navigations are audited with query-redacted URLs,
and your own address-bar driving is never metered against agent budgets.

### iOS and collaboration parity

iOS adds the task-complete epic stack for Participants, Commits, and File
changes, along with transcript parity for delegation, peer messages, pinned
message actions, feedback, deletion, participant filtering, and workspace
activity. Layout and follow-state repairs keep the transcript usable on iPad,
and the App Store submission-readiness package, refreshed app-icon set, and
third-party notices bring the mobile release path closer to ship-ready.

### Permissions, continuity, and release confidence

Active provider seats can re-mint stale workspace grants instead of silently
skipping work. Provider permission continuity, work-lock ownership, marker
lease decay, and cross-process identity checks now fail more honestly across
restarts and reused processes. Release gates add platform evidence, hosted
portability and Windows artifact recovery, while packaged notices and runtime
checks keep the published asset set auditable.

## 1.9.2 - 2026-07-31

1.9.1 opened a terminal hatch into the workshop; 1.9.2 gives every entrance the
same rulebook and puts live ownership on the workbench. Provider tools now meet
at one declared action map, edits carry durable file or hunk claims, and the
composer can explain who is working where instead of trusting a hand-written
sign that may have gone stale.

### One action language, without flattening the agents

TaskWraith now maps every advertised MCP tool and every supported native
provider action onto one canonical permission, audit, mutation, and lock
contract. Unknown or contradictory actions fail explicitly at that boundary
instead of falling through to an empty success or being guessed from a
human-facing title. Capability search and invocation, provider status,
workspace tools, and audit-only tools travel through the same dispatcher
contract too.

That common language does not pretend every provider works alike. MCP-backed,
native, sandboxed, and provider-contained seats keep their distinct execution
postures; the shared taxonomy makes those differences declared and testable
rather than scattered through string checks.

### The workbench shows who owns an edit

Write-capable operations now acquire durable workspace claims before execution.
Precise brokered edits can claim a file or a non-overlapping hunk; opaque and
native routes take a conservative checkout claim when they cannot prove a
narrower one. Canonical path and filesystem identity checks close symlink,
hard-link, case, and path-swap aliases, while a final commit fence rechecks the
exact target and content baseline immediately before the mutation.

The lock authority is shared across TaskWraith profiles for the current OS user,
survives restart through an fsynced log, and distinguishes a live process from a
reused PID by its birth identity. Work markers are now a derived projection of
held locks, renewed by the runtime and removed with the matching acquisition
rather than maintained as a second source of truth. The branch/worktree picker
shows active, orphaned, recovery-blocked, and recently recovered edits with
their owner, target, and age; secondary windows receive only their authorized,
redacted checkout view.

### A release floor that checks the bytes it ships

The packaged `tw` runtime is pinned to a checksummed Node distribution with its
license and provenance carried beside every target. Release gates now exercise
the real macOS, Windows x64 and Arm64, Linux AppImage and Debian payloads,
validate platform update feeds, scan unpacked resources for secrets, and emit
CycloneDX evidence for both the App and bundled runtime. One coordinated
publisher verifies the exact run-attempt artifacts, keeps the release in draft
until every platform passes, and writes the versioned checksum set only after
the complete asset roster is known.

The 1.9.1 follow-ups land here as well: the packaged-host TUI smoke waits for a
real window lifecycle and launches the inner macOS executable directly;
Windows prepares both bundled runtime architectures; repeated host-path fixture
mistakes have a mechanical CI guard; and the loaded-runner Kimi recovery cases
receive realistic time budgets. Managed Kimi OAuth configuration and Cursor's
provider-scoped runtime contract are parsed without turning either into an
unreviewed qualification.

### Remote and phone paths keep their footing

The iOS reconnect supervisor no longer tears down a healthy dial. Remote
provider model catalogues arrive reliably, configured AntiGravity seats are
admitted through their existing consent and credential wall, and workspace
provider grants can be edited without recreating the workspace.

This release deliberately does not open Channels or agent participation.
Channels P1 remains behind the two-real-Mac People transport proof; 1.9.2 records
the bounded main-owned, human-only contract and three-member test plan without
shipping a hidden Chat surface around that gate.

## 1.9.1 - 2026-07-29

1.9.0 connected the workshop's rooms; 1.9.1 lets the workshop answer from the
terminal. Its headline is `tw`: a terminal-native companion that watches and
steers the same TaskWraith-owned thread, making one task feel native in two
surfaces without splitting its authority. A modelling bench also brings 3D
scenes into the dock, and the Captain learns the fan-out move the Boss already
knew. Around them, questions settle instead of vanishing, meters read the real
dials, and the workshop refuses to trip over itself when something tries to
start it twice.

### The workshop answers the terminal

The composer now **cuts a service hatch** into the workspace itself. A new
Terminal toggle in the telemetry row opens a bottom-rising terminal panel
rooted in the selected workspace, using the platform's default shell and
honouring the same approval gate as the Trust Assistant terminal. General Chats
do not surface the toggle, and each Multiview pane keeps its own independent
shell so split-thread layouts never cross the streams.

### Your TaskWraith thread, live in the terminal

TaskWraith 1.9.1 ships `tw`, a **Developer Preview** terminal sidecar packaged
with the desktop App. From a terminal it connects to the running App over a
same-user local socket, browses existing solo and Ensemble threads, follows
live transcripts with their tool and thinking rows, sends prompts down the
same canonical action paths the App uses, and cancels a solo run or an
Ensemble round. Provider hues carry into the terminal — including Ollama and
Pi upstream brands — and the display degrades honestly through TrueColor,
NO_COLOR, and ASCII.

The testing story is deliberately concrete: keep TaskWraith running, launch
`tw`, choose an existing thread, watch tool calls and thinking traces move
through their compact viewports, send a prompt, and cancel a run when needed.
Try an Ensemble to see the live baton and upstream provider colours; restart
the App to watch the sidecar reconnect and pick the thread back up. Repository
testers can run `npm run tui` against TaskWraith Dev, while the packaged
launcher uses TaskWraith's bundled runtime, so trying the preview requires no
global Node installation.

This is **the same task in two native surfaces, with one authority** — not a
second TaskWraith. The App remains the required authority; thread, provider, model,
permission, and roster configuration stay there. When a run needs an approval
or an answer, the terminal makes that boundary explicit with **Open TaskWraith to answer** instead of imitating an authority surface. The preview concentrates
on the daily terminal loop — observe, prompt, steer, cancel, and reconnect —
while richer configuration and governed decisions remain in the App.

### A modelling bench joins the dock

Mesh Canvas gives a chat its own **3D scene surface**. Scenes are declarative
and chat-owned: an agent builds with primitives and transforms, imports
GLB/glTF/OBJ assets from the workspace, applies materials, and presents the
result in a dock viewer beside the thread — all through a governed MCP service
with its own permission ladder rather than a raw graphics door. Declared scene
packages let DCC exports travel as a manifest the importer can check, and the
scene tools wear a wireframe-cube glyph in the transcript so a scene edit
reads at a glance.

### The Captain fans out too

Fan-out is no longer the Boss's private move: a Captain seat can now dispatch
parallel lanes from inside a round. While a lane's seat is working, its card
shows a rim shimmer bound to the live working state — the same tell on desktop
and on the phone — so a busy panel reads truthfully without opening every
lane. Ensemble system status messages drop their box chrome and read as quiet
narration, status routing follows the seat that actually holds authority, and
the tool surface a seat advertises now matches what it can actually call.

### Questions settle instead of vanishing

An answered agent question used to disappear with its card. It now stays in
the transcript as a **settled card** carrying the question and the chosen
answer, on the Mac and on the phone, so a decision made mid-run stays legible
after the run moves on.

### Meters read the real dials

The Mistral quota meter now grounds itself in the console's own allowance
figures instead of inferring spend from prices, with an opt-in Admin API lane
for Enterprise workspaces. Kimi seats coordinate OAuth refresh through one
authority so parallel seats stop racing the token file. And MCP tool schemas
that legitimately name a property `description` now survive schema compaction
unchanged.

Context meters read one coherent snapshot of the latest invocation rather than
cumulative billing totals, so cache, reasoning, tool-use, and visible-output
tokens from different calls are no longer mixed into a single misleading
figure. Expand a meter row for the token and transcript/tool breakdown behind
it; Ensemble and Multiview follow the focused seat and keep their state across
a compaction.

### Small tells around the workshop

The sidebar shows git status icons on the active row's branch identity, and
the run-complete card retitles itself with the actual outcome instead of a
generic label. The composer gains an above-row minimizer while keeping the
primary workspace row visible. Upstream hue parity lands across the
transcript, composer, Ensemble chrome, and context surfaces — and on iOS
remote rows and pickers — so a Pi or Ollama seat wears its upstream's colour
everywhere it appears. Ensemble rosters now support up to **30 participants**;
at full size, the composer remains in balanced five-seat rows and the transcript
filter rail expands to a third column.

### The workshop refuses to trip over itself

If something points TaskWraith at its own executable as a provider, the
launch now refuses cleanly with a legible error instead of crash-looping. And
a pre-commit backstop now enforces the concurrent-work claims that previously
bound only the agents polite enough to read them.

Where that self-launch is actually wanted, there is now a narrow lane for it:
a packaged build can start one isolated QA instance of itself after a human
approves, with global Gemini and Cursor MCP registrations staying
instance-neutral so each managed child gets only its own route. Watching and
driving that window are separate consents, the native path is
accessibility-only and lease-bound, it refuses secrets, and every click is
confirmed. It is a QA lane for TaskWraith's own window — not general desktop
control, and not a sandbox for whatever is being tested.

A failed tool call that looks like a permission boundary can now ask to retry
that one exact invocation, rather than requiring a session or workspace grant
to be minted for it. Route, workspace, network, external-path,
provider-specific, liveness, and dedicated-approval checks are all re-run on
the retry, older immutable profiles are untouched, and review stays on the
desktop when a paired phone cannot show the whole request.

## 1.9.0 - 2026-07-27

If 1.8.9 gave every agent **room to work**, 1.9.0 connects those rooms into a
workshop with a front door. Parallel lanes can return work you choose to keep,
top-level threads can leave one another durable notes, and human collaborators
can enter a host-reviewed People space without becoming agent authority. The
dock holds the documents, canvases, mail, and calendar context around the code;
Pi opens a broad BYOK model bench; and Mistral Vibe adds a plan-backed door. The
same local authority still decides what each seat may touch—or which colours it
may change—while product observation remains a clear, optional choice.

### Branches come back as candidates

Write-capable fan-out lanes can now ask for an **isolated worktree** instead of
sharing the checkout. Each lane forks from the committed workspace boundary,
returns a durable candidate, and appears in a Compare dock where its patch can
be inspected and promoted deliberately. The composer exposes that choice as an
Isolate toggle, while `ensemble_await` and `ensemble_lane_result` give agent-run
workflows a real join-and-read step rather than making a synthesizer scrape the
panel transcript.

Git work is easier to follow before and after the fan-out. Main owns a
per-thread workflow marker, the sidebar groups marked threads under Git with
their true repository name, and worktree patches have explicit capture/apply
contracts. Read-only postures can inspect `git status`, `git diff`, and
`git log` without an approval card, so review lanes can gather evidence without
borrowing mutation authority.

### A panel stays a panel

Turning a normal thread into an Ensemble now creates at least two seats, so the
extra orchestration chrome always opens onto an actual panel. If a two-seat
panel loses one participant through the ordinary composer controls, the thread
returns to a solo chat on the remaining seat instead of persisting a one-agent
Ensemble. Explicit agent-authored or saved-preset one-seat rosters remain
untouched: TaskWraith does not rewrite a roster that was deliberately stated.

### Threads can knock on another door

Top-level threads gain **peer messages**: a durable, permission-gated inbox for
passing a note to another task without pretending the two provider sessions
share context. A message enters the target's next turn exactly once, visibly
labelled as untrusted relayed content; an optional wake remains a separate,
more privileged choice. Exact ids and unambiguous titles resolve in main, the
startup sweep catches queued delivery, and user- plus agent-originated sends
converge on the same authority.

The Peers dock makes that path visible on desktop, and the paired iPhone/iPad
companion can read the inbox, send a reply, and show the same pending indicator.
Sub-thread return still flows child to parent; peer messaging is the deliberate
sideways path between independent top-level tasks.

### People can enter without becoming an agent

Human collaboration now calls itself **People** instead of Shares and makes the
host boundary easier to read. Invite-issued, offline, and live states are
distinct; contribution-rule presets say what a collaborator may request;
participants can be removed individually; and an expandable activity log
explains admission, disconnect, duplicate/rejected contributions, and draft
insertion instead of making a dropped comment look like it vanished. Even the
strongest preset only prepares a host draft—the user still decides whether to
send it to an agent.

Unpackaged builds also gain a same-Mac rehearsal lane: separately named
instances receive separate app data, single-instance locks, identities, and
relay and Tailscale Serve ports. An explicit LAN-only or loopback invite appears
only after the corresponding remote-reachability guard refuses that invite, so
the rehearsal does not weaken the packaged remote boundary. Side-by-side boot,
data isolation, and port separation have been exercised; the collaboration
handshake and unrelated-network two-Mac flow have not, so this remains a test
path rather than a production-connectivity claim.

### The dock becomes a desk

A new **Office dock** brings focused editors for Word documents, spreadsheets,
slide decks, calendars, and mail drafts into the workspace. TaskWraith can
round-trip DOCX, XLSX, PPTX, and ICS through bounded local codecs, preserve
deck speaker notes and document images, import dropped files, and open or reveal
grant-covered documents outside the workspace without turning a reference into
silent access.

An optional Outlook connector uses Microsoft's device-code sign-in to read
mail and calendar context, save email drafts, and create personal time blocks.
It deliberately has no send-mail permission, refuses invite-producing attendee
creation, bounds Graph responses, and treats message/event text as untrusted
third-party content. Canvas work also joins the right dock with sketch embeds
and chat-scoped list/close controls, so visual and document context can stay
beside the thread that owns it.

Agent-driven Canvas actions now fail closed when a target or human-input
snapshot is stale, serialize per surface, and stand down while a human is driving.
Credential fields remain human-only, in-progress sketch strokes survive agent
updates, and the audit receipt is persisted before a liveness check can fail.
Canvas drivers remain bound to their isolated surfaces and must never target
TaskWraith's own consent chrome; pausing for recent human input is courtesy,
not a substitute for that structural boundary.

### Canvas consent follows the surface

Permission to let an agent interact with a preview now applies **only to the
surface you approved**, not to every preview opened afterwards in the same run
— an agent can enumerate a chat's canvases, so an unscoped grant reached
windows you never saw a prompt for. Because a workspace-wide "interact with any
preview, in any chat, until revoked" grant is not a scope anyone can
meaningfully consent to, it can no longer authorize an interaction; a broader
grant persisted by an older build is inert rather than honoured.

Relatedly, and worth stating plainly: when an agent asked to type into a field,
the approval record kept the text it was about to type, and that record reached
TaskWraith's durable history — even though the tool contract told agents the
typed value was never recorded. New runs no longer store it. **Existing history
is not rewritten**, so if a previously typed value was sensitive, clear that
chat's history.

### Pi opens the model bench

**Pi** joins as a first-class coding-agent seat with isolated runtime homes and
bring-your-own-key access to DeepSeek, Z.ai/GLM, Qwen, MiniMax, Mistral, Groq,
and Cerebras models. Each upstream has its own key boundary, model names,
pricing row, spend attribution, and brand hue; pickers show only configured
upstreams, transcript attribution keeps the actual upstream's hue, and desktop
plus iOS carry the same provider/model map. The New Additions card now leads
with that upstream lineup.

AntiGravity becomes steadier at the same time: conversations resume, successful
model discovery is cached, unservable catalogue rows are filtered, Gemini 3.x
thought signatures survive tool replay, and schema unions stay real unions.
Denied services remain denied, cache reads are disclosed, and throttling is
distinguished from a genuinely empty allowance.

### Mistral gets its own door

**Mistral Vibe** joins as a first-class ACP seat for the user's Mistral plan,
separate from Pi's metered `mistral/*` API-key upstream. Devstral Small is the
fast, frugal default beside Mistral Medium 3.5; both carry their 262K context
map onto iOS, and a clearly heuristic plan-burn meter gives the otherwise
unmetered subscription a cautious early warning.

The distinction is authority, not just branding. Read-only and write-capable
seats select Vibe's gated `plan` and `default` session modes over ACP; its
auto-approve modes are unreachable, and inherited Mistral API credentials are
scrubbed so a plan-backed run cannot silently cross into Pi's pay-as-you-go
bill. Fresh sessions receive explicit host-composed context instead of
pretending provider history was retained. Provably read-only shell commands
remain useful in Plan, while short Vibe throttles surface as retryable warnings
instead of masquerading as a subscription quota wall.

The composer model picker and iOS first-launch sheet now carry that same
Mistral roster, and New Additions no longer promises an image-input capability
the seat does not expose. An opt-in live exercise against `vibe-acp 2.22.0`
also proves the normal lane can select Plan plus Devstral Small, use plan
credentials without inheriting an API key, return an answer, and close cleanly.
That source exercise is evidence for the ordinary ACP lane, not a substitute
for the scheduled-seat release seal.

### The workshop can wear your colours

Agents on write-capable seats can read and set a small allowlist of typed
**theme tokens** through `theme_tokens_get` and `theme_tokens_set`. This is a
data channel, not arbitrary CSS: selectors, rules, URLs, calculations, provider
identity colours, focus rings, and approval-card geometry stay outside the
writable set, with validation repeated when the renderer applies persisted
values. Successful writes are pushed narrowly to every open window and applied
through the same validated appearance path, so the change appears without a
reload. Read-only review seats can inspect the palette but cannot restyle it.

Two properties of the appearance channel are deliberately not negotiable. A
restyle always asks: `theme_tokens_set` prompts on every call, and no standing
grant, trusted session, or session-wide auto-approve can quiet it — previously
a single "allow for this session" on any unrelated tool silenced every later
restyle. And the approval card's own controls no longer take their spacing
from values an agent can write, so a restyle cannot crowd Accept and Reject
together and turn a near-miss click into a grant.

### Every provider leaves a clearer receipt

Run management now measures lifecycle assurance across all ten stable provider
identities without turning maturity into provider admission. Immutable launch
plans, per-run homes, exact transport close/kill joins, cancellation
settlement, launch evidence, signed posture validation, and honest capability
reports land provider by provider. Missing assurance produces a receipt or
warning and the safest compatible mode; it does not silently hide a seat the
user chose. An ensemble seat that cannot start now carries the reason with it —
a missing sign-in reads as a missing sign-in instead of “dispatch failed” — while
a seat stopped by cancellation stays quiet rather than blaming its provider.

The production adapter registry is checked against that full roster before a
new identity can become a mysterious startup crash. Its test follows the
actual registration graph, and a mismatch now names both the missing adapter
and the construction site that needs repair. Provider selection is exhaustive
at compile time too: an unhandled identity fails type-checking instead of
silently borrowing retired Gemini behavior, while the Settings usage and rate
tables include the newest seats rather than dropping them from the end.

That same discipline reaches smaller authority edges: peer-thread wakes,
fan-out candidates, provider capability projection, grant expiry, and review
or compaction runs all re-check the scope they are about to use. `canvas_eval`
is available as an approval-visible instrument in Plan rather than disappearing
behind a silent deny.

### The phone keeps the same map

iOS gains the full-colour Ensemble identity, anchored participant editors,
Pi's provider/model branding, Mistral Vibe's context map, and a compact
single-row Ensemble composer that adapts to landscape and short viewports.
Above-composer pills stay reachable while typing; fan-out lane results and
provider-run failures get native cards; the workspace/branch pill opens a Git
surface for branch, checkout, and PR-watch actions; and the Peers inspector
carries cross-thread messages. Pairing reconnects no longer flap the app back
to the setup screen.

An in-flight run can now stay visible as a **Live Activity** on the Lock Screen
and Dynamic Island. Solo, diff, attention, and Ensemble layouts are compiled
into the companion, with a master switch and layout picker on the Mac; the
iPhone's system setting still has the final say. A connected phone updates its
own card, while a Mac with APNs configured can keep it current after the relay
drops and, after a grace period, raise one for a run that began while the app
was closed. Stale and terminal states end honestly rather than leaving a timer
running, and the delayed start stands down if the phone already created the
card.

That card is a deliberate exception to the companion's ordinary encrypted task
projection: ActivityKit must decode its push state, so it cannot be
end-to-end encrypted. The payload is therefore a strict allowlist of coarse
phase, start time, file/add/delete counts, provider product names, bounded
Ensemble seat states, palette/layout, and an opaque per-activity reference. It
contains no prompt, output, title, path, repository/workspace name, or run/chat
identifier. No privacy-sensitive value—including user-authored task/workspace
content or an account/workspace-linkable identifier—may ever be seeded into
that state; adding one requires a fresh privacy and security review. Live
Activity tokens remain memory-only on the Mac.

Foreground and closed-app completion banners now use the same renderer and a
closed, versioned preset contract, so one run no longer gains different wording
or symbols depending on whether the companion happened to be open. The default
remains byte-for-byte compatible, and a Settings preview lets the user choose
the wording safely. APNs delivery also respects each device's sandbox or
production environment and prunes a token only when Apple says it is actually
unregistered—not merely because it was sent to the wrong gateway.

Across both apps, provider rows use cleaner labels, pickers stop calling an
empty model list “loading,” compact tool foldouts retain their diff accents,
and Codex authentication reports revoked credentials honestly and upgrades
that installed runtime instead of a different copy. Codex also stops looking
broken to anyone signed in elsewhere: TaskWraith keeps its own Codex home, so a
terminal `codex login` authenticates `~/.codex` and leaves this one untouched,
and the sign-in notice now says exactly that — the home it uses, the one it does
not, and the in-app route that works.

For anyone who would rather not sign in twice, **Settings → Providers → Codex →
“Use my existing Codex sign-in”** borrows the `~/.codex` credential instead.
It is off by default and asks plainly, because it trades containment for a
working seat: TaskWraith then reads and writes a file it otherwise never
touches. Borrowed, not copied — ChatGPT rotates its refresh token on use, so
two homes holding one token revoke each other. TaskWraith takes a lease for the
lifetime of the Codex process, commits any rotation straight back to `~/.codex`,
refuses a writeback that would move the credential backwards, and hands the
lease back on exit, removing the borrowed credential and nothing else. A second
TaskWraith window, or a machine with nothing to borrow, quietly runs the way it
always did rather than failing a launch that would otherwise have worked.

Provider identity gets the same cleanup. Official Pi and Mistral marks now
replace approximated brand glyphs on desktop and iOS, and the invented
mnemonic provider-glyph set is removed from external identity surfaces.
Neutral pool, sidebar, notice, and collaborator contexts use honest monograms
or product-owned symbols when no approved first-party mark belongs there.

### Product observation says exactly what it counts

TaskWraith now has a public privacy notice and a visible, user-disableable
activity-reporting control under **Settings → Safety & Privacy**. A clear
first-launch choice now keeps first-party observation off until the user
affirmatively selects **Share minimal activity**; **Don't share** is equally
prominent and neither choice removes a feature. When enabled, it sends at most
one no-ID check-in per UTC day: schema, event, day, app version,
operating-system family, processor family, and release channel. Both controls
show that complete contract in the app. Prompts, workspaces, provider choices,
usage, and stable installation identifiers are outside it; builds without an
endpoint send nothing.

The same setting can now power an approximate **apps online now** gauge without
creating a session history. Each running app renews a random, process-only
lease; the receiver holds it in RAM for 150 seconds, returns only the aggregate
unexpired count, and never writes lease values, renewals, start/end times, or
durations to its analytics database. Switching the setting off stops renewals
and retracts the lease when reachable; a crashed or disconnected app simply
ages out.

That boundary also changes how adoption is described. GitHub release requests,
update-manifest checks, repository traffic, App Store aggregates, and optional
desktop activity check-ins are separate measures with separate caveats—none is
silently promoted into a unique-user count. They are used only to understand
adoption, prioritise supported platforms, and verify release/update health,
never for advertising or individual profiling.

### The workshop closes without loose ends

A timed-out history deletion now stays honest about what is still happening.
TaskWraith returns control without pretending a slow sink was cancelled, keeps
the exact scope fenced until that continuation settles, and refuses a surprise
late erase. Once the late work is fully reconciled, every hold is released
exactly once and the durable intent remains available for a clean retry in the
same process.

GitHub pull-request links now pass through the same allowlisted shell-opening
policy as every other external link. The transitive HTTP adapter used by the
provider tool bridge is pinned to its patched line too, with registry
signatures, an end-to-end MCP transport exercise, and a zero-finding production
dependency audit behind it.

New doctrine-integrity and formatting-ratchet gates keep future agent work from
turning documentation or unrelated source into collateral churn.

## 1.8.9 - 2026-07-24

If 1.8.8 was about who can sit at the table, 1.8.9 is about giving everyone at
that table **room to work — and giving you permission to look away**. Agents
get their own isolated checkouts, your merged work gets a watcher that taps you
on the shoulder only when something actually changes, and the panel wastes
fewer turns figuring out how to collaborate.

### A room of their own

Runs that need one can now claim an **isolated worktree before dispatch**:
per-thread bindings are allocated during preflight, persisted asynchronously,
and reused on later turns, so parallel threads stop editing the same checkout
out from under each other. Diff Studio follows the allocated worktree — review
shows the tree the agent actually edited, not the base checkout. The same
instinct runs deeper: Codex's runtime home is now seat-local instead of
colliding with unrelated host state, and main-owned chat fields (worktree
bindings included) survive stale renderer saves instead of being overwritten
by an older snapshot.

### Someone keeps watch

The GitHub popover gains **Watch this PR** — a per-chat opt-in that keeps
polling after the agent's work lands. Polling is main-owned and skeptical: it
revalidates the PR number and current head before posting a status change,
deduplicates repeated CI states, and surfaces GitHub CLI authentication or
missing-PR failures instead of silently dropping them. You close the laptop;
TaskWraith watches the checks.

### AntiGravity takes a full seat

Last release AntiGravity joined the roster; this release it becomes a
**first-class Ensemble participant** — lane-aware reachability, isolated seat
prompting, serial and fan-out routing, compaction, usage telemetry, and the
ordinary participant affordances, where it was previously skipped silently
before dispatch. Tool Grants close the same gap: Cursor and AntiGravity now
expose the identical workspace-grant controls their broker routes actually
honor, and AntiGravity's ensemble chips wear their proper green.

### Rounds that get to the point

Every seat now receives a **concrete statement of what its posture permits**,
so nobody spends a turn asking. Boss guidance favors one explicit-target
fan-out for independent assignments, keeps assignment status current, and
closes completed goals without confirmation laps. Audited chat-local
`ensemble_send` participation stops presenting itself as a scary generic
mutation approval, user-directed background lanes run under the seat's own
posture, and stage badges read as stage — not status. The separate Work
Session mode retires in favor of the primitives that outgrew it: Turn and
Continuous rounds, stage roles, and explicit fan-out. And for the human in the
loop, the Blackboard learns **rich polls** with a larger board quota — put a
question to the panel and count the votes.

### New minds on the roster

**Claude Opus 5** is selectable across desktop and iOS — a single
`claude-opus-5` row carrying its default 1M context, the full reasoning ladder
through Ultracode, optional Fast mode, and rate metadata. The New Additions
card now leads with Opus 5 beside the current Gemini 3.6 Flash, 3.5 Flash, and
3.5 Flash-Lite lineup, byte-identical on desktop and iOS. The ChatGPT composer
shell graduates to quick settings.

### Calm to read, quick to follow

Settled transcript activity now **folds instead of jumping**: super-groups and
one-line summaries animate their transitions on desktop and iOS, hidden member
rows leave layout entirely, auto-follow survives participant boundaries, and
the jump-to-latest pill counts real messages. Approval requests float above
the composer instead of being clipped inside it, the ChatGPT shell drops the
unrelated running-state aura frame, and iOS converges roster editing, both
add-participant paths, and side-chat creation on the combined provider/model
picker. Under the hood, external usage history is time-bucketed before
aggregation — ending a launch stall — and intermediate APNs task notifications
are culled so your phone hears about state changes that matter.

## 1.8.8 - 2026-07-24

### Added

- **AntiGravity joins the provider roster (opt-in).** Bring your own Gemini
  API key and run Gemini models as a first-class provider: isolated per-turn
  execution, authenticated model discovery with product names, a prompt-cache
  setting, and an estimated-spend meter with a soft monthly budget in Model
  Usage. The plain API-key lane behaves like every other bring-your-own-key
  provider; the separate AntiGravity CLI integration stays behind its own
  informed-consent card with per-lane consent and honest dormant/rollback
  semantics.
- **A ChatGPT composer shell.** A new shell style that pairs the Codex
  above-row with a flat capsule body, with satellite actions, a tucked-tab
  above-row, and a wider model control — on desktop and the iPhone/iPad
  companion alike.
- **Live token telemetry while providers work.** Grok, Cursor, and Kimi now
  stream estimated working telemetry — text, thinking, and tool output — from
  one shared token-estimate authority. The working indicator and composer
  tally mark estimates and prefer live provider totals for context tracking,
  and the iPhone/iPad companion mirrors the same usage surfaces.
- **Boss full-roster fan-out.** An Ensemble Boss can fan work out to the
  entire roster in one action, with each participant running under its own
  permission posture; the panel now also shows participant turn order.
- **Transcript super-groups.** Adjacent one-line activity summaries condense
  into compact super-groups on desktop and iOS, collapsed summaries render as
  body text with tool-family icons, and every message gains a message-only
  copy action.
- **Blackboard housekeeping.** A confirmed full-board wipe, a larger post
  field, and section-highlighted cards.

### Changed

- **Read-only plans can run `git status`.** Tool grants respond immediately,
  and the grants picker is wider and easier to scan.
- **The sidebar organizes work more predictably.** Workspace ensembles are
  dual-listed under their workspace, unstarted draft chats stay hidden with
  one reusable draft per workspace, and Active Runs rows show the chat name.
- **The provider picker shows only connected providers.** Live providers are
  always offered; only AntiGravity is gated on its own discovery.
- **Usage plan labels read cleanly.** Sidebar plan labels are simpler, and
  Kimi's subscription tiers are shown by name.

### Fixed

- **Closing the window no longer ends active runs.** Runs keep executing after
  the window closes and are there when you come back.
- **Startup does less before first paint.** Project-reference reconciliation
  is deferred, roster discovery prewarms after paint, and ensemble provider
  discovery is bounded.
- **Ensemble routing and lifecycle are more dependable.** Explicit foreground
  yields are honored, picker routing stays out of composer text, no-op and
  duplicate seat changes are no longer announced, remaining participant
  choices are filtered, and Cursor runs are bounded against yield/transport
  zombies and missing terminal events, with concurrent Cursor MCP broker
  routes isolated. Codex tolerates structured app-server errors.
- **Transcript reading stays calm.** Short thought durations are included,
  mixed file-change lists keep a stable attribution column, the sky stays
  behind message text, the attachment-access modal respects read-only posture,
  and the advisory chip, hover seed highlight, and per-message action pill no
  longer add noise. Long approval choices wrap in the mini approvals popover.
- **Permission grants are enforced more precisely.** Trusted external writes
  are honored, effective grant scope is clearer, and unsupported provider
  grants are rejected.

## 1.8.7 - 2026-07-22

### Added

- **Blackboard posts can land in their intended section.** The Composer's
  Blackboard popover now lets you choose Decisions, Facts, Risks, Do Not
  Repeat, or Notes before posting; Notes remains the default.
- **Settled transcript activity folds into readable one-line summaries.**
  Consecutive work activity and plain system notices collapse after completion,
  and expand on demand for the full detail. The iOS companion now carries the
  same compact treatment.
- **The welcome usage heatmap can build a full 90-day view without freezing the
  app.** External history scans run in a utility process and promote completed
  scans into the welcome experience.

### Fixed

- **Provider quota refreshes time out instead of blocking the desktop.** Every
  supported external usage endpoint now has a bounded 15-second request window.
- **Ensemble routing is more deterministic.** Seed-id aliases no longer leak
  into roster hints, duplicate session events coalesce, and explicit yield
  targets either resolve correctly or report a typed failure.
- **File changes display official provider marks, and multi-pane Goal buttons
  preserve the focused popover anchor.**
- **Blackboard post handling fails closed with scope-aware eviction and clearer
  missing-key diagnostics.**

## 1.8.6 - 2026-07-22

### Added

- **Path-B Cursor is selectable again after the 1.8.5 product path.** Managed
  Cursor stays on contained native-sandbox argv (read-only vs write by seat),
  First Launch and Settings restore CLI login, and sidebar Model Usage meters
  report Cursor quota again. Product, safety, how-to, and AGENTS docs match the
  live Path-B story rather than the interim fail-closed posture.
- **iOS companion parity advances across transcript, tools, and Diff Studio.**
  Structured `@mentions` and fenced code chrome land in the transcript; message
  actions and context-compaction cards are available; brand logos densify the
  provider/model picker and home list; an unfocused tools pill covers Ensemble,
  Goal, Plan, and Blackboard with glyphs; Diff Studio expands Codex-style file
  cards with inline hunks on liquid glass; Copy Transcript matches peer toolbar
  pill chrome; and the bridge gains a `blackboardPost` action for paired
  clients.

### Fixed

- **Packaged macOS builds no longer crash when Electron reads hardened fuses.**
  The final app bundle restores a valid ad-hoc signature after fuse hardening,
  and package smoke tests now verify the Electron framework signature before
  launch.
- **Composer queue and Steer are classic again.** Follow-up messages while a
  chat is busy go back through the durable RunQueue and `QueuedMessagesAboveRow`
  (Edit / Delete / Steer), instead of being redirected onto the Execution Stack
  strip above the composer. Execution Graph / Stack / Map remain Work-tab and
  map tooling — they no longer own day-to-day message queueing.
- **Queued messages sit shell-native, not double-wrapped.** The gray nested
  capsule around each queue item is gone — items are flat satellites inside the
  Composer-Shell above-row. Codex queue rows tuck like Grok above-rows (still
  not the detached Primary/Secondary workspace lead pills). Gemini (and
  matching Kimi/Modular) queue chrome uses the same provider blue/shell border
  as other above-rows in that hierarchy.
- **Busy sends never force the Execution Stack gate.**
  `shouldAppendBusySendToExecutionStack` stays hard-off so ordinary above-row
  busy follow-ups cannot rewire into Stack/Map without an explicit future opt-in.
- **Overlong Execution Stack titles truncate on busy-queue append** so the Stack
  strip stays readable when a long prompt is attached as a queue title.
- **Workspace Write no longer demands a second standing workspace grant** for
  ordinary shell/file/media services already covered by the signed run posture.
  Global deny, path containment, external-path force-prompt, elevated services,
  and Full Access sandbox-drop requirements stay intact.
- **Workspace tool grants survive settings sanitization and path matching.**
  Grants persist through the main sanitizer and compare with resolved paths, so
  a granted workspace root is not dropped or missed after normalize/resolve.
- **Recents stop leapfrogging on stream write recency.** The Recents list ranks
  by the last genuine user message (else `createdAt`) instead of live
  `updatedAt`, so concurrent active threads no longer race for the top slot
  while real user compose still promotes a thread.
- **Usage and quota fetches no longer freeze the desktop.** Cold-launch provider
  quota work and 90-day external heatmap loads stay non-blocking so the app
  remains responsive while meters catch up.
- **Orphaned `chat.runs` reconcile so iOS drops stale Active cards.** Desktop
  main reaps run records that no longer have a live owner; the companion stops
  showing Active for work that already finished.
- **iOS liquid-glass sheets no longer fall back to an opaque gray plate.**
  Presentation chrome prefers clear glass over poorly sampling regular glass,
  host clearing leaves visual-effect layers intact, and Form/Navigation hosts
  (Diff Studio, Tools, Schedule, provider picker, Settings including App Icon)
  stay transparent so the sheet glass shows through. The Claude-style phone
  composer chrome stays compact.

### Changed

- **Docs realign to always-enabled Kimi admission and live Path-B Cursor.**
  The 1.8.5 note claiming packaged builds still reject Kimi is corrected in
  place (admission is structural and always-enabled; unreviewed runs are
  labelled `unattested-development`), and product, QA, safety, and how-to notes
  describe Cursor as a contained `--sandbox enabled`, non-MCP managed seat with
  honest partial-backstop residuals. Sealed scheduled Kimi/Cursor execution
  remains genuinely unavailable and stays documented as such.

## 1.8.5 - 2026-07-20

### Added

- **Kimi ACP sessions can resume as durable, isolated seats.** Native ACP
  continuity now survives TaskWraith run boundaries, with seat checkpoints,
  resumable provider sessions, and bounded prompt compaction for longer-lived
  work.
- **Kimi K3 exposes selectable thinking and plan-aware context.** K3 offers
  Low, High, and Max reasoning controls, while the usable context limit follows
  the detected Moonshot plan from 256K through as much as 1M rather than
  advertising one fixed window to every account.
- **Needs your input surfaces pending agent questions.** A global banner and
  Sidebar/Approvals attention markers call out chats that are waiting on a
  user answer, and the unfocused desktop window can bounce or flash so a
  parked question is harder to miss.
- **Node Graphs show project thread relationships.** A Work-scoped sidebar
  section and thread-graph pane project user-drawn dependency edges between
  chats, with SVG connectors for the active project map.
- **Execution Graph, Stack, and Map inspect main-owned run structure.** Main
  owns stack runtime, permission ceilings, terminal joins, and dispatch wiring
  so repository diagnostics and attention stacks stay coherent across
  multi-step work.
- **PDF text extraction and Apple Vision OCR are brokered tools.** Bundled
  `pdfjs-dist` text-layer extraction plus generalized Vision OCR let agents
  read PDF text and image contents through TaskWraith-hosted tools rather than
  opaque provider-side parsing.
- **Projects have a guarded reference library.** A selected project now exposes
  a References section for cataloguing relevant files, folders, and links. Each
  row can be excluded from or restored to the library, removed, and—when it is
  a file or folder—checked for last-known availability. The main-owned Projects
  registry persists the metadata through main-renderer-only IPC and the
  renderer facade. Its file/folder picker remains deliberately separate from
  access-grant pickers, verification performs one main-side existence check
  without reading content, and URL verification is rejected rather than
  fetching the network. A reference grants no file or network access and is
  never indexed or injected into agent context.
- **Sub-thread status ticker and Ensemble mailbox delivery.** Parent chats show
  a live sub-thread status ticker, and Ensemble parents can drain a durable
  sub-thread mailbox into the idle authority seat once so returned worker
  results reach Boss/Captain context without a manual paste.
- **Host-rerun continuation keeps Codex work on a fresh run identity.** After a
  host rerun, TaskWraith mints an independent continuation run that resumes the
  existing provider session instead of double-joining history on the approval
  run or spawning a virgin seat.
- **The host sky follows local conditions.** Weather, solar and lunar state,
  and the starfield can now shape the optional sky effects. When those effects
  are enabled, TaskWraith resolves the host's approximate location through
  `ipapi.co` with `ipwho.is` as fallback, rounds coordinates to 0.1 degrees
  (about 11 km) before requesting Open-Meteo data, and stores the result in the
  local `host-weather-cache.json`. No workspace or task content is sent as part
  of that lookup.

### Changed

- **Cursor runs again under Path-B contained native sandbox (+ write).**
  Managed Cursor is always-enabled (no brittle per-build fingerprint gate) and
  re-admitted through the shared CLI transport. Production argv always comes
  from the contained builders that hard-pin `--sandbox enabled`, with separate
  read-only and write-capable argv shapes routed by seat permission—never a
  bare uncontained `cursor-agent` spawn, never sandbox-disabled / force /
  yolo / resume-token argv from the production entry.
- **Fresh Ensemble panels start small and role-shaped.** New Ensemble chats now
  seed at most four active seats (Boss, Captain, Specialist, and an independent
  Outsider), while new saved roster presets begin with the first three roles
  and room for at most five. The twenty-seat limit remains a capacity ceiling
  rather than the default panel size.
- **Primary navigation is organized as Chat, Code, and Work.** The surface
  split makes conversation, workspace activity, and projects/workflows easier
  to distinguish. Switching or choosing a workspace from a pristine draft now
  preserves its selected provider, model, reasoning, permission posture, and
  unsent composer text.
- **Provider brand marks appear on the transcript filter rail.** Official
  provider logos replace ad-hoc colour-only chips so multi-provider transcripts
  are easier to scan.
- **Solo tool grants stay editable while a run is live.** Permission grants for
  solo seats can be adjusted during an active turn without waiting for the run
  to finish.
- **Projects now use a main-backed optimistic registry.** Shared pure registry
  operations, a main-owned `projects.json`, snapshot/apply/import IPC, change
  broadcasts, one-shot legacy import, and explicit main-renderer channel
  classification establish the durable boundary. The renderer store now uses
  that boundary through an optimistic facade. Main-owned Project Work profiles
  also establish an atomic home-chat claim for each project, with Work-surface
  controls to set, clear, and open the claimed home. View-only preferences such
  as the active surface and expanded state remain in renderer storage, while
  per-surface search queries stay session-only. An unhomed project can also
  **Start Project Home**: TaskWraith opens an ordinary pristine General draft
  and claims it for that project on the first committed message or run, while
  an abandoned draft remains reusable/reapable like any other pristine draft.
- **The right dock remembers the surface for the current context.** Chat and
  Code keep the last-selected dock destination per chat for the current app
  session. In Work, a chat that belongs unambiguously to one project uses that
  project's dock memory, so moving among the project's member threads retains
  the same destination; ambiguous membership safely falls back to the chat.

### Fixed

- **Provider and orchestration edges are more resilient.** Fixes cover Kimi
  transport and usage hardening, Ensemble roster imports, stale broker sockets,
  and related run-lifecycle cleanup.
- **Grok broker tools advertise under the TaskWraith MCP namespace.** The
  progressive gateway presents Grok-facing broker tools as TaskWraith rather
  than a legacy unqualified surface, and parent-provider binding prefers the
  live run session so approval modals name the correct seat.
- **External activity includes Grok and keeps paired-device rollups honest.**
  The activity scan reads Grok usage instead of reporting zero, and the paired
  device rollup agrees with the header totals.
- **Universal Mac builds ship both `@napi-rs/canvas` architectures.** The
  notarized macOS package includes the canvas native binaries required on both
  Apple Silicon and Intel so Canvas/PDF paths do not miss one arch.
- **iOS reconnect wakes coalesce instead of flap.** APNs, foreground, and path
  reconnect signals single-flight through one coordinator so the companion no
  longer races competing reconnects after push or resume.

### Security

- **Managed Kimi authentication and admission stay fail-closed where it
  matters.** Rotating Kimi OAuth credentials use a source-home-keyed durable
  authority across isolated ACP seats and crash recovery. The brittle per-build
  fingerprint gate is dropped for always-enabled structural admission in every
  build, packaged included: stable binary identity, bounded probes, a
  parseable version, and the ACP-only posture still gate the seat, runs
  without a reviewed roster tuple are explicitly labelled
  `unattested-development`, and the gateway/deny-wall containment applies
  regardless of admission mode. The embedded qualification roster remains
  intentionally empty, so release qualification stays red and sealed scheduled
  Kimi execution stays unavailable until their respective admission/authority
  evidence is commissioned. A successful `kimi login` or a Settings usage key
  does not qualify a managed run. _(Corrected 2026-07-21: this entry
  originally claimed packaged builds still reject Kimi; the admission that
  shipped in 1.8.5 is always-enabled in packaged builds too.)_
- **Manual unsigned builds cannot write GitHub Release assets.** Windows and
  Linux testing builds now upload only immutable SHA/run-labelled Actions
  artifacts under read-only repository permission. The credentialed provider
  canary also stays fail-closed until its protected environment has been
  explicitly commissioned, and signed publication requires a fresh successful
  exact-commit canary attestation plus commissioned immutable `v*` tag/release
  controls. Both signed publishers re-resolve the remote tag and reject
  auto-created or moved tags before uploading.
- **Deleting chat history now clears the adjoining TaskWraith audit state.** The
  Settings action removes chats, run/run-queue and execution-graph history,
  approval/feedback ledgers, sub-thread mailboxes, Canvas workspaces/artifacts,
  Kimi seat state, and the bridge subprocess log. Provider-native history and
  provider credentials remain separate and are not removed by that control.
- **`canvas_eval` receipts retain correlation metadata instead of executable
  content.** Human-approved execution and Canvas-audit receipts retain the
  joined approval id, unkeyed SHA-256 digest, lengths, and outcome rather than
  script/result content. Auto-denial and compatibility/tool rows are
  content-redacted but may omit that full receipt. The digest is integrity and
  correlation metadata, not encryption; provider-authored transcript prose,
  provider-native history, and opt-in debug capture remain outside the
  guarantee.

## 1.8.4 - 2026-07-16

### Fixed

- **Transcript scrolling stays under the reader's control from the first
  message.** New messages, thinking traces, and tool activity no longer pull a
  reader back to the live edge after they scroll away. The initial
  welcome-to-transcript transition now rebinds every scroll-intent listener to
  the replacement transcript, while **Jump to latest** keeps counting unseen
  activity until the reader deliberately returns.
- **Concurrent Ensemble seats no longer collide on one chat.** Multiple
  ordinary provider dispatches may hold independent reservations while fan-out
  lanes overlap, eliminating false “already has a live dispatch owner” seat
  failures. Scheduled runs remain mutually exclusive with every live ordinary
  dispatch, preserving the scheduler's exactly-once authority boundary.
- **The Sidebar update pill stays inside the fixed chrome band.** Download and
  update progress no longer exposes a mismatched-opacity gap above the
  masthead; the pill, title, workspace counters, tabs, and search now share one
  seamless top surface.

## 1.8.3 - 2026-07-16

### Added

- **Kimi K3.** Moonshot's new flagship model joins the Kimi provider with a
  256K context window and always-on Max-effort thinking, selectable alongside
  Kimi K2.7 Code in solo, Ensemble, queued, scheduled, and remote runs. K2.7
  Code remains the default and keeps its Standard/HighSpeed Fast toggle; K3
  has no speed tiers, and a stale Fast flag can never reroute a K3 run onto
  the K2.7 family.

### Fixed

- **Windows is a first-class platform again.** The 1.8.2 Windows and Linux
  artifacts were never published; this release is the first since 1.8.1 for
  those platforms and repairs four Windows-fatal defects that had landed with
  the recent hardening work: scheduled-workflow persistence no longer fails on
  directory-fsync (Windows rejects it), media persistence no longer rejects
  every asset (POSIX permission-bit gates and mixed stat-flavor identity
  checks are now platform-aware), and every hardened Git invocation no longer
  fatals on a relative `include.path` override.
- **Linux media staging is safe against inode reuse.** A completed staged
  snapshot's cleanup now also requires size and mtime to match before
  unlinking, so an ext4-reused inode number cannot cause a replacement file to
  be removed.
- **Concurrent identical media ingests always deduplicate.** The
  content-addressed store's adopt path no longer races the winning ingest's
  cleanup, so simultaneous ingests of the same bytes both succeed with the
  canonical asset.

## 1.8.2 - 2026-07-16

### Added

- **Kimi Code now runs through a contained ACP transport (the new default).**
  Kimi Code sessions run in an isolated provider home over ACP while TaskWraith
  holds workspace file authority through its brokered read/write/edit tools,
  with per-tool approvals matching the stdio providers and the TaskWraith
  gateway MCP served over HTTP. Setup copy is transport-aware, per-run thinking
  is honored through ACP configuration, and the usage meter reads the Kimi Code
  OAuth credential — refresh-token rotation persists back to the CLI home so
  later logins stay valid.
- **Workflow controls from the iPhone/iPad companion.** Scheduled workflows can
  be paused, resumed, or run immediately from iOS, with every write action
  authorized against the host's native consent and authority checks.
- **Kimi Code HighSpeed.** Kimi K2.7 Code now offers Standard and HighSpeed
  tiers through the familiar Fast control across solo, Ensemble, queued, and
  remote runs.
- **Provider plan labels in usage.** Usage surfaces now show the provider's
  detected account plan where that metadata is available.

### Changed

- **Scheduled workflow occurrences dispatch exactly once.** Occurrence
  lifecycles are transacted with single-owner claims, journaled transitions,
  and bounded deferred retries; launches fail closed when preflight, admission,
  lease, or provider authority cannot be established, and a stalled occurrence
  is isolated instead of blocking the queue.
- **Provider colours are balanced across light and dark surfaces.** Desktop and
  iOS now share contrast-balanced provider hues, including upstream-brand
  overrides for Ollama-hosted models. The Ollama model picker follows the
  selected model's upstream brand instead of always using Ollama green.
- **The sidebar usage card has a calmer glass treatment.** Quota values, rails,
  plan labels, and reference views now use one bounded surface with clearer
  contrast and less competing chrome.

### Fixed

- **Transcript navigation keeps the reader's place.** Chat switches, popouts,
  document-root scrolling, and virtual-window remounts restore the correct
  reading anchor; expanded Ensemble rounds remain expanded per chat. Explicit
  wheel, key, touch, or scrollbar input owns scroll-away, while layout clamps
  no longer break live follow, and the streaming **Jump to latest** control now
  updates immediately.
- **Fan-out activity stays coherent.** Interleaved lane activity remains in one
  first-anchored viewport, foreground ownership closes only after its lanes
  settle, and the continuation-hop notice is published after live work rather
  than racing it.
- **Directed Ensemble steers stay single-recipient.** A direct or remote Steer
  with one structured `@participant` target preserves that participant scope
  and forces inherited Read/All fan-out off instead of widening to the roster.
- **Multiview lifecycle state stays with its pane and chat.** Workspace and
  worktree selection, focus, trust, permissions, Ensemble controls, queued-run
  scope, attachments, external grants, Git/PR/CI snapshots, file evidence, and
  composer state no longer bleed between panes or enter selection-update loops.
  Completion and diff views accept only successful evidence owned by the exact
  run, including additional write-granted workspaces.
- **Concurrent chat saves preserve canonical state.** Per-chat persistence is
  serialized and revision-aware, rebasing only disjoint updates so a stale UI
  snapshot cannot overwrite newer workspace, provider-session, grant, run, or
  Ensemble state.
- **Sandboxed builds keep their capability handoff.** The packaged preload uses
  browser-safe Web Crypto and local structural comparison instead of importing
  unavailable Node modules, so clipboard capabilities and serialized chat
  persistence no longer prevent the app from booting under Electron's sandbox.
- **Provider controls survive edge cases.** Grok can recover from a denied tool
  without weakening Read-Only mode, Kimi speed tiers resolve through their CLI
  aliases, and Codex reasoning controls are pinned to the dispatched run and
  reset safely when its model changes.
- **Codex quota windows keep the right labels.** Session and weekly meters are
  classified from their reported duration, so a temporary backend response
  that places weekly usage in the primary slot no longer presents it as the
  five-hour window.
- **Queued rosters and onboarding notices finish cleanly.** A queued agent roster
  can finalize from its source run's durable terminal event, activity collapse
  keeps its debounce guard, and iOS retains app notices in First Launch instead
  of consuming them in the thread detail view.
- **Transcript media and attachments keep durable ownership.** Ownership grants
  batch atomically — including forked runs and audio/video outputs — corrupt
  ownership ledgers lock fail-safe, large assets are ingested from files rather
  than buffered in memory, and workspace inputs stage asynchronously.
- **Workspace execution targets stay pinned.** Direct target pins are adopted at
  startup and runs resolve their real execution targets, so a scheduled or
  queued run cannot drift to a different workspace than the one it was created
  for.
- **Queued and scheduled state stays consistent.** Queued chat updates survive
  hydration, only persisted due tasks dispatch and their due times must
  actually arrive, and scheduled Ensemble rounds reserve fresh round state
  instead of reusing a stale reservation.
- **iOS streaming reveal stays smooth and scoped.** The type-out reveal drains
  fully when a stream exits, tracks provider aliases, remains scoped to its
  run, and the composer diff pill no longer risks a first-frame layout
  livelock.

### Security

- **Run authority is reconstructed from canonical state.** Main revalidates the
  invoking chat, workspace, scheduled occurrence, popout owner, attachment and
  external-path capabilities, and IPC operation instead of trusting renderer
  payloads. Capability handoffs are scoped to the receiving window and stale
  or detached views cannot widen a run.
- **Built-in Git actions treat repository configuration as untrusted.**
  TaskWraith disables repository-selected hooks, filters, monitors, external
  diff/credential helpers, SSH/signing helpers, transport commands, and URL
  rewrites; external repositories must also keep their Git metadata inside the
  granted root.
- **Native provider file and shell tools stay brokered.** Claude, Kimi, Cursor,
  and Grok cannot bypass signed chat, run, workspace, and approval boundaries
  through bare native filesystem or shell tools; they use the namespaced
  TaskWraith workspace tools instead.
- **Remote favicon fetches are pinned and bounded.** Public-address validation
  is repeated across redirects and connections are pinned to validated DNS
  results, with strict timeout, redirect, byte, concurrency, and queue limits.
- **Kimi Code's contained transport is deny-walled.** The ACP session cannot
  reach network tools or the CLI's server-side filesystem/exec tools (including
  sub-agent inheritance); file access flows only through TaskWraith's
  workspace-scoped client tools, runs fail closed at a generation gate, and
  project-level configuration cannot execute code at session start.
- **Scheduled and unattended workflow authority is native-owned.** Occurrence
  mutations are authenticated against a persisted authority root, workflow
  consent is delegated to the main process rather than the renderer, unattended
  authority binds to native intent, elevation revocations persist, runnable
  template fields are whitelisted, and canvas IPC, Cursor MCP denial, Claude
  launch environments, Git snapshot subscriptions, and secondary renderer
  windows enforce the same signed, fail-closed boundaries.

## 1.8.1 - 2026-07-12

### Added

- **Background lanes for Ensemble work.** The new BG stage keeps a participant
  out of ordinary round rotation and starts it in a detached lane only when
  explicitly @mentioned or delegated. Normal BG launches are read-only, and BG
  seats cannot own Boss, Captain, or synthesizer authority.
- **Provider-backed live usage in the composer.** During solo and Ensemble
  runs, live provider snapshots now lead the input/output tally when available,
  with an animated output counter and projected cost that includes the in-flight
  prompt. A labelled text estimate remains when a provider cannot report usage.
- **Goal completion by quorum during an authority outage.** Eligible Ensemble
  participants can open one binding complete/keep-working poll when the Boss or
  Captain cannot close the active goal. A passing quorum closes it; a
  Boss/Captain keep-working vote vetoes it.
- **Agent-proposed Ensemble rosters.** An agent can prepare a roster preset for
  confirmation, letting you apply a validated provider, model, and role
  configuration without rebuilding the panel by hand.
- **Select roster presets during import or export.** Settings now lets you pick
  individual saved panels when moving rosters, while participant cards stay
  compact until you expand their detailed controls.
- **Post and clean up Blackboard notes from the composer.** The composer
  popover can now add a session note and delete entries without opening the
  right dock.
- **Shared motion and feedback pass.** Desktop and iOS refine panel presence,
  counter movement, and interaction feedback while respecting Reduce Motion.

### Changed

- **Review gates now follow the active goal.** Resolved or superseded gates no
  longer block a newer goal, and an eligible reviewer can record a passed or
  failed verdict for the gate it owns.
- **Explicit Ensemble hand-offs win.** A uniquely resolved explicit @mention now
  takes precedence over a yield return, so an intentional next speaker is not
  lost to ordinary round routing; ambiguous aliases still fail closed.
- **Continuous mode now respects clean pass boundaries.** When an all-yielded
  panel has no actionable assignment and cannot complete on its own, it returns
  control instead of spending another hop. A queued provider or model seat swap
  ends the current pass before a new one can run on the stale seat.

### Fixed

- **Ensemble lifecycle and routing are more dependable.** Transcript events keep
  their order, directed prompts and shortcut queues retain their intended scope,
  and terminal yields close cleanly instead of leaving misleading idle hops.
  Foreground seats now also hold their reader/writer fan-out lanes through
  settlement, so late lane reports stay with their source before the next serial
  speaker begins; background lanes remain detached.
- **Contextual Ensemble controls no longer duplicate themselves.** A read-fan-out
  pass shows its precise **Skip reads** action instead of an adjacent generic
  **Skip** button.
- **Activity timeline collapse avoids a React render loop.** Rapid transcript
  measurement and collapse transitions no longer repeatedly dispatch the same
  state update.
- **Goal-complete poll reporting is accurate and idempotent.** Proposal results
  retain the `ensemble_propose_goal_complete` identity, and re-resolving a poll
  cannot append a duplicate audit status line.
- **Solo Codex runs seal reliably.** Terminal status, finish time, and usage now
  persist when a run ends instead of occasionally remaining unknown or active.
- **Remote iPhone actions stay safe when a Mac sleeps.** Before sending an
  action, the companion checks that its paired host is alive, makes a bounded
  reconnect/wake attempt when needed, and leaves synced threads readable while
  the Mac is unavailable.
- **Provider integrations handle their edge cases more gracefully.** Kimi keeps
  MCP bridge settings isolated per run, reports weekly quota correctly, and lets
  a final quota/auth wire failure override a provisional success; Grok keeps its
  active MCP lifecycle; and unsupported Codex reasoning levels no longer trigger
  a failed launch.

### Security

- **Reviewer verdicts use a strict, narrow allowance.** Only the exact
  gate-specific passed/failed verdict payload can take the reviewer path; every
  other management action remains behind its existing authority checks.
- **Agent-created rosters stay permission-capped.** Imports require confirmation,
  validate live providers and a single Boss, and may use only Read-Only, Plan,
  or Default permissions without custom overrides.

### Documentation

- **Motion and transitions guide.** The how-to documentation now explains the
  shared motion tokens, presence rules, feedback, and Reduce Motion behaviour.
- **MCP catalogue catch-up.** Settings groups goal-complete proposals with the
  other Ensemble controls, while the generated Ollama reference reflects the
  current 156-tool surface and 39 common direct tools. Cursor's capability
  gateway now also includes the goal-complete proposal tool.

## 1.8.0 - 2026-07-11

### Added

- **Durable delegated workers with joined return results.** Parent agents can now
  choose the provider, model, and reasoning controls for a fresh sub-thread
  worker, then recall that same worker later without losing its provider session
  or changing its seat configuration. Returned outcomes land exactly once in a
  durable parent mailbox — including failed, cancelled, and action-required
  workers — and multiple delegations from one parent run share a join group so
  required workers gate the resume, optional workers do not, and closely spaced
  results wake the parent once as a coalesced batch. Follow-up prompts queue
  safely while a worker is busy, and invocation/result cards expose the live
  worker and mailbox state instead of leaving background work ambiguous.
- **Progressive capability gateway for agent tools.** Fresh provider sessions
  now receive a smaller, stable, session-pinned TaskWraith tool profile: common
  coding and orchestration tools stay directly available, while specialized
  capabilities can be discovered and invoked on demand. The resolved target
  still keeps its original schema validation, approval policy, safety locks,
  budgets, media handling, and audit identity, and resumed sessions keep the
  exact profile they saw when they were created.
- **Live working telemetry and stage glyphs for Ensemble seats.** An active
  participant's working indicator now shows elapsed time plus an animated token
  count sourced from provider snapshots (with a clearly estimated fallback),
  without forcing the whole transcript to re-render. Scout, Worker, and Reviewer
  roles also gain distinct stage icons across the participant strip and round
  surfaces, making a busy panel easier to scan.
- **30-day model comparisons in Settings.** Model Usage now includes a compact
  comparison table ranked by tracked tokens, with input/output totals and each
  model's share of the selected 30-day window.
- **Git branch drift states.** Workspace git status now distinguishes a branch
  that is merely behind its upstream from one that has truly diverged, with
  severity styling that makes the latter harder to miss.
- **Unified provider, model, and reasoning picker.** The composer, side chats,
  and the Ensemble roster now share one combined picker that chooses provider,
  model, and reasoning tier as a single atomic selection instead of juggling
  separate controls. Side chats render the exact same full composer as the main
  pane, so they inherit the same picker, attachments, and controls, and adding a
  new Ensemble participant via the "+" chip now opens an inline "configure and
  add" picker for its provider, model, reasoning, and role up front rather than
  always cloning a default. Popovers stay clamped inside the viewport, with
  label-truncation fixes on the Gemini and Cursor composer styles.
- **Reasoning-effort ladder slider.** The old hierarchical list of reasoning
  levels is replaced by a vertical gradient slider with up to seven stops from
  Off to Ultracode, snapping only to the levels a given model actually supports.
  The track, shimmer, and sparkle glow in the selected provider's own brand
  color and now ramp up smoothly stop-by-stop from Low through Ultra instead of
  igniting abruptly at the top, and a drag commits only on release — fixing
  slider lag and ensemble notification spam. On iOS the selector moves out of
  the model list into the same ladder, with a Fast toggle for capable models
  (Codex, Claude, Cursor, Grok) and a thinking toggle for Kimi; those choices
  round-trip fully to the Mac and persist on reopen.
- **GitHub PR and CI status above the composer.** A new icon-only row shows the
  PR's lifecycle glyph and a live CI status dot whenever the current workspace
  has a real GitHub remote, replacing the older inline text chips. Hovering
  opens a popover with fuller PR/CI detail including failing-check logs, and the
  row keeps polling CI in the background so the dot updates as checks finish. A
  "Notify thread" button can post the status into the Blackboard (ensemble) or
  the transcript (solo chats) as an explicitly external, unverified note.
- **GPT-5.6 (Sol, Terra, Luna) reaches general availability.** OpenAI's GPT-5.6
  trio graduates from preview to a first-class choice with official names,
  descriptions, and a confirmed ~1.05M-token context window — no more "requires
  preview access" blocks, permission downgrades, or forced read-only caps. Sol
  and Terra gain the Ultra reasoning tier (Codex's own top mode, including its
  proactive multi-agent delegation) alongside Max; Luna tops out at Max. The
  trio now leads the model picker above GPT-5.5, which stays the default, and
  the Fast toggle is available on desktop to match iOS.
- **Grok 4.5.** Adds Grok 4.5 to both the Grok and Cursor providers, wired into
  the composer, side-chat, and ensemble/roster model pickers on desktop and iOS.
  Grok's own CLI models always run in Fast mode, so that seat reads "Grok 4.5
  Fast" everywhere; Cursor's Grok 4.5 keeps its own separate Fast toggle.
- **New Additions card replaces the notification carousel.** The old carousel of
  pinned/changelog notifications is gone, replaced by a single structured card
  that groups every newly added model by provider — Claude Sonnet 5, the GPT-5.6
  trio, Cursor Grok 4.5, Grok 4.5 Fast, and the new local Ollama models
  including Poolside Laguna XS 2.1 (a 262K-context coding model with tool use
  and thinking, no cloud account required). Model names are bold in their
  provider's hue (Ollama-hosted models show their real upstream brand color),
  each provider heading carries its glyph, and on the desktop welcome screen the
  card floats at the bottom so it no longer pushes the composer upward.
- **Set a goal without leaving the keyboard.** Typing `/goal ...` in the
  composer and pressing Enter/Run now sets, updates, pauses, or clears the goal
  directly instead of opening the goal picker for a second step, so steering a
  chat toward an objective is as fast as sending a normal message.
- **"This round" vs. session changes in the Task-complete card.** The
  Task-complete file list now leads with a "This round" section showing only the
  files touched by the round that just finished — with its own +/- totals —
  followed by a divider and the deduped "Earlier in session" list, so you can
  see exactly what an agent just did without scrolling the whole session. Side
  chats, panes, and the run inspector keep the original flat list.
- **Close-out summaries from Apple Foundation Models.** Run and ensemble-round
  close-out cards
  no longer quote the agent's final message verbatim (a plain "ok, done" used to
  become the whole summary). They now show readable prose plus a clear pass/fail
  validation line, and on Macs with Apple Foundation Models available, that
  prose is generated by Apple Foundation Models on the Mac from a digest of the
  run — prompt, file changes,
  commits, tool counts, warnings — badged "via Foundation Models." A
  deterministic summary remains the fallback whenever the framework is
  unavailable.
- **Codex Multi-agent transcript card.** Codex's native Multi-agent mode — a
  root agent that spawns parallel subagents and synthesizes their results — now
  gets its own honest transcript card instead of rendering as generic tool
  activity, walking through Delegating, Working in parallel, Synthesizing, and
  Completed states with per-subagent chips and a progress meter. It's built on a
  shared orchestration-card chassis also used by the Workflow and code-review
  cards.
- **Home tab for the right dock.** The main pane's action pill is consolidated
  to five clear actions (effects, info, popout, run, and a new Home), and Home
  opens a calm directory of the dock's destinations — Live Lanes, Media, Pins,
  Files, a Side Chats shortcut that opens or creates the chat's linked side
  conversation, plus deeper inspector views like Diff, Delegation, Timeline,
  Background Tasks, Safety, and Capabilities — grouped for quick navigation
  instead of hunting through tabs. The Inspector's own redundant tab strip was
  removed now that Home handles that navigation.
- **Agents tab on the welcome dashboard.** A fifth dashboard tab surfaces your
  Agent Pool leaderboard: a spotlighted #1 agent with its
  runs/threads/tokens/tool-calls/work-time stats, plus a scrollable standings
  list with per-agent token-share meters. It's driven by the same ranking as
  Settings → Agent pool so the two can't disagree, and shows all-time stats so a
  quiet month doesn't blank the leaderboard.
- **Quick-access Blackboard popover in the composer (ensemble).** A new
  Blackboard icon sits alongside Plan/Copy/Multiview in the composer's icon row
  for ensemble chats, opening a read-only, category-grouped view of the
  ensemble's Blackboard entries without leaving the composer, with a quiet dot
  marking unread entries. Full posting and deleting still happen in the
  right-dock Notes pane.
- **Delete Blackboard entries.** Entries pinned to a chat's Blackboard/Notes
  panel can now be removed, not just added — a delete affordance was added to
  each entry card and wired through IPC alongside the existing creation path.
- **Smarter diff hover previews for file-change bubbles.** Task-complete
  file-change bubbles now wait roughly 0.9s before opening or closing on hover
  instead of popping open instantly and slamming shut, while keyboard focus and
  clicks still respond immediately. When a row has no captured git diff, the
  preview now synthesizes one from the run's own write-tool payloads
  (Edit/MultiEdit/Write/patches) and labels it "tool snapshot" instead of
  showing an empty "No inline diff captured" message.
- **Transcript softly fades under the floating composer.** While scrolling,
  transcript content now dissolves smoothly as it passes behind the floating
  composer and reappears just as smoothly on the way back up, instead of getting
  cut off abruptly. The gradient is roughly twice as wide as the first pass and
  eases out more gradually so the newest message stays legible longer, and it
  automatically tracks a growing composer (ensemble rows, wrapped input).
- **Copy just the highlighted selection.** The transcript message context menu
  now offers a "Copy selection" action alongside "Copy message" whenever you've
  highlighted text within a message, so you can grab a snippet without copying
  the whole message.
- **Collapsed-sidebar pill shows who and where.** When you collapse the sidebar,
  the pill naming the current chat now also shows the provider's glyph and, for
  workspace chats, the workspace name, so a background thread's agent and
  project are identifiable at a glance without reopening the sidebar.
- **Mid-round provider/model swaps now queue instead of blocking (ensemble).**
  Changing a participant's provider or model while they're mid-round used to
  require the round to stop or the participant to be idle. Those edits are now
  accepted immediately and queued to take effect at the start of the next round,
  so you can line up a swap without interrupting an active run.
- **Compacting state on ensemble participant indicators.** When a participant is
  compacting its context — whether automatic or a maintenance compaction — its
  working indicator now shows a distinct "compacting" state instead of the
  generic spinner, making it clear the pause is intentional housekeeping rather
  than the agent being stuck.
- **iOS Home gains search, pin/rename/archive, and transcript export.** The
  companion app's Home list now supports search across Active/Archived scopes, a
  pin/rename/archive context menu, an "add to prompt" append action, and
  host-backed transcript copy/export that reuses the desktop's markdown builder
  for a byte-identical copy. Roster ordering was also tightened with
  provider-label search matching and a deterministic tie-break so a shuffled
  roster always renders in the same order.
- **Schedule composer messages for later (iOS).** The iOS composer now has a
  schedule sheet — pick a date and time or use quick presets (15m, 1h, tonight,
  tomorrow) — so a message queues up and sends automatically at the chosen time
  instead of needing to be sent by hand.
- **Collapsible thinking/reasoning viewport on iOS.** The companion app can now
  show a bounded preview of an agent's thinking/reasoning trace with an 8-line
  collapsed fade and in-place expand, instead of needing the full thought text
  streamed on every update. The remote bridge caps how much reasoning text it
  sends per row so this stays bandwidth-friendly.
- **Dismiss individual notices on iOS.** The remote notice carousel on the
  new-chat welcome screen and first-launch sheet gained a per-notice close
  button. Dismissing a notice persists across launches and is shared between
  both surfaces, matching how the desktop app already handles per-notice
  dismissal.

### Changed

- **Composer shells no longer repaint the whole app.** A composer style now
  changes composer chrome only; the selected app theme consistently owns the
  transcript, sidebar, message bubbles, and surrounding surfaces. Light mode's
  reading surface is fully opaque pure white by default (the Main-pane opacity
  slider can still bring the glass back), while the Codex light shell now uses
  its native pure-white editor and joined status rows over a neutral utility
  bed. Split panes use restrained metallic seams, the real composer preview is
  shared by Settings and first launch, and the quick Themes menu adds live
  Sidebar and Main-pane opacity sliders without closing the menu.
- **Composer and sidebar redressed for Claude-shell and iOS parity.** The Claude
  composer skin's above-composer rows (Create PR, ensemble/roster/queued rows)
  were restyled to match the real Claude app's chrome, with squared chips, a
  shared card frame, and a split Create-PR button. The workspace sidebar got a
  companion pass to line up with the iOS app: pill-style section headers with
  count badges, flatter selection highlighting, trailing disclosure chevrons,
  and a contrast/ink cleanup across light and dark themes.
- **Sidebar chrome stays solid, and starts calmer.** The sidebar's top band
  (logo, workspace/thread tabs, search), the Model Usage panel, the
  footer/status area, and the strip behind the traffic-light buttons now render
  at a fixed near-opaque fill independent of the sidebar-transparency slider, so
  navigation chrome stays legible in glass and aurora themes while the
  thread/workspace list still honors your chosen opacity. On first load the
  model-usage card now begins collapsed, the section order was retuned (Pinned,
  Recents, Workspaces, Chats, and Shared above Local
  servers/Workflows/Ensembles/Workspace boards, with Local servers itself
  collapsed), the "N models" count badge was dropped from each Model Usage
  provider heading, and masthead/chrome opacity and spacing were tuned so the
  fill no longer double-composites into an almost-solid block.
- **Consistent control styling across the app.** A broad visual pass replaced
  ad-hoc buttons and toggles with one shared control system throughout: the
  composer's workspace pickers, Diff Studio's inline/split toggle, the run-rail
  and workspace-file action buttons, the Settings panels, the Inspector (Diff
  Studio toolbar, Raw Events filters), the file editor, and the
  bug-report/changelog/first-launch sheets now share the same look and behavior.
  Right dock panel surfaces were unified, the Cursor composer shell got a
  flatter dark surface with its git action relabeled to Commit, the Grok
  composer's workspace rows lost their pill backgrounds, and composer controls
  tighten up automatically in narrow or split panes.
- **Under-the-hood performance sweep.** A broad set of fixes cuts disk I/O and
  CPU overhead: settings are cached instead of re-read and re-parsed on roughly
  200 internal call sites; usage tracking stops re-fetching the same data three
  times per update and rotates records older than 200 days into an archive so
  the file no longer grows forever; the 90-day external-activity scan for
  Codex/Claude/Gemini/Kimi usage now re-parses only session files that actually
  changed instead of the whole multi-gigabyte history; and Codex usage lookups,
  local-server detection, the welcome dashboard's usage heatmap and token chart
  (now skipped and cached while off-screen), and tool-file summary rendering all
  skip redundant work when nothing relevant has changed. Nothing looks
  different, but heavy ensemble sessions, long streaming runs, and older
  accounts should feel noticeably lighter.
- **Smoother multiview and background transcript panes during streaming.** Side
  and background transcript panes (multiview split panes, auxiliary chats) no
  longer re-render on every token from an unrelated chat streaming elsewhere;
  they now update only in response to changes that actually affect what they're
  displaying, cutting stutter when several chats are active side by side. Each
  pane now also measures its own live composer clearance, keeps Home/popout and
  workspace chrome scoped to that pane, reuses cached transcript walks by chat
  identity, and renders the same welcome/composer surface as the main pane.
- **More efficient, lighter iOS companion.** While a run is streaming, the app
  filters and coalesces what it pushes to your phone: only the thread you're
  actively watching gets full updates, redundant git and full-projection
  snapshots are replaced with smaller deltas, agent-exit updates ship as
  targeted diffs, projection snapshots are prepared off the main thread, very
  large synced threads hydrate in batches, and the home list and duplicate
  refresh projections were collapsed to do less work. Actions you take yourself
  — sending a message, approving a request, nudging an ensemble — still refresh
  instantly; only passive background chatter is throttled. Expect snappier
  scrolling and lower battery/network use, especially with big threads or
  multiple devices connected.
- **Provider and model switch atomically.** Switching a participant's provider
  used to leave a brief window where the model, reasoning effort, and fast-mode
  toggle could reflect the old provider's defaults. The composer and ensemble
  participant pickers now change provider and model as one atomic action, and
  every provider's model catalog is pre-fetched at startup instead of only the
  active one, so switching feels instant.
- **Redesigned ensemble participant chips.** Chips now lead with each provider's
  glyph, moved the inline token-usage badge into a 500ms hover tooltip that
  consolidates three previously stacked tooltips into one card, and made the
  role name glow — breathing in the provider's hue while a participant is
  speaking or running, steady red when it fails or goes unreachable. The old
  per-provider corner dots were dropped since the glyph already identifies the
  provider, and chip/role-name widths were eased so longer names survive before
  truncating.
- **Redesigned ensemble participant authority controls.** The participant
  popover's Boss/Captain assignment and Scout/Work/Review stage picker are now
  single-click segmented controls instead of separate dropdown menus.
  Auto-approval consent is now scoped to the thread rather than to whichever
  participant currently holds Boss or Captain, so reassigning either role
  mid-ensemble no longer silently resets your approval settings.
- **Close-out round summaries reorganized into tables.** The commit list,
  participant breakdown, and token totals shown after an ensemble round now
  render as clean markdown tables instead of dense semicolon- and comma-packed
  lines, with an overflow note past eight commits. Participants are attributed
  by their actual @-mention rather than provider name, tagged with a turn count
  and — for non-contributors, including seats that took zero turns and
  previously vanished — a status like yielded/skipped/failed.
  Deterministic-fallback close-outs also drop the "· deterministic" badge that
  read as noise, so the header just says "TaskWraith" while provider-generated
  close-outs still note their source.
- **Blackboard entries look consistent everywhere.** The composer's quick-glance
  Blackboard popover and the Notes-pane Blackboard now render through the same
  unified entry-card component: raw internal author strings become provider-hued
  role-name chips (with Bossman/Captain marks), plus category accent stripes,
  scope badges, and timestamps.
- **Consistent pill styling and taller cards for fan-out results.** The
  Provider/Role/Model/Participant chips in ensemble fan-out results and the
  Cancel/Set buttons in the Max Handoff Turns popup now use the same
  segmented-control pill treatment as other composer controls, and collapsed
  fan-out lane results grew about 38% taller with a more gradual fade at the top
  and bottom edges, making longer agent outputs easier to read without expanding
  the card.
- **Reasoning-tier visual polish.** The composer's model-trigger chip now shades
  its reasoning-effort suffix progressively — a bare whisper of provider color
  at Low up through a full hued sweep at High — and the provider-hued
  shimmer-and-sparkle treatment, once reserved for the very top Ultra/Ultracode
  stop, now also ignites at Max (a notch subtler so Ultra still reads as the
  peak). Models whose reasoning level isn't configurable (like Cursor Composer
  2.5's implicit Medium) now keep the slider in place showing a fixed reading
  with an explanatory tooltip instead of hiding it and shifting the layout, and
  a couple of styling bugs were fixed along the way (Cursor's trailing " Fast"
  suffix breaking the color, and the Fast lightning-bolt icon now appearing on
  every provider's chip).
- **Codex glyph and accent refreshed; provider glyphs gain a contrast outline.**
  Codex's mnemonic glyph switches from a prompt-box-and-cursor icon to a filled
  command-cloud shape with a terminal cutout, and its accent moves from indigo
  to a brighter purple, propagating through the composer, sidebar, settings, and
  the iOS app. Every provider's glyph (Claude, Codex, Grok, Kimi, Gemini,
  Cursor, Ollama, Ensemble) now sits on a black contrast outline so it stays
  legible on any theme or background.
- **Kimi's color changed from olive-green to blue.** Kimi's provider color
  across chips, glows, the roster icon, and transcript accents now uses a blue
  palette anchored on #1A8CFF on both desktop and iOS.
- **Composer telemetry row reorganized; timecode moves to its own bar.** The
  cramped composer telemetry row is decluttered by moving the run/thread
  timecode into its own bar glued under the composer — current turn's elapsed
  time on the left, total thread time on the right — leaving the freed row to
  split cleanly into workspace switcher, icon cluster, and token tally. The
  run-duration popover was also resized and repositioned to match other composer
  popovers instead of using its own fixed-width box.
- **Composer toolbar simplified.** The dedicated Queue and Steer buttons on the
  run cluster are gone, leaving just Run and Stop; queuing a follow-up or
  steering the active turn now happens through the queued message's own Steer
  menu (Steer now / Add to Blackboard), so the toolbar is less cluttered while
  streaming. The Add participant and Goal buttons also picked up the shared
  composer pill styling (with Add participant shortened to "Add"), and the
  Model/Reasoning chip dropped its middle-dot divider for a wider gap between
  the two labels.
- **iOS model picker redesigned as a glass popover.** The native menu for
  choosing model/reasoning is replaced by an anchored Liquid Glass popover that
  stays open after you pick a model so you can adjust reasoning without
  reopening it, dismissing on reasoning selection, tap-away, or a swipe-down
  gesture, and blurring the real app content behind it. When the composer
  collapses to give the transcript room, the model/reasoning picker now surfaces
  as a small pill in the input's top-left corner instead of disappearing, and
  the redundant "Default" model row was removed from the pickers.
- **iOS transcript rendering scoped to the open thread.** Viewing a thread no
  longer re-renders on every unrelated background update — another thread
  streaming, a git pull, a usage refresh. A per-thread invalidation gate means
  the transcript only redraws when something relevant to the open thread
  changes, improving scroll and streaming smoothness.
- **Streaming text reveal adapts to arrival speed.** The transcript's type-out
  reveal now measures each assistant stream's actual arrival cadence — chunk
  size, gaps, jitter — and adjusts its pacing and visual treatment accordingly,
  so a fast model doesn't look artificially slow and a bursty one doesn't look
  jerky. A companion fix stops plain sentences that merely contain a "|"
  character from being mistaken for an unfinished markdown table and getting
  stuck mid-reveal.
- **Compact composer pill launches builds directly.** The composer corner pill's
  Run button no longer just toggles a rail panel — it launches your project's
  detected build or preview target directly, opens a picker when there's more
  than one target, and surfaces launch errors inline. The pill and Home cards
  also picked up accessibility polish: reduced-motion and reduced-transparency
  compliance, forced-colors-mode outlines, and a light-theme hairline that no
  longer relies on a hardcoded white value.
- **Workspace switching is now the default click.** In the composer's workspace
  popover, clicking a known workspace's name now switches your primary workspace
  to it directly — previously that row was just a label and switching required a
  small leading icon button. Attaching the folder as an additional (secondary)
  workspace moves to its own explicit "+" button.
- **Paired-device workspace access moved out of the Devices tab.** The
  "Paired-device workspace access" card no longer appears on Settings → Devices;
  per-workspace access for paired iPhones/iPads is now configured directly from
  Settings → Workspaces via each workspace's own remote-access toggle, removing
  the duplicate control.
- **A touch more breathing room around the transcript.** The reserved scroll
  clearance beneath the transcript was trimmed from 110px to 10px so recent
  messages sit closer to the composer, while the clearance kept above the
  composer during auto-scroll widened slightly so the last line of a message no
  longer sits flush against the composer's top edge.
- **Per-participant compaction control in the context meter.** The context-meter
  popover's flaky "Compact" text pill is replaced by an always-present monoline
  icon on each participant row that shifts hue by usage risk — the provider's
  own tint when healthy, orange past 60%, red past 85% — so you can trigger a
  context compaction and read each seat's pressure at a glance.

### Fixed

- **Weather-off light themes no longer show a stray sky band.** The transcript's
  blue top reveal is now keyed to an actually mounted Weather/Sky layer in each
  pane, rather than the broader visual-effects switch, so disabling weather
  restores a clean reading surface even when other effects remain enabled.
- **Long-running Kimi and Grok seats compact context safely.** Host-managed
  compaction now converges through bounded, checkpointed summary chunks instead
  of assuming one summary covered an arbitrarily large history. It compacts from
  exact prompt gaps, preserves every accepted checkpoint, fails open if a later
  chunk cannot complete, recovers seats that already crossed the provider limit,
  and keeps Grok's live process until the summary provably covers the transcript
  prefix being retired.
- **Token and cost totals count cached input exactly once.** Provider usage is
  normalized through one cache-aware accounting path, fixing inflated or
  missing totals in Codex history, Cursor external activity, Gemini/Kimi cache
  breakdowns, Agent Pool stats, close-out cards, remote projections, and the
  welcome/usage dashboards. Ensemble records now also include the prompt each
  participant actually received, so fan-out and repeated shared context no
  longer disappear from the input tally.
- **Ensemble rounds wait for detached fan-out lanes.** A serial queue draining
  no longer marks the round complete while asynchronously dispatched fan-out
  participants are still working. Late lane output lands inside the live round,
  the final lane closes it once, and an explicit Stop still cancels immediately.
- **Right-dock restoration stays quiet and session-scoped.** Remembering the
  last dock destination no longer opens the dock as a side effect, and that
  surface memory no longer leaks across app sessions.
- **Zero-setup cellular iOS pairing over Tailscale.** Pairing now advertises the
  Mac's direct `100.64.0.0/10` Tailscale relay door alongside LAN, so devices on
  the same tailnet no longer need Tailscale Serve or a WSS override to pair and
  run over cellular; Serve stays available as optional TLS defense-in-depth.
  Finder/login-item launches also force Tailscale's documented CLI mode for
  status, Serve, and auth-key commands, avoiding a stray `Tailscale.CLIError`,
  and relay changes/tests refresh the visible pairing session immediately.
- **Claude composer shell: visible Stop button on light themes.** While a run
  was active, the Claude shell's Stop glyph kept its dark-native white ink on
  the Light, Mist, and Sage themes — an invisible white square in the send slot.
  It now uses the same dark-neutral ink as the shell's other light-mode
  controls, with a dimmed disabled state and a soft hover fill.
- **The phone's git pill no longer lags the Mac.** Paired phones now ride the
  same git watcher lane as the desktop pill: while at least one phone is
  connected, the Mac lands every filesystem/run-driven git recompute (terminal
  commits, edits from other sessions or editors, branch switches) in the remote
  snapshot cache and pushes it immediately. Previously the phone refreshed only
  on its own pulls — opening a thread, foregrounding the app, a run finishing —
  so git changes with no run attached never arrived until some unrelated event
  fired. Connecting a phone also lands a fresh snapshot per workspace up front,
  and zero connected phones means zero extra watchers on an idle Mac.
- **iOS sheets render their liquid glass.** The Diff Studio, roster (and its
  nested participant editor), approval, and rename sheets all requested the
  shared liquid-glass backdrop, but their own content painted a full opaque
  canvas and default list/form fills on top, so the glass never showed through.
  Sheet-hosted content now clears its canvas and uses translucent surface washes
  (with a darker wash kept for the diff hunk grid's monospace contrast), while
  full-screen hosts (iPad split view, phone cover) and Reduce Transparency still
  get solid fills; a same-day follow-up lightened the wash further for
  readability.
- **iOS companion streaming stalls smoothed out.** A multi-part pass eliminated
  stalls and lag during active runs: full-state pushes coalesce and send only
  what changed, live thread/diff updates are capped and throttled while
  streaming, projection decoding moved off the main thread, and markdown
  rendering picked up an LRU cache. Several remaining causes of transcript
  scroll stutter during a live ensemble round — touch tracking, growing
  tool-call bursts, and media previews all forcing full-view re-renders — were
  also fixed. Net effect is a noticeably more responsive phone app while an
  agent works, with no loss of live detail.
- **iOS companion recovers stale content after reconnecting.** Coming back from
  the background or a push notification usually found the socket still
  "connected," so the app took a fast "still alive" path and served
  pre-background cached content instead of refreshing — the main cause of the
  reconnect-blank/stale-content bug. The phone can now pull a fresh copy of the
  home list and the visible thread on foreground or notification wake without
  disturbing an in-progress live turn, no longer flashes a false "no threads"
  empty state during the initial grace window (distinguishing still-checking
  from confirmed-empty, with a Check Now retry), and the Mac can now tell a
  silently-dropped phone from a merely-backgrounded one so it stops serving
  updates to a gone device and doesn't needlessly keep itself awake.
- **Transcript chronology: no more duplicated or misordered messages.** Several
  related bugs could make a tool result, an assistant reply, or a queued-run
  card render in the wrong place or twice: a tool result arriving after other
  messages could duplicate into a new stack while the original spun "running"
  forever (Codex was hit hardest); a full-turn restatement landing after a
  system card could re-append the entire answer below the card instead of just
  its new tail; and a queued card popping in between two tool bursts could make
  them visibly regroup once it resolved. All are fixed so results settle in
  their true chronological position.
- **Long-thinking traces no longer jerk the transcript.** Streaming a long
  chain-of-thought could make the transcript jump and flash: a tool row's
  estimated height scaled with the raw uncapped thinking text instead of its
  bounded collapsed viewport, and a still-growing thinking row behind a later
  system event kept missing its cached measurement, snapping between measured
  and wildly-estimated heights on every update. Both are fixed, the live
  viewport no longer remounts and flashes when the streaming window's tail
  slides past its cap, a giant thinking trace renders only its visible tail
  while streaming, and the Raw log panel caps how much of an oversized payload
  it retains per line — cutting the memory and CPU cost of long thinking streams
  without losing the meaningful head/tail.
- **Transcript auto-follow stays disengaged.** A couple of edge cases could
  silently re-engage follow after you'd scrolled up to read history during a
  live stream — a coalesced content reflow, or dragging the scrollbar itself.
  Both are now recognized correctly, so the viewport only snaps back to the live
  edge on a genuine downward scroll. The same fix shipped to iOS, where an
  automatic follow-to-bottom pass could jump the scroll position out from under
  an active drag.
- **Light-theme legibility fixes.** Several controls that referenced
  non-theme-aware or missing CSS tokens rendered dark-on-dark under the Light,
  Mist, and Sage themes and are now scoped correctly: the "jump to latest" pill
  in live activity views, the Settings roster/pool picker popover, the
  Codex/Claude approval and discovery card (text, countdown, note field, and
  buttons), and a stray navy fallback behind the side-chat composer under the
  Codex style. On iOS, roster and other glass-sheet rows that were nearly
  indistinguishable from their backdrop in Light, Alabaster, and Mist now use a
  darker row wash so cards are clearly separated again.
- **Transcript side rails no longer misposition or bleed through modals.** The
  go-to-message gutter and the participant-filter rail could render
  mispositioned on first load, correcting only after an incidental scroll; both
  now re-measure against composer/roster growth and font loading so they land
  correctly from the first paint. Because they float above the whole app,
  they're now also hidden automatically behind every full-screen dialog
  (first-launch, bug-report, changelog, sub-thread creator, work-session setup,
  Discord picker, creative approval, media preview) instead of showing through.
- **Ensemble fan-out no longer reorders or yanks the transcript.** Re-flushing a
  participant's streaming output used to strip its messages and re-append them
  at the end, shuffling the reading order; reflushes now reinsert at the
  timeline's original position. A fan-out lane that completed while the Boss or
  next serial participant was still mid-turn could leapfrog above the live
  speaker — lane placement is now anchored below the live turn. And a collapsed
  lane card's badly overestimated on-screen height was inflating the scroll
  range and snapping auto-follow into empty space below the content (a linked
  side chat had the same gap); both are fixed so the transcript stays put while
  agents work in their collapsed windows.
- **Ensemble fan-out tool no longer times out on longer runs.** The fan-out tool
  used to wait for every dispatched lane to fully finish before returning
  control to the calling agent, which could exceed the provider's MCP call
  timeout. It now returns a dispatch receipt as soon as lanes are launched,
  while results still stream into the transcript as each lane completes.
- **Fan-out result cards show their own participant's color.** Cards previously
  inherited the whole pane's accent instead of their own participant's, and
  model-spoofed providers (e.g. a different model run through Ollama) showed the
  wrong brand color; each card now themes itself after its actual participant.
- **Ensemble close-out summaries capture accurate per-participant info.**
  Close-out messages now record each participant's model, reasoning effort, and
  permission preset as a snapshot taken at the start of their turn, so editing
  the roster mid-round no longer rewrites earlier history. A participant removed
  from the roster mid-round previously vanished from the audit trail entirely;
  it's now retained with a "removed from the active roster" status so the
  close-out and round history stay complete.
- **Ensemble goals stay steered by TaskWraith, not Codex.** On Codex-backed
  ensemble threads, Codex's own native goal-tracking could run alongside
  TaskWraith's ensemble goal scheduler, risking two schedulers acting on the
  same thread. TaskWraith's ensemble goal now always takes ownership and clears
  the provider-native copy.
- **Working indicator no longer vanishes partway through a solo run.** In
  non-ensemble chats the "working" ghost cleared as soon as the first assistant
  text streamed in, but nothing turned it back on when the agent moved into tool
  use, so a run doing tool work after its first reply showed no indicator until
  it finished. It now re-arms on tool activity so the indicator stays accurate
  for the whole run.
- **Activity group collapse flicker.** Tool-call activity groups could rapidly
  expand and collapse as new tool calls arrived, producing a visible flicker.
  Collapses are now briefly debounced so a group holds still through the churn.
- **Kimi live tool-row measurement.** Fixed incorrect height measurement of
  live-streaming tool-call rows for Kimi, which could cause the transcript to
  jump or clip while a tool call was still in progress.
- **Agent questions recognized under any tool-name alias.** Some providers call
  the ask-a-question tool by slightly different names (case, spacing, or dashes)
  that weren't always normalized to TaskWraith's internal `ask_user_question`,
  so a model's question could be rejected or dropped instead of prompting you.
  Tool-name normalization now happens consistently across the MCP bridge, Codex
  routing, and Ollama's native and text-based tool calls.
- **Composer file drag-and-drop is back.** Dropping files onto the composer had
  silently stopped attaching anything after an Electron update removed the old
  file-path API; drag-and-drop attachments and the drop-zone highlight both work
  again.
- **Thread Introspection no longer freezes the app.** Opening Settings →
  Automation → Thread Introspection triggered an infinite mount-refresh-remount
  loop that pegged the renderer and hung the window. The refresh wiring was
  untangled so a panel's initial load can no longer re-trigger its own remount.
- **Completed or cancelled runs can no longer resurrect.** A late-arriving
  callback from a fallback transport attempt, a delayed process attach, or a
  stale abort controller could reactivate a run that had already reached a
  terminal state, making it appear to start running again. Terminal runs are now
  final: late callbacks are cleaned up without reviving the run or overwriting
  its state.
- **Multiview panes no longer leak each other's workspace state.** In split-pane
  Multiview, one pane's external workspace context — granted external folders,
  git status snapshots, and PR summaries — could bleed into another pane. Each
  pane's workspace state is now derived and isolated per pane.
- **Markdown tables render consistently regardless of provider.** Tables used to
  pick up the emitting model's provider accent, so the same table rendered
  differently depending on who wrote it; they now always render in a neutral
  silver. Dense tables with many columns — like the ensemble close-out's
  eight-column breakdown — also no longer squeeze and wrap their headers into
  illegible fragments, keeping labels on a single line at a fixed width with the
  existing horizontal scroller handling overflow.
- **Wide system messages no longer overflow the transcript.** A system message
  containing a wide element (such as a large markdown table) could push past the
  transcript column's edge instead of staying contained within it.
- **Codex reasoning traces render cleanly.** Codex's streamed reasoning
  summaries could show stray internal markers, and the trace rendered in the
  transcript wasn't fully sanitized; both are cleaned up so Codex thinking reads
  as prose.
- **@-mention links render as chips again.** TaskWraith's internal `agent://`
  and `ensemble-dm://` mention-link schemes were being silently blanked by
  react-markdown's default URL sanitizer, so @-mentions in the transcript
  rendered as plain unstyled anchors instead of provider-tinted chips. Those
  schemes are now allowed through, restoring the styled mention chips.
- **Cursor + Grok 4.5 reliability.** Cursor's Grok 4.5 route was rejecting
  TaskWraith's full MCP tool catalogue outright (it caps out around 80 tools); a
  curated, capped tool profile now keeps core coding/orchestration tools
  available for tool-constrained models. Separately, the assistant's text after
  a tool call could go missing entirely on Grok 4.5 routes when its post-tool
  snapshot didn't line up with the pre-tool text — that text is now preserved
  instead of silently dropped.
- **Grok recon runs no longer hard-cancel on read-only shell commands.** A
  read-only or recon Grok turn denied every shell tool call outright, and Grok
  treats a denied tool as a fatal cancellation, so asking it to "investigate
  this repo" failed the instant it tried a plain `ls` or `git log`. The
  permission gate now recognizes provably read-only shell commands and allows
  them under read-only posture while continuing to block anything that could
  write or execute arbitrary code.
- **Codex code mode works with standalone CLI installs.** Codex's "code mode"
  tool relies on a companion helper binary that ships next to the ChatGPT/Codex
  apps but not always next to a standalone `codex` CLI install. TaskWraith now
  also checks the known app-bundle locations (or an explicit path override) so
  code mode resolves either way.
- **Claude Fast Mode no longer offered on Fable 5.** Fable 5 doesn't support
  Anthropic's paid Fast mode, but the model picker still showed a Fast tier for
  it. Fast mode is now correctly scoped to only the Opus models that support it.
- **Roster Presets popover no longer runs off-screen.** A long list of saved
  presets could grow the popover tall enough to push its Save/Save As buttons
  above the top of the window. The preset list now has a capped height with its
  own scrollbar.
- **Workspace boards scroll vertically again.** Board columns taller than the
  visible area were clipped with no way to reach the cards below the fold
  because only horizontal overflow was enabled; both directions now scroll.
- **No more "0 files changed" clutter.** The composer's workspace status row no
  longer shows a changes pill when the working tree is clean — it only appears
  once there's something to review.
- **External workspace rows show their real names.** When a Full Access agent
  touches a folder outside your current workspace, the composer's
  secondary-workspace row now resolves it to that folder's saved workspace name
  when it's registered in TaskWraith, instead of the raw folder name.
- **Welcome-screen composer centers correctly.** The welcome composer column
  (General, Workspace, Workflow, Shared, and their Ensemble variants) was
  rendering off-center rather than at the shared width used elsewhere, because
  its layout grid lacked an explicit column track; it now centers to match the
  started-transcript composer, and the gap to the 90-day activity heatmap below
  was tightened so the taller Workflow composer has room before the two collide.
- **iOS Fast/thinking toggle no longer resets unexpectedly.** Approving a
  proposed plan, or sending a composer prompt while a run was already active,
  could silently force Fast off and reset Kimi's thinking mode regardless of the
  thread's actual settings. Both paths now carry your Fast and reasoning
  selections through correctly, including threads that don't yet have a cached
  model card.
- **iOS reasoning labels, tool icons, and multi-step reasoning match Electron.**
  The collapsed reasoning chip routed every provider through generic ladder
  vocabulary ("Light", "Extra") and showed nothing for Kimi; labels now branch
  per provider the same way Electron does (Codex "Light"/"Extra High", Claude
  "Low"/"Extra", Kimi "Thinking" when on), which also corrects the model picker
  and Roster rows. The transcript tool-call glyph resolver, which had drifted so
  GitHub PR/CI/merge, background processes, launch/IDE-open, fan-out, canvas,
  web-fetch, and several brokered MCP calls fell through to a generic wrench,
  now mirrors Electron's tool-family mapping. And a multi-step turn that
  reasoned between several tool calls kept only the final reasoning segment on
  iOS — every segment is now concatenated in order.
- **iOS close-out row now appears before its Task-complete card.** An ensemble
  round's close-out summary could render after the round's
  Task-complete/run-summary card because it wasn't tagged with the round it
  belonged to; it's now correctly ordered ahead of the card, matching desktop.

### Security

- **Async delegated workers cannot inherit Trusted Session.** Worker runs carry
  a capped, signed snapshot of the invoking run's permission posture and
  external-path grants, with their run identity bound before dispatch. A
  background worker therefore cannot silently inherit host-level authority from
  its parent, while lower in-scope permissions remain explicit and auditable.
- **Closed a cross-instance MCP write path.** A mutating MCP tool call could
  execute against the wrong TaskWraith instance — for example, a dev build's
  write landing in the release app — via stale registrations or an unrouted
  fallback. Mutating calls now require an explicit run/chat route whose caller
  workspace matches the resolved run's workspace, and stale TaskWraith MCP
  registrations left behind by Grok are swept up automatically.
- **Ensemble participant permission raises go through the same confirmation
  gate.** Raising an ensemble participant's permission preset (for example
  Read-Only/Recon to Workspace Write) from the composer picker used to apply
  silently, while the identical raise in a solo chat warned first. Participant
  raises now route through the same two-tier elevation flow — a confirmation
  sheet with an acknowledgement gate — so every permission increase in an
  ensemble thread gets checked. Lowering a preset still applies immediately, and
  Trusted Session keeps its own dedicated confirmation sheet.
- **Prompt-injection defense for Apple Foundation Models summaries.** The
  features that summarize run telemetry with Apple Foundation Models (close-out
  summaries and run analysis)
  now run their output through a deterministic echo guard: if the model's
  response verbatim-echoes text drawn from agent/tool output rather than
  composing its own summary, TaskWraith treats it as a hijacked response and
  withholds it, falling back to the deterministic summary. This closes off a
  class of attack where text embedded in commit messages or tool output tries to
  get the local model to parrot it back as "analysis."

### Accessibility

- **Finer app-size control on iOS.** The app display-scale setting now offers
  five steps in each direction (60% to 150%) instead of just one, letting you
  dial in text and UI size more precisely. Existing saved choices are
  unaffected.

### Removed

- **Redundant internal transcript notices.** Legacy queued-run request cards,
  per-run crash-recovery notes, steer-handoff notes, and retired Gemini
  capacity/command-bridge notices no longer interrupt the conversation. Their
  meaningful state remains available through the queue, activity, recovery, and
  provider-status surfaces that actually own it.
- **Duplicate workspace pickers removed from the welcome screens.** The "Work in
  folder" row of recent-workspace chips on the solo, ensemble, and workflow
  welcome screens duplicated the workspace switcher already in the composer's
  bottom bar and has been removed from all three. The ensemble welcome screen
  also drops the ordered provider chip chain below its copy, which duplicated
  the speaking-order information already shown in the composer's chip strip;
  participant editing still happens from that chip strip.
- **iOS composer orchestration-mode chip removed.** The orchestration-mode chip
  in the iOS composer was pulled out along with its supporting view code,
  simplifying the composer bar.

### Documentation

- **First-launch guidance matches the 1.8 permission and orchestration model.**
  Onboarding now distinguishes General chats from workspace-scoped coding,
  names Workspace Write and lane-scoped Trusted Session accurately, documents
  `/goal`, current Fast-capable model families, and inspectable delegated-worker
  returns, and describes provider context isolation rather than implying a
  shared provider session. The iOS guide now points workspace access to the
  current Settings → Workspaces control and covers its 1.8 thread-management,
  scheduling, export, and Ensemble seat controls.
- **How-to manual gains verified screenshots and corrected permission docs.**
  The in-app how-to manual now embeds 59 of its 83 planned screenshots, each
  visually checked against the feature it documents, with the remaining
  dynamic/onboarding-only shots tracked for later. The permission-preset pages
  were corrected to match the live app: the composer picker's only elevation
  confirmation is the Trusted Session sheet, and the current preset list is Plan
  / Read-Only-Recon / Default Approval / Workspace Write / Trusted Session.

## 1.7.9 - 2026-07-07

### Added

- **iOS performance pass.** The companion app caches MarkdownLite blocks by text
  and participant signature, resplits streaming Markdown only when a paragraph
  boundary crosses chunk edges, gates the composer rim-chase idle animation behind
  shell visibility / active run / Reduce Motion, replaces the 90-second git-status
  poll in the diff pill with event-driven refreshes, shares a single approval
  countdown ticker across attention rows, and memoizes adjacent tool-row grouping.
  Long ensemble threads should scroll and stream more smoothly while using less
  battery.
- **Liquid-glass sheets and subtler titles on iOS.** Sheets now use a new
  `twSheetLiquidGlass` chrome with three tiers: opaque under Reduce Transparency,
  native `glassEffect(.regular)` on iOS 26+, and an ultra-thin material fallback
  with the same dual-stroke rim as the desktop composer. `TWPrincipalTitle`
  replaces heavier inline navigation titles in Diff Studio, Files, the roster
  sheet, and thread covers.
- **iOS transcript parity refinements.** Settled rows show a typographic model
  chip parsed from the same single-source speaker split as the label, so they
  never disagree; ensemble yield/skip system rows render seat names from the host
  projection; footer timestamps use a static cached formatter; leading marks drop
  to 14 pt; and a 760 pt centered reading column improves iPad readability.
- **iOS Settings cleanup.** Mobile Settings shrinks from 14 tabs to 9: empty or
  duplicated read-only tabs are removed, Safety & Privacy and About merge into
  one honest "About & Privacy" tab, and the default landing tab is Appearance.
- **Deterministic ensemble participant seeding.** Adding a participant to an
  ensemble now seeds provider, model, and reasoning defaults from stable
  per-provider snapshots instead of volatile live catalogs, so rebuilt rosters
  match.
- **Queued-message Steer menu and blackboard nudge (ensemble).** The queued
  message Steer button on desktop is now a small menu: **Steer now** dispatches
  immediately, while **Add to Blackboard** consumes the message into a shared
  note without interrupting the round. Each seat's briefing also nudges it to
  re-check unread blackboard entries before wrapping up.
- **Ensemble Boss goal management.** The Boss/Captain orchestrator can now set,
  update, clear, and query the active thread goal inside ensemble rounds.

### Fixed

- **Ensemble participant ordering on iOS and Mac.** Round `participants` arrived
  in speaking-queue array order while the configured roster used slot order; both
  the host projection and iOS `displayParticipants` now sort by `(order,
participantId)` so transcript, mention, and chip-strip surfaces stay aligned
  after mid-round roster edits.
- **iPad transcript scrolling restored.** A layout regression from the iOS parity
  work broke scroll-to-bottom and upward scrolling on iPad; the detail view now
  keeps correct content bounds and the follow-pin stays deferred to the next
  runloop.
- **Residual fan-out duplicate windows.** Review-wave and target-resolution paths
  could open duplicate fan-out windows; the orchestrator now closes them
  deterministically.
- **Composer git snapshot cache.** The Mac bridge routes composer git snapshot
  refreshes through the shared cache, cutting redundant git-status work.
- **Transcript scroll-up yank.** Streaming follow no longer snaps the viewport
  back to the live edge while you are scrolled up to read history.
- **Tool/thinking viewport persistence and chronology.** Live tool/thinking
  viewport expansion persists across remounts, and CLI thinking traces are
  segmented chronologically.
- **iOS projection aliases and hydration.** Oversized remote projection frames
  are trimmed before they hit the relay payload budget, and aliases are preserved
  so rows, ensemble metadata, and composer context stay attached to the selected
  chat.

## 1.7.8 - 2026-07-06

### Added

- **Queued messages → Blackboard.** The queued-message Steer button on desktop
  is now a small menu: **Steer now** (unchanged — interrupts the round and
  dispatches immediately) or **Add to Blackboard** (consumes the queued
  message into a user-authored blackboard note the panel sees next turn,
  without interrupting the round). Ensemble chats only; solo queue rows keep
  the plain Steer button.
- **iOS queued-message bubbles.** Queued messages moved out of the cramped
  composer above-row into dashed "Queued #n" bubbles at the transcript tail
  (Claude-app style), each with a 3-dots menu: Steer now / Add to Blackboard
  (ensemble) / Edit / Remove. The side-chat mini composer keeps its compact
  stack and the round HUD keeps its queued-count pill.
- **Blackboard unread nudge.** Participants who post but never read: each
  seat's briefing now calls out how many in-scope blackboard entries are new
  to that seat ("N of these are new to you…") and reminds it to re-check the
  board via `blackboard_read` at wrap-up. Quiet when everything is already
  seen; resumed turns keep the existing unseen-only delta.
- **GPT-5.6 Sol / Terra / Luna un-gated.** The GPT-5.6 trio is now selectable
  and runnable in the Codex model pickers (composer, ensemble rosters, paired
  iOS picker) under concrete ids `gpt-5.6-sol`, `gpt-5.6-terra`, and
  `gpt-5.6-luna`, with Max reasoning on Sol. Launch-day safety posture is
  unchanged: dispatch preflight still verifies the id against the live Codex
  `model/list` and blocks with "Requires OpenAI preview access" until OpenAI
  serves the model, and GPT-5.6 runs keep the stricter preview-risk approval
  presets until eval confidence.

### Fixed

- **Transcript scroll-up yank.** Automatic follow snaps no longer pull the
  viewport back to the live edge when you scroll up to read history during
  streaming. The scroll hook now checks live `scrollTop` movement before any
  layout-effect or resize re-pin, closing a race where stream deltas could snap
  before the scroll listener recorded your upward gesture. Pinned-at-bottom
  streaming follow is unchanged.
- **iOS transcript hydration.** The Mac bridge now avoids sending oversized rich
  remote-projection frames that could exceed the relay's payload budget after
  the phone had already received the lightweight chat list. Oversized projection
  snapshots fan out through the existing single-envelope channel, and large
  thread snapshots are trimmed to a safe latest-row window instead of leaving
  mobile detail screens stuck on "Loading transcript from your Mac...".
- **iOS thread detail refreshes.** Mobile detail views now re-request transcript
  snapshots when a metadata-only snapshot says history exists but contains no
  rows, and Mac-side request handling avoids races where an early request could
  be ignored before the bridge connection was ready.
- **iOS projection aliases.** Remote thread snapshots now carry the aliases the
  Swift client expects, keeping transcript rows, ensemble metadata, and composer
  context attached to the selected chat.
- **iOS compact composer.** The mobile composer again collapses both the
  above-row controls and the footer telemetry rail when the keyboard drops,
  while preserving the compact diff access affordance.
- **iOS Ollama brand parity.** Participant health cards now repair generic
  Ollama display stamps with model-specific branding, so Laguna renders as
  Poolside on mobile like it does on desktop.
- **Windows CI portability.** Release/test scripts avoid POSIX-only assumptions
  that broke the Windows lane.

## 1.7.7 - 2026-07-06

### Added

- **Thread Introspection — memory promotion (read-only MVP).** A retrospective
  layer scans recent threads and runs, harvests evidence (run events, approval
  friction, message feedback, correction heuristics), and produces reviewable
  **Memory Proposal Packs** with scoped, cited lessons (preferences, failure
  modes, repo conventions, provider hints, skill patches, bugs, do-not-repeat
  notes). **Settings → Automation → Thread introspection** supports a manual
  24h run, proposal review (approve/reject), evidence citations, and a daily
  **Enable** toggle for read-only scheduled packs. Distinct from per-run
  Evidence Packs and ensemble Blackboard. See `THREAD_INTROSPECTION.md`.
- **Thread Introspection — apply phase 1 (repo conventions).** After approval
  through Settings or the gated MCP review tool, eligible `repo_convention` and
  `do_not_repeat` proposals can be applied through Settings/IPC to the workspace
  **RepoConventionIndex** via
  `applyMemoryProposal` (stable `intro-{proposalId}` entries, apply receipt on
  the proposal). **Blocked in phase 1:** skill/instruction file writes,
  `skill_patch`, `bug`, `preference`, `provider_hint`, and `failure_mode`.
  Skill patches remain review-only until a later Skill Patch Manager with diff
  preview and rollback. See `THREAD_INTROSPECTION.md`.
- **Thread Introspection — MCP trigger and review tools.** Agents can now use
  `tw_introspection_run`, `tw_introspection_list`, `tw_introspection_read`, and
  `tw_introspection_review` to create, inspect, and review proposal packs from
  chat. The MCP surface intentionally has **no apply tool**; applying approved
  proposals remains gated through the Settings/API flow.
- **Thread Introspection — decay and supersede lifecycle.** Store-level helpers
  can now supersede one memory proposal with another, expire past-due proposed
  items, and preserve bidirectional provenance links. Review surfaces can set
  expiry status/metadata, but supersede and automatic due-expiry callers remain
  internal and no automatic lifecycle policy is exposed yet.
- **Ensemble roster import/export.** Settings → Ensemble Roster can now save,
  import, and export full roster presets as portable JSON so teams can swap
  task-specific ensembles between installs. Imported/exported rosters preserve
  participant shape without carrying live Trusted Session authority.
- **iOS Ensemble parity.** The companion app can create/switch Ensemble chats via
  the same chat-kind bridge as desktop, repairs thread-list/task-card metadata
  when older Mac projections are sparse, and keeps ensemble status visible in
  the mobile shell.
- **Boss controls.** Bounded Boss control tools add quota reset summaries,
  timeout expiry, user-response tracking, participant summons, and MCP coverage
  for controlled multi-agent orchestration.
- **Agent-pool and tool icon expansion.** The agent-pool icon catalog now covers
  more workflow/tool families, including Diff Nice and release/CI-oriented
  glyphs.

### Changed

- **Trusted Session replaces ambiguous YOLO trust.** Full local authority is now
  granted per chat or per ensemble participant lane, not globally to every
  participant in the session. Workspace Write is accented orange and Trusted
  Session/Full Access is accented red in the picker and composer chip.
- **Release-class shell posture is narrower.** Generic release shell commands no
  longer receive blanket release approval; explicit publish/signing receipts
  still carry their own authority.
- **Live activity attribution is clearer.** Tool-call and thinking-trace stacks
  show participant-style speaker headers, preserve model/reasoning boundaries,
  and avoid rendering stale historical run cards in the transcript path.
- **Composer and workspace controls are denser and steadier.** Git/worktree
  rows, utility popovers, goal/plan popovers, diff counters, external-path rows,
  and secondary workspace chrome were tightened for repeated operational use.
- **Release packaging checks are more stable.** Gate A packaging excludes local
  Cursor workspace state from the app bundle, reduces fixture IO, and keeps
  optional macOS dependency installation scoped to the universal build path.

### Fixed

- **iOS thread-list recovery.** Task-card fallbacks, `chatKind` repair, and
  metadata snapshot merge keep companion lists aligned with desktop state after
  older or partial broadcasts.
- **MCP bridge write hardening.** Safe-write paths and tool alias classification
  better distinguish reasoning traces, shell/search aliases, and write-capable
  bridge operations.
- **Grok/Cursor composer glow parity.** Provider aura styling now matches the
  current composer shell for Grok and Cursor.

## 1.7.6 - 2026-07-05

### Added

- **Prompt caching guarantee tiers.** Settings → Providers → Prompt caching shows
  per-transport posture (Guaranteed / Automatic / Best effort / Unsupported) with
  optional diagnostics when providers report cache read/creation tokens. Controllable
  API/BYOK paths honor policy modes (`off` / `auto` / `explicit`); opaque CLI
  transports remain best-effort only.
- **Universal forks.** `/fork` and thread fork actions use a provider capability
  summary: **native fork** on Codex (`thread/fork`), **emulated fork** (isolated
  sibling chat with duplicated transcript) on other live providers, with clear
  native vs emulated labeling.
- **Worktree and branch orchestration.** Runtime profile `workspaceMode:
worktree` resolves to git worktree lifecycle at run launch. The composer
  above-row branch control opens a popover to list branches, create a branch,
  checkout, and create/select/remove worktrees with dirty-tree guards.
- **Thinking trace actions.** Reasoning traces in the activity stack gain
  copy-friendly actions consistent with other tool cards.
- **Provider thinking summaries.** Assistant turns can surface compact thinking
  summaries where the provider exposes reasoning metadata.

### Changed

- **Cache usage telemetry.** Model Usage and prompt-cache diagnostics surface
  cache read/creation tokens when providers report them, including on implicit
  caching transports TaskWraith observes but does not control.
- **Run summary diff stats.** Diff stat chips align with the current evidence-pack
  presentation.
- **Composer shell polish.** Mic affordance and provider-row aura refinements on
  the composer chrome.
- **Sidebar workspace hierarchy.** Startup layout for nested workspace trees is
  tidier and less jumpy on first paint.
- **iOS run details token table.** Token summary layout simplified on the companion
  run-details screen.

### Fixed

- **Branch popover readability and placement.** The composer branch/worktree
  popover reuses the Model/Reasoning picker frosted-glass chrome and opens above
  the trigger by default so it no longer overlaps the picker row below.
- **Grok and Cursor thinking traces.** Incremental thinking deltas preserve
  whitespace and word boundaries instead of trimming each chunk before append.
- **Brief mention overlay scroll sync.** Ensemble brief @-mention overlays stay
  aligned while the transcript scrolls.
- **Release-class shell commands.** Approved release workflows (`git push`,
  `git_create_pr`, and related host commands) bypass redundant shell blocks after
  explicit user approval.

### Documentation

- New guide: `SESSION_AND_WORKSPACE.md` (caching tiers, forks, worktrees).
- Architecture and Advanced Optional Setup cross-links for BYOK caching caveats.

## 1.7.5 - 2026-07-05

### Added

- **Agent Pool icon colour controls.** Hue and brightness sliders stay visible for
  seed, asset, and named icons — not only after Shuffle — with editable Hex and
  RGB fields for precise picks. When **Tint icon** is on, your chosen colour
  overrides pre-baked asset hues; when off, the preview stays monochrome while
  the colour fields still show your last pick.
- **Agent Pool leaderboard.** Settings → Agent Pool now includes a sortable
  leaderboard table (styled like Model Usage) ranking pooled agents by runs,
  threads, tokens, tool calls, edits, work time, ensemble stage/role, and last
  active. Stats accumulate forward from saved ensemble runs.
- **Transcript participant filter rail.** Ensemble transcripts gain a compact
  filter rail so you can focus on one participant's messages without losing
  round context.
- **Add selection to composer prompt.** Highlight transcript text and send it
  straight into the composer as quoted context.
- **Composer voice input.** Pick a microphone source and dictate locally into
  the composer; macOS Speech recognition fills the prompt without sending audio
  from the Mac.
- **Ensemble brief presets.** Edit reusable brief presets from Settings and
  update them mid-round via a new `ensemble_brief` MCP tool.
- **Stacked fan-out working indicators.** Parallel fan-out lanes now show a
  clearer stacked busy state while seats are running.
- **Plugin contributions surface.** Activated plugin capabilities, tool bundles,
  local services, workflow templates, connector secret setup, health probes, and
  launch runners are wired into Settings and the new-workflow menu, with review
  gates before risky activations.
- **Sketch canvas tooling.** Agents can open a persisted sketch canvas for
  lightweight markup workflows.
- **Poolside Laguna (Ollama).** A new local-model preset joins the Ollama catalog.
- **Full thinking traces.** Extended reasoning traces are surfaced where the
  provider exposes them.
- **Compact collapsed model-usage grid.** With the sidebar collapsed, model usage
  condenses into a tighter grid layout.

### Changed

- **Fan-out transcript grouping.** Parallel fan-out activity rolls up into grouped
  cards instead of scattering individual lane messages through the thread.
- **Ensemble send queueing.** Sends issued while the orchestrator is busy route
  through the ensemble queue instead of racing the active turn.
- **Solo assistant labels.** Single-provider chats label assistant turns with
  provider identities rather than generic placeholders.
- **Workspace board creator.** Creating a board opens from a main-pane sheet
  instead of a sidebar-only flow.
- **Sidebar rhythm and composer tabs.** Section spacing is normalized; tucked
  composer tabs cap at 850px so wide monitors do not sprawl.
- **Ensemble chars slider polish.** Glass styling refinements and removal of
  noisy warning hints on the orchestration row.
- **Ollama branding.** Mentions, health cards, and iOS working labels carry
  consistent Ollama identity.
- **Provider tools catalog.** The tools reference is reorganized for easier
  discovery.

### Fixed

- **Agent Pool tint precedence.** Legacy baked accents no longer win over user
  hue/brightness when tinting is enabled.
- **Settings roster brief editor width.** The ensemble brief editor no longer
  overflows its panel.
- **Workflow quick-create from general chats.** Quick workflow creation works
  from non-workspace threads again.
- **Participant filter rail alignment.** Underfilled filter rails bottom-align
  cleanly against the transcript edge.
- **Completion-claim warnings retired.** Stale completion-claim transcript
  warnings are removed in favour of the current evidence-pack flow.
- **Active run provider labels.** In-flight runs show the correct provider name.
- **Ollama health card brand fallback.** Missing brand metadata no longer leaves
  a blank card.

## 1.7.4 - 2026-07-04

### Added

- **Mid-thread ensemble toggle.** Top-level chats can now flip in place between
  single-provider and Ensemble mode on the same chat, preserving transcript and
  run history. Solo → Ensemble seeds a single participant from the current
  provider instead of recreating the thread, and Ensemble → Solo collapses back
  to a canonical provider — defaulting to the current Boss participant so the
  thread keeps its lead voice. The toggle is available on started threads when
  idle and stays disabled while a turn is active.
- **Ensemble blackboard — a shared scratchpad for your agents.** Participants can
  now post durable, bounded shared-memory entries (decisions, verified facts,
  open risks, do-not-repeat notes, concise notes) that every seat sees as a
  compact digest instead of re-deriving the same facts each turn. Agents get
  `blackboard_post` / `blackboard_read` / `blackboard_delete` tools with per-seat
  "seen" tracking, entries carry a round / session / chat lifespan, and the whole
  board is browsable — with its unseen/seen state — from the Pins panel.
- **Ensemble fan-out controls, refined.** The orchestration-row Fan-Out control is
  clearer to steer, and a parallel writer wave now lands as a single **Fan-out
  result card** that gathers each seat's contribution in one place instead of
  scattering them down the transcript.
- **Live seat-compaction progress.** When an Ensemble seat approaches its context
  ceiling, you now see its compaction happening live — an in-progress indicator
  on the participant and a boss-facing cue — rather than only a card after the fact.
- **File-change hover diffs.** Hovering a changed file in a run now previews a
  compact per-file diff summary (added / removed line counts and the change
  shape), so you can gauge what a step touched without opening the editor.
- **Transcript rail reading lens.** The user-message marker rail now carries a
  slide-rule-style "lens": a frosted carriage whose height shows how much of the
  thread is on screen and whose position tracks your scroll. Ticks it has swept
  past settle into an "inked" spent state, marking the done/upcoming boundary as
  a second, colour-independent cue.
- **Rail jumps now glide.** Clicking a go-to-message tick or the ↑ / ↓ arrows
  animates the transcript to the target (distance-scaled, eased) instead of
  teleporting. Any wheel / touch / key input mid-glide cancels it instantly, and
  reduced-motion settings restore the instant jump.
- **Collapsed rounds keep their rail markers.** In Ensemble chats, user prompts
  hidden inside a collapsed round card still appear on the go-to-message rail,
  anchored at the round's header; clicking one auto-expands the round and glides
  to the prompt.
- **Quick controls survive collapsing the sidebar.** Hiding the workspace sidebar
  now surfaces a bottom-left vertical glass pill with the sidebar footer's quick
  controls — Settings, Approvals, Shares, and Devices — each opening the same
  popover as its sidebar counterpart, with the same pending/collaborator/device
  glows.
- **iOS: richer notification banners.** Turn-complete and status banners on the
  companion carry more context at a glance, while genuinely noisy remote
  notifications are dialled back so the ones that arrive are worth reading.

### Changed

- **Provider / model / reasoning switching no longer stops at first send.** In
  normal chats, the composer provider and model / reasoning pickers stay usable
  after a thread has history. Idle changes apply immediately; while a turn is
  active they queue and apply at turn end. The same-provider case keeps the live
  session; only a genuine provider switch resets provider-linked session state.
  The iOS companion mid-thread switch got the same session-hygiene treatment.
- **Continuous-mode ensembles keep going on their own.** A Continuous round no
  longer stops the moment agents stop explicitly handing off. When the roster
  drains with an active goal, TaskWraith re-dispatches another pass automatically
  — up to the handoff-turn budget — and stops cleanly when the goal is completed,
  blocked, or paused, when the hop budget runs out, or when a round makes no
  progress.
- **Ensemble roster is easier to shape.** The old minimum-two-participant floor is
  gone, so you can pare a roster down freely, and collapsing or reworking the
  roster no longer discards participants you meant to keep.
- **Guest participants removed.** The older Guest helper path has been removed from
  desktop, iOS, bridge, and live docs. Historical guest transcript rows remain
  render-safe and inert.
- **Corner-pill polish.** The bottom-left column pill's dividers span the full pill
  width and its icons are larger. Active pill buttons swapped the old
  left-weighted blue gradient — whose near-white glyph vanished on light themes —
  for the neutral glass blob + hairline ring the hover state already used.
- **Quieter sidebar and calmer flourishes.** The sidebar's model-usage heatmap was
  retired, the masthead and New button line up with the brand row, transcript
  item separators read as a softer silver, and the sky-diff easter egg is pared
  back to just its drifting +/− line counts.

### Fixed

- **Priority @-mentions reach the Boss even after they've spoken.** Directing a
  round back to the Boss — or the acting Captain when the Boss is away — after
  that authority had already taken its turn printed a "takes routing priority"
  note but then silently dropped the route. The authority is now genuinely
  re-summoned (bounded by the handoff budget so it can't loop), and when a
  re-summon truly can't be delivered the note reports the real reason.
- **Dedicated writers fan out in parallel again.** Two round-start gating bugs let
  stage reviewers and read-only workers falsely veto a parallel writer wave,
  forcing writers back to a slower serial pass; parallel writer fan-out now runs
  when it's warranted.
- **Ensemble steering and recovery hardened.** A steer issued during a parked
  window is now honoured, zombie dispatch after a cancel is stopped, and an
  ensemble participant recovered after an app restart is labelled as itself
  rather than mislabelled as a solo run.
- **Stale run-queue rows no longer linger.** Active-run queue entries left behind
  by a finished or interrupted run are suppressed, so the queue reflects what's
  actually running.
- **Chat titles and summaries stay honest.** Chat-list summaries are validated
  against each chat's own file so a title can't drift away from its conversation,
  index churn is throttled to keep the list steady, and session checkpoints
  persist more reliably across compaction.
- **A pending question now sits at the live tail.** In Ensemble chats an
  `ask_user_question` card could strand itself above the speaker; it now pins to
  the bottom of the live conversation where you'd expect to answer it.
- **Rail no longer bleeds under the composer.** With the workspace sidebar
  collapsed, the go-to-message rail could overlap the floating composer's left
  edge; it now anchors to the leftmost mounted lane, stays fully to the
  composer's left, and re-measures when layout transitions settle.
- **Settings is reachable with the sidebar collapsed.** Opening Settings while the
  sidebar was hidden left no tab navigation and no "Back to app"; the sidebar slot
  that hosts the Settings nav now force-mounts for the takeover and slides back
  out on close, without touching the user's collapsed preference.
- **Right-dock panels no longer stack from the top pill.** The rim buttons (Run
  rail, Media, Notes / Pins, Terminal, File editor, Inspector) route through the
  dock's exclusive lifecycle: opening one surface replaces the previous, and
  closing the active surface collapses the whole dock in a single click.
- **Remote approvals that over-shoot the offered tier are honoured.** Tapping
  "Accept for workspace" on an iOS approval that only offered a narrower accept no
  longer silently drops it; the accept is down-clamped to the strongest offered
  tier and the command actually runs.

### Security

- **Roster permission changes respect the workspace auto-edit gate.** Setting an
  ensemble participant to an auto-edit-tier posture (workspace-write or full
  access) from a remote device now requires the workspace to permit auto-edit,
  closing an escalation path that bypassed the gate the composer already enforces.
- **Cursor native shell and writes unlock only under a real Full access grant.** A
  write-capable Cursor run keeps its native shell / write deny-list — routing
  through the TaskWraith broker — unless it's running under a genuine, signed Full
  access grant, matching how Codex full-access is treated.

## 1.7.3 - 2026-07-03

### Fixed

- **Full Access agents can build, sign and ship.** A Codex agent running under
  the **Full access** permission preset now launches without the workspace
  sandbox (`danger-full-access`) instead of being confined to the repository.
  Under the previous `workspace-write` confinement it could not reach the login
  keychain (code-signing identities), `~/Library` caches (SwiftPM / DerivedData),
  or paths outside the workspace — so an approved release task (iOS
  archive / notarize / TestFlight upload) failed at signing even after the user
  approved it. The sandbox now drops **only** for a genuine, signed Full access
  grant; every other run stays workspace-confined, and a global "deny shell
  commands" setting still overrides it.

### Added

- **iOS: grant Full access from your phone.** The iOS participant permission
  picker now offers **Full access**, matching the desktop permission picker, so
  a phone-driven ensemble participant can be given the full-access posture that
  lets it build, sign, and ship.

## 1.7.2 - 2026-07-03

### Added

- **iOS ensemble orchestration parity.** The iOS companion can now adjust
  ensemble controls that were previously desktop-only: designate the
  **Captain** (second-in-command who steps in when the Boss is unavailable),
  switch between **Turn** and **Continuous** mode, set the **max handoff
  turns** (hop limit) for continuous rounds, choose the **Fan-Out** policy
  (Off / Read / Write, where Write resolves to the Boss-gated or
  user-preflight writer lane), and set the **shared-transcript character
  budget**. Each change round-trips to the Mac and takes effect on the next
  round.

### Changed

- **Question routing.** The agent runtime preamble now steers agents to the
  TaskWraith `ask_user_question` tool instead of a provider-native question
  prompt, which silently auto-resolves without reaching the user in this
  harness (desktop or the iOS companion).

## 1.7.1 - 2026-07-03

### Added

- **Context compaction, made visible.** Solo Claude and Codex chats now show a
  glass compaction card when a context reset completes or fails, and the
  composer context donut grows a pressure state (amber at 80%, red at 95%) with
  a **Compact context now** button once a linked session is under pressure.
  `/compact` stops being a cosmetic prompt template and dispatches a real
  provider-native compaction, falling back to the template only for busy or
  session-less chats. Overflow errors get a named remedy hint instead of a raw
  wall of provider text.
- **Ensemble seat compaction.** Long-running Ensemble seats no longer stall at
  their context ceiling. Each participant carries a rolling summary, the
  orchestrator materializes per-seat compaction cards and boss-facing pressure
  cues, and a post-round auto-trigger keeps Claude, Codex, Cursor, Kimi, and
  Grok seats healthy across a long session with a cooldown so it never thrashes.
- **Ensemble stage roles.** Participants can now be assigned a **scout**,
  **worker**, or **reviewer** stage. Reviewers wait for the writers instead of
  running against work that does not exist yet, then run together in a closing
  **Review wave** once only reviewers remain. Stage roles round-trip through
  roster presets, Boss roster edits, and the iOS Roster page picker.
- **Message feedback.** Assistant messages now take a thumbs-up / thumbs-down
  from the action row or right-click menu, with optional reason chips on a poor
  rating. Votes persist with the message and roll up into per-model casting
  summaries in Settings, laying the groundwork for recasting a weak answer with
  a different model.
- **Redesigned right dock.** The two-tier glyph strip is replaced with a clean
  surface switcher: a slim header whose active-surface button opens a grouped
  Session / Work / Inspect popover, the Inspector's sub-views regain text
  labels, and a ⌘K command palette searches across every dock surface. The
  active surface is now remembered per chat, and the iOS companion mirrors the
  per-thread inspector memory.
- **Agent Pool gets its own page.** The reusable Agent Pool moves out of the
  foot of the Ensemble Roster tab into a dedicated **AI & Providers -> Agent
  pool** settings page, so it has room to grow and is no longer squashed under a
  large roster. The roster tab keeps its per-participant _Save to pool_ action.
- **Projects sidebar, finished.** The Projects tab added in 1.7.0 gets a full
  polish pass: archived member chats stay visible with an **Archived** chip,
  expand state persists, chat rows drag straight onto a project, search is truly
  scoped per tab, and the whole tablist is keyboard- and screen-reader-navigable.
  A `migrateProjects()` step means schema drift no longer drops project data.
- **Collaboration contribution rules.** Shared chats can now carry a contribution
  preset (read-only, comments, request host action, or auto-draft). Collaborators
  on an enabled share can submit a structured **action request** that goes to the
  host for review and is never dispatched to a provider, optionally pre-filling
  the host's composer as an external-untrusted draft. A bounded, redacted
  collaboration audit log records share, invite, and contribution events.
- **Collaborator reconnect.** A dropped collaborator can rejoin their last shared
  chat with a pinned, encrypted identity — no fresh invite token and no repeated
  safety-number compare — while still signing fresh session keys every reconnect.
  Reconnection survives host restarts; revoked participants stay locked out.
- **Clickable tool-call file paths.** File paths in tool-call rows are now
  clickable and open directly in your editor, with a hover preview. The
  user-message transcript rail also gains a scroll-spy highlight, a progress
  track, and a hover bulge for moving between prompts in a long conversation.

### Changed

- **Local models follow the standard permission role.** Ollama's bespoke
  tool-control tier ladder is retired. Local models now get the full tool
  surface and obey the same Plan / Read-Only / Default / Full Workspace Access
  role as every other provider, governed at the shared approval gate. Read-only
  web search and fetch are now permitted under Read-Only and Plan for all
  providers, so a local model can finally search the web in a General chat.
- **Managed-enterprise readiness.** The B5 items previously tracked as pending
  have now landed: scoped and redacted audit-bundle export with signed
  verification receipts, managed-policy loading and clamps (settings, update,
  safety, bridge, MCP, and user-MCP allowlisting), encrypted storage for MCP and
  runtime-profile secrets, and dispatch receipts stamped through the queue and
  scheduled-run lifecycle. The claim stays deliberately bounded to local safety
  plus partial managed policy and redacted audit export — no SSO/SCIM, SIEM
  integration, WORM or append-only export, or organization-wide retention is
  implied.
- **Claude/Codex-parity scroll follow.** Lock-to-bottom now behaves like the
  Claude and Codex apps: a **Jump to latest** pill appears while a single answer
  streams into view, the jump reliably re-locks even as content grows mid-flight,
  sending a prompt while scrolled up re-arms follow, and any upward gesture always
  wins.
- **Sidebar running vs. selection.** A running thread now shows a slow-pulsing
  monoline "ghost" mark, and the accent rim is reserved strictly for the selected
  thread — the two were nearly indistinguishable before. Each sidebar section
  previews its first few threads with a _show more_ affordance, and on macOS the
  corner-controls pill clears the window traffic lights when the sidebar is
  closed.
- **Ensemble roster controls.** Orchestration controls move onto a labeled
  roster-presets second row, the participant chip strip reflows into balanced
  rows of five, and the roster cap is raised from 18 to 20. The composer's
  Ensemble toggle moves to the footer.
- **Persistent Grok seats and slimmer resumes.** Per-seat Grok ACP sessions and
  slimmed resumed-seat turn prompts are now enabled by default, trimming repeated
  context on long multi-turn Ensemble rounds.
- **Composer polish.** Diff counters animate as they change, cost estimates line
  up with the remote projection shown on the companion, and working-text glow is
  softened.

### Fixed

- **Ensemble reliability.** A cluster of round-lifecycle fixes: the composer and
  queued-row **Steer** now act on the first click, queued-row Steer and Delete
  recover after an app restart, seat changes hand over cleanly and preserve their
  stage role, duplicate yield-activity rows are removed, and a clean exit with
  streamed content finalizes as _answered_ instead of hanging.
- **Startup opens a fresh chat.** Launch no longer restores the most recent
  global chat into a stale, un-hydrated transcript. The app now opens a fresh
  single General chat on your default provider every time; workspaces and
  ensembles remain one click away in the sidebar.
- **Right-dock resizing.** The inspector divider resizes reliably again, and the
  dock's surfaces are now mutually exclusive so opening one no longer leaves
  another stranded behind it.
- **Local tool-call repair.** The Ollama tool-call repair loop is hardened: the
  decode grammar allows the full tool catalog rather than only advertised names,
  harness-gate blocks count toward the retry ceiling, argument validation matches
  the executor gate, and each Ensemble seat keeps isolated tool memory.
- **Duplicated assistant text.** The legacy delta lane now defers to the run-item
  sidecar, so streamed assistant answers no longer render twice.
- **Permission honesty.** Network-deny is honored for web tools, evidence-pack
  and observability tools are classified as orchestration, and Plan-workflow
  posture is now visibly distinct from Read-Only in labels and over the iOS
  bridge.
- **Usage meters.** The Claude Fable weekly quota meter reads the current
  session-group payload shape, the Grok `/usage` probe works against the new
  CLI's terminal queries, and all four Claude quota windows survive on the iOS
  first-launch card.
- **iOS companion parity.** New task starts preserve their permissions,
  Plan-workflow posture carries correctly over the bridge, and Agent Pool
  transcript identity is de-boxed to match the desktop.

### Removed

- **Ollama tier machinery.** With local models now on the standard permission
  role, the dead tier resolvers, tier tables, mid-run tier-bump path, the
  now-inert tier and run-profile picker UI, and the unused global run-profile
  settings surface are all deleted.
- **Retired messaging gateway.** The old messaging gateway and its cleanup
  residue are removed.

## 1.7.0 - 2026-07-01

### Added

- **Plan Mode workflow.** Composer mode now separates Plan workflow from
  Read-only recon. Plan chats can surface a single proposed plan from the
  designated owner, approve / customize / dismiss it, and carry the approved
  artifact path into implementation.
- **Plan artifact writes.** Plan workflow can write markdown plan files under
  validated workspace paths while the signed workflow posture prevents ordinary
  read-only recon runs from unlocking that carve-out.
- **Codex native-review status cards.** Native Codex review progress now flows
  into review/status cards so transcript activity shows review findings and
  state without burying the signal in raw provider events.
- **Ensemble read fan-out skip.** Active read-only scout lanes can be stopped
  before the writer step when the panel has enough evidence.
- **Boss roster-swap choices.** Boss participants can inspect live participant
  ids, provider/model catalogues, context windows, and coarse quota bands before
  swapping an inactive seat.
- **iOS proposed-plan file handoff.** The companion now receives plan artifact
  paths, shows them on proposed-plan cards, and can jump straight into Files
  mode for that plan artifact when the paired Mac exposes a workspace scope.
- **Projects sidebar tab.** The workspace sidebar now switches between
  **Threads** (the existing grouped layout) and **Projects**, a user-defined
  hierarchy for organizing chats across workspaces, providers, or any folder
  tree you want. Create, rename, nest, reorder, and delete project groups;
  assign each project an icon and hue with the same picker used for Roster
  Preset Agent Pool customization; add chats from an overflow menu or by
  dragging sidebar chat rows onto a project. Search is scoped per tab, expand
  state persists, archived members stay visible with an **Archived** chip, and
  the active tab is remembered across sessions. Project data lives in
  profile-global renderer `localStorage` (not workspace-scoped). Deleting a
  chat removes its id from every project membership list; archived chats
  remain listed so unarchive can restore membership.

### Changed

- **Claude picker line-up.** Mythos 5 is retired from current Claude model
  pickers while Fable 5 and Sonnet 5 remain visible; historical Mythos chats,
  aliases, display names, rates, context windows, and CLI normalization stay
  compatible.
- **iOS Plan workflow parity.** The companion copy now names Plan workflow
  directly, and its model context reference mirrors the post-Mythos Claude
  line-up.
- **Ensemble recovery after restart.** Multiple interrupted Ensemble lanes in
  one chat now collapse into one grouped recovery system message with
  role/participant labels and provider-session hints.
- **Ensemble steering reliability.** Steered queued prompts now wait for active
  round cancellation before redispatching, avoiding overlapping fan-out teardown
  and queue-persist churn.
- **Boss and participant boundaries.** Agent-driven roster edits and Boss
  replacement are capped so agents cannot assign Full Workspace Access; only the
  user can elevate to that level.
- **Ensemble read-only review posture.** Read-only ensemble seats are now
  instructed to produce findings and review in place, separate from plan-workflow
  ownership, so review lanes no longer emit plan artifacts when asked to inspect
  work.
- **Ollama Ensemble context.** Local lanes preserve their assigned participant
  role and Lead/Boss routing across tool loops, retries, and compaction.
- **Enterprise-readiness boundary.** B1-B4 readiness work is documented as
  shipped for network-policy honesty, durable permission-posture proof, iOS Plan
  workflow parity, and label/copy honesty. B5 managed-enterprise work remains
  explicit: secrets, audit export/retention, managed policy, user-managed MCP
  allowlisting, dispatch receipts, and feedback receipts are tracked without
  implying SSO/SCIM, SIEM integration, WORM or append-only audit export,
  organization-wide retention, or a complete managed organization control plane.

### Fixed

- **Plan Mode security.** Workflow mode is signed into run permission posture,
  and plan-artifact paths reject symlink / realpath escapes.
- **Recovery transcript noise.** Restarting after interrupted parallel fan-out no
  longer appends one nearly identical system row per lane.
- **Brokered MCP transcript labels.** Brokered MCP tool calls now render with the
  MCP plug icon and uppercase label.
- **Inactive participant pickers.** Ensemble participant provider/model pickers
  stay editable for inactive seats while a round is running, so quota relief and
  seat swaps do not get blocked by the active speaker.
- **Ensemble Boss close-out.** When the assigned Boss yields to the user, the
  round now definitively finalizes instead of letting queued mention turns keep
  the panel alive and bounce turns back.
- **Ensemble mention rendering.** Transcript mention chips now use the same
  alias-aware tokenizer as the composer and routing layer, so multi-word model
  names, role aliases, and mixed words no longer get split or revert to the bare
  provider name.
- **Ensemble lifecycle after completion.** Stop glyphs and steer-queue behavior
  no longer stick around after a round has finished; terminal rounds also clear
  queued prompts and stale run-queue jobs so the Active Runs sidebar drains
  correctly.
- **Task Complete card during live runs.** The "Task Complete / Final Summary"
  card is hidden whenever the current chat has fresh run evidence, preventing a
  stale notice from sitting at the bottom of an active round.
- **Latest Ensemble round collapse.** The transcript no longer collapses the
  currently live Ensemble round into a card after a cancel or seat change; only
  genuinely older rounds get the compact card treatment.

### Known Open

- **Grok interrupted-lane resume.** Grok session-id persistence remains
  evidence-first after the steering fix; no source patch is claimed without a
  fresh post-fix recovery capture.
- **Ollama literal write-artifact probe.** The Ollama retention/probe item stays
  accepted-open until a controlled artifact-backed repro says otherwise.

For matching release-tagged artifacts, the macOS build should be notarized +
stapled (universal) and verified against the published checksums/update feed.
Windows (unsigned) and Linux artifacts are attached by CI after the release is
published.

## 1.6.9 - 2026-06-28

### Added

- **Ornith local Ollama models.** Local / Ollama now includes Ornith 1.0
  (9B Param) and Ornith 1.0 (35B Param), with model labels, context-window
  estimates, setup hints, preflight checks, run profiles, rate estimates, and
  iOS companion metadata wired through the desktop and companion surfaces.
- **Liquid LFM local Ollama model.** Local / Ollama now includes Liquid LFM 2.5
  (8B-A1B) with model labels, context-window estimates, setup hints, and iOS
  companion metadata alongside the existing local-model picker surfaces.
- **Model usage workspace matrix.** Settings -> Model Usage now adds a
  provider/model by workspace matrix for the busiest workspaces, showing diffs,
  tokens, and cost estimates alongside the existing aggregate table.
- **Current-chat search and transcript jump controls.** Threads now have a
  current-chat search surface and compact transcript gutter controls for moving
  between user prompts in long conversations.

### Changed

- **Cleaner welcome notices.** Welcome / first-launch notices are dismissible and
  swipeable, with the carousel now focused on local Ollama models (Ornith + LFM),
  the AntiGravity policy notice, and rotating changelog highlights instead of
  older Gemini/Grok cards.
- **Composer shell polish.** Queue and Steer controls stay out of non-native
  composer shells, review popovers open within the visible area, Claude action
  glyphs are adjusted, Codex reasoning now uses the current "Light" label, dark
  Codex / Claude shell surfaces use matched neutral fills, and Ultracode effort
  labels have clearer purple sparkle treatment.
- **Visual and attachment polish.** PDF attachments can render as image previews,
  composer image placeholders are more useful, sky effects are softer, and the
  optional weather UFO flyby is present in the renderer layer. The Electron
  transcript Working indicator now uses the monoline TaskWraith ghost with a
  softer provider glow and ambient sparkle treatment.

### Fixed

- **Ollama reliability.** Ollama transport failures are handled more cleanly, and
  local-model routing now carries Ornith-specific context, memory, retrieval, and
  preflight behavior instead of falling through generic defaults.
- **Collaboration, sharing, and remote access.** Share hosts can recopy
  collaborator invites, ensemble handoffs and role boundaries are stricter,
  ensemble timestamps preserve their original transcript times, and Tailscale
  cellular setup can repair the detected relay door.
- **Desktop workflow fixes.** Sidebar rename editing is scoped to the active row,
  spellcheck suggestions appear in editable context menus, current workspace
  search moved to key commands, and composer plan state stays fresh after todo
  changes.

## 1.6.8 - 2026-06-28

### Added

- **Scheduled messages in the visible queue.** The composer Schedule clock now
  creates a timer-locked queued message instead of a separate hidden scheduled
  task. Scheduled rows keep Edit/Delete, show a live countdown where Steer
  usually appears, and dispatch automatically when due.
- **Larger composer uploads.** Drag/drop, paste, and attachment picker flows now
  keep up to 15 composer attachments.
- **Detected Tailscale relay setup.** The iOS bridge settings now show this
  Mac's detected `wss://` Tailscale relay door with Use this, Copy, and Test
  actions so cellular pairing no longer depends on users hand-entering the
  MagicDNS URL and port.

### Changed

- **Cleaner trust-mode UX.** YOLO / Trust This Session now appears as a compact
  composer chip with an explanatory tooltip and click-to-disable behavior,
  replacing the warning-style banner.
- **Clearer approval affordances.** Permission, elevation, unattended workflow,
  Ollama parity, and provider sign-in actions now have tooltips that explain the
  consequence and lifetime of each choice.
- **Softer visual polish.** Sky visual effects have softer orb edges, and image
  attachments show better placeholder behavior while previews load.
- **Message actions moved into timestamp footers.** Transcript copy/delete
  actions now sit in the message footer area instead of floating over the
  message body.

### Fixed

- **Share invite reliability.** Shared-chat invite copy and relay setup are more
  robust, including stronger validation around collaborator join payloads.
- **iOS relay pairing fallback.** Tailscale and relay pairing paths recover more
  reliably when the initially advertised route is not usable, and release builds
  honor the configured Tailscale Serve front-door port during startup and
  self-heal.
- **Desktop polish fixes.** Helper subprocesses no longer appear as extra app
  icons, spellcheck context menus behave correctly in editable fields, thread
  rename persistence is more reliable, and the sidebar rename editor is harder
  to trip up.

## 1.6.7 - 2026-06-28

### Added

- **Universal composer scheduling.** Workspace-backed single and Ensemble chats
  now have a Schedule clock in the composer controls. It opens a glass date/time
  picker with quick presets and uses the existing scheduled-task pipeline so
  delayed prompts stay restart-safe and run through the same unattended-authority
  guardrails.

### Changed

- **Scheduled task visibility.** Scheduled-task pills now show a live countdown
  and switch to "due / waiting" when the timer has elapsed but the chat is still
  busy.
- **More flexible iOS relay pairing.** Device pairing can include a manually
  configured relay door alongside LAN/Tailscale discovery, making release builds
  less likely to get stuck on the wrong network path.

### Fixed

- **Sidebar rename reliability.** Inline chat rename fields focus and select
  consistently, rename can be started deliberately from the row or menu, and
  renamed titles avoid unnecessary truncation in edit fields.
- **Scheduled-task validation.** The main process now rejects invalid or already
  elapsed schedule times before saving delayed work.

## 1.6.6 - 2026-06-27

### Added

- **Decomposition groundwork.** App and main-process orchestration have started
  moving out of the large root files into focused helper, hook, and IPC modules,
  making future changes easier to review without changing user-facing behavior.
- **Sidebar workspace path actions.** Workspace path controls are easier to reach
  from the sidebar during local project work.

### Changed

- **More robust iOS remote access.** Dev and release builds recover Tailscale /
  relay routing more reliably, retry transient status probes, prefer recently
  successful relay doors on reconnect, and restart the embedded bridge on demand
  when pairing needs it.
- **Smoother desktop transcript streaming.** Electron transcript reveal and scroll
  ownership now stay active during provider output so streamed text feels less
  chunky and long-running replies do not fight the user's scroll position.
- **Navigable app notices.** Welcome / first-launch notification cards can now be
  dismissed permanently and moved through with explicit carousel controls.

### Fixed

- **Ensemble orchestration reliability.** Role and Boss mention routing now
  takes priority over ambiguous provider tags, stale round lifecycle state
  recovers cleanly, and shared-chat invite joins are harder to trip up.
- **Cursor MCP bridge compatibility.** Cursor and compatible runtimes can use the
  brokered TaskWraith MCP tool names that include hyphens while reserved
  TaskWraith tool namespaces remain protected from repo-provided collisions.
- **Security hardening.** Release 1.6.6 tightens agent trust boundaries across
  approval actions, Cursor MCP allowlisting, favicon fetching, external path
  grants, raw provider event persistence, PTY session ownership, git IPC scope,
  transcript local-link opening, relay connection caps, and encrypted relay
  resume/ACK handling. Retired Gemini OAuth profile material is purged instead of
  being recreated.

## 1.6.5 - 2026-06-27

### Added

- **User MCP server manager.** Settings can now manage user-defined MCP servers,
  import/export provider snippets, show per-server readiness, and copy
  provider-specific config for Codex, Claude, Cursor, and compatible JSON/TOML
  targets. Remote server URLs, bearer headers, naming collisions, and invalid
  exports are validated before they reach provider runtimes.
- **iOS diff review sheet.** The companion's files-changed / diff summary rows
  now open a dedicated glass diff sheet for quick review from the composer area.
- **Shared chats on iOS.** Shared-human chat projections and the shared-chat type
  chooser now appear on the companion, with sidebar actions restored on desktop.
- **Transcript user gutter.** User messages gain a compact gutter/jump affordance
  so long transcripts can move back to the originating request more reliably.

### Fixed

- **iOS thread rename parity.** Chat renames from the iOS companion sync back to
  the Mac, full titles are preserved across the bridge, and headers/sidebar rows
  avoid unnecessary truncation in rename fields and wide-enough title areas.
- **iOS Boss removal.** Roster updates from the iOS companion now distinguish
  old clients that omit the Boss marker from current clients explicitly sending
  `isBossman: false`, so turning Boss off clears the Mac-side assignment and
  removes the crown instead of preserving the previous participant.
- **Transcript jump stability.** Message jump targets now converge more reliably
  through virtualized transcript rendering and stay anchored when navigating to a
  specific user message.
- **Transcript table readability.** Wide Markdown tables wrap and align more
  consistently across Electron and iOS transcripts.
- **Claude picker availability.** Fable remains visible but disabled while
  unavailable, and reasoning options such as Extra / Ultracode stay visible but
  unselectable on models that do not support them.

### Changed

- **MCP setup copy is clearer.** Provider-tool setup now labels active MCP
  servers, routes settings searches to the right config panes, and explains the
  Cursor/Grok bridge fallback without implying retired Gemini setup work.
- **Media previews are richer.** Electron previews and inline audio waveform clips
  gained focused preview affordances and cleaner transcript presentation.

## 1.6.4 - 2026-06-26

### Added

- **Composer-aligned slash picker.** Slash commands now open in a wider,
  composer-width picker with grouped sections, richer command descriptions, and
  custom monoline icons for review, planning, side-chat, ensemble, Gemini,
  workflow, settings, and utility commands.
- **More slash command coverage.** Multiview side panes, ensemble controls,
  workflow helpers, Gemini passthrough commands, prompt templates, model/context
  tools, and settings shortcuts can be run from typed slash commands or picker
  selection.

### Changed

- **Consistent theme opacity.** Every named system theme now obeys Settings ->
  Appearance -> Main pane opacity, instead of only Light, Dark, Alabaster, and
  Obsidian honoring the slider.
- **More readable popovers.** The Settings menu, Approvals, Shares, and Devices
  mini pickers now use a 75% background material so their contents stay legible
  across glass-heavy themes.
- **iOS display scaling.** The companion gained a display-size scaling control for
  tuning the remote UI density on the phone.

### Fixed

- **Slash routing hardening.** Typed slash commands now route through the shared
  registry, preserve drafts when a pane handler redirects, resolve participants
  per focused pane, refresh Gemini command discovery after `/commands reload`, and
  handle discovered commands with argument placeholders.
- **Share reconnect polish.** Shared chat discovery and reconnect signals are more
  resilient when a linked device or collaborator returns after a brief disconnect.

## 1.6.3 - 2026-06-26

### Added

- **Shared chats.** You can now invite other people into a chat. Sharing runs over
  the same end-to-end-encrypted relay as the iOS companion: invitees join by
  confirming a short verification code, see a live projection of the conversation,
  and you stay in control from a People header with per-participant revoke and a
  one-click "Stop sharing." A new Shared section in the sidebar, a "New Shared
  Chat" entry in the + New menu, and a dedicated Shares settings tab manage the
  whole lifecycle; collaborator comments are clearly marked as external/untrusted.
- **A bigger media toolkit for agents.** Agents can now mix multitrack audio and
  encode, overlay and concatenate video natively (VideoToolbox, no ffmpeg),
  transcribe audio with macOS Speech without network access, and inspect audio
  segments and video frames with an interactive scrubber, an NLE-style filmstrip
  and a DAW-style waveform player —
  all over the un-forgeable trusted-media channel. Producer outputs gain automatic
  posters, badges, an expand-to-view viewer and Finder/copy/save actions, and any
  player can be torn off into its own resizable pane.
- **Audio & video playback on iOS.** The companion streams and plays audio and
  video inline in the transcript over the encrypted link — chunked so it seeks and
  plays without downloading the whole asset first — with posters and metadata.
- **Model context lengths.** A new Context lengths view (in the sidebar Model Usage
  overlay and a Settings table, on both desktop and iOS) shows each model's
  official context window, and the composer context meter is now a clickable
  popover with per-participant detail.
- **Sidebar control cluster.** A traffic-light footer — Approvals, Shares and
  Devices — with at-a-glance popovers for pending approvals, active shares, and
  paired devices with a live-connected indicator.
- **Composer plan popover.** A plan control in the composer for setting a run's
  plan inline.
- **Trust guide & setup docs.** A top-level trust-and-safety guide (safe first-run
  path, capability matrix, local storage/reset notes, provider data boundaries,
  release-verification commands and known limits), an advanced optional-setup
  guide, a composer-variant gallery and refreshed README screenshots.

### Changed

- **Codex surfaces media.** Codex runs now show their generated images and trusted
  audio/video in the transcript, at parity with the other providers.
- **Looping workflows show live progress.** A looping workflow reports per-iteration
  progress as it runs, and its verifier can run on a different provider than the
  maker.
- **Media tools are gated like shell and file access.** Media editing is now its
  own audited, approvable capability with read-only presets, rather than riding
  along with general tool access.
- **Cursor/Grok bridge clarity.** Write-capable Cursor and Grok runs use
  TaskWraith's scoped MCP broker without manual provider-side config, and the
  shared bridge copy no longer names retired Gemini as an active setup target.

### Fixed

- **No more repeated notification banner (iOS).** The companion no longer raises a
  banner every time it registers for push notifications.
- **iOS recovers instead of bricking.** A keychain identity error (-34018) now
  recovers the device identity instead of leaving remote unusable, plus sidebar
  polish — single-line chat rows and the workspace utility icons unified into one
  glass pill.
- **Collaboration hardening.** Shared projections scrub secrets and collapse
  sensitive paths, appends are rate-limited, display-name impersonation is
  tightened, and shares are revoked when their chat is deleted.
- **Composer plan control.** Stays visible and renders its participant plan lanes
  correctly, and the side-chat composer gained the same parity controls.

## 1.6.2 - 2026-06-25

### Added

- **Refractive "liquid glass."** An optional refractive-glass material that brings a
  subtle liquid-glass refraction to the composer, sidebars, pickers, dashboard and
  first-launch sheet in place of the flat frosted look. Toggle it under
  Settings → Appearance — it's independent of the other visual effects.
- **Workflows can loop.** A workflow can now run a maker → verifier → decide loop:
  each iteration is independently judged (accept / revise / reject), with a durable
  run history. Desktop shows per-iteration history in the sidebar; iOS shows a
  "N× · accepted" loop-progress badge.
- **Audio, video & image tools for agents.** Agents can play audio and video inline
  in the transcript, run waveform-backed audio analysis and native single-frame
  video decode, and generate images with a bring-your-own image-API-key UI — all
  over an un-forgeable trusted media channel.
- **Boss — ensemble manager.** An opt-in manager that can reorder or replace
  ensemble participants and drive a shared goal, gated by an auto-approval policy
  with a full audit ledger.

### Changed

- **General chats are friendlier.** "Global Chat" is now "General" across desktop and
  iOS, with a less technical welcome and softer chrome for non-coding conversations.
- **App-icon picker (macOS).** The Monoline and WWDC26 variants now render the correct
  canonical artwork in the Dock, and the picker thumbnails are colour-managed
  (8-bit sRGB).
- **Branded macOS installer.** The DMG now uses a branded background from the brand kit.

### Fixed

- **The transcript stays where you put it.** Scrolling up is no longer overridden by an
  auto-snap to the bottom on new activity, and the streaming tail no longer flashes;
  the side-chat panel gained the same scroll-up release (desktop).
- **No more dropped characters.** Several per-keystroke text fields — ensemble role and
  goal/brief, the roster preset name, audit budgets and the guest model id — no longer
  drop or jumble characters as you type.
- **More reliable iOS ↔ Mac pairing.** Dev and release builds use distinct serve ports,
  dead relay doors are dropped from the QR code, and off-LAN pairing tries the right
  door first with clearer, actionable error copy.
- **iOS polish.** Smoother streaming with a reliable "Show more", a fixed transcript
  scroll crash on ensemble send, and no more false "Mac busy or asleep" banner when a
  request times out while still connected.
- **Empty "New Chat" tabs are tidied up.** Never-used New Chat tombstones are reaped
  automatically (drafts, ensembles and workflow-compose are left alone).
- **Grok remembers across turns.** Grok's default transport re-injects cross-turn
  context instead of starting fresh each turn.
- **Composer glass polish.** The native-glass composer renders its exact shell variant
  (no stale replica) with a smooth top edge.

## 1.6.1 - 2026-06-23

### Added

- **Composer drafts persist.** Typed-but-unsent prompt text now survives switching
  threads, backgrounding, and even an app restart — on both desktop and iOS. Send
  clears the draft, and a prompt you already sent never resurrects.
- **Per-participant context meter.** The composer's context donut is now clickable,
  opening a context-meter popover re-based on the honest current context. In
  ensembles the donut follows the focused participant and live-ticks whichever one
  is actively running (desktop + iOS).
- **iOS — rich completion notifications.** When a task finishes, the phone shows a
  banner with the first line of the final message and a coloured "N files · +A −B"
  diff summary, composed by the app on the phone over the encrypted link (the
  push itself stays content-free).
- **iOS — inline @mention tinting in the composer.** @mentions now tint by provider
  hue as you type, matching the transcript, via a new text-view-backed composer
  input — in single-provider and guest chats too.
- **Provider API rate limits in Model Usage.** A reference table of each provider's
  current API rate metadata.

### Changed

- **Smoother streaming.** A matched type-out reveal (closer to the Codex / Claude
  cadence) plus render-coalescing and scroll / markdown perf retunes make streamed
  replies read more evenly on desktop and iOS.
- **Kimi defaults to K2.7 Code.**
- **Grok native goals.** Grok can drive the Goal panel through its own slash
  commands.
- **Codex long-context.** Honest long-context estimates, with the long-context
  configuration passed through to the agent.

### Fixed

- **Ensemble completion alerts fire once.** A finished ensemble round now sends a
  single "task complete" notification instead of one per participant.
- **Multiview diff stats are per-pane.** Each pane's "files changed / diff" in the
  Create-PR row now reflects that pane's own workspace, not the focused one.
- **Live usage meters.** Codex usage now reads live from disk (no more meters
  frozen at 0%), and a stale usage window no longer shows a false 0%.
- **iOS transcript stability.** Fixed a crash when scrolling during an ensemble
  send, reduced flicker during streaming, and kept the @mention hue while typing
  after a mention.

## 1.6.0 - 2026-06-22

### Added

- **Multiview — split the workbench into up to four live panes.** Open several
  chats side by side over one shared environment, each with its own composer,
  agent aura, and ambient FX; drag the dividers to resize. Welcome and split
  states render correctly per pane.
- **Workflows are now a first-class chat type.** A dedicated Workflows welcome
  screen with its own compose controls and a "Run as ensemble" toggle where the
  ensemble feature gate is enabled, plus a Workflows sidebar section. Scheduled
  workflows recover after a restart, and workflows project to paired iOS devices
  (read/view).
- **Reusable notification area.** The welcome and first-launch screens now host
  a dismissable notice card for significant changes — provider deprecations, new
  models or providers, shipped features — rotating through more than one with the
  same swipe effect as the activity heatmaps.
- **Hover labels on the composer footer icons.** Screen Watch, Goal, Copy
  transcript, and Multiview reveal a frosted glass label on hover/focus, so the
  icon-only buttons are discoverable without taking up resting space.
- **Grok Composer 2.5 Fast.** Grok now runs on Composer 2.5 Fast — the new
  default — selectable from the Grok model picker.
- **iOS — offline Demo Mode.** Explore the companion with no paired Mac:
  interactive sample replies, a populated Inspector (Changes / Agents / Side
  chats / Notes / Usage), an offline File Editor + Diff Studio, and demo chat
  creation. Also new on iOS: a Workflows section, an iPad sidebar that opens
  collapsed to headers, a live "still working" anchor during tool calls, and
  attached images that render inline in the transcript.
- **Ollama local models — per-chat tool tiers, run profiles, and Cloud
  sign-in.** A two-pane composer picker sets how much tool access a local model
  gets per chat (a four-step tier ladder, Tier 4 = full provider parity) with an
  independent run profile; the run path and mid-run tool gates honor the per-chat
  tier, and the chip warns when a Tier 4 selection can't take effect. You can
  also sign in to Ollama's hosted Cloud models from the provider login terminal,
  Settings → Providers, and onboarding.
- **TaskWraith Canvas — a live web surface agents can see and drive.** A
  read-only preview surface, then ref-based click / fill and Set-of-Mark
  annotation, plus signed-elevated evaluation behind a dedicated, non-grantable
  approval lockbox. Open it as a floating window or an embedded multiview pane
  from the composer; read-only Canvas previews project to paired iPhones with
  close / reload controls, and an iOS-simulator device driver can drive a
  screenshot-only canvas.
- **Multi-host iOS pairing.** One iPhone can pair with several Macs or PCs —
  per-host session management and per-OS host glyphs — plus optional Tailscale
  tailnet discovery and on-demand pairing.
- **Settings → Roster, plus a dedicated iOS Roster page.** A full
  ensemble-roster preset manager: per-participant provider, model, reasoning,
  permissions, role, brief, and turn order, with orchestration controls and
  cross-device preset load / save / delete on iOS.
- **App icon switcher.** Choose between Regular, WWDC26, Monoline, and Glass app
  icons from Settings → Appearance (the desktop dock) and the iOS Settings sheet.
- **Proposed plans.** An agent can propose a structured plan that appears as an
  inline card you approve before it implements — and the approve / respond /
  dismiss round-trip works from paired iPhones too.
- **Cross-thread recall.** An agent can resolve a vague reference to a past run
  on another thread and read how far it got, through gated tools: zero-prompt for
  your own workspace, gated across workspaces, allowlist-scoped from a phone, and
  with verifiable citations.
- **Inline transcript media.** Provider image outputs, tool image results, and
  workspace images embedded in markdown become first-class transcript media with
  full-size preview, and project to iOS.
- **Run and launch targets.** Discover and run VS Code shell tasks and Xcode run
  targets, and open previews straight from launch-output URLs, with launch
  attempts surfaced in the run rail.
- **Inline questions + an iOS first-launch guide.** `ask_user_question` renders
  as an inline transcript card on desktop and iOS, and a new iOS first-launch
  guide mirrors the desktop onboarding with live provider readiness from your Mac.

### Changed

- **Gemini has been retired.** Google ended the Gemini CLI sign-in, so Gemini is
  no longer available for new runs and is removed from new-run and picker
  surfaces, the sidebar usage meter, Settings (Providers + MCP), onboarding, and
  new iOS run surfaces. Existing Gemini chats, labels/glyphs, transcripts, and
  usage history are preserved; new chats default to Claude with sticky last-used.
- **Grok and Cursor are full first-class providers.** The experimental
  eligibility gate has been removed — both are accepted everywhere like the other
  providers, write-capable and gated by approval mode.
- **Cleaner startup.** The window stays masked until the renderer finishes
  hydrating, so there is no flash of half-loaded UI.
- **Readability + performance polish.** Slash / mention / context / palette
  popovers are frosted; welcome heading sizing is consistent across composer
  shells; the iOS Pair-with-Mac screen was rebuilt in TaskWraith chrome;
  re-visiting a chat reuses its cached hydrated state to skip a redundant render;
  and iOS streaming auto-follow is smoother.
- **Automatic provider failover (opt-in).** When a provider hits a quota wall,
  TaskWraith can pause and reroute the run to a healthy provider without
  escalating its permissions. Off by default, behind a setting.
- **Settings, reorganised.** A more discoverable settings sidebar and a safety
  overview on desktop and iOS, and the Tailscale remote-access helper now sits
  above Bridge networking on the pairing screen.

### Fixed

- **iOS image attachments work end to end.** Attached photos now reach the agent
  and render inline in the transcript, and the encoder no longer silently drops a
  dense image.
- **iOS Grok composer keeps focus.** The composer shell no longer flips its
  layout — losing the tucked tabs and focus — when you tap in.
- **Multiview robustness.** Per-pane composer parity and routing, a
  reasoning-options crash, focused-state leaking into resting panes, per-pane
  Screen Watch gating, and welcome cards/dashboard hiding when the view is split.
- **iOS polish.** The roster editor no longer dismisses when you focus the role
  field, the jump-to-latest pill stops sticking, long markdown list/quote items
  wrap instead of truncating, and demo mode can't contaminate a real paired
  session.
- **iOS no longer gets stuck "running" after backgrounding.** A run that finishes
  while the app is backgrounded now reconciles its streaming state on reconnect,
  so the thread leaves the running state and shows the final message.
- **Read-only Grok seats can't hard-cancel a run.** The Composer `Shell` tool is
  denied on read-only seats instead of cancelling the whole run.
- **Clearer activity diffs.** Inline tool-diff add / delete lines read as red and
  green through theme-aware tokens.

## 1.5.9 - 2026-06-18

### Changed

- **iOS composer collapses to one line when idle.** On the phone, when the
  composer isn't focused (keyboard down) it now collapses to a single-line
  input + model pill + send — the diff/changes rows, participant roster, queued
  prompts, and telemetry rail all tuck away and reappear when you tap in.

### Fixed

- **Ensemble "Task Complete" summary covers the whole round.** The end-of-round
  completion card now sums tokens and cost across every participant, unions
  their file changes, and spans the full round duration — previously it showed
  only the last participant's numbers, which badly understated long continuous
  ensembles.

## 1.5.8 - 2026-06-18

### Changed

- **Turn-based guest participation.** When a chat has a guest agent, the primary
  agent now answers first and the guest replies on its turn — so each sees and
  can build on the other's response, instead of both answering at once. Tag
  `@guest` to address the guest alone, or `@parent` for the host alone. Phone-
  originated turns now drive the guest too (through the Mac bridge), not just
  desktop turns.

### Fixed

- **iOS companion.** Removing a guest now reliably clears the composer chip
  (bigger tap target plus an explicit "Remove guest" item in the guest picker);
  each composer shell collapses to a single line when you're not typing;
  changing a setting on the phone no longer drops your active chat, sidebar, or
  open Settings sheet; and creating a new global/ensemble chat surfaces why it
  was declined instead of spinning indefinitely.

## 1.5.7 - 2026-06-18

### Added

- **Guided Tailscale device linking.** Settings → Devices now walks you through
  connecting a phone over Tailscale — a setup signposting section plus guided
  auth-key linking — so remote access is reachable without hand-editing config.
  The standalone APNs credentials section is hidden; push wake is handled through
  the relay path.
- **Plan import.** Bring an external plan into a chat and TaskWraith makes it
  actionable: it grounds `@`-file mentions against your workspace, rewrites
  defensive/uncertain phrasing into concrete steps, and estimates the execution
  risk before anything runs — with intake-safety guards on the way in.
- **iOS companion — composer shells, welcome dashboard, transcript font.** The
  phone composer now matches the Mac's per-shell _layout_ (Codex, Claude, Cursor,
  Grok, Gemini and the rest — rows, tucked tabs, rims, corner radii); the New
  Chat welcome screen shows a compact usage dashboard mirrored live from the Mac;
  and Settings adds a Transcript response-font picker (Avenir Next, SF Pro, Serif,
  Monospaced, Rounded).
- **Richer iOS transcripts.** Tool calls render with their family glyphs and true
  tool names on the phone, matching the desktop transcript.

### Fixed

- **Run permission posture.** Hardened how a run's permissions are resolved so it
  can't end up with a broader posture than intended.
- **Welcome dashboard robustness.** The Mac→remote dashboard broadcast no longer
  swallows errors silently, numeric fields are rounded before they cross the wire,
  and remote clients decode partial payloads defensively.
- **Sidebar typography.** Thread titles and section headers were unified and
  tightened, and thread labels normalize cleanly under the shell themes.
- **Windows CI.** Transcript path redaction and update-service test determinism
  were fixed so the Windows build stays green.

The macOS build is notarized + stapled (universal). Windows (unsigned) and Linux
(AppImage/deb) installers are attached by CI.

## 1.5.6 - 2026-06-17

### Added

- **iOS composer shells.** The phone composer now mirrors the Mac's composer
  style — Default, Codex, Claude, Cursor, Grok, Gemini, Kimi, Modular, Terminal,
  Ticket Stub, Satellite, Obsidian, and Alabaster — following the Mac by default,
  with a per-device override in Settings → Composer Shell.
- **Multiview panes.** Open several chats side by side in a pane grid, with a
  composer layout picker, per-pane focus/close, and simultaneous streaming.

### Fixed

- **Ensemble runaway loop.** A participant that kept choosing "continue" with the
  same restatement (no new work) could loop for dozens of rounds. It now stops
  after a couple of identical continuations and reports no progress, asking the
  model to finish, report blocked, or take a genuinely different next step.
- **iOS Ensemble Stop.** Stop on an Ensemble chat now cancels the whole round
  (halting the rotation) and cancels each participant by its true provider —
  matching the desktop. Previously it only cancelled the current participant, so
  the round kept advancing and you had to tap Stop repeatedly.
- **Repeated messages on iOS.** Consecutive identical assistant restatements are
  now collapsed into a single bubble on the phone (and every remote client),
  matching how the desktop transcript already reads.
- **Local (Ollama) models re-reading the same file.** A local model that re-issued
  an identical read (same file, unchanged contents) would burn its whole local
  tool budget before it ever edited, then fail at the cap. Identical repeat calls
  now get a short redirect to act on what they already have, leaving budget to
  actually make the edits.
- **Ensemble Work Session: stuck-file halt.** If a participant fails to edit the
  same file several times in a row with no successful write in between, the Work
  Session now halts with a clear status instead of burning rounds retrying an
  unfixable file — fix the file or give guidance, then start a new round.

The macOS build is notarized + stapled (universal). Windows (unsigned) and Linux
(AppImage/deb) installers are attached by CI.

## 1.5.5 - 2026-06-16

### Fixed

- **iOS Ensemble participant editing.** Each participant chip can now set its own
  approval mode (Plan / Default / Full workspace) and reasoning/thinking (effort
  for Codex/Claude/Grok, extended thinking for Kimi, plus fast mode) from the
  phone — previously only provider / model / role were editable there.
- **iOS Ensemble reorder.** The Earlier / Later (and drag) participant reorder no
  longer snaps back: the new speaking order is confirmed to the phone immediately
  and held until the desktop echoes it.
- **Ensemble reasoning on concurrent rounds.** Per-participant reasoning / thinking
  is now applied on concurrent (fan-out) rounds too, not only serial turns.

The macOS build is notarized + stapled (universal). Windows (unsigned) and Linux
(AppImage/deb) installers are attached by CI.

## 1.5.4 - 2026-06-16

### Fixed

- **Local (Ollama) models can now edit files.** Choosing a file-edit tier (or
  Tier 4 / Provider parity) reliably grants edit tools: the per-workspace parity
  grant is matched tolerant of path form, and when Tier 4 is selected but the
  current workspace isn't granted you now get a clear in-run warning instead of a
  silent read-only downgrade. Small local models are also prompted to make
  focused edits directly at edit tiers rather than only drafting a plan to hand
  off.
- **iOS "always running" sub-thread tombstones.** Deleting a parent chat now
  cascades to its sub-threads / side-chats (and already-orphaned ones are
  reaped), so the phone no longer shows long-dead sub-threads stuck as "running."
- **iOS thread count.** Archived chats are hidden from the phone's lists and
  counts, matching the desktop sidebar.

### Changed

- **iOS notification banners.** Warnings, errors and confirmations now use a
  translucent glass style with a top-lit rim and consistently appear pinned at
  the top of the screen instead of crowding the composer.
- **iOS Ensemble @-mentions.** Tagging a single participant scopes the round to
  them, so the "Participants reachable" card narrows to the tagged participant
  (desktop parity).
- **iOS usage inspector.** Added 90-day daily token bar charts (TaskWraith Tokens
  and External Tokens) below the activity heatmaps.
- **Discord context.** Runs can be supplied with Discord channel context,
  including across ensemble participants.

The macOS build is notarized + stapled (universal). Windows (unsigned) and Linux
(AppImage/deb) installers are attached by CI.

## 1.5.3 - 2026-06-16

### Fixed

- **iOS Stop button.** Stop now targets the live run the moment streaming starts
  (rather than the throttled projection), and works on global chats and
  experimental providers — the desktop honors the cancel for those paths too.
- **iOS composer state.** Opening an existing thread re-syncs the composer's
  model / provider / reasoning picker to that thread instead of leaking the
  previously open thread's selection, and the new-chat welcome screen now follows
  the chosen provider's theme as you change it.
- **iOS new-chat workspace + global handling.** New chats can switch their
  workspace before the first message (the desktop relocates the still-empty
  draft), and global chats are classified by an authoritative scope check so the
  plan-mode pin and read-only treatment stay correct.
- **Stray draft cleanup.** Opening "New Chat" on iPhone and backing out no longer
  leaves a phantom "New Chat" row in the desktop sidebar or the phone list —
  unstarted drafts are hidden from chat lists and reaped on reconnect, including
  ones that had picked up a goal or pin.
- **iOS transcript crash.** Hardened the run-completion transcript scroll on
  iPhone to avoid a UICollectionView abort seen over cellular.

### Changed

- **App Store export compliance.** The iOS companion declares standard, exempt
  encryption (`ITSAppUsesNonExemptEncryption = NO`) per App Store Connect's
  questionnaire result, and TestFlight export entitlements are verified in the
  archive path.

## 1.5.2 - 2026-06-15

### Added

- **iOS companion TestFlight path.** The companion now has a release archive
  script, app lifecycle readiness coverage, lifted remote-pairing flags, APNs
  wake/reconnect hardening, and foreground/background reconnect fixes for paired
  iPhone and iPad sessions.
- **Remote composer parity.** iOS receives projected secondary workspace rows,
  richer mobile thread metadata, queue prompt projection/pumping, inspector
  affordances, and compact telemetry when the available rail is narrow.
- **Remote file and transcript parity.** iOS can lazily browse workspace files,
  load older transcript chunks, receive transcript chunks in ACK responses, and
  show run file changes in task-complete summaries.
- **Usage activity depth.** Model Usage gained stacked and 90-day activity
  heatmaps so provider activity history is easier to scan.

### Changed

- **Runtime prompt compaction.** The TaskWraith runtime preamble is more compact
  and carries an explicit persisted version so future prompt upgrades can be
  reasoned about and migrated deliberately.
- **iOS material polish.** Remote welcome, inspector, status banners, composer
  shell rows, run controls, streaming tails, and activity panels now track the
  desktop visual model more closely.
- **Desktop transcript polish.** Returned sub-thread cards, Diff/guest state,
  roster preset saving, composer shell themes, notes dock, activity viewport
  masks, and run-summary copy labelling were tightened.

### Fixed

- **Remote security and allowlists.** Explicit workspace capabilities now persist,
  secondary workspace writes require write allowlist coverage, APNs attention
  payloads are sanitized, stale bridge state is cleaned up, and workspace file
  list envelopes are capped more narrowly.
- **iOS E2EE and lifecycle safety.** Cipher validation rejects invalid sequence
  and key inputs predictably, and wake/reconnect paths avoid stale or slow bridge
  state after notification-driven launches.
- **Provider and cost projections.** Cache-aware cost estimates now propagate to
  iOS, Grok empty ACP tool failures surface correctly, welcome activity panels
  keep cycling, and iOS preserves composer model/workspace state across empty
  drafts.

## 1.5.1 - 2026-06-13

### Added

- **Persistent thread goals.** Use `/goal <objective>` or the new composer goal
  control to set an active objective and stopping condition for a chat. Codex can
  mirror goals into native app-server goal state when supported; other providers
  use TaskWraith-steered goal context plus `goal_read`, `goal_update`,
  `goal_complete`, and `goal_blocked` tools.
- **Audit orchestration.** `/audit` now runs a policy-aware multi-agent review
  pipeline with provider-selection controls, live progress cards, dismissible
  completion banners, structured findings/verdicts, and safer failure reporting.
- **Expanded local-model roster.** Ollama support now includes Qwen 3.6, Granite,
  MiniCPM-V, and Nemotron presets alongside the existing GPT-OSS, Gemma, and Qwen
  profiles.
- **Provider failover controls.** Providers can be paused so queued or recovered
  work can move to an available fallback rather than silently retrying a blocked
  runtime.

### Changed

- **GPT-OSS/Ollama coding harness.** Local models get richer model metadata,
  profile-aware context budgets, native-first tool calling, safer loop stopping
  around goal lifecycle tools, workspace symbols/git context, and stricter
  explore-before-edit/read-before-edit discipline.
- **Provider and transcript parity.** Cursor, Grok, Ollama, and native provider
  tool results now render with closer markdown/tool-card parity in the transcript
  pane, including expanded tool-result prose.
- **Model usage accounting.** Cursor IDE Composer activity, external provider
  usage, cached-token pricing, manual refresh, and local Ollama RAM samples are
  surfaced in the model-usage table with clearer provider rows.
- **Brand and onboarding polish.** The first-launch sheet and workspace mastheads
  use the theme-aware monoline ghost mark, clearer provider availability LEDs, and
  updated copy for the current seven-provider surface.

### Fixed

- **Audit runs no longer assume Claude.** Audit provider selection respects the
  configured provider set instead of spawning a provider the user may not have.
- **Audit banners are dismissible.** Completed audit run cards can be hidden after
  the user has seen the result.
- **Cursor cache stat handling.** External Cursor usage scans use the correct file
  stat helper and avoid crashing the cache prewarm path.
- **Light-mode sky reveal.** Weather/sky effects retain the visible sky band
  without washing out the transcript reading surface.

## 1.5.0 - 2026-06-13

### Added

- **iOS companion source publication.** The Swift package, iOS app target, assets,
  privacy manifest, entitlements, and interop fixtures are now tracked while
  signing-local state, build outputs, and provisioning material remain ignored.
- **Remote companion hardening.** Paired iPhone/iPad sessions gained richer
  transcript fidelity, reconnect recovery, Git workflow actions, global-chat
  visibility, and stricter bridge routing under the encrypted transport.
- **Release hardening.** macOS update-feed validation now checks artifact sha512
  and size parity, Swift bridge tests run in the macOS release path, and CI has
  unsigned Windows and Linux artifact jobs.

### Changed

- **Public provider/MCP docs.** The docs now describe the seven first-class
  providers and distinguish full brokered MCP providers from narrower Cursor,
  Grok, and Ollama tool surfaces.
- **Startup and persistence performance.** Chat hydration, workspace-change
  caching, and persisted raw-event compaction reduce launch and selection cost on
  large workspaces.

### Security

- **Public build boundary maintained.** Remote/iOS user-facing surfaces remain
  gated behind `IOS_REMOTE_TRUE` while TestFlight/export-compliance work
  continues.
- **Package hygiene.** The shipped app excludes internal docs, local-only folders,
  scripts, tests, and signing material from the production bundle.

## 1.4.8 — 2026-06-11

### Added

- **Remote companion preview groundwork.** Paired iPhone/iPad sessions now carry
  richer thread snapshots, run telemetry, tool transcript segments, model usage
  quota windows, thread notes, pinned messages, side-chat creation, guest
  participants, queued prompt controls, and ensemble roster/steering updates over
  the encrypted bridge.
- **Multi-device remote pairing.** The Devices panel can list multiple paired iOS
  devices and the workspace sidebar remote button now glows when a paired device
  is actively connected.
- **iOS shell parity polish.** The companion app picked up desktop-aligned
  thinking indicators, 90-day heatmap variants, manual swipe control for heatmap
  cycling, iPad rotation support, and a frosted composer shell pass.
- **Usage dashboard bridge data.** Usage rollups and model-quota windows now flow
  into the remote bridge feed, with refreshed heatmap labels.

### Changed

- **Remote run continuity.** Phone-initiated continuations now inherit the chat's
  model/session context, preserve interleaved tool transcripts, keep readable MCP
  tool details, and use the canonical compatibility vocabulary.
- **Remote reliability.** Bridge resume/reconnect paths were hardened against
  stale replay epochs, empty post-restart snapshots, heartbeat gaps, terminal run
  status races, and attachment-temp cleanup issues.
- **Weather FX fog polish.** Fog/mist weather effects now use warped, blurred
  bands for a softer naturalistic atmosphere.

### Fixed

- **Remote provider inheritance.** Gemini auth/session state, Ollama memory, and
  ensemble steering now preserve the expected provider context across phone runs.
- **Remote payload size.** Diff envelopes and thread projections were tightened
  so large workspaces stay within relay frame limits.

## 1.4.7 — 2026-06-10

### Added

- **Flag-gated iOS remote transport foundation.** End-to-end encrypted pairing,
  trusted reconnect, in-process relay hosting, ghost-branded QR pairing, remote
  workspace allowlists, live transcript streaming, model catalogs, ensemble roster
  editing, and image attachment transport landed behind the iOS remote build flag.
- **Ensemble identity polish.** Same-provider participants now carry
  model-labelled identities and can be addressed by role or model name.

### Changed

- **Ollama harness routing.** Small-talk prompts skip the heavier agentic scaffold,
  while `todo_write` routes to its real MCP handler.
- **Composer and sky polish.** Schedule/runtime rows, composer accessory rails, sky
  clouds, and the sun/moon orb received visual refinement.

## 1.4.6 — 2026-06-09

### Added

- **Local Servers.** TaskWraith detects workspace dev servers (Vite, Next, etc.),
  surfaces them in a new sidebar section and Settings tab, and maps legacy AGBench
  workspace labels to TaskWraith.
- **iOS transport foundation (T0–T3).** `taskwraith-e2ee-v1` protocol library +
  relay, Mac transport client, identity store, pairing flow, and the bridge
  runtime piping projections/actions through the encrypted channel — proven
  end-to-end by a fake-iPhone harness (pair → snapshot → actions → drop/resume).
  Dark by default; enabled via `IOS_REMOTE_TRUE=1` + `TASKWRAITH_RELAY_URL`.
- **Claude Fable 5.** Anthropic's new frontier tier (above Opus) joins the Claude
  model/reasoning picker as Claude Fable 5 and Claude Fable 5 1M, with context
  meter, usage rates, and ensemble support. Claude usage rates refreshed to the
  published pricing (Opus $5/$25, Haiku $1/$5, no 1M premium).
- **WWDC26 ghost mascot.** App chrome uses the new chrome PNG with cyan glow;
  source artwork lives under `design-assets/`.
- **Sidebar section reorder.** Drag to rearrange hierarchy sections (Pinned,
  Recents, Workspaces, etc.).

### Changed

- **Composer above-bar polish across every shell.** Canonical element order
  restored (git → files/diff → action); secondary rows group trailing controls as
  Push/Review → access icon → revoke; Cursor secondary workspaces render as
  detached satellite pills; Codex/Grok primary rows centre the files cluster;
  Claude ensemble above-rows use detached pills; native composer glass bezel and
  textarea chrome refined; attach/send glyphs doubled in size.
- **Transcript chrome.** Corner pills restyled as rim highlights; glass-pill
  dividers, hover glow, and title spacing polished; Agent Aura / Living Workspace
  background glows neutralised; top-edge chroma wash and side glows removed.

### Fixed

- **Above-bar trailing order regressions.** Push/Review no longer sits after the
  read/write and ✕ icons on secondary workspace rows.
- **Codex secondary workspace divider.** Hairline appears above the 2nd workspace
  row only (not duplicated on roster presets).
- **Grok roster presets divider.** Upper divider removed per shell design.

## 1.4.5 — 2026-06-09

### Added

- **Ollama explore-before-edit harness.** Local models are gated through an
  explore→read→edit workflow with a `todo_write` scaffold, replacing the narrower
  retrieval-first read policy — fewer blind edits, more grounded local runs.
- **Grok tucked above-row shell.** The Grok composer adopts the Codex-style
  tucked-tab stack (a narrower row nested under the composer lip), with matching
  Settings and First-Launch previews and a "Create PR" preview label.

### Changed

- **Accurate Ollama token chips in ensembles.** Per-participant token spend now
  reads the same canonical totals (snake_case + camelCase reconciled) as usage
  recording and the composer tally.

### Fixed

- **Ensemble participant chips collapsing to slivers.** On every composer shell,
  ensembles of 1–6 participants rendered as ~2px status-dot slivers (and, in an
  earlier state, overlapping labels). Chips now size to their content — short
  roles stay compact, long roles truncate with an ellipsis — and the Work Session
  band no longer crushes the strip. Root cause was inline-size containment on the
  chip zeroing its content-derived width in the single-row flex layout.

## 1.4.4 — 2026-06-09

### Added

- **Ollama context engineering.** Per-model conversation budgets (Qwen 4B vs 9B vs
  GPT-OSS vs Gemma differ), a pre-run workspace index (shallow file tree + symbol
  sample), retrieval-first read policy (search before unfamiliar `read_file`),
  heuristic tool-result summarization, and rolling working-memory compaction after
  every few tool turns so locals keep generation headroom.
- **Ollama session continuity.** Pruned tool trajectory (calls + summaries, not full
  file bodies) persists on each chat and re-injects on the next solo run.
- **GPT-OSS tool protocol hardening.** Compact tool schemas, one-tool-per-turn,
  JSON response mode when supported, and few-shot search→read→patch trajectories in
  the system prompt.
- **Mid-run Ollama tier guidance.** When a tool exceeds the active tier, the run
  surfaces a provider warning with the tier to raise instead of failing opaquely.
- **Ensemble Ollama reliability.** Dynamic transcript budgeting, degenerate-turn
  retry, compact tool schemas in ensemble runs, composer context-pressure hints,
  and concurrent fan-out lanes on by default with serial fallback when disabled.
- **One-click update pill.** When a new build is available, a rim-highlight pill
  appears at the top of the workspaces sidebar — click to download, then restart
  to install. The app also polls for updates every 15 minutes in the background.

### Changed

- **Concurrent ensemble lanes** default on (`TASKWRAITH_CONCURRENT_LANES` opt-out).
- **Ensemble thinking state** survives chat switches without losing the in-flight
  indicator.

### Fixed

- **Renderer crash** when reading Ollama feature gates from `process.env` in the
  packaged app (gates now come from the native capability snapshot).
- **Ensemble Ollama brand spoofing** no longer clobbers other participants' labels
  or merges provider assistant deltas into the orchestrator-owned transcript.

## 1.4.3 — 2026-06-09

### Added

- **Saved ensemble roster presets** with a recall picker above the work-in-folder row.
- **Role presets and goal brief** in the participant overflow popover; **apply-to-all**
  permissions control.
- **External-path grant preflight** in the composer when panelists need signed grants
  for connected workspaces (Ollama excluded from dispatch issuance).
- **Paste image/file attachments** into the composer; **Open in Finder** on the
  workspace picker; dismiss workspaces from the welcome folder row.
- **Composer context menu** and model-usage resize grip; dedicated git status counts
  row in the PR popover.

### Changed

- **Liquid-glass native composer** outer frame; agent aura fans to detached above-bar
  rows; Satellite shell flattens roster + ensemble rows; Cursor above-rows match the
  merged frosted instrument frame.
- **Continuous ensemble mode** max handoff cap raised to 100; welcome ensemble
  hierarchy provider icons enlarged.

### Fixed

- **Composer glass/aura** polish on default and native instrument shells (neutral
  smoked glass, no blue wash on above-bar stacks).
- **IPC schema** for `shell:reveal-in-finder`; external-path grant preflight types
  and `deferPersist` preload contract.

## 1.4.2 — 2026-06-08

### Added

- **Goal-step checklist (`todo_write`).** Universal TaskWraith MCP tool with a
  compact transcript card and live-viewport pin (Ollama from approved-edits tier).
- **Ollama local-model tuning.** Per-model preflight, model-aware prompts and
  compaction, tier suggestions, struggle handoff, health chip, and scout→implementer
  workflow hint.

### Changed

- **Live activity viewport** gains overflow-aware top/bottom edge fades and fixed
  jump/expand overlays while streaming.

## 1.4.1 — 2026-06-08

### Added

- **Native Ollama tool-calling** via Ollama's `tools` API (structured `tool_calls`
  instead of JSON-in-prose only).
- **Cursor-style live activity viewport** for in-flight tool calls and thinking
  (Settings → Density; on by default).
- **Cross-provider reasoning notes** — Ollama, Gemini API, and Claude stream
  internal reasoning as first-class thinking activity.

### Fixed

- **GPT-OSS empty replies** when answers land in the reasoning channel only.
- **Tool-intent stubs** and **malformed tool JSON** (tolerant re-parse + re-prompt
  instead of leaking protocol blobs to the user).
- **Multi-step Ollama tool loops** — raised cap and clearer follow-up prompting.

## 1.4.0 — 2026-06-08

### Added

- **Live web access for local models.** Local Ollama runs can now use `web_search`
  and `web_fetch`. Search returns ranked result links; fetch downloads a page and
  returns its readable text (HTML markup, scripts, and styles are stripped) so the
  model can summarize real content instead of raw markup.
- **Tiered tool control for Ollama.** A new tool-control tier ladder — read-only →
  approved edits → approved shell → provider parity — lets you decide how much
  local models can do, with a Settings surface and per-workspace grants. Read-only
  stays the default.
- **Qwen 3.5 (9B) preset.** Added to the curated local model line-up alongside the
  existing Qwen, Gemma, and GPT OSS presets.
- **Discord channel context.** Attach a scoped, run-only snapshot of the most recent
  messages from a Discord channel (you choose how many) as untrusted model context
  for collaborative projects. Reads only — agents don't post back.
- **Link favicons.** Links in prompts and transcripts now show a favicon for quicker
  visual scanning.
- **Local memory telemetry in the composer.** Ollama threads show the latest
  llama-server peak RAM (e.g. `17.0GB`) in the composer telemetry row, in place of
  the cost estimate shown for metered cloud providers.

### Fixed

- **GPT OSS replies again.** Harmony-format models (e.g. GPT OSS) that stream their
  answer into the reasoning channel no longer finish with an empty response;
  TaskWraith now surfaces that text when the normal content channel is empty.
- **Readable `web_fetch` results.** Page HTML is converted to readable text before
  truncation, so local models receive prose within the character budget rather than
  a head full of CSS and scripts. Non-HTML responses (JSON, plain text) pass through
  unchanged.
- **Local models recognize their web tools.** The Ollama system prompt now states
  explicitly that `web_search`/`web_fetch` reach the live internet, so models stop
  denying the capability and use the search → fetch → summarize flow.
- **Ollama run-card model labels.** Corrected the model label shown on local run
  cards.

### Changed

- **Ollama approval previews tightened.** Clearer previews before approved-edit and
  approved-shell tool calls.
- **Provider parity scoped to workspace grants.** Ollama provider-parity tooling is
  gated behind explicit per-workspace grants.

### Security

- **Local web + workspace tools stay policy-gated.** `web_search`/`web_fetch` are
  read-only and routed through TaskWraith policy; workspace tools keep every path
  inside the active workspace, and write/shell tiers require explicit approval.

## 1.3.0 — 2026-06-08

### Added

- **Local Ollama provider.** TaskWraith can talk to a local Ollama runtime without
  a cloud API key, starting with curated presets for Qwen 3 4B, Gemma 4 12B, and
  GPT OSS 20B. Local transcript labels present those models by their upstream
  family — Qwen, Google/Gemma, and OpenAI/GPT OSS — while the runtime remains
  the local Ollama provider.
- **Read-only tools for Ollama.** Local Ollama runs can now request
  TaskWraith-controlled workspace list/read/search tools. Shell and write tools
  are not exposed, and every path stays scoped to the active workspace.
- **Channel gateway foundation.** The dev/debug-only message bridge has been
  renamed into a broader Channels architecture with a canonical inbound event,
  adapter descriptors, route targets for existing chats / new provider threads /
  workspace default agents / ensembles / approval-status endpoints, and portable
  commands such as `approve`, `deny`, `status`, `pause`, `resume`, `show diff`,
  `open thread`, `send file`, and provider handoff.
- **Free/BYO channel adapters.** Telegram bot long polling, Matrix room polling,
  and local web/PWA chat now sit beside the experimental local iMessage adapter.
  Signal CLI, email, Discord, and Slack are represented as planned adapters so
  future work plugs into the same contract rather than a one-off bridge.
- **Guest participants in normal chats.** Standard chats can now invite linked
  provider guests for focused side replies, with deduped side-chat chips and
  clearer linked-chat sidecar presentation.
- **Pinned messages dock.** Important transcript messages can be pinned and
  reviewed from a dedicated dock/settings surface.

### Changed

- **Side-chat UX polish.** Linked sidecars have cleaner copy, sizing, and run
  presentation so they read as attached work surfaces rather than stray chats.
- **Faster chat hydration.** Thread selection and chat-list IPC are now hydrated
  after paint, reducing initial selection stalls on heavier workspaces.
- **First-launch local-model signposting.** Onboarding now includes a minimal
  Ollama card and install hint without treating local models like a cloud sign-in
  provider.
- **Seven-provider channel routing.** Channel handoff and provider-target choices
  cover Codex, Claude, Gemini, Kimi, Grok, Cursor, and local Ollama.

### Security

- **Channel gateway remains gated.** Channel user surfaces and bridge runtime are
  available only in development/debug builds while the remote message pipeline
  settles, preserving the 1.2.1 public-build boundary.
- **Channel-originated work stays policy-gated.** Inbound channel messages go
  through contact allow-lists, workspace allow-lists, provider policy, approval
  ledger handling, file/path checks, rate limits, and audit logging before a run
  can start or a file can be sent back.

## 1.2.1 — 2026-06-07

### Changed

- **Messages bridge is dev/debug-only.** The local Messages.app / iMessage relay is
  hidden from public release builds and its IPC surface returns a clear disabled
  status outside development or the packaged TaskWraith Debug app.
- **Cleaner transcript chrome.** The workspace toggle now owns the left pill, the
  remaining transcript controls sit in one right-side pill, and Diff Studio /
  File Editor / Pop-Out Chat are grouped behind one picker.
- **Help controls use real glyphs.** The changelog, onboarding, and bug-report
  controls now use info-circle, question-circle, and shield-warning symbols.

### Fixed

- **Dropdown pickers render again.** The condensed glass pill no longer clips the
  popout-tools picker or side-chat layout menu.
- **Changelog freshness.** Old downloaded-update notes no longer override the
  running app's bundled release notes after the app has moved past that version.

## 1.2.0 — 2026-06-07

### Added

- **First-class side chats.** Side chats are now durable and flexible — pop one out
  into its own window, dock it back, or promote it to a top-level chat, with draft
  text, scroll position, and presentation preserved across the move.
- **Approval-mode elevation failsafe.** Raising a chat's permission mode now asks
  first: a one-time notice per workspace when you enable Default Approval, and a
  sterner "only on disposable VMs or recoverable devices" confirm each time you
  enable Full Workspace Access. The acknowledgement is recorded in the approval ledger.
- **Smarter ensemble defaults.** A new ensemble seeds one participant per provider
  you actually have set up, instead of all six.
- **Windows testing installer.** Unsigned x64 + arm64 Windows installers are now
  produced on demand and attached to releases — a testing channel ahead of signed builds.

### Changed

- **Clearer MCP surface.** Settings → MCP no longer mislabels working providers:
  Cursor shows its TaskWraith web bridge (web_fetch + web_search) and Grok shows
  provider-managed status, replacing the misleading "unsupported / not installed" tags.
- **Tidier README.** Screenshots are now a grid instead of a long stack.

### Fixed

- **Grok no longer dead-ends.** A write/Default-mode Grok turn that reached for a
  shell command (e.g. `mkdir`) could cancel with no output; Grok is now steered to the
  Write/Edit tools and to adapt rather than end the turn when a tool is refused.
- **Windows CI launch smoke** now passes on the windows-latest runner.
- Side-chat composer, above-row, and presentation-lifecycle fixes.

### Security

- **Untrusted-input hardening.** External iMessage content is wrapped and replayed to
  the model as untrusted; IPC validation, shell-open policy, and prompt-composition
  sanitizers were extended for the new message surface.

## 1.1.0 — 2026-06-06

### Added

- **First-class workspace rows.** Every connected workspace row (primary and
  additional) now carries the full action set — Review changes → Push → Create PR
  - commit — scoped to that folder, with a compact read/edit access icon.
- **Adjustable ensemble history.** A shared-history budget slider (5K–500K
  characters) in the ensemble Turn picker controls how much recent panel context
  each agent sees.
- **Ensemble mode picker.** Turn / Continuous / Work Session moved into a
  hierarchical picker (matching the model picker); Fan-out (parallel read-only
  lanes) stays a separate toggle beside it.
- **Resizable side chat.** The side-chat split view resizes by drag or keyboard,
  with per-chat width persistence.
- **Top-center pop-out controls.** Diff Studio / File Editor / pop-out chat sit
  in their own glass pill row; the corner control pills are larger (1.6×) with a
  blurred backdrop.

### Changed

- **Provider-tinted composer pills.** Gemini (blue) and Kimi (olive) controls now
  carry the provider highlight; the native and other shells drop the redundant
  outer pill chrome for a cleaner row.
- **More transcript breathing room.** The clearance below the last message scales
  with the live composer height, so dense ensemble / multi-workspace composers
  never overlap the most recent message.

### Fixed

- **Grok no longer stalls.** A write-enabled Grok turn that ran a shell command
  was cancelling with no output; write mode now allows Bash, and read-only turns
  get a steer so they answer directly instead of dead-ending.
- **Ensemble context.** The shared transcript now keeps the most-recent messages
  when it has to truncate, and the default turn count is consistent.
- **Live usage meters.** Sidebar and settings usage totals refresh the moment a
  run finishes instead of going stale.
- **Kimi light mode + changelog rendering polish.**

## 1.0.75 — 2026-06-05

### Fixed

- **No more runaway background processes.** Fixed a loop where leftover Gemini
  MCP bridge registrations from before the rename could relaunch the app
  repeatedly in the background. Bridge detection is now rename-proof, and stale
  registrations are cleaned up automatically on launch.

## 1.0.74 — 2026-06-05

### Changed

- **AGBench is now TaskWraith.** The app is renamed end to end — name, icon,
  bundle ID, updater, MCP services, and docs. Your existing data carries over
  automatically on first launch: chats, settings, usage history, and saved state
  are migrated from the previous install.
- **Git-grounded workspace status.** The composer's "N files changed / +A −B"
  now reflects the real working tree via Git instead of tallying a thread's tool
  activity — so it drops to 0 the moment you commit, the way Codex/Claude desktop
  apps behave. Applies to the primary workspace and every additional workspace.
- **One clean row per additional workspace.** Adding a secondary/tertiary folder
  now shows a single native row per folder (with a combined read/edit access
  pill) instead of one row per participating provider, and revoking removes the
  whole folder in a click.

### Added

- **Push from the composer.** The Review changes menu now has a Push step
  between commit and Create PR — publish a new branch (sets its upstream) or push
  ahead commits in a click — and the primary action button names the real next
  step (Review changes → Push → Create PR) from live Git state.
- **Branch state at a glance.** The composer branch chip shows a
  merge / rebase / cherry-pick badge and a conflict count when the tree is
  mid-operation, and the CI check rollup is now clickable (opens the PR or the
  failing run).

### Fixed

- **Delegation cards read as one agent.** Sub-agent cards and the inspector
  timeline are tinted with each agent's identity colour as a full rim, replacing
  the left-edge accent sliver.
- **Composer above-rows.** The Git-status row stacks correctly in every composer
  shell (including Codex's tucked-tab layout), and a transcript render crash from
  a missing snapshot field is fixed.

## 1.0.73 — 2026-06-04

### Added

- **Commit & open PRs from the composer** — the Review changes menu now drives a
  real Git flow: see your branch and changed files, write a message and Stage all
  & Commit, then Create PR once the branch is pushed and ready (gated on a live
  readiness check).
- **Clearer Ensemble cost & escalation** — each round shows real vs. estimated
  spend (a latency line + an "API-equivalent" badge on estimates), and the
  orchestrator's escalation signals surface inline, so a multi-seat panel's value
  is visible rather than guessed.
- **Optional "why?" on approvals** — attach a short intent note when you allow or
  deny an agent action; it's recorded in the approval ledger.

### Changed

- **Refined native composer** — the TaskWraith shell is now a cohesive console: the
  input sits in a framed module (solid black/white outer frame, theme-tone inner
  panel + provider rim, full-bleed and squared), the Ensemble / Create-PR / Steer
  rows match the same solid frame, and the permission picker sits up front beside
  the + button. Onboarding and Settings → Appearance previews reflect the new look.
- **Deleting a chat tidies up after itself** — removing a chat now also clears
  that chat's own run-forensic artifacts (and only those).

### Fixed

- **Kimi tool calls** — repeated calls coalesce into a single inline card that
  updates in place (instead of stacking) and now show the target filename,
  matching the other providers.
- **Bug Report Refinement** — tidied how the in-app reporter shows your workspace
  (now a friendly `~/…` label).
- Onboarding, empty states, the welcome dashboard, provider accent colours, and
  the Diff Studio / File Editor light themes all got polish + readability fixes.

## 1.0.72 — 2026-06-04

### Security

- **Read-only means read-only** — choosing "Plan / read-only" for a run is now a
  hard floor that nothing downstream can quietly loosen: full-auto can't override
  it, delegated sub-agents inherit it, and uncategorised tools fail closed. The
  posture is enforced identically across Gemini, Claude, Kimi, Codex, and Grok.
- **Grok joins the read-only contract** — Grok now runs under read-only through a
  scoped, fail-closed tool bridge that exposes only non-mutating (read / list /
  search) tools, with the host denying any write the agent attempts.

### Added

- **Read-only that's still useful** — read-only agents keep full read parity
  (list / read / search) without prompts, and the run surface explains what a
  read-only seat can and can't do, by tool class.
- **Welcome dashboard controls** — a compact dashboard mode plus Settings →
  Appearance controls for heatmap layout, with swipeable heatmap cycles and
  animated transitions.
- **Clearer onboarding** — consistent provider hover states, all six usage
  meters, and a one-line role flow.
- **Bug reports as pre-filled GitHub issues** — the in-app reporter now opens a
  ready-to-file issue.

### Changed

- **Denied writes stay honest** — a blocked or rejected edit is no longer counted
  or shown as an applied file change; it reads "attempted (not applied)", and a
  read-only agent is told its posture up front so a refused write doesn't
  dead-end the turn.
- **Steadier transcript** — the Ensemble transcript no longer fights your
  scroll-up, agent questions resolve exactly once, and a message that anchors an
  open prompt can't be deleted out from under it.
- **Sturdier Codex** — a bad `config.toml` is surfaced clearly, a newer Codex CLI
  warns instead of breaking silently, and resuming no longer trips on a
  non-standard thread id; retired models were removed from the picker.
- **Settings & sidebar persistence** — general settings and sidebar section
  collapse now persist across launches.

### Fixed

- Ensemble: the "interrupted checkpoint" prompt no longer re-fires on every
  message, and stale checkpoint cards were removed from the composer.
- The MCP tool broker is confirmed up before a Claude run starts, with start
  failures surfaced instead of silently degrading.

## 1.0.71 — 2026-06-02

### Added

- **Onboarding clarity** — the first-launch sheet now shows copyable official
  install commands for each provider CLI, a sign-in primer (terminal-login vs
  in-app OAuth vs API key), a status-dot legend, and new "You stay in control"
  and "Track your usage & spend" sections. The Ensemble preview shows all six
  providers.
- **"Out of usage" provider state** — a provider that's signed in but at 100% of
  its quota now says so (with the reset time) instead of looking broken, in both
  onboarding and Settings.

### Changed

- **Confirmations** — deleting a chat or removing a workspace now asks first.
- **Failed runs explain themselves** — the completion card shows the exit code
  and last error instead of a bare "check Raw Events"; cancelled runs read "Run
  cancelled" rather than "code 130".
- **Consistent copy feedback** — copy buttons across the transcript, diffs,
  inspector, and media paths now confirm with "Copied".
- **Clearer states** — empty states for the Raw Events tab and the model picker,
  a loading state for the Gemini MCP test, and a mention popover that no longer
  runs off-screen.
- **Truer copy & numbers** — corrected file-mention syntax (`-@`), a shell-aware
  permission-colour hint, humanised byte sizes, pluralised counts, and clearer
  Gemini profile labels.
- **Ensemble** — Work Session presets show which is active, completed sessions
  reopen as "Restart" instead of silently restarting, finished strips no longer
  say "0s left", and failed participants offer an inline retry.

### Accessibility

- Search is focusable with ⌘F; sidebar menus support arrow-key navigation; the
  onboarding sheet now traps focus and focuses its first control on open.

## 1.0.7 — 2026-06-01

### Added

- **Ensemble shared blackboard** — a compact, scoped scratchpad of agreed facts,
  decisions, open risks, and do-not-repeat notes that panel participants consume
  instead of re-deriving context every round.
- **Session checkpoints** — long-running ensemble sessions snapshot their state
  and offer a transparent, timestamped resume after a crash or restart (it asks,
  it never silently auto-resumes).
- **Sticky screen-watch attachments** — a chat remembers the window it was
  watching and offers one-tap "Resume watching" when you return to it.
- **Solo scratchpad recall** — solo chats carry forward a recap of the last
  substantive turn and its tool trace across pause/resume.

### Changed

- **Long-transcript performance** — the transcript is virtualized, so dense
  ensemble threads stay smooth as they grow.
- **Usage & cost tracking** — ensemble runs now count toward the cumulative
  wall-clock and the activity heatmaps, and ensemble chats appear in Recents.
- **Ensemble coordination** — heuristics detect stuck / looping / disagreement
  patterns and _recommend_ extending a round or synthesizing (never autonomous).
- More robust content-filter retries and provider rate-refresh fallbacks.

### Accessibility

- Status and indicator animations honour the in-app reduce-motion setting; the
  keyboard focus ring on message actions was restored.

### Security

- Signed and notarized macOS build.

## 1.0.6 — 2026-05-31

### Added

- **Two new first-class providers** — Grok (xAI agent CLI) and Cursor
  (Composer 2.5 CLI) — wired through composer shells, model pickers, sign-in
  flows, usage meters, and sub-thread inference alongside the existing lineup.
- **Scheduled pause / resume** — participants (and solo chats) can pause
  mid-run and resume later, with state surviving an app restart.
- **Workspace popout windows** — Diff Studio and the file editor in their own
  native windows with live refresh.
- **Currency layer** — display-currency picker, live FX refresh, and
  per-provider rate handling for cost estimates.
- Activity heatmaps (workspace / app / external), sub-agent identicons,
  provider glyphs, and an app-shell stats toolbar.

### Changed

- Welcome, dashboard, and composer polish; light-mode contrast fixes; a
  consolidated participant-health header for ensemble panels.

> 1.0.5 was an internal development milestone whose work rolled into 1.0.6.

## 1.0.4 — 2026-05-27

### Added

- **Ensemble mode** — run several coding agents as a panel with a chair /
  synthesizer, structured rounds, and per-participant review.
- **Work sessions** — grouped, resumable units of agent work.

## 1.0.3

### Added

- Desktop workbench for running and reviewing coding-agent CLIs
  across multiple providers: workspace trust state, approval modes, activity
  timelines, command-output and status review, and run-scoped diff review.

---

See [`README.md`](README.md) for setup and [`SAFETY.md`](docs/SAFETY.md) /
[`SECURITY.md`](SECURITY.md) for the safety and security boundaries.
