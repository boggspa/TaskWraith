import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const cssDir = join(process.cwd(), 'src/renderer/src/assets/css')

/** Every `selector { … }` rule (comments stripped) whose body runs the sweep. */
function rulesRunningRimConfirm(): Array<{ file: string; selector: string }> {
  const found: Array<{ file: string; selector: string }> = []
  for (const file of readdirSync(cssDir).filter((name) => name.endsWith('.css'))) {
    const css = readFileSync(join(cssDir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rule = /([^{}]+)\{([^{}]*)\}/g
    let match: RegExpExecArray | null
    while ((match = rule.exec(css)) !== null) {
      if (/animation(?:-name)?\s*:[^;]*\buserBubbleRimConfirm\b/.test(match[2])) {
        found.push({ file, selector: match[1].trim() })
      }
    }
  }
  return found
}

describe('user bubble send-confirm sweep', () => {
  it('runs only on a bubble marked as just sent, never on every mount', () => {
    const rules = rulesRunningRimConfirm()
    expect(rules.length).toBeGreaterThan(0)
    for (const { selector } of rules) {
      for (const part of selector.split(',')) {
        expect(part).toContain('.is-send-confirm')
      }
    }
  })
})
