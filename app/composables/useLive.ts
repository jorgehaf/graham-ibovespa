import type { HistoryStatus, LiveStatus, ScreenerSnapshot } from '#shared/types'

export function useLive() {
  return {
    snapshot: useState<ScreenerSnapshot | null>('live:snapshot', () => null),
    status: useState<LiveStatus | null>('live:status', () => null),
    history: useState<HistoryStatus | null>('live:history', () => null),
    connected: useState<boolean>('live:connected', () => false)
  }
}
