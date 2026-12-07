import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ComposerVoiceInputButton,
  ComposerVoiceWaveform,
  appendComposerVoiceTranscript,
  encodeComposerVoiceWav,
  formatComposerVoiceElapsed
} from './ComposerVoiceInput'

describe('ComposerVoiceInput helpers', () => {
  it('normalizes dictated text before appending it to the composer draft', () => {
    expect(appendComposerVoiceTranscript('', '  Hello   world  ')).toBe('Hello world')
    expect(appendComposerVoiceTranscript('Existing', 'next phrase')).toBe('Existing next phrase')
    expect(appendComposerVoiceTranscript('Existing ', 'next phrase')).toBe(
      'Existing next phrase'
    )
    expect(appendComposerVoiceTranscript('Existing', '   ')).toBe('Existing')
  })

  it('formats elapsed recording time as m:ss', () => {
    expect(formatComposerVoiceElapsed(0)).toBe('0:00')
    expect(formatComposerVoiceElapsed(9_999)).toBe('0:09')
    expect(formatComposerVoiceElapsed(65_250)).toBe('1:05')
  })

  it('encodes native dictation samples as mono PCM WAV', () => {
    const wav = encodeComposerVoiceWav([new Float32Array([-1, 0, 1])], 16_000)
    expect(wav).not.toBeNull()
    const data = wav!
    const header = String.fromCharCode(...data.slice(0, 4))
    const format = String.fromCharCode(...data.slice(8, 12))
    const view = new DataView(data.buffer)

    expect(header).toBe('RIFF')
    expect(format).toBe('WAVE')
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(view.getUint32(40, true)).toBe(6)
    expect(view.getInt16(44, true)).toBe(-32768)
    expect(view.getInt16(46, true)).toBe(0)
    expect(view.getInt16(48, true)).toBe(32767)
  })
})

describe('ComposerVoiceInput markup', () => {
  it('renders the voice control as a composer control satellite', () => {
    const html = renderToStaticMarkup(
      <ComposerVoiceInputButton
        onCaptureStateChange={vi.fn()}
        onTranscript={vi.fn()}
      />
    )

    expect(html).toContain('data-composer-control="voice"')
    expect(html).toContain('composer-voice-btn')
    expect(html).toContain('composer-voice-chevron')
    expect(html).toContain('aria-label="Start voice dictation"')
    expect(html).toContain('aria-label="Select microphone"')
  })

  it('renders a clipped waveform strip with elapsed time', () => {
    const html = renderToStaticMarkup(
      <ComposerVoiceWaveform elapsedMs={14_000} levels={[0, 0.4, 0.8]} />
    )

    expect(html).toContain('composer-voice-overlay')
    expect(html).toContain('composer-voice-waveform-window')
    expect(html.match(/composer-voice-waveform-bar/g)?.length).toBe(3)
    expect(html).toContain('0:14')
  })
})

class VoiceTestNode extends EventTarget {
  readonly nodeType: number
  ownerDocument: VoiceTestDocument
  parentNode: VoiceTestNode | null = null
  childNodes: VoiceTestNode[] = []
  nodeValue = ''

  constructor(nodeType: number, ownerDocument: VoiceTestDocument) {
    super()
    this.nodeType = nodeType
    this.ownerDocument = ownerDocument
  }

  get firstChild(): VoiceTestNode | null {
    return this.childNodes[0] ?? null
  }

  appendChild<T extends VoiceTestNode>(node: T): T {
    node.parentNode = this
    this.childNodes.push(node)
    return node
  }

  removeChild<T extends VoiceTestNode>(node: T): T {
    this.childNodes = this.childNodes.filter((child) => child !== node)
    node.parentNode = null
    return node
  }

  insertBefore<T extends VoiceTestNode>(node: T, before: VoiceTestNode | null): T {
    if (!before) return this.appendChild(node)
    node.parentNode = this
    this.childNodes.splice(this.childNodes.indexOf(before), 0, node)
    return node
  }

  contains(target: VoiceTestNode | null): boolean {
    let cursor = target
    while (cursor) {
      if (cursor === this) return true
      cursor = cursor.parentNode
    }
    return false
  }

  get textContent(): string {
    return this.nodeType === 3
      ? this.nodeValue
      : this.childNodes.map((child) => child.textContent).join('')
  }

  set textContent(value: string) {
    this.childNodes = value ? [this.ownerDocument.createTextNode(value)] : []
  }

  dispatchEvent(event: Event): boolean {
    const accepted = super.dispatchEvent(event)
    if (event.bubbles && !event.cancelBubble && this.parentNode) {
      this.parentNode.dispatchEvent(event)
    }
    return accepted
  }
}

class VoiceTestElement extends VoiceTestNode {
  readonly nodeName: string
  readonly tagName: string
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml'
  readonly attributes = new Map<string, string>()
  readonly style: Record<string, string> = {}
  disabled = false
  type = ''
  title = ''

  constructor(tag: string, ownerDocument: VoiceTestDocument) {
    super(1, ownerDocument)
    this.nodeName = this.tagName = tag.toUpperCase()
  }

  get className(): string {
    return this.attributes.get('class') || ''
  }

  set className(value: string) {
    this.attributes.set('class', value)
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value))
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null
  }

  getBoundingClientRect() {
    return { left: 100, top: 200, right: 140, bottom: 230, width: 40, height: 30 }
  }

  findByClass(token: string): VoiceTestElement | null {
    if (this.className.split(/\s+/).includes(token)) return this
    for (const child of this.childNodes) {
      if (child instanceof VoiceTestElement) {
        const hit = child.findByClass(token)
        if (hit) return hit
      }
    }
    return null
  }
}

class VoiceTestDocument extends EventTarget {
  readonly nodeType = 9
  readonly documentElement = new VoiceTestElement('html', this)
  readonly body = new VoiceTestElement('body', this)
  activeElement: VoiceTestElement | null = null
  defaultView: unknown = null

  createElement(tag: string): VoiceTestElement {
    return new VoiceTestElement(tag, this)
  }

  createElementNS(_namespace: string, tag: string): VoiceTestElement {
    return this.createElement(tag)
  }

  createTextNode(value: string): VoiceTestNode {
    const node = new VoiceTestNode(3, this)
    node.nodeValue = value
    return node
  }
}

function reactProps(node: VoiceTestElement): Record<string, unknown> {
  const key = Object.keys(node).find((name) => name.startsWith('__reactProps$'))
  if (!key) throw new Error('Missing React props on element')
  return (node as unknown as Record<string, Record<string, unknown>>)[key]
}

function installVoiceTestDom(mediaDevices: {
  enumerateDevices: ReturnType<typeof vi.fn>
  getUserMedia: ReturnType<typeof vi.fn>
  addEventListener: ReturnType<typeof vi.fn>
  removeEventListener: ReturnType<typeof vi.fn>
}) {
  const document = new VoiceTestDocument()
  const windowObj = Object.assign(new EventTarget(), {
    document,
    innerWidth: 1200,
    HTMLElement: VoiceTestElement,
    HTMLIFrameElement: VoiceTestElement,
    setInterval: vi.fn(() => 1),
    clearInterval: vi.fn(),
    setTimeout: vi.fn(() => 1),
    clearTimeout: vi.fn(),
    requestAnimationFrame: vi.fn(() => 1),
    cancelAnimationFrame: vi.fn()
  })
  document.defaultView = windowObj
  vi.stubGlobal('window', windowObj)
  vi.stubGlobal('document', document)
  vi.stubGlobal('navigator', {
    language: 'en-US',
    mediaDevices
  })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.appendChild(container)
  return { document, windowObj, container }
}

describe('ComposerVoiceInput lazy microphone enumeration (P3-4A)', () => {
  let root: Root | null = null

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount()
      })
      root = null
    }
    vi.unstubAllGlobals()
  })

  it('does not call enumerateDevices or register devicechange on initial mount or unmount', async () => {
    const enumerateDevices = vi.fn(async () => [])
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] }))
    const addEventListener = vi.fn()
    const removeEventListener = vi.fn()
    const { container } = installVoiceTestDom({
      enumerateDevices,
      getUserMedia,
      addEventListener,
      removeEventListener
    })

    await act(async () => {
      root = createRoot(container as unknown as Element)
      root.render(
        <ComposerVoiceInputButton onCaptureStateChange={vi.fn()} onTranscript={vi.fn()} />
      )
    })

    expect(enumerateDevices).not.toHaveBeenCalled()
    expect(getUserMedia).not.toHaveBeenCalled()
    expect(addEventListener).not.toHaveBeenCalled()

    await act(async () => {
      root?.unmount()
      root = null
    })

    expect(removeEventListener).not.toHaveBeenCalled()
  })

  it('enumerates microphones and registers devicechange only when the mic picker is first opened', async () => {
    const listeners = new Map<string, Set<EventListener>>()
    const enumerateDevices = vi.fn(async () => [
      { kind: 'audioinput', deviceId: 'usb-mic', label: 'Studio USB Mic' }
    ])
    const stopTrack = vi.fn()
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] }))
    const addEventListener = vi.fn((type: string, cb: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(cb)
    })
    const removeEventListener = vi.fn((type: string, cb: EventListener) => {
      listeners.get(type)?.delete(cb)
    })
    const { container } = installVoiceTestDom({
      enumerateDevices,
      getUserMedia,
      addEventListener,
      removeEventListener
    })

    await act(async () => {
      root = createRoot(container as unknown as Element)
      root.render(
        <ComposerVoiceInputButton onCaptureStateChange={vi.fn()} onTranscript={vi.fn()} />
      )
    })

    expect(enumerateDevices).toHaveBeenCalledTimes(0)
    expect(addEventListener).toHaveBeenCalledTimes(0)

    const chevron = container.findByClass('composer-voice-chevron')
    expect(chevron).not.toBeNull()

    await act(async () => {
      ;(reactProps(chevron!).onClick as () => void)()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(enumerateDevices).toHaveBeenCalledTimes(1)
    expect(stopTrack).toHaveBeenCalledTimes(1)
    expect(addEventListener).toHaveBeenCalledTimes(1)
    expect(addEventListener).toHaveBeenCalledWith('devicechange', expect.any(Function))

    // Subsequent devicechange events refresh the list while mounted.
    await act(async () => {
      for (const cb of listeners.get('devicechange') || []) {
        cb(new Event('devicechange'))
      }
      await Promise.resolve()
    })
    expect(enumerateDevices).toHaveBeenCalledTimes(2)

    await act(async () => {
      root?.unmount()
      root = null
    })
    expect(removeEventListener).toHaveBeenCalledWith('devicechange', expect.any(Function))
    expect(listeners.get('devicechange')?.size || 0).toBe(0)
  })

  it('enumerates microphones and registers devicechange on first direct record click', async () => {
    const enumerateDevices = vi.fn(async () => [
      { kind: 'audioinput', deviceId: 'builtin', label: 'MacBook Pro Mic' }
    ])
    const stopTrack = vi.fn()
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] }))
    const addEventListener = vi.fn()
    const removeEventListener = vi.fn()
    const { container } = installVoiceTestDom({
      enumerateDevices,
      getUserMedia,
      addEventListener,
      removeEventListener
    })

    await act(async () => {
      root = createRoot(container as unknown as Element)
      root.render(
        <ComposerVoiceInputButton onCaptureStateChange={vi.fn()} onTranscript={vi.fn()} />
      )
    })

    expect(enumerateDevices).toHaveBeenCalledTimes(0)
    expect(addEventListener).toHaveBeenCalledTimes(0)

    const recordBtn = container.findByClass('composer-voice-btn')
    expect(recordBtn).not.toBeNull()

    await act(async () => {
      ;(reactProps(recordBtn!).onClick as () => void)()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(enumerateDevices).toHaveBeenCalledTimes(1)
    expect(addEventListener).toHaveBeenCalledTimes(1)
    expect(addEventListener).toHaveBeenCalledWith('devicechange', expect.any(Function))

    await act(async () => {
      root?.unmount()
      root = null
    })
    expect(removeEventListener).toHaveBeenCalledWith('devicechange', expect.any(Function))
  })
})
