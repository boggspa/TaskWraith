/**
 * The bounded fallback floors shared by the Electron catalog and the pure
 * Node Host. These are model ids only; lane admission still comes from the
 * owning consent/credential checks at each call site. Argon also supplements
 * admitted live catalogues during rollout; upstream access errors fail at run time.
 */

export const ANTIGRAVITY_ARGON_AGY_MODEL_IDS = [
  'gemini-4-argon-high',
  'gemini-4-argon-medium',
  'gemini-4-argon-low'
] as const

export const ANTIGRAVITY_ARGON_GEMINI_API_MODEL_ID = 'gemini-4-argon'

export const ANTIGRAVITY_AGY_STATIC_MODEL_IDS = [
  ...ANTIGRAVITY_ARGON_AGY_MODEL_IDS,
  'gemini-4-neon-high',
  'gemini-4-neon-xhigh',
  'gemini-4-neon-medium',
  'gemini-4-neon-low',
  'gemini-4-carbon-medium',
  'gemini-4-carbon-high',
  'gemini-4-carbon-low',
  'gemini-4-hydrogen-high',
  'gemini-4-hydrogen-xhigh',
  'gemini-4-hydrogen-medium',
  'gemini-4-hydrogen-low',
  'gemini-3.8-flash-high',
  'gemini-3.8-flash-medium',
  'gemini-3.8-flash-low',
  'gemini-3.7-flash-high',
  'gemini-3.7-flash-medium',
  'gemini-3.7-flash-low',
  'gemini-3.6-flash-high',
  'gemini-3.6-flash-medium',
  'gemini-3.6-flash-low',
  'gemini-3.5-flash-high',
  'gemini-3.5-flash-medium',
  'gemini-3.5-flash-low',
  'gemini-3.1-pro-high',
  'gemini-3.1-pro-low',
  'flash-3.7',
  'flash-3.6',
  'flash-3.5',
  'claude-opus-5-5-high',
  'claude-opus-5-5-medium',
  'claude-opus-5-5-low',
  'claude-sonnet-5-5-high',
  'claude-sonnet-5-5-medium',
  'claude-sonnet-5-5-low',
  'gpt-oss-120b-medium'
] as const

/** Bare Gemini model ids; the persisted/API wire namespace adds `gemini-api:`. */
export const ANTIGRAVITY_GEMINI_API_STATIC_MODEL_IDS = [
  ANTIGRAVITY_ARGON_GEMINI_API_MODEL_ID,
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-hydrogen',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.1-pro-preview',
  'gemini-3.1-flash-lite'
] as const
