import Foundation

/// Per-model / per-provider context-window sizes.
///
/// Ported from the desktop's single source of truth,
/// `src/shared/contextWindows.ts` — keep the two tables in sync when
/// the desktop list changes. The phone receives account-specific model context
/// metadata when the paired Mac can discover it (currently Kimi); otherwise
/// `resolve` covers the provider-model override → model-id → provider-fallback
/// → default chain.
public enum ContextWindows {
    /// Model id → context window (tokens). Mirrors `CONTEXT_WINDOWS_BY_MODEL`.
    static let byModel: [String: Int] = [
        // Gemini
        "pro": 1_048_576,
        "flash": 1_048_576,
        "flash-lite": 200_000,
        "auto": 1_048_576,
        "cli-default": 1_048_576,
        // Gemini wire model ids (antigravity gemini-api lane; both bare and
        // catalog-prefixed spellings) — mirrors src/shared/contextWindows.ts.
        // Argon shares this window across input, thinking, and output.
        "gemini-4-argon": 1_048_576,
        "gemini-api:gemini-4-argon": 1_048_576,
        "gemini-api:gemini-4-neon": 1_048_576,
        "gemini-api:gemini-4-carbon": 1_048_576,
        "gemini-api:gemini-4-hydrogen": 1_048_576,
        "gemini-4-neon-high": 524_288,
        "gemini-4-neon-medium": 524_288,
        "gemini-4-neon-low": 524_288,
        "gemini-4-neon-xhigh": 524_288,
        "antigravity-acp:gemini-4-neon-high": 524_288,
        "antigravity-acp:gemini-4-neon-medium": 524_288,
        "antigravity-acp:gemini-4-neon-low": 524_288,
        "antigravity-acp:gemini-4-neon-xhigh": 524_288,
        "gemini-4-argon-high": 1_048_576,
        "gemini-4-argon-medium": 1_048_576,
        "gemini-4-argon-low": 1_048_576,
        "antigravity-acp:gemini-4-argon-high": 1_048_576,
        "antigravity-acp:gemini-4-argon-medium": 1_048_576,
        "antigravity-acp:gemini-4-argon-low": 1_048_576,
        "gemini-2.5-pro": 1_048_576,
        "gemini-2.5-flash": 1_048_576,
        "gemini-2.5-flash-lite": 1_048_576,
        "gemini-2.0-flash": 1_048_576,
        "gemini-api:gemini-2.5-pro": 1_048_576,
        "gemini-api:gemini-2.5-flash": 1_048_576,
        "gemini-api:gemini-2.5-flash-lite": 1_048_576,
        "gemini-api:gemini-2.0-flash": 1_048_576,
        // Codex
        "gpt-6-astra": 1_050_000,
        // GPT-6 Sol and Luna (2026-09-22): 1,050,000 raw API window on both
        // official model pages — mirrors src/shared/contextWindows.ts.
        "gpt-6-sol": 1_050_000,
        "gpt-6-luna": 1_050_000,
        // GPT-6.1 Sol (2026-09-29): 1,050,000 on its official model page.
        "gpt-6.1-sol": 1_050_000,
        // GPT-6.2 Astra and Sol (2026-11-17): 1,050,000 on both official
        // model pages — mirrors src/shared/contextWindows.ts.
        "gpt-6.2-astra": 1_050_000,
        "gpt-6.2-sol": 1_050_000,
        "gpt-6.3-astra": 1_050_000,
        // GPT-6.1 Terra (2026-10-27): 1,050,000 on its official model page.
        "gpt-6.1-terra": 1_050_000,
        // GPT-5.6 trio (GA 2026-07-09): official raw API window is 1,050,000 on
        // all three — mirrors src/shared/contextWindows.ts.
        "gpt-5.6-sol": 1_050_000,
        "gpt-5.6-terra": 1_050_000,
        "gpt-5.6-luna": 1_050_000,
        "gpt-5.5": 1_050_000,
        "gpt-5.4": 1_050_000,
        "gpt-5.4-mini": 400_000,
        "gpt-5.3-codex": 400_000,
        "gpt-5.3-codex-spark": 200_000,
        "gpt-5.2": 400_000,
        // Claude
        "claude-fable-5-2": 1_000_000,
        "claude-fable-5-1": 1_000_000,
        "claude-fable-5": 1_000_000,
        "claude-fable-5-1m": 1_000_000,
        "claude-mythos-5": 1_000_000,
        "claude-opus-5-5": 1_000_000,
        "claude-opus-5": 1_000_000,
        "claude-opus-4-8": 200_000,
        "claude-opus-4-8-1m": 1_000_000,
        "claude-opus-4-7": 200_000,
        "claude-opus-4-7-1m": 1_000_000,
        "claude-sonnet-5-5": 1_000_000,
        "claude-sonnet-5": 1_000_000,
        "claude-sonnet-4-6": 200_000,
        "claude-haiku-5-5": 1_000_000,
        "claude-haiku-4-5": 200_000,
        "claude-opus-4-6": 200_000,
        "default": 200_000,
        "sonnet": 200_000,
        "opus": 200_000,
        "haiku": 200_000,
        // Pi seat wire ids (`<upstream>/<model>`); mirrors contextWindows.ts.
        "openrouter/stealth/union-alpha": 262_144,
        "openrouter/unbiased/pareto": 262_144,
        "openrouter/typesafe/jev-1.13": 32_000,
        "openrouter/stealth/space-bunny-alpha": 1_000_000,
        "openrouter/unbiased/pareto-26.10-preview": 1_048_576,
        "openrouter/inclusionai/ling-3.1-flash": 262_144,
        "openrouter/apodex/apodex-1.1-mini:free": 262_144,
        "openrouter/stealth/tinsel-alpha": 1_048_576,
        "openrouter/sakana/fugu-max": 1_000_000,
        "openrouter/sakana/fugu-ultra-v2": 1_000_000,
        "deepseek/deepseek-v4-pro": 1_000_000,
        "deepseek/deepseek-v4-flash": 1_000_000,
        "zai/glm-5.2": 1_000_000,
        "zai/glm-5.1": 200_000,
        "zai/glm-4.7": 204_800,
        "qwen-token-plan/qwen3.7-max": 1_000_000,
        "qwen-token-plan/qwen3.7-plus": 1_000_000,
        "qwen-token-plan/qwen3.8-max": 1_000_000,
        "qwen-token-plan/qwen4-max": 1_000_000,
        // Historical persisted id; desktop dispatch canonicalizes it to GA.
        "qwen-token-plan/qwen3.8-max-preview": 1_000_000,
        "minimax/MiniMax-M4": 1_000_000,
        "minimax/MiniMax-M3": 1_000_000,
        "minimax/MiniMax-M2.7": 204_800,
        "minimax/MiniMax-M2.7-highspeed": 204_800,
        "xiaomi-token-plan-cn/mimo-v2-pro": 1_048_576,
        "xiaomi-token-plan-cn/mimo-v2.5": 1_048_576,
        "xiaomi-token-plan-cn/mimo-v2.5-pro": 1_048_576,
        "xiaomi-token-plan-cn/mimo-v2.6-pro": 1_048_576,
        "xiaomi-token-plan-cn/mimo-v2.6-flash": 1_048_576,
        "xiaomi-token-plan-sgp/mimo-v2-pro": 1_048_576,
        "xiaomi-token-plan-sgp/mimo-v2.5": 1_048_576,
        "xiaomi-token-plan-sgp/mimo-v2.5-pro": 1_048_576,
        "xiaomi-token-plan-sgp/mimo-v2.6-pro": 1_048_576,
        "xiaomi-token-plan-sgp/mimo-v2.6-flash": 1_048_576,
        "xiaomi-token-plan-ams/mimo-v2-pro": 1_048_576,
        "xiaomi-token-plan-ams/mimo-v2.5": 1_048_576,
        "xiaomi-token-plan-ams/mimo-v2.5-pro": 1_048_576,
        "xiaomi-token-plan-ams/mimo-v2.6-pro": 1_048_576,
        "xiaomi-token-plan-ams/mimo-v2.6-flash": 1_048_576,
        "mistral/zai-glm-5-2": 1_000_000,
        "mistral/mistral-medium-3.5": 262_144,
        "mistral/mistral-medium-latest": 262_144,
        "mistral/mistral-small-2603": 256_000,
        "mistral/mistral-large-2512": 262_144,
        "mistral/devstral-2512": 262_144,
        "mistral/codestral-2508": 131_072,
        "mistral/labs-leanstral-1-5": 262_144,
        "mistral/mistral-medium-2508": 262_144,
        "mistral/mistral-medium-2505": 131_072,
        "mistral/ministral-14b-2512": 262_144,
        "mistral/ministral-8b-2512": 262_144,
        "mistral/ministral-3b-2512": 262_144,
        // Mistral Vibe CLI seat (ProviderId `mistral`) — a DIFFERENT provider
        // from the Pi upstream directly above, which merely shares the brand
        // word. Seat model ids are always BARE; the presence of a `/` is what
        // separates the two identities everywhere they meet. The CLI exposes
        // `mistral-medium-3.5` as an alias of its own wire id
        // `mistral-vibe-cli-latest`, so both resolve here.
        "mistral-medium-3.5": 262_144,
        "mistral-vibe-cli-latest": 262_144,
        "devstral-small": 262_144,
        "devstral-small-latest": 262_144,
        // Mistral Large 4 (2026-10-06): the API's 524,288, not the card's 1M.
        // Mirrors shared/contextWindows.ts.
        "mistral-large-4": 524_288,
        // Vibe uses a 1M window unless the user's config declares an override.
        "mistral-large-4-hosted": 1_048_576,
        "deepseek-v4-1-flash-1017": 1_048_576,
        "deepseek-v4-1-flash-1017-hosted": 1_048_576,
        "mistral-large-2512": 262_144,
        "zai-glm-5-2": 1_000_000,
        "glm-5-2": 1_000_000,
        // `zai-` prefix is load-bearing: this table is keyed by BARE model id
        // across providers, and a plain `glm-5-3` would also capture Devin's
        // own GLM-5.3. Mirrors shared/contextWindows.ts.
        "zai-glm-5-3": 1_000_000,
        "zai-glm-5-4": 1_000_000,
        "glm-5-3": 1_000_000,
        // Devin's CLI publishes `max_context_tokens` for exactly two of its
        // models (3000.14.30821, 2026-12-05); both ids are Devin-exclusive.
        // SWE-1.6 Slow is the seat default: its true 200K window replaces the
        // 262K fallback, which overstated capacity by about a third.
        "swe-1-6-slow": 200_000,
        "swe-2-flash-medium": 262_144,
        "codestral-2508": 131_072,
        "mistral-small-2603": 256_000,
        "devstral-2512": 262_144,
        "labs-leanstral-1-5": 262_144,
        "mistral-medium-latest": 262_144,
        "mistral-medium-2508": 262_144,
        "mistral-medium-2505": 131_072,
        "ministral-14b-2512": 262_144,
        "ministral-8b-2512": 262_144,
        "ministral-3b-2512": 262_144,
        // Wonder windows from the Muse Code provider catalogue, verified 2026-10-13.
        "muse-wonder-1.0": 1_007_997,
        "muse-ember-1.0": 1_007_997,
        "muse-wonder-full-1.0": 1_007_997,
        // Existing Spark models retain their conservative opaque-seat fallback.
        "muse-spark-1.3": 200_000,
        "muse-spark-1.3-contributor": 200_000,
        "muse-spark-1.2": 200_000,
        "muse-spark-1.2-contributor": 200_000,
        "groq/openai/gpt-oss-120b": 131_072,
        "groq/qwen/qwen3-32b": 131_072,
        "cerebras/zai-glm-4.7": 131_072,
        "cerebras/gpt-oss-120b": 131_072,
        "cerebras/qwen-3.8-27b": 131_072,
        "openrouter/stealth/ox-alpha": 1_048_576,
        "openrouter/z-ai/glm-5.2": 256_000,
        // Historical persisted id; dispatch canonicalizes it to the row above.
        "openrouter/zai/glm-5.2": 256_000,
        "openrouter/poolside/laguna-s-2.1": 256_000,
        "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free": 1_000_000,
        "openrouter/cohere/north-mini-code:free": 256_000,
        "openrouter/minimax/minimax-m3:free": 1_048_576,
        "openrouter/thinkingmachines/inkling:free": 1_048_576,
        "openrouter/thinkingmachines/inkling-small:free": 1_048_576,
        "openrouter/tencent/hy4-preview": 1_048_576,
        "openrouter/inception/mercury-2.5-preview": 260_000,
        "openrouter/inception/mercury-2.5": 260_000,
        "openrouter/nex-agi/nex-n2.5-mini:free": 262_144,
        "openrouter/nex-agi/nex-n2.5-pro:free": 262_144,
        // Kimi
        // K3.1 Pro (2026-10-27): 1,048,576 — mirrors shared/contextWindows.ts.
        // The retired K3 rows stay so historical transcripts keep their meters.
        "kimi-k3.1-pro": 1_048_576,
        "kimi-k3": 1_048_576,
        "kimi-k3-256k": 262_144,
        // K2.8 Preview took the standard route to 1M; Highspeed stayed on
        // K2.7 at 256K. Mirrors shared/contextWindows.ts.
        "kimi-k2.8-preview": 1_048_576,
        "kimi-k2.7-code-highspeed": 262_144,
        "kimi-k2.7-code": 262_144,
        "kimi-k2.6": 262_144,
        // Grok
        "grok-composer-2.5-fast": 200_000,
        "grok-4.7": 500_000,
        "grok-4.7-fast": 500_000,
        "grok-4.6": 500_000,
        "grok-4.5": 500_000,
        "grok-4.5-latest": 500_000,
        "grok-build-latest": 500_000,
        "grok-build": 500_000,
        "grok-build-0.1": 500_000,
        "grok-4.3": 1_000_000,
        // Cursor
        "composer-2.5": 200_000,
        "composer-2.5-fast": 200_000,
        "cursor-grok-4.5": 500_000,
        "grok-4.5-medium": 500_000,
        "grok-4.5-fast-medium": 500_000,
        "grok-4.5-high": 500_000,
        "grok-4.5-fast-high": 500_000,
        "grok-4.5-xhigh": 500_000,
        "grok-4.5-fast-xhigh": 500_000,
        "cursor-grok-4.6-low": 256_000,
        "cursor-grok-4.6-low-fast": 256_000,
        "cursor-grok-4.6-medium": 256_000,
        "cursor-grok-4.6-medium-fast": 256_000,
        "cursor-grok-4.6-high": 256_000,
        "cursor-grok-4.6-high-fast": 256_000,
        "cursor-grok-4.6-xhigh": 256_000,
        "cursor-grok-4.6-xhigh-fast": 256_000,
        // Ollama local defaults — conservative UI fallbacks when no live limit
        // is known.
        "qwen3:4b-instruct": 262_144,
        "qwen3.5:2b": 262_144,
        "qwen3.5:4b": 262_144,
        "qwen3.5:9b": 262_144,
        "qwen3.6:35b": 262_144,
        "qwen3.6:35b-a3b": 262_144,
        // Official Ollama model config (`max_position_embeddings`), verified 2026-08-14.
        "qwen3.8:27b-mlx": 262_144,
        "qwen3.8-flash-next:125b-mlx": 262_144,
        "gemma3:4b": 131_072,
        "gemma4:12b": 262_144,
        "gemma4:12b-it-qat": 262_144,
        "gemma4:12b-it-q4_k_m": 262_144,
        "gemma4:12b-it-q8_0": 262_144,
        "gemma4:12b-it-bf16": 262_144,
        "gemma4:31b-mlx": 262_144,
        "ornith": 262_144,
        "ornith:latest": 262_144,
        "ornith:9b": 262_144,
        "ornith:35b": 262_144,
        "ornith-1.5:9b": 262_144,
        "ornith-1.5:35b": 262_144,
        "laguna-xs-2.1:q8_0": 262_144,
        "gpt-oss": 131_072,
        "gpt-oss:20b": 131_072,
        "gpt-oss:latest": 131_072,
        "openai/gpt-oss-20b": 131_072,
        // 128_000, not 131_072 — the daemon reports a round 128k for this one.
        // Mirrors src/shared/contextWindows.ts. iOS has no daemon to probe, so
        // unlike desktop this table IS the only source here.
        "lfm2.5": 128_000,
        "lfm2.5:8b": 128_000,
        "lfm2.5:latest": 128_000,
        // Ollama stretches the 32,768-token base model to a round 128,000-token
        // runtime window (shown as 125K in its registry card).
        "lfm2.5-thinking:1.2b": 128_000,
        "minicpm-v4.5:8b": 40_960,
        "granite4:3b": 131_072,
        "granite4.1:3b": 131_072,
        "granite4.1:30b": 131_072,
        "granite4.2": 131_072,
        "granite4.2:latest": 131_072,
        "granite4.2:3b": 131_072,
        "granite4.2:8b": 131_072,
        "granite4.2:30b": 131_072,
        "tev1:0.8b": 262_144,
        "tev1": 262_144,
        "tev1:latest": 262_144,
        "tev1:4b": 262_144,
        "nimble": 262_144,
        "nimble:latest": 262_144,
        "nimble:9b": 262_144,
        "clef-flash": 262_144,
        "clef-flash:latest": 262_144,
        "clef-flash:9b": 262_144,
        "clef": 262_144,
        "clef:latest": 262_144,
        "clef:27b": 262_144,
        "nemotron-3-nano:4b": 262_144,
        "nemotron3:33b": 131_072,
        // Official Ollama MLX config (`max_position_embeddings`), verified 2026-08-11.
        "nemotron-3.5-lightning:30b-mlx": 262_144,
        "devstral-small-2:24b": 393_216,
        "mistral-medium-3.5:latest": 262_144,
        "mistral-medium-3.5:128b": 262_144,
        "ministral-3:3b": 262_144,
        "ministral-3:14b": 262_144,
        // Official Ollama MLX config (`max_position_embeddings`), verified 2026-08-11.
        "muse-glimmer:30b-mlx": 131_072,
        // Exact GGUF metadata (`*.context_length`) from the Ollama registry /
        // local daemon on 2026-08-02. GLM/North's pages round to 198K/488K.
        "llama3.1:8b": 131_072,
        "deepseek-r1:1.5b": 131_072,
        "deepseek-r1:8b": 131_072,
        "rnj-1": 32_768,
        "rnj-1:latest": 32_768,
        "rnj-1:8b": 32_768,
        "glm-4.7-flash:q4_K_M": 202_752,
        "north-mini-code-1.0:q4_K_M": 500_000,
        "llama3.2:3b": 131_072,
    ]

    /// Provider + model id → context window (tokens). Kept outside `byModel`
    /// because Cursor hosts the same semantic Grok ids with a smaller window.
    /// Mirrors desktop `PROVIDER_MODEL_CONTEXT_WINDOW_OVERRIDES`.
    static let providerModelOverrides: [String: [String: Int]] = [
        "grok": [
            "grok-4.6": 500_000,
            "grok-4.7": 500_000,
            "grok-4.7-fast": 500_000,
        ],
        "cursor": [
            "grok-4.6": 256_000,
        ],
        "devin": [
            "glm-5-3": 262_144,
        ],
    ]

    /// Provider id (lowercased) → fallback window. Mirrors
    /// `PROVIDER_FALLBACK_WINDOW`.
    static let providerFallback: [String: Int] = [
        "gemini": 1_048_576,
        "codex": 1_050_000,
        "claude": 200_000,
        "kimi": 262_144,
        "grok": 500_000,
        "cursor": 200_000,
        "ollama": 262_144,
        "antigravity": 1_048_576,
        "pi": 1_000_000,
        // Both Vibe seat models sit at 262_144; see the bare `mistral-medium-3.5`
        // / `devstral-small` rows above. NOT the same identity as the
        // `mistral/<model>` rows, which are Pi's BYOK upstream.
        "mistral": 262_144,
        // Muse opaque CLI seat — conservative fallback until a measured window lands.
        "muse": 200_000,
        // Devin publishes no per-model window; conservative fallback, parity with mistral.
        "devin": 262_144,
    ]

    /// Resolve the context-window size for a thread, mirroring the desktop's
    /// `resolveContextWindow`: a positive provider-discovered limit wins, then
    /// provider-scoped model id, global model id, provider fallback, and the
    /// universal 200k default.
    public static func resolve(
        provider: String?, model: String?, discoveredContextWindow: Int? = nil
    ) -> Int {
        if let discoveredContextWindow, discoveredContextWindow > 0 {
            return discoveredContextWindow
        }
        if let provider, let model,
            let hit = providerModelOverrides[provider.lowercased()]?[model.lowercased()]
        {
            return hit
        }
        if let model, let hit = byModel[model] {
            return hit
        }
        if let provider, let hit = providerFallback[provider.lowercased()] {
            return hit
        }
        return 200_000
    }
}
