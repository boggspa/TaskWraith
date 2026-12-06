import { describe, expect, it } from 'vitest'
import {
  BOOT_UI_ARG_PREFIX,
  decodeBootUiSnapshotArg,
  encodeBootUiSnapshotArg,
  extractBootUiSnapshot
} from './bootUiSnapshot'

describe('bootUiSnapshot', () => {
  it('round-trips non-secret UI appearance settings through process argv and omits secrets', () => {
    const snapshot = extractBootUiSnapshot({
      themeAppearance: 'obsidian' as never,
      composerStyle: 'claude',
      appearanceMode: 'solid',
      funFxEnabled: false,
      funFxMode: 'off',
      activeProvider: 'ollama',
      claudeApiKey: 'sk-ant-secret-must-not-appear'
    })
    expect('claudeApiKey' in snapshot).toBe(false)

    const arg = encodeBootUiSnapshotArg(snapshot)
    expect(arg.startsWith(BOOT_UI_ARG_PREFIX)).toBe(true)
    expect(arg).not.toContain('sk-ant-secret')

    const decoded = decodeBootUiSnapshotArg(['electron', '--other-flag', arg])
    expect(decoded).toMatchObject({
      themeAppearance: 'obsidian',
      composerStyle: 'claude',
      appearanceMode: 'solid',
      funFxEnabled: false,
      funFxMode: 'off',
      activeProvider: 'ollama'
    })
  })

  it('returns null on missing or malformed boot arguments', () => {
    expect(decodeBootUiSnapshotArg(['electron'])).toBeNull()
    expect(decodeBootUiSnapshotArg([`${BOOT_UI_ARG_PREFIX}%%%not-json%%%`])).toBeNull()
  })
})
