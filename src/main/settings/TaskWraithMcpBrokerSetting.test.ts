import { describe, expect, it } from 'vitest'
import {
  isTaskWraithMcpBrokerEnabled,
  isTaskWraithMcpBrokerManagedLocked,
  migrateTaskWraithMcpBrokerSetting,
  resolveManagedPolicyTaskWraithMcpBrokerEnabled
} from './TaskWraithMcpBrokerSetting'

describe('TaskWraithMcpBrokerSetting', () => {
  describe('migrateTaskWraithMcpBrokerSetting (Option B — C1 + C1b matrix)', () => {
    it('defaults brand-new installs (no settings.json, no key) to true without arming the upgrade notice', () => {
      const result = migrateTaskWraithMcpBrokerSetting({}, { hasExistingSettingsFile: false })
      expect(result).toEqual({
        changed: false,
        taskWraithMcpBrokerEnabled: true,
        taskWraithMcpBrokerAutoEnabledNoticePending: false
      })
    })

    it('flips existing non-Gemini users with legacy geminiMcpBridgeEnabled: false to true and arms the one-time notice (C1)', () => {
      const result = migrateTaskWraithMcpBrokerSetting(
        {
          geminiMcpBridgeEnabled: false,
          geminiMcpBridgeLastStatus: { installed: false, enabled: false }
        },
        { hasExistingSettingsFile: true }
      )
      expect(result).toEqual({
        changed: true,
        taskWraithMcpBrokerEnabled: true,
        taskWraithMcpBrokerAutoEnabledNoticePending: true
      })
    })

    it('flips existing settings.json missing both keys to true and arms the one-time notice (C1)', () => {
      const result = migrateTaskWraithMcpBrokerSetting({}, { hasExistingSettingsFile: true })
      expect(result).toEqual({
        changed: true,
        taskWraithMcpBrokerEnabled: true,
        taskWraithMcpBrokerAutoEnabledNoticePending: true
      })
    })

    it('preserves enabled=true without arming the notice when legacy geminiMcpBridgeEnabled was already true', () => {
      const result = migrateTaskWraithMcpBrokerSetting(
        {
          geminiMcpBridgeEnabled: true,
          geminiMcpBridgeLastStatus: { installed: true, enabled: true }
        },
        { hasExistingSettingsFile: true }
      )
      expect(result).toEqual({
        changed: true,
        taskWraithMcpBrokerEnabled: true,
        taskWraithMcpBrokerAutoEnabledNoticePending: false
      })
    })

    it('preserves explicit legacy Gemini opt-out when installed === true && geminiMcpBridgeEnabled === false (C1b)', () => {
      const result = migrateTaskWraithMcpBrokerSetting(
        {
          geminiMcpBridgeEnabled: false,
          geminiMcpBridgeLastStatus: { installed: true, enabled: false }
        },
        { hasExistingSettingsFile: true }
      )
      expect(result).toEqual({
        changed: true,
        taskWraithMcpBrokerEnabled: false,
        taskWraithMcpBrokerAutoEnabledNoticePending: false
      })
    })

    it('preserves explicit post-migration settings without re-triggering migration or notice', () => {
      expect(
        migrateTaskWraithMcpBrokerSetting(
          {
            taskWraithMcpBrokerEnabled: false,
            taskWraithMcpBrokerAutoEnabledNoticePending: true,
            geminiMcpBridgeEnabled: false
          },
          { hasExistingSettingsFile: true }
        )
      ).toEqual({
        changed: false,
        taskWraithMcpBrokerEnabled: false,
        taskWraithMcpBrokerAutoEnabledNoticePending: false
      })

      expect(
        migrateTaskWraithMcpBrokerSetting(
          {
            taskWraithMcpBrokerEnabled: true,
            taskWraithMcpBrokerAutoEnabledNoticePending: true,
            geminiMcpBridgeEnabled: false
          },
          { hasExistingSettingsFile: true }
        )
      ).toEqual({
        changed: false,
        taskWraithMcpBrokerEnabled: true,
        taskWraithMcpBrokerAutoEnabledNoticePending: true
      })

      expect(
        migrateTaskWraithMcpBrokerSetting(
          {
            taskWraithMcpBrokerEnabled: true,
            taskWraithMcpBrokerAutoEnabledNoticePending: false,
            geminiMcpBridgeEnabled: false
          },
          { hasExistingSettingsFile: true }
        )
      ).toEqual({
        changed: false,
        taskWraithMcpBrokerEnabled: true,
        taskWraithMcpBrokerAutoEnabledNoticePending: false
      })
    })
  })

  describe('isTaskWraithMcpBrokerEnabled', () => {
    it('prefers taskWraithMcpBrokerEnabled over legacy geminiMcpBridgeEnabled', () => {
      expect(
        isTaskWraithMcpBrokerEnabled({
          taskWraithMcpBrokerEnabled: true,
          geminiMcpBridgeEnabled: false
        })
      ).toBe(true)
      expect(
        isTaskWraithMcpBrokerEnabled({
          taskWraithMcpBrokerEnabled: false,
          geminiMcpBridgeEnabled: true
        })
      ).toBe(false)
    })

    it('falls back to legacy geminiMcpBridgeEnabled only when the new key is absent, and defaults empty settings to true', () => {
      expect(isTaskWraithMcpBrokerEnabled({ geminiMcpBridgeEnabled: false })).toBe(false)
      expect(isTaskWraithMcpBrokerEnabled({ geminiMcpBridgeEnabled: true })).toBe(true)
      expect(isTaskWraithMcpBrokerEnabled({})).toBe(true)
      expect(isTaskWraithMcpBrokerEnabled(undefined)).toBe(true)
    })
  })

  describe('Managed Policy precedence', () => {
    it('ensures policy false on either key always wins', () => {
      expect(resolveManagedPolicyTaskWraithMcpBrokerEnabled(undefined)).toBeUndefined()
      expect(resolveManagedPolicyTaskWraithMcpBrokerEnabled({})).toBeUndefined()
      expect(
        resolveManagedPolicyTaskWraithMcpBrokerEnabled({ geminiMcpBridgeEnabled: false })
      ).toBe(false)
      expect(
        resolveManagedPolicyTaskWraithMcpBrokerEnabled({ taskWraithMcpBrokerEnabled: false })
      ).toBe(false)
      expect(
        resolveManagedPolicyTaskWraithMcpBrokerEnabled({
          geminiMcpBridgeEnabled: false,
          taskWraithMcpBrokerEnabled: true
        })
      ).toBe(false)
      expect(
        resolveManagedPolicyTaskWraithMcpBrokerEnabled({
          geminiMcpBridgeEnabled: true,
          taskWraithMcpBrokerEnabled: false
        })
      ).toBe(false)
      expect(
        resolveManagedPolicyTaskWraithMcpBrokerEnabled({ taskWraithMcpBrokerEnabled: true })
      ).toBe(true)
      expect(resolveManagedPolicyTaskWraithMcpBrokerEnabled({ geminiMcpBridgeEnabled: true })).toBe(
        true
      )
    })

    it('treats locks or enforcements on either key as locking broker enablement', () => {
      expect(isTaskWraithMcpBrokerManagedLocked(null)).toBe(false)
      expect(isTaskWraithMcpBrokerManagedLocked({ lockedSettings: ['updateChannel'] })).toBe(false)
      expect(
        isTaskWraithMcpBrokerManagedLocked({ lockedSettings: ['geminiMcpBridgeEnabled'] })
      ).toBe(true)
      expect(
        isTaskWraithMcpBrokerManagedLocked({ lockedSettings: ['taskWraithMcpBrokerEnabled'] })
      ).toBe(true)
      expect(
        isTaskWraithMcpBrokerManagedLocked({ enforcedSettings: ['geminiMcpBridgeEnabled'] })
      ).toBe(true)
      expect(
        isTaskWraithMcpBrokerManagedLocked({ enforcedSettings: ['taskWraithMcpBrokerEnabled'] })
      ).toBe(true)
    })
  })
})
