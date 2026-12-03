import type { BtMarket, BtTicker } from '#shared/backtest'
import { quarterAvailability } from '#shared/backtest'
import { isRetailOrAirline } from '#shared/graham'
import { getIbovespaMembers } from './sources/b3'
import {
  getAdjustedPrices, getAnnualResults, getDividendsByYear, getEquity, getIbovespaSeries, getQuarterlyResults, getQuotes
} from './sources/statusinvest'
import { getMonthlyCloses } from './sources/yahoo'
import { getCdiMonthly, getPoupancaMonthly } from './sources/bcb'
import { hub } from './hub'

/** O backteste usa dados a partir de novembro de 2016 (10 anos). */
export const HISTORY_FROM = new Date(Date.UTC(2016, 10, 1))

interface Dataset { tickers: BtTicker[], market: BtMarket, loadedAt: number }

const g = globalThis as unknown as { __grahamDataset?: Dataset | null, __grahamHistoryJob?: Promise<void> | null }

export function getDataset(): Dataset | null {
  return g.__grahamDataset ?? null
}

export function startHistoryLoad(): Promise<void> {
  if (g.__grahamHistoryJob) return g.__grahamHistoryJob
  g.__grahamHistoryJob = loadHistory()
    .catch((e) => {
      hub.setHistory({ state: 'error', message: `Não consegui montar o histórico: ${(e as Error).message}` })
    })
    .finally(() => { g.__grahamHistoryJob = null })
  return g.__grahamHistoryJob
}

async function loadHistory(): Promise<void> {
  const to = new Date()
  const errors: string[] = []
  hub.setHistory({ state: 'loading', done: 0, total: 0, message: 'Buscando a carteira do Ibovespa…', errors: [] })

  const { members } = await getIbovespaMembers()
  const quotes = await getQuotes()
  const quoteBy = new Map(quotes.map(q => [q.ticker, q]))

  // Uma ação por empresa (ex.: PETR3 e PETR4): fica a de maior peso no índice
  const byCompany = new Map<string, { ticker: string, weight: number }>()
  for (const m of members) {
    const q = quoteBy.get(m.ticker)
    if (!q || !q.price || !q.marketCap) continue
    const key = q.companyId != null ? String(q.companyId) : m.ticker
    const cur = byCompany.get(key)
    if (!cur || m.weight > cur.weight) byCompany.set(key, { ticker: m.ticker, weight: m.weight })
  }
  const list = [...byCompany.values()].map(v => v.ticker)
  const total = list.length + 2
  hub.setHistory({ total, message: 'Baixando Ibovespa, CDI e poupança…' })

  const [ibov, cdi, poupanca] = await Promise.all([
    getIbovespaSeries(HISTORY_FROM, to),
    getCdiMonthly(HISTORY_FROM, to),
    getPoupancaMonthly(HISTORY_FROM, to)
  ])
  const calendar = ibov.d
  const index = new Map(calendar.map((d, i) => [d, i]))
  hub.setHistory({ done: 2 })

  const tickers: BtTicker[] = []
  for (let k = 0; k < list.length; k++) {
    const t = list[k]!
    const q = quoteBy.get(t)!
    hub.setHistory({ done: 2 + k, message: `Baixando 10 anos de ${t} (${k + 1} de ${list.length})` })
    try {
      const [prices, quarters, equity, annual, dividends] = await Promise.all([
        getAdjustedPrices(t, HISTORY_FROM, to),
        getQuarterlyResults(t),
        getEquity(t),
        getAnnualResults(t),
        getDividendsByYear(t)
      ])
      let monthlyClose: Record<number, number> = {}
      try {
        monthlyClose = await getMonthlyCloses(t, HISTORY_FROM, to)
      } catch {
        errors.push(`${t}: sem preço sem ajuste (Yahoo)`)
      }
      // Alinha os preços ao calendário do Ibovespa, repetindo o último preço em dias sem negócio
      const raw = new Array<number | null>(calendar.length).fill(null)
      prices.d.forEach((d, i) => {
        const pos = index.get(d)
        if (pos != null && prices.p[i]! > 0) raw[pos] = prices.p[i]!
      })
      let last: number | null = null
      const adj = raw.map(v => (last = v ?? last))

      const thisYear = to.getUTCFullYear()
      tickers.push({
        ticker: t,
        retail: isRetailOrAirline(q.subsector, q.segment),
        sharesEff: q.marketCap! / q.price!,
        adj,
        monthlyClose,
        quarters: quarters
          .map(x => ({ avail: quarterAvailability(x.year, x.quarter), netIncome: x.netIncome }))
          .sort((a, b) => a.avail - b.avail),
        annualNetIncome: Object.fromEntries(Object.entries(annual.netIncome).filter(([y]) => Number(y) < thisYear)),
        annualRevenue: Object.fromEntries(Object.entries(annual.revenue).filter(([y]) => Number(y) < thisYear)),
        equity,
        dividendsByYear: dividends
      })
    } catch (e) {
      errors.push(`${t}: ${(e as Error).message}`)
    }
  }

  g.__grahamDataset = { tickers, market: { calendar, ibov: ibov.p, cdi, poupanca }, loadedAt: Date.now() }
  hub.setHistory({
    state: 'ready',
    done: total,
    total,
    loadedAt: new Date().toISOString(),
    message: `Histórico pronto: ${tickers.length} empresas, de ${String(calendar[0]).slice(0, 4)} até hoje.`,
    errors
  })
}
