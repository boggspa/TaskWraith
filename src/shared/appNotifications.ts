/**
 * App-level notification registry — significant, app/dev-authored notices shown
 * in the reusable notification zone (welcome / new-thread screen + the
 * first-launch onboarding sheet).
 *
 * Node-builtin-free (imported by the renderer; mirrors the discipline of
 * retiredProviders.ts / remoteWorkspaceDefaults.ts) so it can never blank the
 * window. Keep entries SIGNIFICANT — provider deprecation/sunset, a new
 * provider, models added/removed/sunset, or a major shipped feature (e.g. an
 * App Store approval) — not routine changes. Only ONE card shows at a time; the
 * zone rotates through more than one with the welcome heatmap's swipe effect.
 *
 * Carousel layout:
 *   pinned notices (currently just the "New Additions" model-launch card)
 *   up to 2 dynamic highlights rotated daily from CHANGELOG_FEATURE_NOTIFICATION_POOL
 *   (currently empty — repopulate as future shipped features warrant a highlight)
 */

export type AppNotificationKind =
  | 'deprecation'
  | 'addition'
  | 'feature'
  | 'info'
  /** A condition that wants an action (a paused Stack recovery); amber. */
  | 'warning'
  /** A failure the app could not resolve on its own (damaged Stack history); red. */
  | 'error'

/** Visual tone of a notification card. */
export type AppNotificationTone = 'default' | 'danger' | 'warning'

/** Optional provider accent for model/provider-specific announcement cards. */
export type AppNotificationAccent = 'default' | 'claude' | 'ensemble' | 'cursor' | 'grok'

/** Optional semantic icon override for notices that need a product signpost. */
export type AppNotificationIcon = 'ensemble'

/** One newly-added model under a provider heading in a "New Additions" card. */
export interface AppNotificationModelEntry {
  /** Model display name, e.g. "Sonnet 5". Rendered bold in the provider's hue. */
  name: string
  /** Plain-language blurb (aim for ~120 chars). Rendered in the provider's hue
   *  at normal (non-bold) weight, right after the model name. */
  blurb: string
  /** Optional per-model hue override — the spoofed display-brand provider id
   *  (e.g. 'deep-reinforce', 'liquid') for Ollama-backed models that wear an
   *  upstream brand. Resolves `--provider-<accentProvider>-color`; falls back
   *  to the group's `provider` hue when omitted, so the model name matches its
   *  brand (amber, pink, …) instead of generic Ollama green. */
  accentProvider?: string
}

/** One provider heading + its newly-added models in a "New Additions" card. */
export interface AppNotificationProviderGroup {
  /** Provider id, used to resolve the hue (`--provider-<id>-color`). Kept as a
   *  plain string (not `ProviderId`) so this file stays import-free. */
  provider: string
  /** Provider display label, e.g. "Claude". Rendered bold in the provider's hue. */
  label: string
  models: AppNotificationModelEntry[]
}

export interface AppNotification {
  /** Stable slug — also the dismiss-key suffix. Never reuse an id for new
   *  content (a returning id would resurrect a dismissed notice). */
  id: string
  kind: AppNotificationKind
  /** Short bold lede, e.g. "Local models are available." */
  title: string
  /** One or two sentences of plain copy. Also serves as the accessible/
   *  fallback description when `groups` is present but a consumer doesn't yet
   *  render it (e.g. a not-yet-updated client). */
  body: string
  /** Provider-accented glass/card treatment. Omit for the theme default. */
  accent?: AppNotificationAccent
  /** Semantic icon override. Omit to use the kind icon. */
  icon?: AppNotificationIcon
  /** Default true. A non-dismissible notice stays while it is otherwise active. */
  dismissible?: boolean
  /** Epoch ms after which the notice is no longer shown. Omit = never expires. */
  expiresAt?: number
  /** A pre-existing localStorage dismiss key to also honour, so users who
   *  already dismissed an earlier bespoke banner don't see it again. */
  legacyDismissKey?: string
  /** Structured "New Additions" content: provider headings, each with its own
   *  newly-added models. When present, renderers show this grouped list
   *  instead of the plain `body` paragraph. */
  groups?: AppNotificationProviderGroup[]
  /** Buttons rendered under the copy. Data only: the renderer-side publisher
   *  of a dynamic notice supplies the handler (lib/dynamicAppNotifications),
   *  so this registry type stays serializable for the remote projection. */
  actions?: readonly AppNotificationAction[]
}

/** One action button on a notice. */
export interface AppNotificationAction {
  /** Stable per-notice action id, e.g. 'open-stack'. */
  id: string
  label: string
  /** Emphasis for a destructive action such as archiving. */
  tone?: 'default' | 'danger'
}

/** Max changelog-derived cards in the carousel at once (after pinned notices). */
export const CHANGELOG_FEATURE_NOTIFICATION_MAX_ACTIVE = 2

const MS_PER_DAY = 86_400_000

/**
 * Card tone for a kind. Deprecation/sunset and error notices are RED, a
 * warning is amber; every other kind uses the theme-default card
 * (contrast-aware text + shiny accent rim).
 */
export function appNotificationTone(kind: AppNotificationKind): AppNotificationTone {
  if (kind === 'deprecation' || kind === 'error') return 'danger'
  if (kind === 'warning') return 'warning'
  return 'default'
}

export function appNotificationAccent(notification: AppNotification): AppNotificationAccent {
  return notification.accent ?? 'default'
}

/** localStorage key a dismissed notice is recorded under (value '1'). */
export function appNotificationDismissKey(id: string): string {
  return `taskwraith.appNotification.${id}.dismissed`
}

/**
 * The notices active right now: not expired and (unless non-dismissible) not
 * dismissed, in registry order. Pure — `isDismissed` and `now` are injected so
 * the filter is unit-testable without localStorage or a clock.
 */
export function activeAppNotifications(args: {
  isDismissed: (notification: AppNotification) => boolean
  now: number
  notifications?: readonly AppNotification[]
}): AppNotification[] {
  const list = args.notifications ?? resolveAppNotifications(args.now)
  return list.filter((notification) => {
    if (typeof notification.expiresAt === 'number' && notification.expiresAt <= args.now) {
      return false
    }
    if (notification.dismissible !== false && args.isDismissed(notification)) {
      return false
    }
    return true
  })
}

/** Stable id for the current "New Additions" card — bump the date suffix (and
 *  never reuse this exact id) when the lineup below changes, so a user who
 *  already dismissed the old lineup sees the refreshed one. */
export const NEW_ADDITIONS_NOTIFICATION_ID = 'new-additions-2026-12-05-devin-swe21-swe2flash'

/** Always-on carousel notices. Currently just the "New Additions" model-launch
 *  card — replace/extend this list the next time a significant provider or
 *  model change warrants a pinned notice. */
export const PINNED_APP_NOTIFICATIONS: readonly AppNotification[] = [
  {
    id: NEW_ADDITIONS_NOTIFICATION_ID,
    kind: 'addition',
    title: 'New Additions',
    // Fallback / a11y only — renderers with `groups` show the structured list.
    body: "Devin SWE-2.1 and SWE-2 Flash, Claude Fable 5.2, GPT-6.2 Sol and GPT-6.2 Astra in Codex, GPT-6.1 Terra in Codex, Kimi K3.1 Pro, Gemini 4 Argon on Gemini API and Antigravity, Muse Wonder 1.0 and Muse Wonder Full 1.0, Claude Haiku 5.5, Mistral Large 4 (Le Chonk) on your Mistral API key, Unbiased's Pareto 26.10 Preview, inclusionAI's Ling 3.1 Flash and the free Apodex 1.1 Mini on OpenRouter via Pi, the Clef, Tev1 and Nimble local decision models on Ollama, Claude Sonnet 5.5 and Opus 5.5, GPT-6.1 Sol in Codex, the free Space Bunny Alpha stealth preview, Unbiased's Pareto and TypeSafe's Jev 1.13 on OpenRouter via Pi, GLM-5.3 on the Mistral subscription and API, Devin SWE-2, Kimi K2.8 Preview with a 1M window and Low/High/Max thinking, DeepSeek V4.1 Flash on Ollama Cloud, Sakana's Fugu Max and Fugu Ultra v2 on OpenRouter via Pi, Inception Mercury 2.5 and the free Nex AGI Nex-N2.5 pair, GPT-6 Sol, GPT-6 Luna and GPT-6 Astra in Codex, Claude Fable 5.1, the Devin CLI seat, Cerebras Qwen 3.8 27B, GLM-5.2 on the Mistral subscription, OpenRouter Pi additions from Cohere, MiniMax, and Thinking Machines' Inkling family, plus AntiGravity Gemini 3.8 Flash, Grok 4.7 and 4.7 Fast in Grok, Grok 4.6 in Cursor, Muse Spark 1.3, the full Mistral lineup, Ollama Cloud GLM 5.2 and MiniMax M3, curated local Ollama models, and Pi BYOK models via DeepSeek, Z.ai, Qwen, Xiaomi's MiMo, Mistral, Poolside, and NVIDIA.",
    dismissible: true,
    groups: [
      {
        // GPT-6 Sol and Luna began rolling out on 2026-09-22 (Codex changelog,
        // alongside Codex CLI 0.155.0), so Codex sits right behind the headline
        // Claude launch of the same day; Astra (2026-09-03) stays listed beneath
        // them. All three are announced regardless of this seat's entitlement:
        // access ramps by account and client version, so the card names the
        // models rather than the seat's current access to them.
        // GPT-6.1 Sol (2026-09-29) joins at the top on the same ramp.
        // GPT-6.2 Sol and Astra (2026-11-17) lead, followed by GPT-6.1 Terra.
        provider: 'codex',
        label: 'Codex',
        models: [
          {
            name: 'GPT-6.2 Sol',
            blurb:
              "OpenAI's everyday coding and editing model — 1.05M context, Light through Max reasoning, $2/$10 per Mtok."
          },
          {
            name: 'GPT-6.2 Astra',
            blurb:
              "OpenAI's most capable model for demanding projects — 1.05M context, the full reasoning ladder, $8/$40 per Mtok."
          },
          {
            name: 'GPT-6.1 Terra',
            blurb:
              "OpenAI's fast, efficient GPT-6.1 for visual reasoning and computer use — 1.05M context, Low through Max, $1/$5 per Mtok."
          },
          {
            name: 'GPT-6.1 Sol',
            blurb:
              "OpenAI's near-Astra GPT-6.1 at a lower cost — 1.05M context, Low through Max reasoning, $2/$10 per Mtok."
          },
          {
            name: 'GPT-6 Sol',
            blurb:
              "OpenAI's GPT-6 for complex coding and agentic workflows — 1.05M context, Low through Max reasoning, $2/$10 per Mtok."
          },
          {
            name: 'GPT-6 Luna',
            blurb:
              "OpenAI's most efficient GPT-6 for focused, high-volume tasks — the same 1.05M window and ladder at $0.10/$0.50 per Mtok."
          },
          {
            name: 'GPT-6 Astra',
            blurb:
              "OpenAI's most capable GPT-6, for the hardest end-to-end work. Rolling out by organisation."
          }
        ]
      },
      {
        // K2.8 Preview rolled out 2026-09-11 on the UNCHANGED `kimi-for-coding`
        // wire id, so it is the same route the retired "K2.7 Coding" row
        // dispatched — relabelled, with K3's effort axis and a 1M window. The
        // Highspeed tier stayed on K2.7 and is now its own picker row.
        // K3.1 Pro (2026-10-27) leads it: it replaced both K3 routes, which
        // left the pickers by user decision.
        provider: 'kimi',
        label: 'Kimi',
        models: [
          {
            name: 'K3.1 Pro',
            blurb:
              "Moonshot's new flagship, replacing K3 and K3 256K — 1M context, Low, High, or Max thinking, $2/$10 per Mtok."
          },
          {
            name: 'K2.8 Preview',
            blurb:
              "Moonshot's newest coding model, on the same model id - 1M context, Low, High, or Max thinking."
          },
          {
            name: 'K2.7 Code Highspeed',
            blurb:
              'The low-latency K2.7 route, now its own row instead of a Fast toggle - 256K, always-on thinking.'
          }
        ]
      },
      {
        provider: 'muse',
        label: 'Muse',
        models: [
          {
            name: 'Muse Wonder 1.0',
            blurb:
              "Meta's frontier model in Muse Code and Meta Model API — 1M context, reasoning through Max, $4.00/$20.00 per Mtok."
          },
          {
            name: 'Muse Wonder Full 1.0',
            blurb:
              "Meta's most advanced Wonder in Muse Code — 1M context, reasoning through Max, coding and long-running agents."
          },
          {
            name: 'Muse Spark 1.3',
            blurb:
              "Meta's newest Spark in Muse Code and the Meta Model API — 1M context at $1.25/$4.25 per Mtok."
          },
          {
            name: 'Muse Contributor Spark 1.3',
            blurb:
              'The discounted route at $0.10/$0.20 per Mtok; content may be used for product improvement.'
          }
        ]
      },
      {
        // Claude Haiku 5.5, the current Haiku and successor to Haiku 4.5,
        // leads the Claude group.
        // Sonnet 5.5 (2026-09-28) and Opus 5.5 (2026-09-22) follow it, with
        // Fable 5.1 still listed beneath them.
        provider: 'claude',
        label: 'Claude',
        models: [
          {
            name: 'Haiku 5.5',
            blurb:
              "Anthropic's current Haiku — 1M context, adaptive thinking with the full effort ladder, $0.10/$0.50 per Mtok."
          },
          {
            name: 'Sonnet 5.5',
            blurb:
              "Anthropic's newest Sonnet — 1M context, adaptive thinking, the full effort ladder, $2/$10 per Mtok."
          },
          {
            name: 'Opus 5.5',
            blurb:
              "Anthropic's newest Opus — 1M context, always-on adaptive thinking, the full effort ladder, $4/$20 per Mtok."
          },
          {
            name: 'Fable 5.2',
            blurb:
              "Anthropic's newest Fable — 1M context, adaptive thinking, the full effort ladder, $8/$40 per Mtok, with Fast mode."
          },
          {
            name: 'Fable 5.1',
            blurb:
              "Anthropic's previous Fable — 1M context, adaptive thinking, the full effort ladder. Fable 5.1 moves to Legacy."
          }
        ]
      },
      {
        // Mistral Large 4 ("Le Chonk", public preview 2026-10-06) headlined the
        // previous lineup and now follows Claude Haiku 5.5, with Large 4 first.
        provider: 'mistral',
        label: 'Mistral',
        models: [
          {
            // API-key lane: it is not on the Vibe plan, so say whose bill it is.
            name: 'Mistral Large 4',
            blurb:
              'Le Chonk, the 1T flagship — 524K context, image input, thinking, $0.68/$2.09 per Mtok at launch, on your own API key.'
          },
          {
            name: 'Mistral 3.5 Medium',
            blurb:
              'Vibe 2.25 default. Configurable Effort tuning, balancing latency and reasoning depth.'
          },
          {
            name: 'Mistral Large 3',
            blurb: 'A flagship-sized 262K context model tuned for deeper planning and coding tasks.'
          },
          {
            name: 'Mistral Medium (Latest)',
            blurb: 'Current Mistral Medium flagship with stronger context and balanced latency.'
          },
          {
            name: 'Mistral Medium 3.1',
            blurb: 'Mistral Medium 3.1 extends the medium family with a refreshed default profile.'
          },
          {
            name: 'Mistral Medium 3',
            blurb: 'Legacy Mistral Medium 3 keeps strong performance in a lighter-cost package.'
          },
          {
            name: 'Mistral Small 4',
            blurb:
              'Mistral Small 4 expands tool and reasoning coverage while staying cost-efficient.'
          },
          {
            name: 'Leanstral 1.5 (Labs)',
            blurb: 'Leanstral 1.5 (Labs) is a research-focused experimental reasoning update.'
          },
          {
            name: 'GLM-5.2 (via Mistral)',
            blurb: 'GLM-5.2 (via Mistral) introduces a 1M context lane for heavier prompts.'
          },
          {
            name: 'GLM-5.2 (Mistral Hosted)',
            blurb:
              'GLM-5.2 on the Vibe subscription — 1M context, no API key, metered on your plan.'
          },
          {
            // API-key lane, mirroring the 5.2 pair: same host, opposite lane.
            name: 'GLM-5.3 (via Mistral)',
            blurb: 'The 5.3 generation hosted by Mistral — 1M context, on your own API key.'
          },
          {
            // The Vibe-subscription GLM-5.3, mirroring the 5.2 subscription extra.
            name: 'GLM-5.3 (Mistral Hosted)',
            blurb: 'GLM-5.3 on the Vibe subscription — 1M context, no API key, metered on your plan.'
          },
          {
            name: 'Codestral (Aug 2025)',
            blurb:
              'Codestral (Aug 2025) is a Mistral codespace model with updated quality and tuning.'
          },
          {
            name: 'Ministral 3 (14B)',
            blurb:
              'Ministral 3 (14B) balances throughput and coding depth on the same family stack.'
          },
          {
            name: 'Ministral 3 (8B)',
            blurb: 'Ministral 3 (8B) keeps the same family strengths in a smaller profile.'
          },
          {
            name: 'Ministral 3 (3B)',
            blurb: 'Ministral 3 (3B) is the compact variant for lighter tasks and lower cost.'
          }
        ]
      },
      {
        // Devin is a whole new seat (approved 2026-09-01). The card leads with
        // Cognition's own SWE models — the other families on the seat are
        // covered elsewhere on this card — and never names a 'CLI default':
        // the picker carries the CLI's humanised family catalogue (shared
        // devinModelCatalog.ts) with the effort slider as the reasoning axis.
        provider: 'devin',
        label: 'Devin',
        models: [
          {
            name: 'SWE-2.1',
            blurb:
              "Cognition's newest coding model — Low, Medium, High, XHigh or Max effort, $2/$10 per Mtok. Paid plans."
          },
          {
            name: 'SWE-2 Flash',
            blurb:
              'The low-cost SWE-2 tier — Medium, High or Max effort, $0.10/$0.50 per Mtok, 262K context window. Paid plans.'
          },
          {
            name: 'SWE-2',
            blurb:
              'Medium, High or Max effort at $0.50/$2.50 per Mtok. Paid plans; Devin marks it Pro.'
          },
          {
            name: 'SWE-1.6 Slow',
            blurb: "The seat default — Cognition's own coding model, $0.50/$2.50 per Mtok."
          },
          {
            name: 'SWE-1.6 · SWE-1.6 Fast',
            blurb: 'The rest of the SWE-1.6 generation at the same $0.50/$2.50 per Mtok.'
          },
          {
            name: 'SWE-1.7 · SWE-1.7 Lightning',
            blurb:
              'Medium or Max on the effort slider, $0.50/$2.50 and $2.50/$12.50 per Mtok.'
          }
        ]
      },
      {
        provider: 'antigravity',
        label: 'AntiGravity',
        models: [
          {
            name: 'Gemini 4 Argon',
            blurb:
              '1M context on Gemini API and Antigravity, with Low, Medium, and High reasoning in the official agy CLI.'
          },
          {
            name: 'Gemini 3.8 Flash',
            blurb:
              'The current Flash family, with Low, Medium, and High reasoning in the official agy CLI.'
          }
        ]
      },
      {
        provider: 'grok',
        label: 'Grok',
        models: [
          {
            name: 'Grok 4.7',
            blurb: 'The new 500K default with Low through Extra High reasoning.'
          },
          {
            name: 'Grok 4.7 Fast',
            blurb: 'The Fast route of the 4.7 pair, same 500K window and effort ladder.'
          }
        ]
      },
      {
        provider: 'cursor',
        label: 'Cursor',
        models: [
          {
            name: 'Grok 4.6',
            blurb:
              'A 256K Cursor model with Low through Extra High reasoning and Standard/Fast modes.'
          }
        ]
      },
      {
        // Curated local tags and signed-in Cloud rows both wear their upstream
        // brand hue via accentProvider (shared/ollamaBrandTable). The Ollama
        // heading stays Ollama green.
        provider: 'ollama',
        label: 'Ollama',
        models: [
          {
            // The 2026-10-04 local decision models lead the group. Each blurb says
            // what they are: classifiers that return typed choices, not chat or
            // coding models.
            name: 'Clef & Clef Flash',
            blurb:
              "Cloudflare's multimodal decision models, 27B and 9B — a state and typed questions in, choices out.",
            accentProvider: 'cloudflare'
          },
          {
            name: 'Tev1 (0.8B & 4B)',
            blurb:
              "Together AI's fast decision models for classification — typed choices, not prose.",
            accentProvider: 'together'
          },
          {
            name: 'Nimble (9B)',
            blurb: "Bespoke Labs' 9B decision model for fast, typed classification.",
            accentProvider: 'bespoke'
          },
          {
            name: 'DeepSeek V4.1 Flash (Cloud)',
            blurb:
              "DeepSeek's 763B MoE on Ollama Cloud — 1M context, vision and tools, Low/High/Max thinking.",
            accentProvider: 'deepseek'
          },
          {
            name: 'GLM 5.2 (Cloud)',
            blurb:
              "Z.ai's 1M-context flagship on Ollama Cloud — signed in, no local VRAM required.",
            accentProvider: 'zai'
          },
          {
            name: 'MiniMax M3 (Cloud)',
            blurb:
              'MiniMax M3 on Ollama Cloud — a 1M context window for long-horizon agentic work.',
            accentProvider: 'minimax'
          },
          {
            name: 'Ornith 1.5 (9B & 35B)',
            blurb: "Deep Reinforce's 262K agentic coder, local in both a 9B and a 35B size.",
            accentProvider: 'deep-reinforce'
          },
          {
            name: 'Gemma 4 (31B-MLX)',
            blurb: 'Google Gemma 4 31B-MLX through Ollama, with 262K context and tooling support.',
            accentProvider: 'google'
          },
          {
            name: 'Qwen 3.8 (27B-MLX)',
            blurb:
              "Alibaba's 27B MLX multimodal agent with tools, thinking, and 262K context (Ollama 0.32.12+).",
            accentProvider: 'qwen'
          },
          {
            name: 'Muse Glimmer (30B-MLX)',
            blurb:
              "Meta's 30B multimodal agent model with vision, tools, thinking, and failure recovery (131K).",
            accentProvider: 'meta'
          },
          {
            name: 'Nemotron 3.5 Lightning (30B-MLX)',
            blurb:
              "NVIDIA's 30B-A3B always-on agent model with tools, thinking, and a 262K context window.",
            accentProvider: 'nvidia'
          },
          {
            name: 'North Mini Code 1.0',
            blurb: "Cohere's 500K agentic coder with tools and thinking — local, no cloud account.",
            accentProvider: 'cohere'
          },
          {
            name: 'GLM-4.7-Flash',
            blurb: 'Z.ai 30B-A3B local reasoner with tools and thinking (~203K).',
            accentProvider: 'zai'
          },
          {
            name: 'Rnj-1',
            blurb: "Essential AI's 8B agentic coding model with native tools.",
            accentProvider: 'essential'
          }
        ]
      },
      {
        // Curated Pi BYOK models wear their upstream brand hue via accentProvider
        // (shared/piBrandTable). The Pi heading stays Pi slate.
        provider: 'pi',
        label: 'Pi',
        models: [
          {
            // The 2026-10-01/02 OpenRouter routes lead the group. Pareto 26.10
            // Preview shares the stable route's `unbiased` accent; inclusionAI and
            // Apodex wear their own minted overrides (PI_UPSTREAM_BRANDS).
            name: 'Pareto 26.10 Preview (OpenRouter)',
            blurb:
              "Unbiased's next Pareto in preview — 1M context with vision, no effort axis, $0.80/$3.20 per Mtok.",
            accentProvider: 'unbiased'
          },
          {
            name: 'Ling 3.1 Flash (OpenRouter Free)',
            blurb:
              "inclusionAI's 560B hybrid-reasoning MoE (25B active) — 262K, reasoning on or off, free.",
            accentProvider: 'inclusionai'
          },
          {
            name: 'Apodex 1.1 Mini (OpenRouter Free)',
            blurb:
              "Apodex's reasoning-first research and forecasting model — 262K, reasoning on or off, free.",
            accentProvider: 'apodex'
          },
          {
            // Released 2026-09-23, and the lead of the previous lineup. `stealth` is the gold override for OpenRouter's
            // anonymous namespace — see PI_UPSTREAM_BRANDS. The blurb says
            // "always-on" on purpose: every other reasoning row in this Pi
            // group can be switched Off, and this route has no Off to offer.
            name: 'Space Bunny Alpha (OpenRouter Free)',
            blurb:
              'A free stealth preview from an anonymous lab — 1M context, vision, and always-on Low-to-Max reasoning.',
            accentProvider: 'stealth'
          },
          {
            // Released 2026-09-17. `unbiased` is a real accent override — a
            // burnt vermilion from PI_UPSTREAM_BRANDS that keeps the brand's
            // red clear of the palette's vivid ones. The blurb says "no effort
            // axis" on purpose: the endpoint advertises no reasoning
            // parameter.
            name: 'Pareto (OpenRouter)',
            blurb:
              "Unbiased's multimodal frontier composite — 262K with vision, no effort axis, $2.50/$7.50 per Mtok.",
            accentProvider: 'unbiased'
          },
          {
            // "Coming soon" on OpenRouter: announced 2026-09-17 with no live
            // endpoint yet, so the blurb says so rather than promising a run.
            name: 'Jev 1.13 (OpenRouter)',
            blurb:
              "TypeSafe's first System One structured decision model — 32K, typed choices not prose. Coming soon.",
            accentProvider: 'typesafe'
          },
          {
            name: 'Fugu Max (OpenRouter)',
            blurb:
              "Sakana's multi-agent orchestrator — 1M context, Off-to-Max effort, $2/$6 per Mtok.",
            accentProvider: 'sakana'
          },
          {
            name: 'Fugu Ultra v2 (OpenRouter)',
            blurb:
              'The higher-performance Fugu for deep research and full-stack work — 1M, $5/$30 per Mtok.',
            accentProvider: 'sakana'
          },
          {
            name: 'Mercury 2.5 (OpenRouter)',
            blurb:
              "Inception's GA diffusion LLM — 260K context, Off-to-Max effort, $0.20/$0.75 per Mtok.",
            accentProvider: 'inception'
          },
          {
            name: 'Nex-N2.5-Pro (OpenRouter Free)',
            blurb:
              "Nex AGI's free 262K agentic coder with vision and Off-to-Max effort; 30-day retention.",
            accentProvider: 'nexagi'
          },
          {
            name: 'Nex-N2.5-Mini (OpenRouter Free)',
            blurb: 'The lighter free Nex-N2.5 — the same 262K window and effort ladder, text only.',
            accentProvider: 'nexagi'
          },
          {
            name: 'Qwen 3.8 27B (Cerebras)',
            blurb:
              "Alibaba's 27B model via Cerebras — 131K context, vision and Off/Low/Medium/High reasoning.",
            accentProvider: 'cerebras'
          },
          {
            name: 'North Mini Code (OpenRouter Free)',
            blurb:
              "Cohere's 256K agentic coder via OpenRouter, with interleaved reasoning and tool use.",
            accentProvider: 'cohere'
          },
          {
            name: 'MiniMax M3 (OpenRouter Free)',
            blurb:
              "MiniMax's free 1M multimodal agent model via OpenRouter, with reasoning and tools.",
            accentProvider: 'minimax'
          },
          {
            name: 'Inkling (OpenRouter Free)',
            blurb:
              "Thinking Machines' 1M multimodal model with Off-to-Max effort; free research traffic is logged.",
            accentProvider: 'thinkingmachines'
          },
          {
            name: 'Inkling Small (OpenRouter Free)',
            blurb:
              'A faster 1M Inkling with Off-to-Max effort; avoid sensitive data on the logged free endpoint.',
            accentProvider: 'thinkingmachines'
          },
          {
            name: 'DeepSeek V4 Flash',
            blurb: 'DeepSeek V4 Flash via Pi — with reasoning tiers and strong coding performance.',
            accentProvider: 'deepseek'
          },
          {
            name: 'GLM-5.2',
            blurb: 'Z.ai GLM-5.2 via Pi — 1M context with broad capability and strong reasoning.',
            accentProvider: 'zai'
          },
          {
            name: 'Qwen3.8 Max',
            blurb: 'Qwen3.8 Max via Pi — cutting-edge multimodal reasoning from Alibaba.',
            accentProvider: 'qwen'
          },
          {
            name: 'Xiaomi MiMo',
            blurb:
              'MiMo V2.6 Pro and V2.6 Flash join V2.5 and V2.5 Pro on a Xiaomi Token Plan key — CN, SGP, or AMS region.',
            accentProvider: 'xiaomi'
          },
          {
            name: 'Mistral Large 3',
            blurb: 'Mistral Large 3 via Pi — 262K context for deep planning and complex tasks.',
            accentProvider: 'mistral'
          },
          {
            name: 'Laguna S 2.1',
            blurb:
              'Poolside Laguna S 2.1 via Pi — a high-performance reasoning model from Poolside.',
            accentProvider: 'poolside'
          },
          {
            name: 'Nemotron 3 Ultra',
            blurb:
              'NVIDIA Nemotron 3 Ultra via Pi — a massive 550B parameter model for enterprise tasks.',
            accentProvider: 'nvidia'
          }
        ]
      }
    ]
  }
]

/**
 * Curated highlights from recent CHANGELOG entries. Up to
 * CHANGELOG_FEATURE_NOTIFICATION_MAX_ACTIVE are surfaced at a time; the slice
 * rotates daily so repeat visits see different shipped features without
 * growing the carousel without bound. Currently empty — repopulate as future
 * shipped features warrant a rotating highlight.
 */
export const CHANGELOG_FEATURE_NOTIFICATION_POOL: readonly AppNotification[] = []

/** Pick up to `maxCount` changelog highlights, rotating the window daily. */
export function selectChangelogFeatureNotifications(
  pool: readonly AppNotification[] = CHANGELOG_FEATURE_NOTIFICATION_POOL,
  now: number,
  maxCount: number = CHANGELOG_FEATURE_NOTIFICATION_MAX_ACTIVE
): AppNotification[] {
  const eligible = pool.filter(
    (notification) => typeof notification.expiresAt !== 'number' || notification.expiresAt > now
  )
  if (eligible.length === 0 || maxCount <= 0) return []
  if (eligible.length <= maxCount) return [...eligible]
  const dayIndex = Math.floor(now / MS_PER_DAY)
  const start = dayIndex % eligible.length
  const picked: AppNotification[] = []
  for (let offset = 0; offset < maxCount; offset += 1) {
    picked.push(eligible[(start + offset) % eligible.length])
  }
  return picked
}

/** Full carousel registry at `now` — pinned notices first, then dynamic changelog picks. */
export function resolveAppNotifications(now: number = Date.now()): readonly AppNotification[] {
  return [
    ...PINNED_APP_NOTIFICATIONS,
    ...selectChangelogFeatureNotifications(CHANGELOG_FEATURE_NOTIFICATION_POOL, now)
  ]
}

/** Snapshot at module load — prefer resolveAppNotifications(now) for live rotation. */
export const APP_NOTIFICATIONS: readonly AppNotification[] = resolveAppNotifications(0)
