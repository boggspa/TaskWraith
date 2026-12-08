import { describe, expect, it } from 'vitest'
import { shouldShowTranscriptLoadingShimmer } from './transcriptLoadingShimmer'

describe('shouldShowTranscriptLoadingShimmer', () => {
  it('shimmers a thread with content on record while no rows are painted', () => {
    expect(
      shouldShowTranscriptLoadingShimmer({
        currentChat: { messageCount: 240 },
        isWelcomeChat: false,
        renderedRowCount: 0
      })
    ).toBe(true)
  })

  it('shimmers a summary-only thread whose messages have not arrived yet', () => {
    expect(
      shouldShowTranscriptLoadingShimmer({
        currentChat: { summaryOnly: true, messageCount: 0 },
        isWelcomeChat: false,
        renderedRowCount: 0
      })
    ).toBe(true)
  })

  it('stops shimmering once rows are on screen', () => {
    expect(
      shouldShowTranscriptLoadingShimmer({
        currentChat: { messageCount: 240 },
        isWelcomeChat: false,
        renderedRowCount: 12
      })
    ).toBe(false)
  })

  it('yields to the stall notice when automatic recovery has failed', () => {
    expect(
      shouldShowTranscriptLoadingShimmer({
        currentChat: { summaryOnly: true, messageCount: 240 },
        isWelcomeChat: false,
        renderedRowCount: 0,
        hydrationFailed: true
      })
    ).toBe(false)
  })

  it('never shimmers the welcome surface', () => {
    expect(
      shouldShowTranscriptLoadingShimmer({
        currentChat: { summaryOnly: true, messageCount: 3 },
        isWelcomeChat: true,
        renderedRowCount: 0
      })
    ).toBe(false)
  })

  it('leaves a genuinely empty thread and no selection blank', () => {
    expect(
      shouldShowTranscriptLoadingShimmer({
        currentChat: { messageCount: 0 },
        isWelcomeChat: false,
        renderedRowCount: 0
      })
    ).toBe(false)
    expect(
      shouldShowTranscriptLoadingShimmer({
        currentChat: null,
        isWelcomeChat: false,
        renderedRowCount: 0
      })
    ).toBe(false)
  })
})
