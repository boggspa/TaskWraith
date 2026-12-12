import Foundation

/// Per-provider, per-model curated model catalog joined with official context-window sizes.
///
/// Swift twin of the desktop renderer's `src/renderer/src/lib/modelContextLengths.ts`.
/// The curated catalog (id/label pairs) mirrors `src/renderer/src/lib/ensembleProviderDefaults.ts`.
/// Context windows come from `ContextWindows.resolve` (READ-ONLY) — no window numbers are
/// duplicated here. Keep the catalog in sync when the desktop lists change (same discipline
/// as `ContextWindows.swift`'s header note).
///
/// Ollama is excluded by default; pass `includeOllama: true` to include it.
/// `excludeProviders` drops whole providers (e.g. the sidebar variant omits Gemini for space).
///
/// Pure, side-effect-free module — no UIKit, no SwiftUI.

// MARK: - Public types

public struct ModelContextLengthRow: Hashable, Sendable {
    public let modelId: String
    public let label: String
    public let contextWindow: Int
    public let formatted: String
}

public struct ModelContextLengthGroup: Hashable, Sendable, Identifiable {
    /// Provider identifier: 'gemini'|'codex'|'claude'|'kimi'|'grok'|'cursor'|
    /// 'antigravity'|'pi'|'mistral'|'ollama'
    public let provider: String
    public let models: [ModelContextLengthRow]
    public var id: String { provider }
}

// MARK: - ModelContextLengths

public enum ModelContextLengths {

    // Mirrors desktop MODEL_USAGE_PROVIDER_ORDER. Ollama is appended separately
    // only when includeOllama is true (ollama-last convention).
    private static let providerOrder: [String] = [
        "gemini", "codex", "claude", "kimi", "grok", "cursor", "antigravity", "pi", "mistral"
    ]

    // Gemini router alias — NOT a concrete model with a single official window.
    private static let aliasIds: Set<String> = ["auto"]

    // MARK: Catalog

    /// (id, label) pairs per provider. Mirrors ensembleProviderDefaults.ts VERBATIM.
    private static func options(for provider: String) -> [(id: String, label: String)] {
        switch provider {
        case "gemini":
            return [
                (id: "auto",        label: "Auto"),
                (id: "pro",         label: "Pro"),
                (id: "flash",       label: "Flash"),
                (id: "flash-lite",  label: "Flash Lite"),
            ]
        case "codex":
            return [
                (id: "gpt-5.5",              label: "GPT-5.5"),
                // GPT-6.1 Sol (2026-09-29), GPT-6 Sol and Luna (2026-09-22) — mirrors the rows that
                // ensembleProviderDefaults.ts lists between gpt-6-astra (which
                // has no iOS row) and the 5.6 trio.
                (id: "gpt-6.1-sol",          label: "GPT-6.1-Sol"),
                (id: "gpt-6.3-astra",       label: "GPT-6.3-Astra"),
                // GPT-6.2 Astra and Sol (2026-11-17) — mirrors the rows that
                // ensembleProviderDefaults.ts lists directly above GPT-6
                // Astra (which has no iOS row).
                (id: "gpt-6.2-astra",       label: "GPT-6.2-Astra"),
                (id: "gpt-6.2-sol",         label: "GPT-6.2-Sol"),
                // GPT-6.1 Terra (2026-10-27) follows 6.1 Sol.
                (id: "gpt-6.1-terra",        label: "GPT-6.1 Terra"),
                (id: "gpt-6-sol",            label: "GPT-6-Sol"),
                (id: "gpt-6-luna",           label: "GPT-6-Luna"),
                // GPT-5.6 trio — GA 2026-07-09, official hyphenated display
                // names; mirrors ensembleProviderDefaults.ts order VERBATIM.
                (id: "gpt-5.6-sol",          label: "GPT-5.6-Sol"),
                (id: "gpt-5.6-terra",        label: "GPT-5.6-Terra"),
                (id: "gpt-5.6-luna",         label: "GPT-5.6-Luna"),
            ]
        case "claude":
            return [
                // Labels omit the "Claude " prefix and the Legacy cluster sits
                // below the current models — VERBATIM mirror of the TS picker
                // (StaticProviderModels.ts CLAUDE_STATIC_MODELS).
                (id: "claude-opus-5-5",     label: "Opus 5.5"),
                (id: "claude-opus-5",       label: "Opus 5"),
                (id: "claude-fable-5-2",    label: "Fable 5.2"),
                (id: "claude-fable-5-1",    label: "Fable 5.1 Legacy"),
                (id: "claude-sonnet-5-5",   label: "Sonnet 5.5"),
                (id: "claude-sonnet-5",     label: "Sonnet 5"),
                (id: "claude-fable-5",      label: "Fable 5 Legacy"),
                (id: "claude-sonnet-4-6",   label: "Sonnet 4.6 Legacy"),
                (id: "claude-opus-4-8-1m",  label: "Opus 4.8 1M Legacy"),
                (id: "claude-opus-4-7-1m",  label: "Opus 4.7 1M Legacy"),
                (id: "claude-haiku-5-5",    label: "Haiku 5.5"),
                (id: "claude-haiku-4-5",    label: "Haiku 4.5"),
            ]
        case "kimi":
            return [
                // K2.8 Preview (2026-09-11) replaced K2.7 on the standard
                // `kimi-for-coding` route and took it to 1M; Highspeed stayed
                // on K2.7 at 256K and became its own row.
                (id: "kimi-k2.8-preview",          label: "K2.8 Preview"),
                (id: "kimi-k2.7-code-highspeed",   label: "K2.7 Code Highspeed"),
                // K3.1 Pro (2026-10-27) replaced both K3 routes, 1M context.
                // Label mirrors src/shared/kimiModels.ts VERBATIM.
                (id: "kimi-k3.1-pro",  label: "K3.1 Pro"),
            ]
        case "pi":
            // BYOK seat: the flagship row per allowed upstream. Wire ids stay
            // `<upstream>/<model>` so the window lookup matches the desktop.
            return [
                (id: "deepseek/deepseek-v4-flash",  label: "V4 Flash"),
                (id: "deepseek/deepseek-v4-pro",    label: "V4 Pro"),
                (id: "zai/glm-5.2",                 label: "GLM-5.2"),
                (id: "qwen-token-plan/qwen4-max",  label: "Qwen4 Max"),
                (id: "qwen-token-plan/qwen3.7-max", label: "Qwen3.7 Max"),
                (id: "minimax/MiniMax-M4",          label: "M4"),
                (id: "minimax/MiniMax-M3",          label: "M3"),
                (id: "xiaomi-token-plan-sgp/mimo-v2.6-pro", label: "MiMo V2.6 Pro (SGP)"),
                (id: "mistral/devstral-2512",       label: "Devstral 2"),
                (id: "openrouter/stealth/ox-alpha", label: "Ox Alpha"),
                (id: "openrouter/z-ai/glm-5.2",      label: "GLM 5.2"),
                (id: "openrouter/poolside/laguna-s-2.1", label: "Laguna S 2.1"),
                (id: "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra"),
                (id: "openrouter/cohere/north-mini-code:free", label: "North Mini Code"),
                (id: "openrouter/minimax/minimax-m3:free", label: "M3 (OpenRouter)"),
                (id: "openrouter/thinkingmachines/inkling:free", label: "Inkling"),
                (id: "openrouter/thinkingmachines/inkling-small:free", label: "Inkling Small"),
                (id: "openrouter/tencent/hy4-preview", label: "Hy4 Preview"),
                (id: "openrouter/inception/mercury-2.5-preview", label: "Mercury 2.5 Preview"),
                (id: "openrouter/inception/mercury-2.5", label: "Mercury 2.5"),
                (id: "openrouter/nex-agi/nex-n2.5-mini:free", label: "Nex-N2.5-Mini"),
                (id: "openrouter/nex-agi/nex-n2.5-pro:free", label: "Nex-N2.5-Pro"),
                (id: "openrouter/sakana/fugu-max", label: "Fugu Max"),
                (id: "openrouter/sakana/fugu-ultra-v2", label: "Fugu Ultra v2"),
                (id: "openrouter/unbiased/pareto", label: "Pareto"),
                (id: "openrouter/typesafe/jev-1.13", label: "Jev 1.13"),
                (id: "openrouter/stealth/space-bunny-alpha", label: "Space Bunny Alpha"),
                (id: "openrouter/unbiased/pareto-26.10-preview", label: "Pareto 26.10 Preview"),
                (id: "openrouter/inclusionai/ling-3.1-flash", label: "Ling 3.1 Flash"),
                (id: "openrouter/apodex/apodex-1.1-mini:free", label: "Apodex 1.1 Mini"),
                (id: "openrouter/stealth/tinsel-alpha", label: "Tinsel Alpha"),
            ]
        case "grok":
            return [
                // 4.7 ships as a standard/Fast pair; standard is the default.
                (id: "grok-4.7",                label: "Grok 4.7"),
                (id: "grok-4.7-fast",           label: "Grok 4.7 Fast"),
                (id: "grok-4.6",                label: "Grok 4.6 Fast"),
                (id: "grok-4.5",                label: "Grok 4.5 Fast"),
            ]
        case "cursor":
            return []
        case "antigravity":
            // Gemini-api lane. The `gemini-api:` prefix is load-bearing
            // (dispatch + discovery both key on it); the live discovery
            // snapshot may extend this list, but these wire models are
            // the deterministic floor. Mirrors ANTIGRAVITY_MODELS and the
            // contextWindows registrations.
            return [
                (id: "gemini-api:gemini-4-argon",         label: "4 Argon"),
                (id: "gemini-api:gemini-4-neon",          label: "4 Neon"),
                (id: "gemini-api:gemini-4-carbon",        label: "4 Carbon"),
                (id: "gemini-api:gemini-4-hydrogen",      label: "4 Hydrogen"),
                (id: "gemini-api:gemini-2.5-pro",         label: "Gemini 2.5 Pro (API)"),
                (id: "gemini-api:gemini-2.5-flash",       label: "Gemini 2.5 Flash (API)"),
                (id: "gemini-api:gemini-2.5-flash-lite",  label: "Gemini 2.5 Flash Lite (API)"),
                (id: "gemini-api:gemini-2.0-flash",       label: "Gemini 2.0 Flash (API)"),
            ]
        case "mistral":
            // Mistral Vibe seat. BARE ids only — a `mistral/<model>` id
            // belongs to Pi's BYOK upstream, a different provider that shares
            // the brand word. Medium 3.5 leads because it is the Vibe 2.25
            // seat default. Context-length table stays a short subset.
            return [
                (id: "mistral-medium-3.5",  label: "Mistral Medium 3.5"),
                (id: "glm-5-2",             label: "GLM-5.2 (Mistral Hosted)"),
                (id: "glm-5-3",             label: "GLM-5.3 (Mistral Hosted)"),
                (id: "mistral-large-4",     label: "Mistral Large 4"),
                (id: "mistral-large-4-hosted", label: "Mistral Large 4 (Vibe Plan)"),
                (id: "deepseek-v4-1-flash-1017", label: "DeepSeek V4.1 Flash 1017 (via Mistral)"),
                (id: "deepseek-v4-1-flash-1017-hosted", label: "DeepSeek V4.1 Flash 1017 (Vibe Plan)"),
                (id: "zai-glm-5-3",         label: "GLM-5.3 (via Mistral)"),
                (id: "zai-glm-5-4",         label: "GLM-5.4 (via Mistral)"),
            ]
        case "ollama":
            return [
                (id: "qwen3:4b-instruct",  label: "Qwen 3 (4B Param)"),
                (id: "qwen3.5:2b",         label: "Qwen 3.5 (2B Param)"),
                (id: "qwen3.5:4b",         label: "Qwen 3.5 (4B Param)"),
                (id: "qwen3.5:9b",         label: "Qwen 3.5 (9B Param)"),
                (id: "qwen3.6:35b",        label: "Qwen 3.6 (35B-A3B)"),
                (id: "qwen3.8:27b-mlx",    label: "Qwen 3.8 (27B-MLX)"),
                (id: "qwen3.8-flash-next:125b-mlx", label: "Qwen 3.8 Flash Next (125B-MLX)"),
                (id: "gemma3:4b",          label: "Gemma 3 (4B Param)"),
                (id: "gemma4:12b",         label: "Gemma 4 (12B Param)"),
                (id: "ornith:9b",          label: "Ornith 1.0 (9B Param)"),
                (id: "ornith:35b",         label: "Ornith 1.0 (35B Param)"),
                (id: "ornith-1.5:9b",     label: "Ornith 1.5 (9B Param)"),
                (id: "ornith-1.5:35b",     label: "Ornith 1.5 (35B Param)"),
                (id: "laguna-xs-2.1:q8_0", label: "Laguna XS 2.1 (33B-A3B Q8)"),
                (id: "gpt-oss:20b",        label: "GPT OSS (20B Param)"),
                (id: "lfm2.5-thinking:1.2b", label: "LFM 2.5 Thinking (1.2B Param)"),
                (id: "lfm2.5:8b",          label: "LFM 2.5 (8B-A1B)"),
                (id: "minicpm-v4.5:8b",    label: "MiniCPM-V 4.5 (8B Param)"),
                (id: "granite4:3b",        label: "Granite 4.0 (3B Param)"),
                (id: "granite4.1:3b",      label: "Granite 4.1 (3B Param)"),
                (id: "granite4.1:30b",     label: "Granite 4.1 (30B Param)"),
                (id: "granite4.2:3b",      label: "Granite 4.2 (3B Param)"),
                (id: "granite4.2:8b",      label: "Granite 4.2 (8B Param)"),
                (id: "granite4.2:30b",     label: "Granite 4.2 (30B Param)"),
                (id: "tev1:0.8b", label: "Tev1 (0.8B Param)"),
                (id: "tev1:4b", label: "Tev1 (4B Param)"),
                (id: "nimble:9b", label: "Nimble (9B Param)"),
                (id: "clef-flash:9b", label: "Clef Flash (9B Param)"),
                (id: "clef:27b", label: "Clef (27B Param)"),
                (id: "nemotron-3-nano:4b", label: "Nemotron 3 Nano (4B Param)"),
                (id: "nemotron3:33b",      label: "Nemotron 3 Nano Omni (33B Param)"),
                (id: "nemotron-3.5-lightning:30b-mlx", label: "Nemotron 3.5 Lightning (30B-MLX)"),
                (id: "devstral-small-2:24b", label: "Devstral Small 2 (24B Param)"),
                (id: "mistral-medium-3.5:128b", label: "Mistral Medium 3.5 (128B Param)"),
                (id: "ministral-3:3b",     label: "Ministral 3 (3B Param)"),
                (id: "ministral-3:14b",    label: "Ministral 3 (14B Param)"),
                (id: "muse-glimmer:30b-mlx", label: "Muse Glimmer (30B-MLX)"),
                (id: "llama3.1:8b",         label: "Llama 3.1 (8B Param)"),
                (id: "deepseek-r1:1.5b",    label: "R1 (1.5B Param)"),
                (id: "deepseek-r1:8b",      label: "R1 (8B Param)"),
                (id: "rnj-1",               label: "Rnj-1 (8B Param)"),
                (id: "glm-4.7-flash:q4_K_M", label: "GLM-4.7-Flash (30B-A3B Q4)"),
                (id: "north-mini-code-1.0:q4_K_M", label: "North Mini Code 1.0 (30B-A3B Q4)"),
                (id: "llama3.2:3b",         label: "Llama 3.2 (3B Param)"),
            ]
        default:
            return []
        }
    }

    // MARK: formatContextTokens

    /// Exact twin of `formatContextTokens` in `src/shared/contextWindows.ts`.
    /// Preserves the 10M branch (0 decimal places at ≥ 10M tokens).
    public static func formatContextTokens(_ n: Int) -> String {
        if n >= 1_000_000 {
            let decimals = n >= 10_000_000 ? 0 : 1
            return String(format: "%.\(decimals)fM", Double(n) / 1_000_000)
        }
        if n >= 1_000 {
            return "\(Int((Double(n) / 1_000).rounded()))k"
        }
        return "\(n)"
    }

    // MARK: buildGroups

    /// Build the ordered provider groups. Mirrors `buildModelContextLengthGroups` on the desktop.
    ///
    /// - Parameters:
    ///   - includeOllama: Append the Ollama group at the end (default `false`).
    ///   - excludeProviders: Provider ids to omit entirely (e.g. `["gemini"]` for the sidebar).
    /// - Returns: Non-empty groups in provider order.
    public static func buildGroups(
        includeOllama: Bool = false,
        excludeProviders: [String] = []
    ) -> [ModelContextLengthGroup] {
        let excluded = Set(excludeProviders)
        let order = (providerOrder + (includeOllama ? ["ollama"] : []))
            .filter { !excluded.contains($0) }

        var groups: [ModelContextLengthGroup] = []
        for provider in order {
            let rows: [ModelContextLengthRow] = options(for: provider)
                .filter { !aliasIds.contains($0.id) }
                .map { opt in
                    let window = ContextWindows.resolve(provider: provider, model: opt.id)
                    let formattedWindow =
                        provider == "kimi" && window == 262_144
                            ? "256k"
                            : formatContextTokens(window)
                    return ModelContextLengthRow(
                        modelId: opt.id,
                        label: opt.label,
                        contextWindow: window,
                        formatted: formattedWindow
                    )
                }
            if !rows.isEmpty {
                groups.append(ModelContextLengthGroup(provider: provider, models: rows))
            }
        }
        return groups
    }
}
