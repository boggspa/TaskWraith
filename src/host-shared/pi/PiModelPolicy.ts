/**
 * MOVED from src/main/pi/PiModelPolicy.ts (229 lines) — this is now the single
 * definition, shared by the pure-Node Host and Electron main.
 *
 * src/main/pi/PiModelPolicy.ts is a re-export shim, so its public API is byte-identical
 * and src/main/index.ts needs no change. Node-pure: node: builtins and
 * src/shared/** only.
 */
/**
 * The Pi seat's provider-circumvention wall.
 *
 * House policy: TaskWraith hosts first-party provider seats only. The Pi
 * seat exists to reach models TaskWraith does NOT already host (DeepSeek,
 * GLM, Qwen, MiniMax, Mistral, open-weights serving) — never as a second
 * door to Claude/GPT/Gemini/Grok/Kimi, whose first-party seats carry the
 * subscription terms. Pi itself happily talks to Anthropic/OpenAI/Google/
 * xAI/OpenRouter, so the wall must live on OUR side and fail closed.
 *
 * The user-approved OpenRouter exception is a small curated set of models
 * TaskWraith does not offer through another seat; admitting its whole upstream
 * catalogue would reintroduce duplicate model pickers. The exception is
 * therefore enforced as an exact model-id allowlist, not a broad upstream
 * pass-through. Retired models remain in historical metadata, but the
 * lifecycle gate refuses them before Pi can start a new run:
 *
 *  1. Upstream allowlist — only the upstreams below may be configured,
 *     surfaced, or passed to `--provider`.
 *  2. Model deny-patterns — allowed upstreams can still resell hosted
 *     models (qwen-token-plan carries kimi-k2.x); those are refused by id.
 *  3. Env firewall — the spawned child env carries ONLY the allowlisted
 *     upstreams' key variables. A parent-process ANTHROPIC_API_KEY etc.
 *     must never leak in, or pi would silently unlock hosted models.
 *
 * Widening any of these lists is a policy decision, not a code cleanup.
 */

import { isPiModelRetired, piModelRetiresAt } from '../../shared/piModelLifecycle'

export type PiUpstreamId =
  | 'deepseek'
  | 'zai'
  | 'qwen-token-plan'
  | 'minimax'
  | 'xiaomi-token-plan-cn'
  | 'xiaomi-token-plan-sgp'
  | 'xiaomi-token-plan-ams'
  | 'mistral'
  | 'groq'
  | 'cerebras'
  | 'openrouter'

export const PI_ALLOWED_UPSTREAMS: readonly PiUpstreamId[] = [
  'deepseek',
  'zai',
  'qwen-token-plan',
  'minimax',
  'xiaomi-token-plan-cn',
  'xiaomi-token-plan-sgp',
  'xiaomi-token-plan-ams',
  'mistral',
  'groq',
  'cerebras',
  'openrouter'
]

/** Upstream → the env var pi reads its API key from the upstream provider docs. */
export const PI_UPSTREAM_KEY_ENV: Readonly<Record<PiUpstreamId, string>> = {
  deepseek: 'DEEPSEEK_API_KEY',
  zai: 'ZAI_API_KEY',
  'qwen-token-plan': 'QWEN_TOKEN_PLAN_API_KEY',
  minimax: 'MINIMAX_API_KEY',
  'xiaomi-token-plan-cn': 'XIAOMI_TOKEN_PLAN_CN_API_KEY',
  'xiaomi-token-plan-sgp': 'XIAOMI_TOKEN_PLAN_SGP_API_KEY',
  'xiaomi-token-plan-ams': 'XIAOMI_TOKEN_PLAN_AMS_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  groq: 'GROQ_API_KEY',
  cerebras: 'CEREBRAS_API_KEY',
  openrouter: 'OPENROUTER_API_KEY'
}

export const PI_UPSTREAM_LABELS: Readonly<Record<PiUpstreamId, string>> = {
  deepseek: 'DeepSeek',
  zai: 'Z.ai (GLM)',
  'qwen-token-plan': 'Qwen Token Plan',
  minimax: 'MiniMax',
  'xiaomi-token-plan-cn': 'Xiaomi MiMo (China)',
  'xiaomi-token-plan-sgp': 'Xiaomi MiMo (Singapore)',
  'xiaomi-token-plan-ams': 'Xiaomi MiMo (Amsterdam)',
  mistral: 'Mistral',
  groq: 'Groq',
  cerebras: 'Cerebras',
  openrouter: 'OpenRouter'
}

/**
 * The three Xiaomi token-plan upstreams are one USER-FACING card with a region
 * picker (Settings → Providers → Pi): the picker decides which regional
 * upstream id the stored key is filed under, and saving a key to one region
 * clears the other two so exactly one regional catalog is ever visible in the
 * pickers. All three regions serve identical MiMo catalogs via pi's own
 * bundled data; only baseUrl and the credential env var differ.
 */
export const XIAOMI_TOKEN_PLAN_UPSTREAMS: readonly PiUpstreamId[] = [
  'xiaomi-token-plan-cn',
  'xiaomi-token-plan-sgp',
  'xiaomi-token-plan-ams'
]

/**
 * OpenRouter is intentionally a narrow exception. Keep this exact list
 * narrow: every additional id would become another duplicate cross-provider
 * route in Pi's picker.
 */
export const PI_OPENROUTER_ALLOWED_MODEL_IDS = [
  // OpenRouter's Z.ai namespace is `z-ai`, hyphenated. There is no `zai`
  // namespace at all, so the unhyphenated form 404s at dispatch.
  'z-ai/glm-5.2',
  'poolside/laguna-s-2.1',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'cohere/north-mini-code:free',
  'minimax/minimax-m3:free',
  'thinkingmachines/inkling:free',
  'thinkingmachines/inkling-small:free',
  // Catalogued 2026-08-28/2026-08-31 but never admitted here, so every run on
  // them was refused by this wall while the pickers still offered the row.
  'inception/mercury-2.5-preview',
  'tencent/hy4-preview',
  // Released 2026-09-08. Mercury 2.5 is the GA of the preview two rows up;
  // both stay admitted so a seat pinned to the preview id keeps working.
  'inception/mercury-2.5',
  'nex-agi/nex-n2.5-mini:free',
  'nex-agi/nex-n2.5-pro:free',
  // Released 2026-09-11. Sakana's Fugu family is a learned multi-agent
  // orchestrator rather than a single model; both routes are first-party
  // Sakana-hosted, so OpenRouter forwards to one provider with no routing.
  'sakana/fugu-max',
  'sakana/fugu-ultra-v2',
  // Released 2026-09-16. A stealth preview: OpenRouter forwards to a single
  // anonymous provider and is not its developer or owner, so there is no
  // first-party seat this route could duplicate.
  'stealth/union-alpha',
  // Released 2026-09-17. Unbiased hosts Pareto itself — OpenRouter forwards
  // to the one provider — and TypeSafe's Jev 1.13 is a structured decision
  // model with no first-party seat in the app either. Jev is "coming soon"
  // on OpenRouter: admitted now so the row is ready at launch, knowing the
  // route 404s until then.
  'unbiased/pareto',
  'typesafe/jev-1.13',
  // Released 2026-09-23. The next stealth preview after Union Alpha: the same
  // single anonymous provider behind OpenRouter, which is not its developer or
  // owner, so there is no first-party seat this route could duplicate.
  'stealth/space-bunny-alpha',
  // Released 2026-10-01/02. Pareto 26.10 Preview is Unbiased's own preview of
  // the next Pareto, forwarded to that one provider like the stable route.
  // inclusionAI's Ling 3.1 Flash and Apodex 1.1 Mini are free routes served by
  // a single host (Novita); neither lab has a first-party seat in the app.
  'unbiased/pareto-26.10-preview',
  'inclusionai/ling-3.1-flash',
  'apodex/apodex-1.1-mini:free',
  // Released 2026-12-04. The next stealth preview after Space Bunny Alpha:
  // the same single anonymous provider behind OpenRouter, which is not its
  // developer or owner, so there is no first-party seat this route could
  // duplicate.
  'stealth/tinsel-alpha'
] as const

/**
 * Model-id deny patterns within otherwise-allowed upstreams. qwen-token-plan
 * resells Moonshot's kimi-k2.x — TaskWraith hosts Kimi first-party, so those
 * ids are exactly the "adjacent same-model seat" the policy forbids.
 */
const PI_DENIED_MODEL_PATTERNS: readonly RegExp[] = [/^kimi/i]

export function isPiUpstreamAllowed(upstream: string): upstream is PiUpstreamId {
  return (PI_ALLOWED_UPSTREAMS as readonly string[]).includes(upstream)
}

export interface PiModelPolicyVerdict {
  allowed: boolean
  reason?: string
}

/** Fail-closed gate consulted before any `--provider`/`--model` reaches pi. */
export function piModelPolicyVerdict(
  upstream: string,
  modelId: string,
  now: Date = new Date()
): PiModelPolicyVerdict {
  if (!isPiUpstreamAllowed(upstream)) {
    return {
      allowed: false,
      reason: `Pi upstream '${upstream}' is not in TaskWraith's allowlist (first-party seats cover the hosted providers).`
    }
  }
  const trimmed = modelId.trim()
  if (!trimmed) {
    return { allowed: false, reason: 'Pi model id is empty.' }
  }
  const wireModelId = `${upstream}/${trimmed}`
  if (isPiModelRetired(wireModelId, now)) {
    const retiredAt = piModelRetiresAt(wireModelId)
    return {
      allowed: false,
      reason: `${PI_UPSTREAM_LABELS[upstream]} model '${trimmed}' was retired on ${retiredAt}. Choose an active model before starting another run.`
    }
  }
  if (
    upstream === 'openrouter' &&
    !(PI_OPENROUTER_ALLOWED_MODEL_IDS as readonly string[]).includes(trimmed)
  ) {
    return {
      allowed: false,
      reason: `Pi's OpenRouter lane is limited to specific models (GLM 5.2, Laguna S 2.1, Nemotron 3 Ultra, North Mini Code, MiniMax M3, Inkling, Inkling Small, Mercury 2.5, Hy4 Preview, the Nex-N2.5 pair, and the Sakana Fugu pair).`
    }
  }
  for (const pattern of PI_DENIED_MODEL_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        reason: `Pi model '${trimmed}' is a resold copy of a model TaskWraith hosts first-party.`
      }
    }
  }
  return { allowed: true }
}

export function assertPiModelAllowed(upstream: string, modelId: string): void {
  const verdict = piModelPolicyVerdict(upstream, modelId)
  if (!verdict.allowed) {
    throw new Error(verdict.reason ?? 'Pi model refused by policy.')
  }
}

/**
 * The env firewall: given the base child env and the configured upstream
 * keys, return an env containing NO provider key variables except the
 * allowlisted upstreams that are actually configured. Every other known
 * pi credential variable (hosted providers, aggregators, cloud gateways)
 * is stripped even if present in the parent environment.
 */
const PI_FOREIGN_CREDENTIAL_ENV_VARS: readonly string[] = [
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'XAI_API_KEY',
  'RADIUS_API_KEY',
  'KIMI_API_KEY',
  'NVIDIA_API_KEY',
  'ANT_LING_API_KEY',
  'OPENCODE_API_KEY',
  'XIAOMI_API_KEY',
  'XIAOMI_TOKEN_PLAN_CN_API_KEY',
  'XIAOMI_TOKEN_PLAN_AMS_API_KEY',
  'XIAOMI_TOKEN_PLAN_SGP_API_KEY',
  'QWEN_TOKEN_PLAN_CN_API_KEY',
  'MINIMAX_CN_API_KEY',
  'ZAI_CODING_CN_API_KEY',
  'HF_TOKEN',
  'FIREWORKS_API_KEY',
  'TOGETHER_API_KEY',
  'AZURE_OPENAI_API_KEY',
  'AWS_BEARER_TOKEN_BEDROCK',
  'CLOUDFLARE_API_KEY',
  'AI_GATEWAY_API_KEY'
]

export function buildPiCredentialEnv(
  baseEnv: Readonly<Record<string, string | undefined>>,
  configuredKeys: Readonly<Partial<Record<PiUpstreamId, string>>>
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...baseEnv }
  for (const name of PI_FOREIGN_CREDENTIAL_ENV_VARS) {
    delete env[name]
  }
  // Allowlisted upstream vars are also reset first so a parent-shell value
  // can never widen the configured set.
  for (const upstream of PI_ALLOWED_UPSTREAMS) {
    delete env[PI_UPSTREAM_KEY_ENV[upstream]]
  }
  for (const upstream of PI_ALLOWED_UPSTREAMS) {
    const key = configuredKeys[upstream]
    if (typeof key === 'string' && key.trim()) {
      env[PI_UPSTREAM_KEY_ENV[upstream]] = key.trim()
    }
  }
  return env
}
