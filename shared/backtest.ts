import type {
  BacktestParams, BacktestResult, BenchmarkResult, CurvePoint, OpenPosition, StrategyKey, StrategyResult, Trade
} from './types'

/* ----------------------------------------------------------------------------
 * Dados de entrada do backteste. Datas são inteiros AAAAMMDD; meses, AAAAMM.
 * -------------------------------------------------------------------------- */

export interface BtQuarter {
  /** Data a partir da qual o resultado do trimestre já era público (AAAAMMDD) */
  avail: number
  netIncome: number
}

export interface BtTicker {
  ticker: string
  retail: boolean
  /** Valor de mercado atual ÷ preço atual: converte preço em valor de mercado */
  sharesEff: number
  /** Preço ajustado por proventos, alinhado ao calendário (retorno total) */
  adj: (number | null)[]
  /** AAAAMM → fechamento sem ajuste por proventos no 1º pregão do mês (para P/L e P/VP) */
  monthlyClose: Record<number, number>
  quarters: BtQuarter[]
  annualNetIncome: Record<number, number>
  annualRevenue: Record<number, number>
  equity: Record<number, number>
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

/** Quando o resultado de um trimestre se torna público (prazos da CVM, com folga). */
export function quarterAvailability(year: number, quarter: number): number {
  if (quarter === 1) return year * 10000 + 515
  if (quarter === 2) return year * 10000 + 815
  if (quarter === 3) return year * 10000 + 1115
  return (year + 1) * 10000 + 331
}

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

/* ------------------------------- Triagem mensal ------------------------------ */

interface ScreenStats { fallbacks: number }

/**
 * A triagem de Graham num dia do passado, usando só o que era público naquele dia.
 * Testa 6 dos 7 critérios: liquidez corrente histórica não entra.
 */
export function screenAt(
  i: number,
  tickers: BtTicker[],
  market: BtMarket,
  opts: { minScore: number, pool: number, excludeRetail: boolean },
  stats: ScreenStats = { fallbacks: 0 }
): Candidate[] {
  const t = market.calendar[i]!
  const year = Math.floor(t / 10000)
  const fy = t % 10000 >= 331 ? year - 1 : year - 2
  const ym = ymOf(t)
  const out: Candidate[] = []

  for (const tk of tickers) {
    if (opts.excludeRetail && tk.retail) continue
    let price = tk.monthlyClose[ym]
    if (price == null) {
      const a = tk.adj[i]
      if (a == null) continue
      price = a
      stats.fallbacks++
    }
    if (!(price > 0)) continue
    const marketCap = price * tk.sharesEff

    const known = tk.quarters.filter(q => q.avail <= t)
    if (known.length < 4) continue
    const ttm = known.slice(-4).reduce((s, q) => s + q.netIncome, 0)
    const eq = tk.equity[fy]
    if (!(eq != null && eq > 0)) continue
    const pl = ttm > 0 ? marketCap / ttm : -1
    const pvp = marketCap / eq

    const ni = tk.annualNetIncome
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
    const c1 = (tk.annualRevenue[fy] ?? 0) >= 3e9 || marketCap >= 10e9
    let c4 = true
    for (let y = Math.max(2007, year - 20); y <= year - 1; y++) {
      if (!((tk.dividendsByYear[y] ?? 0) > 0) && y > 2008) c4 = false
    }
    const score = Number(c1) + Number(c3) + Number(c4) + Number(c5) + Number(c6) + Number(c7)
    const product = pl > 0 ? pl * pvp : Infinity
    if (product >= 22.5 || score < opts.minScore) continue
    out.push({ ticker: tk.ticker, score, pl, pvp, upside: Math.sqrt(22.5 / product) - 1 })
  }

  out.sort((a, b) => b.score - a.score || b.upside - a.upside)
  return out.slice(0, opts.pool)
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
  target: p => `Suas regras: vende com +${Math.round(p.target * 100)}%`,
  rebalance: p => `Graham sem meta: as ${p.rebalanceCount} melhores, trocando todo mês`,
  hold: () => 'Compra as primeiras e nunca vende'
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
      date: toIsoDate(calendar[i]!), ticker: tk, side: 'venda', price: px, value,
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
    if (!(px != null && px > 0) || amount <= 1) return false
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
    trades.push({ date: toIsoDate(calendar[i]!), ticker: tk, side: 'compra', price: px, value: amount, pnl: null, pnlPct: null, reason })
    return true
  }

  for (let i = range.start; i <= range.end; i++) {
    const ym = ymOf(calendar[i]!)
    if (curMonth !== null && ym !== curMonth) settleMonthTax()
    curMonth = ym
    if (i > range.start && params.cashYieldsCdi && market.cdi[ym] != null) {
      cash *= Math.pow(1 + market.cdi[ym]! / 100, 1 / days.get(ym)!)
    }

    // Regra da meta: vende quando o preço (com dividendos) sobe a meta desde a compra
    if (key === 'target') {
      for (const [tk, p] of [...pos]) {
        const px = price(tk, i)
        if (px != null && i > p.entryIdx && px >= p.entry * (1 + params.target)) sell(tk, 1, i, 'meta')
      }
    }

    const monthStart = isFirstOfMonth(calendar, i, range.start)
    if (monthStart && !(key === 'hold' && i > range.start)) {
      const top = screen(i)
      if (key === 'rebalance') {
        const names = top.slice(0, params.rebalanceCount).map(c => c.ticker)
        for (const tk of [...pos.keys()]) if (!names.includes(tk)) sell(tk, 1, i, 'saiu do ranking')
        let total = cash
        for (const [tk, p] of pos) total += p.shares * (price(tk, i) ?? 0)
        const weight = names.length ? total / names.length : 0
        for (const tk of names) {
          const p = pos.get(tk)
          if (!p) continue
          const v = p.shares * (price(tk, i) ?? 0)
          if (v > weight * 1.0001) sell(tk, (v - weight) / v, i, 'rebalanceamento')
        }
        for (const tk of names) {
          const p = pos.get(tk)
          const v = p ? p.shares * (price(tk, i) ?? 0) : 0
          const need = Math.min(weight - v, cash)
          if (need > 1) buy(tk, need, i, p ? 'rebalanceamento' : 'ranking')
        }
      } else {
        for (const c of top) {
          if (pos.has(c.ticker)) continue
          if (cash < params.positionSize) break
          buy(c.ticker, params.positionSize, i, 'ranking')
        }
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
    open.push({ ticker: tk, since: toIsoDate(p.entryDate), value: v, returnPct: px / p.entry - 1 })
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

  const stats = { fallbacks: 0 }
  const cache = new Map<number, Candidate[]>()
  const opts = { minScore: params.minScore, pool: POOL_SIZE, excludeRetail: params.excludeRetail }
  const screen = (i: number) => {
    let c = cache.get(i)
    if (!c) { c = screenAt(i, tickers, market, opts, stats); cache.set(i, c) }
    return c
  }
  const range = { start, end }
  const strategies = (['target', 'rebalance', 'hold'] as const).map(k => runStrategy(k, tickers, market, params, range, screen))
  const benchmarks = runBenchmarks(market, params.capital, range)

  const notes: string[] = []
  const screens = cache.size || 1
  if (stats.fallbacks > 0) {
    notes.push(`Em ${stats.fallbacks} avaliações mensais (de ${screens * tickers.length}) faltou o preço sem ajuste e usei o preço ajustado por proventos, o que faz a ação parecer mais barata do que era.`)
  }
  return {
    params,
    period: { start: toIsoDate(calendar[start]!), end: toIsoDate(calendar[end]!) },
    strategies,
    benchmarks,
    valuationFallbacks: stats.fallbacks,
    notes,
    demo: false
  }
}
