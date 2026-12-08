export interface TranscriptLoadingShimmerChat {
  summaryOnly?: boolean
  messageCount?: number
  messages?: ReadonlyArray<unknown>
}

export interface TranscriptLoadingShimmerInput {
  /** Selected thread record; null when nothing is selected. */
  currentChat: TranscriptLoadingShimmerChat | null
  /** Welcome / new-chat surface owns the viewport; no transcript shimmer. */
  isWelcomeChat: boolean
  /** Rows the transcript is actually painting right now. */
  renderedRowCount: number
  /** Automatic recovery is exhausted; the stall notice owns the pane instead. */
  hydrationFailed?: boolean
}

/**
 * True when a selected thread has content on record but the transcript has
 * painted no rows yet, so the pane would otherwise sit blank while the
 * messages load or mount. A genuinely empty thread (no summary, no messages)
 * never shimmers, and neither does the welcome surface or a failed load.
 */
export function shouldShowTranscriptLoadingShimmer(input: TranscriptLoadingShimmerInput): boolean {
  if (input.isWelcomeChat || input.hydrationFailed || input.renderedRowCount > 0) return false
  const chat = input.currentChat
  if (!chat) return false
  return (
    chat.summaryOnly === true || (chat.messageCount ?? 0) > 0 || (chat.messages?.length ?? 0) > 0
  )
}
