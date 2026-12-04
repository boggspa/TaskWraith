/** Nonsecret status for the dedicated Gemini API-key route. The official CLI
 * and ACP use the Google session managed by the installed runtime.
 */

let probe: () => boolean = () => false

export function isAntigravityGeminiApiKeyConfigured(): boolean {
  try {
    return probe() === true
  } catch {
    return false
  }
}

/** Wired exactly once by `index.ts` after the dedicated secret store exists. */
export function setAntigravityGeminiApiKeyConfiguredProbe(next: () => boolean): void {
  probe = next
}

/** Test-only: restore the fail-closed default probe between test cases. */
export function resetAntigravityGeminiApiKeyConfiguredProbeForTests(): void {
  probe = () => false
}
