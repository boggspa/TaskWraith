import Foundation
import TaskWraithKit

private let agyEfforts = ["low", "medium", "high", "xhigh", "max"]
private let agyEffortSuffixes = [
    ("extra-high", "xhigh"), ("extra_high", "xhigh"), ("extrahigh", "xhigh"),
    ("x-high", "xhigh"), ("x_high", "xhigh"),
] + agyEfforts.map { ($0, $0) }

private struct AgyModelVariant {
    let family: String
    let effort: String
    let model: ModelOption

    init?(_ model: ModelOption) {
        let id = model.id.lowercased()
        guard !id.hasPrefix("gemini-api:"),
            id != "gpt-oss-120b-medium",
            id != "antigravity-acp:gpt-oss-120b-medium",
            let (suffix, effort) = agyEffortSuffixes.first(where: { id.hasSuffix("-" + $0.0) })
        else { return nil }
        self.family = String(id.dropLast(suffix.count + 1))
        self.effort = effort
        self.model = model
    }

    var familyLabel: String {
        if let label = model.label,
            let suffix = [" (\(effort))", " (Extra High)", " (Extra)"].first(where: {
                label.lowercased().hasSuffix($0.lowercased())
            })
        {
            return String(label.dropLast(suffix.count))
        }
        let prefix = "antigravity-acp:"
        let name = family.hasPrefix(prefix) ? String(family.dropFirst(prefix.count)) : family
        return name.replacingOccurrences(
            of: "(?<=\\d)-(?=\\d)", with: ".", options: .regularExpression
        ).split(separator: "-").map { $0.capitalized }.joined(separator: " ")
    }
}

extension ProviderModelCatalog {
    func groupingAntigravityEfforts(selectedModelId: String?) -> Self {
        guard provider.lowercased() == "antigravity" else { return self }
        let variants = Dictionary(grouping: models.compactMap(AgyModelVariant.init), by: \.family)
        var emitted = Set<String>()
        let rows: [ModelOption] = models.compactMap { model in
            guard let member = AgyModelVariant(model), let family = variants[member.family] else {
                return model
            }
            guard emitted.insert(member.family).inserted else { return nil }
            let selected =
                family.first(where: { $0.model.id == selectedModelId })
                ?? family.first(where: { $0.model.isDefault == true && $0.model.disabled != true })
                ?? family.first(where: { $0.model.disabled != true })
                ?? member
            let efforts = agyEfforts.compactMap { effort -> ReasoningEffortOption? in
                let matches = family.filter { $0.effort == effort }
                guard let first = matches.first else { return nil }
                let disabled = matches.allSatisfy { $0.model.disabled == true }
                return ReasoningEffortOption(
                    reasoningEffort: effort, disabled: disabled,
                    disabledReason: disabled ? first.model.disabledReason : nil)
            }
            return ModelOption(
                id: selected.model.id, label: member.familyLabel,
                isDefault: family.contains { $0.model.isDefault == true },
                disabled: selected.model.disabled, disabledReason: selected.model.disabledReason,
                supportedReasoningEfforts: efforts, defaultReasoningEffort: selected.effort,
                contextWindow: selected.model.contextWindow)
        }
        return Self(provider: provider, models: rows)
    }

    func antigravityModelId(for currentId: String, effort: String) -> String? {
        guard provider.lowercased() == "antigravity",
            let current = models.first(where: { $0.id == currentId }).flatMap(AgyModelVariant.init)
        else { return nil }
        return models.compactMap(AgyModelVariant.init).first {
            $0.family == current.family && $0.effort == effort && $0.model.disabled != true
        }?.model.id
    }

    func antigravityEffort(for modelId: String?) -> String? {
        guard provider.lowercased() == "antigravity", let modelId else { return nil }
        return models.first(where: { $0.id == modelId }).flatMap(AgyModelVariant.init)?.effort
    }
}
