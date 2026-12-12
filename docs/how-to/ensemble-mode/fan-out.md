# Parallel dispatch in a Panel

**Platform:** Electron

Panel dispatch begins with a Boss/coordinator, who assigns work and may
dispatch peers in parallel where available. Team dispatch starts enabled peers
concurrently, and they self-claim shared work. Off sends to one model.

## Run one lead and four implementation workers

Use this when four tasks can be implemented independently. For a small change,
use one agent instead: every worker can consume provider quota.

1. In **Settings → AI & Providers → Panel roster**, choose **+ Lead + 4 workers**.
   The button appears after a configured provider is available. It creates an
   editable preset using the active configured provider or the first available
   one. It does not start any runs or change your other presets.
2. Review all five models and their settings. The Lead is the Boss; Worker1
   through Worker4 have the Worker stage. The existing **5-seat Balanced**
   preset includes only one Worker. For a same-model comparison, use the same
   provider, model and reasoning level on every seat.
3. Open a fresh workspace chat, select **Panel**, apply the saved preset and
   choose a thread permission tier appropriate for edits, such as **Accept Edits**.
   Send a normal Panel message, not a direct message to the Lead. For example,
   follow this line with your task and its acceptance checks:

   > Dispatch the four independent tasks to the four workers in parallel in this
   > checkout, one per worker. Wait for their handoffs, integrate the changes
   > and verify the combined result here. Report any blocked or missing work.

The Lead needs access to `ensemble_fanout`. For a shared checkout the expected
call uses `targetStage=workers`, `mode=locked_writers`, `isolation=off` and a
separate brief and non-overlapping write scope per worker. Reserve common files
for the Lead after the workers finish. An unscoped worker can receive read-only
work instead. The preset does not override permissions, capacity or a pinned
workspace policy. When using isolated worktrees, review and promote the desired
candidates before verifying the combined result in the target checkout.

## Check what actually ran

- Check the dispatch receipt for four distinct writer lanes. A queued lane has
  not started; to establish concurrency, check for overlapping run times.
- Check all four results after `ensemble_await`. A settled lane can have failed.
  Confirm the Lead received the changed paths, checks and any handoff details.
- Inspect the combined diff and run the task's acceptance checks in the target
  checkout. A roster, dispatch receipt or successful join alone does not prove
  delivery.

## Legacy controls

The old **Fan-Out** and **Turns** controls are no longer offered for new
dispatches. Historical chats and records can still contain fan-out information;
the saved `ensemble` identifiers and tool names remain available for
compatibility. Legacy mixed-tier Panels retain their existing runtime until a
thread tier is chosen.

See [Panel orchestration](../composer/ensemble-orchestration-row.md) and
[Create a Panel chat](create-ensemble-chat.md) for the current controls.
