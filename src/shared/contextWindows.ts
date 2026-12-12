// NOTE: the iOS companion hand-mirrors these two tables in
// ios/TaskWraithKit/Sources/TaskWraithKit/ContextWindows.swift (the phone has no
// TS->Swift codegen). When you add or change a model/provider window here, update
// that Swift file too, or the composer context donut on iOS will drift.

import {
  MISTRAL_DEEPSEEK_CONTEXT_WINDOW,
  MISTRAL_DEEPSEEK_MODEL_ID,
  MISTRAL_DEEPSEEK_VIBE_MODEL_ID
} from './mistralModels'

export type ContextWindowProviderId =
  | 'gemini'
  | 'codex'
  | 'claude'
  | 'kimi'
  | 'grok'
  | 'cursor'
  | 'ollama'
  | 'antigravity'
  | 'pi'
  | 'mistral'
  | 'muse'
  | 'devin'

const CONTEXT_WINDOWS_BY_MODEL: Record<string, number> = {
  // Gemini
  pro: 1_048_576,
  flash: 1_048_576,
  'flash-lite': 200_000,
  auto: 1_048_576,
  'cli-default': 1_048_576,
  // Gemini wire model ids (antigravity gemini-api lane resolves aliases to
  // these; runs may report either the bare wire id or the catalog-prefixed
  // `gemini-api:` form, so both spellings are registered).
  // Argon shares this window across input, thinking, and output.
  'gemini-4-argon': 1_048_576,
  'gemini-api:gemini-4-argon': 1_048_576,
  'gemini-api:gemini-4-neon': 1_048_576,
  'gemini-api:gemini-4-carbon': 1_048_576,
  'gemini-api:gemini-4-hydrogen': 1_048_576,
  // Google documents a smaller Neon window in Antigravity than in the Gemini API.
  'gemini-4-neon-high': 524_288,
  'gemini-4-neon-medium': 524_288,
  'gemini-4-neon-low': 524_288,
  'gemini-4-neon-xhigh': 524_288,
  'antigravity-acp:gemini-4-neon-high': 524_288,
  'antigravity-acp:gemini-4-neon-medium': 524_288,
  'antigravity-acp:gemini-4-neon-low': 524_288,
  'antigravity-acp:gemini-4-neon-xhigh': 524_288,
  'gemini-4-argon-high': 1_048_576,
  'gemini-4-argon-medium': 1_048_576,
  'gemini-4-argon-low': 1_048_576,
  'antigravity-acp:gemini-4-argon-high': 1_048_576,
  'antigravity-acp:gemini-4-argon-medium': 1_048_576,
  'antigravity-acp:gemini-4-argon-low': 1_048_576,
  'gemini-2.5-pro': 1_048_576,
  'gemini-2.5-flash': 1_048_576,
  'gemini-2.5-flash-lite': 1_048_576,
  'gemini-2.0-flash': 1_048_576,
  'gemini-api:gemini-2.5-pro': 1_048_576,
  'gemini-api:gemini-2.5-flash': 1_048_576,
  'gemini-api:gemini-2.5-flash-lite': 1_048_576,
  'gemini-api:gemini-2.0-flash': 1_048_576,
  // Pi seat wire ids (`<upstream>/<model>`, pi 0.84.2 bundled catalog).
  'deepseek/deepseek-v4-pro': 1_000_000,
  'deepseek/deepseek-v4-flash': 1_000_000,
  'zai/glm-5.2': 1_000_000,
  'zai/glm-5.1': 200_000,
  'zai/glm-4.7': 204_800,
  'qwen-token-plan/qwen3.7-max': 1_000_000,
  'qwen-token-plan/qwen3.7-plus': 1_000_000,
  'qwen-token-plan/qwen3.8-max': 1_000_000,
  'qwen-token-plan/qwen4-max': 1_000_000,
  // Historical persisted id; dispatch canonicalizes it to the GA row above.
  'qwen-token-plan/qwen3.8-max-preview': 1_000_000,
  'minimax/MiniMax-M4': 1_000_000,
  'minimax/MiniMax-M3': 1_000_000,
  'minimax/MiniMax-M2.7': 204_800,
  'minimax/MiniMax-M2.7-highspeed': 204_800,
  // Xiaomi token plan — three regional deployments of the same catalog.
  'xiaomi-token-plan-cn/mimo-v2-pro': 1_048_576,
  'xiaomi-token-plan-cn/mimo-v2.5': 1_048_576,
  'xiaomi-token-plan-cn/mimo-v2.5-pro': 1_048_576,
  'xiaomi-token-plan-cn/mimo-v2.6-pro': 1_048_576,
  'xiaomi-token-plan-cn/mimo-v2.6-flash': 1_048_576,
  'xiaomi-token-plan-sgp/mimo-v2-pro': 1_048_576,
  'xiaomi-token-plan-sgp/mimo-v2.5': 1_048_576,
  'xiaomi-token-plan-sgp/mimo-v2.5-pro': 1_048_576,
  'xiaomi-token-plan-sgp/mimo-v2.6-pro': 1_048_576,
  'xiaomi-token-plan-sgp/mimo-v2.6-flash': 1_048_576,
  'xiaomi-token-plan-ams/mimo-v2-pro': 1_048_576,
  'xiaomi-token-plan-ams/mimo-v2.5': 1_048_576,
  'xiaomi-token-plan-ams/mimo-v2.5-pro': 1_048_576,
  'xiaomi-token-plan-ams/mimo-v2.6-pro': 1_048_576,
  'xiaomi-token-plan-ams/mimo-v2.6-flash': 1_048_576,
  'mistral/zai-glm-5-2': 1_000_000,
  'mistral/mistral-medium-3.5': 262_144,
  'mistral/mistral-medium-latest': 262_144,
  'mistral/mistral-small-2603': 256_000,
  'mistral/mistral-large-2512': 262_144,
  'mistral/devstral-2512': 262_144,
  'mistral/codestral-2508': 131_072,
  'mistral/labs-leanstral-1-5': 262_144,
  'mistral/mistral-medium-2508': 262_144,
  'mistral/mistral-medium-2505': 131_072,
  'mistral/ministral-14b-2512': 262_144,
  'mistral/ministral-8b-2512': 262_144,
  'mistral/ministral-3b-2512': 262_144,
  // Mistral seat (ProviderId 'mistral', the Vibe CLI over ACP) — NOT the Pi
  // BYOK upstream rows directly above. Bare (no-slash) ids, so they can't
  // collide with the `mistral/<model>` Pi wire ids. The CLI's display model
  // (`mistral-medium-3.5`) and its raw wire id (`mistral-vibe-cli-latest`)
  // both need a row since either spelling may show up on a run.
  'mistral-medium-3.5': 262_144,
  'mistral-vibe-cli-latest': 262_144,
  'devstral-small': 262_144,
  'devstral-small-latest': 262_144,
  // Mistral Large 4 (2026-10-06): the 524,288 api.mistral.ai/v1/models reports,
  // not the 1M the model card quotes for the open weights.
  'mistral-large-4': 524_288,
  // Vibe uses a 1M window unless the user's config declares an override.
  'mistral-large-4-hosted': 1_048_576,
  [MISTRAL_DEEPSEEK_MODEL_ID]: MISTRAL_DEEPSEEK_CONTEXT_WINDOW,
  [MISTRAL_DEEPSEEK_VIBE_MODEL_ID]: MISTRAL_DEEPSEEK_CONTEXT_WINDOW,
  'mistral-large-2512': 262_144,
  'zai-glm-5-2': 1_000_000,
  'glm-5-2': 1_000_000,
  // Inherited from the 5.2 deployment, not independently verified. NOTE the
  // `zai-` prefix is load-bearing: this table is keyed by BARE model id and is
  // consulted for every provider, so a plain `glm-5-3` row here would also
  // capture Devin's own GLM-5.3 (devinModelCatalog uses that exact id) and
  // silently widen it from the 262K devin fallback to 1M.
  'zai-glm-5-3': 1_000_000,
  'zai-glm-5-4': 1_000_000,
  // Bare `glm-5-3` is the Vibe-subscription GLM-5.3 (added 2026-09-21), mirroring
  // the `glm-5-2` subscription extra. Window carried forward from 5.2. NOTE:
  // Devin owns the same bare id — PROVIDER_MODEL_CONTEXT_WINDOW_OVERRIDES keeps
  // Devin's row at its 262K fallback so this entry cannot widen it.
  'glm-5-3': 1_000_000,
  'codestral-2508': 131_072,
  'mistral-small-2603': 256_000,
  'devstral-2512': 262_144,
  'labs-leanstral-1-5': 262_144,
  'mistral-medium-latest': 262_144,
  'mistral-medium-2508': 262_144,
  'mistral-medium-2505': 131_072,
  'ministral-14b-2512': 262_144,
  'ministral-8b-2512': 262_144,
  'ministral-3b-2512': 262_144,
  // Devin's CLI publishes `max_context_tokens` for exactly two of its models
  // (3000.14.30821, 2026-12-05); both ids are Devin-exclusive, so a global row
  // cannot widen another seat's meter. SWE-1.6 Slow is the seat DEFAULT, so
  // its true 200K window corrects a meter that previously read the 262K
  // Devin fallback and overstated capacity by about a third. The CLI reports
  // only the Medium variant of SWE-2 Flash, so no sibling carries the figure.
  'swe-1-6-slow': 200_000,
  'swe-2-flash-medium': 262_144,
  // Wonder windows from the Muse Code provider catalogue, verified 2026-10-13.
  'muse-wonder-1.0': 1_007_997,
  'muse-wonder-full-1.0': 1_007_997,
  'muse-ember-1.0': 1_007_997,
  // Existing Spark models retain their conservative opaque-seat fallback.
  'muse-spark-1.3': 200_000,
  'muse-spark-1.3-contributor': 200_000,
  'muse-spark-1.2': 200_000,
  'muse-spark-1.2-contributor': 200_000,
  'groq/openai/gpt-oss-120b': 131_072,
  'groq/qwen/qwen3-32b': 131_072,
  'cerebras/zai-glm-4.7': 131_072,
  'cerebras/gpt-oss-120b': 131_072,
  'cerebras/qwen-3.8-27b': 131_072,
  'openrouter/stealth/ox-alpha': 1_048_576,
  'openrouter/z-ai/glm-5.2': 256_000,
  // Historical persisted id; dispatch canonicalizes it to the row above.
  'openrouter/zai/glm-5.2': 256_000,
  'openrouter/poolside/laguna-s-2.1': 256_000,
  'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free': 1_000_000,
  'openrouter/cohere/north-mini-code:free': 256_000,
  'openrouter/sakana/fugu-max': 1_000_000,
  'openrouter/sakana/fugu-ultra-v2': 1_000_000,
  'openrouter/minimax/minimax-m3:free': 1_048_576,
  'openrouter/thinkingmachines/inkling:free': 1_048_576,
  'openrouter/thinkingmachines/inkling-small:free': 1_048_576,
  'openrouter/tencent/hy4-preview': 1_048_576,
  'openrouter/inception/mercury-2.5-preview': 260_000,
  'openrouter/inception/mercury-2.5': 260_000,
  'openrouter/nex-agi/nex-n2.5-mini:free': 262_144,
  'openrouter/nex-agi/nex-n2.5-pro:free': 262_144,
  'openrouter/stealth/union-alpha': 262_144,
  'openrouter/unbiased/pareto': 262_144,
  'openrouter/typesafe/jev-1.13': 32_000,
  'openrouter/stealth/space-bunny-alpha': 1_000_000,
  'openrouter/unbiased/pareto-26.10-preview': 1_048_576,
  'openrouter/inclusionai/ling-3.1-flash': 262_144,
  'openrouter/apodex/apodex-1.1-mini:free': 262_144,
  // Tinsel Alpha (stealth preview, released 2026-12-04): the Models API
  // reports context_length 1,048,576 (the model page rounds it to 1.05M).
  'openrouter/stealth/tinsel-alpha': 1_048_576,
  // Codex
  'gpt-6-astra': 1_050_000,
  // GPT-6 Sol and Luna (2026-09-22): 1,050,000 raw API window on both official
  // model pages (developers.openai.com/api/docs/models/gpt-6-sol, -luna).
  'gpt-6-sol': 1_050_000,
  // GPT-6.1 Sol (2026-09-29): 1,050,000 on its official model page.
  'gpt-6.1-sol': 1_050_000,
  // GPT-6.2 Astra and Sol (2026-11-17): 1,050,000 on both official model pages.
  'gpt-6.2-astra': 1_050_000,
  'gpt-6.2-sol': 1_050_000,
  'gpt-6.3-astra': 1_050_000,
  // GPT-6.1 Terra (2026-10-27): 1,050,000 on its official model page.
  'gpt-6.1-terra': 1_050_000,
  'gpt-6-luna': 1_050_000,
  // GPT-5.6 trio (GA 2026-07-09): official raw API window is 1,050,000 on all
  // three (developers.openai.com; TaskWraith's context-config override raises
  // the CLI working window to match — see CODEX_MODEL_CONTEXT_CONFIGS).
  'gpt-5.6-sol': 1_050_000,
  'gpt-5.6-terra': 1_050_000,
  'gpt-5.6-luna': 1_050_000,
  'gpt-5.5': 1_050_000,
  'gpt-5.4': 1_050_000,
  'gpt-5.4-mini': 400_000,
  'gpt-5.3-codex': 400_000,
  'gpt-5.3-codex-spark': 200_000,
  'gpt-5.2': 400_000,
  // Claude
  'claude-fable-5-2': 1_000_000,
  'claude-fable-5-1': 1_000_000,
  'claude-fable-5': 1_000_000,
  'claude-fable-5-1m': 1_000_000,
  'claude-mythos-5': 1_000_000,
  'claude-opus-5-5': 1_000_000,
  'claude-opus-5': 1_000_000,
  'claude-opus-4-8': 200_000,
  'claude-opus-4-8-1m': 1_000_000,
  'claude-opus-4-7': 200_000,
  'claude-opus-4-7-1m': 1_000_000,
  'claude-sonnet-5-5': 1_000_000,
  'claude-sonnet-5': 1_000_000,
  'claude-sonnet-4-6': 200_000,
  'claude-haiku-5-5': 1_000_000,
  'claude-haiku-4-5': 200_000,
  'claude-opus-4-6': 200_000,
  default: 200_000,
  sonnet: 200_000,
  opus: 200_000,
  haiku: 200_000,
  // Kimi
  // K3.1 Pro (2026-10-27): 1,048,576 on platform.kimi.ai and in Kimi Code's
  // managed `kimi-code/k3.1-pro` table. The two retired K3 rows stay so
  // historical transcripts keep their meters.
  'kimi-k3.1-pro': 1_048_576,
  'kimi-k3': 1_048_576,
  'kimi-k3-256k': 262_144,
  // K2.8 Preview took the standard `kimi-for-coding` route to 1M on every
  // membership tier (Kimi Code config.toml, verified 2026-09-11); Highspeed
  // stayed on K2.7 at 256K.
  'kimi-k2.8-preview': 1_048_576,
  'kimi-k2.7-code-highspeed': 262_144,
  'kimi-k2.7-code': 262_144,
  'kimi-k2.6': 262_144,
  // Grok
  'grok-composer-2.5-fast': 200_000,
  'grok-4.5': 500_000,
  'grok-4.5-latest': 500_000,
  'grok-4.6': 500_000,
  // Grok 4.7 / 4.7 Fast (added 2026-09-21): window carried forward from 4.6, re-verify against xAI docs.
  'grok-4.7': 500_000,
  'grok-4.7-fast': 500_000,
  'grok-build-latest': 500_000,
  'grok-build': 500_000,
  'grok-build-0.1': 500_000,
  'grok-4.3': 1_000_000,
  // Cursor
  'composer-2.5': 200_000,
  'composer-2.5-fast': 200_000,
  'cursor-grok-4.5': 500_000,
  'grok-4.5-medium': 500_000,
  'grok-4.5-fast-medium': 500_000,
  'grok-4.5-high': 500_000,
  'grok-4.5-fast-high': 500_000,
  'grok-4.5-xhigh': 500_000,
  'grok-4.5-fast-xhigh': 500_000,
  'cursor-grok-4.6-low': 256_000,
  'cursor-grok-4.6-low-fast': 256_000,
  'cursor-grok-4.6-medium': 256_000,
  'cursor-grok-4.6-medium-fast': 256_000,
  'cursor-grok-4.6-high': 256_000,
  'cursor-grok-4.6-high-fast': 256_000,
  'cursor-grok-4.6-xhigh': 256_000,
  'cursor-grok-4.6-xhigh-fast': 256_000,
  // Ollama local defaults. qwen3:4b advertises a large context in Ollama
  // metadata, but use a conservative UI fallback when no live limit is known.
  'qwen3:4b-instruct': 262_144,
  'qwen3.5:2b': 262_144,
  'qwen3.5:4b': 262_144,
  'qwen3.5:9b': 262_144,
  'qwen3.6:35b': 262_144,
  'qwen3.6:35b-a3b': 262_144,
  // Official Ollama model config (`max_position_embeddings`), verified 2026-08-14.
  'qwen3.8:27b-mlx': 262_144,
  'qwen3.8-flash-next:125b-mlx': 262_144,
  'gemma3:4b': 131_072,
  'gemma4:12b': 262_144,
  'gemma4:12b-it-qat': 262_144,
  'gemma4:12b-it-q4_k_m': 262_144,
  'gemma4:12b-it-q8_0': 262_144,
  'gemma4:12b-it-bf16': 262_144,
  'gemma4:31b-mlx': 262_144,
  ornith: 262_144,
  'ornith:latest': 262_144,
  'ornith:9b': 262_144,
  'ornith:35b': 262_144,
  'ornith-1.5:9b': 262_144,
  'ornith-1.5:35b': 262_144,
  'laguna-xs-2.1:q8_0': 262_144,
  'gpt-oss': 131_072,
  'gpt-oss:20b': 131_072,
  'gpt-oss:latest': 131_072,
  'openai/gpt-oss-20b': 131_072,
  // 128_000, not 131_072: the daemon reports a round 128k rather than 128Ki for
  // this one. Verified against `/api/show` — it was the ONLY drifted entry when
  // all twelve installed tags were compared on 2026-07-30. Desktop now prefers a
  // live daemon reading over this table, but iOS mirrors it with no daemon to
  // probe, so the number here is load-bearing there.
  'lfm2.5': 128_000,
  'lfm2.5:8b': 128_000,
  'lfm2.5:latest': 128_000,
  // Ollama stretches the 32,768-token base model to a round 128,000-token
  // runtime window (shown as 125K in its registry card).
  'lfm2.5-thinking:1.2b': 128_000,
  'minicpm-v4.5:8b': 40_960,
  'granite4:3b': 131_072,
  'granite4.1:3b': 131_072,
  'granite4.1:30b': 131_072,
  'granite4.2': 131_072,
  'granite4.2:latest': 131_072,
  'granite4.2:3b': 131_072,
  'granite4.2:8b': 131_072,
  'granite4.2:30b': 131_072,
  // 2026-10 decision models. 262,144 is the architecture window on each
  // Ollama library page ("256K"); the tags ship a far smaller default num_ctx
  // (2,050 to 16,384), which TaskWraith overrides per run.
  'tev1:0.8b': 262_144,
  tev1: 262_144,
  'tev1:latest': 262_144,
  'tev1:4b': 262_144,
  nimble: 262_144,
  'nimble:latest': 262_144,
  'nimble:9b': 262_144,
  'clef-flash': 262_144,
  'clef-flash:latest': 262_144,
  'clef-flash:9b': 262_144,
  clef: 262_144,
  'clef:latest': 262_144,
  'clef:27b': 262_144,
  'nemotron-3-nano:4b': 262_144,
  'nemotron3:33b': 131_072,
  // Official Ollama MLX config (`max_position_embeddings`), verified 2026-08-11.
  'nemotron-3.5-lightning:30b-mlx': 262_144,
  // Both read off the live daemon's `/api/show` `mistral3.context_length`
  // (2026-07-30) rather than assumed from the upstream Mistral API — Devstral
  // Small 2 carries a 384k window locally, 3x what the API tier documents.
  'devstral-small-2:24b': 393_216,
  'mistral-medium-3.5:latest': 262_144,
  'mistral-medium-3.5:128b': 262_144,
  'ministral-3:3b': 262_144,
  'ministral-3:14b': 262_144,
  // Official Ollama MLX config (`max_position_embeddings`), verified 2026-08-11.
  'muse-glimmer:30b-mlx': 131_072,
  // Exact GGUF metadata (`*.context_length`) from the Ollama registry / local
  // daemon on 2026-08-02. GLM/North's catalogue pages round these to 198K/488K.
  'llama3.1:8b': 131_072,
  'deepseek-r1:1.5b': 131_072,
  'deepseek-r1:8b': 131_072,
  'rnj-1': 32_768,
  'rnj-1:latest': 32_768,
  'rnj-1:8b': 32_768,
  'glm-4.7-flash:q4_K_M': 202_752,
  'north-mini-code-1.0:q4_K_M': 500_000,
  'llama3.2:3b': 131_072
}

// Provider-specific windows live outside the hand-mirrored global table because
// the same semantic Grok id has a smaller hosted window through Cursor.
const PROVIDER_MODEL_CONTEXT_WINDOW_OVERRIDES: Readonly<
  Partial<Record<ContextWindowProviderId, Readonly<Record<string, number>>>>
> = {
  grok: {
    'grok-4.6': 500_000,
    'grok-4.7': 500_000,
    'grok-4.7-fast': 500_000
  },
  devin: {
    // Bare `glm-5-3` is shared with Mistral's Vibe-subscription row (global 1M
    // above); Devin publishes no per-model window, so keep its fallback.
    'glm-5-3': 262_144
  },
  cursor: {
    'grok-4.6': 256_000,
    'cursor-grok-4.6-low': 256_000,
    'cursor-grok-4.6-low-fast': 256_000,
    'cursor-grok-4.6-medium': 256_000,
    'cursor-grok-4.6-medium-fast': 256_000,
    'cursor-grok-4.6-high': 256_000,
    'cursor-grok-4.6-high-fast': 256_000,
    'cursor-grok-4.6-xhigh': 256_000,
    'cursor-grok-4.6-xhigh-fast': 256_000
  }
}

const PROVIDER_FALLBACK_WINDOW: Record<ContextWindowProviderId, number> = {
  gemini: 1_048_576,
  codex: 1_050_000,
  claude: 200_000,
  kimi: 262_144,
  grok: 500_000,
  cursor: 200_000,
  // Ollama - local models vary by tag, so keep the fallback conservative.
  ollama: 262_144,
  // Antigravity's gemini-api lane runs Gemini wire models (1M family window).
  // Pre-fix this fell through to the generic 200k floor, so the meter showed a
  // ~5x-inflated percent for antigravity chats.
  antigravity: 1_048_576,
  // Pi's default model (DeepSeek V4) carries a 1M window; per-model entries
  // below cover the smaller GLM/Mistral/Groq rows so this floor rarely fires.
  pi: 1_000_000,
  // Mistral Vibe CLI seat — both its models sit at 262_144; see the
  // `mistral-medium-3.5` / `devstral-small` rows above.
  mistral: 262_144,
  // Muse opaque CLI seat — conservative fallback until a measured window lands.
  muse: 200_000,
  // Devin publishes no per-model window; conservative fallback, parity with mistral.
  devin: 262_144
}

const CONTEXT_WINDOW_PROVIDER_IDS: ReadonlySet<string> = new Set(
  Object.keys(PROVIDER_FALLBACK_WINDOW)
)

/** True for providers that have a static context-window fallback. Providers
 *  without a known window are excluded; callers should pass `undefined` for
 *  them. */
export function isContextWindowProviderId(
  provider: string | null | undefined
): provider is ContextWindowProviderId {
  return provider != null && CONTEXT_WINDOW_PROVIDER_IDS.has(provider)
}

export function resolveContextWindow(
  provider: ContextWindowProviderId | undefined,
  modelId: string | undefined,
  statsTotalTokenLimit?: number,
  liveModelContextLength?: number
): number {
  if (
    typeof statsTotalTokenLimit === 'number' &&
    Number.isFinite(statsTotalTokenLimit) &&
    statsTotalTokenLimit > 0
  ) {
    return statsTotalTokenLimit
  }
  if (
    typeof liveModelContextLength === 'number' &&
    Number.isFinite(liveModelContextLength) &&
    liveModelContextLength > 0
  ) {
    return liveModelContextLength
  }
  const providerModelOverride =
    provider && modelId ? PROVIDER_MODEL_CONTEXT_WINDOW_OVERRIDES[provider]?.[modelId] : undefined
  if (providerModelOverride) {
    return providerModelOverride
  }
  if (modelId && CONTEXT_WINDOWS_BY_MODEL[modelId]) {
    return CONTEXT_WINDOWS_BY_MODEL[modelId]
  }
  if (provider) {
    return PROVIDER_FALLBACK_WINDOW[provider]
  }
  return 200_000
}

/** Catalogue capacity only; an unknown model must not inherit a diagnostic claim. */
export function knownModelContextWindow(modelId: string): number | undefined {
  if (['default', 'auto', 'cli-default', 'opus', 'sonnet', 'haiku'].includes(modelId))
    return undefined
  const canonical = modelId.replace(/\[1m\]$/i, '-1m')
  return Object.prototype.hasOwnProperty.call(CONTEXT_WINDOWS_BY_MODEL, canonical)
    ? CONTEXT_WINDOWS_BY_MODEL[canonical]
    : undefined
}

export function contextPercent(used: number, window: number): number {
  if (!(window > 0)) return 0
  return Math.min(100, Math.max(0, (used / window) * 100))
}

export function formatContextTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}
