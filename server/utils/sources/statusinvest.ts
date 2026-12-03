/**
 * Status Invest. Endpoints não oficiais (os mesmos que o site usa), então
 * podem mudar sem aviso. Pedidos em fila, com intervalo, e guardados em cache.
 */
import { fetchJson } from '../http'
import { cached, DAY, MINUTE } from '../cache'

const BASE = 'https://statusinvest.com.br'
const GAP = 900

export interface SiQuote {
  companyId: number | null
  companyName: string
  ticker: string
  price: number | null
  pl: number | null
  pvp: number | null
  lpa: number | null
  vpa: number | null
  currentRatio: number | null
  marketCap: number | null
  dy: number | null
  sector: string
  subsector: string
  segment: string
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

interface RawQuote {
  companyid?: number, companyname?: string, ticker: string, price?: number, p_l?: number, p_vp?: number,
  lpa?: number, vpa?: number, liquidezcorrente?: number, valormercado?: number, dy?: number,
  sectorname?: string, subsectorname?: string, segmentname?: string
}

/** Cotação e multiplicadores de todas as ações da bolsa, num pedido só. */
export async function getQuotes(maxAgeMs = 4 * MINUTE): Promise<SiQuote[]> {
  return cached('si:quotes', maxAgeMs, async () => {
    const search = encodeURIComponent(JSON.stringify({ Sector: '', SubSector: '', Segment: '' }))
    const j = await fetchJson<{ list: RawQuote[] }>(
      `${BASE}/category/advancedsearchresultpaginated?search=${search}&orderColumn=&isAsc=&page=0&take=1000&CategoryType=1`,
      { gapMs: GAP }
    )
    if (!j.list?.length) throw new Error('Status Invest devolveu a lista de ações vazia')
    return j.list.map(q => ({
      companyId: num(q.companyid),
      companyName: q.companyname ?? q.ticker,
      ticker: q.ticker,
      price: num(q.price),
      pl: num(q.p_l),
      pvp: num(q.p_vp),
      lpa: num(q.lpa),
      vpa: num(q.vpa),
      currentRatio: num(q.liquidezcorrente),
      marketCap: num(q.valormercado),
      dy: num(q.dy),
      sector: q.sectorname ?? '',
      subsector: q.subsectorname ?? '',
      segment: q.segmentname ?? ''
    }))
  })
}

interface RawRevenue { year: number, quarter: number, receitaLiquida?: number, lucroLiquido?: number }

export interface AnnualResults {
  netIncome: Record<number, number>
  revenue: Record<number, number>
}

/** Lucro e receita por ano. O ano corrente vem como "últimos 12 meses". */
export async function getAnnualResults(ticker: string): Promise<AnnualResults> {
  return cached(`si:annual:${ticker}`, DAY, async () => {
    const rows = await fetchJson<RawRevenue[]>(`${BASE}/acao/getrevenue?code=${ticker}&type=2&viewType=0`, { gapMs: GAP })
    const netIncome: Record<number, number> = {}
    const revenue: Record<number, number> = {}
    for (const r of rows) {
      if (typeof r.lucroLiquido === 'number') netIncome[r.year] = r.lucroLiquido
      if (typeof r.receitaLiquida === 'number') revenue[r.year] = r.receitaLiquida
    }
    return { netIncome, revenue }
  })
}

export interface QuarterResult { year: number, quarter: number, netIncome: number }

export async function getQuarterlyResults(ticker: string): Promise<QuarterResult[]> {
  return cached(`si:quarterly:${ticker}`, 7 * DAY, async () => {
    const rows = await fetchJson<RawRevenue[]>(`${BASE}/acao/getrevenue?code=${ticker}&type=2&viewType=1`, { gapMs: GAP })
    return rows
      .filter(r => r.quarter >= 1 && r.quarter <= 4 && typeof r.lucroLiquido === 'number')
      .map(r => ({ year: r.year, quarter: r.quarter, netIncome: r.lucroLiquido! }))
  })
}

/** Patrimônio líquido no fim de cada ano. */
export async function getEquity(ticker: string): Promise<Record<number, number>> {
  return cached(`si:equity:${ticker}`, 7 * DAY, async () => {
    const rows = await fetchJson<{ year: number, patrimonioLiquido?: number }[]>(
      `${BASE}/acao/getbsactivepassivechart?code=${ticker.toLowerCase()}&type=2`, { gapMs: GAP }
    )
    const out: Record<number, number> = {}
    for (const r of rows) if (typeof r.patrimonioLiquido === 'number') out[r.year] = r.patrimonioLiquido
    return out
  })
}

/** Proventos por ação somados por ano. */
export async function getDividendsByYear(ticker: string): Promise<Record<number, number>> {
  return cached(`si:dividends:${ticker}`, DAY, async () => {
    const j = await fetchJson<{ assetEarningsYearlyModels?: { rank: number, value: number }[] }>(
      `${BASE}/acao/companytickerprovents?ticker=${ticker}&chartProventsType=2`, { gapMs: GAP }
    )
    const out: Record<number, number> = {}
    for (const r of j.assetEarningsYearlyModels ?? []) out[r.rank] = r.value
    return out
  })
}

/** "30/11/26 00:00" → 20261130 */
export function parseSiDate(s: string): number {
  const [d, m, y] = s.slice(0, 8).split('/')
  return 20000000 + Number(`${y}${m}${d}`)
}

interface RawPrices { data?: { prices: { price: number, date: string }[] }[] }

const iso = (d: Date) => d.toISOString().slice(0, 10)

/** Fechamentos diários ajustados por proventos (retorno total). */
export async function getAdjustedPrices(ticker: string, from: Date, to: Date): Promise<{ d: number[], p: number[] }> {
  return cached(`si:prices:${ticker}:${iso(from)}`, DAY, async () => {
    const j = await fetchJson<RawPrices>(`${BASE}/acao/tickerpricerange?ticker=${ticker}&start=${iso(from)}&end=${iso(to)}`, { gapMs: GAP })
    const prices = j.data?.[0]?.prices ?? []
    return { d: prices.map(x => parseSiDate(x.date)), p: prices.map(x => x.price) }
  })
}

/** Pontos diários do Ibovespa. */
export async function getIbovespaSeries(from: Date, to: Date): Promise<{ d: number[], p: number[] }> {
  return cached(`si:ibov:${iso(from)}`, DAY, async () => {
    const j = await fetchJson<RawPrices>(`${BASE}/indice/tickerpricerange?ticker=ibov&start=${iso(from)}&end=${iso(to)}`, { gapMs: GAP })
    const prices = j.data?.[0]?.prices ?? []
    if (!prices.length) throw new Error('Status Invest não devolveu o histórico do Ibovespa')
    return { d: prices.map(x => parseSiDate(x.date)), p: prices.map(x => x.price) }
  })
}
