import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('Team and Panel composer steering', () => {
  const source = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
  const steer = source.slice(
    source.indexOf('const handleSteer ='),
    source.indexOf("// Guard: if there's no active run for this chat")
  )

  it('dispatches directly without a chat-wide lock or queue fallback', () => {
    expect(steer).toContain("mode: 'steer'")
    expect(steer.match(/window\.api\.runEnsembleRound\(/g)).toHaveLength(1)
    expect(steer).not.toContain('ensembleSteerInFlightChatIdsRef')
  })

  it('restores the draft and reports a refused dispatch', () => {
    expect(steer).toMatch(
      /if \(!isAcceptedEnsembleSteerResult\(result\)\) \{\s*draftSubmission\?\.restoreIfUntouched\(\)/
    )
    expect(steer).toContain('content: refusal.message')
  })
})
