/**
 * The user bubble's "sent" rim sweep (`userBubbleRimConfirm`, 1.9 s) confirms
 * a message the user just sent. It is a CSS animation, so it replays whenever
 * a bubble MOUNTS: every thread open, every thread switch and every
 * virtualized row remount used to sweep every visible user bubble again,
 * repainting the transcript at display rate for ~2 s after the open finished.
 *
 * The bubble now opts in with `is-send-confirm` only while the message itself
 * is fresh, judged by the message's own timestamp, so the confirm still plays
 * on send and old messages stay still.
 */

/** Sweep length (1.9 s) plus slack for the send round trip before first paint. */
export const USER_BUBBLE_SEND_CONFIRM_WINDOW_MS = 2_500

/** Tolerated clock skew for a timestamp slightly in the future. */
const FUTURE_SKEW_MS = 1_000

export function isFreshUserSend(
  timestamp: string | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!timestamp) return false
  const sentMs = Date.parse(timestamp)
  if (!Number.isFinite(sentMs)) return false
  const ageMs = nowMs - sentMs
  return ageMs >= -FUTURE_SKEW_MS && ageMs <= USER_BUBBLE_SEND_CONFIRM_WINDOW_MS
}
