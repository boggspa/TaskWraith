import { useState, useEffect, useLayoutEffect, useCallback } from 'react'
import type {
  AppSettings,
  AppearanceMode,
  ComposerStyle,
  FanoutLaneLayout,
  PromptSurfaceStyle,
  ThemeAccentStyle,
  ThemeAppearance,
  ThemeCornerStyle,
  TranscriptTextSize,
  TranscriptView,
  TranscriptWidth,
  UserBubbleColor,
  VisualEffectStyle
} from '../../../main/store/types'
import type { DiffStatColors } from '../../../shared/diffStatColors'
import { DEFAULT_APP_ICON_VARIANT, type AppIconVariant } from '../../../shared/iconVariants'
import { DEFAULT_DIFF_STAT_COLORS, normalizeDiffStatColors } from '../../../shared/diffStatColors'
import {
  DEFAULT_THEME_ACCENT_COLOR,
  isDefaultThemeAccentColor,
  normalizeThemeAccentColor,
  resolveThemeAccentColorForAppearance
} from '../../../shared/themeAccentColor'
import {
  normalizeAgentThemeTokenOverrides,
  type AgentThemeTokenOverrides
} from '../../../shared/agentThemeTokens'
import {
  normalizeSystemThemeAppearance,
  resolveSystemThemeAppearance
} from '../../../shared/systemThemeAppearance'
import { normalizeSystemAccentColor } from '../../../shared/systemAccentColor'
import {
  COMPOSER_FONT_MATCH_TRANSCRIPT,
  FONT_STACKS,
  normalizeComposerFontFamily,
  normalizeFontFamily,
  resolveComposerFontFamily
} from '../lib/typefaceOptions'
import { getLegacyFunFxSettingsFromLocalStorage, isFunFxMode } from '../lib/funFxSettings'
import { DEFAULT_FANOUT_LANE_LAYOUT, resolveFanoutLaneLayout } from '../lib/fanoutLanePairing'
import { DEFAULT_TRANSCRIPT_VIEW, resolveTranscriptView } from '../lib/transcriptViewOverride'
import { DEFAULT_TRANSCRIPT_TEXT_SIZE, resolveTranscriptTextSize } from '../lib/transcriptTextSize'
import { DEFAULT_TRANSCRIPT_WIDTH, resolveTranscriptWidth } from '../lib/transcriptWidth'
import { MIN_RIGHT_PANEL_WIDTH, MAX_RIGHT_PANEL_WIDTH } from '../lib/panelWidths'
import { startupSettingsRequest } from '../lib/startupSettingsCache'
import { extractBootUiSnapshot, type BootUiSnapshot } from '../../../shared/bootUiSnapshot'
import { readBootUiSnapshot, writeBootUiSnapshot } from '../lib/bootUiCache'

const DEFAULT_ADVANCED_FX: AppSettings['advancedFx'] = {
  agentAura: true,
  livingWorkspace: true,
  dataViz: true,
  refraction: true,
  intensity: 'cinematic'
}

export interface AppearanceState {
  mode: AppearanceMode
  visualEffectStyle: VisualEffectStyle
  themeAppearance: ThemeAppearance
  themeCornerStyle: ThemeCornerStyle
  themeAccentStyle: ThemeAccentStyle
  /**
   * The user's message-bubble colour, chosen in Settings. Despite the name it
   * no longer drives `--accent`; see `resolveAccentTokens`.
   */
  themeAccentColor: string
  /**
   * The host OS accent colour, or null where the platform reports none. Host
   * state read over IPC — never persisted, and never written back to settings.
   */
  systemAccentColor: string | null
  userBubbleColor: UserBubbleColor
  diffStatColors: DiffStatColors
  agentThemeTokens: AgentThemeTokenOverrides
  appIconVariant: AppIconVariant
  promptSurfaceStyle: PromptSurfaceStyle
  fanoutLaneLayout: FanoutLaneLayout
  /**
   * Appearance default for how much of a turn a transcript renders.
   *
   * REQUIRED here although `AppSettings.defaultTranscriptView` is optional:
   * absence is resolved once, at the hydrate seam below, so no consumer has to
   * re-decide what "user has not chosen" means. Required also makes the
   * interface and `getInitialState` compile-caught rather than silent.
   */
  defaultTranscriptView: TranscriptView
  /**
   * Appearance size for transcript message text.
   *
   * REQUIRED here for the same reason `defaultTranscriptView` is, and carried as
   * the NAME rather than the scale on purpose: the number is resolved once, in
   * `TranscriptPanel`, by the very `const` that mints the layout epoch. Nothing
   * upstream of that component ever holds the scale, so nothing upstream can
   * hand two consumers two different scales.
   */
  transcriptTextSize: TranscriptTextSize
  /**
   * Appearance width for the transcript reading column.
   *
   * REQUIRED here like its siblings, and carried as the NAME — but unlike
   * `transcriptTextSize` the name never becomes a number anywhere upstream of
   * CSS. There is no width in px for this hook to hold, because the column a
   * name produces depends on the pane: `narrow` is 640px in the main pane and
   * 348px in a phone-narrow side chat. See `lib/transcriptWidth`.
   */
  transcriptWidth: TranscriptWidth
  composerStyle: ComposerStyle
  transcriptFontFamily: string
  composerFontFamily: string
  funFxEnabled: boolean
  funFxMode: AppSettings['funFxMode']
  advancedFx: AppSettings['advancedFx']
  reduceTransparency: boolean
  reduceMotion: boolean
  compactDensity: boolean
  liveActivityViewport: boolean
  showInspector: boolean
  inspectorWidth: number
  sidebarWidth: number
  sidebarOpacity: number
  mainPaneOpacity: number
  sidebarOpacityOverride: boolean
  mainPaneOpacityOverride: boolean
}

const DEFAULT_INSPECTOR_WIDTH = 380
const DEFAULT_SIDEBAR_WIDTH = 260
const DEFAULT_PANE_OPACITY = 100
// Single-source the inspector/right-dock width bounds from panelWidths (which
// itself reads shared/panelWidthLimits, as does main's settings sanitizer) so
// this normalize clamp can't silently drift below the resize handlers'
// ceiling. A stale local MAX of 720 previously re-clamped every
// dragged/keyboard width on each appearance.update(); main's sanitizer copy
// then repeated the same bug at the persistence seam.
const MIN_INSPECTOR_WIDTH = MIN_RIGHT_PANEL_WIDTH
const MAX_INSPECTOR_WIDTH = MAX_RIGHT_PANEL_WIDTH
const MIN_SIDEBAR_WIDTH = 220
const MAX_SIDEBAR_WIDTH = 440
const MIN_PANE_OPACITY = 0
const MAX_PANE_OPACITY = 100

const clampNumber = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, Math.round(value)))

const normalizeAppearanceDimension = (
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number => {
  const parsed =
    typeof value === 'number' && Number.isFinite(value)
      ? value
      : typeof value === 'string'
        ? Number(value)
        : fallback
  return Number.isFinite(parsed) ? clampNumber(parsed, min, max) : fallback
}

const normalizePaneOpacity = (value: unknown, fallback = DEFAULT_PANE_OPACITY): number =>
  normalizeAppearanceDimension(value, fallback, MIN_PANE_OPACITY, MAX_PANE_OPACITY)

export const resolvePaneOpacityFactor = (
  value: unknown,
  reduceTransparency: boolean
): number => (reduceTransparency ? 1 : normalizePaneOpacity(value) / 100)

/**
 * Splits the two colours that used to be a single token.
 *
 * `--accent` is the DESKTOP's accent — buttons, focus rings, selection, every
 * `var(--accent)` caller — and follows the OS. `null` there means "apply
 * nothing", so the active theme's own `--accent` stands; that is the correct
 * result on a host with no accent preference to report, not a fallback colour
 * invented here.
 *
 * `--message-bubble-accent` is the colour the user picked in Settings for
 * their own bubble. It is always applied, because the app is its only source.
 *
 * Kept pure and exported so the split is testable without a DOM.
 */
export function resolveAccentTokens(input: {
  systemAccentColor: unknown
  messageBubbleColor: string
}): { accent: string | null; accentHover: string | null; messageBubbleAccent: string } {
  const accent = normalizeSystemAccentColor(input.systemAccentColor)
  return {
    accent,
    accentHover: accent ? `color-mix(in srgb, ${accent} 78%, white)` : null,
    messageBubbleAccent: input.messageBubbleColor
  }
}

const hostPlatform = (): string =>
  typeof window !== 'undefined' && typeof window.api?.hostPlatform === 'string'
    ? window.api.hostPlatform
    : 'unknown'

const resolveWindowMaterialAttribute = (
  next: Pick<AppearanceState, 'mode' | 'reduceTransparency'>,
  platform: string
): string => {
  const materialEnabled =
    (next.mode === 'native_glass' || next.mode === 'soft_glass') && !next.reduceTransparency
  if (!materialEnabled) return 'solid'
  if (platform === 'darwin') return 'mac-vibrancy'
  if (platform === 'win32') return 'win-mica'
  return 'css-glass'
}

function getInitialState(): AppearanceState {
  const reduceMotion =
    typeof window !== 'undefined'
      ? window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false
      : false
  const reduceTransparency =
    typeof window !== 'undefined'
      ? window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches || false
      : false

  return {
    mode: 'soft_glass',
    visualEffectStyle: 'auto',
    themeAppearance: 'system',
    themeCornerStyle: 'rounded',
    themeAccentStyle: 'system',
    themeAccentColor: DEFAULT_THEME_ACCENT_COLOR,
    systemAccentColor: null,
    userBubbleColor: 'system',
    diffStatColors: DEFAULT_DIFF_STAT_COLORS,
    agentThemeTokens: {},
    appIconVariant: DEFAULT_APP_ICON_VARIANT,
    promptSurfaceStyle: 'liquid_glass',
    fanoutLaneLayout: DEFAULT_FANOUT_LANE_LAYOUT,
    defaultTranscriptView: DEFAULT_TRANSCRIPT_VIEW,
    transcriptTextSize: DEFAULT_TRANSCRIPT_TEXT_SIZE,
    transcriptWidth: DEFAULT_TRANSCRIPT_WIDTH,
    composerStyle: 'default',
    transcriptFontFamily: FONT_STACKS.taskwraith,
    composerFontFamily: COMPOSER_FONT_MATCH_TRANSCRIPT,
    funFxEnabled: true,
    funFxMode: 'cinematic',
    advancedFx: DEFAULT_ADVANCED_FX,
    reduceTransparency,
    reduceMotion,
    compactDensity: false,
    liveActivityViewport: true,
    // Inspector open/closed is session chrome, not a persisted appearance preference.
    showInspector: false,
    inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    sidebarOpacity: DEFAULT_PANE_OPACITY,
    mainPaneOpacity: DEFAULT_PANE_OPACITY,
    sidebarOpacityOverride: false,
    mainPaneOpacityOverride: false
  }
}

function normalizeAdvancedFx(
  value: Partial<AppSettings['advancedFx']> | undefined,
  fallbackIntensity: AppSettings['advancedFx']['intensity'] = DEFAULT_ADVANCED_FX.intensity
): AppSettings['advancedFx'] {
  const intensity =
    value?.intensity === 'subtle' || value?.intensity === 'cinematic' || value?.intensity === 'epic'
      ? value.intensity
      : fallbackIntensity

  return {
    agentAura: value?.agentAura ?? DEFAULT_ADVANCED_FX.agentAura,
    livingWorkspace: value?.livingWorkspace ?? DEFAULT_ADVANCED_FX.livingWorkspace,
    dataViz: value?.dataViz ?? DEFAULT_ADVANCED_FX.dataViz,
    refraction: value?.refraction ?? DEFAULT_ADVANCED_FX.refraction,
    intensity
  }
}

/**
 * Refractive "liquid glass" is a MATERIAL choice, independent of the "fun FX"
 * system (agent auras / weather). It is its own toggle, gated only on Reduce
 * Transparency (NOT Reduce Motion — the refraction is static, and NOT funFxEnabled
 * — a user who wants glass shouldn't have to also enable the cinematic FX layers).
 * Exported as a pure helper so the gating logic is unit-testable.
 */
export function resolveRefractionEnabled(input: {
  reduceTransparency: boolean
  refraction: boolean
}): boolean {
  return !input.reduceTransparency && input.refraction
}

function applySnapshotToState(base: AppearanceState, snapshot: BootUiSnapshot): AppearanceState {
  const legacyFunFx = getLegacyFunFxSettingsFromLocalStorage()
  const funFxMode = isFunFxMode(snapshot.funFxMode) ? snapshot.funFxMode : legacyFunFx.funFxMode
  const funFxEnabled =
    typeof snapshot.funFxEnabled === 'boolean' ? snapshot.funFxEnabled : legacyFunFx.funFxEnabled
  const themeAppearance = resolveSystemThemeAppearance(
    snapshot.themeAppearance,
    'system'
  ) as ThemeAppearance
  return {
    ...base,
    mode: snapshot.appearanceMode || 'soft_glass',
    visualEffectStyle: snapshot.visualEffectStyle || 'auto',
    themeAppearance,
    themeCornerStyle: snapshot.themeCornerStyle || 'rounded',
    themeAccentStyle: snapshot.themeAccentStyle || 'system',
    themeAccentColor: normalizeThemeAccentColor(snapshot.themeAccentColor),
    appIconVariant: snapshot.appIconVariant || DEFAULT_APP_ICON_VARIANT,
    userBubbleColor: snapshot.userBubbleColor || 'system',
    diffStatColors: normalizeDiffStatColors(snapshot.diffStatColors),
    agentThemeTokens: normalizeAgentThemeTokenOverrides(snapshot.agentThemeTokens),
    promptSurfaceStyle: snapshot.promptSurfaceStyle || 'liquid_glass',
    fanoutLaneLayout: resolveFanoutLaneLayout(snapshot.fanoutLaneLayout),
    defaultTranscriptView: resolveTranscriptView(snapshot.defaultTranscriptView),
    transcriptTextSize: resolveTranscriptTextSize(snapshot.transcriptTextSize),
    transcriptWidth: resolveTranscriptWidth(snapshot.transcriptWidth),
    composerStyle: snapshot.composerStyle || 'default',
    transcriptFontFamily: normalizeFontFamily(
      snapshot.transcriptFontFamily,
      FONT_STACKS.taskwraith
    ),
    composerFontFamily: normalizeComposerFontFamily(snapshot.composerFontFamily),
    funFxEnabled,
    funFxMode,
    advancedFx: normalizeAdvancedFx(
      snapshot.advancedFx,
      funFxMode === 'off' ? DEFAULT_ADVANCED_FX.intensity : funFxMode
    ),
    reduceTransparency: Boolean(snapshot.reduceTransparency || base.reduceTransparency),
    reduceMotion: Boolean(snapshot.reduceMotion || base.reduceMotion),
    compactDensity: Boolean(snapshot.compactDensity),
    liveActivityViewport: snapshot.liveActivityViewport !== false,
    showInspector: false,
    inspectorWidth: normalizeAppearanceDimension(
      snapshot.inspectorWidth,
      DEFAULT_INSPECTOR_WIDTH,
      MIN_INSPECTOR_WIDTH,
      MAX_INSPECTOR_WIDTH
    ),
    sidebarWidth: normalizeAppearanceDimension(
      snapshot.sidebarWidth,
      DEFAULT_SIDEBAR_WIDTH,
      MIN_SIDEBAR_WIDTH,
      MAX_SIDEBAR_WIDTH
    ),
    sidebarOpacity: normalizePaneOpacity(snapshot.sidebarOpacity),
    mainPaneOpacity: normalizePaneOpacity(snapshot.mainPaneOpacity),
    sidebarOpacityOverride: Boolean(snapshot.sidebarOpacityOverride),
    mainPaneOpacityOverride: Boolean(snapshot.mainPaneOpacityOverride)
  }
}

export function useAppearance() {
  const [initialBootSnapshot] = useState<BootUiSnapshot | null>(() => readBootUiSnapshot())
  const [state, setState] = useState<AppearanceState>(() => {
    const base = getInitialState()
    return initialBootSnapshot ? applySnapshotToState(base, initialBootSnapshot) : base
  })
  const [loaded, setLoaded] = useState<boolean>(() => initialBootSnapshot !== null)

  useEffect(() => {
    startupSettingsRequest
      .request()
      .then((settings: AppSettings) => {
        const snapshot = extractBootUiSnapshot(settings)
        writeBootUiSnapshot(snapshot)
        const legacyFunFx = getLegacyFunFxSettingsFromLocalStorage()
        const funFxMode = isFunFxMode(settings.funFxMode)
          ? settings.funFxMode
          : legacyFunFx.funFxMode
        const funFxEnabled =
          typeof settings.funFxEnabled === 'boolean'
            ? settings.funFxEnabled
            : legacyFunFx.funFxEnabled
        const themeAppearance = resolveSystemThemeAppearance(
          settings.themeAppearance,
          'system'
        ) as ThemeAppearance
        if (settings.themeAppearance && settings.themeAppearance !== themeAppearance) {
          window.api.updateSettings({ themeAppearance }).catch(() => {})
        }
        setState((prev) => applySnapshotToState(prev, { ...snapshot, themeAppearance }))
        if (typeof settings.funFxEnabled !== 'boolean' || !isFunFxMode(settings.funFxMode)) {
          window.api
            .updateSettings({
              funFxEnabled,
              funFxMode
            })
            .catch(() => {})
        }
        setLoaded(true)
      })
      .catch(() => setLoaded(true))
  }, [])

  const applyToDocument = useCallback((next: AppearanceState) => {
    const root = document.documentElement
    // 1.0.5-EW11 — Briefly disable all transitions when the
    // appearance MODE changes (Solid ↔ Soft Glass ↔ Native Glass).
    // Rapid mode-swaps + complex backdrop-filter transitions could
    // leave stale GPU layer tiles in the renderer, producing the
    // ghost-rectangle / overlay-bleed artifacts the maintainer caught while
    // stress-testing. By adding `is-appearance-transitioning` for
    // 150ms around the attribute swap, CSS transitions on backdrop
    // and background are skipped — the swap is instantaneous, no
    // mid-flight blur layers to glitch. Normal-cadence UX is
    // unaffected because the class is only on for the 150ms window.
    const prevAppearance = root.getAttribute('data-appearance')
    if (prevAppearance && prevAppearance !== next.mode) {
      root.classList.add('is-appearance-transitioning')
      window.setTimeout(() => {
        root.classList.remove('is-appearance-transitioning')
      }, 150)
    }
    root.setAttribute('data-appearance', next.mode)
    const platform = hostPlatform()
    root.setAttribute('data-platform', platform)
    root.setAttribute('data-window-material', resolveWindowMaterialAttribute(next, platform))
    root.setAttribute('data-visual-effect', next.visualEffectStyle)
    root.setAttribute('data-theme', next.themeAppearance)
    root.setAttribute('data-corners', next.themeCornerStyle)
    root.setAttribute('data-accent', 'custom')
    root.setAttribute('data-user-bubble-color', 'shared')
    const accentTokens = resolveAccentTokens({
      systemAccentColor: next.systemAccentColor,
      messageBubbleColor: resolveThemeAccentColorForAppearance(
        next.themeAccentColor,
        next.themeAppearance,
        Boolean(window.matchMedia?.('(prefers-color-scheme: light)').matches)
      )
    })
    root.style.setProperty('--message-bubble-accent', accentTokens.messageBubbleAccent)
    // Removing rather than writing a fallback is deliberate: an inline
    // property on documentElement outranks every [data-theme] block, so a
    // stand-in colour here would freeze the accent for every theme on a host
    // that simply has no accent to report.
    if (accentTokens.accent && accentTokens.accentHover) {
      root.style.setProperty('--accent', accentTokens.accent)
      root.style.setProperty('--accent-hover', accentTokens.accentHover)
    } else {
      root.style.removeProperty('--accent')
      root.style.removeProperty('--accent-hover')
    }
    root.style.setProperty('--diff-stat-add-color', next.diffStatColors.additions)
    root.style.setProperty('--diff-stat-del-color', next.diffStatColors.deletions)
    root.setAttribute('data-prompt-surface', next.promptSurfaceStyle)
    // Drives the transcript's two-column grid entirely from CSS — the pairing
    // needs no prop threaded through the transcript tree, only the per-lane
    // slot attribute the panel stamps on its own rows.
    root.setAttribute('data-fanout-lane-layout', next.fanoutLaneLayout)
    // `defaultTranscriptView` deliberately stamps NOTHING here. The fold it
    // drives is pure JS (`lib/transcriptViewFold`) read through
    // `useTranscriptView`, so an attribute would be a second source of truth
    // that no stylesheet reads — and one a future seam guard could demand
    // everywhere. The absence is a decision, not an oversight.
    // `transcriptTextSize` deliberately stamps NOTHING here either, and unlike
    // `defaultTranscriptView` that IS a CSS setting — which makes the omission
    // worth stating rather than assuming. The scale reaches CSS as an inline
    // `--transcript-font-scale` on `.transcript-inner`, written by
    // `TranscriptPanel` from the same `const` it mints the virtualiser's layout
    // epoch from. Stamping it on `:root` from here instead would put the number
    // the DOM renders at in a different module, a different function and a
    // different call stack from the number the height estimator is calibrated
    // for, coupled by nothing — and this function runs in the MAIN WINDOW only,
    // so a popped-out chat would take the prop and never the attribute.
    root.setAttribute('data-composer-style', next.composerStyle)
    // NOTE: `data-interface-style` used to mirror the composer shell onto the
    // whole app (transcript/sidebar/message-bubbles). That app-wide repaint was
    // retired — composer shells are purely composer chrome now, and the reading
    // surfaces follow the app theme only. The composer's own styling keys off
    // `data-composer-style` (above) and the `.composer-area.interface-*` class.
    root.setAttribute('data-reduce-transparency', String(next.reduceTransparency))
    root.setAttribute('data-reduce-motion', String(next.reduceMotion))
    root.setAttribute('data-fx-enabled', String(next.funFxEnabled))
    root.setAttribute('data-fx-mode', next.funFxMode)
    const sidebarOpacityFactor = resolvePaneOpacityFactor(
      next.sidebarOpacity,
      next.reduceTransparency
    )
    const mainPaneOpacityFactor = resolvePaneOpacityFactor(
      next.mainPaneOpacity,
      next.reduceTransparency
    )
    root.setAttribute(
      'data-sidebar-opacity-override',
      String(next.sidebarOpacityOverride || next.sidebarOpacity !== DEFAULT_PANE_OPACITY)
    )
    root.setAttribute(
      'data-main-pane-opacity-override',
      String(next.mainPaneOpacityOverride || next.mainPaneOpacity !== DEFAULT_PANE_OPACITY)
    )
    root.style.setProperty('--sidebar-opacity-factor', String(sidebarOpacityFactor))
    root.style.setProperty('--main-pane-opacity-factor', String(mainPaneOpacityFactor))
    root.style.setProperty('--sidebar-opacity-100', `${100 * sidebarOpacityFactor}%`)
    root.style.setProperty('--sidebar-opacity-88', `${88 * sidebarOpacityFactor}%`)
    root.style.setProperty('--sidebar-opacity-42', `${42 * sidebarOpacityFactor}%`)
    root.style.setProperty('--sidebar-opacity-36', `${36 * sidebarOpacityFactor}%`)
    root.style.setProperty('--sidebar-opacity-28', `${28 * sidebarOpacityFactor}%`)
    root.style.setProperty('--sidebar-alpha-048', String(0.48 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-042', String(0.42 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-036', String(0.36 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-034', String(0.34 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-028', String(0.28 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-026', String(0.26 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-024', String(0.24 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-022', String(0.22 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-020', String(0.2 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-018', String(0.18 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-014', String(0.14 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-010', String(0.1 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-006', String(0.06 * sidebarOpacityFactor))
    root.style.setProperty('--sidebar-alpha-002', String(0.02 * sidebarOpacityFactor))
    root.style.setProperty('--main-pane-opacity-100', `${100 * mainPaneOpacityFactor}%`)
    root.style.setProperty('--main-pane-opacity-60', `${60 * mainPaneOpacityFactor}%`)
    root.style.setProperty('--main-pane-alpha-086', String(0.86 * mainPaneOpacityFactor))
    root.setAttribute(
      'data-advanced-fx-agent-aura',
      String(next.funFxEnabled && !next.reduceMotion && next.advancedFx.agentAura)
    )
    root.setAttribute(
      'data-advanced-fx-living-workspace',
      String(next.funFxEnabled && !next.reduceMotion && next.advancedFx.livingWorkspace)
    )
    root.setAttribute(
      'data-advanced-fx-data-viz',
      String(next.funFxEnabled && !next.reduceMotion && next.advancedFx.dataViz)
    )
    root.setAttribute(
      'data-advanced-fx-refraction',
      String(
        resolveRefractionEnabled({
          reduceTransparency: next.reduceTransparency,
          refraction: next.advancedFx.refraction
        })
      )
    )
    root.setAttribute('data-advanced-fx-intensity', next.advancedFx.intensity)
    root.setAttribute('data-compact', String(next.compactDensity))
    const transcriptFontFamily = normalizeFontFamily(next.transcriptFontFamily, FONT_STACKS.taskwraith)
    const composerFontFamily = resolveComposerFontFamily(
      next.composerFontFamily,
      transcriptFontFamily
    )
    root.style.setProperty('--transcript-font-family', transcriptFontFamily)
    root.style.setProperty('--composer-font-family', composerFontFamily)
    root.style.setProperty('--inspector-width', `${next.inspectorWidth}px`)
    root.style.setProperty('--sidebar-width', `${next.sidebarWidth}px`)

    // Agent-set tokens are applied LAST and re-validated here, so a value that
    // reached settings from an older build (or any path that skipped the main
    // sanitiser) still cannot set an unlisted property or an out-of-range one.
    // Applied after --sidebar-width/--inspector-width on purpose: where an agent
    // override names the same token, the explicit agent instruction is what the
    // user asked for and wins over the stored slider value.
    const agentTokens = normalizeAgentThemeTokenOverrides(next.agentThemeTokens)
    for (const [token, value] of Object.entries(agentTokens)) {
      root.style.setProperty(`--${token}`, value)
    }
  }, [])

  useLayoutEffect(() => {
    applyToDocument(state)
  }, [state, applyToDocument])

  // The OS accent is HOST state, not a stored preference: read it once at
  // mount and follow it live. It deliberately never joins the `update` write —
  // persisting the desktop's colour would make a machine's accent travel with
  // the settings file to a machine with a different one.
  useEffect(() => {
    let cancelled = false
    // Returning `prev` unchanged is load-bearing, not tidy: a fresh object
    // reference re-runs applyToDocument, which rewrites ~20 attributes on
    // documentElement and restarts every infinite CSS animation gated on one.
    const adopt = (color: string | null): void => {
      setState((prev) =>
        prev.systemAccentColor === (color ?? null)
          ? prev
          : { ...prev, systemAccentColor: color ?? null }
      )
    }
    window.api
      .getSystemAccentColor?.()
      .then((color) => {
        if (!cancelled) adopt(color ?? null)
      })
      .catch(() => {})
    const unsubscribe = window.api.onSystemAccentColorChanged?.(adopt)
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  // Live-apply an agent restyle. Settings are otherwise read ONCE on mount, so
  // without this an agent write persists but nothing changes until a reload —
  // which for "ask the agent to round the corners" reads as the tool not
  // working. Folded into state (rather than poking the DOM directly) so the
  // normal apply path stays the single writer, and re-validated on arrival
  // because a renderer must not trust an IPC payload any more than stored data.
  useEffect(() => {
    const unsubscribe = window.api.onAgentThemeTokensChanged?.((tokens) => {
      setState((current) => ({
        ...current,
        agentThemeTokens: normalizeAgentThemeTokenOverrides(tokens)
      }))
    })
    return () => unsubscribe?.()
  }, [])

  const update = useCallback(
    (partial: Partial<AppearanceState>) => {
      setState((prev) => {
        const next = {
          ...prev,
          ...partial,
          diffStatColors: partial.diffStatColors
            ? normalizeDiffStatColors({
                ...prev.diffStatColors,
                ...partial.diffStatColors
              })
            : prev.diffStatColors,
          advancedFx: partial.advancedFx
            ? normalizeAdvancedFx(partial.advancedFx, prev.advancedFx.intensity)
            : prev.advancedFx
        }
        next.themeAppearance = normalizeSystemThemeAppearance(next.themeAppearance) as ThemeAppearance
        next.themeAccentColor = normalizeThemeAccentColor(next.themeAccentColor)
        next.inspectorWidth = normalizeAppearanceDimension(
          next.inspectorWidth,
          DEFAULT_INSPECTOR_WIDTH,
          MIN_INSPECTOR_WIDTH,
          MAX_INSPECTOR_WIDTH
        )
        next.sidebarWidth = normalizeAppearanceDimension(
          next.sidebarWidth,
          DEFAULT_SIDEBAR_WIDTH,
          MIN_SIDEBAR_WIDTH,
          MAX_SIDEBAR_WIDTH
        )
        next.sidebarOpacity = normalizePaneOpacity(next.sidebarOpacity)
        next.mainPaneOpacity = normalizePaneOpacity(next.mainPaneOpacity)
        // Persist to boot UI cache + store
        writeBootUiSnapshot({
          appearanceMode: next.mode,
          visualEffectStyle: next.visualEffectStyle,
          themeAppearance: next.themeAppearance,
          themeCornerStyle: next.themeCornerStyle,
          themeAccentStyle: next.themeAccentStyle,
          themeAccentColor: next.themeAccentColor,
          userBubbleColor: next.userBubbleColor,
          diffStatColors: next.diffStatColors,
          agentThemeTokens: next.agentThemeTokens,
          appIconVariant: next.appIconVariant,
          promptSurfaceStyle: next.promptSurfaceStyle,
          fanoutLaneLayout: next.fanoutLaneLayout,
          defaultTranscriptView: next.defaultTranscriptView,
          transcriptTextSize: next.transcriptTextSize,
          transcriptWidth: next.transcriptWidth,
          composerStyle: next.composerStyle,
          transcriptFontFamily: next.transcriptFontFamily,
          composerFontFamily: next.composerFontFamily,
          funFxEnabled: next.funFxEnabled,
          funFxMode: next.funFxMode,
          advancedFx: next.advancedFx,
          reduceTransparency: next.reduceTransparency,
          reduceMotion: next.reduceMotion,
          compactDensity: next.compactDensity,
          liveActivityViewport: next.liveActivityViewport,
          inspectorWidth: next.inspectorWidth,
          sidebarWidth: next.sidebarWidth,
          sidebarOpacity: next.sidebarOpacity,
          mainPaneOpacity: next.mainPaneOpacity,
          sidebarOpacityOverride: next.sidebarOpacityOverride,
          mainPaneOpacityOverride: next.mainPaneOpacityOverride
        })
        window.api
          .updateSettings({
            appearanceMode: next.mode,
            visualEffectStyle: next.visualEffectStyle,
            themeAppearance: next.themeAppearance,
            themeCornerStyle: next.themeCornerStyle,
            themeAccentStyle: next.themeAccentStyle,
            themeAccentColor: next.themeAccentColor,
            userBubbleColor: next.userBubbleColor,
            diffStatColors: next.diffStatColors,
            appIconVariant: next.appIconVariant,
            promptSurfaceStyle: next.promptSurfaceStyle,
            fanoutLaneLayout: next.fanoutLaneLayout,
            defaultTranscriptView: next.defaultTranscriptView,
            transcriptTextSize: next.transcriptTextSize,
            transcriptWidth: next.transcriptWidth,
            composerStyle: next.composerStyle,
            transcriptFontFamily: next.transcriptFontFamily,
            composerFontFamily: next.composerFontFamily,
            funFxEnabled: next.funFxEnabled,
            funFxMode: next.funFxMode,
            advancedFx: next.advancedFx,
            reduceTransparency: next.reduceTransparency,
            reduceMotion: next.reduceMotion,
            compactDensity: next.compactDensity,
            liveActivityViewport: next.liveActivityViewport,
            // Intentionally omit showInspector. The inspector dock is session-only;
            // inspectorWidth remains persisted below.
            inspectorWidth: next.inspectorWidth,
            sidebarWidth: next.sidebarWidth,
            sidebarOpacity: next.sidebarOpacity,
            mainPaneOpacity: next.mainPaneOpacity,
            sidebarOpacityOverride: next.sidebarOpacityOverride,
            mainPaneOpacityOverride: next.mainPaneOpacityOverride
          })
          .catch(() => {})
        // Notify main process for native vibrancy / reduced transparency
        if (partial.mode !== undefined || partial.reduceTransparency !== undefined) {
          window.api
            .setAppearanceMode({
              mode: next.mode,
              reduceTransparency: next.reduceTransparency
            })
            .catch(() => {})
        }
        applyToDocument(next)
        return next
      })
    },
    [applyToDocument]
  )

  // Non-persisting sibling of `update`: moves appearance STATE + document vars
  // for a live preview WITHOUT the settings.json write (and native IPC) that
  // `update` always issues. Used for per-keystroke font previews where the
  // draft commits to disk only on blur — so typing stays live but doesn't
  // thrash the disk. Never call this for values that must persist.
  const applyPreview = useCallback(
    (partial: Partial<AppearanceState>) => {
      setState((prev) => {
        const next = { ...prev, ...partial }
        applyToDocument(next)
        return next
      })
    },
    [applyToDocument]
  )

  useEffect(() => {
    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const transparencyQuery = window.matchMedia?.('(prefers-reduced-transparency: reduce)')
    const colorSchemeQuery = window.matchMedia?.('(prefers-color-scheme: light)')
    if (!motionQuery && !transparencyQuery && !colorSchemeQuery) {
      return
    }

    const handlePreferenceChange = () => {
      setState((prev) => {
        const nextReduceMotion = prev.reduceMotion || motionQuery?.matches || false
        const nextReduceTransparency =
          prev.reduceTransparency || transparencyQuery?.matches || false
        // Skip the state update entirely when neither resolved value changes —
        // otherwise we return a fresh object reference, which fires the
        // applyToDocument effect and rewrites ~17 attributes on
        // documentElement, restarting any infinite CSS animations gated by
        // those attributes. macOS fires these matchMedia events on focus,
        // Mission Control, OS theme auto-switches, low-power-mode, etc.,
        // which the user perceived as "flicker out of nowhere".
        if (
          nextReduceMotion === prev.reduceMotion &&
          nextReduceTransparency === prev.reduceTransparency
        ) {
          return prev
        }
        return {
          ...prev,
          reduceMotion: nextReduceMotion,
          reduceTransparency: nextReduceTransparency
        }
      })
    }

    const handleColorSchemeChange = () => {
      setState((prev) => {
        if (
          prev.themeAppearance !== 'system' ||
          !isDefaultThemeAccentColor(prev.themeAccentColor)
        ) {
          return prev
        }
        return { ...prev }
      })
    }

    motionQuery?.addEventListener?.('change', handlePreferenceChange)
    transparencyQuery?.addEventListener?.('change', handlePreferenceChange)
    colorSchemeQuery?.addEventListener?.('change', handleColorSchemeChange)
    return () => {
      motionQuery?.removeEventListener?.('change', handlePreferenceChange)
      transparencyQuery?.removeEventListener?.('change', handlePreferenceChange)
      colorSchemeQuery?.removeEventListener?.('change', handleColorSchemeChange)
    }
  }, [])

  return { ...state, update, applyPreview, loaded }
}
