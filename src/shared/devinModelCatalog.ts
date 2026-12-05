/**
 * Devin model catalogue — the model families the Devin CLI itself enumerates,
 * each with the CLI's own label, list price, and reasoning variants.
 *
 * Provenance: `devin models list --format json` from Devin CLI 3000.6.14
 * (18033302), retrieved 2026-09-11 on a signed-in self-serve seat; first
 * generated from 3000.6.7 (260a97c8) on 2026-09-01; the Claude Opus 5.5 family
 * was added from 3000.11.1 (cc4e349ca55e) on 2026-09-22, and Claude Sonnet 5.5
 * from the same build on 2026-09-29. Claude Fable 5.2 was added from the CLI's
 * own listing on 2026-11-17, and the SWE-2.1 and SWE-2 Flash families from CLI
 * 3000.14.30821 (a09cd7f323ee) on 2026-12-05. Every variant `uid` below
 * is a `model_uid` from that output — the exact value `devin acp --model <uid>`
 * receives — and every label is the CLI's own.
 *
 * TaskWraith offers ONE row per family (the family id) and drives the
 * reasoning level through its ordinary effort control; resolveDevinVariantId
 * folds (family, effort) back into the exact variant uid at dispatch time.
 * A family whose variants differ only by reasoning level therefore coalesces
 * into one picker row; GLM-5.2's 1M-context variants are a second family
 * (`glm-5-2-1m`) because context length is not a reasoning level.
 *
 * Curation rule (apply the same rule when refreshing from a newer CLI):
 *   - Cognition's own families (SWE-1.6 Slow — the seat default, so it leads —
 *     then SWE-2.1, SWE-2, SWE-2 Flash, SWE-1.7, SWE-1.7 Lightning,
 *     SWE-1.6 Fast, SWE-1.6) and the Adaptive router are listed in full.
 *     NOTE: as of 3000.14.30821 the CLI no longer lists the SWE-1.7 Lightning
 *     or SWE-1.6 Fast families. Their rows are retained — dropping a picker
 *     row is a product decision, and an id the CLI no longer advertises may
 *     still resolve — but they are no longer part of a refresh's transcribed
 *     set, and should be revisited deliberately rather than silently kept.
 *   - Every other family is the newest generation per vendor line only; older
 *     generations the CLI still lists (Claude Opus 4.5–4.8, Sonnet 4.5/4.6,
 *     Haiku 4.5, Fable 5, GPT-4.1 / 5.1 / 5.2 / 5.4 / 5.4 Mini / 5.5, Gemini 3
 *     / 3.1 Pro / 3.5 / 3.6, Kimi K2.6 / K2.7) are omitted — several of them
 *     carry opaque `MODEL_PRIVATE_*` uids rather than humanised slugs.
 *     Claude Opus 5 stays listed beside Opus 5.5 for now: Devin's own `opus`
 *     alias still resolves to Opus 5 (3000.11.1, 2026-09-22), and dropping a
 *     picker row is a product decision rather than part of a refresh.
 *   - `-fast` / `-priority` speed-tier variants are omitted: same model,
 *     double the list price. (SWE-1.6 Fast / Slow were distinct families when
 *     transcribed, so they stayed; see the note above for the CLI's current
 *     listing.) The `-lightning` "Ultrafast" twins inside the SWE-2,
 *     SWE-2 Flash and SWE-2.1 families are the same kind of speed tier and are
 *     omitted on the same rule.
 *   - Variants keep the CLI's own order inside a family; the first one is the
 *     family default the CLI resolves a bare family slug or alias to, and it
 *     sets the family's default reasoning effort.
 *
 * There is deliberately NO `cli-default` sentinel: it was an ambiguous target
 * (whatever `~/.config/devin/config.json` or the enterprise default said), so
 * the seat now always dispatches an explicit variant. Legacy stored
 * selections that still carry the sentinel resolve to DEVIN_DEFAULT_MODEL_ID
 * through normalizeDevinModelId.
 */
export type DevinModelVendor =
  | 'Cognition'
  | 'Anthropic'
  | 'OpenAI'
  | 'Google'
  | 'xAI'
  | 'Moonshot AI'
  | 'Z.ai'
  | 'DeepSeek'
  | 'Thinking Machines'
  | 'NVIDIA'

/** Reasoning levels the CLI encodes as variant suffixes, ladder order. */
export type DevinReasoningEffort = 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export const DEVIN_REASONING_EFFORT_LADDER: readonly DevinReasoningEffort[] = [
  'none',
  'low',
  'medium',
  'high',
  'xhigh',
  'max'
]

export const DEVIN_REASONING_EFFORT_LABELS: Readonly<Record<DevinReasoningEffort, string>> = {
  none: 'None',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  max: 'Max'
}

export interface DevinModelPricing {
  /** USD per 1M tokens, as the CLI listed them for this seat. */
  readonly input: number
  readonly cachedInput: number
  readonly output: number
}

/**
 * Absent when the CLI lists the variant with NO `cost_summary` at all, in which
 * case the picker description says "list price not published" rather than
 * quoting a rate TaskWraith invented. SWE-2 was the one such family between CLI
 * 3000.6.14 and 3000.11.x; 3000.14.30821 publishes a price for every variant,
 * so nothing is currently unpriced. The branch stays because a future family
 * can reintroduce the gap.
 *
 * Nothing bills from this: `BAKED_IN_RATES.devin` is deliberately empty because
 * Devin meters ACUs on a subscription rather than per token. These figures are
 * the CLI's own list prices, carried for display and comparison only.
 */

/**
 * Context window in tokens, present ONLY when the CLI publishes
 * `max_context_tokens` for the variant.
 *
 * Devin lists that field for exactly two models as of 3000.14.30821
 * (SWE-1.6 Slow and SWE-2 Flash); every other variant leaves it to the
 * provider fallback in shared/contextWindows.ts, so the field is deliberately
 * absent rather than copied from a sibling model.
 */
export interface DevinModelVariant {
  /** Exact `model_uid` — the value passed to `devin acp --model`. */
  readonly uid: string
  /** Exact CLI `label`. */
  readonly label: string
  /** The reasoning level this variant pins; null for single-variant families. */
  readonly effort: DevinReasoningEffort | null
  /** Omitted when the CLI publishes no `cost_summary` for this variant. */
  readonly pricing?: DevinModelPricing
  /** Omitted when the CLI publishes no `max_context_tokens` for this variant. */
  readonly contextWindow?: number
  readonly isNew?: true
  readonly isBeta?: true
}

export interface DevinModelFamily {
  /** TaskWraith's model id for the family (normalised CLI family slug). */
  readonly id: string
  /** CLI `family_label`, e.g. 'Claude Opus 5'. */
  readonly label: string
  /** CLI family `slug`, the fuzzy name `/model` and `--model` also accept. */
  readonly familySlug: string
  /** CLI short aliases (`opus`, `swe`, `gpt`, …) that resolve to this family. */
  readonly aliases: readonly string[]
  readonly vendor: DevinModelVendor
  /** Variants in CLI order; the first is the family default. */
  readonly variants: readonly DevinModelVariant[]
  /** Reasoning level of the family default variant; null when there is no axis. */
  readonly defaultEffort: DevinReasoningEffort | null
  /** List price of the family default variant; omitted when Devin publishes none. */
  readonly pricing?: DevinModelPricing
  readonly isNew?: true
  readonly isBeta?: true
}

/**
 * SWE-1.6 Slow — the seat default. It is the model the Devin CLI's own
 * `~/.config/devin/config.json` pins as `agent.model` on a fresh install,
 * Cognition's own coding model at the base SWE list price, and a
 * single-variant family, so the default needs no effort setting. It is always
 * available to a Devin seat, unlike Adaptive, which enterprise admins must
 * enable before the router can be selected.
 */
export const DEVIN_DEFAULT_MODEL_ID = 'swe-1-6-slow'

export const DEVIN_MODEL_CATALOG: readonly DevinModelFamily[] = [
  {
    id: 'swe-1-6-slow',
    label: 'SWE-1.6 Slow',
    familySlug: 'swe-1.6-slow',
    aliases: [],
    vendor: 'Cognition',
    variants: [
      {
        uid: 'swe-1-6-slow',
        label: 'SWE-1.6 Slow',
        effort: null,
        pricing: { input: 0.5, cachedInput: 0.2, output: 2.5 },
        contextWindow: 200_000
      }
    ],
    defaultEffort: null,
    pricing: { input: 0.5, cachedInput: 0.2, output: 2.5 }
  },
  {
    // SWE-2.1 (CLI 3000.14.30821, 2026-12-05) — Cognition's newest family. The
    // CLI also lists a bare `swe-2-1` uid labelled only "SWE-2.1"; unlike
    // SWE-1.7's bare uid (labelled "... Max"), its label names no reasoning
    // level, so this catalogue does not guess one. It is kept as a level-less
    // variant so a run recorded against it still resolves to this family. The
    // family has no alias: the bare `swe` alias still belongs to SWE-2. Its
    // `-lightning` "Ultrafast" twins ($5 / $0.5 / $25) are omitted as a speed
    // tier.
    id: 'swe-2-1',
    label: 'SWE-2.1',
    familySlug: 'swe-2.1',
    aliases: [],
    vendor: 'Cognition',
    variants: [
      {
        uid: 'swe-2-1-medium',
        label: 'SWE-2.1 Medium',
        effort: 'medium',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      },
      {
        // The bare uid. It pins no level (see above); DEVIN_MODEL_LABELS folds
        // the family id over it, and devinReasoningEfforts skips the null.
        uid: 'swe-2-1',
        label: 'SWE-2.1',
        effort: null,
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      },
      {
        uid: 'swe-2-1-low',
        label: 'SWE-2.1 Low',
        effort: 'low',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      },
      {
        uid: 'swe-2-1-high',
        label: 'SWE-2.1 High',
        effort: 'high',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      },
      {
        uid: 'swe-2-1-xhigh',
        label: 'SWE-2.1 XHigh',
        effort: 'xhigh',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      },
      {
        uid: 'swe-2-1-max',
        label: 'SWE-2.1 Max',
        effort: 'max',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      }
    ],
    // Medium leads the CLI's labelled ladder, so it is the level TaskWraith
    // folds "SWE-2.1" plus no effort into.
    defaultEffort: 'medium',
    pricing: { input: 2, cachedInput: 0.2, output: 10 },
    isNew: true
  },
  {
    // SWE-2 (CLI 3000.6.14) — the family that owns the bare `swe` alias
    // upstream; it took it off SWE-1.7 Lightning, which the CLI no longer
    // lists at all (kept here: dropping a picker row is a product decision).
    //
    // Devin listed it WITHOUT a `cost_summary` from 3000.6.14 until
    // 3000.11.x; 3000.14.30821 publishes $0.5 / $0.05 / $2.5, transcribed
    // here. Its `-lightning` "Ultrafast" twins ($1 / $0.1 / $5) are omitted as
    // a speed tier. It is still a paid model: a free plan may select only
    // SWE-1.6 Slow, so DEVIN_FREE_PLAN_MODEL_IDS needs no change and a free
    // seat never sees this row (shared/devinPlanAccess.ts).
    id: 'swe-2',
    label: 'SWE-2',
    familySlug: 'swe-2',
    aliases: ['swe'],
    vendor: 'Cognition',
    variants: [
      {
        uid: 'swe-2-high',
        label: 'SWE-2 High',
        effort: 'high',
        pricing: { input: 0.5, cachedInput: 0.05, output: 2.5 }
      },
      {
        uid: 'swe-2-medium',
        label: 'SWE-2 Medium',
        effort: 'medium',
        pricing: { input: 0.5, cachedInput: 0.05, output: 2.5 }
      },
      {
        uid: 'swe-2-max',
        label: 'SWE-2 Max',
        effort: 'max',
        pricing: { input: 0.5, cachedInput: 0.05, output: 2.5 }
      }
    ],
    // High leads the CLI's own variant order, so it is the level a bare
    // `--model swe-2` resolves to — NOT Max, which is where the other
    // Cognition ladders default.
    defaultEffort: 'high',
    pricing: { input: 0.5, cachedInput: 0.05, output: 2.5 }
  },
  {
    // SWE-2 Flash (CLI 3000.14.30821, 2026-12-05) — the low-cost tier of the
    // SWE-2 generation at a fifth of its price, flagged "Low cost" upstream.
    // It is the only SWE family whose Medium variant publishes
    // `max_context_tokens` (262,144), so that variant carries it. Its
    // `-lightning` twins ($1 / $0.1 / $5) are omitted as a speed tier.
    id: 'swe-2-flash',
    label: 'SWE-2 Flash',
    familySlug: 'swe-2-flash',
    aliases: [],
    vendor: 'Cognition',
    variants: [
      {
        uid: 'swe-2-flash-medium',
        label: 'SWE-2 Flash Medium',
        effort: 'medium',
        pricing: { input: 0.1, cachedInput: 0.01, output: 0.5 },
        contextWindow: 262_144,
        isNew: true
      },
      {
        uid: 'swe-2-flash-high',
        label: 'SWE-2 Flash High',
        effort: 'high',
        pricing: { input: 0.1, cachedInput: 0.01, output: 0.5 },
        isNew: true
      },
      {
        uid: 'swe-2-flash-max',
        label: 'SWE-2 Flash Max',
        effort: 'max',
        pricing: { input: 0.1, cachedInput: 0.01, output: 0.5 },
        isNew: true
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 0.1, cachedInput: 0.01, output: 0.5 },
    isNew: true
  },
  {
    id: 'swe-1-7',
    label: 'SWE-1.7',
    familySlug: 'swe-1.7',
    aliases: [],
    vendor: 'Cognition',
    variants: [
      {
        uid: 'swe-1-7',
        label: 'SWE-1.7 Max',
        effort: 'max',
        pricing: { input: 0.5, cachedInput: 0.2, output: 2.5 }
      },
      {
        uid: 'swe-1-7-medium',
        label: 'SWE-1.7 Medium',
        effort: 'medium',
        pricing: { input: 0.5, cachedInput: 0.2, output: 2.5 }
      }
    ],
    defaultEffort: 'max',
    pricing: { input: 0.5, cachedInput: 0.2, output: 2.5 }
  },
  {
    id: 'swe-1-7-lightning',
    label: 'SWE-1.7 Lightning',
    familySlug: 'swe-1.7-lightning',
    // `swe` moved to SWE-2 in CLI 3000.6.14; this family now lists none.
    aliases: [],
    vendor: 'Cognition',
    variants: [
      {
        uid: 'swe-1-7-lightning',
        label: 'SWE-1.7 Lightning Max',
        effort: 'max',
        pricing: { input: 2.5, cachedInput: 1, output: 12.5 }
      },
      {
        uid: 'swe-1-7-lightning-medium',
        label: 'SWE-1.7 Lightning Medium',
        effort: 'medium',
        pricing: { input: 2.5, cachedInput: 1, output: 12.5 }
      }
    ],
    defaultEffort: 'max',
    pricing: { input: 2.5, cachedInput: 1, output: 12.5 }
  },
  {
    id: 'swe-1-6-fast',
    label: 'SWE-1.6 Fast',
    familySlug: 'swe-1.6-fast',
    aliases: [],
    vendor: 'Cognition',
    variants: [
      {
        uid: 'swe-1-6-fast',
        label: 'SWE-1.6 Fast',
        effort: null,
        pricing: { input: 0.5, cachedInput: 0.2, output: 2.5 }
      }
    ],
    defaultEffort: null,
    pricing: { input: 0.5, cachedInput: 0.2, output: 2.5 }
  },
  {
    id: 'swe-1-6',
    label: 'SWE-1.6',
    familySlug: 'swe-1.6',
    aliases: [],
    vendor: 'Cognition',
    variants: [
      {
        uid: 'swe-1-6',
        label: 'SWE-1.6',
        effort: null,
        pricing: { input: 0.5, cachedInput: 0.2, output: 2.5 }
      }
    ],
    defaultEffort: null,
    pricing: { input: 0.5, cachedInput: 0.2, output: 2.5 }
  },
  {
    id: 'adaptive',
    label: 'Adaptive',
    familySlug: 'adaptive',
    aliases: [],
    vendor: 'Cognition',
    variants: [
      {
        uid: 'adaptive',
        label: 'Adaptive',
        effort: null,
        pricing: { input: 0.5, cachedInput: 0.1, output: 2 }
      }
    ],
    defaultEffort: null,
    pricing: { input: 0.5, cachedInput: 0.1, output: 2 }
  },
  {
    // Listed by the Devin CLI on 2026-11-17 at Anthropic's own $8 / $0.2 /
    // $40 rate card, with a `-fast` twin of every reasoning variant (twice
    // the price). The speed-tier variants are omitted by the curation rule
    // above — same model, double price.
    id: 'claude-fable-5-2',
    label: 'Claude Fable 5.2',
    familySlug: 'claude-fable-5.2',
    aliases: [],
    vendor: 'Anthropic',
    variants: [
      {
        uid: 'claude-fable-5-2-medium',
        label: 'Claude Fable 5.2 Medium',
        effort: 'medium',
        pricing: { input: 8, cachedInput: 0.2, output: 40 }
      },
      {
        uid: 'claude-fable-5-2-low',
        label: 'Claude Fable 5.2 Low',
        effort: 'low',
        pricing: { input: 8, cachedInput: 0.2, output: 40 }
      },
      {
        uid: 'claude-fable-5-2-high',
        label: 'Claude Fable 5.2 High',
        effort: 'high',
        pricing: { input: 8, cachedInput: 0.2, output: 40 }
      },
      {
        uid: 'claude-fable-5-2-xhigh',
        label: 'Claude Fable 5.2 XHigh',
        effort: 'xhigh',
        pricing: { input: 8, cachedInput: 0.2, output: 40 }
      },
      {
        uid: 'claude-fable-5-2-max',
        label: 'Claude Fable 5.2 Max',
        effort: 'max',
        pricing: { input: 8, cachedInput: 0.2, output: 40 }
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 8, cachedInput: 0.2, output: 40 }
  },
  {
    id: 'claude-fable-5-1',
    label: 'Claude Fable 5.1',
    familySlug: 'claude-fable-5.1',
    aliases: [],
    vendor: 'Anthropic',
    variants: [
      {
        uid: 'claude-fable-5-1-medium',
        label: 'Claude Fable 5.1 Medium',
        effort: 'medium',
        pricing: { input: 10, cachedInput: 0.25, output: 50 },
        isNew: true
      },
      {
        uid: 'claude-fable-5-1-low',
        label: 'Claude Fable 5.1 Low',
        effort: 'low',
        pricing: { input: 10, cachedInput: 0.25, output: 50 },
        isNew: true
      },
      {
        uid: 'claude-fable-5-1-high',
        label: 'Claude Fable 5.1 High',
        effort: 'high',
        pricing: { input: 10, cachedInput: 0.25, output: 50 },
        isNew: true
      },
      {
        uid: 'claude-fable-5-1-xhigh',
        label: 'Claude Fable 5.1 XHigh',
        effort: 'xhigh',
        pricing: { input: 10, cachedInput: 0.25, output: 50 },
        isNew: true
      },
      {
        uid: 'claude-fable-5-1-max',
        label: 'Claude Fable 5.1 Max',
        effort: 'max',
        pricing: { input: 10, cachedInput: 0.25, output: 50 },
        isNew: true
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 10, cachedInput: 0.25, output: 50 },
    isNew: true
  },
  {
    // Released 2026-09-22. Devin first listed it at its own $5 / $0.5 / $25
    // rate card; by 3000.11.1 on 2026-09-29 the CLI shows Anthropic's $4 /
    // $0.2 / $20. The CLI's price is what a self-serve seat pays, so it is
    // recorded as shown.
    id: 'claude-opus-5-5',
    label: 'Claude Opus 5.5',
    familySlug: 'claude-opus-5.5',
    aliases: [],
    vendor: 'Anthropic',
    variants: [
      {
        uid: 'claude-opus-5-5-medium',
        label: 'Claude Opus 5.5 Medium',
        effort: 'medium',
        pricing: { input: 4, cachedInput: 0.2, output: 20 },
        isNew: true
      },
      {
        uid: 'claude-opus-5-5-low',
        label: 'Claude Opus 5.5 Low',
        effort: 'low',
        pricing: { input: 4, cachedInput: 0.2, output: 20 },
        isNew: true
      },
      {
        uid: 'claude-opus-5-5-high',
        label: 'Claude Opus 5.5 High',
        effort: 'high',
        pricing: { input: 4, cachedInput: 0.2, output: 20 },
        isNew: true
      },
      {
        uid: 'claude-opus-5-5-xhigh',
        label: 'Claude Opus 5.5 XHigh',
        effort: 'xhigh',
        pricing: { input: 4, cachedInput: 0.2, output: 20 },
        isNew: true
      },
      {
        uid: 'claude-opus-5-5-max',
        label: 'Claude Opus 5.5 Max',
        effort: 'max',
        pricing: { input: 4, cachedInput: 0.2, output: 20 },
        isNew: true
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 4, cachedInput: 0.2, output: 20 },
    isNew: true
  },
  {
    id: 'claude-opus-5',
    label: 'Claude Opus 5',
    familySlug: 'claude-opus-5',
    aliases: ['opus'],
    vendor: 'Anthropic',
    variants: [
      {
        uid: 'claude-opus-5-medium',
        label: 'Claude Opus 5 Medium',
        effort: 'medium',
        pricing: { input: 5, cachedInput: 0.5, output: 25 }
      },
      {
        uid: 'claude-opus-5-low',
        label: 'Claude Opus 5 Low',
        effort: 'low',
        pricing: { input: 5, cachedInput: 0.5, output: 25 }
      },
      {
        uid: 'claude-opus-5-high',
        label: 'Claude Opus 5 High',
        effort: 'high',
        pricing: { input: 5, cachedInput: 0.5, output: 25 }
      },
      {
        uid: 'claude-opus-5-xhigh',
        label: 'Claude Opus 5 XHigh',
        effort: 'xhigh',
        pricing: { input: 5, cachedInput: 0.5, output: 25 }
      },
      {
        uid: 'claude-opus-5-max',
        label: 'Claude Opus 5 Max',
        effort: 'max',
        pricing: { input: 5, cachedInput: 0.5, output: 25 }
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 5, cachedInput: 0.5, output: 25 }
  },
  {
    // Released 2026-09-28; listed by 3000.11.1 on 2026-09-29 at $2 / $0.2 / $10.
    // Sonnet 5 keeps the `claude` / `sonnet` aliases.
    id: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    familySlug: 'claude-sonnet-5.5',
    aliases: [],
    vendor: 'Anthropic',
    variants: [
      {
        uid: 'claude-sonnet-5-5-medium',
        label: 'Claude Sonnet 5.5 Medium',
        effort: 'medium',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      },
      {
        uid: 'claude-sonnet-5-5-low',
        label: 'Claude Sonnet 5.5 Low',
        effort: 'low',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      },
      {
        uid: 'claude-sonnet-5-5-high',
        label: 'Claude Sonnet 5.5 High',
        effort: 'high',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      },
      {
        uid: 'claude-sonnet-5-5-xhigh',
        label: 'Claude Sonnet 5.5 XHigh',
        effort: 'xhigh',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      },
      {
        uid: 'claude-sonnet-5-5-max',
        label: 'Claude Sonnet 5.5 Max',
        effort: 'max',
        pricing: { input: 2, cachedInput: 0.2, output: 10 },
        isNew: true
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 2, cachedInput: 0.2, output: 10 },
    isNew: true
  },
  {
    id: 'claude-sonnet-5',
    label: 'Claude Sonnet 5',
    familySlug: 'claude-sonnet-5',
    aliases: ['claude', 'sonnet'],
    vendor: 'Anthropic',
    variants: [
      {
        uid: 'claude-sonnet-5-medium',
        label: 'Claude Sonnet 5 Medium',
        effort: 'medium',
        pricing: { input: 2, cachedInput: 0.2, output: 10 }
      },
      {
        uid: 'claude-sonnet-5-low',
        label: 'Claude Sonnet 5 Low',
        effort: 'low',
        pricing: { input: 2, cachedInput: 0.2, output: 10 }
      },
      {
        uid: 'claude-sonnet-5-high',
        label: 'Claude Sonnet 5 High',
        effort: 'high',
        pricing: { input: 2, cachedInput: 0.2, output: 10 }
      },
      {
        uid: 'claude-sonnet-5-xhigh',
        label: 'Claude Sonnet 5 XHigh',
        effort: 'xhigh',
        pricing: { input: 2, cachedInput: 0.2, output: 10 }
      },
      {
        uid: 'claude-sonnet-5-max',
        label: 'Claude Sonnet 5 Max',
        effort: 'max',
        pricing: { input: 2, cachedInput: 0.2, output: 10 }
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 2, cachedInput: 0.2, output: 10 }
  },
  {
    id: 'gpt-5-6-sol',
    label: 'GPT-5.6 Sol',
    familySlug: 'gpt-5.6-sol',
    aliases: [],
    vendor: 'OpenAI',
    variants: [
      {
        uid: 'gpt-5-6-sol-medium',
        label: 'GPT-5.6 Sol Medium Thinking',
        effort: 'medium',
        pricing: { input: 4, cachedInput: 0.4, output: 20 }
      },
      {
        uid: 'gpt-5-6-sol-none',
        label: 'GPT-5.6 Sol No Thinking',
        effort: 'none',
        pricing: { input: 4, cachedInput: 0.4, output: 20 }
      },
      {
        uid: 'gpt-5-6-sol-low',
        label: 'GPT-5.6 Sol Low Thinking',
        effort: 'low',
        pricing: { input: 4, cachedInput: 0.4, output: 20 }
      },
      {
        uid: 'gpt-5-6-sol-high',
        label: 'GPT-5.6 Sol High Thinking',
        effort: 'high',
        pricing: { input: 4, cachedInput: 0.4, output: 20 }
      },
      {
        uid: 'gpt-5-6-sol-xhigh',
        label: 'GPT-5.6 Sol XHigh Thinking',
        effort: 'xhigh',
        pricing: { input: 4, cachedInput: 0.4, output: 20 }
      },
      {
        uid: 'gpt-5-6-sol-max',
        label: 'GPT-5.6 Sol Max Thinking',
        effort: 'max',
        pricing: { input: 4, cachedInput: 0.4, output: 20 }
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 4, cachedInput: 0.4, output: 20 }
  },
  {
    id: 'gpt-5-6-terra',
    label: 'GPT-5.6 Terra',
    familySlug: 'gpt-5.6-terra',
    aliases: ['gpt'],
    vendor: 'OpenAI',
    variants: [
      {
        uid: 'gpt-5-6-terra-none',
        label: 'GPT-5.6 Terra No Thinking',
        effort: 'none',
        pricing: { input: 2, cachedInput: 0.2, output: 12 }
      },
      {
        uid: 'gpt-5-6-terra-low',
        label: 'GPT-5.6 Terra Low Thinking',
        effort: 'low',
        pricing: { input: 2, cachedInput: 0.2, output: 12 }
      },
      {
        uid: 'gpt-5-6-terra-medium',
        label: 'GPT-5.6 Terra Medium Thinking',
        effort: 'medium',
        pricing: { input: 2, cachedInput: 0.2, output: 12 }
      },
      {
        uid: 'gpt-5-6-terra-high',
        label: 'GPT-5.6 Terra High Thinking',
        effort: 'high',
        pricing: { input: 2, cachedInput: 0.2, output: 12 }
      },
      {
        uid: 'gpt-5-6-terra-xhigh',
        label: 'GPT-5.6 Terra XHigh Thinking',
        effort: 'xhigh',
        pricing: { input: 2, cachedInput: 0.2, output: 12 }
      },
      {
        uid: 'gpt-5-6-terra-max',
        label: 'GPT-5.6 Terra Max Thinking',
        effort: 'max',
        pricing: { input: 2, cachedInput: 0.2, output: 12 }
      }
    ],
    defaultEffort: 'none',
    pricing: { input: 2, cachedInput: 0.2, output: 12 }
  },
  {
    id: 'gpt-5-6-luna',
    label: 'GPT-5.6 Luna',
    familySlug: 'gpt-5.6-luna',
    aliases: [],
    vendor: 'OpenAI',
    variants: [
      {
        uid: 'gpt-5-6-luna-medium',
        label: 'GPT-5.6 Luna Medium Thinking',
        effort: 'medium',
        pricing: { input: 0.2, cachedInput: 0.02, output: 1.2 }
      },
      {
        uid: 'gpt-5-6-luna-none',
        label: 'GPT-5.6 Luna No Thinking',
        effort: 'none',
        pricing: { input: 0.2, cachedInput: 0.02, output: 1.2 }
      },
      {
        uid: 'gpt-5-6-luna-low',
        label: 'GPT-5.6 Luna Low Thinking',
        effort: 'low',
        pricing: { input: 0.2, cachedInput: 0.02, output: 1.2 }
      },
      {
        uid: 'gpt-5-6-luna-high',
        label: 'GPT-5.6 Luna High Thinking',
        effort: 'high',
        pricing: { input: 0.2, cachedInput: 0.02, output: 1.2 }
      },
      {
        uid: 'gpt-5-6-luna-xhigh',
        label: 'GPT-5.6 Luna XHigh Thinking',
        effort: 'xhigh',
        pricing: { input: 0.2, cachedInput: 0.02, output: 1.2 }
      },
      {
        uid: 'gpt-5-6-luna-max',
        label: 'GPT-5.6 Luna Max Thinking',
        effort: 'max',
        pricing: { input: 0.2, cachedInput: 0.02, output: 1.2 }
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 0.2, cachedInput: 0.02, output: 1.2 }
  },
  {
    id: 'gpt-5-3-codex',
    label: 'GPT-5.3-Codex',
    familySlug: 'gpt-5.3-codex',
    aliases: ['codex'],
    vendor: 'OpenAI',
    variants: [
      {
        uid: 'gpt-5-3-codex-low',
        label: 'GPT-5.3-Codex Low',
        effort: 'low',
        pricing: { input: 1.75, cachedInput: 0.17, output: 14 }
      },
      {
        uid: 'gpt-5-3-codex-medium',
        label: 'GPT-5.3-Codex Medium',
        effort: 'medium',
        pricing: { input: 1.75, cachedInput: 0.17, output: 14 }
      },
      {
        uid: 'gpt-5-3-codex-high',
        label: 'GPT-5.3-Codex High',
        effort: 'high',
        pricing: { input: 1.75, cachedInput: 0.17, output: 14 }
      },
      {
        uid: 'gpt-5-3-codex-xhigh',
        label: 'GPT-5.3-Codex X-High',
        effort: 'xhigh',
        pricing: { input: 1.75, cachedInput: 0.17, output: 14 }
      }
    ],
    defaultEffort: 'low',
    pricing: { input: 1.75, cachedInput: 0.17, output: 14 }
  },
  {
    id: 'gemini-3-7-flash',
    label: 'Gemini 3.7 Flash',
    familySlug: 'gemini-3.7-flash',
    aliases: ['gemini'],
    vendor: 'Google',
    variants: [
      {
        uid: 'gemini-3-7-flash-medium',
        label: 'Gemini 3.7 Flash Medium',
        effort: 'medium',
        pricing: { input: 1.5, cachedInput: 0.15, output: 7.5 }
      },
      {
        uid: 'gemini-3-7-flash-low',
        label: 'Gemini 3.7 Flash Low',
        effort: 'low',
        pricing: { input: 1.5, cachedInput: 0.15, output: 7.5 }
      },
      {
        uid: 'gemini-3-7-flash-high',
        label: 'Gemini 3.7 Flash High',
        effort: 'high',
        pricing: { input: 1.5, cachedInput: 0.15, output: 7.5 }
      }
    ],
    defaultEffort: 'medium',
    pricing: { input: 1.5, cachedInput: 0.15, output: 7.5 }
  },
  {
    id: 'grok-4-6',
    label: 'Grok 4.6',
    familySlug: 'grok-4.6',
    aliases: [],
    vendor: 'xAI',
    variants: [
      {
        uid: 'grok-4-6-low',
        label: 'Grok 4.6 Low',
        effort: 'low',
        pricing: { input: 2, cachedInput: 0.3, output: 6 },
        isNew: true,
        isBeta: true
      },
      {
        uid: 'grok-4-6-medium',
        label: 'Grok 4.6 Medium',
        effort: 'medium',
        pricing: { input: 2, cachedInput: 0.3, output: 6 },
        isNew: true,
        isBeta: true
      },
      {
        uid: 'grok-4-6-high',
        label: 'Grok 4.6 High',
        effort: 'high',
        pricing: { input: 2, cachedInput: 0.3, output: 6 },
        isNew: true,
        isBeta: true
      },
      {
        uid: 'grok-4-6-xhigh',
        label: 'Grok 4.6 XHigh',
        effort: 'xhigh',
        pricing: { input: 2, cachedInput: 0.3, output: 6 },
        isNew: true,
        isBeta: true
      }
    ],
    defaultEffort: 'low',
    pricing: { input: 2, cachedInput: 0.3, output: 6 },
    isNew: true,
    isBeta: true
  },
  {
    id: 'grok-4-5',
    label: 'Grok 4.5',
    familySlug: 'grok-4.5',
    aliases: [],
    vendor: 'xAI',
    variants: [
      {
        uid: 'grok-4-5-low',
        label: 'Grok 4.5 Low',
        effort: 'low',
        pricing: { input: 2, cachedInput: 0.3, output: 6 }
      },
      {
        uid: 'grok-4-5-medium',
        label: 'Grok 4.5 Medium',
        effort: 'medium',
        pricing: { input: 2, cachedInput: 0.3, output: 6 }
      },
      {
        uid: 'grok-4-5-high',
        label: 'Grok 4.5 High',
        effort: 'high',
        pricing: { input: 2, cachedInput: 0.3, output: 6 }
      }
    ],
    defaultEffort: 'low',
    pricing: { input: 2, cachedInput: 0.3, output: 6 }
  },
  {
    id: 'kimi-k3',
    label: 'Kimi K3',
    familySlug: 'kimi-k3',
    aliases: [],
    vendor: 'Moonshot AI',
    variants: [
      {
        uid: 'kimi-k3-high',
        label: 'Kimi K3 High',
        effort: 'high',
        pricing: { input: 3, cachedInput: 0.3, output: 15 }
      },
      {
        uid: 'kimi-k3-low',
        label: 'Kimi K3 Low',
        effort: 'low',
        pricing: { input: 3, cachedInput: 0.3, output: 15 }
      },
      {
        uid: 'kimi-k3-max',
        label: 'Kimi K3 Max',
        effort: 'max',
        pricing: { input: 3, cachedInput: 0.3, output: 15 }
      }
    ],
    defaultEffort: 'high',
    pricing: { input: 3, cachedInput: 0.3, output: 15 }
  },
  {
    id: 'glm-5-3',
    label: 'GLM-5.3',
    familySlug: 'glm-5.3',
    aliases: [],
    vendor: 'Z.ai',
    variants: [
      {
        uid: 'glm-5-3-low',
        label: 'GLM-5.3 Low',
        effort: 'low',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      },
      {
        uid: 'glm-5-3-high',
        label: 'GLM-5.3 High',
        effort: 'high',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      },
      {
        uid: 'glm-5-3-max',
        label: 'GLM-5.3 Max',
        effort: 'max',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      }
    ],
    defaultEffort: 'low',
    pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
  },
  {
    id: 'glm-5-3-flash',
    label: 'GLM-5.3 Flash',
    familySlug: 'glm-5.3-flash',
    aliases: [],
    vendor: 'Z.ai',
    variants: [
      {
        uid: 'glm-5-3-flash-low',
        label: 'GLM-5.3 Flash Low',
        effort: 'low',
        pricing: { input: 0.15, cachedInput: 0.03, output: 0.5 }
      },
      {
        uid: 'glm-5-3-flash-high',
        label: 'GLM-5.3 Flash High',
        effort: 'high',
        pricing: { input: 0.15, cachedInput: 0.03, output: 0.5 }
      },
      {
        uid: 'glm-5-3-flash-max',
        label: 'GLM-5.3 Flash Max',
        effort: 'max',
        pricing: { input: 0.15, cachedInput: 0.03, output: 0.5 }
      }
    ],
    defaultEffort: 'low',
    pricing: { input: 0.15, cachedInput: 0.03, output: 0.5 }
  },
  {
    id: 'glm-5-2',
    label: 'GLM-5.2',
    familySlug: 'glm-5.2',
    aliases: [],
    vendor: 'Z.ai',
    variants: [
      {
        uid: 'glm-5-2',
        label: 'GLM-5.2 High',
        effort: 'high',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      },
      {
        uid: 'glm-5-2-max',
        label: 'GLM-5.2 Max',
        effort: 'max',
        pricing: { input: 0.7, cachedInput: 0.13, output: 2.2 }
      },
      {
        uid: 'glm-5-2-none',
        label: 'GLM-5.2 No Thinking',
        effort: 'none',
        pricing: { input: 0.7, cachedInput: 0.13, output: 2.2 }
      }
    ],
    defaultEffort: 'high',
    pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
  },
  {
    id: 'glm-5-2-1m',
    label: 'GLM-5.2 1M',
    familySlug: 'glm-5.2',
    aliases: [],
    vendor: 'Z.ai',
    variants: [
      {
        uid: 'glm-5-2-1m',
        label: 'GLM-5.2 High 1M',
        effort: 'high',
        pricing: { input: 0.7, cachedInput: 0.13, output: 2.2 }
      },
      {
        uid: 'glm-5-2-max-1m',
        label: 'GLM-5.2 Max 1M',
        effort: 'max',
        pricing: { input: 0.7, cachedInput: 0.13, output: 2.2 }
      },
      {
        uid: 'glm-5-2-none-1m',
        label: 'GLM-5.2 No Thinking 1M',
        effort: 'none',
        pricing: { input: 0.7, cachedInput: 0.13, output: 2.2 }
      }
    ],
    defaultEffort: 'high',
    pricing: { input: 0.7, cachedInput: 0.13, output: 2.2 }
  },
  {
    id: 'deepseek-v4-pro',
    label: 'DeepSeek V4 Pro',
    familySlug: 'deepseek-v4-pro',
    aliases: [],
    vendor: 'DeepSeek',
    variants: [
      {
        uid: 'deepseek-v4-pro-low',
        label: 'DeepSeek V4 Pro Low',
        effort: 'low',
        pricing: { input: 1.32, cachedInput: 0.04, output: 3.96 }
      },
      {
        uid: 'deepseek-v4-pro-high',
        label: 'DeepSeek V4 Pro High',
        effort: 'high',
        pricing: { input: 1.32, cachedInput: 0.04, output: 3.96 }
      },
      {
        uid: 'deepseek-v4-pro-max',
        label: 'DeepSeek V4 Pro Max',
        effort: 'max',
        pricing: { input: 1.32, cachedInput: 0.04, output: 3.96 }
      }
    ],
    defaultEffort: 'low',
    pricing: { input: 1.32, cachedInput: 0.04, output: 3.96 }
  },
  {
    id: 'deepseek-v4-flash',
    label: 'DeepSeek V4 Flash',
    familySlug: 'deepseek-v4-flash',
    aliases: [],
    vendor: 'DeepSeek',
    variants: [
      {
        uid: 'deepseek-v4-flash-low',
        label: 'DeepSeek V4 Flash Low',
        effort: 'low',
        pricing: { input: 0.14, cachedInput: 0.03, output: 0.28 }
      },
      {
        uid: 'deepseek-v4-flash-high',
        label: 'DeepSeek V4 Flash High',
        effort: 'high',
        pricing: { input: 0.14, cachedInput: 0.03, output: 0.28 }
      },
      {
        uid: 'deepseek-v4-flash-max',
        label: 'DeepSeek V4 Flash Max',
        effort: 'max',
        pricing: { input: 0.14, cachedInput: 0.03, output: 0.28 }
      }
    ],
    defaultEffort: 'low',
    pricing: { input: 0.14, cachedInput: 0.03, output: 0.28 }
  },
  {
    id: 'inkling',
    label: 'Inkling',
    familySlug: 'inkling',
    aliases: [],
    vendor: 'Thinking Machines',
    variants: [
      {
        uid: 'inkling-none',
        label: 'Inkling None',
        effort: 'none',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      },
      {
        uid: 'inkling-low',
        label: 'Inkling Low',
        effort: 'low',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      },
      {
        uid: 'inkling-medium',
        label: 'Inkling Medium',
        effort: 'medium',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      },
      {
        uid: 'inkling-high',
        label: 'Inkling High',
        effort: 'high',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      },
      {
        uid: 'inkling-xhigh',
        label: 'Inkling X-High',
        effort: 'xhigh',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      },
      {
        uid: 'inkling-max',
        label: 'Inkling Max',
        effort: 'max',
        pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
      }
    ],
    defaultEffort: 'none',
    pricing: { input: 1.4, cachedInput: 0.26, output: 4.4 }
  },
  {
    id: 'nemotron-3-ultra',
    label: 'Nemotron 3 Ultra',
    familySlug: 'nemotron-3-ultra',
    aliases: [],
    vendor: 'NVIDIA',
    variants: [
      {
        uid: 'nemotron-3-ultra-none',
        label: 'Nemotron 3 Ultra None',
        effort: 'none',
        pricing: { input: 0.6, cachedInput: 0.12, output: 2.4 }
      },
      {
        uid: 'nemotron-3-ultra-medium',
        label: 'Nemotron 3 Ultra Medium',
        effort: 'medium',
        pricing: { input: 0.6, cachedInput: 0.12, output: 2.4 }
      },
      {
        uid: 'nemotron-3-ultra-high',
        label: 'Nemotron 3 Ultra High',
        effort: 'high',
        pricing: { input: 0.6, cachedInput: 0.12, output: 2.4 }
      }
    ],
    defaultEffort: 'none',
    pricing: { input: 0.6, cachedInput: 0.12, output: 2.4 }
  }
]

export const DEVIN_MODEL_IDS: readonly string[] = DEVIN_MODEL_CATALOG.map((family) => family.id)

const FAMILIES_BY_ID: ReadonlyMap<string, DevinModelFamily> = new Map(
  DEVIN_MODEL_CATALOG.map((family) => [family.id, family])
)

const VARIANTS_BY_UID: ReadonlyMap<
  string,
  { family: DevinModelFamily; variant: DevinModelVariant }
> = new Map(
  DEVIN_MODEL_CATALOG.flatMap((family) =>
    family.variants.map((variant) => [variant.uid, { family, variant }] as const)
  )
)

/**
 * Labels for every family id AND every variant uid, so a run recorded with
 * the exact dispatched variant still reads as the CLI's own label.
 */
export const DEVIN_MODEL_LABELS: Readonly<Record<string, string>> = Object.fromEntries([
  // Variants first, families last: a family whose default variant shares its
  // id (SWE-1.7's bare `swe-1-7` is its Max variant) must label as the family.
  ...DEVIN_MODEL_CATALOG.flatMap((family) =>
    family.variants.map((variant) => [variant.uid, variant.label] as const)
  ),
  ...DEVIN_MODEL_CATALOG.map((family) => [family.id, family.label] as const)
])

function normalizeKey(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

export function findDevinCatalogRow(value: string | null | undefined): DevinModelFamily | null {
  const key = normalizeKey(value)
  return key ? (FAMILIES_BY_ID.get(key) ?? null) : null
}

export function findDevinVariant(
  value: string | null | undefined
): { family: DevinModelFamily; variant: DevinModelVariant } | null {
  const key = normalizeKey(value)
  return key ? (VARIANTS_BY_UID.get(key) ?? null) : null
}

export function isDevinCatalogModelId(value: string | null | undefined): boolean {
  return findDevinCatalogRow(value) !== null
}

/** Reasoning levels a family offers, in ladder order (empty = no axis). */
export function devinReasoningEfforts(modelId: string | null | undefined): DevinReasoningEffort[] {
  const family = findDevinCatalogRow(modelId)
  if (!family) return []
  const offered = new Set(
    family.variants.map((variant) => variant.effort).filter((effort) => effort !== null)
  )
  return DEVIN_REASONING_EFFORT_LADDER.filter((effort) => offered.has(effort))
}

export function devinDefaultReasoningEffort(
  modelId: string | null | undefined
): DevinReasoningEffort | null {
  return findDevinCatalogRow(modelId)?.defaultEffort ?? null
}

function isDevinReasoningEffort(value: string): value is DevinReasoningEffort {
  return (DEVIN_REASONING_EFFORT_LADDER as readonly string[]).includes(value)
}

/** Composer/picker effort token → the CLI's level; `extra` is the old spelling of `xhigh`. */
export function normalizeDevinReasoningEffort(
  value: string | null | undefined
): DevinReasoningEffort | null {
  const key = normalizeKey(value)
  if (!key) return null
  if (key === 'extra' || key === 'extra-high' || key === 'extra_high') return 'xhigh'
  if (key === 'off') return 'none'
  return isDevinReasoningEffort(key) ? key : null
}

function formatUsd(value: number): string {
  return `$${Number.isInteger(value) ? value.toFixed(0) : String(value)}`
}

/** Picker/catalogue description: vendor and the CLI's list price for this seat. */
export function devinModelDescription(family: DevinModelFamily): string {
  const parts = [family.vendor === 'Cognition' ? 'Cognition' : `${family.vendor} via Devin`]
  // A family Devin publishes no price for says so, rather than silently losing
  // the clause every other row carries — and rather than quoting a rate
  // TaskWraith invented to fill the gap.
  parts.push(
    family.pricing
      ? `${formatUsd(family.pricing.input)} in / ${formatUsd(family.pricing.output)} out per 1M tokens`
      : 'list price not published'
  )
  if (family.isNew) parts.push('new')
  if (family.isBeta) parts.push('beta')
  return parts.join(' · ')
}

/**
 * The legacy sentinels a stored Devin selection may still carry. None of them
 * names a model, so all of them resolve to the seat default.
 */
const DEVIN_DEFAULT_SENTINELS: ReadonlySet<string> = new Set([
  '',
  'default',
  'cli-default',
  'auto',
  'custom',
  'best'
])

/**
 * Canonicalise a Devin model selection for the picker and for display.
 *   - sentinels → DEVIN_DEFAULT_MODEL_ID
 *   - family ids → their exact catalogue casing
 *   - an exact variant uid (a run recorded at dispatch) → its family id
 *   - anything else → trimmed verbatim, so a custom id reaches
 *     `devin acp --model <id>` exactly as typed and fails visibly at the CLI
 *     if unknown rather than being silently substituted here.
 */
export function normalizeDevinModelId(raw: string | null | undefined): string {
  const trimmed = String(raw ?? '').trim()
  const key = trimmed.toLowerCase()
  if (DEVIN_DEFAULT_SENTINELS.has(key)) return DEVIN_DEFAULT_MODEL_ID
  return FAMILIES_BY_ID.get(key)?.id ?? VARIANTS_BY_UID.get(key)?.family.id ?? trimmed
}

/**
 * The exact `--model` value for one launch: fold (model, reasoning effort)
 * into the variant uid.
 *   - a family id + an effort the family offers → that variant
 *   - a family id + no/unsupported effort → the family default variant
 *   - an exact variant uid → itself, unless a different offered effort is
 *     requested explicitly (the effort control wins over a stale uid)
 *   - sentinels → the default family's default variant
 *   - anything else → trimmed verbatim (custom id)
 */
export function resolveDevinVariantId(
  modelRaw: string | null | undefined,
  effortRaw?: string | null
): string {
  const trimmed = String(modelRaw ?? '').trim()
  const key = trimmed.toLowerCase()
  const requested = normalizeDevinReasoningEffort(effortRaw)
  const family = DEVIN_DEFAULT_SENTINELS.has(key)
    ? FAMILIES_BY_ID.get(DEVIN_DEFAULT_MODEL_ID)
    : FAMILIES_BY_ID.get(key)
  if (family) {
    const match = requested
      ? family.variants.find((variant) => variant.effort === requested)
      : undefined
    return (match ?? family.variants[0]).uid
  }
  const recorded = VARIANTS_BY_UID.get(key)
  if (recorded) {
    const match = requested
      ? recorded.family.variants.find((variant) => variant.effort === requested)
      : undefined
    return (match ?? recorded.variant).uid
  }
  return trimmed
}
