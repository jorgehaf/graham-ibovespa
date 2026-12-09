/**
 * Há quantos dias cada ação está no status de Graham de hoje.
 * Na primeira vez, estima pelo histórico (mês a mês); depois, guarda o dia em que o status
 * muda, a cada atualização da triagem.
 */
import { statusSince, type BtTicker } from '#shared/backtest'
import type { Outcome, ScreenerSnapshot } from '#shared/types'
import { getDataset } from './history'

export interface StatusDesde {
  outcome: Outcome
  /** AAAA-MM-DD */
  since: string
  /**
   * historico: estimado pelos balanços e preços do passado; registro: visto mudar por aqui;
   * inicio: o histórico não confirma o status de hoje, então a contagem começou no 1º registro
   */
  fonte: 'historico' | 'registro' | 'inicio'
}

const KEY = 'graham:status-desde'
const hoje = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })).toLocaleDateString('sv-SE')
const isoDe = (d: number) => `${String(d).slice(0, 4)}-${String(d).slice(4, 6)}-${String(d).slice(6, 8)}`

export async function statusDesde(snapshot: ScreenerSnapshot | null): Promise<Record<string, StatusDesde>> {
  const storage = useStorage('cache')
  const guardado = (await storage.getItem<Record<string, StatusDesde>>(KEY)) ?? {}
  if (!snapshot) return guardado

  const dataset = getDataset()
  const porTicker = new Map<string, BtTicker>()
  for (const tk of dataset?.tickers ?? []) {
    porTicker.set(tk.ticker, tk)
    for (const [n] of tk.names ?? []) if (!porTicker.has(n)) porTicker.set(n, tk)
  }

  const dia = hoje()
  let mudou = false
  for (const r of snapshot.rows) {
    if (!r.complete && r.outcome !== 'cara') continue
    const antes = guardado[r.ticker]
    if (antes && antes.outcome === r.outcome) continue
    if (antes) {
      // Mudou de status desde a última vez: conta a partir de hoje
      guardado[r.ticker] = { outcome: r.outcome, since: dia, fonte: 'registro' }
    } else {
      const tk = porTicker.get(r.ticker)
      const d = tk && dataset ? statusSince(tk, dataset.market, r.outcome) : null
      if (!d && !dataset) continue // Sem histórico ainda: espera para estimar
      guardado[r.ticker] = d ? { outcome: r.outcome, since: isoDe(d), fonte: 'historico' } : { outcome: r.outcome, since: dia, fonte: 'inicio' }
    }
    mudou = true
  }
  if (mudou) await storage.setItem(KEY, guardado)
  return guardado
}
