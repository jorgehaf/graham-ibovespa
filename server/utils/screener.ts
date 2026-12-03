import type { ScreenerRow, ScreenerSnapshot } from '#shared/types'
import { compareRows, evaluateGraham } from '#shared/graham'
import { currentYearBR, marketPhase } from '#shared/market'
import { getIbovespaMembers, type IbovMember } from './sources/b3'
import { getAnnualResults, getDividendsByYear, getQuotes, type AnnualResults, type SiQuote } from './sources/statusinvest'
import { hub } from './hub'

interface Fundamentals { annual: AnnualResults | null, dividends: Record<number, number> | null }

const g = globalThis as unknown as { __grahamFund?: Map<string, Fundamentals>, __grahamFundAt?: number | null }
const fundamentals = g.__grahamFund ??= new Map<string, Fundamentals>()

let members: IbovMember[] = []
let membersFallback = false
let quotes: SiQuote[] = []
let loadingFundamentals: Promise<void> | null = null

function buildRows(): ScreenerRow[] {
  const year = currentYearBR()
  const byTicker = new Map(quotes.map(q => [q.ticker, q]))
  const rows: ScreenerRow[] = []
  for (const m of members) {
    const q = byTicker.get(m.ticker)
    if (!q) continue
    const f = fundamentals.get(m.ticker)
    rows.push(evaluateGraham({
      ticker: m.ticker,
      name: q.companyName,
      sector: q.sector,
      subsector: q.subsector,
      segment: q.segment,
      weight: m.weight,
      price: q.price,
      pl: q.pl,
      pvp: q.pvp,
      lpa: q.lpa,
      vpa: q.vpa,
      currentRatio: q.currentRatio,
      marketCap: q.marketCap,
      annualNetIncome: f?.annual?.netIncome ?? null,
      annualRevenue: f?.annual?.revenue ?? null,
      dividendsByYear: f?.dividends ?? null,
      year
    }))
  }
  return rows.sort(compareRows)
}

function publish(warnings: string[] = []) {
  const snapshot: ScreenerSnapshot = {
    updatedAt: new Date().toISOString(),
    fundamentalsAt: g.__grahamFundAt ? new Date(g.__grahamFundAt).toISOString() : null,
    rows: buildRows(),
    warnings,
    demo: false
  }
  hub.setSnapshot(snapshot)
}

function warningsNow(): string[] {
  const w: string[] = []
  if (membersFallback) w.push('A B3 não respondeu: usando a carteira do Ibovespa de 30/11/2026.')
  const missing = members.filter(m => !quotes.some(q => q.ticker === m.ticker)).map(m => m.ticker)
  if (missing.length) w.push(`Sem cotação no Status Invest para: ${missing.join(', ')}.`)
  return w
}

/** Atualiza as cotações (um pedido só) e recalcula a tabela. */
export async function refreshQuotes(force = false): Promise<void> {
  hub.setStatus({ loading: true, message: 'Atualizando cotações…', phase: marketPhase(), error: null })
  try {
    const m = await getIbovespaMembers()
    members = m.members
    membersFallback = m.fromFallback
    quotes = await getQuotes(force ? 0 : undefined)
    publish(warningsNow())
    hub.setStatus({ loading: false, message: 'Cotações atualizadas', error: null })
  } catch (e) {
    hub.setStatus({ loading: false, error: `Não consegui atualizar as cotações: ${(e as Error).message}` })
    throw e
  }
}

/** Baixa lucros e dividendos de cada ação (guardados por 1 dia). */
export function loadFundamentals(): Promise<void> {
  if (loadingFundamentals) return loadingFundamentals
  loadingFundamentals = (async () => {
    const list = [...members]
    const failed: string[] = []
    for (let i = 0; i < list.length; i++) {
      const t = list[i]!.ticker
      hub.setStatus({ loading: true, message: `Baixando lucros e dividendos: ${t}`, progress: { done: i, total: list.length } })
      try {
        const [annual, dividends] = await Promise.all([getAnnualResults(t), getDividendsByYear(t)])
        fundamentals.set(t, { annual, dividends })
      } catch {
        failed.push(t)
      }
      if (i % 6 === 5) publish(warningsNow())
    }
    g.__grahamFundAt = Date.now()
    const w = warningsNow()
    if (failed.length) w.push(`Não consegui o histórico de: ${failed.join(', ')}. Essas ações aparecem incompletas.`)
    publish(w)
    hub.setStatus({ loading: false, progress: null, message: 'Histórico de lucros e dividendos carregado' })
  })().finally(() => { loadingFundamentals = null })
  return loadingFundamentals
}

export function fundamentalsLoadedAt(): number | null {
  return g.__grahamFundAt ?? null
}

export function currentQuotes(): SiQuote[] {
  return quotes
}

export function currentMembers(): IbovMember[] {
  return members
}

export function getSnapshot(): ScreenerSnapshot | null {
  return hub.snapshot
}
