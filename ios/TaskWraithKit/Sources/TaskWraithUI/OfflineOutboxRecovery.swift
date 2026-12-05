import Foundation
import SwiftUI

/// One held outbox prompt, projected for a recovery surface.
///
/// Deliberately a plain value type rather than a live view-model: the outbox is
/// owned by the session model, and a second owner here would give the queue two
/// sources of truth. The inspector renders these rows and calls back with an
/// id; nothing in this file mutates the queue.
public struct OfflineOutboxHeldRow: Identifiable, Sendable, Equatable {
    public let id: String
    public let threadId: String
    public let text: String
    /// Why it was withheld — the transport evidence, e.g.
    /// "the Mac never confirmed it (timeout)".
    public let reason: String
    public let attempts: Int
    public let queuedAt: Date

    public init(
        id: String,
        threadId: String,
        text: String,
        reason: String,
        attempts: Int,
        queuedAt: Date
    ) {
        self.id = id
        self.threadId = threadId
        self.text = text
        self.reason = reason
        self.attempts = attempts
        self.queuedAt = queuedAt
    }

    /// Build a row from an outbox entry, or nil when the entry is not held.
    /// Keeping the filter here is what stops a caller from accidentally
    /// offering "send again" for a prompt that is merely waiting its turn.
    public init?(entry: QueuedComposerSend) {
        guard let reason = entry.heldReason else { return nil }
        self.init(
            id: entry.id,
            threadId: entry.threadId,
            text: entry.text,
            reason: reason,
            attempts: entry.attempts,
            queuedAt: entry.queuedAt)
    }

    /// First non-empty line, clipped for a list row. The full text stays on the
    /// row so a "copy text" action can recover it verbatim.
    public var preview: String {
        let firstLine =
            text.split(whereSeparator: \.isNewline).first.map(String.init) ?? text
        return firstLine.count > Self.previewLimit
            ? String(firstLine.prefix(Self.previewLimit)) + "…"
            : firstLine
    }

    public static let previewLimit = 120

    /// "tried 3 times", or nil when it has only ever been offered once.
    public var attemptsLine: String? {
        guard attempts > 1 else { return nil }
        return "tried \(attempts) times"
    }
}

/// Copy for the recovery surface. Static so both the sheet and any report line
/// say the same thing — two phrasings of "we are not sure this ran" is how a
/// product teaches users to distrust both.
public enum OfflineOutboxRecoveryCopy {
    public static let title = "Not confirmed"

    public static let explanation =
        "These prompts were sent, but your Mac never confirmed them. "
        + "They may already have run, so they will not be sent again automatically. "
        + "Check the thread, then send again or discard."

    public static func countLine(_ count: Int) -> String {
        count == 1 ? "1 prompt waiting for you" : "\(count) prompts waiting for you"
    }
}

/// Minimal inspector for held prompts: read the text, send it again deliberately,
/// or discard it. Mount it from wherever the outbox already surfaces (the
/// composer, or a settings recovery section) and pass the model's callbacks.
///
/// No state and no transport: the parent owns the queue, so this cannot disagree
/// with it. Copy is delegated too, because the pasteboard API is platform
/// specific and the caller already has one.
public struct OfflineOutboxInspectorSheet: View {
    public let rows: [OfflineOutboxHeldRow]
    public let onSendAgain: (String) -> Void
    public let onCopyText: (String) -> Void
    public let onDiscard: (String) -> Void

    public init(
        rows: [OfflineOutboxHeldRow],
        onSendAgain: @escaping (String) -> Void,
        onCopyText: @escaping (String) -> Void,
        onDiscard: @escaping (String) -> Void
    ) {
        self.rows = rows
        self.onSendAgain = onSendAgain
        self.onCopyText = onCopyText
        self.onDiscard = onDiscard
    }

    @Environment(\.dismiss) private var dismiss

    public var body: some View {
        NavigationStack {
            List {
                Section {
                    Text(OfflineOutboxRecoveryCopy.explanation)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                if rows.isEmpty {
                    // Reachable by acting on the last row while the sheet is up.
                    // Say the queue is clear rather than showing an empty section
                    // header, which reads like a rendering failure.
                    Section {
                        Text("Nothing left to review.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                Section(OfflineOutboxRecoveryCopy.countLine(rows.count)) {
                    ForEach(rows) { row in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(row.preview)
                                .font(.callout)
                                .lineLimit(2)
                            Text(row.reason)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            if let attempts = row.attemptsLine {
                                Text(attempts)
                                    .font(.caption2)
                                    .foregroundStyle(.tertiary)
                            }
                            HStack(spacing: 12) {
                                Button("Send again") { onSendAgain(row.id) }
                                    .buttonStyle(.borderedProminent)
                                Button("Copy text") { onCopyText(row.text) }
                                    .buttonStyle(.bordered)
                                Button("Discard", role: .destructive) { onDiscard(row.id) }
                                    .buttonStyle(.borderless)
                            }
                            .font(.caption)
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            .navigationTitle(OfflineOutboxRecoveryCopy.title)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}
