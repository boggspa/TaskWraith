# How to: Chat Types

**Platform:** Electron

## What it is
TaskWraith supports General chats and workspace-scoped threads. Off sends to one model; Panel starts with a coordinator who assigns work; Team starts enabled peers concurrently to claim shared work. It also supports scheduled Workflows, linked children — agent-delegated sub-threads and user-opened side chats — and Channels for human collaboration. A Project is an organizer rather than a separate chat type: it can group top-level chats and threads from either scope.

## Where to find it
Use the sidebar's **Chat** surface for General chats, **Code** for workspace-scoped threads and workspace tools, and **Work** for the **Projects** organizer. Pinned, Recents, Teams & Panels, and Channels sections are scoped to the active Chat or Code surface. Use **+ New** from Chat or Code to start work in that scope.

![Chat surface showing the Chat, Code, and Work switcher plus chat, Channels, and Ensemble sections](../images/chats-and-threads__chat-types.png)

> **Screenshot refreshed:** this capture predates the Channels rename and
> still shows the retired “Shared” sidebar label. The written guidance below is
> current; use the image only as a layout reference until it is recaptured.

## How to use it
1. Choose **Chat** for a General chat or **Code** for a workspace thread, then click **+ New**. Code also exposes workspace Workflows and Workspace Boards.
2. To start a Panel, choose **Panel** in a draft, use **+** in **Teams & Panels**, or convert an eligible idle top-level chat from the composer. Choose **Team** for concurrently started peers.
3. Panels and Teams appear in **Teams & Panels** for their Chat or Code scope; pinned and recently active chats can also appear in Pinned or Recents.
4. To branch off without losing context, open a side chat from the message context menu or let an agent delegate work to a sub-thread — both nest under their parent chat, one level deep.
5. To collaborate with others, share a chat from its **Channel panel**, or paste an invite into **Join a Channel** there to follow one someone else shared with you; channels appear in the matching Chat or Code scope.
6. Switch to **Work** when you want to create nested Projects and group existing top-level chats or threads without changing their original scope.

## Tips & related
- [Sidebar sections](../sidebar-navigation/sidebar-sections.md) — how Chat, Code, Work, and their sections are organized.
- [Workspace and chat tree](../sidebar-navigation/workspace-and-chat-tree.md) — how chats nest under workspaces.
- [Create an Ensemble chat](../ensemble-mode/create-ensemble-chat.md) — running multiple agents in one chat.
- [Sub-thread delegation](sub-thread-delegation.md) and [Side chat](side-chat.md) — linked child chats branched off a parent.
- [Channels tab](../settings-and-configuration/channels-tab.md) — the global overview of channels you host or have joined.
