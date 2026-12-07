/**
 * Triagem ao vivo de todas as ações da B3.
 * - Quem está na bolsa: lista de emissores da B3 + cadastro da CVM (FCA); a cotação confirma os códigos
 * - Cotação: Yahoo, em lotes
 * - Balanços: CVM (DFP dos últimos 11 anos e ITR do ano)
 * - Proventos: Yahoo; setor: B3
 */
import type { ScreenerRow, ScreenerSnapshot } from '#shared/types'
import { compareRows, evaluateGraham } from '#shared/graham'
import { currentYearBR, marketPhase } from '#shared/market'
import { assembleCompany, fixShareScale, marketCapOf, mergeUniverse, type CompanyFundamentals, type ListedCompany } from '#shared/cvm'
import { getListedCompanies, getStatements, type FinancialsByCnpj } from './sources/cvm'
import { getYahooDividends, getYahooQuotes, peekYahooDividends, type YahooQuote } from './sources/yahoo'
import { getClassification, getIbovespaPortfolio, getListedIssuers, type B3Classification } from './sources/b3'
import { DAY } from './cache'
import { hub } from './hub'

/** Ação sem negócio há mais que isso sai da tabela (suspensa, deslistada ou sem liquidez). */
const STALE_MS = 45 * 24 * 3600 * 1000

interface State {
  companies: ListedCompany[]
  /** Quando o universo (empresas e códigos com cotação) foi montado */
  universeAt?: number
  universeWarnings?: string[]
  /** Carteira do Ibovespa: código e peso em % */
  ibov?: Map<string, number>
  quotes: Record<string, YahooQuote>
  fundamentals: Map<string, CompanyFundamentals>
  classes: Map<string, B3Classification | null>
  dividends: Map<string, Record<number, number>>
  /** Balanços da CVM já lidos (empresa sem balanço deixa de aparecer como carregando) */
  statementsLoaded: boolean
  fundamentalsAt: number | null
  failedDividends: string[]
  statementWarnings: string[]
}

// No globalThis para sobreviver ao recarregamento do servidor em modo dev
const g = globalThis as unknown as { __grahamB3?: State }
const s: State = g.__grahamB3 ??= {
  companies: [],
  quotes: {},
  fundamentals: new Map(),
  classes: new Map(),
  dividends: new Map(),
  statementsLoaded: false,
  fundamentalsAt: null,
  failedDividends: [],
  statementWarnings: []
}
let loadingFundamentals: Promise<void> | null = null

const isLive = (q: YahooQuote | undefined): q is YahooQuote => !!q && Date.now() - q.time < STALE_MS

/**
 * Proventos da empresa por ação: em cada ano, o maior valor entre as classes (ON, PN, unit).
 * Ano sem nada no Yahoo, mas com dividendos pagos no fluxo de caixa da CVM, conta como pago
 * (o Yahoo tem buracos, e a série dele começa em 2008).
 */
function companyDividends(c: ListedCompany, f: CompanyFundamentals | undefined): Record<number, number> | null {
  let any = false
  const out: Record<number, number> = {}
  const shares = (f?.sharesOn ?? 0) + (f?.sharesPn ?? 0)
  for (const [y, paid] of Object.entries(f?.dividendsPaidByYear ?? {})) {
    if (paid > 0) { any = true; out[Number(y)] = shares > 0 ? paid / shares : paid }
  }
  for (const t of c.tickers) {
    const d = s.dividends.get(t.ticker)
    if (!d) continue
    any = true
    for (const [y, v] of Object.entries(d)) out[Number(y)] = Math.max(out[Number(y)] ?? 0, v)
  }
  return any ? out : null
}

function buildRows(): ScreenerRow[] {
  const year = currentYearBR()
  const rows: ScreenerRow[] = []
  for (const c of s.companies) {
    const f = s.fundamentals.get(c.cnpj)
    const cls = s.classes.get(c.cnpj) ?? null
    const price = (t: string) => (isLive(s.quotes[t]) ? s.quotes[t]!.price : null)
    const { marketCap } = fixShareScale(marketCapOf(c.tickers, price, f?.sharesOn ?? null, f?.sharesPn ?? null), f?.equity ?? null)
    const pl = marketCap != null && f?.ttmNetIncome ? marketCap / f.ttmNetIncome : null
    const pvp = marketCap != null && f?.equity ? marketCap / f.equity : null
    const currentRatio = f?.currentAssets != null && f.currentLiabilities ? f.currentAssets / f.currentLiabilities : null
    const annual = f
      ? Object.fromEntries(Object.entries(f.annualNetIncome).filter(([y]) => Number(y) < year))
      : s.statementsLoaded ? {} : null
    const dividends = s.fundamentalsAt ? companyDividends(c, f) ?? {} : null

    for (const t of c.tickers) {
      const q = s.quotes[t.ticker]
      if (!isLive(q)) continue
      rows.push(evaluateGraham({
        ticker: t.ticker,
        name: q.name ?? cls?.tradingName ?? c.name,
        sector: cls?.sector ?? c.cvmSector,
        subsector: cls?.subsector ?? c.cvmSector,
        segment: cls?.segment ?? '',
        weight: s.ibov?.get(t.ticker) ?? null,
        price: q.price,
        pl,
        pvp,
        lpa: pl ? q.price / pl : null,
        vpa: pvp ? q.price / pvp : null,
        currentRatio,
        marketCap,
        annualNetIncome: annual,
        annualRevenue: f?.annualRevenue ?? null,
        dividendsByYear: dividends,
        year
      }))
    }
  }
  return rows.sort(compareRows)
}

function warningsNow(): string[] {
  const w = [...(s.universeWarnings ?? []), ...s.statementWarnings]
  if (s.failedDividends.length) {
    const list = s.failedDividends
    w.push(`Sem histórico de proventos no Yahoo para ${list.length} ${list.length === 1 ? 'ação' : 'ações'}: ${list.slice(0, 12).join(', ')}${list.length > 12 ? '…' : ''}.`)
  }
  return w
}

function publish() {
  const snapshot: ScreenerSnapshot = {
    updatedAt: new Date().toISOString(),
    fundamentalsAt: s.fundamentalsAt ? new Date(s.fundamentalsAt).toISOString() : null,
    rows: buildRows(),
    warnings: warningsNow(),
    demo: false
  }
  hub.setSnapshot(snapshot)
}

/**
 * Empresas e códigos de negociação. A B3 diz quem emite ações; os códigos candidatos
 * (emissor + 3, 4, 5, 6, 11, mais os do FCA) passam pelo Yahoo uma vez por dia e só ficam
 * os que têm negócio recente.
 */
async function buildUniverse(): Promise<void> {
  hub.setStatus({ loading: true, message: 'Montando a lista de empresas da B3…' })
  const warnings: string[] = []
  const cvm = await getListedCompanies()
  const b3 = await getListedIssuers().catch((e: Error) => {
    warnings.push(`A B3 não devolveu a lista de empresas (${e.message}); usando só o cadastro da CVM, que tem falhas.`)
    return []
  })
  const candidates = mergeUniverse(cvm, b3)
  const quotes = await getYahooQuotes(candidates.flatMap(c => c.tickers.map(t => t.ticker)), DAY)
  s.companies = candidates
    .map(c => ({ ...c, tickers: c.tickers.filter(t => isLive(quotes[t.ticker])) }))
    .filter(c => c.tickers.length)
  s.ibov = await getIbovespaPortfolio().catch((e: Error) => {
    warnings.push(`A B3 não devolveu a carteira do Ibovespa (${e.message}); o filtro do Ibovespa pode ficar desatualizado.`)
    return s.ibov
  })
  s.universeAt = Date.now()
  s.universeWarnings = warnings
}

/** Atualiza as cotações (uns 25 pedidos de 20 ações) e recalcula a tabela. */
export async function refreshQuotes(force = false): Promise<void> {
  hub.setStatus({ loading: true, message: 'Atualizando cotações…', phase: marketPhase(), error: null })
  try {
    if (!s.companies.length || Date.now() - (s.universeAt ?? 0) > DAY) await buildUniverse()
    // A carteira do Ibovespa muda a cada quatro meses; o cache dela vale 12 horas
    s.ibov = await getIbovespaPortfolio().catch(() => s.ibov)
    const tickers = s.companies.flatMap(c => c.tickers.map(t => t.ticker))
    s.quotes = await getYahooQuotes(tickers, force ? 0 : undefined)
    if (!Object.keys(s.quotes).length) throw new Error('o Yahoo não devolveu nenhuma cotação')
    publish()
    hub.setStatus({ loading: false, message: 'Cotações atualizadas', error: null })
  } catch (e) {
    hub.setStatus({ loading: false, error: `Não consegui atualizar as cotações: ${(e as Error).message}` })
    throw e
  }
}

/** Balanços da CVM, setores da B3 e proventos do Yahoo. Guardados em disco (1 dia). */
export function loadFundamentals(): Promise<void> {
  if (loadingFundamentals) return loadingFundamentals
  loadingFundamentals = (async () => {
    const year = new Date().getUTCFullYear()
    const warnings: string[] = []

    // 1. Balanços: DFP desde 2010 (início dos dados abertos; os anos antigos servem para os
    //    dividendos pagos) e os ITR deste ano e do anterior
    const files: { kind: 'DFP' | 'ITR', year: number }[] = [
      ...Array.from({ length: year - 2010 }, (_, i) => ({ kind: 'DFP' as const, year: 2010 + i })),
      { kind: 'ITR', year: year - 1 },
      { kind: 'ITR', year }
    ]
    const dfps: FinancialsByCnpj[] = []
    const itrs: FinancialsByCnpj[] = []
    for (let i = 0; i < files.length; i++) {
      const f = files[i]!
      hub.setStatus({ loading: true, message: `Baixando balanços da CVM: ${f.kind} ${f.year}`, progress: { done: i, total: files.length } })
      try {
        const data = await getStatements(f.kind, f.year)
        if (data) (f.kind === 'DFP' ? dfps : itrs).push(data)
      } catch (e) {
        warnings.push(`Não consegui o ${f.kind} ${f.year} da CVM (${(e as Error).message}).`)
      }
    }
    for (const c of s.companies) {
      const f = assembleCompany(dfps.map(d => d[c.cnpj]), itrs.map(d => d[c.cnpj]))
      if (f) s.fundamentals.set(c.cnpj, f)
    }
    s.statementsLoaded = true
    s.statementWarnings = warnings
    publish()

    // 2. Setor (B3, por empresa) e proventos (Yahoo, por ação), só de quem tem cotação
    // Ibovespa primeiro: é o filtro que a tela abre
    const inIbov = (c: ListedCompany) => c.tickers.some(t => s.ibov?.has(t.ticker))
    const live = s.companies
      .filter(c => c.tickers.some(t => isLive(s.quotes[t.ticker])))
      .sort((a, b) => Number(inIbov(b)) - Number(inIbov(a)))
    const tickers = live.flatMap(c => c.tickers.filter(t => isLive(s.quotes[t.ticker])).map(t => t.ticker))

    // Proventos da última busca, mesmo de outro dia, entram na hora; a busca nova vem por trás
    for (const t of tickers) {
      if (s.dividends.has(t)) continue
      const old = await peekYahooDividends(t)
      if (old) s.dividends.set(t, old)
    }
    publish()
    const total = live.length + tickers.length
    let done = 0
    const step = (message: string) => {
      done++
      hub.setStatus({ loading: true, message, progress: { done, total } })
      if (done % 10 === 0) publish()
    }
    const failed: string[] = []
    await Promise.all([
      (async () => {
        for (const c of live) {
          try { s.classes.set(c.cnpj, await getClassification(c.cvmCode)) } catch { /* fica o setor da CVM */ }
          step(`Buscando setores na B3: ${c.name}`)
        }
      })(),
      (async () => {
        for (const t of tickers) {
          try { s.dividends.set(t, await getYahooDividends(t)) } catch { failed.push(t) }
          step(`Buscando proventos: ${t}`)
        }
      })()
    ])
    s.failedDividends = failed
    s.fundamentalsAt = Date.now()
    publish()
    hub.setStatus({ loading: false, progress: null, message: 'Balanços, setores e proventos carregados' })
  })().finally(() => { loadingFundamentals = null })
  return loadingFundamentals
}

export function fundamentalsLoadedAt(): number | null {
  return s.fundamentalsAt
}

/** Ações com cotação recente. */
export function currentQuotes(): string[] {
  return Object.keys(s.quotes).filter(t => isLive(s.quotes[t]))
}

export function getSnapshot(): ScreenerSnapshot | null {
  return hub.snapshot
}
