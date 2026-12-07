/**
 * Seasonal touches — small, time-boxed holiday details on the composer shell
 * (falling snow above the composer, frost creeping in from the body's corners,
 * and a settled bed of snow along the shell's top edge).
 *
 * Everything here is pure and DOM-free so it can be unit tested without a
 * renderer: the season window, the device-local preference codec, the seeded
 * flake/frost/snow-bed geometry, and the shell-agnostic target picker that
 * decides which painted composer element the snow settles on.
 *
 * The preference is deliberately renderer-local (localStorage): it is a purely
 * cosmetic, per-device choice that never reaches a provider, a permission, or
 * the main-process settings store.
 */

export type SeasonalThemeId = 'winter'

interface SeasonalWindow {
  id: SeasonalThemeId
  /** 1-based month/day, inclusive. A window may wrap the year end. */
  start: { month: number; day: number }
  end: { month: number; day: number }
  /** Short end label shown in Settings ("through Jan 1"). */
  endLabel: string
}

const SEASONAL_WINDOWS: readonly SeasonalWindow[] = [
  {
    id: 'winter',
    start: { month: 12, day: 1 },
    end: { month: 1, day: 1 },
    endLabel: 'Jan 1'
  }
]

const monthDayOrdinal = (month: number, day: number): number => month * 100 + day

function isInsideWindow(window: SeasonalWindow, now: Date): boolean {
  const today = monthDayOrdinal(now.getMonth() + 1, now.getDate())
  const start = monthDayOrdinal(window.start.month, window.start.day)
  const end = monthDayOrdinal(window.end.month, window.end.day)
  return start <= end ? today >= start && today <= end : today >= start || today <= end
}

/** The season active on `now` (local calendar date), or null out of season. */
export function resolveActiveSeason(now: Date): SeasonalThemeId | null {
  for (const window of SEASONAL_WINDOWS) {
    if (isInsideWindow(window, now)) return window.id
  }
  return null
}

/** "Jan 1" — the inclusive last day of the season, for Settings copy. */
export function seasonEndLabel(season: SeasonalThemeId = 'winter'): string {
  return SEASONAL_WINDOWS.find((window) => window.id === season)?.endLabel ?? 'Jan 1'
}

/**
 * A stable key for one occurrence of a season (`winter-2026` covers
 * Dec 2026 → Jan 1 2027). Dismissing the falling snow is remembered per
 * occurrence, so next year's snow returns on its own.
 */
export function seasonOccurrenceKey(season: SeasonalThemeId, now: Date): string {
  const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear()
  return `${season}-${year}`
}

/** Milliseconds until the next local midnight, clamped to [1 min, 6 h]. */
export function msUntilSeasonRecheck(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5)
  return Math.min(6 * 60 * 60 * 1000, Math.max(60 * 1000, next.getTime() - now.getTime()))
}

// ---------------------------------------------------------------------------
// Device-local preference codec
// ---------------------------------------------------------------------------

export const SEASONAL_TOUCHES_ENABLED_KEY = 'taskwraith.seasonalTouches.enabled'
export const SEASONAL_SNOW_HIDDEN_KEY = 'taskwraith.seasonalTouches.snowHiddenFor'

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function safeGet(storage: StorageLike | null | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null
  } catch {
    return null
  }
}

function safeSet(storage: StorageLike | null | undefined, key: string, value: string | null): void {
  try {
    if (!storage) return
    if (value === null) storage.removeItem(key)
    else storage.setItem(key, value)
  } catch {
    // Storage can be unavailable (quota, privacy mode); the touch is cosmetic.
  }
}

/** Seasonal touches default ON; only an explicit "0" turns them off. */
export function readSeasonalTouchesEnabled(storage: StorageLike | null | undefined): boolean {
  return safeGet(storage, SEASONAL_TOUCHES_ENABLED_KEY) !== '0'
}

export function writeSeasonalTouchesEnabled(
  storage: StorageLike | null | undefined,
  enabled: boolean
): void {
  safeSet(storage, SEASONAL_TOUCHES_ENABLED_KEY, enabled ? '1' : '0')
}

export function readSnowHidden(
  storage: StorageLike | null | undefined,
  occurrenceKey: string
): boolean {
  return safeGet(storage, SEASONAL_SNOW_HIDDEN_KEY) === occurrenceKey
}

export function writeSnowHidden(
  storage: StorageLike | null | undefined,
  occurrenceKey: string,
  hidden: boolean
): void {
  safeSet(storage, SEASONAL_SNOW_HIDDEN_KEY, hidden ? occurrenceKey : null)
}

// ---------------------------------------------------------------------------
// Seeded geometry
// ---------------------------------------------------------------------------

/** mulberry32 — tiny deterministic PRNG so the snow looks the same each mount. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const round = (value: number, places = 2): number => {
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}

export interface SnowFlakeSpec {
  /** Horizontal start, percent of the snow field width. */
  left: number
  /** Diameter in px. */
  size: number
  /** Seconds for one fall. */
  duration: number
  /** Negative seconds, so the field is already mid-fall on mount. */
  delay: number
  /** Horizontal sway amplitude in px (signed). */
  drift: number
  opacity: number
}

export function buildSnowFlakes(count: number, seed = 1201): SnowFlakeSpec[] {
  const random = seededRandom(seed)
  const flakes: SnowFlakeSpec[] = []
  for (let index = 0; index < count; index += 1) {
    // Three depth bands: distant pin-pricks, mid flakes, a few near flakes.
    const band = random()
    const size = band < 0.55 ? 1.4 + random() * 0.8 : band < 0.9 ? 2.2 + random() * 0.9 : 3.2
    const duration = (band < 0.55 ? 14 : band < 0.9 ? 10.5 : 8) + random() * 5
    flakes.push({
      left: round(((index + random()) / count) * 100),
      size: round(size),
      duration: round(duration),
      delay: round(-random() * duration),
      drift: round((random() - 0.5) * (band < 0.55 ? 14 : 26)),
      opacity: round(band < 0.55 ? 0.35 + random() * 0.25 : 0.6 + random() * 0.35)
    })
  }
  return flakes
}

export interface SnowBedGeometry {
  /** SVG path in a `width × height` box. */
  path: string
  width: number
  height: number
  /** Distance from the SVG top to the shell's top edge (where snow rests). */
  restLine: number
}

/**
 * A lumpy bed of settled snow resting on a rounded top edge. The underside
 * follows the shell's top corners so the snow hugs them instead of floating
 * off the curve, and the bed thins toward the ends like real drift.
 *
 * `step` > 1 quantises the contour into stairs (the terminal shell's blocky
 * snow); 0 keeps it smooth.
 */
export function buildSnowBedPath(
  width: number,
  options: { radius?: number; depth?: number; seed?: number; step?: number } = {}
): SnowBedGeometry {
  const safeWidth = Math.max(0, Math.round(width))
  const depth = Math.max(2, options.depth ?? 6)
  const radius = Math.max(0, Math.min(options.radius ?? 12, safeWidth / 2))
  const cornerCap = Math.min(radius, 10)
  const restLine = depth + 1
  const height = Math.ceil(restLine + cornerCap)
  const step = Math.max(0, options.step ?? 0)
  if (safeWidth < 8) return { path: '', width: safeWidth, height, restLine }

  const random = seededRandom(options.seed ?? 77)
  // Smooth value noise: random knots every ~26px, cosine-interpolated.
  const knotSpacing = 26
  const knotCount = Math.ceil(safeWidth / knotSpacing) + 2
  const knots = Array.from({ length: knotCount }, () => 0.45 + random() * 0.55)
  const noiseAt = (x: number): number => {
    const position = x / knotSpacing
    const index = Math.floor(position)
    const fraction = (1 - Math.cos((position - index) * Math.PI)) / 2
    return knots[index] * (1 - fraction) + knots[index + 1] * fraction
  }
  // How far the shell's rounded top edge has dropped at x.
  const cornerDrop = (x: number): number => {
    if (radius <= 0) return 0
    const distanceIn = Math.min(x, safeWidth - x)
    if (distanceIn >= radius) return 0
    const offset = radius - distanceIn
    return Math.min(cornerCap, radius - Math.sqrt(Math.max(0, radius * radius - offset * offset)))
  }
  const quantise = (value: number): number => (step > 1 ? Math.round(value / step) * step : value)

  const sampleEvery = step > 1 ? step : 4
  const xs: number[] = []
  for (let x = 0; x < safeWidth; x += sampleEvery) xs.push(x)
  xs.push(safeWidth)

  const top: string[] = []
  const bottom: string[] = []
  for (const x of xs) {
    const edgeDistance = Math.min(x, safeWidth - x)
    const taper = Math.min(1, 0.35 + edgeDistance / Math.max(18, radius * 2.2))
    const jitter = step > 1 ? 0 : (random() - 0.5) * 0.7
    const thickness = Math.max(1, quantise(depth * noiseAt(x) * taper + jitter))
    const rest = restLine + cornerDrop(x)
    top.push(`${round(x, 1)} ${round(rest - thickness, 2)}`)
    // Tuck the underside 1.5px into the rim so no seam of background shows.
    bottom.push(`${round(x, 1)} ${round(rest + 1.5, 2)}`)
  }
  const path = `M${top.join(' L')} L${bottom.reverse().join(' L')} Z`
  return { path, width: safeWidth, height: Math.ceil(height + 2), restLine }
}

export interface FrostStroke {
  x1: number
  y1: number
  x2: number
  y2: number
  opacity: number
  width: number
}

/**
 * Crystalline frost: short dendrite strokes fanning in from a corner, denser
 * and longer near the corner. Coordinates are in a 0..100 box anchored at the
 * top-right corner (x grows leftward from the corner via the consumer's
 * transform), so one generator serves every corner.
 */
export function buildFrostStrokes(count: number, seed = 314): FrostStroke[] {
  const random = seededRandom(seed)
  const strokes: FrostStroke[] = []
  for (let index = 0; index < count; index += 1) {
    // Bias seeds toward the corner (0,0): squared distribution.
    const reach = random() ** 1.6
    const angle = random() * Math.PI * 0.5
    const originX = Math.cos(angle) * reach * 100
    const originY = Math.sin(angle) * reach * 100
    const length = (1 - reach) * 16 + 3 + random() * 6
    const branchAngle = angle + (random() - 0.5) * 1.6
    strokes.push({
      x1: round(originX),
      y1: round(originY),
      x2: round(originX + Math.cos(branchAngle) * length),
      y2: round(originY + Math.sin(branchAngle) * length),
      opacity: round(0.25 + (1 - reach) * 0.6),
      width: round(0.35 + random() * 0.45)
    })
  }
  return strokes
}

// ---------------------------------------------------------------------------
// Shell-agnostic target picking
// ---------------------------------------------------------------------------

export type SeasonalShellRole = 'stack' | 'above-bar' | 'surface' | 'inner-module' | 'textarea-wrap'

export interface SeasonalRect {
  left: number
  top: number
  width: number
  height: number
}

export interface SeasonalShellCandidate {
  role: SeasonalShellRole
  rect: SeasonalRect
  /** Has a visible fill, border, or shadow — i.e. it reads as a container. */
  painted: boolean
  /** Top-left/top-right corner radius in px. */
  radius: number
}

export interface SeasonalTargets {
  /** The composer "glass" the frost forms on (see `pickSeasonalTargets`). */
  body: SeasonalShellCandidate | null
  /** The highest painted shell edge the snow settles on. */
  top: SeasonalShellCandidate | null
}

const MIN_TARGET_WIDTH = 40
const MIN_TARGET_HEIGHT = 14
/** An inner container must span this much of its painted housing to be the glass. */
const INNER_GLASS_MIN_SPAN = 0.8

/** Body containers from the outside in. */
const BODY_ROLES: readonly SeasonalShellRole[] = ['surface', 'inner-module', 'textarea-wrap']

/**
 * Every composer shell paints its "body" on a different element (the native
 * shell fills `.composer-surface`; Gemini-family shells leave the surface
 * transparent and paint `.composer-textarea-wrap` as the capsule; Antigravity
 * paints an outer housing on the surface AND an inner `.composer-inner-module`
 * glass; Satellite paints nothing). Rather than keep a per-shell table that
 * drifts whenever a shell is added, pick targets from what is actually painted:
 *
 * - body: the INNERMOST painted input container that still spans most of the
 *         outermost one — the glass you type on. A small inner pill does not
 *         qualify, so single-layer shells frost their only container.
 * - top:  the highest painted container that spans at least half the body and
 *         sits on or above it — the housing (or above-row strip) when a shell
 *         wraps its workspace/branch row into the shell, else the body itself.
 *
 * A shell with no painted container gets no bed and no frost; the falling snow
 * still appears, which is the coherent reading of "everything floats".
 */
export function pickSeasonalTargets(
  candidates: readonly SeasonalShellCandidate[]
): SeasonalTargets {
  const usable = candidates.filter(
    (candidate) =>
      candidate.painted &&
      candidate.rect.width >= MIN_TARGET_WIDTH &&
      candidate.rect.height >= MIN_TARGET_HEIGHT
  )
  const layers = BODY_ROLES.map((role) =>
    usable.find((candidate) => candidate.role === role)
  ).filter((candidate): candidate is SeasonalShellCandidate => candidate !== undefined)
  const outer = layers[0]
  if (!outer) return { body: null, top: null }
  let body = outer
  for (const layer of layers.slice(1)) {
    if (layer.rect.width >= outer.rect.width * INNER_GLASS_MIN_SPAN) body = layer
  }

  const bodyLeft = body.rect.left
  const bodyRight = body.rect.left + body.rect.width
  let top: SeasonalShellCandidate = body
  for (const candidate of usable) {
    if (candidate === body) continue
    const left = candidate.rect.left
    const right = candidate.rect.left + candidate.rect.width
    const overlap = Math.min(right, bodyRight) - Math.max(left, bodyLeft)
    if (candidate.rect.width < body.rect.width * 0.5) continue
    if (overlap < body.rect.width * 0.5) continue
    if (candidate.rect.top > body.rect.top + 1) continue
    if (candidate.rect.top < top.rect.top - 0.5) top = candidate
  }
  return { body, top }
}

/** Parse the alpha channel out of a computed `rgb()/rgba()` colour string. */
export function cssColorAlpha(color: string | null | undefined): number {
  if (!color) return 0
  const value = color.trim().toLowerCase()
  if (value === 'transparent' || value === '' || value === 'none') return 0
  const match = value.match(/^rgba?\(([^)]+)\)$/)
  if (!match) return 1
  const parts = match[1].split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 4) return 1
  const alpha = parts[3].endsWith('%') ? Number(parts[3].slice(0, -1)) / 100 : Number(parts[3])
  return Number.isFinite(alpha) ? alpha : 1
}

export interface PaintedStyleInput {
  display?: string
  visibility?: string
  opacity?: string
  backgroundColor?: string
  backgroundImage?: string
  borderTopWidth?: string
  borderTopStyle?: string
  borderTopColor?: string
  boxShadow?: string
}

/** Does this computed style draw a visible container? */
export function isPaintedStyle(style: PaintedStyleInput): boolean {
  if (style.display === 'none' || style.visibility === 'hidden') return false
  if (style.opacity !== undefined && Number(style.opacity) < 0.05) return false
  if (cssColorAlpha(style.backgroundColor) > 0.02) return true
  if (style.backgroundImage && style.backgroundImage !== 'none') return true
  const borderWidth = Number.parseFloat(style.borderTopWidth ?? '0') || 0
  if (
    borderWidth > 0 &&
    style.borderTopStyle !== 'none' &&
    style.borderTopStyle !== 'hidden' &&
    cssColorAlpha(style.borderTopColor) > 0.05
  ) {
    return true
  }
  return Boolean(style.boxShadow && style.boxShadow !== 'none')
}
