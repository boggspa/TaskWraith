# Parallel dispatch and legacy controls

**Platform:** Electron

Panel dispatch begins with a Boss/coordinator, who assigns work and may
dispatch peers in parallel where available. Team dispatch starts enabled peers
concurrently, and they self-claim shared work. Off sends to one model.

The old **Fan-Out** and **Turns** controls are no longer offered for new
dispatches. Historical chats and records can still contain fan-out information;
the saved `ensemble` identifiers and tool names remain available for
compatibility. Legacy mixed-tier Panels retain their existing runtime until a
thread tier is chosen.

See [Panel orchestration](../composer/ensemble-orchestration-row.md) and
[Create a Panel chat](create-ensemble-chat.md) for the current controls.
