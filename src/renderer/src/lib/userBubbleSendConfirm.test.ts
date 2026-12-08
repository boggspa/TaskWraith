import { describe, expect, it } from 'vitest'
import { USER_BUBBLE_SEND_CONFIRM_WINDOW_MS, isFreshUserSend } from './userBubbleSendConfirm'

const NOW = Date.parse('2026-12-08T11:00:00.000Z')
const ago = (ms: number): string => new Date(NOW - ms).toISOString()

describe('isFreshUserSend', () => {
  it('confirms a message sent moments ago', () => {
    expect(isFreshUserSend(ago(0), NOW)).toBe(true)
    expect(isFreshUserSend(ago(150), NOW)).toBe(true)
    expect(isFreshUserSend(ago(USER_BUBBLE_SEND_CONFIRM_WINDOW_MS), NOW)).toBe(true)
  })

  it('leaves older messages still when a thread is opened or rows remount', () => {
    expect(isFreshUserSend(ago(USER_BUBBLE_SEND_CONFIRM_WINDOW_MS + 1), NOW)).toBe(false)
    expect(isFreshUserSend(ago(60_000), NOW)).toBe(false)
    expect(isFreshUserSend('2024-01-01T00:00:00.000Z', NOW)).toBe(false)
  })

  it('tolerates a little clock skew but not a far-future timestamp', () => {
    expect(isFreshUserSend(ago(-500), NOW)).toBe(true)
    expect(isFreshUserSend(ago(-5_000), NOW)).toBe(false)
  })

  it('never animates a message without a usable timestamp', () => {
    expect(isFreshUserSend(undefined, NOW)).toBe(false)
    expect(isFreshUserSend('', NOW)).toBe(false)
    expect(isFreshUserSend('not a date', NOW)).toBe(false)
  })
})
