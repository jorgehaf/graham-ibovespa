import { describe, expect, it } from 'vitest'
import { quarterAvailability, runBacktest, screenAt, type BtMarket, type BtTicker } from '../shared/backtest'
import type { BacktestParams } from '../shared/types'

/** Dias úteis entre duas datas, como inteiros AAAAMMDD. */
function weekdays(from: string, to: string): number[] {
  const out: number[] = []
  for (let d = new Date(from + 'T12:00:00Z'); d <= new Date(to + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay()
    if (wd === 0 || wd === 6) continue
    out.push(Number(d.toISOString().slice(0, 10).replaceAll('-', '')))
  }
  return out
}

const calendar = weekdays('2022-01-03', '2023-12-29')
const n = calendar.length

function ticker(name: string, pricePath: (i: number) => number): BtTicker {
  const adj = calendar.map((_, i) => pricePath(i))
  const monthlyClose: Record<number, number> = {}
  calendar.forEach((d, i) => { const ym = Math.floor(d / 100); if (monthlyClose[ym] == null) monthlyClose[ym] = adj[i]! })
  const quarters = []
  for (let y = 2010; y <= 2023; y++) for (let q = 1; q <= 4; q++) quarters.push({ avail: quarterAvailability(y, q), netIncome: 1e9 })
  const yearsMap = (v: number) => Object.fromEntries(Array.from({ length: 16 }, (_, k) => [2008 + k, v]))
  return {
    ticker: name,
    retail: false,
    sharesEff: 1e9, // preço 10 → valor de mercado 10 bi, lucro 4 bi/ano → P/L 2,5
    adj,
    monthlyClose,
    quarters,
    annualNetIncome: Object.fromEntries(Array.from({ length: 16 }, (_, k) => [2008 + k, 2e9 + k * 2e8])),
    annualRevenue: yearsMap(20e9),
    equity: yearsMap(20e9), // P/VP 0,5
    dividendsByYear: yearsMap(1)
  }
}

// Sobe 0,1% por dia útil: bate +10% em cerca de 96 pregões. A outra fica parada.
const rising = ticker('SOBE3', i => 10 * Math.pow(1.001, i))
const flat = ticker('PARA3', () => 10)
const market: BtMarket = {
  calendar,
  ibov: calendar.map((_, i) => 100_000 * Math.pow(1.0003, i)),
  cdi: Object.fromEntries([...new Set(calendar.map(d => Math.floor(d / 100)))].map(ym => [ym, 1])),
  poupanca: Object.fromEntries([...new Set(calendar.map(d => Math.floor(d / 100)))].map(ym => [ym, 0.5]))
}

const base: BacktestParams = {
  start: '2022-01', end: '2023-12', capital: 100_000, positionSize: 10_000, target: 0.1,
  minScore: 4, rebalanceCount: 10, excludeRetail: true, cashYieldsCdi: true
}

describe('screenAt', () => {
  it('passa as duas ações baratas e ordena pelo maior desconto', () => {
    const c = screenAt(0, [flat, rising], market, { minScore: 4, pool: 20, excludeRetail: true })
    expect(c.map(x => x.ticker)).toHaveLength(2)
    expect(c[0]!.pvp).toBeCloseTo(0.5, 6)
  })

  it('não usa balanço que ainda não tinha sido publicado', () => {
    // Em 03/01/2022 o último trimestre público é o 3T21; o balanço anual mais recente é o de 2020.
    const t = { ...rising, equity: { 2021: 20e9 } }
    expect(screenAt(0, [t], market, { minScore: 0, pool: 20, excludeRetail: true })).toHaveLength(0)
  })

  it('respeita o filtro de varejo', () => {
    const c = screenAt(0, [{ ...flat, retail: true }], market, { minScore: 0, pool: 20, excludeRetail: true })
    expect(c).toHaveLength(0)
  })
})

describe('runBacktest', () => {
  const r = runBacktest([rising, flat], market, base)
  const target = r.strategies.find(s => s.key === 'target')!
  const hold = r.strategies.find(s => s.key === 'hold')!

  it('vende a ação que sobe ao bater +10% e recompra no mês seguinte', () => {
    const sells = target.trades.filter(t => t.side === 'venda' && t.ticker === 'SOBE3')
    expect(sells.length).toBeGreaterThan(3)
    for (const s of sells) expect(s.pnlPct!).toBeGreaterThanOrEqual(0.0999 - 0.002)
    expect(target.open.find(o => o.ticker === 'PARA3')).toBeDefined()
  })

  it('o caixa parado rende CDI', () => {
    // 80 mil ficam parados desde o início; 1% ao mês por 24 meses
    const noCdi = runBacktest([rising, flat], market, { ...base, cashYieldsCdi: false })
    const t2 = noCdi.strategies.find(s => s.key === 'target')!
    expect(target.finalValue).toBeGreaterThan(t2.finalValue + 15_000)
  })

  it('segurar mantém as duas ações até o fim, sem vendas', () => {
    expect(hold.sells).toBe(0)
    expect(hold.open).toHaveLength(2)
    const expected = 10_000 * (1 - 0.0005) * (rising.adj[n - 1]! / rising.adj[0]!) + 10_000 * (1 - 0.0005)
    const cash = 80_000 * Math.pow(1.01, 24)
    expect(hold.finalValue).toBeGreaterThan(expected + cash * 0.97)
    expect(hold.finalValue).toBeLessThan(expected + cash * 1.03)
  })

  it('cobra 15% de IR quando as vendas do mês passam de R$ 20 mil', () => {
    const big = runBacktest([rising, flat], market, { ...base, positionSize: 30_000 })
    const t = big.strategies.find(s => s.key === 'target')!
    expect(t.taxes).toBeGreaterThan(0)
    expect(target.taxes).toBe(0)
  })

  it('benchmarks: CDI de 1% ao mês por 24 meses', () => {
    const cdi = r.benchmarks.find(b => b.key === 'cdi')!
    // O primeiro dia não rende (é o dia do aporte), então fica um pouco abaixo de 24 meses cheios
    expect(cdi.finalValue / (100_000 * Math.pow(1.01, 24))).toBeCloseTo(1, 2)
    const poup = r.benchmarks.find(b => b.key === 'poupanca')!
    expect(poup.finalValue).toBeCloseTo(100_000 * Math.pow(1.005, 23), -2)
  })

  it('a curva começa no capital e termina no valor final', () => {
    expect(target.curve[0]!.date).toBe('2022-01-03')
    expect(target.curve.at(-1)!.value).toBeCloseTo(target.finalValue, 6)
  })
})
