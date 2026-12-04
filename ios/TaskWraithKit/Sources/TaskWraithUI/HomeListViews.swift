// SwiftUI surface for the TaskWraith companion.
//
// Design direction (see ios/DESIGN.md): borrow the *format* of the Claude /
// Codex iOS apps — workspaces-as-projects home, thread view with collapsed
// history + tool chips, pill composer — but skinned entirely in TaskWraith's
// own theme tokens (TWTheme mirrors the desktop theme.css). iPhone focuses on
// solid thread management; iPad gets the sidebar (NavigationSplitView) where
// advanced affordances will live. Pure SwiftUI so `swift build` compile-checks
// on macOS; QR camera scanning is the one `#if os(iOS)` extra.

import SwiftUI
import TaskWraithKit

extension RemoteTaskCard: Identifiable {}

/// N1 home-search scope chips. "All" includes archived chats — the search
/// path into N2's collapsed Archived section (ios-t2-transcript-wire-ruling
/// ratified this over per-workspace scoping: home already shows every
/// workspace, so a workspace chip would scope nothing).
enum HomeSearchScope: String, CaseIterable {
    case active
    case all

    var label: String {
        switch self {
        case .active: return "Active"
        case .all: return "All incl. Archived"
        }
    }
}

/// Shared N1 home-search ranking — extracted so tests exercise the same path
/// as `HomeView.searchResults` (Track-S R5).
enum HomeSearchRanker {
    static func rankedResults(
        query: String,
        scope: HomeSearchScope,
        taskCards: [RemoteTaskCard],
        workflows: [RemoteWorkflow],
        workspaceName: (String?) -> String?
    ) -> [RemoteTaskCard] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let workflowThreadIds = Set(workflows.compactMap(\.threadId))
        let pool = taskCards.filter {
            guard !($0.isDraft ?? false), !workflowThreadIds.contains($0.id) else { return false }
            if scope == .active, $0.archived ?? false { return false }
            return true
        }
        if trimmed.isEmpty {
            return pool.sorted { ($0.updatedAt ?? "") > ($1.updatedAt ?? "") }
        }
        func rank(_ card: RemoteTaskCard) -> Int? {
            let title = (card.title ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if title.lowercased().hasPrefix(trimmed.lowercased()) { return 0 }
            if title.localizedStandardContains(trimmed) { return 1 }
            if let ws = workspaceName(card.workspaceId),
                ws.localizedStandardContains(trimmed)
            { return 2 }
            if let provider = card.provider {
                if provider.localizedStandardContains(trimmed)
                    || TWTheme.providerLabel(provider).localizedStandardContains(trimmed)
                {
                    return 2
                }
            }
            return nil
        }
        return
            pool
            .compactMap { card in rank(card).map { (card, $0) } }
            .sorted {
                if $0.1 != $1.1 { return $0.1 < $1.1 }
                return ($0.0.updatedAt ?? "") > ($1.0.updatedAt ?? "")
            }
            .map(\.0)
    }
}

/// Active Runs is primarily driven by the lightweight task-card projection,
/// but a thread snapshot can arrive later with stronger terminal evidence for
/// the SAME run. Let that matching failure/cancellation/completion retire a
/// stale `running` card without letting an older run hide genuinely new work.
enum HomeActiveRunProjection {
    static func cards(
        taskCards: [RemoteTaskCard],
        threadSnapshots: [String: RemoteThreadSnapshot]
    ) -> [RemoteTaskCard] {
        taskCards.filter { card in
            guard card.status == "running", !(card.archived ?? false) else { return false }
            guard let snapshot = snapshot(for: card, in: threadSnapshots) else { return true }
            return !hasMatchingTerminalRun(card: card, snapshot: snapshot)
        }
    }

    private static func snapshot(
        for card: RemoteTaskCard,
        in snapshots: [String: RemoteThreadSnapshot]
    ) -> RemoteThreadSnapshot? {
        if let threadId = card.threadId, let snapshot = snapshots[threadId] {
            return snapshot
        }
        return snapshots[card.id]
    }

    private static func hasMatchingTerminalRun(
        card: RemoteTaskCard,
        snapshot: RemoteThreadSnapshot
    ) -> Bool {
        var summaries = snapshot.runSummaries ?? []
        if let primary = snapshot.runSummary { summaries.append(primary) }
        guard !summaries.isEmpty else { return false }

        if let cardRunId = normalizedRunId(card.runId) {
            if let matching = summaries.last(where: {
                normalizedRunId($0.runId) == cardRunId
            }) {
                return twIsTerminalRunSummary(matching)
            }
            // Explicitly different run IDs mean the task card describes newer
            // work whose thread snapshot has not caught up yet.
            if summaries.contains(where: { normalizedRunId($0.runId) != nil }) {
                return false
            }
        }

        // Legacy projections can omit run IDs. Their primary summary is still
        // stronger lifecycle evidence than a stranded card status.
        return snapshot.runSummary.map(twIsTerminalRunSummary)
            ?? summaries.last.map(twIsTerminalRunSummary)
            ?? false
    }

    private static func normalizedRunId(_ value: String?) -> String? {
        guard let value = value?.trimmingCharacters(in: .whitespacesAndNewlines),
            !value.isEmpty
        else { return nil }
        return value
    }
}

/// Immutable, one-pass inputs for the home list's repeated card lookups.
///
/// `HomeView` is intentionally still the single observer of
/// `RemoteSessionModel`, but it builds this projection once per body update and
/// passes scalar attention counts into its rows. That keeps every `TaskRow`
/// from subscribing to the entire session model and avoids rescanning all
/// approvals + questions for every visible row (twice, before this projection).
struct HomeListProjection {
    let listedCards: [RemoteTaskCard]
    let cardsByWorkspace: [String: [RemoteTaskCard]]
    let childrenByParent: [String: [RemoteTaskCard]]
    let orphanCards: [RemoteTaskCard]

    private let attentionCountsByThreadId: [String: Int]

    init(
        taskCards: [RemoteTaskCard],
        workflowThreadIds: Set<String>,
        knownWorkspaceIds: Set<String>,
        approvals: [MobileApprovalCard],
        questions: [MobileQuestionCard]
    ) {
        var listedCards: [RemoteTaskCard] = []
        var cardsByWorkspace: [String: [RemoteTaskCard]] = [:]
        var childrenByParent: [String: [RemoteTaskCard]] = [:]
        var orphanCards: [RemoteTaskCard] = []

        for card in taskCards {
            if let parentId = card.parentChatId, !(card.archived ?? false) {
                childrenByParent[parentId, default: []].append(card)
            }

            guard
                !(card.isDraft ?? false),
                !(card.archived ?? false),
                !workflowThreadIds.contains(card.id)
            else { continue }

            listedCards.append(card)
            guard card.parentChatId == nil else { continue }

            let workspaceId = card.workspaceId ?? ""
            cardsByWorkspace[workspaceId, default: []].append(card)
            if !knownWorkspaceIds.contains(workspaceId) {
                orphanCards.append(card)
            }
        }

        var attentionCountsByThreadId: [String: Int] = [:]
        for approval in approvals {
            if let threadId = approval.threadId {
                attentionCountsByThreadId[threadId, default: 0] += 1
            }
        }
        for question in questions {
            if let threadId = question.threadId {
                attentionCountsByThreadId[threadId, default: 0] += 1
            }
        }

        self.listedCards = listedCards
        self.cardsByWorkspace = cardsByWorkspace
        self.childrenByParent = childrenByParent
        self.orphanCards = orphanCards
        self.attentionCountsByThreadId = attentionCountsByThreadId
    }

    func pendingAttentionCount(for card: RemoteTaskCard) -> Int {
        let cardIdCount = attentionCountsByThreadId[card.id, default: 0]
        guard let threadId = card.threadId, threadId != card.id else {
            return cardIdCount
        }
        return cardIdCount + attentionCountsByThreadId[threadId, default: 0]
    }
}

#if canImport(UIKit)
    import PhotosUI
    import UIKit
#endif

struct HomeView: View {
    @ObservedObject var model: RemoteSessionModel
    @Binding var selection: String?
    @Environment(\.appScale) private var appScale
    /// Parent chats whose sub-thread/side-chat children are collapsed. Backed by
    /// the model so it survives the theme-revision teardown (see selectedTaskId).
    private var collapsedParents: Set<String> {
        get { model.collapsedParents }
        nonmutating set { model.collapsedParents = newValue }
    }
    @State private var canvasMode: ComposeMode? = nil
    /// One-time flag: the iPad sidebar collapses its sections to headers on first
    /// launch (then the user's own choices stick — persisted on the model).
    @AppStorage("tw.sidebar.ipadCollapseSeeded") private var ipadCollapseSeeded = false
    @State private var showDemoConfirm = false
    /// QR-optional discovery sheet (find other TaskWraith hosts on the tailnet
    /// via the connected host as the "oracle").
    @State private var showDiscoverySheet = false
    @State private var renameTargetCard: RemoteTaskCard?
    /// Thread-list title ink (desktop sidebar parity). The store holds the
    /// read/unread fingerprints and the success-ink epoch; the epoch is seeded
    /// on first construction and never moves, so upgrading never greens a whole
    /// history of finished work at once.
    @State private var rowToneStore = TWThreadRowToneStore()
    @State private var rowToneAcknowledgements: [String: String] = [:]
    /// Seeded once per view lifetime rather than per row render — the store
    /// reads UserDefaults, and every row would otherwise hit it each pass.
    @State private var rowToneSuccessEpoch: Date? = nil
    /// N1 home search — ephemeral by design (a theme-revision teardown clears
    /// a transient search; boarded landmine ③ exception in ios-batch1-ux-spec).
    @State private var searchText = ""
    @State private var searchScope: HomeSearchScope = .active
    /// Archived section starts collapsed every visit (discoverability lives in
    /// the search "All incl. Archived" scope; the section is the browse path).
    @State private var archivedExpanded = false

    private func openCanvas(_ mode: ComposeMode) {
        if explicitSelection {
            selection = "new-\(mode == .workspace ? "chat" : mode.rawValue)"
        } else {
            canvasMode = mode
        }
    }

    /// Tidy first open on iPad: collapse every top-level section to its header.
    /// Gated on `explicitSelection` (the iPad NavigationSplitView sidebar —
    /// horizontalSizeClass is unreliable here, see above) + a persisted flag, so
    /// it runs once; afterwards the user's collapse/expand choices stick.
    /// Seed the success-ink epoch once and load the read/unread fingerprints.
    private func primeRowToneState() {
        if rowToneSuccessEpoch == nil {
            rowToneSuccessEpoch = rowToneStore.loadOrSeedSuccessInkEpoch(now: Date())
        }
        rowToneAcknowledgements = rowToneStore.currentAcknowledgements
    }

    /// Opening a thread IS the acknowledgement (desktop parity): its settled
    /// result has now been seen, so the ink retires. The waiting tone is
    /// untouched - live state with nothing to acknowledge.
    private func acknowledgeRowTone(for threadId: String?) {
        guard let threadId else { return }
        guard let card = model.taskCards.first(where: { $0.id == threadId }) else { return }
        guard let outcome = TWThreadRowToneResolver.outcome(for: card) else { return }
        rowToneStore.acknowledge(chatId: threadId, outcome: outcome)
        rowToneAcknowledgements = rowToneStore.currentAcknowledgements
    }

    private func seedSidebarCollapseIfNeeded() {
        guard explicitSelection, !ipadCollapseSeeded else { return }
        ipadCollapseSeeded = true
        collapsedSections = [
            "activeRuns", "pinned", "recents", "ensembles", "workflows",
            "workspaceBoards", "workspaces", "shared", "globalChats"
        ]
    }

    private func presentRenameSheet(for card: RemoteTaskCard) {
        renameTargetCard = model.taskCards.first { $0.id == card.id } ?? card
    }

    private func renameDisplayTitle(for card: RemoteTaskCard) -> String {
        let title = (card.title ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return title.isEmpty ? "Chat" : title
    }

    private func renameSubtitle(for card: RemoteTaskCard) -> String? {
        var parts: [String] = []
        if let workspaceName = model.workspaceName(for: card.workspaceId)?
            .trimmingCharacters(in: .whitespacesAndNewlines),
            !workspaceName.isEmpty
        {
            parts.append(workspaceName)
        }
        let hostName = model.macDisplayName.trimmingCharacters(in: .whitespacesAndNewlines)
        if !hostName.isEmpty {
            parts.append(hostName)
        }
        return parts.isEmpty ? nil : parts.joined(separator: " • ")
    }

    /// N2 chat lifecycle menu — Pin/Unpin → Rename → Archive/Unarchive, per
    /// ios-batch1-ux-spec. Archive is reversible so it carries NO confirmation;
    /// Delete is Batch-2 (needs the future deleteChat capability) and is
    /// deliberately absent — fail-closed, not disabled.
    @ViewBuilder
    private func renameContextMenu(for card: RemoteTaskCard) -> some View {
        let pinned = card.pinned ?? false
        let archived = card.archived ?? false
        Button {
            model.togglePinChat(card, pinned: !pinned)
        } label: {
            Label(pinned ? "Unpin" : "Pin", systemImage: pinned ? "pin.slash" : "pin")
        }
        Button {
            presentRenameSheet(for: card)
        } label: {
            Label("Rename", systemImage: "pencil")
        }
        Button {
            model.setChatArchived(card, archived: !archived)
        } label: {
            Label(
                archived ? "Unarchive" : "Archive",
                systemImage: archived ? "tray.and.arrow.up" : "archivebox")
        }
    }

    /// True when hosted in a NavigationSplitView sidebar — rows select
    /// explicitly instead of pushing NavigationLinks. NOT derivable from
    /// the environment: split-view columns report a COMPACT horizontal
    /// size class, which is exactly how the iPad sidebar ended up running
    /// the iPhone code path with destination-less links.
    var explicitSelection: Bool = false
    /// Workspace folders the user has EXPANDED — inverted from the old
    /// collapsed-set so folders start collapsed (a tidy first open; expand
    /// state then sticks for the session).
    private var expandedWorkspaces: Set<String> {
        get { model.expandedWorkspaces }
        nonmutating set { model.expandedWorkspaces = newValue }
    }
    /// Top-level sections (activeRuns / pinned / recents / workspaces /
    /// globalChats) the user has collapsed — sections start expanded.
    private var collapsedSections: Set<String> {
        get { model.collapsedSections }
        nonmutating set { model.collapsedSections = newValue }
    }

    /// Workflows scoped to workspaces the phone already knows (allowlisted) —
    /// mirrors the workspace-folder gating so a workflow never references a
    /// workspace the user can't see.
    private var listedWorkflows: [RemoteWorkflow] {
        let known = Set(model.workspaces.map(\.workspaceId))
        return model.workflows.filter {
            guard let ws = $0.workspaceId else { return false }
            return known.contains(ws)
        }
    }

    private var listedWorkspaceBoards: [RemoteWorkspaceBoard] {
        let known = Set(model.workspaces.map(\.workspaceId))
        return model.workspaceBoards
            .filter {
                guard let ws = $0.workspaceId else { return false }
                return known.contains(ws)
            }
            .sorted {
                if ($0.pinned ?? false) != ($1.pinned ?? false) {
                    return ($0.pinned ?? false) && !($1.pinned ?? false)
                }
                return ($0.updatedAt ?? "") > ($1.updatedAt ?? "")
            }
    }

    // ── N1 home search ────────────────────────────────────────────────────
    /// Results mode is on while the user has typed anything OR selected the
    /// All-incl-Archived scope (an empty query + All must still surface
    /// archived chats — Adversary1 nit on ios-batch1-ux-spec).
    private var searchActive: Bool {
        !searchText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || searchScope == .all
    }

    /// Ranked title-prefix > title-substring > workspace/provider match;
    /// recency within each rank. Match fields: title + workspace name +
    /// provider label (body search is a Batch-2 host wire).
    private var searchResults: [RemoteTaskCard] {
        HomeSearchRanker.rankedResults(
            query: searchText,
            scope: searchScope,
            taskCards: model.taskCards,
            workflows: model.workflows,
            workspaceName: { model.workspaceName(for: $0) })
    }

    @ViewBuilder
    private func searchResultsSections(projection: HomeListProjection) -> some View {
        if !model.projectionGraceExpired {
            // Never claim "No results" over state that hasn't arrived yet —
            // the hydration ticker gate wins (ios-batch1-ux-spec). Keyed on the
            // grace-expiry gate (Slice 4/RC3) so a genuinely-empty Mac stops
            // ticking after the window instead of forever.
            Section {
                HydrationTicker("Syncing chats from your Mac…")
                    .listRowBackground(Color.clear)
            }
        } else {
            let results = searchResults
            if results.isEmpty {
                Section {
                    ContentUnavailableView.search(text: searchText)
                        .listRowBackground(Color.clear)
                }
            } else {
                Section("Results") {
                    ForEach(results, id: \.id) { card in
                        threadRow(card, projection: projection)
                            .opacity((card.archived ?? false) ? 0.55 : 1)
                    }
                }
            }
        }
    }

    /// Slice 4 (RC3): manual "Check now / Check again" from the empty/loading home
    /// state so a slow/asleep Mac or a dropped push isn't a force-quit dead end.
    /// Drives the Slice-2 targeted resync; the spinner + disabled state read the
    /// single `fullProjectionResyncInFlight` latch.
    @ViewBuilder
    private func projectionRetryButton(_ label: String) -> some View {
        Button {
            model.retryProjectionSync()
        } label: {
            HStack(spacing: 6) {
                if model.fullProjectionResyncInFlight {
                    ProgressView().controlSize(.small)
                }
                Text(model.fullProjectionResyncInFlight ? "Checking…" : label)
            }
        }
        .buttonStyle(.borderless)
        .disabled(model.fullProjectionResyncInFlight)
        .font(.footnote.weight(.semibold))
        .foregroundStyle(TWTheme.chroma1)
    }

    var body: some View {
        let projection = HomeListProjection(
            taskCards: model.taskCards,
            workflowThreadIds: Set(model.workflows.compactMap(\.threadId)),
            knownWorkspaceIds: Set(model.workspaces.map(\.workspaceId)),
            approvals: model.approvals,
            questions: model.questions)

        Group {
            // One list for both widths — iPad selection is explicit Buttons
            // (List(selection:) needs edit mode on .plain-style iPadOS lists).
            List {
                if searchActive {
                    searchResultsSections(projection: projection)
                } else {
                    sections(projection: projection)
                }
            }
        }
        .searchable(
            text: $searchText,
            placement: {
                #if os(iOS)
                    return .navigationBarDrawer(displayMode: .automatic)
                #else
                    return .automatic
                #endif
            }(),
            prompt: "Search chats"
        )
        .searchScopes($searchScope) {
            ForEach(HomeSearchScope.allCases, id: \.self) { scope in
                Text(scope.label).tag(scope)
            }
        }
        #if os(iOS)
            .listStyle(.plain)
            .listSectionSpacing(appScale.scaled(10))
        #endif
        .scrollContentBackground(.hidden)
        .background(TWTheme.sidebarBg)
        .sheet(item: $renameTargetCard) { card in
            ThreadRenameSheet(
                currentTitle: renameDisplayTitle(for: card),
                subtitle: renameSubtitle(for: card)
            ) { title in
                model.renameThread(card, title: title)
            }
            .twSheetLiquidGlass(detents: [.medium])
        }
        .onAppear {
            seedSidebarCollapseIfNeeded()
            primeRowToneState()
        }
        .onChange(of: selection) { _, threadId in
            acknowledgeRowTone(for: threadId)
        }
        .onChange(of: model.navigationTarget) { _, threadId in
            guard let threadId else { return }
            selection = threadId
            model.navigationTarget = nil
        }
        .navigationTitle("")
        #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
        #endif
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    // ALL chat types create an empty Mac thread first, then
                    // render through the normal transcript welcome surface.
                    // "New chat" is a General (scope:'global') chat — the
                    // friendly default; the Mac clamps phone-origin global
                    // turns to plan mode. "New workspace chat" is the
                    // write-capable, workspace-scoped variant (the phone's
                    // only chat-creation surface, so it's kept here).
                    // Ensemble is NOT created exclusively — turn it on from the
                    // Ensemble glyph in the composer bottom row (desktop parity).
                    Button("New chat") { openCanvas(.global) }
                    // Workspace-scoped + ensemble creation need a workspace;
                    // a General chat ("New chat") does not, so it stays
                    // enabled even on a fresh phone with no workspaces synced.
                    Button("New workspace chat") { openCanvas(.workspace) }
                        .disabled(model.workspaces.isEmpty)
                    Button("New workflow") { openCanvas(.workflow) }
                        .disabled(model.workspaces.isEmpty)
                } label: {
                    ToolbarIconPillLabel("New", systemImage: "square.and.pencil")
                }
                .buttonStyle(.plain)
                // A Menu label inherits the accent tint (blue) over the pill
                // chrome's black/white foreground; force the monochrome tint so the
                // New + More menu pills match the Button pills (Refresh / Settings)
                // and the inspector toolbar's black/white style.
                .tint(TWTheme.textPrimary)
            }
            // Each control is its OWN ToolbarItem (individual circular pill) so the
            // system lays them out independently and overflows gracefully. A single
            // shared ToolbarIconPillGroup does NOT fit the narrow iPad sidebar nav
            // slot — it clips the trailing segments (Settings + More dropped on
            // TestFlight) at BOTH .cancellationAction and .primaryAction. So every
            // toolbar here uses the individual-pill look. New Chat is its own pill
            // at .primaryAction above.
            ToolbarItem(placement: .cancellationAction) {
                Button {
                    model.refreshConnection()
                } label: {
                    ToolbarIconPillLabel("Refresh", systemImage: "arrow.clockwise")
                }
                .buttonStyle(.plain)
            }
            ToolbarItem(placement: .cancellationAction) {
                Button {
                    model.settingsPresented = true
                } label: {
                    ToolbarIconPillLabel("Settings", systemImage: "gearshape")
                }
                .buttonStyle(.plain)
            }
            ToolbarItem(placement: .cancellationAction) {
                Menu {
                    Button("First-launch guide", systemImage: "questionmark.circle") {
                        model.firstLaunchSheetPresented = true
                    }
                    Divider()
                    if model.isDemo {
                        Button("Exit demo", systemImage: "xmark.circle") {
                            model.exitDemoMode()
                        }
                    } else {
                        Button(
                            "Find hosts on your tailnet",
                            systemImage: "antenna.radiowaves.left.and.right"
                        ) {
                            showDiscoverySheet = true
                        }
                        Divider()
                        Button("Disconnect", role: .destructive) { model.disconnect() }
                        Button("Forget this host", role: .destructive) { model.forgetPairing() }
                        Divider()
                        Button("Enter demo mode", systemImage: "play.circle") {
                            showDemoConfirm = true
                        }
                    }
                } label: {
                    ToolbarIconPillLabel("More", systemImage: "ellipsis.circle")
                }
                .buttonStyle(.plain)
                .tint(TWTheme.textPrimary)
            }
        }
        .navigationDestination(item: $canvasMode) { mode in
            NewChatBootstrapView(model: model, mode: mode, initialWorkspaceId: nil)
        }
        .confirmationDialog(
            "Enter demo mode?", isPresented: $showDemoConfirm, titleVisibility: .visible
        ) {
            Button("Enter demo") { model.enterDemoMode() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(
                "This disconnects \(model.macDisplayName.isEmpty ? "your computer" : model.macDisplayName) and shows sample data only. Your chats stay private and won't appear in the demo."
            )
        }
        .sheet(isPresented: $showDiscoverySheet) {
            TailnetDiscoverySheet(model: model)
                .twSheetLiquidGlass(detents: [.medium, .large])
        }
    }

    /// The connected-host identity row (live dot + glyph + name). Shown plain
    /// for a single host; wrapped in a Menu switcher when several are paired.
    /// The chevron signals the row is tappable in the multi-host case.
    private func hostIdentityRow(showChevron: Bool) -> some View {
        let activePlatform = model.pairedHosts
            .first { $0.macIdentityPubKey == model.selectedHostId }?.hostPlatform
        return HStack(spacing: 8) {
            Circle().fill(model.isDemo ? TWTheme.textMuted : TWTheme.statusSuccess)
                .frame(width: 8, height: 8)
            Image(systemName: twHostGlyph(activePlatform))
                .foregroundStyle(TWTheme.textSecondary)
            Text(model.macDisplayName.isEmpty ? "Connected" : model.macDisplayName)
                .font(.subheadline)
                .foregroundStyle(TWTheme.textSecondary)
                .lineLimit(1)
            if showChevron {
                Spacer(minLength: 4)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.caption2)
                    .foregroundStyle(TWTheme.textMuted)
            }
        }
    }

    @ViewBuilder
    private func sections(projection: HomeListProjection) -> some View {
        Section {
            MastheadRow()
        }
        // Host identity header — name + live dot, doubling as a SWITCHER when
        // more than one host is paired (tap to jump between Macs/PCs/Linux).
        Section {
            if !model.isDemo && model.pairedHosts.count > 1 {
                Menu {
                    ForEach(model.pairedHosts) { host in
                        Button {
                            model.switchHost(to: host.macIdentityPubKey)
                        } label: {
                            Label(
                                host.macDisplayName.isEmpty ? "Host" : host.macDisplayName,
                                systemImage: host.macIdentityPubKey == model.selectedHostId
                                    ? "checkmark.circle.fill" : twHostGlyph(host.hostPlatform))
                        }
                    }
                } label: {
                    hostIdentityRow(showChevron: true)
                }
                .listRowBackground(TWTheme.surface1)
            } else {
                hostIdentityRow(showChevron: false)
                    .listRowBackground(TWTheme.surface1)
            }
        }

        if !model.approvals.isEmpty {
            Section("Needs your approval") {
                ForEach(model.approvals, id: \.toolCallId) { card in
                    ApprovalRow(model: model, card: card)
                        .listRowBackground(TWTheme.surface2)
                }
            }
        }
        if !model.questions.isEmpty {
            Section("Questions") {
	                ForEach(model.questions, id: \.stableId) { card in
                    QuestionRow(model: model, card: card)
                        .listRowBackground(TWTheme.surface2)
                }
            }
        }

        if let emptyPresentation = RemoteSessionModel.projectionEmptyPresentation(
            hasWorkspaces: !model.workspaces.isEmpty,
            hasTaskCards: !model.taskCards.isEmpty,
            graceExpired: model.projectionGraceExpired)
        {
            Section {
                switch emptyPresentation {
                case .confirmed:
                    // Grace window elapsed with nothing shared — the setup
                    // instructions are real, but still offer a manual re-check so a
                    // dropped/late push isn't a force-quit dead end.
                    VStack(alignment: .leading, spacing: 8) {
                        Text("No workspaces shared with this device yet.")
                            .foregroundStyle(TWTheme.textPrimary)
                        Text(
                            "On your Mac: Settings → Devices → “Add workspace access”. Chats in allowed workspaces appear here."
                        )
                        .font(.footnote).foregroundStyle(TWTheme.textSecondary)
                        projectionRetryButton("Check again")
                    }
                    .listRowBackground(TWTheme.surface1)
                case .presumed:
                    // Still within the grace window — may just be loading (a slow or
                    // waking Mac). Show the ticker plus a manual "Check now".
                    VStack(alignment: .leading, spacing: 8) {
                        HydrationTicker("Syncing workspaces from your Mac…")
                        projectionRetryButton("Check now")
                    }
                    .listRowBackground(Color.clear)
                }
            }
        }

        // ── Active Runs — live work first, desktop-sidebar parity. ────────
        let activeCards = HomeActiveRunProjection.cards(
            taskCards: model.taskCards,
            threadSnapshots: model.threadSnapshots)
        if !activeCards.isEmpty {
            Section {
                if !collapsedSections.contains("activeRuns") {
                    ForEach(activeCards, id: \.id) { card in
                        threadRow(card, projection: projection)
                    }
                }
            } header: {
                GlassPillHeader(
                    title: "Active Runs", systemImage: "bolt.fill",
                    count: activeCards.count,
                    collapsed: collapsedSections.contains("activeRuns")
                ) { toggleSection("activeRuns") }
            }
        }

        let pinnedCards = projection.listedCards.filter { $0.pinned == true }
        if !pinnedCards.isEmpty {
            Section {
                if !collapsedSections.contains("pinned") {
                    ForEach(pinnedCards, id: \.id) { card in
                        threadRow(card, projection: projection)
                    }
                }
            } header: {
                GlassPillHeader(
                    title: "Pinned", systemImage: "pin",
                    count: pinnedCards.count,
                    collapsed: collapsedSections.contains("pinned")
                ) { toggleSection("pinned") }
            }
        }
        let recentCards = projection.listedCards
            .filter { $0.parentChatId == nil }
            .sorted { ($0.updatedAt ?? "") > ($1.updatedAt ?? "") }
            .prefix(4)
        if recentCards.count > 1 {
            Section {
                if !collapsedSections.contains("recents") {
                    ForEach(Array(recentCards), id: \.id) { card in
                        threadRow(card, projection: projection)
                    }
                }
            } header: {
                GlassPillHeader(
                    title: "Recents", systemImage: "clock",
                    collapsed: collapsedSections.contains("recents")
                ) { toggleSection("recents") }
            }
        }

        // ── Ensembles — every ensemble in one place (desktop parity).
        //    They ALSO stay listed inside their workspace folders below;
        //    this is the cross-cutting view, like Pinned/Recents. ─────────
        let ensembleCards = projection.listedCards.filter {
            $0.isEnsemble && $0.parentChatId == nil
        }
        if !ensembleCards.isEmpty {
            Section {
                if !collapsedSections.contains("ensembles") {
                    ForEach(ensembleCards, id: \.id) { card in
                        threadRow(card, projection: projection)
                    }
                }
            } header: {
                GlassPillHeader(
                    title: "Teams & Panels", usesEnsembleGlyph: true,
                    count: ensembleCards.count,
                    collapsed: collapsedSections.contains("ensembles")
                ) { toggleSection("ensembles") }
            }
        }

        // ── Workflows — scheduled / recurring runs (desktop parity). Like
        //    Ensembles, a cross-cutting view. Tap opens the workflow's chat;
        //    swipe/context-menu carry pause/resume + run-now (Mac-authorized
        //    workflowSetEnabled / workflowRunNow bridge actions). ───────────
        let workflowRows = listedWorkflows
        if !workflowRows.isEmpty {
            Section {
                if !collapsedSections.contains("workflows") {
                    ForEach(workflowRows, id: \.id) { workflow in
                        workflowRow(workflow)
                    }
                }
            } header: {
                GlassPillHeader(
                    title: "Workflows", systemImage: "arrow.triangle.branch",
                    count: workflowRows.count,
                    collapsed: collapsedSections.contains("workflows")
                ) { toggleSection("workflows") }
            }
        }

        let boardRows = listedWorkspaceBoards
        if !boardRows.isEmpty {
            Section {
                if !collapsedSections.contains("workspaceBoards") {
                    ForEach(boardRows, id: \.id) { board in
                        workspaceBoardRow(board)
                    }
                }
            } header: {
                GlassPillHeader(
                    title: "Workspace Boards", systemImage: "rectangle.stack",
                    count: boardRows.count,
                    collapsed: collapsedSections.contains("workspaceBoards")
                ) { toggleSection("workspaceBoards") }
            }
        }

        // ── Channels — chats with an active channel, projected by the Mac
        //    (post People→Channel migration, isShared is channel-backed).
        //    iOS does not create channels or invites; it continues chats
        //    already visible under the normal workspace allowlist. The
        //    section key stays "shared" so persisted collapse state
        //    survives the rename. ──────────────────────────────────────────
        let sharedCards = projection.listedCards.filter {
            ($0.isShared ?? false) && $0.parentChatId == nil
        }
        if !sharedCards.isEmpty {
            Section {
                if !collapsedSections.contains("shared") {
                    ForEach(sharedCards, id: \.id) { card in
                        threadRow(card, projection: projection)
                    }
                }
            } header: {
                GlassPillHeader(
                    title: "Channels", systemImage: "person.2",
                    count: sharedCards.count,
                    collapsed: collapsedSections.contains("shared")
                ) { toggleSection("shared") }
            }
        }

        // ── Workspaces — one glass super-header over the folder hierarchy
        //    (desktop parity); folders start COLLAPSED for a tidy first
        //    open, and expand state sticks for the session. ───────────────
        if !model.workspaces.isEmpty {
            Section {
                EmptyView()
            } header: {
                GlassPillHeader(
                    title: "Workspaces", systemImage: "square.grid.2x2",
                    count: model.workspaces.count,
                    collapsed: collapsedSections.contains("workspaces")
                ) { toggleSection("workspaces") }
            }
        }
        if !collapsedSections.contains("workspaces") {
            ForEach(model.workspaces) { workspace in
                Section {
                    let cards = projection.cardsByWorkspace[workspace.workspaceId] ?? []
                    if !expandedWorkspaces.contains(workspace.workspaceId) {
                        EmptyView()
                    } else if cards.isEmpty {
                        Text("No chats yet").font(.footnote)
                            .foregroundStyle(TWTheme.textTertiary)
                            .listRowBackground(TWTheme.surface1)
                    } else {
                        ForEach(cards, id: \.id) { card in
                            parentRow(card, projection: projection)
                            if !collapsedParents.contains(card.id) {
                                ForEach(projection.childrenByParent[card.id] ?? [], id: \.id) { child in
                                    threadRow(child, nested: true, projection: projection)
                                }
                            }
                        }
                    }
                } header: {
                    let count =
                        (projection.cardsByWorkspace[workspace.workspaceId] ?? []).count
                    Button {
                        toggleWorkspace(workspace.workspaceId)
                    } label: {
                        HStack(spacing: 6) {
                            Image(
                                systemName: expandedWorkspaces.contains(workspace.workspaceId)
                                    ? "chevron.down" : "chevron.right"
                            )
                            .font(.caption2.weight(.bold))
                            PillSectionHeader(
                                title: workspace.displayName,
                                systemImage: "folder",
                                trailing: count > 0 ? "\(count)" : nil)
                        }
                    }
                    .buttonStyle(.plain)
                    .padding(.leading, 8)
                }
            }
        }

        // ── General Chats — scope-global chats. They keep the full composer
        //    on the phone (T72); the Mac clamps phone-origin turns to plan
        //    mode (no file mutation) since there's no workspace bound. ─────
        let globalCards = projection.listedCards.filter {
            $0.parentChatId == nil && $0.isGlobalScope
        }
        if !globalCards.isEmpty {
            Section {
                if !collapsedSections.contains("globalChats") {
                    ForEach(globalCards, id: \.id) { card in
                        threadRow(card, projection: projection)
                    }
                }
            } header: {
                GlassPillHeader(
                    title: "General Chats", systemImage: "globe",
                    count: globalCards.count,
                    collapsed: collapsedSections.contains("globalChats")
                ) { toggleSection("globalChats") }
            }
        }

        // ── Archived — collapsed by default; rows dimmed; Unarchive lives in
        //    their context menu. Data already projected (archived flag rides
        //    every task card), so this section is read-free. ────────────────
        let archivedCards = model.taskCards
            .filter { !($0.isDraft ?? false) && ($0.archived ?? false) }
            .sorted { ($0.updatedAt ?? "") > ($1.updatedAt ?? "") }
        if !archivedCards.isEmpty {
            Section {
                if archivedExpanded {
                    ForEach(archivedCards, id: \.id) { card in
                        threadRow(card, projection: projection)
                            .opacity(0.55)
                    }
                }
            } header: {
                GlassPillHeader(
                    title: "Archived", systemImage: "archivebox",
                    count: archivedCards.count,
                    collapsed: !archivedExpanded
                ) { archivedExpanded.toggle() }
            }
        }

        // Defensive fallback only: cards whose workspace id isn't in the
        // workspace list yet (a mid-hydration race). The Mac hides chats
        // from stale/unknown workspaces, so this should stay empty.
        let strayCards = projection.orphanCards.filter { !($0.workspaceId ?? "").isEmpty }
        if !strayCards.isEmpty {
            Section {
                ForEach(strayCards, id: \.id) { card in
                    parentRow(card, projection: projection)
                    if !collapsedParents.contains(card.id) {
                        ForEach(projection.childrenByParent[card.id] ?? [], id: \.id) { child in
                            threadRow(child, nested: true, projection: projection)
                        }
                    }
                }
            } header: {
                PillSectionHeader(title: "Other chats", systemImage: "bubble.left.and.bubble.right")
            }
        }
        // (The pairID/APNs ack strip that used to render here was debug
        // noise — action feedback lives on the thread screen instead.)
    }

    private func toggleSection(_ key: String) {
        if collapsedSections.contains(key) {
            collapsedSections.remove(key)
        } else {
            collapsedSections.insert(key)
        }
    }

    private func toggleWorkspace(_ id: String) {
        if expandedWorkspaces.contains(id) {
            expandedWorkspaces.remove(id)
        } else {
            expandedWorkspaces.insert(id)
        }
    }

    /// Parent row with a leading disclosure chevron when the chat has
    /// sub-thread / side-chat children — collapses the whole tree to just
    /// the parent (desktop sidebar parity).
    @ViewBuilder
    private func parentRow(_ card: RemoteTaskCard, projection: HomeListProjection) -> some View {
        let children = projection.childrenByParent[card.id] ?? []
        if children.isEmpty {
            threadRow(card, projection: projection)
        } else {
            threadRow(card, projection: projection)
                .safeAreaInset(edge: .leading, spacing: 0) {
                    Button {
                        withAnimation(.easeInOut(duration: 0.18)) {
                            if collapsedParents.contains(card.id) {
                                collapsedParents.remove(card.id)
                            } else {
                                collapsedParents.insert(card.id)
                            }
                        }
                    } label: {
                        Image(
                            systemName: collapsedParents.contains(card.id)
                                ? "chevron.right" : "chevron.down"
                        )
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(TWTheme.textTertiary)
                        .frame(width: 16)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
        }
    }

    @ViewBuilder
    private func threadRow(
        _ card: RemoteTaskCard,
        nested: Bool = false,
        projection: HomeListProjection
    ) -> some View {
        let accent = card.isEnsemble
            ? TWTheme.providerAccent("ensemble") : TWTheme.providerAccent(card.provider)
        let rowInsets = EdgeInsets(
            top: appScale.scaled(2),
            leading: appScale.scaled(nested ? 28 : 16),
            bottom: appScale.scaled(2),
            trailing: appScale.scaled(16)
        )
        // Satellite rows (desktop-sidebar parity): a running thread is marked by
        // the inline pulsing ghost in TaskRow, and the accent RIM is reserved for
        // selection — so a live run is never confused with the open thread. A
        // thread still waiting on the user keeps a faint fill wash (no rim) so
        // "needs you" work stays easy to spot.
        let pendingAttentionCount = projection.pendingAttentionCount(for: card)
        let needsAttention = pendingAttentionCount > 0
        let rowTone = TWThreadRowToneResolver.tone(
            for: card,
            isSelected: selection == card.id,
            acknowledgements: rowToneAcknowledgements,
            successInkEpoch: rowToneSuccessEpoch)
        let rowChrome = Group {
            if needsAttention {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(accent.opacity(0.10))
                    .padding(.vertical, appScale.scaled(2))
            } else {
                Color.clear
            }
        }
        if explicitSelection {
            // iPad sidebar: EXPLICIT selection. `.tag` + List(selection:)
            // only activates in edit mode for `.plain` lists on iPadOS —
            // tapping silently did nothing once the satellite pass dropped
            // the sidebar list style. A Button always fires; the selected
            // row gets the accent wash (the satellite rule's "unless
            // selected/active" arm).
            let isSelected = selection == card.id
            let selectedChrome = Group {
                if isSelected {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(accent.opacity(0.16))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(accent.opacity(0.5))
                        )
                        .padding(.vertical, appScale.scaled(2))
                } else {
                    rowChrome
                }
            }
            Button {
                if card.isGuestSideChat || card.isIsolatedSideChat,
                    let parentId = card.parentChatId
                {
                    selection = parentId
                    model.inspectorPresented = true
                    model.inspectorSideChatTarget = card.id
                    model.requestThreadSnapshot(card.id)
                } else {
                    selection = card.id
                }
            } label: {
                HStack(spacing: 6) {
                    TaskRow(
                        card: card, pendingAttentionCount: pendingAttentionCount, nested: nested,
                        rowTone: rowTone)
                    Image(systemName: "chevron.right")
                        .font(.caption2)
                        .foregroundStyle(TWTheme.textMuted)
                }
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(isSelected ? .isSelected : [])
            .contextMenu { renameContextMenu(for: card) }
            .listRowInsets(rowInsets)
            .listRowSeparator(.hidden)
            .listRowBackground(selectedChrome)
        } else {
            // Compact: selection-driven push via `navigationDestination(item:)`
            // (not NavigationLink) so the open chat is restorable from the
            // model after the theme-revision teardown.
            Button {
                selection = card.id
            } label: {
                HStack(spacing: 6) {
                    TaskRow(
                        card: card, pendingAttentionCount: pendingAttentionCount, nested: nested,
                        rowTone: rowTone)
                    Image(systemName: "chevron.right")
                        .font(.caption2)
                        .foregroundStyle(TWTheme.textMuted)
                }
            }
            .buttonStyle(.plain)
            .contextMenu { renameContextMenu(for: card) }
            .listRowInsets(rowInsets)
            .listRowSeparator(.hidden)
            .listRowBackground(rowChrome)
        }
    }

    /// A scheduled-workflow row (read-only). Tapping opens the workflow's chat
    /// via the same `selection` binding the thread rows use; a workflow with no
    /// threadId is inert (nothing to open). Row chrome mirrors the satellite
    /// rows: the accent RIM marks selection only; a running workflow gets a
    /// rimless fill wash plus its inline "Running" badge.
    @ViewBuilder
    private func workflowRow(_ workflow: RemoteWorkflow) -> some View {
        let accent = TWTheme.providerAccent(workflow.provider)
        let rowInsets = EdgeInsets(
            top: appScale.scaled(3),
            leading: appScale.scaled(16),
            bottom: appScale.scaled(3),
            trailing: appScale.scaled(16)
        )
        let isSelected = explicitSelection && selection == workflow.threadId
        let chrome = Group {
            if isSelected {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(accent.opacity(0.16))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .strokeBorder(accent.opacity(0.5))
                    )
                    .padding(.vertical, appScale.scaled(2))
            } else if workflow.isRunning {
                // Running workflows keep a faint fill wash + their inline "Running"
                // badge; the rim stays reserved for selection.
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(accent.opacity(0.10))
                    .padding(.vertical, appScale.scaled(2))
            } else {
                Color.clear
            }
        }
        Button {
            // Tap opens the workflow's chat; the write-actions live on the
            // swipe/context controls below. No-op if there's no thread yet.
            guard let threadId = workflow.threadId else { return }
            selection = threadId
        } label: {
            HStack(spacing: 6) {
                WorkflowRowContent(workflow: workflow)
                if workflow.threadId != nil {
                    Image(systemName: "chevron.right")
                        .font(.caption2)
                        .foregroundStyle(TWTheme.textMuted)
                }
            }
        }
        .buttonStyle(.plain)
        .disabled(workflow.threadId == nil)
        .accessibilityHint(workflow.threadId == nil ? "No chat started yet" : "")
        // Pause/resume + run-now (workflowSetEnabled / workflowRunNow bridge
        // actions; Mac-side authority + gates). Run-now is withheld while an
        // execution is live — the Mac would reject it anyway, and a swipe
        // button can't render a disabled state.
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            if !workflow.isRunning {
                Button {
                    Task { await model.runWorkflowNow(workflowId: workflow.id) }
                } label: {
                    Label("Run Now", systemImage: "play.fill")
                }
                .tint(accent)
            }
            Button {
                Task {
                    await model.setWorkflowEnabled(
                        workflowId: workflow.id, enabled: workflow.isPaused)
                }
            } label: {
                workflow.isPaused
                    ? Label("Resume", systemImage: "play.circle")
                    : Label("Pause", systemImage: "pause.circle")
            }
            .tint(workflow.isPaused ? TWTheme.statusSuccess : TWTheme.statusAttention)
        }
        .contextMenu {
            Button {
                Task { await model.runWorkflowNow(workflowId: workflow.id) }
            } label: {
                Label("Run Now", systemImage: "play.fill")
            }
            .disabled(workflow.isRunning)
            Button {
                Task {
                    await model.setWorkflowEnabled(
                        workflowId: workflow.id, enabled: workflow.isPaused)
                }
            } label: {
                workflow.isPaused
                    ? Label("Resume Schedule", systemImage: "play.circle")
                    : Label("Pause Schedule", systemImage: "pause.circle")
            }
        }
        .listRowInsets(rowInsets)
        .listRowSeparator(.hidden)
        .listRowBackground(chrome)
    }

    private func workspaceBoardRow(_ board: RemoteWorkspaceBoard) -> some View {
        let rowInsets = EdgeInsets(
            top: appScale.scaled(3),
            leading: appScale.scaled(16),
            bottom: appScale.scaled(3),
            trailing: appScale.scaled(16)
        )
        let activeCount = board.activeCardCount ?? board.cards?.filter { !($0.archived ?? false) }.count ?? 0
        let archivedCount = board.archivedCardCount ?? board.cards?.filter { $0.archived ?? false }.count ?? 0
        let workspaceName = model.workspaceName(for: board.workspaceId) ?? "Workspace"
        let subtitle = [
            workspaceName,
            "\(activeCount) active",
            archivedCount > 0 ? "\(archivedCount) archived" : nil,
            board.cardsTruncated == true ? "More on Mac" : nil
        ]
        .compactMap { $0 }
        .joined(separator: " · ")
        let chrome = Group {
            if board.pinned == true {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(TWTheme.chroma2.opacity(0.08))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .strokeBorder(TWTheme.chroma2.opacity(0.25))
                    )
                    .padding(.vertical, appScale.scaled(2))
            } else {
                Color.clear
            }
        }
        return HStack(alignment: .top, spacing: 8) {
            Image(systemName: "rectangle.stack")
                .font(.caption)
                .foregroundStyle(TWTheme.chroma2)
                .padding(.top, 2)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(board.name ?? board.id)
                        .font(.body)
                        .foregroundStyle(board.archived == true ? TWTheme.textSecondary : TWTheme.textPrimary)
                        .lineLimit(2)
                    if board.pinned == true {
                        Image(systemName: "pin.fill")
                            .font(.caption2)
                            .foregroundStyle(TWTheme.textMuted)
                    }
                }
                HStack(spacing: 6) {
                    Text(subtitle)
                        .font(.caption2)
                        .foregroundStyle(TWTheme.textTertiary)
                        .lineLimit(1)
                    if board.archived == true {
                        Text("Archived")
                            .font(.caption2.weight(.medium))
                            .padding(.horizontal, 7).padding(.vertical, 2)
                            .background(TWTheme.surface3, in: Capsule())
                            .foregroundStyle(TWTheme.textTertiary)
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .accessibilityLabel("\(board.name ?? "Workspace board"), \(subtitle)")
        .listRowInsets(rowInsets)
        .listRowSeparator(.hidden)
        .listRowBackground(chrome)
    }
}

/// The visual content of a Workflows sidebar row: provider glyph + name, then a
/// subtitle line "provider · schedule · status". A paused (disabled) workflow is
/// dimmed and tagged so it reads as inactive at a glance.
struct WorkflowRowContent: View {
    let workflow: RemoteWorkflow

    private var subtitleParts: [String] {
        var parts: [String] = [TWTheme.providerLabel(workflow.provider)]
        if let schedule = workflow.schedule, !schedule.isEmpty {
            parts.append(schedule)
        }
        if let status = workflow.status, !status.isEmpty {
            parts.append(status.capitalized)
        }
        return parts
    }

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            ProviderLogoIcon(provider: workflow.provider, size: 16)
                .padding(.top, 2)
                .opacity(workflow.isPaused ? 0.5 : 1)
            VStack(alignment: .leading, spacing: 4) {
                Text(workflow.name ?? workflow.id)
                    .font(.body)
                    .foregroundStyle(
                        workflow.isPaused ? TWTheme.textSecondary : TWTheme.textPrimary)
                    .lineLimit(2)
                HStack(spacing: 6) {
                    Text(subtitleParts.joined(separator: " · "))
                        .font(.caption2)
                        .foregroundStyle(TWTheme.textTertiary)
                        .lineLimit(1)
                    if workflow.isPaused {
                        Text("Paused")
                            .font(.caption2.weight(.medium))
                            .padding(.horizontal, 7).padding(.vertical, 2)
                            .background(TWTheme.surface3, in: Capsule())
                            .foregroundStyle(TWTheme.textTertiary)
                    } else if workflow.isRunning {
                        HStack(spacing: 4) {
                            Circle()
                                .fill(TWTheme.statusColor("running"))
                                .frame(width: 6, height: 6)
                            Text("Running")
                                .font(.caption2.weight(.medium))
                                .foregroundStyle(TWTheme.statusColor("running"))
                        }
                    }
                    // Slice 7b — loop-progress badge: iteration count + why it stopped
                    // (from the latest loop execution the Mac projected). Mirrors the
                    // "Paused" capsule style. Absent for non-loop / never-run workflows.
                    if let count = workflow.loopIterationCount, count > 0 {
                        Text(workflow.loopStopReason.map { "\(count)× · \($0)" } ?? "\(count)×")
                            .font(.caption2.weight(.medium))
                            .lineLimit(1)
                            .padding(.horizontal, 7).padding(.vertical, 2)
                            .background(TWTheme.surface3, in: Capsule())
                            .foregroundStyle(TWTheme.textSecondary)
                    }
                }
            }
            Spacer(minLength: 0)
        }
    }
}

/// A running thread's indicator: the monoline ghost mark pulsing slowly, the
/// same mark and cadence as the transcript's LiveActivityAnchor ("Working…").
/// The accent rim now means selection only, so this is what tells a live run
/// apart from the open thread. Holds the mark solid under Reduce Motion.
private struct ThreadRunningGhost: View {
    let accent: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.appScale) private var appScale
    @State private var pulsing = false

    var body: some View {
        GhostMonolineMarkView(size: appScale.scaled(15), glow: false, tint: accent)
            .opacity(reduceMotion || pulsing ? 1 : 0.45)
            .animation(
                reduceMotion
                    ? nil
                    : .easeInOut(duration: 0.85).repeatForever(autoreverses: true),
                value: pulsing)
            .onAppear { pulsing = true }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Running")
    }
}

struct TaskRow: View {
    let card: RemoteTaskCard
    let pendingAttentionCount: Int
    var nested: Bool = false
    /// Title ink: amber while parked on the user, the user's diff green/red
    /// for an unread settled result, nil for an ordinary row.
    var rowTone: TWThreadRowTone? = nil
    @Environment(\.appScale) private var appScale

    private var nestIcon: String {
        if card.isGuestSideChat || card.isIsolatedSideChat {
            return "arrow.left.arrow.right"
        }
        return "arrow.turn.down.right"
    }

    private var accent: Color {
        card.isEnsemble ? TWTheme.providerAccent("ensemble") : TWTheme.providerAccent(card.provider)
    }

    var body: some View {
        HStack(alignment: .top, spacing: appScale.scaled(8)) {
            if nested || card.parentChatId != nil {
                Image(systemName: nestIcon)
                    .font(.caption2)
                    .foregroundStyle(TWTheme.textTertiary)
                    .padding(.top, 4)
            }
            // First-party provider logo from design-assets (vendored package
            // resources). Ensemble / unknown providers fall back to TaskWraith's
            // provider glyph. Sub-agents with a character identity get their identicon.
            if let agentName = card.agentName {
                AgentIdentityBadge(
                    name: agentName, accentHex: card.agentAccent,
                    slug: card.agentSlug, size: appScale.scaled(18))
                    .padding(.top, 2)
            } else {
                ProviderLogoIcon(
                    provider: card.provider, isEnsemble: card.isEnsemble, size: appScale.scaled(16)
                )
                .padding(.top, 2)
            }
            VStack(alignment: .leading, spacing: appScale.scaled(4)) {
                if let agentName = card.agentName {
                    Text(agentName)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(twAgentAccentColor(card.agentAccent))
                        .lineLimit(1)
                }
                // One tidy row: provider/ensemble glyph + a single-line title.
                // The metadata chip row (provider · type · status) is dropped and
                // the title truncates rather than wrapping to a second line. It's
                // one Dynamic Type step smaller but still a text style, so it keeps
                // scaling for accessibility.
                HStack(spacing: appScale.scaled(6)) {
                    Text(card.title ?? card.id)
                        .font(nested ? .footnote : .callout)
                        .foregroundStyle(TWTheme.textPrimary)
                        .lineLimit(1)
                        .twThreadRowToneInk(rowTone)
                        .accessibilityLabel(
                            rowTone.map {
                                TWThreadRowToneInk.accessibilityLabel(
                                    for: $0, title: card.title ?? card.id)
                            } ?? (card.title ?? card.id))
                    // Pending-attention is an actionable "needs you" signal (not a
                    // status chip) — keep it, inline so the row stays one line.
                    if pendingAttentionCount > 0 {
                        Image(systemName: "exclamationmark.bubble.fill")
                            .font(.caption)
                            .foregroundStyle(TWTheme.statusAttention)
                            .accessibilityLabel(
                                pendingAttentionCount == 1
                                    ? "Needs your attention"
                                    : "Needs your attention, \(pendingAttentionCount) items")
                    }
                    if card.isShared ?? false {
                        Image(systemName: "person.2.fill")
                            .font(.caption2)
                            .foregroundStyle(TWTheme.chroma2)
                            .accessibilityLabel("Channel")
                    }
                    // Running is the ghost mark pulsing slowly — the sole running
                    // cue on a row, now that the accent rim means selection only.
                    // Kept last so VoiceOver reads "Running" after the actionable
                    // "needs you" cue instead of wedged mid-phrase.
                    if card.status == "running" {
                        ThreadRunningGhost(accent: accent)
                    }
                    Spacer(minLength: 0)
                }
            }
        }
        .padding(.vertical, appScale.scaled(2))
        .padding(.leading, nested ? appScale.scaled(8) : 0)
    }
}

// ── QR-optional discovery: find other TaskWraith hosts on the tailnet ──────────
/// Presented from the connected shell's overflow menu. Asks the connected host
/// (the "oracle") to enumerate the tailnet, lists the OTHER TaskWraith machines
/// it finds, and pairs with one on tap — POST /v1/beginpair on the target mints
/// a fresh session and the 6-digit SAS confirm still happens on that host.
struct TailnetDiscoverySheet: View {
    @ObservedObject var model: RemoteSessionModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.twGlassSheetHosted) private var glassSheetHosted
    /// macIdentityPubKey of the host currently being paired (POST /v1/beginpair
    /// in flight), so its row shows a spinner and the others disable.
    @State private var pairingHostId: String?

    private var canvasFill: Color {
        glassSheetHosted ? Color.clear : TWTheme.appBg
    }

    private var cardFill: Color {
        twGlassSheetChromeFill(glassSheetHosted: glassSheetHosted) ?? TWTheme.surface1
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(
                        "TaskWraith asks \(model.macDisplayName.isEmpty ? "this host" : model.macDisplayName) to look for your other computers on the same Tailscale network. You still confirm a 6-digit code on each new host."
                    )
                    .font(.footnote)
                    .foregroundStyle(TWTheme.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)

                    if model.isDiscoveringHosts {
                        HStack(spacing: 10) {
                            ProgressView().controlSize(.small).tint(TWTheme.chroma1)
                            Text("Searching your tailnet…")
                                .font(.subheadline).foregroundStyle(TWTheme.textPrimary)
                            Spacer(minLength: 0)
                        }
                        .padding(14)
                        .background(
                            cardFill, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    } else if let error = model.discoveryError {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(alignment: .top, spacing: 9) {
                                Image(systemName: "exclamationmark.triangle.fill")
                                    .foregroundStyle(TWTheme.statusFailed)
                                Text(error)
                                    .font(.footnote).foregroundStyle(TWTheme.textPrimary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            searchButton(title: "Try again")
                        }
                        .padding(14)
                        .background(
                            cardFill, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    } else if model.discoveredHosts.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("No other TaskWraith hosts found on your tailnet.")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(TWTheme.textPrimary)
                            Text(
                                "Make sure TaskWraith is running on the other computer with remote access enabled, then search again."
                            )
                            .font(.footnote).foregroundStyle(TWTheme.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                            searchButton(title: "Search again")
                        }
                        .padding(14)
                        .background(
                            cardFill, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    } else {
                        VStack(spacing: 0) {
                            ForEach(Array(model.discoveredHosts.enumerated()), id: \.element.id) {
                                index, host in
                                if index > 0 {
                                    Rectangle().fill(TWTheme.border).frame(height: 1)
                                }
                                discoveredRow(host)
                            }
                        }
                        .background(
                            cardFill, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        searchButton(title: "Search again")
                    }
                }
                .frame(maxWidth: 520)
                .frame(maxWidth: .infinity)
                .padding(18)
            }
            .background(canvasFill)
            .navigationTitle("Find hosts")
            #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        // Kick off discovery as soon as the sheet appears.
        .task { await model.discoverHosts() }
    }

    private func discoveredRow(_ host: DiscoveredHostInfo) -> some View {
        let pairing = pairingHostId == host.id
        return Button {
            // Begin on-demand pairing on the target. Only leave the sheet once
            // the connect kicked off (the SAS confirm then surfaces in the main
            // pairing flow); on failure stay put and show discoveryError.
            pairingHostId = host.id
            Task {
                let ok = await model.pairDiscoveredHost(host)
                pairingHostId = nil
                if ok { dismiss() }
            }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: twHostGlyph(host.hostPlatform))
                    .font(.title3)
                    .foregroundStyle(TWTheme.chroma1)
                VStack(alignment: .leading, spacing: 2) {
                    Text(host.macDisplayName ?? "TaskWraith host")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(TWTheme.textPrimary)
                        .lineLimit(1)
                    Text(pairing ? "Starting pairing…" : "Tap to pair")
                        .font(.caption).foregroundStyle(TWTheme.textSecondary)
                }
                Spacer(minLength: 0)
                if pairing {
                    ProgressView().controlSize(.small).tint(TWTheme.chroma1)
                } else {
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(TWTheme.textMuted)
                }
            }
            .contentShape(Rectangle())
            .padding(.vertical, 11)
            .padding(.horizontal, 14)
        }
        .buttonStyle(.plain)
        .disabled(pairingHostId != nil)
    }

    private func searchButton(title: String) -> some View {
        Button {
            Task { await model.discoverHosts() }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "arrow.clockwise").font(.subheadline.weight(.semibold))
                Text(title).font(.subheadline.weight(.semibold))
            }
            .foregroundStyle(TWTheme.chroma1)
        }
        .buttonStyle(.plain)
        .disabled(model.isDiscoveringHosts)
    }
}

// ── Thread detail: the transcript parity surface ──────────────────────────────
