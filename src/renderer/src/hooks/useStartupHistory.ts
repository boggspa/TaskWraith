import { useEffect, useState } from 'react'

export function useStartupHistory(
  enabled: boolean,
  initialListState: 'loading' | 'partial' | 'complete',
  refreshList: () => Promise<unknown>
): boolean {
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    if (!enabled || initialListState !== 'partial') return

    let cancelled = false
    let timer: number | undefined
    const check = async (): Promise<void> => {
      try {
        const status = await window.api.getHistoryIndexStatus?.()
        if (cancelled) return
        if (status && !status.complete && !status.error) {
          timer = window.setTimeout(() => void check(), 1000)
          return
        }
        // Catch the final page even when it contained no new rows to broadcast.
        if (status?.complete) await refreshList()
        if (status?.error) console.warn('[thread-catalogue] history is incomplete', status)
      } catch (error) {
        console.warn('[thread-catalogue] could not check initial history', error)
      }
      if (!cancelled) setSettled(true)
    }
    void check()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [enabled, initialListState, refreshList])

  return enabled && initialListState !== 'complete' && !settled
}
