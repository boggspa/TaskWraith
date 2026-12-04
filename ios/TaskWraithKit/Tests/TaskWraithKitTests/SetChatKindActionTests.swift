import Foundation
import Testing

@testable import TaskWraithKit

@Suite("setChatKind bridge action")
struct SetChatKindActionTests {
    private func payload(_ params: [String: Any]) throws -> [String: Any] {
        let base64 = try #require(params["payloadBase64"] as? String)
        let data = try #require(Data(base64Encoded: base64))
        return try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    @Test("setChatKind encodes solo to ensemble seed participant")
    func encodesEnsembleToggle() throws {
        let seed: [String: Any] = [
            "id": "ensemble-seed-claude-1",
            "provider": "claude",
            "enabled": true,
            "role": "Claude",
            "order": 1,
            "model": "cli-default",
        ]
        let params = BridgeAction.setChatKind(
            workspaceId: "ws-1",
            threadId: "t-1",
            targetKind: "ensemble",
            seedParticipant: seed)
        let payload = try payload(params)
        #expect(payload["kind"] as? String == "setChatKind")
        #expect(payload["targetKind"] as? String == "ensemble")
        #expect(payload["threadId"] as? String == "t-1")
        let encodedSeed = try #require(payload["seedParticipant"] as? [String: Any])
        #expect(encodedSeed["provider"] as? String == "claude")
    }

    @Test("setChatKind encodes ensemble to solo canonical provider")
    func encodesSoloToggle() throws {
        let params = BridgeAction.setChatKind(
            workspaceId: "ws-1",
            threadId: "t-1",
            targetKind: "single",
            canonicalProvider: "codex")
        let payload = try payload(params)
        #expect(payload["targetKind"] as? String == "single")
        #expect(payload["canonicalProvider"] as? String == "codex")
        #expect(payload["seedParticipant"] == nil)
    }

    @Test("setChatKind forwards the selected collaboration mode")
    func encodesCollaborationMode() throws {
        for mode in ["panel", "team"] {
            let action = BridgeAction.setChatKind(
                workspaceId: "ws-1", threadId: "t-1", targetKind: "ensemble",
                collaborationMode: mode)
            #expect(try payload(action)["collaborationMode"] as? String == mode)
        }
    }

    @Test("ensemble state decodes Team and legacy Panel")
    func decodesCollaborationMode() throws {
        let decoder = JSONDecoder()
        let team = try decoder.decode(RemoteEnsembleState.self, from: Data(#"{"collaborationMode":"team"}"#.utf8))
        let legacy = try decoder.decode(RemoteEnsembleState.self, from: Data(#"{}"#.utf8))
        #expect(team.collaborationMode == "team")
        #expect(legacy.collaborationMode == nil)
    }

    @Test("thread permission is encoded and old values remain readable")
    func threadPermission() throws {
        let action = BridgeAction.setChatKind(
            workspaceId: "ws-1", threadId: "t-1", targetKind: "ensemble",
            threadPermissionPresetId: "workspace_write")
        #expect(try payload(action)["threadPermissionPresetId"] as? String == "workspace_write")
        let decoder = JSONDecoder()
        let full = try decoder.decode(RemoteEnsembleState.self, from: Data(#"{"threadPermissionPresetId":"full_access"}"#.utf8))
        let legacy = try decoder.decode(RemoteEnsembleState.self, from: Data(#"{}"#.utf8))
        #expect(full.threadPermissionPresetId == "full_access")
        #expect(legacy.threadPermissionPresetId == nil)
    }
}
