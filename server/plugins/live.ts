import { marketPhase } from '#shared/market'
import { hub } from '../utils/hub'
import { currentQuotes, loadFundamentals, refreshQuotes } from '../utils/screener'
import { startHistoryLoad } from '../utils/history'
import { statusDesde } from '../utils/status'
import { DAY } from '../utils/cache'

/**
 * Agendador do "ao vivo": atualiza as cotações a cada poucos minutos durante o pregão
 * e de hora em hora com o mercado fechado. Lucros e dividendos, uma vez por dia.
 */
export default defineNitroPlugin(() => {
  const config = useRuntimeConfig()
  if (config.public.demo) return
  // Em `nuxt generate` e `nuxt build` não há servidor rodando: nada a agendar
  if (import.meta.prerender) return

  const g = globalThis as unknown as { __grahamLive?: boolean }
  if (g.__grahamLive) return
  g.__grahamLive = true

  let lastQuotes = 0
  let lastFundamentals = 0
  let running = false

  const intervalFor = () => {
    const minutes = marketPhase() === 'open' ? Number(config.refreshMinutes) || 5 : Number(config.closedRefreshMinutes) || 60
    return minutes * 60_000
  }

  const tick = async () => {
    if (running) return
    running = true
    try {
      const now = Date.now()
      const phase = marketPhase()
      if (now - lastQuotes >= intervalFor()) {
        await refreshQuotes(lastQuotes > 0)
        lastQuotes = Date.now()
        // Registra o dia em que alguma ação muda de status
        await statusDesde(hub.snapshot).catch(() => {})
      }
      // Só busca o histórico depois que as cotações chegaram (sem internet, não adianta)
      if (currentQuotes().length && now - lastFundamentals >= DAY) {
        lastFundamentals = Date.now()
        await loadFundamentals()
        // Se o histórico de 10 anos já foi baixado antes, carrega do disco em segundo plano
        if (hub.history.state === 'idle' && await useStorage('cache').hasItem('cotahist:v1:A2016')) {
          void startHistoryLoad()
        }
      }
      hub.setStatus({ phase, nextRefreshAt: new Date(lastQuotes + intervalFor()).toISOString() })
    } catch {
      // o erro já foi publicado em hub.status; tenta de novo no próximo ciclo
      lastQuotes = Date.now() - intervalFor() + 60_000
    } finally {
      running = false
    }
  }

  void tick()
  setInterval(() => { void tick() }, 30_000)
})
