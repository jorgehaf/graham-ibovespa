import type {
  BacktestParams, BacktestResult, BenchmarkResult, CurvePoint, OpenPosition, StrategyKey, StrategyResult, Trade
} from './types'

/* ----------------------------------------------------------------------------
 * Dados de entrada do backteste. Datas são inteiros AAAAMMDD; meses, AAAAMM.
 * -------------------------------------------------------------------------- */

export interface BtPoint {
  /** Data a partir da qual o número já era público (AAAAMMDD) */
  avail: number
  value: number
}

export interface BtAnnual {
  fy: number
  avail: number
  netIncome: number | null
  revenue: number | null
}

export interface BtTicker {
  /** Código mais recente do papel; é a chave das operações */
  ticker: string
  /** Códigos ao longo do tempo: [código, primeiro pregão com ele] */
  names?: [string, number][]
  retail: boolean
  /** Retorno total (proventos reinvestidos), alinhado ao calendário */
  adj: (number | null)[]
  /** Último pregão com negócio (índice do calendário) */
  lastIdx: number
  /** AAAAMM → valor de mercado no 1º pregão do mês, com preço e ações daquele dia */
  marketCap: Record<number, number>
  /** AAAAMM em que o papel estava entre os mais negociados; sem o campo, todos os meses */
  universe?: Record<number, true>
  /** AAAAMM em que a empresa estaria na carteira do Ibovespa (regra da B3 aplicada à cotação) */
  ibov?: Record<number, true>
  /** Lucro dos últimos 12 meses, a cada balanço entregue */
  ttm: BtPoint[]
  /** Patrimônio dos controladores, a cada balanço entregue */
  equity: BtPoint[]
  annual: BtAnnual[]
  /** Ano → proventos em dinheiro por ação (data "com" no ano) */
  dividendsByYear: Record<number, number>
}

export interface BtMarket {
  /** Pregões, AAAAMMDD, em ordem */
  calendar: number[]
  /** Ibovespa alinhado ao calendário */
  ibov: number[]
  /** AAAAMM → CDI do mês, em % */
  cdi: Record<number, number>
  /** AAAAMM → rendimento da poupança no mês (aniversário dia 1), em % */
  poupanca: Record<number, number>
}

export interface Candidate {
  ticker: string
  score: number
  pl: number
  pvp: number
  upside: number
}

export const POOL_SIZE = 20
export const FEE_RATE = 0.0005
export const TAX_RATE = 0.15
export const TAX_EXEMPT_MONTHLY_SALES = 20_000
/** Pregões sem negócio a partir dos quais a posição é vendida pelo último preço (saiu da bolsa) */
export const DELIST_DAYS = 21

export function toIsoDate(d: number): string {
  const s = String(d)
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
}

export function monthStartInt(month: string): number {
  const [y, m] = month.split('-').map(Number)
  return y! * 10000 + m! * 100 + 1
}

export function monthEndInt(month: string): number {
  const [y, m] = month.split('-').map(Number)
  return y! * 10000 + m! * 100 + 31
}

const ymOf = (d: number) => Math.floor(d / 100)

/**
 * O valor mais recente já público antes do pregão t (pontos em ordem de avail). Documento
 * entregue no próprio dia não conta: a CVM recebe muitos depois do fechamento.
 */
function asOf<T extends { avail: number }>(points: T[], t: number): T | null {
  let found: T | null = null
  for (const p of points) {
    if (p.avail >= t) break
    found = p
  }
  return found
}

/** Código do papel numa data (a empresa pode ter trocado de código depois). */
export function nameAt(tk: BtTicker, date: number): string {
  let name = tk.ticker
  for (const [n, from] of tk.names ?? []) if (from <= date) name = n
  return name
}

/* ------------------------------- Triagem mensal ------------------------------ */

/**
 * A triagem de Graham num dia do passado, usando só o que era público naquele dia: o último
 * balanço entregue à CVM até a véspera, o preço do dia e a quantidade de ações daquele balanço.
 * Testa 6 dos 7 critérios: liquidez corrente histórica não entra.
 */
export function screenAt(
  i: number,
  tickers: BtTicker[],
  market: BtMarket,
  opts: { minScore: number, pool: number, excludeRetail: boolean, onlyIbov?: boolean }
): Candidate[] {
  const ym = ymOf(market.calendar[i]!)
  const out: Candidate[] = []

  for (const tk of tickers) {
    if (opts.excludeRetail && tk.retail) continue
    if (tk.universe && !tk.universe[ym]) continue
    if (opts.onlyIbov && !tk.ibov?.[ym]) continue
    const g = gradeAt(i, tk, market)
    if (!g) continue
    if (g.product >= 22.5 || g.score < opts.minScore) continue
    out.push({ ticker: tk.ticker, score: g.score, pl: g.pl, pvp: g.pvp, upside: Math.sqrt(22.5 / g.product) - 1 })
  }

  out.sort((a, b) => b.score - a.score || b.upside - a.upside)
  return out.slice(0, opts.pool)
}

export interface Grade {
  /** Critérios que passam, dos 6 testáveis no passado */
  score: number
  pl: number
  pvp: number
  /** P/L × P/VP; infinito com prejuízo */
  product: number
}

/** Nota de Graham de uma ação num pregão do passado, com o que era público naquele dia. */
export function gradeAt(i: number, tk: BtTicker, market: BtMarket): Grade | null {
  const t = market.calendar[i]!
  const year = Math.floor(t / 10000)
  const ym = ymOf(t)
  {
    if (i > tk.lastIdx) return null
    const marketCap = tk.marketCap[ym]
    if (!(marketCap != null && marketCap > 0)) return null

    // Balanço com mais de um ano é de empresa que parou de entregar
    const last = asOf(tk.ttm, t)
    if (!last || last.avail < t - 10000) return null
    const ttm = last.value
    const eq = asOf(tk.equity, t)?.value
    if (!(eq != null && eq > 0)) return null
    const pl = ttm > 0 ? marketCap / ttm : -1
    const pvp = marketCap / eq

    const ni: Record<number, number> = {}
    const revenue: Record<number, number> = {}
    let fy = 0
    for (const a of tk.annual) {
      if (a.avail >= t) break
      if (a.netIncome != null) ni[a.fy] = a.netIncome
      if (a.revenue != null) revenue[a.fy] = a.revenue
      if (a.fy > fy) fy = a.fy
    }
    if (!fy) return null
    const years = Object.keys(ni).map(Number)
    const firstYear = years.length ? Math.min(...years) : 9999
    const y0 = Math.max(fy - 9, firstYear)
    let c3 = fy - y0 + 1 >= 6
    for (let y = y0; y <= fy; y++) if (!((ni[y] ?? 0) > 0)) c3 = false
    const recent = [ni[fy - 2], ni[fy - 1], ni[fy]]
    const old = [ni[y0], ni[y0 + 1], ni[y0 + 2]]
    const avgRecent = recent.every(v => v != null) ? (recent as number[]).reduce((a, b) => a + b, 0) / 3 : NaN
    const avgOld = old.every(v => v != null) ? (old as number[]).reduce((a, b) => a + b, 0) / 3 : NaN
    const c5 = fy - y0 >= 5 && avgOld > 0 && avgRecent >= (4 / 3) * avgOld
    const c6 = avgRecent > 0 && marketCap / avgRecent <= 15
    const c7 = pvp <= 1.5
    const c1 = (revenue[fy] ?? 0) >= 3e9 || marketCap >= 10e9
    let c4 = true
    for (let y = Math.max(2007, year - 20); y <= year - 1; y++) {
      if (!((tk.dividendsByYear[y] ?? 0) > 0) && y > 2008) c4 = false
    }
    const score = Number(c1) + Number(c3) + Number(c4) + Number(c5) + Number(c6) + Number(c7)
    const product = pl > 0 ? pl * pvp : Infinity
    return { score, pl, pvp, product }
  }
}

export type HistOutcome = 'aprovada' | 'quase' | 'reprovada' | 'cara'

/** Status de Graham num pregão do passado, pelos 6 critérios testáveis. */
export function outcomeAt(i: number, tk: BtTicker, market: BtMarket): HistOutcome | null {
  const g = gradeAt(i, tk, market)
  if (!g) return null
  if (g.pl > 0 && g.product > 22.5) return 'cara'
  const fails = 6 - g.score
  return fails === 0 ? 'aprovada' : fails === 1 ? 'quase' : 'reprovada'
}

/**
 * Desde quando a ação está no status de hoje, voltando mês a mês (o valor de mercado do
 * histórico é do 1º pregão de cada mês). Devolve o 1º pregão do mês mais antigo da sequência,
 * ou null se o histórico de hoje já não bate com o status ao vivo.
 */
export function statusSince(tk: BtTicker, market: BtMarket, outcome: HistOutcome): number | null {
  const cal = market.calendar
  const starts: number[] = []
  for (let i = Math.min(tk.lastIdx, cal.length - 1); i >= 0; i--) {
    if (i === 0 || ymOf(cal[i]!) !== ymOf(cal[i - 1]!)) starts.push(i)
  }
  let since: number | null = null
  for (const i of starts) {
    if (outcomeAt(i, tk, market) !== outcome) break
    since = cal[i]!
  }
  return since
}

/* --------------------------------- Simulação --------------------------------- */

interface Position {
  shares: number
  cost: number
  entry: number
  entryIdx: number
  entryDate: number
}

function tradingDaysPerMonth(calendar: number[]): Map<number, number> {
  const m = new Map<number, number>()
  for (const d of calendar) m.set(ymOf(d), (m.get(ymOf(d)) ?? 0) + 1)
  return m
}

function isFirstOfMonth(calendar: number[], i: number, start: number): boolean {
  return i === start || ymOf(calendar[i]!) !== ymOf(calendar[i - 1]!)
}

const LABELS: Record<StrategyKey, (p: BacktestParams) => string> = {
  target: p => p.sellRule === 'graham'
    ? `Regra do Graham: vende com +${Math.round(p.target * 100)}% ou em 2 anos`
    : `Suas regras: vende com +${Math.round(p.target * 100)}%`
}

export function runStrategy(
  key: StrategyKey,
  tickers: BtTicker[],
  market: BtMarket,
  params: BacktestParams,
  range: { start: number, end: number },
  screen: (i: number) => Candidate[]
): StrategyResult {
  const { calendar } = market
  const byTicker = new Map(tickers.map(t => [t.ticker, t]))
  const days = tradingDaysPerMonth(calendar)
  const price = (tk: string, i: number) => byTicker.get(tk)!.adj[i] ?? null
  const name = (tk: string, i: number) => nameAt(byTicker.get(tk)!, calendar[i]!)

  let cash = params.capital
  const pos = new Map<string, Position>()
  const trades: Trade[] = []
  const curve: CurvePoint[] = []
  const holdDays: number[] = []
  const buyCount = new Map<string, number>()
  let taxes = 0
  let fees = 0
  let buys = 0
  let sells = 0
  let monthSales = 0
  let monthGains = 0
  let curMonth: number | null = null
  let peak = 0
  let maxDd = 0
  let cashShareSum = 0
  let dayCount = 0

  const settleMonthTax = () => {
    if (monthSales > TAX_EXEMPT_MONTHLY_SALES && monthGains > 0) {
      const tax = TAX_RATE * monthGains
      cash -= tax
      taxes += tax
    }
    monthSales = 0
    monthGains = 0
  }

  const sell = (tk: string, fraction: number, i: number, reason: Trade['reason']) => {
    const p = pos.get(tk)!
    const px = price(tk, i)!
    const value = p.shares * fraction * px
    const fee = value * FEE_RATE
    const cost = p.cost * fraction
    cash += value - fee
    fees += fee
    monthSales += value
    monthGains += value - fee - cost
    trades.push({
      date: toIsoDate(calendar[i]!), ticker: name(tk, i), side: 'venda', price: px, value,
      pnl: value - fee - cost, pnlPct: (value - fee) / cost - 1, reason
    })
    if (fraction >= 0.999999) {
      holdDays.push(i - p.entryIdx)
      pos.delete(tk)
      sells++
    } else {
      p.shares *= 1 - fraction
      p.cost -= cost
    }
  }

  const buy = (tk: string, amount: number, i: number, reason: Trade['reason']) => {
    const px = price(tk, i)
    if (!(px != null && px > 0) || amount <= 1 || i > byTicker.get(tk)!.lastIdx) return false
    const fee = amount * FEE_RATE
    cash -= amount
    fees += fee
    const existing = pos.get(tk)
    if (existing) {
      existing.shares += (amount - fee) / px
      existing.cost += amount
    } else {
      pos.set(tk, { shares: (amount - fee) / px, cost: amount, entry: px, entryIdx: i, entryDate: calendar[i]! })
      buys++
      buyCount.set(tk, (buyCount.get(tk) ?? 0) + 1)
    }
    trades.push({ date: toIsoDate(calendar[i]!), ticker: name(tk, i), side: 'compra', price: px, value: amount, pnl: null, pnlPct: null, reason })
    return true
  }

  for (let i = range.start; i <= range.end; i++) {
    const ym = ymOf(calendar[i]!)
    if (curMonth !== null && ym !== curMonth) settleMonthTax()
    curMonth = ym
    if (i > range.start && params.cashYieldsCdi && market.cdi[ym] != null) {
      cash *= Math.pow(1 + market.cdi[ym]! / 100, 1 / days.get(ym)!)
    }

    // Ação que parou de negociar (incorporada, fechou o capital, quebrou) sai pelo último preço
    for (const tk of [...pos.keys()]) {
      if (i > byTicker.get(tk)!.lastIdx + DELIST_DAYS) sell(tk, 1, i, 'saiu da bolsa')
    }

    // Regra da meta: vende quando o preço (com dividendos) sobe a meta desde a compra
    for (const [tk, p] of [...pos]) {
      const px = price(tk, i)
      if (px != null && i > p.entryIdx && px >= p.entry * (1 + params.target)) sell(tk, 1, i, 'meta')
      // Regra de Graham: 2 anos na carteira e sai, mesmo no prejuízo
      else if (params.sellRule === 'graham' && calendar[i]! >= p.entryDate + 20000) sell(tk, 1, i, 'prazo')
    }

    // Todo mês compra as melhores que ainda não estão na carteira; só vende pela regra acima
    const monthStart = isFirstOfMonth(calendar, i, range.start)
    if (monthStart) {
      for (const c of screen(i)) {
        if (pos.has(c.ticker)) continue
        if (cash < params.positionSize) break
        buy(c.ticker, params.positionSize, i, 'ranking')
      }
    }

    let value = cash
    for (const [tk, p] of pos) value += p.shares * (price(tk, i) ?? 0)
    if (value > peak) peak = value
    if (peak > 0) maxDd = Math.max(maxDd, 1 - value / peak)
    cashShareSum += value > 0 ? Math.max(cash, 0) / value : 0
    dayCount++
    if (monthStart || i === range.end) curve.push({ date: toIsoDate(calendar[i]!), value })
  }
  settleMonthTax()

  let finalValue = cash
  const open: OpenPosition[] = []
  for (const [tk, p] of pos) {
    const px = price(tk, range.end) ?? 0
    const v = p.shares * px
    finalValue += v
    open.push({ ticker: name(tk, range.end), since: toIsoDate(p.entryDate), value: v, returnPct: px / p.entry - 1 })
  }
  open.sort((a, b) => a.returnPct - b.returnPct)
  if (curve.length) curve[curve.length - 1]!.value = finalValue

  const years = (range.end - range.start) / 252
  return {
    key,
    label: LABELS[key](params),
    curve,
    finalValue,
    totalReturn: finalValue / params.capital - 1,
    cagr: years > 0 ? Math.pow(finalValue / params.capital, 1 / years) - 1 : 0,
    maxDrawdown: maxDd,
    avgCashPct: dayCount ? cashShareSum / dayCount : 0,
    taxes,
    fees,
    buys,
    sells,
    avgHoldDays: holdDays.length ? holdDays.reduce((a, b) => a + b, 0) / holdDays.length : null,
    trades,
    open,
    mostBought: [...buyCount].map(([ticker, count]) => ({ ticker, count })).sort((a, b) => b.count - a.count).slice(0, 10)
  }
}

export function runBenchmarks(market: BtMarket, capital: number, range: { start: number, end: number }): BenchmarkResult[] {
  const { calendar, ibov } = market
  const days = tradingDaysPerMonth(calendar)
  const curves: Record<'ibov' | 'cdi' | 'poupanca', CurvePoint[]> = { ibov: [], cdi: [], poupanca: [] }
  const dd = { ibov: 0, cdi: 0, poupanca: 0 }
  const peak = { ibov: 0, cdi: 0, poupanca: 0 }
  let cdi = capital
  let poup = capital
  let ib = capital
  for (let i = range.start; i <= range.end; i++) {
    const ym = ymOf(calendar[i]!)
    if (i > range.start && market.cdi[ym] != null) cdi *= Math.pow(1 + market.cdi[ym]! / 100, 1 / days.get(ym)!)
    const monthStart = isFirstOfMonth(calendar, i, range.start)
    if (monthStart && i > range.start) {
      const prev = ymOf(calendar[i - 1]!)
      if (market.poupanca[prev] != null) poup *= 1 + market.poupanca[prev]! / 100
    }
    ib = capital * ibov[i]! / ibov[range.start]!
    for (const [k, v] of [['ibov', ib], ['cdi', cdi], ['poupanca', poup]] as const) {
      if (v > peak[k]) peak[k] = v
      dd[k] = Math.max(dd[k], 1 - v / peak[k])
    }
    if (monthStart || i === range.end) {
      const date = toIsoDate(calendar[i]!)
      curves.ibov.push({ date, value: ib })
      curves.cdi.push({ date, value: cdi })
      curves.poupanca.push({ date, value: poup })
    }
  }
  const make = (key: BenchmarkResult['key'], label: string, v: number): BenchmarkResult => ({
    key, label, curve: curves[key], finalValue: v, totalReturn: v / capital - 1, maxDrawdown: dd[key]
  })
  return [make('ibov', 'Ibovespa', ib), make('cdi', 'CDI', cdi), make('poupanca', 'Poupança', poup)]
}

/** Roda as três estratégias e os três comparativos no mesmo período. */
export function runBacktest(tickers: BtTicker[], market: BtMarket, params: BacktestParams): BacktestResult {
  const { calendar } = market
  const startInt = monthStartInt(params.start)
  const endInt = monthEndInt(params.end)
  const start = calendar.findIndex(d => d >= startInt)
  let end = -1
  for (let i = 0; i < calendar.length; i++) if (calendar[i]! <= endInt) end = i
  if (start < 0 || end <= start) throw new Error('Não há pregões suficientes nesse período.')

  const cache = new Map<number, Candidate[]>()
  const opts = { minScore: params.minScore, pool: POOL_SIZE, excludeRetail: params.excludeRetail, onlyIbov: params.market === 'ibov' }
  const screen = (i: number) => {
    let c = cache.get(i)
    if (!c) { c = screenAt(i, tickers, market, opts); cache.set(i, c) }
    return c
  }
  const range = { start, end }
  const strategies = (['target'] as const).map(k => runStrategy(k, tickers, market, params, range, screen))
  const benchmarks = runBenchmarks(market, params.capital, range)

  const notes: string[] = []
  const delisted = strategies.reduce((n, s) => n + s.trades.filter(t => t.reason === 'saiu da bolsa').length, 0)
  if (delisted > 0) {
    notes.push(`${delisted} ${delisted === 1 ? 'venda foi' : 'vendas foram'} pelo último preço de ações que pararam de negociar (incorporação, fechamento de capital ou recuperação judicial).`)
  }
  return {
    params,
    period: { start: toIsoDate(calendar[start]!), end: toIsoDate(calendar[end]!) },
    strategies,
    benchmarks,
    notes,
    demo: false
  }
}
