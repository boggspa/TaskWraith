import TaskWraithKit
import Testing

@testable import TaskWraithUI

@Suite("AntiGravity picker model variants")
struct AntigravityPickerModelsTests {
    @Test func groupsDiscoveredTagsAndRetainsTheExactSelectedId() {
        let catalog = ProviderModelCatalog(
            provider: "antigravity",
            models: [
                ModelOption(id: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)"),
                ModelOption(id: "gemini-4-hydrogen-xhigh", label: "Gemini 4 Hydrogen (XHigh)"),
                ModelOption(id: "gemini-api:gemini-4-hydrogen", label: "4 Hydrogen"),
                ModelOption(id: "gemini-4-hydrogen-low"),
                ModelOption(id: "gemini-4-hydrogen-medium"),
                ModelOption(id: "antigravity-acp:gemini-4-carbon-medium"),
                ModelOption(id: "antigravity-acp:gemini-4-carbon-high"),
                ModelOption(id: "antigravity-acp:gemini-4-carbon-low"),
            ])

        let rows = catalog.groupingAntigravityEfforts(
            selectedModelId: "gemini-4-hydrogen-xhigh"
        ).models
        #expect(
            rows.map(\.id) == [
                "gemini-4-hydrogen-xhigh", "gemini-api:gemini-4-hydrogen",
                "antigravity-acp:gemini-4-carbon-medium",
            ])
        #expect(rows.map(\.label) == ["Gemini 4 Hydrogen", "4 Hydrogen", "Gemini 4 Carbon"])
        #expect(
            rows[0].supportedReasoningEfforts?.map(\.reasoningEffort) == [
                "low", "medium", "high", "xhigh",
            ])
        #expect(rows[0].defaultReasoningEffort == "xhigh")
        #expect(rows[1].supportedReasoningEfforts == nil)
        #expect(
            rows[2].supportedReasoningEfforts?.map(\.reasoningEffort) == ["low", "medium", "high"])
        #expect(
            catalog.antigravityModelId(for: rows[0].id, effort: "low") == "gemini-4-hydrogen-low")
        #expect(catalog.antigravityModelId(for: rows[1].id, effort: "high") == nil)
        #expect(catalog.antigravityModelId(for: rows[2].id, effort: "xhigh") == nil)
        #expect(
            catalog.antigravityModelId(for: rows[2].id, effort: "high")
                == "antigravity-acp:gemini-4-carbon-high")
    }

    @Test func groupsNewSuffixSpellingsWithoutMixingRoutes() {
        let catalog = ProviderModelCatalog(provider: "antigravity", models: [
            ModelOption(id: "gemini-4-neon-low"),
            ModelOption(id: "gemini-4-neon-extra-high"),
            ModelOption(id: "gemini-4-neon-max"),
            ModelOption(id: "antigravity-acp:gemini-4-neon-high"),
            ModelOption(id: "gemini-api:gemini-4-neon-high"),
        ])
        let rows = catalog.groupingAntigravityEfforts(selectedModelId: "gemini-4-neon-max").models
        #expect(rows.map(\.id) == [
            "gemini-4-neon-max", "antigravity-acp:gemini-4-neon-high", "gemini-api:gemini-4-neon-high",
        ])
        #expect(rows[0].supportedReasoningEfforts?.map(\.reasoningEffort) == ["low", "xhigh", "max"])
        #expect(catalog.antigravityModelId(for: rows[0].id, effort: "xhigh") == "gemini-4-neon-extra-high")
    }

    @Test func keepsUnavailableEffortDisabledAndLeavesFixedModelsAlone() {
        let fixed = ModelOption(id: "gpt-oss-120b-medium", label: "GPT-OSS")
        let catalog = ProviderModelCatalog(
            provider: "antigravity",
            models: [
                ModelOption(
                    id: "gemini-4-neon-xhigh", disabled: true, disabledReason: "Plan required"),
                ModelOption(id: "gemini-4-neon-high"),
                fixed,
            ])
        let rows = catalog.groupingAntigravityEfforts(selectedModelId: nil).models
        #expect(rows.map(\.id) == ["gemini-4-neon-high", fixed.id])
        #expect(rows[0].supportedReasoningEfforts?.last?.disabled == true)
        #expect(catalog.antigravityModelId(for: rows[0].id, effort: "xhigh") == nil)
        #expect(rows[1] == fixed)
    }
}
