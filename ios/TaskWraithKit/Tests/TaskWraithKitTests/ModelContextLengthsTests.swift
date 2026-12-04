// ModelContextLengths — the Swift twin of desktop src/renderer/src/lib/modelContextLengths.ts.
// Parity tests mirror desktop modelContextLengths.test.ts + the shared formatter tests.

import Testing

@testable import TaskWraithKit

@Suite("Model context lengths")
struct ModelContextLengthsTests {

    // MARK: - formatContextTokens

    @Test("1_000_000 -> 1.0M")
    func format1M() {
        #expect(ModelContextLengths.formatContextTokens(1_000_000) == "1.0M")
    }

    @Test("1_048_576 -> 1.0M (Gemini flash rounds down)")
    func format1048576() {
        #expect(ModelContextLengths.formatContextTokens(1_048_576) == "1.0M")
    }

    @Test("1_050_000 -> 1.1M (Codex gpt-5.5/5.4)")
    func format1050000() {
        #expect(ModelContextLengths.formatContextTokens(1_050_000) == "1.1M")
    }

    @Test("256_000 -> 256k")
    func format256k() {
        #expect(ModelContextLengths.formatContextTokens(256_000) == "256k")
    }

    @Test("200_000 -> 200k")
    func format200k() {
        #expect(ModelContextLengths.formatContextTokens(200_000) == "200k")
    }

    @Test("262_144 -> 262k (Ollama default)")
    func format262144() {
        #expect(ModelContextLengths.formatContextTokens(262_144) == "262k")
    }

    @Test("40_960 -> 41k (MiniCPM)")
    func format40960() {
        #expect(ModelContextLengths.formatContextTokens(40_960) == "41k")
    }

    @Test("999 -> 999 (sub-kilo passthrough)")
    func format999() {
        #expect(ModelContextLengths.formatContextTokens(999) == "999")
    }

    // MARK: - Claude group

    @Test("claude-opus-4-8-1m row: 1_000_000 / 1.0M")
    func claudeOpus48_1m() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "claude" }?
            .models.first { $0.modelId == "claude-opus-4-8-1m" }
        #expect(row != nil)
        #expect(row?.contextWindow == 1_000_000)
        #expect(row?.formatted == "1.0M")
    }

    @Test("claude-opus-5-5 row leads the claude group: 1_000_000 / 1.0M")
    func claudeOpus55() {
        let claudeModels =
            ModelContextLengths.buildGroups().first { $0.provider == "claude" }?.models ?? []
        #expect(claudeModels.first?.modelId == "claude-opus-5-5")
        let row = claudeModels.first { $0.modelId == "claude-opus-5-5" }
        #expect(row != nil)
        #expect(row?.label == "Opus 5.5")
        #expect(row?.contextWindow == 1_000_000)
        #expect(row?.formatted == "1.0M")
    }

    @Test("claude-fable-5-2 row: 1_000_000 / 1.0M")
    func claudeFable52() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "claude" }?
            .models.first { $0.modelId == "claude-fable-5-2" }
        #expect(row != nil)
        #expect(row?.label == "Fable 5.2")
        #expect(row?.contextWindow == 1_000_000)
        #expect(row?.formatted == "1.0M")
    }

    @Test("claude-fable-5-1 row: 1_000_000 / 1.0M, relabelled Legacy")
    func claudeFable51() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "claude" }?
            .models.first { $0.modelId == "claude-fable-5-1" }
        #expect(row != nil)
        #expect(row?.label == "Fable 5.1 Legacy")
        #expect(row?.contextWindow == 1_000_000)
        #expect(row?.formatted == "1.0M")
    }

    @Test("claude-fable-5 row: 1_000_000 / 1.0M, relabelled Legacy")
    func claudeFable5() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "claude" }?
            .models.first { $0.modelId == "claude-fable-5" }
        #expect(row != nil)
        #expect(row?.label == "Fable 5 Legacy")
        #expect(row?.contextWindow == 1_000_000)
        #expect(row?.formatted == "1.0M")
    }

    @Test("claude-sonnet-5 row: 1_000_000 / 1.0M")
    func claudeSonnet5() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "claude" }?
            .models.first { $0.modelId == "claude-sonnet-5" }
        #expect(row != nil)
        #expect(row?.label == "Sonnet 5")
        #expect(row?.contextWindow == 1_000_000)
        #expect(row?.formatted == "1.0M")
    }

    @Test("claude-sonnet-4-6 row: 200_000 / 200k")
    func claudeSonnet46Legacy() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "claude" }?
            .models.first { $0.modelId == "claude-sonnet-4-6" }
        #expect(row != nil)
        #expect(row?.label == "Sonnet 4.6 Legacy")
        #expect(row?.contextWindow == 200_000)
        #expect(row?.formatted == "200k")
    }

    @Test("claude group mirrors the current picker rows")
    func claudeGroupMirrorsPickerRows() {
        let groups = ModelContextLengths.buildGroups()
        let claudeModels = groups.first { $0.provider == "claude" }?.models ?? []
        // Current models first, the Legacy cluster (Fable 5 and 4.8 1M among them) below.
        #expect(claudeModels.map(\.modelId) == [
            "claude-opus-5-5",
            "claude-opus-5",
            "claude-fable-5-2",
            "claude-fable-5-1",
            "claude-sonnet-5-5",
            "claude-sonnet-5",
            "claude-fable-5",
            "claude-sonnet-4-6",
            "claude-opus-4-8-1m",
            "claude-opus-4-7-1m",
            "claude-haiku-5-5",
            "claude-haiku-4-5",
        ])
        #expect(!claudeModels.contains { $0.modelId == "claude-opus-4-8" })
        #expect(!claudeModels.contains { $0.modelId == "claude-mythos-5" })
    }

    // MARK: - Codex group

    @Test("codex gpt-5.5: 1_050_000 / 1.1M")
    func codexGpt55() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "codex" }?
            .models.first { $0.modelId == "gpt-5.5" }
        #expect(row?.contextWindow == 1_050_000)
        #expect(row?.formatted == "1.1M")
    }

    @Test("GPT-6.2, GPT-6.1 and GPT-6 rows retain their 1_050_000 context windows and ordering")
    func codexGpt6SolAndLuna() {
        let codex = ModelContextLengths.buildGroups().first { $0.provider == "codex" }?.models ?? []
        for (modelId, label) in [
            ("gpt-6.1-sol", "GPT-6.1-Sol"), ("gpt-6.2-astra", "GPT-6.2-Astra"),
            ("gpt-6.2-sol", "GPT-6.2-Sol"), ("gpt-6.1-terra", "GPT-6.1 Terra"),
            ("gpt-6-sol", "GPT-6-Sol"),
            ("gpt-6-luna", "GPT-6-Luna"),
        ] {
            let row = codex.first { $0.modelId == modelId }
            #expect(row != nil)
            #expect(row?.label == label)
            #expect(row?.contextWindow == 1_050_000)
            #expect(row?.formatted == "1.1M")
        }
        // Mirrors the TS order: gpt-5.5 first, GPT-6.1 Sol, the GPT-6.2 pair,
        // Terra and the GPT-6 pair, then the 5.6 trio.
        let ids = codex.map(\.modelId)
        #expect(ids.firstIndex(of: "gpt-6.1-sol") == 1)
        #expect(ids.firstIndex(of: "gpt-6.2-astra") == 2)
        #expect(ids.firstIndex(of: "gpt-6.2-sol") == 3)
        #expect(ids.firstIndex(of: "gpt-6.1-terra") == 4)
        #expect(ids.firstIndex(of: "gpt-6-sol") == 5)
        #expect(ids.firstIndex(of: "gpt-6-luna") == 6)
        #expect(ids.firstIndex(of: "gpt-5.6-sol") == 7)
    }

    @Test("codex drops the rows retired on 2026-09-18")
    func codexRetiredRowsAbsent() {
        // Was pinned on gpt-5.4-mini (400k) until the user retired the 5.4
        // family and Spark. Mirrors modelContextLengths.test.ts.
        let groups = ModelContextLengths.buildGroups()
        let codex = groups.first { $0.provider == "codex" }?.models ?? []
        #expect(!codex.isEmpty)
        for modelId in ["gpt-5.4", "gpt-5.4-mini", "gpt-5.3-codex-spark"] {
            #expect(!codex.contains { $0.modelId == modelId })
        }
        #expect(codex.contains { $0.modelId == "gpt-5.5" })
    }

    // MARK: - Cursor group

    @Test("cursor composer-2.5: 200_000 / 200k (resolves via provider fallback)")
    func cursorComposer25() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "cursor" }?
            .models.first { $0.modelId == "composer-2.5" }
        #expect(row?.contextWindow == 200_000)
        #expect(row?.formatted == "200k")
    }

    @Test("cursor grok-4.6: provider-scoped 256_000 / 256k")
    func cursorGrok46() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "cursor" }?
            .models.first { $0.modelId == "grok-4.6" }
        #expect(row != nil)
        #expect(row?.label == "Cursor Grok 4.6")
        #expect(row?.contextWindow == 256_000)
        #expect(row?.formatted == "256k")
    }

    @Test("cursor drops the retired grok-4.5 row from the curated catalog")
    func cursorGrok45Retired() {
        // Cursor's own catalogue no longer carries the Grok 4.5 family and its
        // CLI rejects those wire ids outright, so the curated list must not
        // advertise one. ContextWindows keeps the 500_000 entry so historical
        // runs still resolve a window (see ContextWindowsTests).
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "cursor" }?
            .models.first { $0.modelId == "grok-4.5" }
        #expect(row == nil)
    }

    // MARK: - Kimi group

    @Test("kimi kimi-k2.8-preview: 1M, the window it took from K2.7")
    func kimiK28Preview() {
        // K2.8 Preview replaced K2.7 on the standard `kimi-for-coding` route on
        // 2026-09-11 and raised it from 256K to 1M on every membership tier.
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "kimi" }?
            .models.first { $0.modelId == "kimi-k2.8-preview" }
        #expect(row?.label == "K2.8 Preview")
        #expect(row?.contextWindow == 1_048_576)
    }

    @Test("kimi kimi-k2.7-code-highspeed: exact 262_144 / displayed 256k")
    func kimiK27CodeHighspeed() {
        // Highspeed stayed on K2.7 and kept its 256K window when the standard
        // route moved, which is why it is a row rather than a speed tier.
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "kimi" }?
            .models.first { $0.modelId == "kimi-k2.7-code-highspeed" }
        #expect(row?.label == "K2.7 Code Highspeed")
        #expect(row?.contextWindow == 262_144)
        #expect(row?.formatted == "256k")
    }

    @Test("kimi kimi-k3.1-pro: official fixed 1M window")
    func kimiK31Pro() {
        // K3.1 Pro replaced both K3 routes on 2026-10-27; mirrors the desktop
        // row and its official 1_048_576 window.
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "kimi" }?
            .models.first { $0.modelId == "kimi-k3.1-pro" }
        #expect(row != nil)
        #expect(row?.label == "K3.1 Pro")
        #expect(row?.contextWindow == 1_048_576)
        #expect(row?.formatted == "1.0M")
    }

    @Test("kimi group mirrors the current picker rows (K2.8, Highspeed, K3.1 Pro)")
    func kimiGroupMirrorsPickerRows() {
        let groups = ModelContextLengths.buildGroups()
        let kimiModels = groups.first { $0.provider == "kimi" }?.models ?? []
        #expect(
            kimiModels.map(\.modelId) == [
                "kimi-k2.8-preview", "kimi-k2.7-code-highspeed", "kimi-k3.1-pro",
            ])
    }

    // MARK: - Grok group

    @Test("grok grok-4.6: 500_000 / 500k")
    func grok46() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "grok" }?
            .models.first { $0.modelId == "grok-4.6" }
        #expect(row != nil)
        #expect(row?.label == "Grok 4.6 Fast")
        #expect(row?.contextWindow == 500_000)
        #expect(row?.formatted == "500k")
    }

    @Test("grok grok-4.5: 500_000 / 500k")
    func grok45() {
        // The retained Grok 4.5 catalogue row remains 500k; its legacy aliases
        // also remain available in ContextWindows.
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "grok" }?
            .models.first { $0.modelId == "grok-4.5" }
        #expect(row?.contextWindow == 500_000)
        #expect(row?.formatted == "500k")
    }

    // MARK: - Gemini group

    @Test("gemini group contains 'pro' (1_048_576 / 1.0M)")
    func geminiProPresent() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "gemini" }?
            .models.first { $0.modelId == "pro" }
        #expect(row != nil)
        #expect(row?.contextWindow == 1_048_576)
        #expect(row?.formatted == "1.0M")
    }

    @Test("gemini group contains 'flash-lite' (200_000 / 200k)")
    func geminiFlashLitePresent() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "gemini" }?
            .models.first { $0.modelId == "flash-lite" }
        #expect(row != nil)
        #expect(row?.contextWindow == 200_000)
        #expect(row?.formatted == "200k")
    }

    @Test("gemini 'auto' alias is excluded from the group")
    func geminiAutoExcluded() {
        let groups = ModelContextLengths.buildGroups()
        let hasAuto = groups.first { $0.provider == "gemini" }?
            .models.contains { $0.modelId == "auto" } ?? false
        #expect(!hasAuto)
    }

    // MARK: - AntiGravity group

    @Test("antigravity gemini-api:gemini-2.5-pro: 1_048_576 / 1.0M")
    func antigravityGemini25Pro() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "antigravity" }?
            .models.first { $0.modelId == "gemini-api:gemini-2.5-pro" }
        #expect(row != nil)
        #expect(row?.label == "Gemini 2.5 Pro (API)")
        #expect(row?.contextWindow == 1_048_576)
        #expect(row?.formatted == "1.0M")
    }

    @Test("antigravity lists Gemini 4 API families ahead of the older API models")
    func antigravityGroupMirrorsPickerRows() {
        let groups = ModelContextLengths.buildGroups()
        let models = groups.first { $0.provider == "antigravity" }?.models ?? []
        #expect(models.map(\.modelId) == [
            "gemini-api:gemini-4-argon",
            "gemini-api:gemini-4-neon",
            "gemini-api:gemini-4-carbon",
            "gemini-api:gemini-4-hydrogen",
            "gemini-api:gemini-2.5-pro",
            "gemini-api:gemini-2.5-flash",
            "gemini-api:gemini-2.5-flash-lite",
            "gemini-api:gemini-2.0-flash",
        ])
        #expect(models.prefix(4).map(\.contextWindow) == Array(repeating: 1_048_576, count: 4))
    }

    // MARK: - Mistral group

    @Test("mistral medium-3.5 leads (Vibe 2.25 seat default): 262_144 / 262k")
    func mistralMedium35() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "mistral" }?
            .models.first { $0.modelId == "mistral-medium-3.5" }
        #expect(row != nil)
        #expect(row?.label == "Mistral Medium 3.5")
        #expect(row?.contextWindow == 262_144)
        #expect(row?.formatted == "262k")
    }

    @Test("mistral group is BARE seat ids only, never Pi's mistral/<model> wire ids")
    func mistralGroupMirrorsPickerRows() {
        let groups = ModelContextLengths.buildGroups()
        let models = groups.first { $0.provider == "mistral" }?.models ?? []
        // `glm-5-3` (Vibe subscription) joined 2026-09-21 beside the earlier
        // API-key `zai-glm-5-3` (2026-09-18). Both are bare seat ids, which is
        // what this guard is about. The `zai-` prefix keeps the API row off
        // Devin's identically-named glm-5-3. API-key Mistral Large 4 joined
        // 2026-10-06, in the same slot as the desktop picker.
        #expect(models.map(\.modelId) == [
            "mistral-medium-3.5", "glm-5-2", "glm-5-3", "mistral-large-4", "zai-glm-5-3",
            "zai-glm-5-4",
        ])
        #expect(!models.contains { $0.modelId.hasPrefix("mistral/") })
        #expect(models.first { $0.modelId == "zai-glm-5-4" }?.contextWindow == 1_000_000)
    }

    @Test("mistral large 4 shows the API's 524_288 window: 524k")
    func mistralLarge4() {
        let groups = ModelContextLengths.buildGroups()
        let row = groups.first { $0.provider == "mistral" }?
            .models.first { $0.modelId == "mistral-large-4" }
        #expect(row?.label == "Mistral Large 4")
        #expect(row?.contextWindow == 524_288)
        #expect(row?.formatted == "524k")
    }

    // MARK: - Pi group

    @Test("pi group carries exactly one Xiaomi row: the V2.6 Pro (SGP) flagship at 1_048_576 / 1.0M")
    func piXiaomiFlagshipRow() {
        // One flagship row per BYOK upstream by design (`options(for: "pi")`).
        // Xiaomi's current flagship is V2.6 Pro (released 2026-09-22); V2.5 Pro
        // is legacy until its 2026-10-21 sunset, so the row must not slide back
        // to it — and a dropped row must not read as "no Xiaomi rows to check",
        // which is why the whole filtered list is pinned, not a first-match.
        let piRows =
            ModelContextLengths.buildGroups()
            .first(where: { $0.provider == "pi" })?
            .models ?? []
        let xiaomiRows = piRows.filter { $0.modelId.hasPrefix("xiaomi-token-plan-") }
        #expect(xiaomiRows.map(\.modelId) == ["xiaomi-token-plan-sgp/mimo-v2.6-pro"])
        let row = xiaomiRows.first
        #expect(row?.label == "MiMo V2.6 Pro (SGP)")
        #expect(row?.contextWindow == 1_048_576)
        #expect(row?.formatted == "1.0M")
    }

    @Test("pi group lists Space Bunny Alpha once at 1_000_000 / 1.0M")
    func piSpaceBunnyAlphaRow() {
        // The desktop derives this list from the ensemble catalogue; the phone
        // hand-lists it, so a new OpenRouter route has to be added here too. The
        // filtered list is pinned rather than a first-match, so a dropped row
        // reds instead of reading as "nothing to check".
        let piRows =
            ModelContextLengths.buildGroups()
            .first(where: { $0.provider == "pi" })?
            .models ?? []
        let rows = piRows.filter { $0.modelId == "openrouter/stealth/space-bunny-alpha" }
        #expect(rows.map(\.label) == ["Space Bunny Alpha"])
        let row = rows.first
        #expect(row?.contextWindow == 1_000_000)
        #expect(row?.formatted == "1.0M")
    }

    @Test("pi group lists the 2026-10 OpenRouter routes once each with their windows")
    func piOctober2026OpenRouterRows() {
        let piRows =
            ModelContextLengths.buildGroups()
            .first(where: { $0.provider == "pi" })?
            .models ?? []
        let expected: [(id: String, label: String, window: Int, formatted: String)] = [
            (
                id: "openrouter/unbiased/pareto-26.10-preview",
                label: "Pareto 26.10 Preview", window: 1_048_576, formatted: "1.0M"
            ),
            (
                id: "openrouter/inclusionai/ling-3.1-flash",
                label: "Ling 3.1 Flash", window: 262_144, formatted: "262k"
            ),
            (
                id: "openrouter/apodex/apodex-1.1-mini:free",
                label: "Apodex 1.1 Mini", window: 262_144, formatted: "262k"
            ),
        ]
        for entry in expected {
            // The filtered list is pinned, so a dropped row reds.
            let rows = piRows.filter { $0.modelId == entry.id }
            #expect(rows.map(\.label) == [entry.label])
            #expect(rows.first?.contextWindow == entry.window)
            #expect(rows.first?.formatted == entry.formatted)
        }
    }

    // MARK: - Provider order

    @Test("buildGroups() default: order is gemini/codex/claude/kimi/grok/cursor/antigravity/pi/mistral, no ollama")
    func defaultProviderOrder() {
        let groups = ModelContextLengths.buildGroups()
        let providers = groups.map(\.provider)
        #expect(providers == [
            "gemini", "codex", "claude", "kimi", "grok", "cursor",
            "antigravity", "pi", "mistral",
        ])
    }

    // MARK: - Ollama inclusion

    @Test("buildGroups(includeOllama: true): last group is ollama")
    func ollamaLast() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        #expect(groups.last?.provider == "ollama")
    }

    @Test("ollama qwen3:4b-instruct: 262_144 / 262k")
    func ollamaQwen3() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        let row = groups.first { $0.provider == "ollama" }?
            .models.first { $0.modelId == "qwen3:4b-instruct" }
        #expect(row?.contextWindow == 262_144)
        #expect(row?.formatted == "262k")
    }

    @Test("ollama gpt-oss:20b: 131_072 / 131k (explicit byModel entry, not the 262k fallback)")
    func ollamaGptOss20b() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        let row = groups.first { $0.provider == "ollama" }?
            .models.first { $0.modelId == "gpt-oss:20b" }
        #expect(row?.contextWindow == 131_072)
        #expect(row?.formatted == "131k")
    }

    @Test("ollama lfm2.5:8b: 128_000 / 128k")
    func ollamaLfm25() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        let row = groups.first { $0.provider == "ollama" }?
            .models.first { $0.modelId == "lfm2.5:8b" }
        #expect(row?.label == "LFM 2.5 (8B-A1B)")
        // A round 128k, not 128Ki — corrected against the daemon 2026-07-30.
        #expect(row?.contextWindow == 128_000)
        #expect(row?.formatted == "128k")
    }

    @Test("ollama ornith:35b: 262_144 / 262k")
    func ollamaOrnith35b() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        let row = groups.first { $0.provider == "ollama" }?
            .models.first { $0.modelId == "ornith:35b" }
        #expect(row?.label == "Ornith 1.0 (35B Param)")
        #expect(row?.contextWindow == 262_144)
        #expect(row?.formatted == "262k")
    }

    @Test("ollama ornith-1.5:35b: 262_144 / 262k")
    func ollamaOrnith15_35b() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        let row = groups.first { $0.provider == "ollama" }?
            .models.first { $0.modelId == "ornith-1.5:35b" }
        #expect(row?.label == "Ornith 1.5 (35B Param)")
        #expect(row?.contextWindow == 262_144)
        #expect(row?.formatted == "262k")
    }

    @Test("ollama laguna-xs-2.1:q8_0: 262_144 / 262k")
    func ollamaLagunaXs21Q8() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        let row = groups.first { $0.provider == "ollama" }?
            .models.first { $0.modelId == "laguna-xs-2.1:q8_0" }
        #expect(row?.label == "Laguna XS 2.1 (33B-A3B Q8)")
        #expect(row?.contextWindow == 262_144)
        #expect(row?.formatted == "262k")
    }

    @Test("ollama qwen3.5:4b: 262_144 / 262k")
    func ollamaQwen35_4b() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        let row = groups.first { $0.provider == "ollama" }?
            .models.first { $0.modelId == "qwen3.5:4b" }
        #expect(row?.label == "Qwen 3.5 (4B Param)")
        #expect(row?.contextWindow == 262_144)
        #expect(row?.formatted == "262k")
    }

    @Test("ollama devstral-small-2:24b: 393_216 / 393k")
    func ollamaDevstralSmall2() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        let row = groups.first { $0.provider == "ollama" }?
            .models.first { $0.modelId == "devstral-small-2:24b" }
        #expect(row?.label == "Devstral Small 2 (24B Param)")
        #expect(row?.contextWindow == 393_216)
        #expect(row?.formatted == "393k")
    }

    @Test("ollama ministral-3:14b: 262_144 / 262k")
    func ollamaMinistral3() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        let row = groups.first { $0.provider == "ollama" }?
            .models.first { $0.modelId == "ministral-3:14b" }
        #expect(row?.label == "Ministral 3 (14B Param)")
        #expect(row?.contextWindow == 262_144)
        #expect(row?.formatted == "262k")
    }

    @Test("ollama lightweight catalogue uses verified labels and runtime windows")
    func ollamaLightweightCatalogue() {
        let models = ModelContextLengths.buildGroups(includeOllama: true)
            .first { $0.provider == "ollama" }?.models ?? []
        let expected: [String: (label: String, window: Int)] = [
            "ministral-3:3b": ("Ministral 3 (3B Param)", 262_144),
            "granite4:3b": ("Granite 4.0 (3B Param)", 131_072),
            "qwen3.5:2b": ("Qwen 3.5 (2B Param)", 262_144),
            "deepseek-r1:1.5b": ("R1 (1.5B Param)", 131_072),
            "nemotron-3-nano:4b": ("Nemotron 3 Nano (4B Param)", 262_144),
            "lfm2.5-thinking:1.2b": ("LFM 2.5 Thinking (1.2B Param)", 128_000),
            "gemma3:4b": ("Gemma 3 (4B Param)", 131_072),
        ]
        for (modelId, value) in expected {
            let row = models.first { $0.modelId == modelId }
            #expect(row?.label == value.label)
            #expect(row?.contextWindow == value.window)
        }
    }

    @Test("ollama six-model catalogue uses verified labels and daemon windows")
    func ollamaSixModelCatalogue() {
        let models = ModelContextLengths.buildGroups(includeOllama: true)
            .first { $0.provider == "ollama" }?.models ?? []

        func row(_ id: String) -> ModelContextLengthRow? {
            models.first { $0.modelId == id }
        }

        #expect(row("llama3.1:8b")?.contextWindow == 131_072)
        #expect(row("deepseek-r1:8b")?.label == "R1 (8B Param)")
        #expect(row("rnj-1")?.contextWindow == 32_768)
        #expect(row("glm-4.7-flash:q4_K_M")?.contextWindow == 202_752)
        #expect(row("north-mini-code-1.0:q4_K_M")?.contextWindow == 500_000)
        #expect(row("north-mini-code-1.0:q4_K_M")?.formatted == "500k")
        #expect(
            row("nemotron-3.5-lightning:30b-mlx")?.label
                == "Nemotron 3.5 Lightning (30B-MLX)")
        #expect(row("nemotron-3.5-lightning:30b-mlx")?.contextWindow == 262_144)
        #expect(row("qwen3.8:27b-mlx")?.label == "Qwen 3.8 (27B-MLX)")
        #expect(row("qwen3.8:27b-mlx")?.contextWindow == 262_144)
        #expect(
            row("qwen3.8-flash-next:125b-mlx")?.label == "Qwen 3.8 Flash Next (125B-MLX)")
        #expect(row("qwen3.8-flash-next:125b-mlx")?.contextWindow == 262_144)
        #expect(
            row("mistral-medium-3.5:128b")?.label == "Mistral Medium 3.5 (128B Param)")
        #expect(row("mistral-medium-3.5:128b")?.contextWindow == 262_144)
        #expect(row("granite4.2:3b")?.contextWindow == 131_072)
        #expect(row("granite4.2:8b")?.contextWindow == 131_072)
        #expect(row("granite4.2:30b")?.contextWindow == 131_072)
        #expect(row("muse-glimmer:30b-mlx")?.label == "Muse Glimmer (30B-MLX)")
        #expect(row("muse-glimmer:30b-mlx")?.contextWindow == 131_072)
        #expect(row("llama3.2:3b")?.contextWindow == 131_072)
    }

    // MARK: - excludeProviders

    @Test("excludeProviders: [\"gemini\"] drops gemini; codex & claude present")
    func excludeGemini() {
        let groups = ModelContextLengths.buildGroups(excludeProviders: ["gemini"])
        let providers = groups.map(\.provider)
        #expect(!providers.contains("gemini"))
        #expect(providers.contains("codex"))
        #expect(providers.contains("claude"))
    }

    @Test("buildGroups(includeOllama: true, excludeProviders: [\"gemini\"]) — iOS Settings config")
    func iOSSettingsConfig() {
        let groups = ModelContextLengths.buildGroups(
            includeOllama: true,
            excludeProviders: ["gemini"]
        )
        let providers = groups.map(\.provider)
        #expect(!providers.contains("gemini"))
        #expect(providers.contains("ollama"))
        #expect(providers.last == "ollama")
    }

    // MARK: - Completeness

    @Test("every row has non-empty formatted and contextWindow > 0 across all providers")
    func allRowsValid() {
        let groups = ModelContextLengths.buildGroups(includeOllama: true)
        for group in groups {
            for row in group.models {
                #expect(row.contextWindow > 0, "provider \(group.provider) model \(row.modelId) has zero window")
                #expect(!row.formatted.isEmpty, "provider \(group.provider) model \(row.modelId) has empty formatted")
            }
        }
    }
}
