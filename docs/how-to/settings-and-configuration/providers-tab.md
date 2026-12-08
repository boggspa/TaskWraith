# How to: Providers tab

**Platform:** Electron

## What it is
The Providers tab is where you sign in to each AI provider, manage API keys and CLI paths, and set the approval policies, pause rules, and audit options that apply to every run.

## Where to find it
Open **Settings → AI & Providers → Providers**.

![Providers tab showing provider sign-in cards and agentic policy matrix](../images/settings-and-configuration__providers-tab.png)

## How to use it
The page is one list of rows, like Provider Hub's Providers tab. Each row shows the provider's logo with a status light, its name, and one status line; click a row to open it in place (one row is open at a time). Type in **Filter providers and settings** to narrow the list, and use **Refresh** to re-check the open provider's status.

1. Review the providers. **Connected** lists the ones TaskWraith can run now (a green light, or signed in but out of usage); **Available** lists the rest, with **Sign in** or **Set up** on the right. An amber light means TaskWraith could not confirm the sign-in. The rows cover Codex, Claude, AntiGravity, Kimi, Grok, Muse, Devin, Ollama, Pi, and Mistral; the retired Gemini and Cursor providers remain only as history. A paused provider shows **Paused** on its row.
2. Open a provider's row to sign in. Codex, Grok, Ollama, Muse, and Devin use **Open Terminal to sign in / sign out** (runs the provider's own CLI login); Kimi uses **Open Terminal to sign in** for Kimi Code; Claude uses **Login with Claude** in the browser or an API key; AntiGravity uses its official CLI or your Gemini API key; Pi uses configured upstream API keys; Mistral sets up through its official Vibe wizard. For Codex, use the button once instead of a bare `codex login` — it keeps TaskWraith's state in its own home — then click **Refresh sign-in status**, or turn on **Use my existing Codex sign-in** to borrow the `~/.codex` credential. Devin also accepts a `WINDSURF_API_KEY` / `DEVIN_API_KEY` from your environment and an optional custom API server URL (HTTPS only; HTTP on loopback).
3. In the Codex row, set **Codex sandbox fallback** to control whether TaskWraith offers to rerun a Codex command from the host after a Swift/Xcode sandbox collision.
4. Use **Pause new runs** in any provider row to stop new dispatches to that provider while sign-in and active runs continue — optionally set an **Until** time, a **Reason**, and a **Reroute while paused** fallback so new runs go elsewhere automatically.
5. Under **Command-line tools**, open **Install a CLI** for the official install commands, **CLI locations** to add directories TaskWraith searches for binaries, and **Optional tools** for helpers such as the GitHub CLI.
6. Under **Across providers**, open **Agentic services** to set the policy (ask, always allow, or block) for shell commands, file changes, provider tools, sub-thread delegation, canvas interaction, media editing, and network access — see [Provider Agentic Policies](../approvals-and-permissions/provider-agentic-policies.md) for the full matrix. **API usage** holds usage and credit anchors, **Prompt caching** the cache policy per provider, and **Audit** the providers `/audit` can fall back to plus an optional budget cap.

## Tips & related
- Devin's default model is SWE-1.6 Slow; pick the model and reasoning effort per chat from the composer pickers.
- Ollama's row has an **Ollama endpoint** field (local service only) and a **Default Ollama model** picker split into **Ollama Cloud** and **Local models** groups.
- Muse's row also carries a monthly spend cap.
- [Provider Agentic Policies](../approvals-and-permissions/provider-agentic-policies.md) — full detail on the policy matrix edited here.
- [Provider Tools tab](provider-tools-tab.md) — MCP bridge status, built-in tool catalog, and image-generation key card (Settings → Integrations).
- [Safety and privacy tab](safety-and-privacy-tab.md) — read-only risk summary with deep-links back to this tab.
- [Model usage tab](model-usage-tab.md) — token/cost activity for providers you sign in to here.
