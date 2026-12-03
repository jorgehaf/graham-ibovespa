/**
 * Montagem do histórico do backteste a partir das fontes oficiais, em TypeScript puro:
 * - COTAHIST (B3): cotação diária oficial, sem ajuste, de todas as ações que já negociaram
 * - eventos da B3: desdobramentos, grupamentos, bonificações e proventos em dinheiro
 * - CVM: balanços com a data em que foram entregues
 * Datas são inteiros AAAAMMDD; meses, AAAAMM.
 */

/* ----------------------------------------- COTAHIST ----------------------------------------- */

export interface CotahistRow {
  date: number
  ticker: string
  isin: string
  /** Fechamento em R$ por ação */
  close: number
  /** Volume financeiro do dia em R$ */
  volume: number
}

/** Ações (ON 3, PN 4 a 8, units 11); fora BDR, fundos, recibos e direitos. */
const STOCK_TICKER = /^[A-Z0-9]{4}([3-8]|11)$/

/**
 * Uma linha do arquivo COTAHIST (layout fixo de 245 posições). Só mercado à vista (010),
 * lote padrão (BDI 02). O preço vem em centavos e pode estar cotado por lote de mil (FATCOT).
 */
export function parseCotahistLine(line: string): CotahistRow | null {
  if (line.length < 245 || !line.startsWith('01')) return null
  if (line.slice(24, 27) !== '010' || line.slice(10, 12) !== '02') return null
  const ticker = line.slice(12, 24).trim()
  if (!STOCK_TICKER.test(ticker)) return null
  const factor = Number(line.slice(210, 217)) || 1
  const close = Number(line.slice(108, 121)) / 100 / factor
  const volume = Number(line.slice(170, 188)) / 100
  if (!(close > 0)) return null
  return { date: Number(line.slice(2, 10)), ticker, isin: line.slice(230, 242), close, volume }
}

/** Cotações de um papel (um ISIN) num período. */
export interface QuoteSeries {
  /** [código, primeiro pregão com esse código]: o código muda quando a empresa troca de nome */
  names: [string, number][]
  d: number[]
  c: number[]
  v: number[]
}

export interface QuoteFile {
  /** Pregões do período */
  days: number[]
  /** ISIN → cotações */
  series: Record<string, QuoteSeries>
}

/** Junta as linhas de um arquivo COTAHIST por ISIN. */
export class QuoteCollector {
  private days = new Set<number>()
  private series: Record<string, QuoteSeries> = {}

  add(r: CotahistRow) {
    this.days.add(r.date)
    let s = this.series[r.isin]
    if (!s) this.series[r.isin] = s = { names: [], d: [], c: [], v: [] }
    if (s.d.at(-1) === r.date) return
    if (s.names.at(-1)?.[0] !== r.ticker) s.names.push([r.ticker, r.date])
    s.d.push(r.date)
    s.c.push(r.close)
    s.v.push(r.volume)
  }

  result(): QuoteFile {
    // O arquivo vem ordenado por data e código; garante a ordem por data em cada papel
    for (const s of Object.values(this.series)) {
      if (s.d.every((d, i) => i === 0 || d > s.d[i - 1]!)) continue
      const idx = s.d.map((_, i) => i).sort((a, b) => s.d[a]! - s.d[b]!)
      s.d = idx.map(i => s.d[i]!)
      s.c = idx.map(i => s.c[i]!)
      s.v = idx.map(i => s.v[i]!)
      s.names.sort((a, b) => a[1] - b[1])
    }
    return { days: [...this.days].sort((a, b) => a - b), series: this.series }
  }
}

/** Junta vários períodos (anos, meses) num só, em ordem. */
export function mergeQuoteFiles(files: QuoteFile[]): QuoteFile {
  const sorted = [...files].sort((a, b) => (a.days[0] ?? 0) - (b.days[0] ?? 0))
  const days = new Set<number>()
  const series: Record<string, QuoteSeries> = {}
  for (const f of sorted) {
    for (const d of f.days) days.add(d)
    for (const [isin, s] of Object.entries(f.series)) {
      let t = series[isin]
      if (!t) series[isin] = t = { names: [], d: [], c: [], v: [] }
      const last = t.d.at(-1) ?? 0
      for (const [name, from] of s.names) if (t.names.at(-1)?.[0] !== name) t.names.push([name, from])
      for (let i = 0; i < s.d.length; i++) {
        if (s.d[i]! <= last) continue
        t.d.push(s.d[i]!)
        t.c.push(s.c[i]!)
        t.v.push(s.v[i]!)
      }
    }
  }
  return { days: [...days].sort((a, b) => a - b), series }
}

/** Código de 4 letras do emissor dentro do ISIN: BRWEGEACNOR0 → WEGE. Não muda quando o código de negociação muda. */
export const issuerOfIsin = (isin: string) => isin.slice(2, 6)

/** Fechamentos alinhados ao calendário; null em dia sem negócio. */
export function alignCloses(calendar: number[], s: QuoteSeries): (number | null)[] {
  const out = new Array<number | null>(calendar.length).fill(null)
  let j = 0
  for (let i = 0; i < calendar.length; i++) {
    while (j < s.d.length && s.d[j]! < calendar[i]!) j++
    if (j < s.d.length && s.d[j] === calendar[i]) out[i] = s.c[j]!
  }
  return out
}

/* ----------------------------------- Universo por liquidez ----------------------------------- */

/**
 * Para cada mês, as empresas mais negociadas nos 12 meses anteriores, uma classe por empresa
 * (a de maior volume). Só olha o passado: quem quebrou ou saiu da bolsa depois entra normalmente.
 * Devolve AAAAMM → ISINs escolhidos.
 */
/**
 * Ação ou unit de ações pelo ISIN (ACN = ações, CDA = certificado de depósito de ações).
 * ETFs e fundos (CTF) usam os mesmos sufixos de código, por isso o filtro é pelo ISIN.
 */
export const isStockIsin = (isin: string) => ['ACN', 'CDA'].includes(isin.slice(6, 9))

export function liquidUniverse(file: QuoteFile, months: number[], size: number): Map<number, string[]> {
  // Volume por ISIN e mês
  const monthly = new Map<string, Map<number, number>>()
  for (const [isin, s] of Object.entries(file.series)) {
    const m = new Map<number, number>()
    for (let i = 0; i < s.d.length; i++) {
      const ym = Math.floor(s.d[i]! / 100)
      m.set(ym, (m.get(ym) ?? 0) + s.v[i]!)
    }
    monthly.set(isin, m)
  }
  const prevMonths = (ym: number, n: number) => {
    const out: number[] = []
    let y = Math.floor(ym / 100)
    let mo = ym % 100
    for (let k = 0; k < n; k++) {
      mo--
      if (mo === 0) { mo = 12; y-- }
      out.push(y * 100 + mo)
    }
    return out
  }
  const out = new Map<number, string[]>()
  for (const ym of months) {
    const window = prevMonths(ym, 12)
    const lastMonth = window[0]!
    const best = new Map<string, { isin: string, vol: number }>()
    for (const [isin, m] of monthly) {
      if (!isStockIsin(isin)) continue
      // Precisa ter negociado no mês anterior: quem parou de negociar não entra
      if (!m.get(lastMonth)) continue
      let vol = 0
      for (const w of window) vol += m.get(w) ?? 0
      const issuer = issuerOfIsin(isin)
      const cur = best.get(issuer)
      if (!cur || vol > cur.vol) best.set(issuer, { isin, vol })
    }
    out.set(ym, [...best.values()].sort((a, b) => b.vol - a.vol).slice(0, size).map(b => b.isin))
  }
  return out
}

/** Meses em que o Ibovespa troca a carteira */
const IBOV_REBALANCE = [1, 5, 9]

/**
 * Carteira aproximada do Ibovespa em cada mês, pela regra da B3 aplicada à COTAHIST: na troca
 * (janeiro, maio e setembro) entram as ações com negócio em 95% dos pregões dos 12 meses
 * anteriores, cotadas a R$ 1 ou mais, das mais negociadas até somar 85% do volume. A carteira
 * vale até a troca seguinte. Devolve os emissores (código de 4 letras do ISIN) de cada mês.
 * A B3 usa o índice de negociabilidade, que pesa também o número de negócios; aqui é só o volume.
 */
export function ibovespaLike(file: QuoteFile, months: number[]): Map<number, Set<string>> {
  const prev = (ym: number, n: number) => {
    const out: number[] = []
    let y = Math.floor(ym / 100)
    let mo = ym % 100
    for (let k = 0; k < n; k++) {
      mo--
      if (mo === 0) { mo = 12; y-- }
      out.push(y * 100 + mo)
    }
    return out
  }
  const rebalanceOf = (ym: number) => {
    let y = Math.floor(ym / 100)
    const m = ym % 100
    const r = [...IBOV_REBALANCE].reverse().find(x => x <= m)
    if (r == null) { y--; return y * 100 + IBOV_REBALANCE.at(-1)! }
    return y * 100 + r
  }
  const sessionsBy = new Map<number, number>()
  for (const d of file.days) { const ym = Math.floor(d / 100); sessionsBy.set(ym, (sessionsBy.get(ym) ?? 0) + 1) }

  const portfolios = new Map<number, Set<string>>()
  const portfolio = (rb: number) => {
    const cached = portfolios.get(rb)
    if (cached) return cached
    const window = new Set(prev(rb, 12))
    const lastMonth = prev(rb, 1)[0]!
    const sessions = [...window].reduce((n, ym) => n + (sessionsBy.get(ym) ?? 0), 0)
    const eligible: { issuer: string, vol: number }[] = []
    for (const [isin, s] of Object.entries(file.series)) {
      if (!isStockIsin(isin)) continue
      let n = 0
      let vol = 0
      let last = 0
      let inLastMonth = false
      for (let i = 0; i < s.d.length; i++) {
        const ym = Math.floor(s.d[i]! / 100)
        if (!window.has(ym)) continue
        n++
        vol += s.v[i]!
        last = s.c[i]!
        if (ym === lastMonth) inLastMonth = true
      }
      if (!inLastMonth || n < 0.95 * sessions || last < 1) continue
      eligible.push({ issuer: issuerOfIsin(isin), vol })
    }
    eligible.sort((a, b) => b.vol - a.vol)
    const total = eligible.reduce((t, e) => t + e.vol, 0)
    const set = new Set<string>()
    let acc = 0
    for (const e of eligible) {
      if (acc >= 0.85 * total) break
      set.add(e.issuer)
      acc += e.vol
    }
    portfolios.set(rb, set)
    return set
  }
  return new Map(months.map(ym => [ym, portfolio(rebalanceOf(ym))]))
}

/* ------------------------------------ Eventos e retorno total ------------------------------------ */

export interface StockEvent {
  /** Último dia "com" (AAAAMMDD): o evento vale a partir do pregão seguinte */
  date: number
  /** Quantas ações novas cada ação antiga vira (2 num desdobramento de 1 para 2) */
  mult: number
}

export interface CashEvent {
  /** Último dia "com" (AAAAMMDD) */
  date: number
  /** R$ por ação, bruto (JCP antes do IR) */
  value: number
}

/**
 * Fator de um evento da B3. Desdobramento e bonificação vêm em % de ações novas (100 = 1 para 2);
 * grupamento vem como o próprio multiplicador (0,1 = 10 para 1). Outros eventos não mudam a quantidade.
 */
export function stockEventMultiplier(label: string, factor: number): number | null {
  if (!(factor > 0)) return null
  const l = label.toUpperCase()
  if (l.startsWith('DESDOBRAMENTO') || l.startsWith('BONIFICACAO')) return 1 + factor / 100
  if (l.startsWith('GRUPAMENTO')) return factor
  return null
}

/** Datas da B3 em DD/MM/AAAA → AAAAMMDD */
export function brDate(s: string): number | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s.trim())
  return m ? Number(`${m[3]}${m[2]}${m[1]}`) : null
}

/** Números da B3 com vírgula decimal: "0,107212121" */
export function brNumber(s: string): number {
  return Number(s.trim().replace(/\./g, '').replace(',', '.'))
}

/** Pontos de capital vindos da CVM, para confirmar desdobramentos que a B3 não lista. */
export interface SharesPoint {
  /** Data de referência do balanço */
  ref: number
  total: number
}

const near = (a: number, b: number, tol: number) => Math.abs(Math.log(a / b)) < Math.log(1 + tol)

/**
 * Salto de preço que parece desdobramento sem evento listado: confirma pela quantidade de ações
 * nos balanços de antes e de depois. Devolve o multiplicador ou null.
 */
function inferredSplit(ratio: number, before: number, after: number, shares: SharesPoint[]): number | null {
  // ratio = preço antes / preço depois; desdobramento de 1 para n dá ratio ≈ n
  if (ratio > 0.55 && ratio < 1.8) return null
  const next = shares.find(s => s.ref >= after)
  if (!next) return null
  // A quantidade nova pode aparecer já na aprovação, antes do dia ex: vale qualquer ponto do ano anterior
  const prevs = shares.filter(s => s.ref <= before && s.ref >= before - 10000 && s.total > 0)
  const last = [...shares].reverse().find(s => s.ref <= before && s.total > 0)
  if (last && !prevs.includes(last)) prevs.push(last)
  for (const p of prevs) {
    const m = next.total / p.total
    if (near(m, ratio, 0.15)) return m
  }
  return null
}

export interface TotalReturn {
  /** Índice de retorno total (começa no primeiro fechamento), repetido em dia sem negócio */
  index: (number | null)[]
  /** Multiplicadores aceitos, pelo índice do primeiro pregão em que valem */
  splits: { i: number, mult: number }[]
}

/**
 * Retorno total com proventos reinvestidos e desdobramentos, a partir do preço sem ajuste.
 * Um desdobramento listado só vale se o preço confirmar (a B3 lista alguns eventos com fator
 * trocado); um salto sem evento vale como desdobramento se a quantidade de ações confirmar.
 */
export function totalReturn(
  calendar: number[],
  closes: (number | null)[],
  stock: StockEvent[],
  cash: CashEvent[],
  shares: SharesPoint[] = []
): TotalReturn {
  const index = new Array<number | null>(calendar.length).fill(null)
  const splits: TotalReturn['splits'] = []
  const events = [
    ...stock.map(e => ({ date: e.date, mult: e.mult, value: 0 })),
    ...cash.map(e => ({ date: e.date, mult: 1, value: e.value }))
  ].sort((a, b) => a.date - b.date || b.mult - a.mult)
  let k = 0
  let last = -1
  let level = 0
  for (let i = 0; i < calendar.length; i++) {
    const c = closes[i]
    if (c == null) {
      if (last >= 0) index[i] = level
      continue
    }
    if (last < 0) {
      // Eventos antes do primeiro pregão não contam
      while (k < events.length && events[k]!.date < calendar[i]!) k++
      level = c
      index[i] = level
      last = i
      continue
    }
    const prev = closes[last]!
    // Eventos com último dia "com" entre o pregão anterior e este
    let held = 1
    let paid = 0
    let mult = 1
    while (k < events.length && events[k]!.date < calendar[i]!) {
      const e = events[k++]!
      if (e.date < calendar[last]!) continue
      if (e.mult !== 1) { mult *= e.mult; held *= e.mult } else paid += held * e.value
    }
    if (mult !== 1 && !near(mult, 1, 0.25)) {
      // Confere com o preço: fica a leitura que deixa a variação do dia mais perto de zero
      const withSplit = Math.abs(Math.log((c * mult + paid) / prev))
      const without = Math.abs(Math.log((c + paid / mult) / prev))
      if (without < withSplit) { paid /= mult; mult = 1 }
    }
    if (mult === 1) {
      const m = inferredSplit(prev / c, calendar[last]!, calendar[i]!, shares)
      if (m) mult = m
    }
    if (mult !== 1) splits.push({ i, mult })
    level *= (c * mult + paid) / prev
    index[i] = level
    last = i
  }
  return { index, splits }
}

/* --------------------------------------- Ponto no tempo --------------------------------------- */

export interface Filing {
  /** Data de referência (fim do período), AAAAMMDD */
  ref: number
  /** Quando chegou à CVM, AAAAMMDD */
  avail: number
  /** true no balanço anual (DFP) */
  annual: boolean
  /** No ITR, acumulado do ano; na DFP, o ano */
  netIncome: number | null
  netIncomePrevYtd: number | null
  revenue: number | null
  equity: number | null
  sharesOn: number | null
  sharesPn: number | null
}

export interface PitPoint { avail: number, value: number }

export interface PitFundamentals {
  /** Lucro dos últimos 12 meses, a cada balanço entregue */
  ttm: PitPoint[]
  equity: PitPoint[]
  /** Balanços anuais: ano, quando ficou público, lucro e receita */
  annual: { fy: number, avail: number, netIncome: number | null, revenue: number | null }[]
  shares: { ref: number, avail: number, on: number, pn: number }[]
}

/** Prazo da CVM quando falta a data de entrega: 45 dias no trimestre, 3 meses no ano. */
function fallbackAvail(ref: number, annual: boolean): number {
  const y = Math.floor(ref / 10000)
  const md = ref % 10000
  if (annual) return (y + 1) * 10000 + 331
  if (md <= 331) return y * 10000 + 515
  if (md <= 630) return y * 10000 + 815
  return y * 10000 + 1115
}

/**
 * Séries ponto no tempo de uma empresa a partir dos documentos entregues (DFP e ITR).
 * Lucro de 12 meses: no ano, o lucro do ano; no trimestre, o último ano fechado + acumulado
 * deste ano − mesmo período do ano anterior. Cada número vale a partir da data de entrega.
 */
export function pointInTime(filings: Filing[]): PitFundamentals {
  const docs = filings
    .map(f => ({ ...f, avail: f.avail || fallbackAvail(f.ref, f.annual) }))
    .sort((a, b) => a.avail - b.avail || a.ref - b.ref)
  const annualNi = new Map<number, number>()
  const out: PitFundamentals = { ttm: [], equity: [], annual: [], shares: [] }
  // Entrega atrasada de um período antigo não passa na frente de um mais novo
  let ttmRef = 0
  let eqRef = 0
  const push = (list: PitPoint[], ref: number, last: number, p: PitPoint) => {
    if (ref < last) return last
    list.push(p)
    return ref
  }
  for (const f of docs) {
    const y = Math.floor(f.ref / 10000)
    if (f.annual) {
      if (f.netIncome != null) annualNi.set(y, f.netIncome)
      out.annual.push({ fy: y, avail: f.avail, netIncome: f.netIncome, revenue: f.revenue })
      if (f.netIncome != null) ttmRef = push(out.ttm, f.ref, ttmRef, { avail: f.avail, value: f.netIncome })
    } else {
      const base = annualNi.get(y - 1)
      if (base != null && f.netIncome != null && f.netIncomePrevYtd != null) {
        ttmRef = push(out.ttm, f.ref, ttmRef, { avail: f.avail, value: base + f.netIncome - f.netIncomePrevYtd })
      }
    }
    if (f.equity != null) eqRef = push(out.equity, f.ref, eqRef, { avail: f.avail, value: f.equity })
    const on = f.sharesOn ?? 0
    const pn = f.sharesPn ?? 0
    if (on + pn > 0) out.shares.push({ ref: f.ref, avail: f.avail, on, pn })
  }
  out.annual.sort((a, b) => a.avail - b.avail)
  out.shares.sort((a, b) => a.ref - b.ref)
  return out
}

/** O valor mais recente já público antes do pregão t (entregue no próprio dia não conta). */
export function asOf<T extends { avail: number }>(points: T[], t: number): T | null {
  let found: T | null = null
  for (const p of points) {
    if (p.avail >= t) break
    found = p
  }
  return found
}

export interface ClassQuotes {
  kind: 'ON' | 'PN' | 'UNIT'
  /** Units: quantas ON e PN cada uma tem */
  unit?: { on: number, pn: number }
  /** Fechamento repetido em dia sem negócio (null antes do primeiro) */
  close: (number | null)[]
  /** Índice do último pregão com negócio até o dia i: para descartar preço muito velho */
  lastTrade: number[]
  splits: { i: number, mult: number }[]
}

/** Dias sem negócio a partir dos quais o preço de uma classe não serve mais para o valor de mercado */
export const STALE_DAYS = 63

/**
 * Valor de mercado no pregão i: ações ON × preço da ON + PN × preço da PN, com a quantidade
 * de ações do último balanço público, corrigida pelos desdobramentos depois da data dele.
 */
export function marketCapAt(
  i: number,
  calendar: number[],
  classes: ClassQuotes[],
  shares: PitFundamentals['shares']
): number | null {
  const t = calendar[i]!
  const s = asOf(shares, t)
  if (!s) return null
  const priced = (kind: ClassQuotes['kind']) => {
    for (const c of classes) {
      if (c.kind !== kind) continue
      const p = c.close[i]
      if (p == null || i - c.lastTrade[i]! > STALE_DAYS) continue
      // Desdobramentos depois da data do balanço multiplicam a quantidade daquela época
      let mult = 1
      for (const sp of c.splits) if (calendar[sp.i]! > s.ref && sp.i <= i) mult *= sp.mult
      return { p, mult, c }
    }
    return null
  }
  const on = priced('ON')
  const pn = priced('PN')
  const unit = priced('UNIT')
  const unitSize = unit?.c.unit ? unit.c.unit.on + unit.c.unit.pn : 0
  const unitPerShare = unit && unitSize > 0 ? { p: unit.p / unitSize, mult: unit.mult } : null
  const pOn = on ?? unitPerShare ?? pn
  const pPn = pn ?? unitPerShare ?? on
  if ((s.on > 0 && !pOn) || (s.pn > 0 && !pPn)) return null
  return s.on * (pOn ? pOn.p * pOn.mult : 0) + s.pn * (pPn ? pPn.p * pPn.mult : 0)
}

/** Quantidade de ações aprovada numa data (Formulário de Referência da CVM). */
export interface CapitalPoint { ref: number, on: number, pn: number }

const intToTime = (d: number) => Date.UTC(Math.floor(d / 10000), Math.floor(d / 100) % 100 - 1, d % 100)

/**
 * Completa a quantidade de ações dos balanços (a CVM só publica a composição do capital desde
 * 2020) com as aprovações de capital do Formulário de Referência, até o primeiro balanço que
 * traz a quantidade. A aprovação vale no dia (é publicada em ata). Desdobramento aprovado
 * pouco antes de valer na bolsa: a quantidade nova só conta a partir do dia ex, senão
 * o valor de mercado dobraria entre a aprovação e o ex.
 */
export function withCapitalHistory(
  shares: PitFundamentals['shares'],
  capital: CapitalPoint[],
  splitDates: number[] = []
): PitFundamentals['shares'] {
  const first = shares[0]?.ref ?? Infinity
  const extra = capital
    .filter(c => c.ref < first && c.on + c.pn > 0)
    .map((c) => {
      const near = splitDates.find(d => d > c.ref && intToTime(d) - intToTime(c.ref) <= 120 * 86_400_000)
      const at = near ?? c.ref
      return { ref: at, avail: at, on: c.on, pn: c.pn }
    })
  return [...extra, ...shares].sort((a, b) => a.avail - b.avail || a.ref - b.ref)
}

/** Fechamento repetido e último negócio, a partir dos fechamentos alinhados. */
export function forwardFill(closes: (number | null)[]): { close: (number | null)[], lastTrade: number[] } {
  const close = new Array<number | null>(closes.length).fill(null)
  const lastTrade = new Array<number>(closes.length).fill(-1)
  let p: number | null = null
  let lt = -1
  for (let i = 0; i < closes.length; i++) {
    if (closes[i] != null) { p = closes[i]!; lt = i }
    close[i] = p
    lastTrade[i] = lt
  }
  return { close, lastTrade }
}
