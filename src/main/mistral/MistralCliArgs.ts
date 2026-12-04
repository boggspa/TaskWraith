// Launch policy for the Mistral Vibe ACP seat.
//
// ── WHY THIS FILE LOOKS UNLIKE ITS SIBLINGS ────────────────────────────────
// Every other CLI seat contains its provider at the argv boundary: Grok passes
// `--deny 'Bash(*)'`, Cursor passes an execution mode, Codex passes a sandbox
// flag. `vibe-acp` has NO SUCH SURFACE. Its entire command line is:
//
//   usage: vibe-acp [-h] [-v] [--setup]
//
// (verified against vibe-acp 2.22.0 and 2.24.3). There is no model flag, no
// mode flag, no tool/deny flag, no sandbox flag. `buildMistralAcpCliArgs`
// therefore returns an EMPTY argv, and it exists precisely so that fact is
// explicit, single-sourced and bound into the launch seal rather than being an
// undocumented absence someone later "fixes" by inventing flags that do not
// exist.
//
// Containment for this seat is consequently NOT argv-shaped. It is the ACP
// session mode, selected after `session/new` via `session/set_config_option`
// with `configId: 'mode'`. That is the whole safety story, so the mode we pick
// per tier is the security decision this module encodes.
//
// ── THE MODE LADDER ───────────────────────────────────────────────────────
// `session/new` advertises gated and ungated modes. Two are traps:
//
//   ask             Requires approval for tool executions   ← WRITE tier (Vibe 2.24+)
//   default         Same gated mode id on Vibe <=2.23        ← legacy fallback
//   plan           Read-only agent for exploration          ← READ-ONLY tier
//   accept-edits   Auto-approves file edits only            ← NEVER
//   auto-approve   Auto-approves ALL tool executions        ← NEVER
//   chat           Read-only conversational mode            ← never selected
//
// `accept-edits` and `auto-approve` auto-approve inside the agent, which means
// the tool never reaches `session/request_permission` and therefore never
// reaches TaskWraith's host gate. Selecting either would silently delete the
// approval boundary for this seat while every TaskWraith-side control still
// rendered as if it were armed. They are unreachable through
// `mistralSessionModeForSeat`, and `ScheduledOccurrenceSeal` refuses a sealed
// occurrence that claims one.
//
// `ask`/legacy `default` is the write tier BECAUSE it gates: every tool
// execution raises `session/request_permission`, which the host answers.
// `plan` is the read-only tier and is defence-in-depth — the host gate still auto-denies
// mutations underneath it.

import type { MistralPlanId } from './MistralQuotaEstimate'
import { noToolsOverrideClause } from '../providers/NoToolsOverrideClause'

/**
 * The binary. NOT `mistral` and NOT `vibe` — `vibe` is the interactive TUI and
 * will hang a run waiting on a terminal that is not there. The Vibe installer
 * puts both on PATH side by side, which makes the wrong one very easy to pick.
 */
export const MISTRAL_BINARY_NAME = 'vibe-acp'

/**
 * The env var Vibe reads a BYOK key from — and the same var Pi exports for its
 * `mistral` upstream (PiModelPolicy.PI_UPSTREAM_KEY_ENV.mistral).
 *
 * Vibe resolves credentials API-KEY-FIRST: if this is set, the child bills the
 * user's metered API account and the plan subscription is never consulted. No
 * error, no warning — just a different bill. Scrubbing it is what makes a
 * Vibe-capable model use the subscription lane rather than the key-marked BYOK
 * lane. `MistralCredentialLane` owns that model-to-lane decision.
 */
export const MISTRAL_API_KEY_ENV = 'MISTRAL_API_KEY'

/** Vibe also accepts this as a credential source; scrub both or neither. */
export const MISTRAL_TOKEN_ENV = 'MISTRAL_TOKEN'

export const MISTRAL_CREDENTIAL_ENV_VARS = [MISTRAL_API_KEY_ENV, MISTRAL_TOKEN_ENV] as const

export type MistralSessionMode =
  | 'ask'
  | 'default'
  | 'plan'
  | 'accept-edits'
  | 'auto-approve'
  | 'chat'

/** Modes that auto-approve inside the agent, bypassing the host gate entirely. */
export const MISTRAL_UNGATED_SESSION_MODES: readonly MistralSessionMode[] = [
  'accept-edits',
  'auto-approve'
]

export function mistralSessionModeIsGated(mode: MistralSessionMode): boolean {
  return !MISTRAL_UNGATED_SESSION_MODES.includes(mode)
}

/**
 * Read-only vs write tier, from TaskWraith's approval mode.
 *
 * Trimmed before the 'plan' compare for the same reason Grok trims: a
 * stray-whitespace `'plan '` must still read as READ-ONLY rather than falling
 * through to write-capable and silently dropping the posture.
 */
export function mistralWriteCapable(approvalMode: string | null | undefined): boolean {
  return (
    typeof approvalMode === 'string' && approvalMode.trim() !== '' && approvalMode.trim() !== 'plan'
  )
}

/**
 * The ONLY sanctioned way to choose a Vibe session mode. Returns a gated mode
 * for both tiers; the ungated modes are not reachable from here by design.
 */
export function mistralSessionModeForSeat(readOnlySeat: boolean): MistralSessionMode {
  return readOnlySeat ? 'plan' : 'ask'
}

/** Equivalent older Vibe mode ids accepted when the preferred id is absent. */
export function mistralSessionModeFallbacksForSeat(
  readOnlySeat: boolean
): readonly MistralSessionMode[] {
  return readOnlySeat ? [] : ['default']
}

/**
 * The native tool policy document for this seat, hashed into the launch seal in
 * place of the argv deny-rule list every other CLI seat binds. Changing how
 * this seat is contained changes this hash, which is the point.
 */
export const MISTRAL_NATIVE_TOOL_POLICY = {
  kind: 'mistral-acp-session-mode',
  containment: 'acp-session-mode',
  argvContainment: 'none-available',
  readOnlyModeId: 'plan',
  writeModeId: 'ask',
  legacyWriteModeIds: ['default'],
  ungatedModesNeverSelected: [...MISTRAL_UNGATED_SESSION_MODES],
  allToolCallsRaisePermissionRequest: true,
  clientFsCapabilityAdvertised: false,
  // Native shell is no longer refused outright on a write-capable seat whose
  // signed shell posture permits it; it is routed to the host approval gate,
  // where the non-grantable host-destructive wall and the destructive-command
  // ask wall both apply. Recorded here because the occurrence seal digests this
  // document: an unattended run's signed posture has to state which containment
  // it was minted under. Adding these fields changes the digest, so previously
  // minted Mistral occurrence seals no longer verify and their scheduled tasks
  // need re-sealing. That is the intended behaviour of a containment change.
  nativeShell: 'host-approval-gated-when-posture-permits',
  nativeShellRuntimeSandbox: 'none-available',
  nativeShellDenyWall: 'host-destructive+destructive-shell-ask'
} as const

/**
 * The argv for a Vibe ACP launch: EMPTY, always. See the header — `vibe-acp`
 * accepts only -h/-v/--setup, none of which belong in a managed run. Kept as a
 * function so the seal binds an argv template like every other seat and so the
 * emptiness is asserted by a test rather than assumed.
 */
export function buildMistralAcpCliArgs(): string[] {
  return []
}

// ── Models ────────────────────────────────────────────────────────────────
// Sourced from the CLI's own bundled catalogue
// (vibe/core/config/vibe_schema.py DEFAULT_MODELS, v2.25.0) plus the
// GrowthBook-injected extra `glm-5-2` that Vibe's TUI shows as
// "GLM-5.2 (Mistral Hosted)". Vibe exposes each model under an ALIAS in the
// ACP `model` config option while its own config stores the canonical `name`;
// the ACP surface speaks aliases, so aliases are what this seat uses as ids.
//
// Vibe 2.25's DEFAULT_MODELS is only Medium 3.5 + llamacpp `local`. Hosted
// Devstral Small / Devstral 2 were retired from the API (2026-03-31 and
// 2026-07-31) and removed from Vibe's picker; Medium 3.5 is the documented
// successor. Medium 3 (25.05) and Medium 3.1 (25.08) left the API on
// 2026-08-31 and are no longer offered either, for the same reason.
// TaskWraith still offers the live BYOK API chat models below
// because those remain on the Mistral limits page.

/** Flagship. Alias of `mistral-vibe-cli-latest`. Vibe 2.25 default. */
export const MISTRAL_MODEL_MEDIUM = 'mistral-medium-3.5'
/** Retired hosted Devstral Small. Kept only so stale threads remap. */
export const MISTRAL_MODEL_DEVSTRAL_SMALL = 'devstral-small'
/** Retired hosted Devstral 2. Kept only so stale threads remap. */
export const MISTRAL_MODEL_DEVSTRAL_2 = 'devstral-2512'
/**
 * Vibe's other bundled catalogue entry is `local` — a llamacpp backend pointed
 * at 127.0.0.1:8080 (the TUI label is "Devstral (local)"). It is not a Mistral
 * cloud model, needs a llama-server the user runs themselves, and bills
 * nothing. Deliberately NOT offered by this seat: local inference is Ollama's
 * lane in TaskWraith (`devstral-small-2:24b`), and surfacing it here would put
 * a silently-dead model in the picker for every user without a local server.
 */
export const MISTRAL_LOCAL_ALIAS_EXCLUDED = 'local'

/** Hosted Devstral ids Vibe 2.25 no longer accepts. Remap to Medium 3.5. */
export const MISTRAL_SUNSET_HOSTED_DEVSTRAL_IDS = [
  MISTRAL_MODEL_DEVSTRAL_SMALL,
  'devstral-small-latest',
  MISTRAL_MODEL_DEVSTRAL_2
] as const

/**
 * Retired Medium rows. Mistral deprecated Medium 3 (25.05) and Medium 3.1
 * (25.08) on 2026-05-22 and retired both on 2026-08-31, naming Medium 3.5 as
 * the successor (https://docs.mistral.ai/models, read 2026-11-18). Kept only
 * so stale threads remap, the same way the sunset Devstral ids are kept.
 */
export const MISTRAL_SUNSET_MEDIUM_IDS = ['mistral-medium-2505', 'mistral-medium-2508'] as const

export const MISTRAL_SEAT_MODELS = [
  MISTRAL_MODEL_MEDIUM,
  'glm-5-2',
  // Hosted GLM-5.3 on the Vibe subscription (added 2026-09-21), mirroring the
  // `glm-5-2` subscription extra. Distinct from the API-key `zai-glm-5-3`.
  'glm-5-3',
  // Mistral Large 4 ("Le Chonk", 2026-10-06 public preview). API-key lane: the
  // API lists it as `mistral-large-4` (alias `mistral-large-4-0`). Without this
  // entry the id clamps to Medium 3.5 and the turn silently runs a different
  // model. The Vibe PLAN lane for the same model is the separate
  // `mistral-large-4-hosted` row below.
  'mistral-large-4',
  // Mistral Large 4 on the Vibe plan (2026-11-02). A distinct id because the
  // Vibe alias IS `mistral-large-4`; this row resolves to that alias at
  // dispatch and runs on the user's Vibe quota, not on their API key.
  'mistral-large-4-hosted',
  'mistral-large-2512',
  'zai-glm-5-3',
  'zai-glm-5-4',
  'zai-glm-5-2',
  'codestral-2508',
  'mistral-small-2603',
  'labs-leanstral-1-5',
  'mistral-medium-latest',
  // Medium 3 (25.05) and Medium 3.1 (25.08) are NOT offered: Mistral retired
  // both on 2026-08-31. `MISTRAL_SUNSET_MEDIUM_IDS` keeps them remappable.
  'ministral-14b-2512',
  'ministral-8b-2512',
  'ministral-3b-2512'
] as const

/**
 * Default model for a new Mistral seat.
 *
 * Vibe 2.25 made Medium 3.5 the only cloud default (it replaces Devstral 2 in
 * the coding agent). Hosted Devstral Small is retired, so it can no longer be
 * the TaskWraith default either.
 */
export const MISTRAL_DEFAULT_MODEL = MISTRAL_MODEL_MEDIUM

/**
 * Clamp an arbitrary stored model id onto this seat's catalogue.
 *
 * Accepts Vibe's canonical names as well as aliases, because a model id can
 * reach here from a stale thread, an imported chat, or the user's own
 * `~/.vibe/config.toml`. Anything unrecognised — including a Pi-style
 * `mistral/<model>` wire id, which belongs to a DIFFERENT provider seat that
 * merely shares the string 'mistral' — clamps to the default rather than being
 * forwarded to Vibe, which would reject it mid-turn.
 */
export function normalizeMistralModel(model: string | null | undefined): string {
  const raw = typeof model === 'string' ? model.trim() : ''
  if (!raw) return MISTRAL_DEFAULT_MODEL
  // A slash means this is a Pi upstream wire id (`mistral/devstral-2512`), not
  // a seat model. Never forward it; the two identities are distinct providers.
  if (raw.includes('/')) return MISTRAL_DEFAULT_MODEL
  const lowered = raw.toLowerCase()
  if (lowered === MISTRAL_MODEL_MEDIUM || lowered === 'mistral-vibe-cli-latest') {
    return MISTRAL_MODEL_MEDIUM
  }
  if ((MISTRAL_SUNSET_HOSTED_DEVSTRAL_IDS as readonly string[]).includes(lowered)) {
    return MISTRAL_MODEL_MEDIUM
  }
  // Medium 3 and 3.1 left the API on 2026-08-31; a stale thread moves to the
  // documented successor rather than losing the seat's model.
  if ((MISTRAL_SUNSET_MEDIUM_IDS as readonly string[]).includes(lowered)) {
    return MISTRAL_MODEL_MEDIUM
  }
  const match = MISTRAL_SEAT_MODELS.find((m) => m.toLowerCase() === lowered)
  if (match) return match
  return MISTRAL_DEFAULT_MODEL
}

/**
 * The alias Vibe knows a seat model by.
 *
 * TaskWraith's ids and Vibe's aliases are the same string for every model
 * EXCEPT the Vibe-plan row for Large 4: its TaskWraith id is
 * `mistral-large-4-hosted`, because the alias `mistral-large-4` is already
 * taken by the API-key row. The alias is what Vibe's ACP `model` config
 * option matches (`set_config_option` compares the value against
 * `config.models[].alias`), so the ACP selection must speak the alias — while
 * the credential lane keeps speaking the TaskWraith id, which is how the two
 * lanes stay distinct.
 */
export function mistralVibeModelAlias(model: string | null | undefined): string {
  const raw = typeof model === 'string' ? model.trim() : ''
  if (raw.toLowerCase() === 'mistral-large-4-hosted') return 'mistral-large-4'
  return raw || MISTRAL_DEFAULT_MODEL
}

/** Vibe's reasoning ladder, from `vibe/core/config/models.py` ThinkingLevel. */
export type MistralThinkingLevel = 'off' | 'low' | 'medium' | 'high' | 'max'

const MISTRAL_THINKING_LEVELS: readonly MistralThinkingLevel[] = [
  'off',
  'low',
  'medium',
  'high',
  'max'
]

/**
 * Map TaskWraith's reasoning-effort vocabulary onto Vibe's thinking ladder.
 *
 * TaskWraith's ladder carries `xhigh`/`ultra` tiers that Vibe has no equivalent
 * for; they clamp to `max` rather than being passed through, because an
 * unknown value is rejected by `set_config_option` and leaves the session on
 * whatever the model default was — a silent downgrade.
 */
export function normalizeMistralThinkingLevel(
  effort: string | null | undefined
): MistralThinkingLevel | null {
  const raw = typeof effort === 'string' ? effort.trim().toLowerCase() : ''
  if (!raw) return null
  if ((MISTRAL_THINKING_LEVELS as readonly string[]).includes(raw)) {
    return raw as MistralThinkingLevel
  }
  if (raw === 'xhigh' || raw === 'ultra' || raw === 'maximum' || raw === 'ultratask') return 'max'
  if (raw === 'none' || raw === 'minimal') return 'off'
  return null
}

// ── Prompt steers ─────────────────────────────────────────────────────────
// Same purpose as Grok's: a seat whose tool call is refused by the host gate
// can dead-end with no answer. Steering up front keeps the turn productive.
// The host gate remains the safety floor and is unchanged by any of this.

export const MISTRAL_READ_ONLY_PROMPT_PREAMBLE =
  'You are running in READ-ONLY mode (recon / investigation). You CAN read and ' +
  'inspect within your assigned workspace scope. Prefer the listed TaskWraith ' +
  'shell for ls, cat, grep, find, and git log / status / diff; native shell ' +
  'remains subject to the host workspace preflight. ' +
  `${noToolsOverrideClause('read, shell, file, or any other tool')} ` +
  'File writes and edits, and MUTATING shell ' +
  'commands (anything that changes files or git state, installs packages, or has ' +
  'other side effects) are refused by the host — do not attempt them; if the task ' +
  'would need one, describe what you would change instead. If a tool call is ' +
  'refused, do NOT end your turn — summarise what you found from the reads you ' +
  'did and answer the user directly.'

export const MISTRAL_WRITE_MODE_PROMPT_PREAMBLE =
  'When the task requests file changes, use the actually listed TaskWraith ' +
  'replace/apply_patch tools for existing files and write_file for new files. ' +
  'Use the listed TaskWraith run_shell_command for shell work. Current Vibe ' +
  'names include TaskWraith_replace and TaskWraith_run_shell_command; copy the ' +
  'exact name from your current tool list. Native edit/write tools are refused ' +
  'automatically by TaskWraith; they do not open a human approval card. Brokered ' +
  'operations enforce the effective grants and assigned paths, asking only when ' +
  'the policy requires it. ' +
  `${noToolsOverrideClause('shell, file, or any other tool')} ` +
  'A decline you can point to — never one you assume — settles a tool request: do ' +
  'not retry it, reword the same edit, or substitute another tool for the same side ' +
  'effect. Report that blocker and continue with the rest of the permitted work. ' +
  'For a technical tool failure, use an applicable ' +
  'allowed route once if one is available; otherwise report the failure and ' +
  'answer from the evidence already available.'

export const MISTRAL_REFUSAL_ATTRIBUTION_PREAMBLE =
  'TaskWraith decides native ACP permission requests automatically. Vibe may ' +
  'render a host refusal as "User rejected the tool call"; that wording alone ' +
  'does not establish a human decision. A broker refusal ' +
  'can still be an actual human decline: respect its receipt. For host containment, ' +
  'route the original scoped action once through an applicable listed broker tool. ' +
  'Do not route around scope or policy refusals. For an unknown origin, do not ' +
  'attribute it to the user or retry the side effect. Only after you have attempted ' +
  'the route: if it is absent, or the same refusal repeats without new evidence, record ' +
  'the exact blocker, finish the lane, and let the coordinator recover after it settles.'

export function applyMistralPromptPreamble(prompt: string, writeCapable: boolean): string {
  const preamble = writeCapable
    ? MISTRAL_WRITE_MODE_PROMPT_PREAMBLE
    : MISTRAL_READ_ONLY_PROMPT_PREAMBLE
  return `${preamble}\n\n${MISTRAL_REFUSAL_ATTRIBUTION_PREAMBLE}\n\n${prompt}`
}

/**
 * Strip Mistral credential env vars from a child environment.
 *
 * Returns a NEW object; never mutates the input, because the caller's env is
 * usually the shared resolved-env object and deleting from it in place would
 * scrub unrelated concurrent launches.
 */
export function scrubMistralCredentialEnv<T extends Record<string, string | undefined>>(
  env: T
): Record<string, string | undefined> {
  const next: Record<string, string | undefined> = { ...env }
  for (const key of MISTRAL_CREDENTIAL_ENV_VARS) delete next[key]
  return next
}

/** True when no Mistral credential env var survives in the given environment. */
export function mistralCredentialEnvScrubbed(
  env: Readonly<Record<string, string | undefined>>
): boolean {
  return MISTRAL_CREDENTIAL_ENV_VARS.every((key) => {
    const value = env[key]
    return value === undefined || value === ''
  })
}

/**
 * Plan tiers the seat knows how to meter. `unknown` is a first-class value, not
 * an error state: Vibe never reports which plan signed in, so an un-configured
 * seat legitimately sits here. See MistralQuotaEstimate.
 */
export function normalizeMistralPlanId(value: string | null | undefined): MistralPlanId {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (raw === 'free' || raw === 'pro' || raw === 'team') return raw
  return 'unknown'
}
