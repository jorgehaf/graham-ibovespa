import type { HistoryStatus, LiveStatus, ScreenerSnapshot } from '#shared/types'

/** Uma conexão de eventos ao vivo para o app inteiro. */
export default defineNuxtPlugin(() => {
  const config = useRuntimeConfig()
  const snapshot = useState<ScreenerSnapshot | null>('live:snapshot', () => null)
  const status = useState<LiveStatus | null>('live:status', () => null)
  const history = useState<HistoryStatus | null>('live:history', () => null)
  const connected = useState<boolean>('live:connected', () => false)
  if (config.public.demo) return

  const es = new EventSource('/api/stream')
  es.onopen = () => { connected.value = true }
  // O navegador reconecta sozinho; só marcamos que caiu
  es.onerror = () => { connected.value = false }
  const on = <T>(name: string, target: Ref<T>) =>
    es.addEventListener(name, (e) => { target.value = JSON.parse((e as MessageEvent<string>).data) as T })
  on('screener', snapshot)
  on('status', status)
  on('history', history)
  window.addEventListener('beforeunload', () => es.close())
})
