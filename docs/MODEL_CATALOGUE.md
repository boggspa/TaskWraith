# Model Catalogue

**Platform:** Electron

TaskWraith's model picker is provider-aware: choose a provider, then a model,
the reasoning level it supports, and (where offered) a Fast tier. This page is
the concise, public reference for the curated picker catalogue.

> **Snapshot: 7 September 2026.** Your actual picker is still governed by the
> provider CLI, your account and plan, and (for Ollama) the models installed on
> your machine. Codex is refreshed from its live provider catalogue when
> available; the rows below describe TaskWraith's curated fallback and the
> standard options it presents. Rows added or corrected after the current
> public `master` tag describe this checkout and are not a release guarantee.

## Reading the catalogue

- **Default** marks TaskWraith's initial selection for a new provider seat.
- **Reasoning** uses the composer's common ladder: **Light**, **Medium**,
  **High**, **Extra**, **Max**, **Ultracode**, **persistent**, and **UltraTask**. A dash means that model has
  no configurable TaskWraith reasoning control.
- **Fast** is provider-specific: **Toggle** exposes the Fast control in the
  picker, **Included** means the provider's model is always Fast, and **Pair**
  means normal and Fast are separate model rows. Fast availability and pricing
  depend on the provider plan.

The thin colour rail beside each provider is the same provider hue used by the
in-app New Additions notification. The marks are the actual first-party
provider logos from the project's [provider-logo catalogue](../design-assets/provider-logos/README.md),
not the monoline glyph set.

## Provider catalogue

<table>
  <tr>
    <td width="10" bgcolor="#705AFF"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-codex-cloud.png" alt="Codex logo" width="34" />
    </td>
    <td valign="middle"><strong>Codex / OpenAI</strong><br /><sub>Violet provider hue · active for new runs</sub></td>
  </tr>
</table>

| Model                                         | Reasoning                                       | Fast   | Notes                                                            |
| --------------------------------------------- | ----------------------------------------------- | ------ | ---------------------------------------------------------------- |
| **GPT-6.2-Astra** `gpt-6.2-astra`             | Light · Medium · High · Extra · Max · Ultracode | Toggle | Leads the picker from 2026-11-17. Not the seat default.          |
| **GPT-6.2-Sol** `gpt-6.2-sol`                 | Light · Medium · High · Extra · Max             | Toggle | Everyday coding and editing. New Work chats start here.          |
| **GPT-6-Astra** `gpt-6-astra`                 | Light · Medium · High · Extra · Max · Ultracode | Toggle | Led the picker from 2026-09-03. Not the seat default.            |
| **GPT-6.1-Sol** `gpt-6.1-sol`    | Light · Medium · High · Extra · Max             | Toggle | Near-Astra performance at a lower cost. Rolling out 2026-09-29.  |
| **GPT-6.1 Terra** `gpt-6.1-terra`             | Light · Medium · High · Extra · Max             | Toggle | Fast, efficient visual reasoning, computer use and writing. 2026-10-27. |
| **GPT-6-Sol** `gpt-6-sol`                     | Light · Medium · High · Extra · Max             | Toggle | Complex coding and agentic work. Rolling out from 2026-09-22.    |
| **GPT-6-Luna** `gpt-6-luna`                   | Light · Medium · High · Extra · Max             | Toggle | Most efficient GPT-6 for focused, high-volume tasks.             |
| **GPT-5.6-Sol** `gpt-5.6-sol`                 | Light · Medium · High · Extra · Max · Ultracode | Toggle | Latest frontier agentic coding model.                            |
| **GPT-5.6-Terra** `gpt-5.6-terra`             | Light · Medium · High · Extra · Max · Ultracode | Toggle | Balanced agentic coding for everyday work.                       |
| **GPT-5.6-Luna** `gpt-5.6-luna`               | Light · Medium · High · Extra · Max             | Toggle | Fast and affordable agentic coding.                              |
| **GPT-5.5** `gpt-5.5`                         | Light · Medium · High · Extra                   | Toggle | Previous generation; the GPT-5.6 rollout was account-dependent.  |

GPT-6.2 Astra and GPT-6.2 Sol (2026-11-17) are live in ChatGPT Work and Codex
on supported plans: 1,050,000 window, 128K max output, Fast mode at 2x, and
$8 / $40 (Astra, cache reads $0.40) or $2 / $10 (Sol, cache reads $0.10) per
1M tokens. Prompts over 272K input tokens bill at 2x input and cache and 1.5x
output. Codex CLI 0.159.0 carried no metadata row for either id on this
account's catalogue the same day, so both join
`CODEX_STAGED_ROLLOUT_MODEL_IDS`. Codex CLI 0.169.0 reported both models
with Fast and Ultracode. The live catalogue supplies any additional reasoning
levels and account-dependent speed tiers. GPT-6.1 Sol stays the static seat
default.

GPT-6.1 Sol (2026-09-29) follows the same pattern: 1,050,000 window, Low..Max
with a Medium default, Fast mode, no `ultra`, staged. Codex CLI 0.155.1 has no
metadata row for it yet and this account's turn was refused as unsupported.

GPT-6.1 Terra (2026-10-27) shares that shape: 1,050,000 window and 128K max
output on its official model page, Low..Max with a Medium default, Fast mode,
no documented `ultra`, at $1 / $5 per Mtok ($0.05 cached; $2 / $7.50 above
272K input). Unlike 6.1 Sol at launch it is not staged: Codex CLI 0.159.0's
catalogue already lists it, with a 500K working window that TaskWraith's
long-context override raises to the API window.

GPT-6 Sol and GPT-6 Luna began rolling out on 2026-09-22 (Codex changelog,
alongside Codex CLI 0.155.0). Their official model pages document a
None..Max reasoning ladder, a 1,050,000-token window, 128K max output and Fast
mode; no `ultra` tier is documented, so TaskWraith withholds Ultracode until the
live catalogue lists it. Until an account's live `model/list` carries the rows,
TaskWraith appends them through `CODEX_STAGED_ROLLOUT_MODEL_IDS`, exactly as it
did for the GPT-5.6 trio; on an unramped account or an older CLI, OpenAI refuses
a ChatGPT-account turn with "model is not supported".

GPT-5.4, GPT-5.4 Mini and GPT-5.3 Codex Spark were **retired from the lineup on
2026-09-18** by product decision. OpenAI published no sunset for any of them —
they were the whole of `CODEX_EXPLICITLY_RUNNABLE_MODEL_IDS`, kept offered while
CLI discovery omitted them. They now carry that date in
`CODEX_MODEL_RETIREMENTS`, so every offer surface drops them while saved chats
keep their labels.

<table>
  <tr>
    <td width="10" bgcolor="#B16105"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-claude.png" alt="Claude logo" width="34" />
    </td>
    <td valign="middle"><strong>Claude / Anthropic</strong><br /><sub>Clay provider hue · active for new runs</sub></td>
  </tr>
</table>

| Model                                               | Reasoning                                       | Fast   | Notes                                                  |
| --------------------------------------------------- | ----------------------------------------------- | ------ | ------------------------------------------------------ |
| **Opus 5.5** `claude-opus-5-5`                      | Light · Medium · High · Extra · Max · Ultracode | Toggle | 1M context by default, always-on adaptive thinking.    |
| **Opus 5** `claude-opus-5`                          | Light · Medium · High · Extra · Max · Ultracode | Toggle | 1M context by default, adaptive thinking.              |
| **Fable 5.2** `claude-fable-5-2`                    | Light · Medium · High · Extra · Max · Ultracode | Toggle | 1M context, adaptive thinking. High default effort.    |
| **Fable 5.1 Legacy** `claude-fable-5-1`             | Light · Medium · High · Extra · Max · Ultracode | —      | 1M context, adaptive thinking.                         |
| **Sonnet 5.5** `claude-sonnet-5-5`                  | Light · Medium · High · Extra · Max · Ultracode | —      | 1M context, adaptive thinking. High default effort.    |
| **Sonnet 5** `claude-sonnet-5` **(Default)**        | Light · Medium · High · Extra · Max · Ultracode | —      | 1M context, extended thinking.                         |
| **Fable 5 Legacy** `claude-fable-5`                 | Light · Medium · High · Extra · Max · Ultracode | —      | 1M context legacy Fable, adaptive thinking.            |
| **Sonnet 4.6 Legacy** `claude-sonnet-4-6`           | Light · Medium · High · Max                     | —      | 200K context legacy Sonnet.                            |
| **Opus 4.8 1M Legacy** `claude-opus-4-8-1m`         | Light · Medium · High · Extra · Max · Ultracode | Toggle | 1M context legacy Opus, extended thinking.             |
| **Opus 4.7 1M Legacy** `claude-opus-4-7-1m`         | Light · Medium · High · Extra · Max · Ultracode | Toggle | 1M context legacy Opus.                                |
| **Haiku 5.5** `claude-haiku-5-5`                    | Light · Medium · High · Extra · Max · Ultracode | —      | 1M context, adaptive thinking. Medium default effort.  |
| **Haiku 4.5** `claude-haiku-4-5`                    | —                                               | —      | Fast and efficient; no configurable reasoning control. |

Opus 5.5 (released 2026-09-22; $4 / $20 per 1M tokens, cache reads $0.20) dispatches
only through Claude Code 2.1.280 or newer: 2.1.276 rejects the id with
`claude_code_version_too_old`. Opus 5 keeps its row and label.

Fable 5.2 (released 2026-11-09; $8 / $40 per 1M tokens, cache reads $0.20, 1M
context, 128K max output, always-on adaptive thinking with a High default
effort) is the current Fable row and the first Fable with a paid Fast tier
($16 / $80 upstream, no beta header). It also joins the Claude fast-mode
allow-list `CLAUDE_FAST_MODE_MODEL_IDS`, which the run boundary checks before
forwarding the setting to Claude. The bare `fable` alias now resolves to it;
Fable 5.1 moves to Legacy, and forced `tool_choice`, `temperature`, `top_p` and
`top_k` are rejected on this model.

Sonnet 5.5 (released 2026-09-28; $2 / $10 per 1M tokens, cache reads $0.20, no
Fast mode) dispatches through Claude Code 2.1.284. Sonnet 5 stays the default.

Haiku 5.5 is the current Haiku ($0.10 / $0.50 per 1M tokens for prompts up to
100K, $0.50 / $2.50 beyond; no Fast mode). Unlike Haiku 4.5 it takes the full
effort ladder, so the Claude CLI receives its `--effort` flag. Haiku 4.5 keeps
its row, and the bare `haiku` alias is still passed through to the CLI.

<table>
  <tr>
    <td width="10" bgcolor="#0073E6"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-kimi.png" alt="Kimi logo" width="34" />
    </td>
    <td valign="middle"><strong>Kimi / Moonshot</strong><br /><sub>Blue provider hue · catalogued for admitted runtimes; packaged source-ahead builds await a commissioned tuple</sub></td>
  </tr>
</table>

| Model                                          | Reasoning        | Fast               | Notes                                            |
| ---------------------------------------------- | ---------------- | ------------------ | ------------------------------------------------ |
| **K2.8 Preview** `kimi-k2.8-preview` **(Default)** | Low · High · **Max** | — | Rolled out 2026-09-11 onto the UNCHANGED `kimi-for-coding` wire id, so it is the route the retired combined "K2.7 Coding" row already dispatched with Fast off. It took K3's effort axis and a 1M window on every membership tier. `kimi-k2.7-code` resolves forward to this row. |
| **K2.7 Code Highspeed** `kimi-k2.7-code-highspeed` | On (fixed) | — | Its own picker row since 2026-09-11, not K2.8's Fast tier: Highspeed stayed on K2.7 when the standard route moved, so it keeps a 256K window, always-on thinking and no effort axis. No Kimi row carries a Fast toggle any more. |
| **K3.1 Pro** `kimi-k3.1-pro`                   | Low · High · Max | —                  | Managed `kimi-code/k3.1-pro` route, added 2026-10-27: Moonshot's post-trained K3 successor with a fixed 1,048,576-token window, $2 / $10 per Mtok ($0.20 cache hit). |

Both K3 rows, **K3 (1M)** `kimi-k3` and **K3 (256K)** `kimi-k3-256k`, left
the pickers on 2026-10-27 by user decision. Kimi Code still configures
`k3` and `k3-256k`, so TaskWraith ignores those aliases, and saved chats,
scheduled runs and Ensemble seats that name either one move forward to
K3.1 Pro with their effort intact. The K3 labels, rates and windows stay so
history still reads correctly. The `k3.1-pro-highspeed` sibling is not offered.

<table>
  <tr>
    <td width="10" bgcolor="#757575"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-grok-on-light.png" alt="Grok logo" width="34" />
    </td>
    <td valign="middle"><strong>Grok / xAI</strong><br /><sub>Neutral provider hue · active for new runs</sub></td>
  </tr>
</table>

| Model                                               | Reasoning           | Fast     | Notes                                                |
| --------------------------------------------------- | ------------------- | -------- | ---------------------------------------------------- |
| **Grok 4.7** `grok-4.7` **(Default)**               | Low · Medium · High · Extra-high | Pair | 500K-context coding model; Fast is a separate row.   |
| **Grok 4.7 Fast** `grok-4.7-fast`                   | Low · Medium · High · Extra-high | Included | The Fast route of the 4.7 pair.                      |
| **Grok 4.6 Fast** `grok-4.6`                        | Low · Medium · High · Extra-high | Included | 500K-context coding model; Fast is provider-encoded. |
| **Grok 4.5 Fast** `grok-4.5`                        | Low · Medium · High | Included | Previous default; retained as a selectable row.      |

Grok Composer 2.5 Fast (`grok-composer-2.5-fast`) was **retired on 2026-09-18**.
It was xAI's resale row; Cursor's own `composer-2.5` / `composer-2.5-fast` pair
is a different provider and is unaffected. Persisted Grok seats pinned to it
migrate to Grok 4.7.

<table>
  <tr>
    <td width="10" bgcolor="#8C7508"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-cursor-on-light.png" alt="Cursor logo" width="34" />
    </td>
    <td valign="middle"><strong>Cursor</strong><br /><sub>Mustard provider hue · managed runs with native and TaskWraith tools</sub></td>
  </tr>
</table>

Managed Cursor is selectable for new runs and supports both Cursor's native
tools and TaskWraith's governed tool gateway. The selected permission posture
and workspace Tool Grants apply to TaskWraith-mediated calls; see
[Trust & Safety](TRUST_AND_SAFETY.md) for provider-native boundaries.

| Model                                                   | Reasoning           | Fast     | Notes                                                 |
| ------------------------------------------------------- | ------------------- | -------- | ----------------------------------------------------- |
| **Composer 2.5 Fast** `composer-2.5-fast` **(Default)** | —                   | Included | Fast route is encoded in the selected model row.      |
| **Composer 2.5** `composer-2.5`                         | —                   | Pair     | Select this normal row or its Fast counterpart above. |
| **Cursor Grok 4.6** `grok-4.6`                          | Low · Medium · High · Extra-high | Toggle | First-party Cursor model pool with 256K context.       |

Cursor Grok 4.5 is retired: Cursor's catalogue no longer carries the family and
rejects its wire ids. Stored 4.5 seats migrate onto 4.6 before launch.

<table>
  <tr>
    <td width="10" bgcolor="#308713"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-antigravity.png" alt="AntiGravity logo" width="34" />
    </td>
    <td valign="middle"><strong>AntiGravity / Google</strong><br /><sub>Green provider hue · consented official CLI + separately billed Gemini API-key lanes</sub></td>
  </tr>
</table>

The separately consented official `agy` CLI lane follows the signed-in
AntiGravity subscription catalogue. Its newest families are:

| Model                                                           | Reasoning           | Fast | Notes                                                                      |
| --------------------------------------------------------------- | ------------------- | ---- | -------------------------------------------------------------------------- |
| **Gemini 4 Argon** `gemini-4-argon-{low,medium,high}` | Low · Medium · High | — | 1M shared context; offered during rollout without a TaskWraith subscription gate. |
| **Gemini 3.8 Flash** `gemini-3.8-flash-{low,medium,high}`        | Low · Medium · High | —    | Authenticated `agy models` catalogue; the standalone Host's default row.       |
| **Gemini 3.7 Flash** `gemini-3.7-flash-{low,medium,high}`        | Low · Medium · High | —    | Authenticated `agy models` catalogue; availability remains account-controlled. |

The picker presents **Gemini 4 Argon** once per subscription route; its existing
effort ladder selects the concrete Low, Medium, or High wire variant. Limits
retains Google's separate **Gemini 4 Argon Weekly** pool alongside the shared
Gemini and Claude/GPT windows, with the reported percentage and reset time.

The independent bring-your-own-key lane curates the authenticated Gemini API
`models.list` response, so the live picker—not a frozen documentation table—is
authoritative. Its current static fallback floor is:

| Model                                                               | Reasoning | Fast | Notes                                                       |
| ------------------------------------------------------------------- | --------- | ---- | ----------------------------------------------------------- |
| **Gemini 4 Argon** `gemini-api:gemini-4-argon` | Provider default (Medium) | — | 1M shared context; introductory $2/$10 per Mtok through 2026-11-30, then $4/$20. |
| **Gemini 3.6 Flash** `gemini-api:gemini-3.6-flash`                  | —         | —    | Latest balanced model for agentic and multimodal work.      |
| **Gemini 3.5 Flash** `gemini-api:gemini-3.5-flash`                  | —         | —    | Sustained frontier performance for agentic and coding work. |
| **Gemini 3.1 Pro Preview** `gemini-api:gemini-3.1-pro-preview`      | —         | —    | Preview-tier reasoning model retained in the fallback floor. |
| **Gemini 3.1 Flash-Lite** `gemini-api:gemini-3.1-flash-lite`        | —         | —    | Lowest-cost row for high-throughput execution.              |

Live discovery preserves its labels and order for both lanes. Argon offers
supplement admitted catalogues even when account discovery does not advertise
them yet. Upstream access failures surface as normal failed runs; TaskWraith
adds no Ultra subscription check or rollout restriction. The consent-gated CLI catalogue has a
current mixed-family floor so a transient `agy models` failure does not hide
the provider; the API-key lane likewise retains bounded fallback rows, and the
rows above are exactly that floor — Argon and the 3.6, 3.5, and 3.1 families. The
2.5 family was dropped from the floor because `gemini-2.5-flash` now 404s as
"no longer available to new users". A stale row still fails visibly at
dispatch. See Google's
[Gemini API model catalogue](https://ai.google.dev/gemini-api/docs/models) for
the upstream API lifecycle and the
[Argon launch guide](https://ai.google.dev/gemini-api/docs/generate-content/latest-model)
for its shared input/thinking/output window. This catalogue update uses the
existing streaming path; it does not enable automatic long decode continuation.

<table>
  <tr>
    <td width="10" bgcolor="#1671EA"></td>
    <td valign="middle"><strong>Muse Code / Meta</strong><br /><sub>Meta blue provider hue · active for new runs</sub></td>
  </tr>
</table>

| Model                                                       | Reasoning                                 | Fast | Notes                                                                             |
| ----------------------------------------------------------- | ----------------------------------------- | ---- | --------------------------------------------------------------------------------- |
| **Muse Wonder 1.0** `muse-wonder-1.0`                     | Light · Medium · High · Extra · Max · Ultracode | —    | 1M context · $4.00/$20.00 per Mtok. Muse Code and Meta Model API; released 12 October 2026. |
| **Muse Wonder Full 1.0** `muse-wonder-full-1.0`           | Light · Medium · High · Extra · Max · Ultracode | —    | 1M context · advanced coding and long-running agents. Available in Muse Code; API pricing is unpublished. |
| **Muse Spark 1.3** `muse-spark-1.3`                         | Light · Medium · High · Extra · Max · Ultracode | —    | 1M context · $1.25/$4.25 per Mtok. Meta's newest Spark, released 2 September 2026. |
| **Muse Contributor Spark 1.3** `muse-spark-1.3-contributor` | Light · Medium · High · Extra · Max · Ultracode | —    | 1M context · $0.10/$0.20 per Mtok. Content may be used for product improvement.   |
| **Muse Spark 1.2** `muse-spark-1.2` **(Default)**           | Light · Medium · High · Extra · Max · Ultracode | —    | 1M context · $1.25/$4.25 per Mtok.                                                |
| **Muse Contributor Spark 1.2** `muse-spark-1.2-contributor` | Light · Medium · High · Extra · Max · Ultracode | —    | 1M context · $0.10/$0.20 per Mtok. Content may be used for product improvement.   |

Muse's model lifecycle is provider-published from the local Muse CLI catalogue,
so the live picker follows the CLI's own current-model set; the rows above are
TaskWraith's curated fallback, and Spark 1.2 retains its existing seat default.
Both Wonder rows remain selectable with subscription or API authentication;
TaskWraith adds no authentication-mode filter. Meta's public
[Wonder model page](https://dev.meta.ai/models/muse-wonder) currently documents
Wonder Full through Muse Code subscriptions and publishes API rates only for
Wonder. The Muse Code catalogue reports a 1,007,997-token context window for
both Wonder models. Muse's own picker labels its stops **Minimal ·
Low · Medium · High · Extra High · Max · Ultra**; the Reasoning column above maps
them onto the shared ladder vocabulary.

<table>
  <tr>
    <td width="10" bgcolor="#D44404"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-mistral.png" alt="Mistral logo" width="34" />
    </td>
    <td valign="middle"><strong>Mistral Vibe</strong><br /><sub>Mistral orange provider hue · active for new runs</sub></td>
  </tr>
</table>

| Model                                                | Reasoning     | Fast | Notes                                                          |
| ---------------------------------------------------- | ------------- | ---- | -------------------------------------------------------------- |
| **Mistral Medium 3.5** `mistral-medium-3.5` **(Default)** | off…max   | —    | 256K context · flagship · $1.50/$7.50 per Mtok. Vibe 2.25 default. **Retires 2027-04-30** when Mistral takes it off the API in favour of Mistral Large 4; the pickers warn until then. |
| **GLM-5.2 (Mistral Hosted)** `glm-5-2`               | off…max       | —    | 1M context · Vibe subscription extra · $1.40/$4.40 per Mtok.   |
| **GLM-5.3 (Mistral Hosted)** `glm-5-3`               | off…max       | —    | 1M context · Vibe subscription extra · $1.40/$4.40 per Mtok. Added 2026-09-21. Price and window **carried forward from GLM-5.2**. |
| **Mistral Large 4** `mistral-large-4`                | off…max       | —    | 524K context · flagship ("Le Chonk": 1.05T total / 49B active MoE, image input) · $0.68/$2.09 per Mtok **launch discount** (list $1.36/$4.18) · **API key only**. Public preview, added 2026-10-06. The window is the 524,288 `api.mistral.ai/v1/models` reports, not the model card's 1M. Mistral's API exposes only `none`/`high` reasoning, and Vibe maps off/low to `none` and medium/high/max to `high`. |
| **Mistral Large 4 (Vibe Plan)** `mistral-large-4-hosted` | off…max | — | 1M context · Vibe sign-in and plan quota · image input. Available with the standard Vibe configuration. |
| **DeepSeek V4.1 Flash 1017 (via Mistral)** `deepseek-v4-1-flash-1017` | off/low/high/max | — | 1M context · image input · Mistral API key · $0.30/$1.20 per Mtok ($0.007 cached input). |
| **DeepSeek V4.1 Flash 1017 (Vibe Plan)** `deepseek-v4-1-flash-1017-hosted` | off/low/high/max | — | 1M context · image input · Vibe sign-in and plan quota. |
| **GLM-5.3 (via Mistral)** `zai-glm-5-3`             | —             | —    | 1M context · $1.40/$4.40 per Mtok · **API key only** — hosted by Mistral but billed to your own key, unlike the `glm-5-3` subscription row above. Added 2026-09-18, renamed `via Mistral` 2026-09-21 when the subscription row landed. Price and window are both **carried forward from GLM-5.2** and not independently verified: Mistral has published no 5.3 page yet, and Z.ai prices its own GLM-5.3 identically. The `zai-` prefix avoids colliding with Devin's own `glm-5-3`. |
| **Mistral Large 3** `mistral-large-2512`             | —             | —    | 262K context · flagship · $0.50/$1.50 per Mtok.                |
| **GLM-5.2 (via Mistral)** `zai-glm-5-2`              | —             | —    | 1M context · $1.40/$4.40 per Mtok.                             |
| **Codestral (Aug 2025)** `codestral-2508`            | —             | —    | 131K context · coding-tuned · $0.30/$0.90 per Mtok.            |
| **Mistral Small 4** `mistral-small-2603`             | off…max       | —    | 256K context · $0.15/$0.60 per Mtok.                           |
| **Leanstral 1.5 (Labs)** `labs-leanstral-1-5`        | —             | —    | 262K context · free research tier.                             |
| **Mistral Medium (Latest)** `mistral-medium-latest`  | off…max       | —    | 262K context · flagship · $1.50/$7.50 per Mtok.                |
| **Mistral Medium 3.1** `mistral-medium-2508`         | —             | —    | 262K context · $0.40/$2.00 per Mtok. **Retired 2026-08-31** when Mistral took it off the API; Medium 3.5 is the documented successor. No longer offered for new runs, kept here so older transcripts still decode. |
| **Mistral Medium 3** `mistral-medium-2505`           | —             | —    | 131K context · $0.40/$2.00 per Mtok. **Retired 2026-08-31** on the same Mistral notice as Medium 3.1; kept here so older transcripts still decode. |
| **Ministral 3 (14B)** `ministral-14b-2512`           | —             | —    | 262K context · $0.20/$0.20 per Mtok.                           |
| **Ministral 3 (8B)** `ministral-8b-2512`             | —             | —    | 262K context · $0.15/$0.15 per Mtok.                           |
| **Ministral 3 (3B)** `ministral-3b-2512`             | —             | —    | 262K context · $0.10/$0.10 per Mtok.                           |

The first three rows bill against the Vibe subscription. Every row below
them is API-only: it runs on a user-supplied Mistral API key
(`MISTRAL_API_KEY`), metered per token and separate from any Vibe plan.
The picker marks those rows with the API-key glyph so the lane is visible
before you start a run.

Hosted **Devstral Small** (`devstral-small`) and **Devstral 2**
(`devstral-2512`) were retired from the Mistral API (2026-03-31 and
2026-07-31) and dropped from Vibe 2.25's picker. Stale stored ids remap to
Medium 3.5 at launch. Local Devstral remains Ollama's
`devstral-small-2:24b` — Vibe's llamacpp `local` alias is deliberately
omitted so the picker never shows a dead row for users without a
llama-server.

<table>
  <tr>
    <td width="10" bgcolor="#4878AE"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-devin-on-light.png" alt="Devin logo" width="34" />
    </td>
    <td valign="middle"><strong>Devin / Cognition</strong><br /><sub>Steel-blue provider hue · active for new runs</sub></td>
  </tr>
</table>

| Model | Vendor | Reasoning (default in bold) | List price (in / out per 1M tokens) | Notes |
| --- | --- | --- | --- | --- |
| **SWE-1.6 Slow** `swe-1-6-slow` **(Default)** | Cognition | — | $0.5 / $2.5 | Seat default. Free-plan Devin accounts are restricted to this model. |
| **SWE-2.1** `swe-2-1` | Cognition | Low · **Medium** · High · XHigh · Max | $2 / $10 | Cognition's newest, added in CLI 3000.14.30821 (2026-12-05). Defaults to **Medium**. The CLI also lists a bare `swe-2-1` uid labelled only "SWE-2.1" that names no level; it is kept as a level-less variant rather than assigned a guessed one. No alias. |
| **SWE-2** `swe-2` | Cognition | Medium · **High** · Max | $0.5 / $2.5 | Added in CLI 3000.6.14. Devin published no price for it until 3000.11.x; 3000.14.30821 lists $0.5 / $0.05 / $2.5. Devin's own picker badges it **Pro**, and the free-plan gate already hides it. Defaults to **High**, not Max like the other Cognition ladders. `swe` alias resolves here. |
| **SWE-2 Flash** `swe-2-flash` | Cognition | **Medium** · High · Max | $0.1 / $0.5 | The low-cost tier of the SWE-2 generation, added in CLI 3000.14.30821. Defaults to **Medium**. The only SWE family for which the CLI publishes a context window (`max_context_tokens` 262,144, reported for Medium only). No alias. |
| **SWE-1.6** `swe-1-6` | Cognition | — | $0.5 / $2.5 | — |
| **SWE-1.6 Fast** `swe-1-6-fast` | Cognition | — | $0.5 / $2.5 | **No longer listed by the CLI** as of 3000.14.30821 (2026-12-05). The row is retained because dropping a picker row is a product decision; the price is the last one the CLI published. |
| **SWE-1.7** `swe-1-7` | Cognition | Medium · **Max** | $0.5 / $2.5 | The family the CLI resolves a bare `swe-1.7` to |
| **SWE-1.7 Lightning** `swe-1-7-lightning` | Cognition | Medium · **Max** | $2.5 / $12.5 | Held the `swe` alias until 3000.6.14 moved it to SWE-2. **No longer listed by the CLI** as of 3000.14.30821 (2026-12-05); the row is retained because dropping a picker row is a product decision, and the price is the last one the CLI published |
| **Adaptive** `adaptive` | Cognition | — | $0.5 / $2 | Cognition's model router; enterprise admins must enable it |
| **Claude Fable 5.2** `claude-fable-5-2` | Anthropic | Low · **Medium** · High · Extra High · Max | $8 / $40 | new on the Devin CLI's own list (2026-11-17); the CLI lists a `-fast` twin of every variant at $16 / $80, omitted by the curation rule |
| **Claude Fable 5.1** `claude-fable-5-1` | Anthropic | Low · **Medium** · High · Extra High · Max | $10 / $50 | new |
| **Claude Opus 5.5** `claude-opus-5-5` | Anthropic | Low · **Medium** · High · Extra High · Max | $4 / $20 | new; Devin's list price matches Anthropic's first-party rate as of 3000.11.1 (2026-09-29). `opus` still resolves to Opus 5 |
| **Claude Opus 5** `claude-opus-5` | Anthropic | Low · **Medium** · High · Extra High · Max | $5 / $25 | `opus` alias resolves here |
| **Claude Sonnet 5.5** `claude-sonnet-5-5` | Anthropic | Low · **Medium** · High · Extra High · Max | $2 / $10 | new; no alias |
| **Claude Sonnet 5** `claude-sonnet-5` | Anthropic | Low · **Medium** · High · Extra High · Max | $2 / $10 | `claude` / `sonnet` alias resolves here |
| **GPT-5.6 Sol** `gpt-5-6-sol` | OpenAI | None · Low · **Medium** · High · Extra High · Max | $4 / $20 | — |
| **GPT-5.6 Terra** `gpt-5-6-terra` | OpenAI | **None** · Low · Medium · High · Extra High · Max | $2 / $12 | `gpt` alias resolves here |
| **GPT-5.6 Luna** `gpt-5-6-luna` | OpenAI | None · Low · **Medium** · High · Extra High · Max | $0.2 / $1.2 | — |
| **GPT-5.3-Codex** `gpt-5-3-codex` | OpenAI | **Low** · Medium · High · Extra High | $1.75 / $14 | `codex` alias resolves here |
| **Gemini 3.7 Flash** `gemini-3-7-flash` | Google | Low · **Medium** · High | $1.5 / $7.5 | `gemini` alias resolves here |
| **Grok 4.6** `grok-4-6` | xAI | **Low** · Medium · High · Extra High | $2 / $6 | new; beta |
| **Grok 4.5** `grok-4-5` | xAI | **Low** · Medium · High | $2 / $6 | — |
| **Kimi K3** `kimi-k3` | Moonshot AI | Low · **High** · Max | $3 / $15 | — |
| **GLM-5.3** `glm-5-3` | Z.ai | **Low** · High · Max | $1.4 / $4.4 | — |
| **GLM-5.3 Flash** `glm-5-3-flash` | Z.ai | **Low** · High · Max | $0.15 / $0.5 | — |
| **GLM-5.2** `glm-5-2` | Z.ai | None · **High** · Max | $1.4 / $4.4 | — |
| **GLM-5.2 1M** `glm-5-2-1m` | Z.ai | None · **High** · Max | $0.7 / $2.2 | 1M-context variants of GLM-5.2 |
| **DeepSeek V4 Pro** `deepseek-v4-pro` | DeepSeek | **Low** · High · Max | $1.32 / $3.96 | — |
| **DeepSeek V4 Flash** `deepseek-v4-flash` | DeepSeek | **Low** · High · Max | $0.14 / $0.28 | — |
| **Inkling** `inkling` | Thinking Machines | **None** · Low · Medium · High · Extra High · Max | $1.4 / $4.4 | — |
| **Nemotron 3 Ultra** `nemotron-3-ultra` | NVIDIA | **None** · Medium · High | $0.6 / $2.4 | — |

Devin's rows are the model families the Devin CLI itself enumerates
(`devin models list --format json`, CLI 3000.6.7, retrieved 2026-09-01; Claude Opus
5.5 from CLI 3000.11.1 on 2026-09-22; SWE-2.1 and SWE-2 Flash from CLI 3000.14.30821
on 2026-12-05), one
picker row per family with the CLI's own label and the list price it showed for
a self-serve seat; enterprise seats are metered in ACUs instead. A family's
reasoning column is its variant ladder: the ordinary effort slider picks the
level and the run folds it into the exact CLI variant as
`devin acp --model <family>-<level>` (SWE-1.7 at Max is the bare `swe-1-7`
uid), so "Claude Opus 5" plus "High" dispatches `claude-opus-5-high`. The
picker carries Cognition's own families and the Adaptive router in full, plus
the newest generation of every other vendor line without the double-price
`-fast` / `-priority` speed tiers (the `-lightning` "Ultrafast" twins inside the
SWE-2, SWE-2 Flash and SWE-2.1 families are omitted on the same rule); the curation rule lives in
`src/shared/devinModelCatalog.ts`. There is no "CLI default" row — a legacy
stored `cli-default` selection resolves to SWE-1.6 Slow, and a custom id
outside the catalogue passes through verbatim and fails visibly at the CLI if
unknown. The seat is the Devin CLI over ACP on your own paid seat. It
authenticates through `WINDSURF_API_KEY` / `DEVIN_API_KEY` or the credentials
file written by `devin auth login`, and Settings → Providers → Devin can pin a
custom API server URL (HTTPS only; HTTP on loopback).

<table>
  <tr>
    <td width="10" bgcolor="#68768C"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-pi-on-light.png" alt="Pi logo" width="34" />
    </td>
    <td valign="middle"><strong>Pi</strong><br /><sub>Slate provider hue · active for new runs · bring your own upstream keys</sub></td>
  </tr>
</table>

Pi brokers several upstreams behind one seat. Unlike AntiGravity's API lane,
the catalogue is **not** live-discovered: it is a version-pinned list extracted
from the Pi CLI's bundled catalogue, because a provider whose model list can
transiently come back empty would vanish from every picker. You only see rows
for upstreams you have configured a key for, so this table is broader than what
any one install shows. Rows retire on dated lifecycle entries.

Two upstreams are folded in the ids below. The Xiaomi token plan ships three
regional deployments of one identical MiMo catalogue
(`xiaomi-token-plan-{cn,sgp,ams}`); Settings → Providers → Pi files your key
under exactly one region, so only that region's rows are ever offered. The
OpenRouter rows are user-approved exceptions rather than a general OpenRouter
lane, and their metadata is written into the run's isolated Pi home at launch.

| Model                                                     | Reasoning    | Fast | Notes                                       |
| ----------------------------------------------------------- | ------------ | ---- | --------------------------------------------- |
| **DeepSeek V4 Pro** `deepseek/deepseek-v4-pro`             | —            | —    | 1M context via DeepSeek. **From 04:00 UTC on 2026-09-14** DeepSeek routes this id to V4.1 Flash and bills it at V4.1 Flash prices, until a future V4.1 Pro ships. Still offered on purpose — the id keeps working and V4.1 Pro is announced, so retiring it would narrow capability we expect back. |
| **DeepSeek V4 Flash** `deepseek/deepseek-v4-flash` **(Default)** | —      | —    | 1M context via DeepSeek. **Served by V4.1 Flash since 2026-09-10**: DeepSeek released V4.1 Flash under the new id `deepseek-flash` and routes this legacy id to it at V4.1 Flash prices. TaskWraith cannot offer `deepseek/deepseek-flash` as its own row yet — pi bundles its model catalogue, and neither 0.84.2 (pinned) nor 0.85.1 (latest, 2026-09-05) knows that id. Add the row once a pi release ships it; until then this id is the only way to reach V4.1 Flash. |
| **GLM-5.2** `zai/glm-5.2`                                  | —            | —    | 1M context via Z.ai.                        |
| **GLM-5.1** `zai/glm-5.1`                                  | —            | —    | 200K context via Z.ai.                      |
| **GLM-4.7** `zai/glm-4.7`                                  | —            | —    | ~200K context via Z.ai.                     |
| **Qwen3.7 Max** `qwen-token-plan/qwen3.7-max`              | —            | —    | 1M context via the Qwen token plan.         |
| **Qwen3.7 Plus** `qwen-token-plan/qwen3.7-plus`            | —            | —    | 1M context via the Qwen token plan.         |
| **Qwen3.8 Max** `qwen-token-plan/qwen3.8-max`              | —            | —    | 1M context via the Qwen token plan. The `…-max-preview` id survives only as a legacy alias for older transcripts. |
| **MiniMax M3** `minimax/MiniMax-M3`                        | Off / High   | —    | 1M context via MiniMax; High is the on/adaptive control. |
| **MiniMax M2.7** `minimax/MiniMax-M2.7`                    | —            | —    | ~200K context via MiniMax.                  |
| **MiMo V2 Pro** `xiaomi-token-plan-{cn,sgp,ams}/mimo-v2-pro` | —          | —    | 1M context via the Xiaomi token plan. **Retired 2026-08-30** after Xiaomi sunset it in favor of MiMo V2.5 and MiMo V2.5 Pro; no longer offered for new runs, kept here so older transcripts still decode. |
| **MiMo V2.5** `xiaomi-token-plan-{cn,sgp,ams}/mimo-v2.5`   | Off / High   | —    | 1M context via the Xiaomi token plan. **Retires 2026-10-21**: Xiaomi's Token Plan notice takes it offline at 10:00 Beijing time that day, so the pickers warn until then and drop the row from the start of the day; kept here so older transcripts still decode. |
| **MiMo V2.5 Pro** `xiaomi-token-plan-{cn,sgp,ams}/mimo-v2.5-pro` | Off / High | —    | 1M context via the Xiaomi token plan. **Retires 2026-10-21** on the same Xiaomi notice as V2.5; kept here so older transcripts still decode. |
| **MiMo V2.6 Pro** `xiaomi-token-plan-{cn,sgp,ams}/mimo-v2.6-pro` | Off / High | —    | 1,048,576 context and 131,072 output via the Xiaomi token plan; text + image input (Xiaomi also takes video and audio, which the Pi transport does not carry). Xiaomi's omni-modal flagship, released 2026-09-22. No pi release up to 0.87.0 bundles the id, so TaskWraith registers it in the run's isolated Pi home at launch. |
| **MiMo V2.6 Flash** `xiaomi-token-plan-{cn,sgp,ams}/mimo-v2.6-flash` | Off / High | —    | Same window, output ceiling and input surface as V2.6 Pro on the efficiency route; registered at launch the same way. |
| **Devstral 2512** `mistral/devstral-2512`                  | —            | —    | 256K context via Mistral.                   |
| **Mistral Medium 3.5** `mistral/mistral-medium-3.5`        | High (fixed) | —    | 256K context via Mistral. Always thinks at High. **Retires 2027-04-30** when Mistral takes it off the API in favour of Mistral Large 4; the pickers warn until then. |
| **Mistral Large 3 (2512)** `mistral/mistral-large-2512`    | —            | —    | 256K context via Mistral. Not a reasoning model. |
| **GLM-5.2 (via Mistral)** `mistral/zai-glm-5-2`            | —            | —    | 1M context via Mistral.                     |
| **Mistral Medium (Latest)** `mistral/mistral-medium-latest` | —           | —    | 256K context via Mistral.                   |
| **Mistral Small 4** `mistral/mistral-small-2603`           | —            | —    | 256K context via Mistral.                   |
| **Mistral Medium 3.1** `mistral/mistral-medium-2508`       | —            | —    | 256K context via Mistral. **Retired 2026-08-31** when Mistral took it off the API; Medium 3.5 is the documented successor. No longer offered for new runs, kept here so older transcripts still decode. |
| **Mistral Medium 3** `mistral/mistral-medium-2505`         | —            | —    | 131K context via Mistral. **Retired 2026-08-31** on the same Mistral notice as Medium 3.1; kept here so older transcripts still decode. |
| **Codestral (Aug 2025)** `mistral/codestral-2508`          | —            | —    | 131K context via Mistral.                   |
| **Leanstral 1.5 (Labs)** `mistral/labs-leanstral-1-5`      | —            | —    | 256K context via Mistral. Free research tier. |
| **Ministral 3 (14B)** `mistral/ministral-14b-2512`         | —            | —    | 256K context via Mistral.                   |
| **Ministral 3 (8B)** `mistral/ministral-8b-2512`           | —            | —    | 256K context via Mistral.                   |
| **Ministral 3 (3B)** `mistral/ministral-3b-2512`           | —            | —    | 256K context via Mistral.                   |
| **GPT-OSS 120B (Groq)** `groq/openai/gpt-oss-120b`         | —            | —    | 131K context via Groq.                      |
| **Qwen3 32B (Groq)** `groq/qwen/qwen3-32b`                 | —            | —    | 131K context via Groq.                      |
| **GLM-4.7 (Cerebras)** `cerebras/zai-glm-4.7`              | —            | —    | 131K context via Cerebras. **Retired 2026-08-17**; no longer offered for new runs, kept here so older transcripts still decode. |
| **GPT-OSS 120B (Cerebras)** `cerebras/gpt-oss-120b`        | —            | —    | 131K context via Cerebras.                  |
| **Qwen 3.8 27B (Cerebras)** `cerebras/qwen-3.8-27b` | Off / Low / Medium / High | — | 131K text/image context, 40,960 output. High is the default and maps to Qwen’s native xhigh mode. |
| **Ox Alpha** `openrouter/stealth/ox-alpha`                 | —            | —    | **Retired 2026-08-28** after OpenRouter withdrew it; no longer offered for new runs, kept here so older chats and saved ensemble seats still decode. |
| **GLM 5.2** `openrouter/z-ai/glm-5.2`                     | —            | —    | 256K context via OpenRouter.                |
| **Laguna S 2.1** `openrouter/poolside/laguna-s-2.1`        | —            | —    | 256K context via OpenRouter.                |
| **Nemotron 3 Ultra** `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` | — | — | 1M context via OpenRouter.                  |
| **North Mini Code (OpenRouter Free)** `openrouter/cohere/north-mini-code:free` | Off / High | — | 256K context, 64K output, text and tools via OpenRouter. |
| **MiniMax M3 (OpenRouter Free)** `openrouter/minimax/minimax-m3:free` | Off / High | — | 1M multimodal context via OpenRouter.       |
| **Inkling (OpenRouter Free)** `openrouter/thinkingmachines/inkling:free` | Off → Max | — | 1M text/image context, 256K output; Minimal, Low, Medium, High, and Max (no Extra High). |
| **Inkling Small (OpenRouter Free)** `openrouter/thinkingmachines/inkling-small:free` | Off → Max | — | Faster Inkling route with the same 1M context and effort ladder. |
| **Hy4 Preview** `openrouter/tencent/hy4-preview`           | Off / Low / High | — | 1M context, 64K output via OpenRouter. Tencent's 770B MoE (49B active). |
| **Mercury 2.5 Preview** `openrouter/inception/mercury-2.5-preview` | Off → Max | — | 260K context, 32K output. Superseded by the GA row below; kept so seats pinned to the preview id keep working. |
| **Mercury 2.5** `openrouter/inception/mercury-2.5`         | Off → Max    | —    | Inception's GA diffusion LLM — 260K context, 65,536 output, text only. Minimal, Low, Medium, High and Max (no Extra High), defaulting to Medium. Listed $0.20/$0.75 per Mtok with $0.02 cache read; OpenRouter is discounting the launch 80%. |
| **Nex-N2.5-Mini (OpenRouter Free)** `openrouter/nex-agi/nex-n2.5-mini:free` | Off → Max | — | Nex AGI's free agentic coder — 262K context, 235,929 output, text only, same Medium-default ladder. |
| **Nex-N2.5-Pro (OpenRouter Free)** `openrouter/nex-agi/nex-n2.5-pro:free` | Off → Max | — | The larger free Nex-N2.5 — same window and output, plus image input for its visual feedback loop. |
| **Fugu Max** `openrouter/sakana/fugu-max`                  | Off → Max    | —    | Sakana AI's cost-performance Fugu, released 2026-09-11. Fugu is not a single model: it is a learned multi-agent orchestrator that routes tasks across a fixed pool of open-weights and specialist models and calls instances of itself recursively. 1M context, 128K output, text + image + file input. $2.00/$6.00 per Mtok with $0.25 cache read. |
| **Fugu Ultra v2** `openrouter/sakana/fugu-ultra-v2`        | Off → Max    | —    | The higher-performance Fugu, tuned for complex multi-step reasoning, autonomous research and full-stack work. Same 1M window and 128K output. $5.00/$30.00 per Mtok with $0.50 cache read — **but OpenRouter publishes a prompt-length break: past 272,000 prompt tokens it bills $10.00/$45.00 with $1.00 cache read.** TaskWraith's flat rate table records the base tier only, so a long-prompt turn is under-estimated by up to 2x on input. |
| **Union Alpha** `openrouter/stealth/union-alpha`            | —            | —    | A free stealth preview listed 2026-09-16: OpenRouter forwards to a single anonymous provider and states it is not the model's developer, owner or provider. 262,144 context, 131,072 output, text + image input, tools and structured output. $0.00/$0.00 — free for the preview only. **Reasoning is not configurable**: the endpoint advertises `max_tokens`, `temperature`, `top_p`, `tools`, `tool_choice` and `response_format` and neither `reasoning` nor `reasoning_effort`, so unlike every other OpenRouter route here it carries no effort ladder. **RETIRED 2026-09-18.** It was offered for a seven-day window from its listing and scheduled to stop on 2026-09-23; the user ended that window early. OpenRouter publishes no sunset of its own (the Models API carries a 2098 placeholder), so both dates are TaskWraith's, and saved chats keep the label. Prompts and completions may be retained by the provider. |
| **Pareto** `openrouter/unbiased/pareto`                     | —            | —    | Unbiased's multimodal composite, released 2026-09-17 and hosted by that one provider, so OpenRouter forwards directly with no routing decision. 262,144 context, 131,072 output, text + image input, $2.50/$7.50 per Mtok with $0.25 cache read; 30-day retention, prompts not trained on. **Reasoning is not configurable**: supported_parameters are `max_tokens`, `response_format`, `temperature`, `tool_choice`, `tools` and `top_p` — neither `reasoning` nor `reasoning_effort`, the same shape as Union Alpha. |
| **Jev 1.13** `openrouter/typesafe/jev-1.13`                 | —            | —    | TypeSafe's first System One structured decision model, released 2026-09-17: it returns typed choices for routing, classification and other decision points rather than free-form prose. 32K context, text input only. **Coming soon on OpenRouter** — the page is listed with no live endpoints, pricing or output ceiling yet, so the registered 8,192 output tokens and zero cost are placeholders to re-verify against the Models API at launch, and the route itself 404s until it goes live. |
| **Space Bunny Alpha** `openrouter/stealth/space-bunny-alpha` | Low → Max    | —    | A free stealth preview released 2026-09-23: OpenRouter forwards every request to one anonymous provider and states it is not the model's developer, owner or provider. 1,000,000 context, 524,288 output, text + image input (the route also takes video, which the Pi transport does not carry), tools and structured output. $0.00/$0.00 — free for the preview only. **Reasoning is always on**: OpenRouter marks it mandatory with Low, Medium, High, Extra High and Max — the only OpenRouter route here offering both of the top two — so there is no Off or Minimal stop, and a fresh seat starts on Max, the gateway's own default. No retirement date: OpenRouter publishes no sunset (the Models API carries a 2098 placeholder), so the row stays offered until the route is withdrawn. The provider may retain prompts and completions but does not train on them. |
| **Pareto 26.10 Preview** `openrouter/unbiased/pareto-26.10-preview` | —            | —    | Unbiased's preview of the next Pareto, released 2026-10-01 and hosted by that one provider. 1,048,576 context, 131,072 output, text + image input, $0.80/$3.20 per Mtok with $0.03 cache read — a quarter of the stable route's price with four times its window. It is a preview and may change without notice; the stable **Pareto** row above stays listed for unchanging behaviour. **Reasoning is not configurable**: supported_parameters are `max_tokens`, `temperature`, `tool_choice`, `tools` and `top_p`. |
| **Ling 3.1 Flash** `openrouter/inclusionai/ling-3.1-flash` | Off / High   | —    | inclusionAI's hybrid-reasoning mixture-of-experts model, released 2026-10-02: 25B active parameters out of 560B. Served free by one host (Novita). 262,144 context, 32,768 output, text only, tools. $0.00/$0.00; the id carries no `:free` suffix, so a later price would land on this same route. Reasoning is on by default and can be switched off; the endpoint advertises no effort values, so the picker is a toggle. |
| **Apodex 1.1 Mini (OpenRouter Free)** `openrouter/apodex/apodex-1.1-mini:free` | Off / High | — | Apodex's reasoning-first model for long-horizon research and forecasting, released 2026-10-01. Served free by one host (Novita, BF16). 262,144 context, 235,929 output, text only, tools and structured output. $0.00/$0.00. Same reasoning surface as Ling 3.1 Flash: a toggle with no effort values. |
| **Tinsel Alpha** `openrouter/stealth/tinsel-alpha` | Max (fixed) | — | A free stealth preview released 2026-12-04: OpenRouter forwards every request to one anonymous provider ("Stealth") and states it is not the model's developer, owner or provider. A small model aimed at high-volume coding and tool-use tasks. 1,048,576 context (shown as 1.05M), 943,718 output per the endpoint, text + image input (the route also takes video, file and audio, which the Pi transport does not carry), tools and structured output. $0.00/$0.00 — free for the preview only. **Reasoning is always on at Max**: OpenRouter marks it mandatory with `supported_efforts` `["max"]` only, so there is no Off and no lower rung, and a fresh seat starts on Max, the gateway's own default. No retirement date: OpenRouter publishes no sunset (`expiration_date` is null), so the row stays offered until the route is withdrawn. |

Pi sends `--thinking` only when a reasoning choice is set, and every picker is
filtered through the selected route's own ladder. Boolean routes expose only
Off and High; always-on routes hide Off; Inkling, Mercury, the Nex-N2.5 pair and
the Sakana Fugu pair keep Off and Minimal distinct and omit unsupported Extra
High; Space Bunny Alpha is always-on with a full Low-to-Max ladder, Extra High
included; Tinsel Alpha is always-on with Max as its only stop. UltraTask/top-tier requests clamp to the
selected model's real ceiling instead of forwarding a level that route ignores.
Leaving the control unset preserves the upstream default.

The two free Inkling endpoints are research, agentic-harness-only routes.
Thinking Machines logs prompts and outputs for model improvement, so TaskWraith
surfaces them without gating the user-approved capability and warns users not to
send confidential or personal data through those free endpoints.

<table>
  <tr>
    <td width="10" bgcolor="#1A8562"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-ollama.png" alt="Ollama logo" width="28" />
    </td>
    <td valign="middle"><strong>Ollama / local</strong><br /><sub>Green provider hue · active when Ollama is installed and reachable</sub></td>
  </tr>
</table>

Ollama now has two lanes, and the picker separates them. **Local** models are
discovered from the local daemon, so only pulled model tags can run; the
curated presets below make common choices easy to find, and **Custom model ID**
accepts another compatible installed tag. An ID you enter there is kept: press
Enter (or click away) and it joins the picker as its own row, just above
**Custom model ID**, so the next use is a click rather than retyping the tag.
The clear button beside the field forgets it again. Saved IDs are per provider,
capped at 20 with the oldest dropped, and every provider that offers a custom
row keeps its own list.

**Cloud** models are discovered from your signed-in Ollama account rather than
from pulled tags, so they run without being present on disk (shipped in
v1.9.6). Discovery reports whether the daemon supports cloud, whether cloud is
enabled, and whether you are authenticated; a model may additionally name a
required plan. Nothing appears unless the daemon both supports and enables
cloud, so a local-only install is unchanged. In the composer picker a cloud
group is marked with a cloud icon in place of the usual provider swatch, and
model preflight states cloud rather than local expectations for those rows.
Cloud tags expose no prompt template, so `/api/show` can prove only THAT a model
thinks — never the shape of the control. Each cloud family's ladder is therefore
documentation-sourced in `shared/ollamaReasoning.ts`. The newest is
`deepseek-v4.1-flash:cloud` (2026-09-10): a 763B FP8 MoE with a 1M window,
vision and tools, and DeepSeek's documented Low/High/Max effort with a real
no-thinking mode. DeepSeek also gives V4.1 Flash a continuous 1-100 reasoning
budget, which Ollama's `think` field cannot express — its validator takes only
high/medium/low/max/true/false — so the named stops are the whole surface here.

There is no generic TaskWraith reasoning or Fast switch for either lane—native
tool, vision, and thinking capabilities remain model-specific.

| Curated local model        | Model ID             | Picker note                                     |
| -------------------------- | -------------------- | ----------------------------------------------- |
| Qwen 3 (4B Param) **(Default)** | `qwen3:4b-instruct` | 262K local context.                        |
| Qwen 3.5 (2B Param)        | `qwen3.5:2b`         | 262K; vision, tools, thinking.                  |
| Qwen 3.5 (4B Param)        | `qwen3.5:4b`         | 262K local context.                             |
| Qwen 3.5 (9B)              | `qwen3.5:9b`         | 262K local context.                             |
| Qwen 3.6 (35B-A3B)         | `qwen3.6:35b`        | 262K; vision, tools, thinking.                  |
| Qwen 3.8 (27B-MLX)         | `qwen3.8:27b-mlx`    | 262K; vision, tools, thinking.                  |
| Qwen 3.8 Flash Next (125B-MLX) | `qwen3.8-flash-next:125b-mlx` | 262K; vision, tools, thinking; 6B active. |
| Gemma 3 (4B Param)         | `gemma3:4b`          | 131K; vision.                                   |
| Gemma 4 (12B)              | `gemma4:12b`         | 262K local context.                             |
| Gemma 4 (31B-MLX)          | `gemma4:31b-mlx`     | 262K local context.                             |
| Ornith 1.0 (9B)            | `ornith:9b`          | 262K agentic coding.                            |
| Ornith 1.0 (35B)           | `ornith:35b`         | 262K agentic coding.                            |
| Ornith 1.5 (9B Param)      | `ornith-1.5:9b`      | 262K agentic coding.                            |
| Ornith 1.5 (35B Param)     | `ornith-1.5:35b`     | 262K agentic coding.                            |
| Laguna XS 2.1 (33B-A3B Q8) | `laguna-xs-2.1:q8_0` | 262K; tools and thinking.                       |
| GPT OSS (20B)              | `gpt-oss:20b`        | 131K local context.                             |
| LFM 2.5 Thinking (1.2B Param) | `lfm2.5-thinking:1.2b` | 128K; tools, thinking.                    |
| LFM 2.5 (8B-A1B)           | `lfm2.5:8b`          | 128K; tools, thinking.                          |
| MiniCPM-V 4.5 (8B)         | `minicpm-v4.5:8b`    | 40K; vision, tools, thinking.                   |
| Granite 4.0 (3B Param)     | `granite4:3b`        | 131K; tools.                                    |
| Granite 4.1 (3B)           | `granite4.1:3b`      | 131K; tools.                                    |
| Granite 4.1 (30B)          | `granite4.1:30b`     | 131K; tools.                                    |
| Granite 4.2 (3B)           | `granite4.2:3b`      | 131K; tools, thinking.                          |
| Granite 4.2 (8B)           | `granite4.2:8b`      | 131K; tools, thinking.                          |
| Granite 4.2 (30B)          | `granite4.2:30b`     | 131K; tools, thinking.                          |
| Tev1 (0.8B Param)          | `tev1:0.8b`          | 262K; decision model (typed choices, not prose). |
| Tev1 (4B Param)            | `tev1:4b`            | 262K; decision model (typed choices, not prose). |
| Nimble (9B Param)          | `nimble:9b`          | 262K; decision model (typed choices, not prose). |
| Clef Flash (9B Param)      | `clef-flash:9b`      | 262K; vision; decision model.                   |
| Clef (27B Param)           | `clef:27b`           | 262K; vision; decision model.                   |
| Nemotron 3 Nano (4B Param) | `nemotron-3-nano:4b` | 262K; tools, thinking.                          |
| Nemotron 3 Nano Omni (33B) | `nemotron3:33b`      | 131K; vision, tools, thinking.                  |
| Nemotron 3.5 Lightning (30B-MLX) | `nemotron-3.5-lightning:30b-mlx` | 262K; tools, thinking; 3B active. |
| Devstral Small 2 (24B Param) | `devstral-small-2:24b` | 393K; vision, tools; agentic coding.        |
| Mistral Medium 3.5 (128B Param) | `mistral-medium-3.5:128b` | 262K; vision, tools, thinking; agentic coding. |
| Ministral 3 (3B Param)     | `ministral-3:3b`     | 262K; vision, tools.                            |
| Ministral 3 (14B Param)    | `ministral-3:14b`    | 262K; vision, tools.                            |
| Muse Glimmer (30B-MLX)     | `muse-glimmer:30b-mlx` | 131K; vision, tools, thinking.                |
| Llama 3.1 (8B Param)       | `llama3.1:8b`        | 131K; tools.                                    |
| DeepSeek R1 (1.5B Param)   | `deepseek-r1:1.5b`   | 131K; tools, thinking.                          |
| DeepSeek R1 (8B Param)     | `deepseek-r1:8b`     | 131K; tools, thinking.                          |
| Rnj-1 (8B Param)           | `rnj-1`              | 33K; tools; agentic coding.                     |
| GLM-4.7-Flash (30B-A3B Q4) | `glm-4.7-flash:q4_K_M` | 203K; tools, thinking.                        |
| North Mini Code 1.0 (30B-A3B Q4) | `north-mini-code-1.0:q4_K_M` | 500K; tools, thinking.          |
| Llama 3.2 (3B Param)       | `llama3.2:3b`        | 131K; tools.                                    |
| Custom model ID            | `custom`             | Enter a compatible locally installed model tag; it is remembered as a picker row. |

## Historical standalone provider

<table>
  <tr>
    <td width="10" bgcolor="#346EEC"></td>
    <td width="54" align="center" valign="middle">
      <img src="../design-assets/provider-logos/png/provider-logo-gemini.png" alt="Gemini logo" width="34" />
    </td>
    <td valign="middle"><strong>Gemini / Google (legacy provider id)</strong><br /><sub>Blue provider hue · historical chats remain readable; new runs are retired</sub></td>
  </tr>
</table>

Historical records under the older standalone `gemini` provider id can contain
**Auto** (`auto`), **Pro** (`pro`), **Flash** (`flash`), and **Flash Lite**
(`flash-lite`, the previous default). They are shown for history and usage
continuity only, not as new-run choices; the live AntiGravity integration above
is a separate provider path.

## Keeping this page current

The live picker remains authoritative. When supported models or their controls
change, update this page alongside
[StaticProviderModels.ts](../src/main/providers/StaticProviderModels.ts),
[the picker defaults](../src/renderer/src/lib/providerModelDefaults.ts),
and the [Provider, Model, and Permissions Pickers guide](../docs/how-to/composer/provider-model-permissions-pickers.md).
For official context-window and rate references, use **Settings → Data → Model
usage**.

Provider marks remain the property of their respective owners and are shown
only to identify supported integrations. See the linked provider-logo catalogue
for source and trademark guidance.
