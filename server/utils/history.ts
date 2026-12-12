/**
 * Monta o conjunto de 10 anos do backteste só com fontes oficiais:
 * - COTAHIST (B3): preço diário sem ajuste de todas as ações, inclusive as que saíram da bolsa
 * - B3: desdobramentos, grupamentos e proventos em dinheiro de cada emissor
 * - CVM: balanços anuais e trimestrais, cada um valendo a partir da data em que foi entregue
 * O universo de cada mês são as empresas mais negociadas nos 12 meses anteriores, então quem
 * quebrou, foi comprada ou fechou o capital entra enquanto negociava (sem viés de sobrevivência).
 */
import type { BtMarket, BtTicker } from '#shared/backtest'
import { fixShareScale, kindFromTicker, ownerAt, type ListedTicker, type TickerOwner } from '#shared/cvm'
import { isRetailOrAirline } from '#shared/graham'
import { msg, msgDeErro, MsgError, type Msg } from '#shared/msg'
import {
  alignCloses, asOf, forwardFill, ibovespaLike, issuerOfIsin, liquidUniverse, marketCapAt, mergeQuoteFiles, pointInTime,
  stockEventMultiplier, totalReturn, withCapitalHistory, type CapitalPoint, type ClassQuotes, type Filing, type QuoteFile, type QuoteSeries
} from '#shared/history'
import { getCotahistYear } from './sources/cotahist'
import { getCashDividends, getCompanyDetail, getIssuerEvents, type CashDividend } from './sources/b3'
import { getCvmRegistry, getFilings, getFreCapital, getListedCompanies, getTickerOwners, type CvmFiling } from './sources/cvm'
import { getIbovespaDaily } from './sources/yahoo'
import { getCdiMonthly, getPoupancaMonthly } from './sources/bcb'
import { hub } from './hub'

/** O backteste usa dados a partir de novembro de 2016 (10 anos). */
export const HISTORY_FROM = new Date(Date.UTC(2016, 10, 1))
/** Empresas no universo de cada mês: as mais negociadas nos 12 meses anteriores */
export const UNIVERSE_SIZE = 150
/** Primeiro ano dos dados abertos da CVM */
const CVM_FIRST_YEAR = 2010

interface Dataset { tickers: BtTicker[], market: BtMarket, loadedAt: number }

const g = globalThis as unknown as { __grahamDataset?: Dataset | null, __grahamHistoryJob?: Promise<void> | null }

export function getDataset(): Dataset | null {
  return g.__grahamDataset ?? null
}

export function startHistoryLoad(): Promise<void> {
  if (g.__grahamHistoryJob) return g.__grahamHistoryJob
  g.__grahamHistoryJob = loadHistory()
    .catch((e) => {
      hub.setHistory({ state: 'error', message: msg('erros.montarHistorico', { motivo: msgDeErro(e) }) })
    })
    .finally(() => { g.__grahamHistoryJob = null })
  return g.__grahamHistoryJob
}

const digits = (cnpj: string) => cnpj.replace(/\D/g, '').padStart(14, '0')
const toInt = (iso: string | null) => (iso ? Number(iso.slice(0, 10).replaceAll('-', '')) : 0)

/** Tipo de ação da B3 (proventos) para o sufixo do código */
const CASH_KIND: Record<string, string> = { 3: 'ON', 4: 'PN', 5: 'PNA', 6: 'PNB', 7: 'PNC', 8: 'PND', 11: 'UNT' }

function cashFor(ticker: string, all: CashDividend[]): CashDividend[] {
  const kind = CASH_KIND[ticker.slice(4)] ?? ''
  const exact = all.filter(c => c.kind === kind)
  if (exact.length || !kind.startsWith('PN')) return exact
  // Empresa que lista só "PN" para várias classes preferenciais
  return all.filter(c => c.kind.startsWith('PN'))
}

/** Varejo ou aérea pelo setor declarado à CVM, para quem a B3 não classifica mais */
const retailFromCvm = (o: TickerOwner) =>
  /com[ée]rcio|t[êe]xtil|vestu[áa]rio|cal[çc]ados/i.test(o.cvmSector) || /linhas a[ée]reas/i.test(o.name)

/** Nome mais recente primeiro, sem repetir */
const namesOf = (s: QuoteSeries) => [...new Set(s.names.map(n => n[0]).reverse())]

async function loadHistory(): Promise<void> {
  const to = new Date()
  const thisYear = to.getUTCFullYear()
  const fromInt = toInt(HISTORY_FROM.toISOString())
  const errors: { ticker: string, error: Msg }[] = []
  // Um ano antes do início, para medir a liquidez dos primeiros meses
  const quoteYears: number[] = []
  for (let y = HISTORY_FROM.getUTCFullYear() - 1; y <= thisYear; y++) quoteYears.push(y)
  const dfpYears: number[] = []
  for (let y = CVM_FIRST_YEAR; y < thisYear; y++) dfpYears.push(y)
  const itrYears: number[] = []
  for (let y = HISTORY_FROM.getUTCFullYear(); y <= thisYear; y++) itrYears.push(y)

  let done = 0
  let total = quoteYears.length + dfpYears.length + itrYears.length + 1
  const step = (message: Msg) => hub.setHistory({ done: ++done, total, message })
  hub.setHistory({ state: 'loading', done: 0, total, message: msg('historico.baixandoB3'), errors: [] })

  // 1. Cotações (COTAHIST): um arquivo por ano, grande na primeira vez
  const files: QuoteFile[] = []
  for (const y of quoteYears) {
    hub.setHistory({ message: msg('historico.cotacoes', { ano: y }) })
    files.push(...await getCotahistYear(y))
    step(msg('historico.cotacoesProntas', { ano: y }))
  }
  const quotes = mergeQuoteFiles(files)
  const calendar = quotes.days.filter(d => d >= fromInt)
  if (calendar.length < 60) throw new MsgError(msg('erros.fonte.poucasCotacoes'))
  const months = [...new Set(calendar.map(d => Math.floor(d / 100)))]
  const firstIdxOfMonth = new Map<number, number>()
  calendar.forEach((d, i) => { const ym = Math.floor(d / 100); if (!firstIdxOfMonth.has(ym)) firstIdxOfMonth.set(ym, i) })

  // 2. Universo de cada mês, só com o passado
  const universe = liquidUniverse(quotes, months, UNIVERSE_SIZE)
  const chosenIsins = new Set([...universe.values()].flat())
  const ibovMembers = ibovespaLike(quotes, months)
  const issuers = [...new Set([...chosenIsins].map(issuerOfIsin))]
  total += issuers.length

  // 3. Ibovespa, CDI e poupança
  hub.setHistory({ message: msg('historico.indices') })
  const [ibovRaw, cdi, poupanca] = await Promise.all([
    getIbovespaDaily(HISTORY_FROM, to),
    getCdiMonthly(HISTORY_FROM, to),
    getPoupancaMonthly(HISTORY_FROM, to)
  ])
  const ibovBy = new Map(ibovRaw.d.map((d, i) => [d, ibovRaw.p[i]!]))
  let lastIbov = ibovRaw.p.find((_, i) => ibovRaw.d[i]! >= calendar[0]!) ?? ibovRaw.p[0]!
  const ibov = calendar.map(d => (lastIbov = ibovBy.get(d) ?? lastIbov))
  step(msg('historico.indicesProntos'))

  // 4. Balanços da CVM, com a data de entrega
  const filingsBy = new Map<string, Filing[]>()
  const addFilings = (data: Record<string, CvmFiling> | null, annual: boolean) => {
    for (const [key, f] of Object.entries(data ?? {})) {
      const [cnpj, ref] = key.split('|') as [string, string]
      const d = digits(cnpj)
      let list = filingsBy.get(d)
      if (!list) filingsBy.set(d, list = [])
      list.push({
        ref: toInt(ref), avail: toInt(f.received), annual,
        netIncome: f.netIncome, netIncomePrevYtd: f.netIncomePrevYtd, revenue: f.revenue,
        equity: f.equity, sharesOn: f.sharesOn, sharesPn: f.sharesPn
      })
    }
  }
  for (const y of dfpYears) {
    hub.setHistory({ message: msg('historico.anuais', { ano: y }) })
    addFilings(await getFilings('DFP', y), true)
    step(msg('historico.anuaisProntos', { ano: y }))
  }
  for (const y of itrYears) {
    hub.setHistory({ message: msg('historico.trimestrais', { ano: y }) })
    addFilings(await getFilings('ITR', y), false)
    step(msg('historico.trimestraisProntos', { ano: y }))
  }

  // Composição das units, pelo cadastro atual da CVM (só para empresas que ainda estão na bolsa)
  const unitOf = new Map<string, ListedTicker['unit']>()
  try {
    for (const c of await getListedCompanies()) for (const t of c.tickers) if (t.unit) unitOf.set(t.ticker, t.unit)
  } catch { /* sem o cadastro, units sem classe própria ficam de fora */ }

  // Dono de cada código, ano a ano (FCA), para achar o CNPJ até de quem saiu da bolsa
  hub.setHistory({ message: msg('historico.codigos') })
  const tickerOwners = await getTickerOwners(HISTORY_FROM.getUTCFullYear() - 1)
  const registry = await getCvmRegistry()

  // Quantidade de ações antes de 2020 (os balanços só trazem a partir daí): Formulário de Referência
  const capitalBy = new Map<string, Map<number, CapitalPoint>>()
  for (let y = HISTORY_FROM.getUTCFullYear() - 1; y <= 2021; y++) {
    hub.setHistory({ message: msg('historico.acoes', { ano: y }) })
    for (const [cnpj, list] of Object.entries(await getFreCapital(y))) {
      let m = capitalBy.get(cnpj)
      if (!m) capitalBy.set(cnpj, m = new Map())
      for (const p of list) m.set(p.ref, p)
    }
  }

  // 5. Uma empresa por vez: eventos da B3, proventos, séries ponto no tempo
  const tickers: BtTicker[] = []
  const noB3: string[] = []
  for (const issuer of issuers) {
    const isins = Object.keys(quotes.series).filter(i => issuerOfIsin(i) === issuer && kindFromTicker(quotes.series[i]!.names.at(-1)![0]))
    const label = quotes.series[[...chosenIsins].find(i => issuerOfIsin(i) === issuer)!]!.names.at(-1)![0]
    hub.setHistory({ message: msg('historico.montando', { acao: label, feito: done - quoteYears.length - dfpYears.length - itrYears.length, total: issuers.length }) })
    try {
      // Empresa dona do papel: o FCA da CVM de cada ano diz de quem era cada código
      const votes = new Map<string, { o: TickerOwner, n: number }>()
      for (const i of isins) {
        for (const [t, first] of quotes.series[i]!.names) {
          const o = ownerAt(tickerOwners.get(t), first)
          if (!o) continue
          const v = votes.get(o.cnpj)
          if (v) v.n++
          else votes.set(o.cnpj, { o, n: 1 })
        }
      }
      let owner: TickerOwner | null = [...votes.values()].sort((a, b) => b.n - a.n)[0]?.o ?? null

      // B3 pelo código CVM, que não muda quando a empresa troca de nome ou de código
      let detail = owner ? await getCompanyDetail(owner.cvmCode) : null
      if (detail && owner && detail.cnpj !== owner.cnpj) detail = null
      let events = detail?.issuer ? await getIssuerEvents(detail.issuer) : null
      // Desdobramentos ficam no código da época: junta os de todos os códigos que o papel teve.
      // É seguro porque cada evento só vale para o ISIN dele.
      const stockEvents = new Map<string, NonNullable<typeof events>['stock'][number]>()
      const addStock = (e: typeof events) => {
        for (const s of e?.stock ?? []) stockEvents.set(`${s.isin}|${s.label}|${s.factor}|${s.date}`, s)
      }
      addStock(events)
      const candidates = [issuer, ...isins.flatMap(i => namesOf(quotes.series[i]!).map(n => n.slice(0, 4)))]
      for (const c of [...new Set(candidates)]) {
        if (c === detail?.issuer) continue
        const e = await getIssuerEvents(c)
        addStock(e)
        // Quem saiu da bolsa só responde pelo código antigo; vale se o código CVM bate
        if (!events && e && (owner ? e.cvmCode === owner.cvmCode : true)) events = e
      }
      if (!owner && events) {
        // Antes de 2018 o FCA não trazia os códigos: o cadastro da CVM liga o código CVM ao CNPJ
        const reg = registry.get(events.cvmCode)
        if (reg) owner = { ...reg, ticker: label, year: 0 }
        else if (!detail) detail = await getCompanyDetail(events.cvmCode)
      }
      const cnpj = owner?.cnpj ?? detail?.cnpj
      if (!cnpj) throw new MsgError(msg('erros.fonte.semCadastro'))
      const filings = filingsBy.get(cnpj)
      if (!filings?.length) throw new MsgError(msg('erros.fonte.semBalancos'))
      const pit = pointInTime(filings)
      const tradingName = detail?.tradingName || events?.tradingName
      const cash = tradingName ? await getCashDividends(tradingName) : []
      if (!events && !stockEvents.size) noB3.push(label)
      const retail = detail?.industry
        ? (([sector, subsector, segment]) => isRetailOrAirline(subsector ?? sector ?? '', segment ?? ''))(detail.industry.split('/').map(s => s.trim()))
        : owner ? retailFromCvm(owner) : false
      const capital = [...(capitalBy.get(cnpj)?.values() ?? [])]
      const sharesTotal = withCapitalHistory(pit.shares, capital).map(s => ({ ref: s.ref, total: s.on + s.pn }))

      const classes: (ClassQuotes & { isin: string, adj: (number | null)[] })[] = []
      for (const isin of isins) {
        const s = quotes.series[isin]!
        const name = s.names.at(-1)![0]
        const raw = alignCloses(calendar, s)
        if (raw.every(v => v == null)) continue
        const stock = [...stockEvents.values()]
          .filter(e => e.isin === isin)
          .map(e => ({ date: e.date, mult: stockEventMultiplier(e.label, e.factor) }))
          .filter((e): e is { date: number, mult: number } => e.mult != null)
        const tr = totalReturn(calendar, raw, stock, cashFor(name, cash), sharesTotal)
        const ff = forwardFill(raw)
        const kind = kindFromTicker(name)!
        classes.push({ isin, kind, unit: kind === 'UNIT' ? unitOf.get(name) ?? ownerAt(tickerOwners.get(name), calendar.at(-1)!)?.unit : undefined, close: ff.close, lastTrade: ff.lastTrade, splits: tr.splits, adj: tr.index })
      }

      const splitDates = [...new Set(classes.flatMap(c => c.splits.map(sp => calendar[sp.i]!)))].sort((a, b) => a - b)
      const shares = withCapitalHistory(pit.shares, capital, splitDates)
      const marketCap: Record<number, number> = {}
      for (const ym of months) {
        const i = firstIdxOfMonth.get(ym)!
        const mc = marketCapAt(i, calendar, classes, shares)
        const eq = asOf(pit.equity, calendar[i]!)?.value ?? null
        const fixed = fixShareScale(mc, eq).marketCap
        if (fixed != null && fixed > 0) marketCap[ym] = fixed
      }
      const dividendsByYear: Record<number, number> = {}
      for (const c of cash) {
        const y = Math.floor(c.date / 10000)
        dividendsByYear[y] = (dividendsByYear[y] ?? 0) + c.value
      }

      for (const c of classes) {
        if (!chosenIsins.has(c.isin)) continue
        const s = quotes.series[c.isin]!
        const inUniverse: Record<number, true> = {}
        for (const [ym, list] of universe) if (list.includes(c.isin)) inUniverse[ym] = true
        const inIbov: Record<number, true> = {}
        for (const [ym, set] of ibovMembers) if (set.has(issuer)) inIbov[ym] = true
        tickers.push({
          ticker: s.names.at(-1)![0],
          names: s.names.length > 1 ? s.names : undefined,
          retail,
          adj: c.adj,
          lastIdx: c.lastTrade.at(-1)!,
          marketCap,
          universe: inUniverse,
          ibov: inIbov,
          ttm: pit.ttm,
          equity: pit.equity,
          annual: pit.annual,
          dividendsByYear
        })
      }
    } catch (e) {
      errors.push({ ticker: label, error: msgDeErro(e) })
    }
    step(msg('historico.empresaPronta', { acao: label }))
  }

  g.__grahamDataset = { tickers, market: { calendar, ibov, cdi, poupanca }, loadedAt: Date.now() }
  hub.setHistory({
    state: 'ready',
    done: total,
    total,
    loadedAt: new Date().toISOString(),
    message: msg(noB3.length ? 'historico.prontoSemB3' : 'historico.pronto', {
      acoes: tickers.length, empresas: issuers.length - errors.length, inicio: Math.floor(calendar[0]! / 10000), semB3: noB3.length
    }),
    errors
  })
}
