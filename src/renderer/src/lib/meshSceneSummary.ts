/**
 * Pure Mesh Canvas scene-summary parsing. Kept apart from MeshCanvasPanel so
 * callers that only read summaries do not pull three into the boot chunk.
 */
import type { MeshSceneSummary } from '../../../shared/meshScene'

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function toMeshSceneSummary(value: unknown): MeshSceneSummary | null {
  if (!isRecord(value) || typeof value.sceneId !== 'string' || !value.sceneId) return null
  return {
    sceneId: value.sceneId,
    title: typeof value.title === 'string' && value.title ? value.title : 'Mesh scene',
    nodeCount: typeof value.nodeCount === 'number' ? value.nodeCount : 0,
    importCount: typeof value.importCount === 'number' ? value.importCount : 0,
    primitiveCount: typeof value.primitiveCount === 'number' ? value.primitiveCount : 0,
    editableCount: typeof value.editableCount === 'number' ? value.editableCount : 0,
    backgroundColor: typeof value.backgroundColor === 'string' ? value.backgroundColor : '#171a21',
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
    ...(typeof value.presentedAt === 'string' ? { presentedAt: value.presentedAt } : {})
  }
}
