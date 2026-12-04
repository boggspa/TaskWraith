/**
 * Keep three and xterm out of the renderer entry chunk. Each panel loads
 * when its surface is shown and owns its Suspense boundary.
 */
import { Suspense, forwardRef, lazy, type ComponentProps } from 'react'
import type { MeshCanvasPanelHandle, MeshCanvasPanelProps } from './MeshCanvasPanel'
import type { TerminalPanel as TerminalPanelImpl } from './TerminalPanel'

const LazyMeshCanvasPanel = lazy(() =>
  import('./MeshCanvasPanel').then((module) => ({ default: module.MeshCanvasPanel }))
)
const LazyTerminalPanel = lazy(() =>
  import('./TerminalPanel').then((module) => ({ default: module.TerminalPanel }))
)

export const MeshCanvasPanel = forwardRef<MeshCanvasPanelHandle, MeshCanvasPanelProps>(
  function MeshCanvasPanel(props, ref) {
    return (
      <Suspense fallback={null}>
        <LazyMeshCanvasPanel {...props} ref={ref} />
      </Suspense>
    )
  }
)

export function TerminalPanel(props: ComponentProps<typeof TerminalPanelImpl>) {
  return (
    <Suspense fallback={null}>
      <LazyTerminalPanel {...props} />
    </Suspense>
  )
}
