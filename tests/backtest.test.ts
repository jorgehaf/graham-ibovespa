import { describe, expect, it } from 'vitest'
import { DELIST_DAYS, runBacktest, screenAt, type BtMarket, type BtTicker } from '../shared/backtest'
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

/** Prazos da CVM: trimestre 45 dias depois, ano até 31/3 */
const quarterAvail = (y: number, q: number) => (q === 4 ? (y + 1) * 10000 + 331 : y * 10000 + [515, 815, 1115][q - 1]!)

function ticker(name: string, pricePath: (i: number) => number, cal = calendar): BtTicker {
  const adj = cal.map((_, i) => pricePath(i))
  const marketCap: Record<number, number> = {}
  // 1 bi de ações: preço 10 → valor de mercado 10 bi, lucro 4 bi/ano → P/L 2,5
  cal.forEach((d, i) => { const ym = Math.floor(d / 100); if (marketCap[ym] == null) marketCap[ym] = adj[i]! * 1e9 })
  const ttm = []
  for (let y = 2010; y <= 2024; y++) for (let q = 1; q <= 4; q++) ttm.push({ avail: quarterAvail(y, q), value: 4e9 })
  const annual = Array.from({ length: 16 }, (_, k) => ({ fy: 2008 + k, avail: (2009 + k) * 10000 + 331, netIncome: 2e9 + k * 2e8, revenue: 20e9 }))
  return {
    ticker: name,
    retail: false,
    adj,
    lastIdx: cal.length - 1,
    marketCap,
    ttm,
    equity: annual.map(a => ({ avail: a.avail, value: 20e9 })), // P/VP 0,5
    annual,
    dividendsByYear: Object.fromEntries(Array.from({ length: 16 }, (_, k) => [2008 + k, 1]))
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
    // Em 03/01/2022 o balanço anual mais recente é o de 2020; o de 2021 só sai em 31/03/2022.
    const t = { ...rising, equity: [{ avail: 20220331, value: 20e9 }] }
    expect(screenAt(0, [t], market, { minScore: 0, pool: 20, excludeRetail: true })).toHaveLength(0)
    // Entregue no próprio dia também não conta (a CVM recebe muito documento depois do fechamento)
    const sameDay = { ...rising, equity: [{ avail: calendar[0]!, value: 20e9 }] }
    expect(screenAt(0, [sameDay], market, { minScore: 0, pool: 20, excludeRetail: true })).toHaveLength(0)
  })

  it('só olha as ações do universo daquele mês', () => {
    const t = { ...flat, universe: { 202202: true as const } }
    expect(screenAt(0, [t], market, { minScore: 0, pool: 20, excludeRetail: true })).toHaveLength(0)
    const feb = calendar.findIndex(d => d >= 20220201)
    expect(screenAt(feb, [t], market, { minScore: 0, pool: 20, excludeRetail: true })).toHaveLength(1)
  })

  it('ignora empresa que parou de entregar balanço', () => {
    const t = { ...flat, ttm: flat.ttm.filter(p => p.avail < 20200101) }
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

  it('vende pelo último preço a ação que parou de negociar', () => {
    const stop = 100
    const gone = { ...ticker('SAIU3', i => 10 * Math.pow(1.0005, Math.min(i, stop))), lastIdx: stop, names: [['VELHO3', calendar[0]!], ['SAIU3', calendar[50]!]] as [string, number][] }
    const r2 = runBacktest([gone, flat], market, { ...base, target: 5 })
    const t = r2.strategies.find(s => s.key === 'target')!
    const sale = t.trades.find(x => x.reason === 'saiu da bolsa')!
    expect(sale.date).toBe(`${String(calendar[stop + DELIST_DAYS + 1]).slice(0, 4)}-${String(calendar[stop + DELIST_DAYS + 1]).slice(4, 6)}-${String(calendar[stop + DELIST_DAYS + 1]).slice(6)}`)
    expect(sale.price).toBeCloseTo(10 * Math.pow(1.0005, stop), 6)
    // Comprou com o código antigo e vendeu com o novo
    expect(t.trades.find(x => x.side === 'compra' && x.ticker === 'VELHO3')).toBeDefined()
    expect(sale.ticker).toBe('SAIU3')
    expect(t.open.find(o => o.ticker === 'SAIU3')).toBeUndefined()
    expect(r2.notes.some(n => n.includes('pararam de negociar'))).toBe(true)
  })

  it('a curva começa no capital e termina no valor final', () => {
    expect(target.curve[0]!.date).toBe('2022-01-03')
    expect(target.curve.at(-1)!.value).toBeCloseTo(target.finalValue, 6)
  })
})

describe('regra de venda do Graham (meta ou 2 anos)', () => {
  const cal = weekdays('2022-01-03', '2024-06-28')
  const months = [...new Set(cal.map(d => Math.floor(d / 100)))]
  const mkt: BtMarket = {
    calendar: cal,
    ibov: cal.map(() => 100_000),
    cdi: Object.fromEntries(months.map(ym => [ym, 1])),
    poupanca: Object.fromEntries(months.map(ym => [ym, 0.5]))
  }
  // Cai devagar: nunca bate a meta
  const falling = ticker('CAI3', i => 10 * Math.pow(0.9998, i), cal)
  const p: BacktestParams = { ...base, end: '2024-06', target: 0.5, sellRule: 'graham' }

  it('vende com 2 anos na carteira, mesmo no prejuízo', () => {
    const t = runBacktest([falling], mkt, p).strategies.find(s => s.key === 'target')!
    const sale = t.trades.find(x => x.side === 'venda')!
    expect(sale.reason).toBe('prazo')
    expect(sale.date).toBe('2024-01-03')
    expect(sale.pnlPct!).toBeLessThan(0)
    expect(t.label).toContain('2 anos')
  })

  it('só com a meta, segura até o fim', () => {
    const t = runBacktest([falling], mkt, { ...p, sellRule: 'meta' }).strategies.find(s => s.key === 'target')!
    expect(t.trades.some(x => x.side === 'venda')).toBe(false)
  })
})
