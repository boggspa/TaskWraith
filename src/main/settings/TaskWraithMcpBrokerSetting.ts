import type { AppSettings, GeminiMcpBridgeStatus } from '../store/types'

export const TASKWRAITH_MCP_BROKER_ENABLED_DEFAULT = true

export interface TaskWraithMcpBrokerSettingView {
  taskWraithMcpBrokerEnabled?: boolean
  geminiMcpBridgeEnabled?: boolean
}

export interface TaskWraithMcpBrokerMigrationInput extends TaskWraithMcpBrokerSettingView {
  geminiMcpBridgeLastStatus?: Pick<GeminiMcpBridgeStatus, 'installed' | 'enabled'> | null
  taskWraithMcpBrokerAutoEnabledNoticePending?: boolean
}

export interface TaskWraithMcpBrokerMigrationResult {
  changed: boolean
  taskWraithMcpBrokerEnabled: boolean
  taskWraithMcpBrokerAutoEnabledNoticePending: boolean
}

export interface TaskWraithMcpBrokerManagedPolicyView {
  taskWraithMcpBrokerEnabled?: boolean
  geminiMcpBridgeEnabled?: boolean
}

export interface TaskWraithMcpBrokerManagedLockView {
  lockedSettings?: readonly string[]
  enforcedSettings?: readonly string[]
}

/**
 * Effective bundled TaskWraith MCP broker gate for live providers (Claude,
 * Codex, Grok, capability snapshots, scheduled occurrence seals).
 *
 * Production `AppStore.getSettings()` always populates
 * `taskWraithMcpBrokerEnabled` via `migrateTaskWraithMcpBrokerSetting`.
 * Falling back to `geminiMcpBridgeEnabled` only when the new key is absent
 * preserves isolated partial-settings unit test mocks while defaulting omitted
 * objects to `true`.
 */
export function isTaskWraithMcpBrokerEnabled(
  settings: TaskWraithMcpBrokerSettingView | null | undefined
): boolean {
  if (!settings) return TASKWRAITH_MCP_BROKER_ENABLED_DEFAULT
  if (typeof settings.taskWraithMcpBrokerEnabled === 'boolean') {
    return settings.taskWraithMcpBrokerEnabled
  }
  if (typeof settings.geminiMcpBridgeEnabled === 'boolean') {
    return settings.geminiMcpBridgeEnabled
  }
  return TASKWRAITH_MCP_BROKER_ENABLED_DEFAULT
}

/**
 * Option B migration (C1 + C1b):
 * - Brand-new installs (no key, no existing settings.json): enabled = true, notice = false.
 * - Existing settings.json lacking `taskWraithMcpBrokerEnabled`:
 *   - C1b: if legacy Gemini CLI registration was installed and explicitly disabled
 *     (`geminiMcpBridgeLastStatus?.installed === true && geminiMcpBridgeEnabled === false`),
 *     preserve enabled = false, notice = false.
 *   - Otherwise (C1): default enabled = true. If the effective pre-upgrade value was
 *     false (`geminiMcpBridgeEnabled !== true`), arm the one-time dismissible notice.
 * - Already migrated (`typeof taskWraithMcpBrokerEnabled === 'boolean'`): preserve exact
 *   stored value and only keep the notice pending while the broker remains enabled.
 */
export function migrateTaskWraithMcpBrokerSetting(
  stored: TaskWraithMcpBrokerMigrationInput | Partial<AppSettings>,
  options: { hasExistingSettingsFile?: boolean } = {}
): TaskWraithMcpBrokerMigrationResult {
  if (typeof stored.taskWraithMcpBrokerEnabled === 'boolean') {
    return {
      changed: false,
      taskWraithMcpBrokerEnabled: stored.taskWraithMcpBrokerEnabled,
      taskWraithMcpBrokerAutoEnabledNoticePending:
        stored.taskWraithMcpBrokerEnabled &&
        stored.taskWraithMcpBrokerAutoEnabledNoticePending === true
    }
  }

  const preserveLegacyGeminiOptOut =
    stored.geminiMcpBridgeLastStatus?.installed === true && stored.geminiMcpBridgeEnabled === false
  const taskWraithMcpBrokerEnabled = !preserveLegacyGeminiOptOut
  const hasExistingSettingsFile = Boolean(options.hasExistingSettingsFile)
  const flippedForExistingUser =
    hasExistingSettingsFile && taskWraithMcpBrokerEnabled && stored.geminiMcpBridgeEnabled !== true

  return {
    changed: hasExistingSettingsFile,
    taskWraithMcpBrokerEnabled,
    taskWraithMcpBrokerAutoEnabledNoticePending: flippedForExistingUser
  }
}

/**
 * Managed Policy precedence: an explicit `false` on EITHER
 * `taskWraithMcpBrokerEnabled` OR legacy `geminiMcpBridgeEnabled` always wins.
 */
export function resolveManagedPolicyTaskWraithMcpBrokerEnabled(
  policy: TaskWraithMcpBrokerManagedPolicyView | undefined
): boolean | undefined {
  if (!policy) return undefined
  if (policy.taskWraithMcpBrokerEnabled === false || policy.geminiMcpBridgeEnabled === false) {
    return false
  }
  if (policy.taskWraithMcpBrokerEnabled === true || policy.geminiMcpBridgeEnabled === true) {
    return true
  }
  return undefined
}

export function isTaskWraithMcpBrokerManagedLocked(
  snapshot: TaskWraithMcpBrokerManagedLockView | Record<string, unknown> | null | undefined
): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false
  const locked = Array.isArray((snapshot as TaskWraithMcpBrokerManagedLockView).lockedSettings)
    ? ((snapshot as TaskWraithMcpBrokerManagedLockView).lockedSettings as readonly string[])
    : []
  const enforced = Array.isArray((snapshot as TaskWraithMcpBrokerManagedLockView).enforcedSettings)
    ? ((snapshot as TaskWraithMcpBrokerManagedLockView).enforcedSettings as readonly string[])
    : []
  return (
    locked.includes('taskWraithMcpBrokerEnabled') ||
    locked.includes('geminiMcpBridgeEnabled') ||
    enforced.includes('taskWraithMcpBrokerEnabled') ||
    enforced.includes('geminiMcpBridgeEnabled')
  )
}
