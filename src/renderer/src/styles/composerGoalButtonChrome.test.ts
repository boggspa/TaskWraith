import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const composerSource = readFileSync(
  join(process.cwd(), 'src/renderer/src/components/Composer.tsx'),
  'utf8'
)

describe('desktop composer telemetry', () => {
  it('omits the standalone Goal and Plan controls', () => {
    expect(composerSource).toContain('composer-telemetry-cluster')
    expect(composerSource).not.toContain('composer-goal-button')
    expect(composerSource).not.toContain('composer-goal-popover')
    expect(composerSource).not.toContain('<ComposerPlanPopoverButton')
  })

  it('continues to mount the plan import review card', () => {
    expect(composerSource).toContain('<ComposerPlanImportCard')
  })
})
