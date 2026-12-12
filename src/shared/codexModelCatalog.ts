// Codex 0.177.1 model/list and live turns on 2026-12-11.
export const CODEX_63_ASTRA_EXTENDED_EFFORTS = ['max', 'ultra', 'persistent'] as const
export const CODEX_63_ASTRA_WIRE_EFFORTS = [
  'low',
  'medium',
  'high',
  'xhigh',
  ...CODEX_63_ASTRA_EXTENDED_EFFORTS
] as const

export const CODEX_63_ASTRA_MODEL = {
  id: 'gpt-6.3-astra',
  label: 'GPT-6.3-Astra',
  description: 'Our flagship model for your hardest projects.',
  supportedReasoningEfforts: CODEX_63_ASTRA_WIRE_EFFORTS.map((effort) => ({
    reasoningEffort: effort === 'ultra' ? 'ultracode' : effort
  })),
  defaultReasoningEffort: 'medium',
  additionalSpeedTiers: ['fast'],
  ultraTaskSupported: true
}
