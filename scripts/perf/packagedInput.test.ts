import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const load = createRequire(import.meta.url)
const { PNG } = load('pngjs')
const { readStreams, summary, visibleLatencies } = load('./packagedInput.cjs')
const { makeProfile, rendererSocket } = load('./packagedSession.cjs')
const { seedProfile } = load('./packagedProfile.cjs')
const region = { width: 20, height: 10, top: 0, bottom: 10, edges: [0, 10, 20], lightInk: true }

function frame(at: number, glyphs: number, caret = false, lightInk = true) {
  const image = new PNG({ width: region.width, height: region.height })
  for (let row = 0; row < image.height; row++) {
    for (let column = 0; column < image.width; column++) {
      const offset = (row * image.width + column) * 4
      const letter = column < glyphs * 10 && column % 10 < 6 && row >= 2 && row < 8
      const foreground = letter || (caret && column === glyphs * 10 + 2)
      image.data.fill(foreground === lightInk ? 235 : 36, offset, offset + 3)
      image.data[offset + 3] = 255
    }
  }
  return { at, data: PNG.sync.write(image).toString('base64') }
}

describe('packaged compositor pixel evidence', () => {
  const posts = [1500, 1750]

  it.each([true, false])('rejects a blinking caret and measures each glyph (light=%s)', (light) => {
    const frames = [
      frame(1450, 0, false, light),
      frame(1501, 0, true, light),
      frame(1525, 1, false, light),
      frame(1760, 1, true, light),
      frame(1812, 2, false, light)
    ]
    expect(visibleLatencies({ frames, posts, region: { ...region, lightInk: light } })).toEqual([
      25, 62
    ])
  })

  it('does not misattribute a delayed first character to the following key', () => {
    const frames = [frame(1450, 0), frame(1790, 1), frame(1900, 2)]
    expect(visibleLatencies({ frames, posts, region })).toEqual([290, 150])
  })

  it('reports echoes after two seconds as misses rather than fast samples', () => {
    const frames = [frame(1450, 0), frame(1555, 1), frame(3751, 2)]
    expect(summary(visibleLatencies({ frames, posts, region }))).toEqual({
      medianMs: 55,
      p95Ms: 55,
      missed: 1,
      probesMs: [55, null]
    })
    expect(() => summary([null, null])).toThrow('No visible key echoes')
  })

  it('rejects stale, missing and caret-only evidence', () => {
    const sample = (frames: ReturnType<typeof frame>[]) =>
      visibleLatencies({ frames, posts, region })
    expect(() => sample([frame(1470, 1), frame(1780, 2)])).toThrow('already visible')
    expect(() => sample([frame(1550, 1), frame(1790, 2)])).toThrow('Missing pre-key')
    expect(() => sample([frame(1300, 0), frame(1800, 1, true)])).toThrow('Insufficient')
    expect(() => sample([])).toThrow('Incomplete pixel evidence')
  })

  it('requires five live turns, not a replacement stream or a completed turn', () => {
    const turns = Array.from({ length: 5 }, () => ({ outcome: 'streaming', chunks: 10 }))
    const daemon = { turns: () => turns }
    expect(readStreams(daemon)).toEqual([10, 10, 10, 10, 10])
    turns[1].outcome = 'done'
    expect(() => readStreams(daemon)).toThrow('uninterrupted')
    turns.push({ outcome: 'streaming', chunks: 1 })
    expect(() => readStreams(daemon)).toThrow('uninterrupted')
  })
})

describe('isolated packaged input profile', () => {
  it('only seeds local, pinned, read-only probe chats in its own temporary profile', () => {
    const sandbox = makeProfile()
    const { home, profile, env } = sandbox
    try {
      expect(env.HOME).toBe(home)
      expect(env.CFFIXED_USER_HOME).toBe(home)
      expect(env.TASKWRAITH_HOST_REGISTRY_ROOT).toBe(join(home, '.taskwraith', 'hosts'))
      expect(env.ANTHROPIC_API_KEY).toBeUndefined()
      expect(() => seedProfile(sandbox, 'https://ollama.com')).toThrow('loopback')
      expect(readdirSync(profile)).toEqual([])
      seedProfile(sandbox, 'http://127.0.0.1:23129')
      const files = readdirSync(join(profile, 'chats'))
      expect(files).toHaveLength(5)
      for (const file of files) {
        const chat = JSON.parse(readFileSync(join(profile, 'chats', file), 'utf8'))
        expect(chat).toMatchObject({
          pinned: true,
          provider: 'ollama',
          workspacePath: join(home, 'sample'),
          providerMetadata: { customModel: 'scripted-llama:latest', approvalMode: 'plan' }
        })
      }
    } finally {
      sandbox.dispose()
    }
    expect(existsSync(home)).toBe(false)
  })

  it('requires one exact renderer on the verified loopback debugger', () => {
    const url = 'file:///Private/TaskWraith.app/Contents/Resources/app.asar/out/renderer/index.html'
    const socket = 'ws://127.0.0.1:23456/devtools/page/private'
    const page = { type: 'page', url, webSocketDebuggerUrl: socket }
    expect(rendererSocket([page], url, 23456)).toBe(socket)
    expect(rendererSocket([page], 'file:///other/index.html', 23456)).toBeNull()
    expect(() => rendererSocket([page, page], url, 23456)).toThrow('Unexpected')
    expect(() => rendererSocket([page], url, 13245)).toThrow('Unexpected')
  })
})
