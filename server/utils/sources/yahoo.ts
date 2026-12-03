/**
 * Yahoo Finance: fechamentos SEM ajuste por proventos (só desdobramentos).
 * São esses que dizem quanto a ação custava de verdade em cada mês, para o P/L e o P/VP.
 */
import { fetchJson } from '../http'
import { cached, DAY } from '../cache'

interface YahooChart {
  chart: { result: { timestamp?: number[], indicators: { quote: { close: (number | null)[] }[] } }[] | null }
}

/** AAAAMM → fechamento no primeiro pregão do mês. */
export async function getMonthlyCloses(ticker: string, from: Date, to: Date): Promise<Record<number, number>> {
  return cached(`yahoo:monthly:${ticker}:${from.toISOString().slice(0, 10)}`, DAY, async () => {
    const p1 = Math.floor(from.getTime() / 1000)
    const p2 = Math.floor(to.getTime() / 1000)
    const j = await fetchJson<YahooChart>(
      `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}.SA?period1=${p1}&period2=${p2}&interval=1d`,
      { gapMs: 300 }
    )
    const r = j.chart.result?.[0]
    const out: Record<number, number> = {}
    if (!r?.timestamp) return out
    const close = r.indicators.quote[0]?.close ?? []
    r.timestamp.forEach((ts, i) => {
      const c = close[i]
      if (c == null) return
      // Os pregões da B3 começam às 10h de Brasília; +3h deixa a data em UTC no mesmo dia
      const d = new Date(ts * 1000 + 3 * 3600 * 1000)
      const ym = d.getUTCFullYear() * 100 + d.getUTCMonth() + 1
      if (out[ym] == null) out[ym] = c
    })
    return out
  })
}
