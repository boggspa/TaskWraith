import React, { memo, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSeasonalTouches } from '../hooks/useSeasonalTouches'
import {
  buildFrostStrokes,
  buildSnowBedPath,
  buildSnowFlakes,
  isPaintedStyle,
  pickSeasonalTargets,
  type SeasonalShellCandidate,
  type SeasonalShellRole
} from '../lib/seasonalTouches'

/**
 * SeasonalComposerDecor — mounts inside a `.composer-area` (or the Settings
 * preview's composer area) and lays three seasonal details over whichever
 * composer shell is active:
 *
 * 1. falling snow in a band just above the shell, with a "Hide snow" pill;
 * 2. a settled bed of snow resting on the shell's highest painted top edge;
 * 3. frost creeping in from the composer body's corners.
 *
 * It never reads a shell table: targets are picked from what the active shell
 * actually paints (see `pickSeasonalTargets`), so every existing shell — and
 * any shell added later — gets coherent placement without edits here. Shell
 * flavour (terminal's blocky snow, monochrome frost for Cursor/Grok, …) lives in
 * `49-seasonal-touches.css`, keyed off the nearest `[data-composer-style]`.
 *
 * Layout cost: one rAF-coalesced measurement of ≤ a handful of elements, run
 * only on resize, class/shell/theme changes, and transition ends — never per
 * keystroke. Every animation is CSS, so the window-idle pause and Reduce
 * Motion apply without extra wiring.
 */

const CANDIDATE_SELECTORS: ReadonlyArray<[SeasonalShellRole, string]> = [
  ['stack', '.composer-above-bar-stack'],
  ['above-bar', '.composer-above-bar'],
  ['surface', '.composer-surface'],
  ['inner-module', '.composer-inner-module'],
  ['textarea-wrap', '.composer-textarea-wrap']
]

interface DecorBox {
  left: number
  top: number
  width: number
  height: number
  radius: number
}

interface DecorGeometry {
  shell: string
  top: DecorBox | null
  body: (DecorBox & { radii: string }) | null
}

const px = (value: string): number => {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

const roundBox = (box: DecorBox): DecorBox => ({
  left: Math.round(box.left * 2) / 2,
  top: Math.round(box.top * 2) / 2,
  width: Math.round(box.width),
  height: Math.round(box.height),
  radius: Math.round(box.radius)
})

const sameBox = (a: DecorBox | null, b: DecorBox | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height &&
    a.radius === b.radius)

const sameGeometry = (a: DecorGeometry | null, b: DecorGeometry | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.shell === b.shell &&
    sameBox(a.top, b.top) &&
    sameBox(a.body, b.body) &&
    a.body?.radii === b.body?.radii)

function measureDecorGeometry(layer: HTMLElement): DecorGeometry | null {
  const area = layer.parentElement
  if (!area) return null
  const origin = layer.getBoundingClientRect()
  const elements = new Map<SeasonalShellCandidate, HTMLElement>()
  const candidates: SeasonalShellCandidate[] = []
  for (const [role, selector] of CANDIDATE_SELECTORS) {
    for (const element of Array.from(area.querySelectorAll<HTMLElement>(selector))) {
      if (element.closest('.seasonal-composer-decor')) continue
      const rect = element.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) continue
      const style = window.getComputedStyle(element)
      const candidate: SeasonalShellCandidate = {
        role,
        rect: {
          left: rect.left - origin.left,
          top: rect.top - origin.top,
          width: rect.width,
          height: rect.height
        },
        painted: isPaintedStyle(style),
        radius: Math.min(rect.height / 2, px(style.borderTopRightRadius))
      }
      candidates.push(candidate)
      elements.set(candidate, element)
    }
  }
  const targets = pickSeasonalTargets(candidates)
  const shell =
    layer.closest('[data-composer-style]')?.getAttribute('data-composer-style') || 'default'
  let body: DecorGeometry['body'] = null
  if (targets.body) {
    const element = elements.get(targets.body)
    const style = element ? window.getComputedStyle(element) : null
    const half = targets.body.rect.height / 2
    const corner = (value: string | undefined): string =>
      `${Math.min(half, px(value ?? '0')).toFixed(1)}px`
    body = {
      ...roundBox({ ...targets.body.rect, radius: targets.body.radius }),
      radii: style
        ? [
            corner(style.borderTopLeftRadius),
            corner(style.borderTopRightRadius),
            corner(style.borderBottomRightRadius),
            corner(style.borderBottomLeftRadius)
          ].join(' ')
        : `${targets.body.radius}px`
    }
  }
  const top = targets.top ? roundBox({ ...targets.top.rect, radius: targets.top.radius }) : null
  return { shell, top, body }
}

function useDecorGeometry(layerRef: React.RefObject<HTMLDivElement | null>): DecorGeometry | null {
  const [geometry, setGeometry] = useState<DecorGeometry | null>(null)

  useLayoutEffect(() => {
    const layer = layerRef.current
    const area = layer?.parentElement
    if (!layer || !area) return undefined

    let frame = 0
    let settleTimers: number[] = []
    let observed = new Set<Element>()
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => schedule()) : null

    const observeCandidates = (): void => {
      if (!resizeObserver) return
      const next = new Set<Element>([area])
      for (const [, selector] of CANDIDATE_SELECTORS) {
        area.querySelectorAll(selector).forEach((element) => next.add(element))
      }
      for (const element of observed) if (!next.has(element)) resizeObserver.unobserve(element)
      for (const element of next) if (!observed.has(element)) resizeObserver.observe(element)
      observed = next
    }

    const measure = (): void => {
      frame = 0
      observeCandidates()
      const next = measureDecorGeometry(layer)
      setGeometry((previous) => (sameGeometry(previous, next) ? previous : next))
    }
    function schedule(): void {
      if (frame) return
      frame = window.requestAnimationFrame(measure)
    }
    // Shell / theme swaps animate their chrome; settle after the transition.
    const scheduleSettled = (): void => {
      schedule()
      for (const timer of settleTimers) window.clearTimeout(timer)
      settleTimers = [window.setTimeout(schedule, 260), window.setTimeout(schedule, 720)]
    }

    measure()

    const areaObserver =
      typeof MutationObserver !== 'undefined' ? new MutationObserver(() => scheduleSettled()) : null
    // `class` only — never `childList`/`characterData` on the subtree, which a
    // contenteditable composer fires on every keystroke.
    areaObserver?.observe(area, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-composer-style', 'data-theme']
    })
    areaObserver?.observe(area, { childList: true })
    const rootObserver =
      typeof MutationObserver !== 'undefined' ? new MutationObserver(() => scheduleSettled()) : null
    rootObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-composer-style', 'data-theme', 'data-corners', 'data-appearance']
    })
    area.addEventListener('transitionend', schedule)
    window.addEventListener('resize', schedule)

    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      for (const timer of settleTimers) window.clearTimeout(timer)
      resizeObserver?.disconnect()
      areaObserver?.disconnect()
      rootObserver?.disconnect()
      area.removeEventListener('transitionend', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [layerRef])

  return geometry
}

const FROST_STROKES = buildFrostStrokes(70)

const FrostCorner = memo(function FrostCorner({ corner }: { corner: 'tr' | 'bl' }) {
  return (
    <svg
      className={`seasonal-frost-corner seasonal-frost-corner--${corner}`}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {FROST_STROKES.map((stroke, index) => (
        <line
          key={index}
          x1={stroke.x1}
          y1={stroke.y1}
          x2={stroke.x2}
          y2={stroke.y2}
          strokeOpacity={stroke.opacity}
          strokeWidth={stroke.width}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
})

function SnowBed({ box, shell }: { box: DecorBox; shell: string }): React.JSX.Element | null {
  const gradientId = `seasonal-snow-bed-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const blocky = shell === 'terminal'
  const bed = useMemo(
    () =>
      buildSnowBedPath(box.width + 2, {
        radius: box.radius,
        depth: blocky ? 6 : 5.5,
        step: blocky ? 2 : 0,
        seed: 77
      }),
    [box.width, box.radius, blocky]
  )
  if (!bed.path) return null
  return (
    <svg
      className="seasonal-snow-bed"
      width={bed.width}
      height={bed.height}
      viewBox={`0 0 ${bed.width} ${bed.height}`}
      style={{ left: box.left - 1, top: box.top - bed.restLine }}
      shapeRendering={blocky ? 'crispEdges' : 'geometricPrecision'}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" className="seasonal-snow-bed-stop-top" />
          <stop offset="100%" className="seasonal-snow-bed-stop-bottom" />
        </linearGradient>
      </defs>
      <path d={bed.path} fill={`url(#${gradientId})`} />
    </svg>
  )
}

export interface SeasonalComposerDecorProps {
  /** `preview` = the inert Settings card: a shorter snow band, no pill. */
  variant?: 'live' | 'preview'
}

function SeasonalComposerDecorLayer({
  variant,
  snowHidden,
  onHideSnow
}: {
  variant: 'live' | 'preview'
  snowHidden: boolean
  onHideSnow: () => void
}): React.JSX.Element {
  const layerRef = useRef<HTMLDivElement | null>(null)
  const geometry = useDecorGeometry(layerRef)
  const flakes = useMemo(() => buildSnowFlakes(variant === 'preview' ? 16 : 38), [variant])
  const anchor = geometry?.top ?? geometry?.body ?? null
  const showSnowfall = !snowHidden && anchor !== null

  return (
    <div
      ref={layerRef}
      className="seasonal-composer-decor"
      data-season="winter"
      data-variant={variant}
      data-shell={geometry?.shell ?? 'default'}
    >
      {showSnowfall && anchor && (
        <div
          className="seasonal-snowfall"
          style={{ left: anchor.left, width: anchor.width, top: anchor.top }}
        >
          <div className="seasonal-snowfall-field" aria-hidden="true">
            {flakes.map((flake, index) => (
              <span
                key={index}
                className="seasonal-flake"
                style={
                  {
                    left: `${flake.left}%`,
                    '--flake-size': `${flake.size}px`,
                    '--flake-duration': `${flake.duration}s`,
                    '--flake-delay': `${flake.delay}s`,
                    '--flake-drift': `${flake.drift}px`,
                    '--flake-opacity': flake.opacity
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
          {variant === 'live' && (
            <button type="button" className="seasonal-hide-snow-pill" onClick={onHideSnow}>
              Hide snow
              <svg viewBox="0 0 10 10" aria-hidden="true">
                <path d="M2 2l6 6M8 2l-6 6" />
              </svg>
            </button>
          )}
        </div>
      )}
      {geometry?.body && (
        <div
          className="seasonal-frost"
          aria-hidden="true"
          style={{
            left: geometry.body.left,
            top: geometry.body.top,
            width: geometry.body.width,
            height: geometry.body.height,
            borderRadius: geometry.body.radii
          }}
        >
          <FrostCorner corner="tr" />
          <FrostCorner corner="bl" />
        </div>
      )}
      {geometry?.top && <SnowBed box={geometry.top} shell={geometry.shell} />}
    </div>
  )
}

export const SeasonalComposerDecor = memo(function SeasonalComposerDecor({
  variant = 'live'
}: SeasonalComposerDecorProps): React.JSX.Element | null {
  const seasonal = useSeasonalTouches()
  if (!seasonal.active) return null
  return (
    <SeasonalComposerDecorLayer
      variant={variant}
      snowHidden={seasonal.snowHidden}
      onHideSnow={() => seasonal.setSnowHidden(true)}
    />
  )
})
