import { createHash } from 'node:crypto'
import { RuntimeModelCatalog } from '../RuntimeModelCatalog'
import { XIAOMI_TOKEN_PLAN_UPSTREAMS, type PiUpstreamId } from './PiModelPolicy'

import { PI_XIAOMI_ULTRASPEED_MODEL_ID as ULTRASPEED_ID } from '../../shared/piXiaomiModelId'
import { resolvePiReasoningSupport } from '../../shared/piReasoning'

const MODEL_ENDPOINTS = {
  'xiaomi-token-plan-cn': 'https://token-plan-cn.xiaomimimo.com/v1/models',
  'xiaomi-token-plan-sgp': 'https://token-plan-sgp.xiaomimimo.com/v1/models',
  'xiaomi-token-plan-ams': 'https://token-plan-ams.xiaomimimo.com/v1/models'
} as const

/** Xiaomi's model card specifies 1M context, 128K output, and text input. */
export const PI_XIAOMI_ULTRASPEED_SPEC = {
  id: ULTRASPEED_ID,
  contextWindow: 1_048_576,
  maxOutputTokens: 131_072,
  images: false,
  thinking: true
} as const

export function createPiXiaomiModelCatalog(request = fetch) {
  const cache = new Map(
    XIAOMI_TOKEN_PLAN_UPSTREAMS.map((upstream) => [upstream, new RuntimeModelCatalog<boolean>()])
  )
  return async (keyFor: (upstream: PiUpstreamId) => string | null | undefined) => {
    const rows = await Promise.all(
      XIAOMI_TOKEN_PLAN_UPSTREAMS.map(async (upstream) => {
        const key = keyFor(upstream)?.trim()
        const catalog = cache.get(upstream)!
        if (!key) {
          catalog.invalidate()
          return null
        }
        const authIdentity = createHash('sha256').update(key).digest('hex')
        const available = await catalog.read(authIdentity, async () => {
          const response = await request(MODEL_ENDPOINTS[upstream], {
            headers: { Authorization: `Bearer ${key}` },
            redirect: 'error',
            signal: AbortSignal.timeout(4_000)
          })
          if (response.status === 401 || response.status === 403) return false
          if (!response.ok) return undefined
          const payload = (await response.json()) as { data?: Array<{ id?: unknown }> }
          if (!Array.isArray(payload?.data)) return undefined
          return payload.data.slice(0, 256).some((model) => model?.id === ULTRASPEED_ID)
        })
        if (!available) return null
        const id = `${upstream}/${ULTRASPEED_ID}`
        const reasoning = resolvePiReasoningSupport(id)
        return {
          id,
          label: `MiMo V2.6 Pro UltraSpeed (${upstream.split('-').at(-1)!.toUpperCase()})`,
          contextWindow: PI_XIAOMI_ULTRASPEED_SPEC.contextWindow,
          supportedReasoningEfforts: reasoning.efforts.map((reasoningEffort) => ({
            reasoningEffort
          })),
          defaultReasoningEffort: reasoning.defaultEffort
        }
      })
    )
    return rows.filter((row) => row !== null)
  }
}
