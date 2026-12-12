/**
 * Yahoo Finance (endpoints não oficiais, os mesmos do site deles):
 * - cotação atual em lotes de 20 ações (spark)
 * - histórico de proventos por ação
 * - fechamentos SEM ajuste por proventos (só desdobramentos), para o P/L e o P/VP do backteste
 */
import { msg, MsgError } from '#shared/msg'
import { fetchJson, type SourceError } from '../http'
import { cached, DAY, HOUR, MINUTE, peekCached } from '../cache'

const Q1 = 'https://query1.finance.yahoo.com'
const GAP = 300

/** Chave curta para o cache de um lote de códigos. */
function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return `${h.toString(36)}${s.length}`
}

export interface YahooQuote {
  price: number
  /** Nome da empresa, ex.: "WEG S.A." */
  name: string | null
  /** Momento do último negócio (ms) */
  time: number
}

interface SparkResponse {
  spark: {
    result: { symbol: string, response?: { meta?: { regularMarketPrice?: number, regularMarketTime?: number, longName?: string, shortName?: string } }[] }[] | null
  }
}

/**
 * Cotação de várias ações, 20 por pedido (o limite do Yahoo).
 * suffix: '.SA' para a B3; '' para códigos do próprio Yahoo, como BTC-BRL, AAPL ou USDBRL=X.
 */
export async function getYahooQuotes(tickers: string[], maxAgeMs = 4 * MINUTE, suffix = '.SA'): Promise<Record<string, YahooQuote>> {
  const sorted = [...new Set(tickers)].sort()
  const out: Record<string, YahooQuote> = {}
  const tag = suffix === '.SA' ? '' : ':raw'
  for (let i = 0; i < sorted.length; i += 20) {
    const batch = sorted.slice(i, i + 20)
    const part = await cached(`yahoo:spark${tag}:${hash(batch.join(','))}`, maxAgeMs, async () => {
      const symbols = batch.map(t => encodeURIComponent(`${t}${suffix}`)).join(',')
      let j: SparkResponse
      try {
        j = await fetchJson<SparkResponse>(`${Q1}/v7/finance/spark?symbols=${symbols}&range=1d&interval=1d`, { gapMs: GAP })
      } catch (e) {
        // Lote só com códigos que não existem: o Yahoo responde 404
        if ((e as SourceError).status === 404) return {}
        throw e
      }
      const res: Record<string, YahooQuote> = {}
      for (const r of j.spark.result ?? []) {
        const m = r.response?.[0]?.meta
        if (!m?.regularMarketPrice || !m.regularMarketTime) continue
        res[suffix && r.symbol.endsWith(suffix) ? r.symbol.slice(0, -suffix.length) : r.symbol] = { price: m.regularMarketPrice, name: m.longName ?? m.shortName ?? null, time: m.regularMarketTime * 1000 }
      }
      return res
    })
    Object.assign(out, part)
  }
  return out
}

interface DividendChart {
  chart: { result: { events?: { dividends?: Record<string, { amount: number, date: number }> } }[] | null }
}

/** Proventos por ação somados por ano da data ex (o Yahoo inclui JCP). */
/** Proventos guardados da última busca, mesmo vencidos, para a tela abrir na hora. */
export function peekYahooDividends(ticker: string): Promise<Record<number, number> | null> {
  return peekCached(`yahoo:div2:${ticker}`)
}

export async function getYahooDividends(ticker: string): Promise<Record<number, number>> {
  // Com range=max ou intervalo mensal o Yahoo corta proventos recentes; período explícito e
  // intervalo semanal devolvem a série inteira (começa em 2008 para a maioria das ações).
  return cached(`yahoo:div2:${ticker}`, DAY, async () => {
    const now = Math.floor(Date.now() / 1000)
    const j = await fetchJson<DividendChart>(`${Q1}/v8/finance/chart/${ticker}.SA?period1=946684800&period2=${now}&interval=1wk&events=div`, { gapMs: GAP })
    const out: Record<number, number> = {}
    for (const d of Object.values(j.chart.result?.[0]?.events?.dividends ?? {})) {
      const y = new Date(d.date * 1000).getUTCFullYear()
      out[y] = (out[y] ?? 0) + d.amount
    }
    return out
  })
}

interface YahooChart {
  chart: { result: { timestamp?: number[], indicators: { quote: { close: (number | null)[] }[] } }[] | null }
}

/** Fechamentos diários do Ibovespa (^BVSP), como pregões AAAAMMDD. */
export async function getIbovespaDaily(from: Date, to: Date): Promise<{ d: number[], p: number[] }> {
  return cached(`yahoo:bvsp:${from.toISOString().slice(0, 10)}`, 12 * HOUR, async () => {
    const p1 = Math.floor(from.getTime() / 1000)
    const p2 = Math.floor(to.getTime() / 1000)
    const j = await fetchJson<YahooChart>(`${Q1}/v8/finance/chart/%5EBVSP?period1=${p1}&period2=${p2}&interval=1d`, { gapMs: GAP })
    const r = j.chart.result?.[0]
    const out = { d: [] as number[], p: [] as number[] }
    const close = r?.indicators.quote[0]?.close ?? []
    r?.timestamp?.forEach((ts, i) => {
      const c = close[i]
      if (c == null) return
      const d = new Date(ts * 1000 + 3 * 3600 * 1000)
      const day = Number(d.toISOString().slice(0, 10).replaceAll('-', ''))
      if (out.d.at(-1) === day) { out.p[out.p.length - 1] = c; return }
      out.d.push(day)
      out.p.push(c)
    })
    if (out.d.length < 20) throw new MsgError(msg('erros.fonte.serieIbovespaVazia'))
    return out
  })
}

interface FiiChart {
  chart: {
    result: {
      timestamp?: number[]
      events?: { dividends?: Record<string, { amount: number, date: number }> }
      indicators: { quote: { close: (number | null)[], volume: (number | null)[] }[] }
    }[] | null
  }
}

/**
 * Rendimentos por cota (data ex) dos últimos 6 anos e a média negociada por dia nas últimas
 * 13 semanas, em R$, num só pedido semanal.
 */
export async function getYahooFiiHistory(ticker: string): Promise<{ rendimentos: { data: string, valor: number }[], volumeDiario: number | null }> {
  return cached(`yahoo:fii:${ticker}`, DAY, async () => {
    const now = Math.floor(Date.now() / 1000)
    // Com início recente o Yahoo corta os rendimentos mais antigos; desde 2000 vem a série inteira
    const from = 946684800
    let j: FiiChart
    try {
      j = await fetchJson<FiiChart>(`${Q1}/v8/finance/chart/${ticker}.SA?period1=${from}&period2=${now}&interval=1wk&events=div`, { gapMs: GAP })
    } catch (e) {
      if ((e as SourceError).status === 404) return { rendimentos: [], volumeDiario: null }
      throw e
    }
    const r = j.chart.result?.[0]
    const rendimentos = Object.values(r?.events?.dividends ?? {})
      .map(d => ({ data: new Date(d.date * 1000 - 3 * 3600 * 1000).toISOString().slice(0, 10), valor: d.amount }))
      .sort((a, b) => a.data.localeCompare(b.data))
    const q = r?.indicators.quote[0]
    let total = 0
    let semanas = 0
    const n = r?.timestamp?.length ?? 0
    for (let i = Math.max(0, n - 14); i < n - 1; i++) {
      // A última semana está pela metade: fica de fora
      const c = q?.close[i]
      const v = q?.volume[i]
      if (c == null || v == null) continue
      total += c * v
      semanas++
    }
    return { rendimentos, volumeDiario: semanas ? total / (semanas * 5) : null }
  })
}
