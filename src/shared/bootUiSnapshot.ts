import type {
  AppSettings,
  AppearanceMode,
  ComposerStyle,
  FanoutLaneLayout,
  PromptSurfaceStyle,
  ProviderId,
  ThemeAccentStyle,
  ThemeAppearance,
  ThemeCornerStyle,
  TranscriptTextSize,
  TranscriptView,
  TranscriptWidth,
  UserBubbleColor,
  VisualEffectStyle
} from '../main/store/types'
import type { DiffStatColors } from './diffStatColors'
import type { AgentThemeTokenOverrides } from './agentThemeTokens'
import type { AppIconVariant } from './iconVariants'

export const BOOT_UI_ARG_PREFIX = '--taskwraith-boot-ui='

/**
 * Strictly non-secret presentation snapshot passed synchronously into the
 * renderer at window creation (and cached in localStorage for reloads/popouts)
 * so Frame 0 paints the user's actual theme, composer shell, and FX settings
 * instead of flashing legacy defaults while `get-settings` IPC resolves.
 */
export interface BootUiSnapshot {
  appearanceMode?: AppearanceMode
  visualEffectStyle?: VisualEffectStyle
  themeAppearance?: ThemeAppearance
  themeCornerStyle?: ThemeCornerStyle
  themeAccentStyle?: ThemeAccentStyle
  themeAccentColor?: string
  userBubbleColor?: UserBubbleColor
  diffStatColors?: DiffStatColors
  agentThemeTokens?: AgentThemeTokenOverrides
  appIconVariant?: AppIconVariant
  promptSurfaceStyle?: PromptSurfaceStyle
  fanoutLaneLayout?: FanoutLaneLayout
  defaultTranscriptView?: TranscriptView
  transcriptTextSize?: TranscriptTextSize
  transcriptWidth?: TranscriptWidth
  composerStyle?: ComposerStyle
  transcriptFontFamily?: string
  composerFontFamily?: string
  funFxEnabled?: boolean
  funFxMode?: AppSettings['funFxMode']
  advancedFx?: Partial<AppSettings['advancedFx']>
  reduceTransparency?: boolean
  reduceMotion?: boolean
  compactDensity?: boolean
  liveActivityViewport?: boolean
  inspectorWidth?: number
  sidebarWidth?: number
  sidebarOpacity?: number
  mainPaneOpacity?: number
  sidebarOpacityOverride?: boolean
  mainPaneOpacityOverride?: boolean
  activeProvider?: ProviderId
  userName?: string
  dashboardStatPrefs?: AppSettings['dashboardStatPrefs']
  welcomeHeatmapPrefs?: AppSettings['welcomeHeatmapPrefs']
}

export function extractBootUiSnapshot(settings: Partial<AppSettings>): BootUiSnapshot {
  return {
    appearanceMode: settings.appearanceMode,
    visualEffectStyle: settings.visualEffectStyle,
    themeAppearance: settings.themeAppearance,
    themeCornerStyle: settings.themeCornerStyle,
    themeAccentStyle: settings.themeAccentStyle,
    themeAccentColor: settings.themeAccentColor,
    userBubbleColor: settings.userBubbleColor,
    diffStatColors: settings.diffStatColors,
    agentThemeTokens: settings.agentThemeTokens,
    appIconVariant: settings.appIconVariant,
    promptSurfaceStyle: settings.promptSurfaceStyle,
    fanoutLaneLayout: settings.fanoutLaneLayout,
    defaultTranscriptView: settings.defaultTranscriptView,
    transcriptTextSize: settings.transcriptTextSize,
    transcriptWidth: settings.transcriptWidth,
    composerStyle: settings.composerStyle,
    transcriptFontFamily: settings.transcriptFontFamily,
    composerFontFamily: settings.composerFontFamily,
    funFxEnabled: settings.funFxEnabled,
    funFxMode: settings.funFxMode,
    advancedFx: settings.advancedFx,
    reduceTransparency: settings.reduceTransparency,
    reduceMotion: settings.reduceMotion,
    compactDensity: settings.compactDensity,
    liveActivityViewport: settings.liveActivityViewport,
    inspectorWidth: settings.inspectorWidth,
    sidebarWidth: settings.sidebarWidth,
    sidebarOpacity: settings.sidebarOpacity,
    mainPaneOpacity: settings.mainPaneOpacity,
    sidebarOpacityOverride: settings.sidebarOpacityOverride,
    mainPaneOpacityOverride: settings.mainPaneOpacityOverride,
    activeProvider: settings.activeProvider,
    userName: settings.userName,
    dashboardStatPrefs: settings.dashboardStatPrefs,
    welcomeHeatmapPrefs: settings.welcomeHeatmapPrefs
  }
}

export function encodeBootUiSnapshotArg(snapshot: BootUiSnapshot): string {
  const encoded = Buffer.from(JSON.stringify(snapshot), 'utf8').toString('base64url')
  return `${BOOT_UI_ARG_PREFIX}${encoded}`
}

export function decodeBootUiSnapshotArg(argv: ReadonlyArray<string>): BootUiSnapshot | null {
  if (!Array.isArray(argv)) return null
  const entry = argv.find((arg) => typeof arg === 'string' && arg.startsWith(BOOT_UI_ARG_PREFIX))
  if (!entry) return null
  const payload = entry.slice(BOOT_UI_ARG_PREFIX.length)
  if (!payload) return null
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as BootUiSnapshot
  } catch {
    return null
  }
}
