export const PI_XIAOMI_ULTRASPEED_MODEL_ID = 'mimo-v2.6-pro-ultraspeed'

export function isPiXiaomiUltraspeedWireId(id: string): boolean {
  return (
    /^xiaomi-token-plan-(cn|sgp|ams)$/.test(id.split('/')[0]) &&
    id.split('/').slice(1).join('/') === PI_XIAOMI_ULTRASPEED_MODEL_ID
  )
}
