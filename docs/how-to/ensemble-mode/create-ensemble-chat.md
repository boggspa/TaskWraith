# How to: Create a Panel Chat

**Platform:** Electron

## What it is
A Panel chat is a single thread where multiple provider agents take part in
the same conversation. A Boss/coordinator assigns work and dispatches peers as
appropriate. Each seat must pass its runtime checks before it can speak.
Participants can hand off a turn with `ensemble_yield` when their tools support
it. Cursor and standalone Gemini remain visible in older chats but cannot
join a new Panel.

## Where to find it
Open a new draft and choose **Panel** in the composer before your first send,
click the **+** button in the sidebar's **Teams & Panels** section, or switch an
eligible idle top-level chat in place. **Team** instead starts enabled peers
concurrently to self-claim shared work; **Off** sends to one model.

![New Ensemble draft with its roster controls, participant chips, and Ensemble composer active](../images/ensemble-mode__create-ensemble-chat.png)

## How to use it
1. Create a new draft and choose **Panel** in the composer, or use **+** in **Teams & Panels**.
2. To convert an existing normal chat, wait until the thread is idle, then choose **Panel**. The chat keeps its history.
3. The draft or converted chat opens with a default panel of participants already enabled, shown as a chip strip above the composer. Brand-new ensembles start with a compact panel of up to four providers: the active provider starts as Boss, followed by Captain, Specialist, and an independent Outsider when enough seats are available. A barely configured install falls back to the same four-seat recommended panel, and you can still add seats up to the participant ceiling. Converting an existing single-provider thread seeds exactly one participant from that thread.
4. Click a chip to select that participant; the composer's model and permissions pickers below now read and write that participant's settings. Double-click a chip to open its seat-role picker, where you can toggle **Enabled** and set the seat's authority and stage.
5. Arrange the roster, type your prompt and send. The coordinator assigns and dispatches work to peers as appropriate.
6. To return to a single-provider chat, choose **Off** while the thread is idle and select its provider.

## Tips & related
- [Participant Chip Strip](participant-chip-strip.md) — full detail on selecting, reordering, and editing participants.
- [Saved Roster Presets](saved-roster-presets.md) — apply a saved line-up instead of editing the default panel by hand.
- [Ensemble Orchestration Row](../composer/ensemble-orchestration-row.md) — the orchestration controls for the chat.
- [Round Cards in Transcript](round-cards.md) — how completed rounds are displayed once the ensemble starts responding.
