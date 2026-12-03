/**
 * Leitura dos dados abertos da CVM (dados.cvm.gov.br): demonstrações (DFP anual, ITR trimestral)
 * e formulário cadastral (FCA). Só TypeScript puro: recebe o texto dos CSV e devolve números.
 *
 * As contas são achadas pela descrição, não só pelo código, porque bancos e seguradoras usam
 * outro plano de contas (no BB o patrimônio é a conta 2.07; numa indústria, 2.03).
 */

/** Números de uma empresa num período, em reais. */
export interface CvmFinancials {
  /** AAAA-MM-DD do fim do período */
  end: string
  /** Lucro líquido atribuído aos controladores (no ITR: acumulado do ano) */
  netIncome: number | null
  /** Lucro do mesmo período do ano anterior (só no ITR) */
  netIncomePrevYtd: number | null
  revenue: number | null
  /** Patrimônio líquido dos controladores */
  equity: number | null
  currentAssets: number | null
  currentLiabilities: number | null
  /** Ações em circulação (sem as em tesouraria) */
  sharesOn: number | null
  sharesPn: number | null
  /** Dividendos e JCP pagos aos acionistas da empresa no período (fluxo de caixa), em R$ */
  dividendsPaid: number | null
  /** O mesmo, no exercício anterior (vem no mesmo arquivo) */
  dividendsPaidPrev: number | null
}

type Row = Record<string, string>

/** CSV da CVM: separador ";", sem aspas, primeira linha com os nomes das colunas. */
export function* csvRows(text: string): Generator<Row> {
  let start = 0
  let header: string[] | null = null
  while (start < text.length) {
    let end = text.indexOf('\n', start)
    if (end === -1) end = text.length
    const line = text.slice(start, text[end - 1] === '\r' ? end - 1 : end)
    start = end + 1
    if (!line) continue
    const cells = line.split(';')
    if (!header) { header = cells; continue }
    const row: Row = {}
    for (let i = 0; i < header.length; i++) row[header[i]!] = cells[i] ?? ''
    yield row
  }
}

const level = (code: string) => code.split('.').length
const scale = (r: Row) => (r.ESCALA_MOEDA === 'MIL' ? 1000 : 1)
const value = (r: Row) => {
  const n = Number(r.VL_CONTA)
  return Number.isFinite(n) ? n * scale(r) : null
}

/** Chave de um documento: o CNPJ, ou CNPJ|data de referência quando cada período conta. */
const docKey = (r: Row, byPeriod: boolean) => (byPeriod ? `${r.CNPJ_CIA}|${r.DT_REFER}` : r.CNPJ_CIA!)

/**
 * Documento mais recente de cada empresa no arquivo: maior data de referência, depois maior versão.
 * Com `byPeriod`, a versão mais recente de cada período (o ITR de um ano traz três trimestres).
 */
function latestDocs(text: string, byPeriod = false): Map<string, string> {
  const best = new Map<string, string>()
  for (const r of csvRows(text)) {
    const key = `${r.DT_REFER}|${r.VERSAO!.padStart(4, '0')}`
    const k = docKey(r, byPeriod)
    const cur = best.get(k)
    if (!cur || key > cur) best.set(k, key)
  }
  return best
}

/**
 * Quando cada documento chegou à CVM, pelo arquivo-índice do zip (dfp_cia_aberta_AAAA.csv).
 * Vale a primeira entrega: é a data em que o mercado viu os números. Chave CNPJ|DT_REFER.
 */
export function parseReceived(index: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const r of csvRows(index)) {
    if (!r.DT_RECEB) continue
    const k = `${r.CNPJ_CIA}|${r.DT_REFER}`
    const cur = out.get(k)
    if (!cur || r.DT_RECEB < cur) out.set(k, r.DT_RECEB)
  }
  return out
}

interface Account { code: string, desc: string, value: number | null, start: string, end: string }

/**
 * Contas de cada empresa, só do documento mais recente e do exercício pedido.
 * Quando a mesma conta aparece com dois períodos (ITR traz o trimestre e o acumulado do ano),
 * fica o mais longo: o acumulado.
 */
function accounts(text: string, ordem: 'ÚLTIMO' | 'PENÚLTIMO', byPeriod = false): Map<string, Map<string, Account>> {
  const docs = latestDocs(text, byPeriod)
  const out = new Map<string, Map<string, Account>>()
  for (const r of csvRows(text)) {
    if (r.ORDEM_EXERC !== ordem) continue
    const k = docKey(r, byPeriod)
    if (docs.get(k) !== `${r.DT_REFER}|${r.VERSAO!.padStart(4, '0')}`) continue
    let m = out.get(k)
    if (!m) out.set(k, m = new Map())
    const acc: Account = { code: r.CD_CONTA!, desc: r.DS_CONTA!, value: value(r), start: r.DT_INI_EXERC ?? '', end: r.DT_FIM_EXERC! }
    const cur = m.get(acc.code)
    if (!cur || (acc.start && acc.start < cur.start)) m.set(acc.code, acc)
  }
  return out
}

const isController = (d: string) => /controlador/i.test(d) && !/n[ãa]o[ -]controlador/i.test(d)
const isMinority = (d: string) => /n[ãa]o[ -]controlador/i.test(d)
const children = (m: Map<string, Account>, code: string) =>
  [...m.values()].filter(a => a.code.startsWith(`${code}.`) && level(a.code) === level(code) + 1)

/** Lucro líquido do período, a parte dos controladores quando a empresa separa. */
export function pickNetIncome(m: Map<string, Account>): number | null {
  const total = [...m.values()]
    .filter(a => level(a.code) === 2 && a.code.startsWith('3.'))
    .filter(a => /^(lucro|resultado|preju)/i.test(a.desc) && /(per[ií]odo|exerc[ií]cio)/i.test(a.desc))
    .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }))
    .at(-1)
  if (!total) return null
  return controllersShare(total.value, children(m, total.code))
}

/**
 * Parte dos controladores. Se as partes não fecham com o total (houve empresa que entregou o
 * total certo e a parte dos controladores zerada), vale o total menos os não controladores.
 */
function controllersShare(total: number | null, kids: Account[]): number | null {
  if (total == null) return null
  const ctrl = kids.find(a => isController(a.desc))?.value ?? null
  const minority = kids.find(a => isMinority(a.desc))?.value ?? 0
  if (ctrl == null) return total - minority
  if (Math.abs(ctrl + minority - total) > Math.abs(total) * 0.01 + 1) return total - minority
  return ctrl
}

export function pickRevenue(m: Map<string, Account>): number | null {
  return m.get('3.01')?.value ?? null
}

export function pickEquity(m: Map<string, Account>): number | null {
  const pl = [...m.values()].find(a => level(a.code) === 2 && a.code.startsWith('2.') && /^patrim[oô]nio l[ií]quido/i.test(a.desc))
  if (!pl) return null
  return controllersShare(pl.value, children(m, pl.code))
}

/**
 * Dividendos e JCP pagos, nas atividades de financiamento (6.03) do fluxo de caixa.
 * Fica de fora o que foi pago aos não controladores das controladas.
 */
export function pickDividendsPaid(m: Map<string, Account>): number | null {
  const hits = [...m.values()].filter(a =>
    a.code.startsWith('6.03.')
    && /dividend|juros sobre (o )?capital|\bjcp\b/i.test(a.desc)
    && !isMinority(a.desc)
    && (a.value ?? 0) < 0)
  // Se a conta-mãe e a filha batem, conta só a filha
  const leaves = hits.filter(a => !hits.some(b => b !== a && b.code.startsWith(`${a.code}.`)))
  if (!leaves.length) return null
  return leaves.reduce((sum, a) => sum - a.value!, 0)
}

function pickTop(m: Map<string, Account>, prefix: '1.' | '2.', re: RegExp): number | null {
  return [...m.values()].find(a => level(a.code) === 2 && a.code.startsWith(prefix) && re.test(a.desc))?.value ?? null
}

export interface StatementFiles {
  /** Demonstração do resultado */
  dre?: string
  /** Balanço, ativo */
  bpa?: string
  /** Balanço, passivo e patrimônio */
  bpp?: string
  /** Composição do capital (número de ações) */
  capital?: string
  /** Fluxo de caixa (método indireto ou direto; cada empresa entrega um) */
  dfc?: string[]
}

/**
 * Junta as demonstrações de um arquivo (DFP de um ano ou ITR de um ano) por CNPJ.
 * `withPrevYtd` lê também o mesmo período do ano anterior (para o lucro dos últimos 12 meses).
 * `byPeriod` guarda cada período entregue (chave CNPJ|DT_REFER) em vez de só o mais recente.
 */
export function extractFinancials(files: StatementFiles, withPrevYtd = false, byPeriod = false): Map<string, CvmFinancials> {
  const out = new Map<string, CvmFinancials>()
  const get = (cnpj: string, end = ''): CvmFinancials => {
    let f = out.get(cnpj)
    if (!f) {
      out.set(cnpj, f = {
        end, netIncome: null, netIncomePrevYtd: null, revenue: null, equity: null,
        currentAssets: null, currentLiabilities: null, sharesOn: null, sharesPn: null,
        dividendsPaid: null, dividendsPaidPrev: null
      })
    }
    if (end > f.end) f.end = end
    return f
  }

  if (files.dre) {
    for (const [cnpj, m] of accounts(files.dre, 'ÚLTIMO', byPeriod)) {
      const f = get(cnpj, [...m.values()][0]?.end)
      f.netIncome = pickNetIncome(m)
      f.revenue = pickRevenue(m)
    }
    if (withPrevYtd) {
      for (const [cnpj, m] of accounts(files.dre, 'PENÚLTIMO', byPeriod)) {
        if (out.has(cnpj)) out.get(cnpj)!.netIncomePrevYtd = pickNetIncome(m)
      }
    }
  }
  if (files.bpa) {
    for (const [cnpj, m] of accounts(files.bpa, 'ÚLTIMO', byPeriod)) {
      get(cnpj, [...m.values()][0]?.end).currentAssets = pickTop(m, '1.', /^ativo circulante$/i)
    }
  }
  if (files.bpp) {
    for (const [cnpj, m] of accounts(files.bpp, 'ÚLTIMO', byPeriod)) {
      const f = get(cnpj, [...m.values()][0]?.end)
      f.currentLiabilities = pickTop(m, '2.', /^passivo circulante$/i)
      f.equity = pickEquity(m)
    }
  }
  for (const dfc of files.dfc ?? []) {
    for (const [cnpj, m] of accounts(dfc, 'ÚLTIMO', byPeriod)) {
      const v = pickDividendsPaid(m)
      if (v != null) get(cnpj, [...m.values()][0]?.end).dividendsPaid = v
    }
    for (const [cnpj, m] of accounts(dfc, 'PENÚLTIMO', byPeriod)) {
      const v = pickDividendsPaid(m)
      if (v != null && out.has(cnpj)) out.get(cnpj)!.dividendsPaidPrev = v
    }
  }
  if (files.capital) {
    const docs = latestDocs(files.capital, byPeriod)
    for (const r of csvRows(files.capital)) {
      const key = docKey(r, byPeriod)
      if (docs.get(key) !== `${r.DT_REFER}|${r.VERSAO!.padStart(4, '0')}`) continue
      const n = (k: string) => Number(r[k]) || 0
      const f = get(key, byPeriod ? r.DT_REFER : undefined)
      f.sharesOn = n('QT_ACAO_ORDIN_CAP_INTEGR') - n('QT_ACAO_ORDIN_TESOURO')
      f.sharesPn = n('QT_ACAO_PREF_CAP_INTEGR') - n('QT_ACAO_PREF_TESOURO')
    }
  }
  return out
}

/**
 * Consolidado quando existe; senão, o individual (empresas sem controladas).
 * Lucro ou patrimônio dos controladores zerado no consolidado é erro de preenchimento
 * (houve empresa que lançou o lucro inteiro como "não controladores"): aí vale o individual,
 * que é justamente o resultado da controladora.
 */
export function preferConsolidated(con: Map<string, CvmFinancials>, ind: Map<string, CvmFinancials>): Map<string, CvmFinancials> {
  const out = new Map(ind)
  for (const [cnpj, f] of con) {
    const i = ind.get(cnpj)
    if (f.netIncome == null && f.equity == null) continue
    const fix = (k: 'netIncome' | 'netIncomePrevYtd' | 'equity') => (f[k] === 0 && i?.[k] ? i[k] : f[k] ?? i?.[k] ?? null)
    out.set(cnpj, {
      ...f,
      netIncome: fix('netIncome'),
      netIncomePrevYtd: fix('netIncomePrevYtd'),
      equity: fix('equity'),
      sharesOn: f.sharesOn ?? i?.sharesOn ?? null,
      sharesPn: f.sharesPn ?? i?.sharesPn ?? null,
      dividendsPaid: f.dividendsPaid ?? i?.dividendsPaid ?? null,
      dividendsPaidPrev: f.dividendsPaidPrev ?? i?.dividendsPaidPrev ?? null
    })
  }
  return out
}

/** Números de uma empresa prontos para a triagem. */
export interface CompanyFundamentals {
  /** Lucro por ano fechado (ano do fim do exercício) */
  annualNetIncome: Record<number, number>
  annualRevenue: Record<number, number>
  /** Dividendos e JCP pagos por ano (fluxo de caixa), em R$ */
  dividendsPaidByYear: Record<number, number>
  /** Lucro dos últimos 12 meses */
  ttmNetIncome: number | null
  equity: number | null
  currentAssets: number | null
  currentLiabilities: number | null
  sharesOn: number | null
  sharesPn: number | null
  /** AAAA-MM-DD do balanço mais recente */
  latestEnd: string | null
}

/**
 * Junta as DFP de vários anos com os ITR (mais recente primeiro) de uma empresa.
 * Lucro de 12 meses = último ano fechado + acumulado deste ano − mesmo período do ano passado.
 */
export const MIN_DIVIDEND_TO_EQUITY = 0.002

export function assembleCompany(dfps: (CvmFinancials | undefined)[], itrs: (CvmFinancials | undefined)[]): CompanyFundamentals | null {
  const annualNetIncome: Record<number, number> = {}
  const annualRevenue: Record<number, number> = {}
  const dividendsPaidByYear: Record<number, number> = {}
  let lastDfp: CvmFinancials | null = null
  for (const f of dfps) {
    if (!f?.end) continue
    const y = Number(f.end.slice(0, 4))
    if (f.netIncome != null) annualNetIncome[y] = f.netIncome
    if (f.revenue != null) annualRevenue[y] = f.revenue
    // Pagamento abaixo de 0,2% do patrimônio é de controlada a minoritário, não dividendo da empresa
    // (a Rumo, que passou anos sem pagar, mostra R$ 1 a 7 mi assim no fluxo de caixa)
    const material = (v: number | null): v is number => v != null && (f.equity == null || v >= Math.abs(f.equity) * MIN_DIVIDEND_TO_EQUITY)
    if (material(f.dividendsPaid)) dividendsPaidByYear[y] = f.dividendsPaid
    // O ano anterior vem no mesmo arquivo; vale se o arquivo daquele ano não trouxer
    if (material(f.dividendsPaidPrev) && dividendsPaidByYear[y - 1] == null) dividendsPaidByYear[y - 1] = f.dividendsPaidPrev
    if (!lastDfp || f.end > lastDfp.end) lastDfp = f
  }
  const itr = itrs.filter((f): f is CvmFinancials => !!f?.end).sort((a, b) => b.end.localeCompare(a.end))[0] ?? null
  if (!lastDfp && !itr) return null

  let latest: CvmFinancials = lastDfp ?? itr!
  let ttm: number | null = lastDfp?.netIncome ?? null
  if (itr && (!lastDfp || itr.end > lastDfp.end)) {
    latest = itr
    const prevYear = Number(itr.end.slice(0, 4)) - 1
    const base = annualNetIncome[prevYear]
    if (base != null && itr.netIncome != null && itr.netIncomePrevYtd != null) ttm = base + itr.netIncome - itr.netIncomePrevYtd
  }
  const or = <K extends keyof CvmFinancials>(k: K) => latest[k] ?? lastDfp?.[k] ?? null
  return {
    annualNetIncome,
    annualRevenue,
    dividendsPaidByYear,
    ttmNetIncome: ttm,
    equity: or('equity') as number | null,
    currentAssets: latest.currentAssets,
    currentLiabilities: latest.currentLiabilities,
    sharesOn: or('sharesOn') as number | null,
    sharesPn: or('sharesPn') as number | null,
    latestEnd: latest.end || null
  }
}

/* --------------------------------- Formulário cadastral --------------------------------- */

export type ShareKind = 'ON' | 'PN' | 'UNIT'

export interface ListedTicker {
  ticker: string
  kind: ShareKind
  /** Units: quantas ON e PN cada unit tem */
  unit?: { on: number, pn: number }
}

export interface ListedCompany {
  cnpj: string
  cvmCode: string
  name: string
  /** Setor de atividade declarado à CVM (usado se a B3 não responder) */
  cvmSector: string
  tickers: ListedTicker[]
}

/** "1 ON / 2 PN" ou "1 KLBN3 + 4 KLBN4" → { on, pn } */
export function parseUnitComposition(s: string): { on: number, pn: number } | undefined {
  let on = 0
  let pn = 0
  let found = false
  for (const m of s.matchAll(/(\d+)\s*(ON|PN[A-Z]?|[A-Z]{4}(\d{1,2}))\b/gi)) {
    found = true
    const n = Number(m[1])
    const kind = m[3] ? kindFromTicker(m[2]!.toUpperCase()) : m[2]!.toUpperCase().startsWith('ON') ? 'ON' : 'PN'
    if (kind === 'ON') on += n
    else if (kind === 'PN') pn += n
  }
  return found ? { on, pn } : undefined
}

/** Pelo número do código: 3 é ordinária, 4 a 8 preferencial, 11 unit. */
export function kindFromTicker(ticker: string): ShareKind | null {
  if (/11$/.test(ticker)) return 'UNIT'
  if (/[A-Z]3$/.test(ticker)) return 'ON'
  if (/[A-Z][4-8]$/.test(ticker)) return 'PN'
  return null
}

function kindOf(valorMobiliario: string, ticker: string): ShareKind | null {
  const v = valorMobiliario.toLowerCase()
  if (v.startsWith('ações ordinárias')) return 'ON'
  if (v.startsWith('ações preferenciais')) return 'PN'
  if (v.startsWith('units') || (v.startsWith('certificados de depósito') && ticker.endsWith('11'))) return 'UNIT'
  return null
}

/**
 * Empresas com ações negociadas na B3, a partir do FCA.
 * `geral`: fca_cia_aberta_geral; `valores`: fca_cia_aberta_valor_mobiliario.
 */
export function extractListedCompanies(geral: string, valores: string): ListedCompany[] {
  const latest = (text: string) => {
    const best = new Map<string, string>()
    for (const r of csvRows(text)) {
      const key = `${r.Data_Referencia}|${r.Versao!.padStart(4, '0')}`
      const cur = best.get(r.CNPJ_Companhia!)
      if (!cur || key > cur) best.set(r.CNPJ_Companhia!, key)
    }
    return best
  }
  const isLatest = (best: Map<string, string>, r: Row) => best.get(r.CNPJ_Companhia!) === `${r.Data_Referencia}|${r.Versao!.padStart(4, '0')}`

  const companies = new Map<string, ListedCompany>()
  const gBest = latest(geral)
  for (const r of csvRows(geral)) {
    if (!isLatest(gBest, r)) continue
    if (r.Situacao_Registro_CVM && r.Situacao_Registro_CVM !== 'Ativo') continue
    companies.set(r.CNPJ_Companhia!, {
      cnpj: r.CNPJ_Companhia!,
      cvmCode: String(Number(r.Codigo_CVM)),
      name: r.Nome_Empresarial!,
      cvmSector: r.Setor_Atividade ?? '',
      tickers: []
    })
  }

  const vBest = latest(valores)
  for (const r of csvRows(valores)) {
    if (!isLatest(vBest, r)) continue
    if (r.Mercado !== 'Bolsa' || r.Data_Fim_Negociacao) continue
    const ticker = (r.Codigo_Negociacao ?? '').trim().toUpperCase()
    if (!/^[A-Z0-9]{4}\d{1,2}$/.test(ticker)) continue
    const kind = kindOf(r.Valor_Mobiliario ?? '', ticker)
    if (!kind) continue
    const c = companies.get(r.CNPJ_Companhia!)
    if (!c || c.tickers.some(t => t.ticker === ticker)) continue
    c.tickers.push({ ticker, kind, unit: kind === 'UNIT' ? parseUnitComposition(r.Composicao_BDR_Unit ?? '') : undefined })
  }
  // Empresas sem código no FCA ficam: a lista da B3 completa os códigos (o FCA tem falhas)
  return [...companies.values()]
}

/** Um código de negociação declarado no FCA de um ano, com a empresa dona dele. */
export interface TickerOwner {
  ticker: string
  year: number
  cnpj: string
  cvmCode: string
  name: string
  cvmSector: string
  unit?: { on: number, pn: number }
}

/**
 * Todos os códigos de ações declarados no FCA de um ano, inclusive de empresas que depois
 * saíram da bolsa ou trocaram de código. Serve para achar o CNPJ de um papel antigo.
 */
export function extractTickerOwners(geral: string, valores: string, year: number): TickerOwner[] {
  const info = new Map<string, { cvmCode: string, name: string, cvmSector: string }>()
  for (const r of csvRows(geral)) {
    info.set(r.CNPJ_Companhia!, { cvmCode: String(Number(r.Codigo_CVM)), name: r.Nome_Empresarial ?? '', cvmSector: r.Setor_Atividade ?? '' })
  }
  const out = new Map<string, TickerOwner>()
  for (const r of csvRows(valores)) {
    if (r.Mercado !== 'Bolsa') continue
    const ticker = (r.Codigo_Negociacao ?? '').trim().toUpperCase()
    if (!/^[A-Z0-9]{4}\d{1,2}$/.test(ticker)) continue
    const kind = kindOf(r.Valor_Mobiliario ?? '', ticker)
    const c = info.get(r.CNPJ_Companhia!)
    if (!kind || !c) continue
    out.set(ticker, {
      ticker, year, cnpj: digits(r.CNPJ_Companhia!), ...c,
      unit: kind === 'UNIT' ? parseUnitComposition(r.Composicao_BDR_Unit ?? '') : undefined
    })
  }
  return [...out.values()]
}

/**
 * Dono de um código numa data: o FCA do mesmo ano ou, se faltar, o mais próximo. Um código
 * pode passar de uma empresa para outra (ex.: depois de uma incorporação).
 */
export function ownerAt(owners: TickerOwner[] | undefined, date: number): TickerOwner | null {
  if (!owners?.length) return null
  const y = Math.floor(date / 10000)
  return owners.reduce((best, o) => (Math.abs(o.year - y) < Math.abs(best.year - y) ? o : best))
}

/**
 * Cadastro geral da CVM (cad_cia_aberta.csv), inclusive empresas canceladas: código CVM → CNPJ,
 * nome e setor. Liga os papéis que saíram da bolsa antes de 2018 (o FCA não tinha os códigos).
 */
export function parseCvmRegistry(text: string): Map<string, Omit<TickerOwner, 'ticker' | 'year' | 'unit'>> {
  const out = new Map<string, Omit<TickerOwner, 'ticker' | 'year' | 'unit'>>()
  for (const r of csvRows(text)) {
    if (!r.CD_CVM || !r.CNPJ_CIA) continue
    const cvmCode = String(Number(r.CD_CVM))
    out.set(cvmCode, { cnpj: digits(r.CNPJ_CIA), cvmCode, name: r.DENOM_SOCIAL ?? '', cvmSector: r.SETOR_ATIV ?? '' })
  }
  return out
}

/**
 * Quantidade de ações em cada aprovação de capital, do Formulário de Referência
 * (fre_cia_aberta_capital_social). Fica o capital integralizado (ou o emitido, se faltar),
 * na versão mais recente de cada data de aprovação. Chave: CNPJ só com dígitos.
 */
export function parseFreCapital(text: string): Record<string, { ref: number, on: number, pn: number }[]> {
  const best = new Map<string, { versao: number, prio: number, cnpj: string, ref: number, on: number, pn: number }>()
  for (const r of csvRows(text)) {
    const prio = r.Tipo_Capital === 'Capital Integralizado' ? 2 : r.Tipo_Capital === 'Capital Emitido' ? 1 : 0
    const date = (r.Data_Autorizacao_Aprovacao ?? '').slice(0, 10)
    if (!prio || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    const cnpj = digits(r.CNPJ_Companhia!)
    const ref = Number(date.replaceAll('-', ''))
    const versao = Number(r.Versao) || 0
    const key = `${cnpj}|${ref}`
    const cur = best.get(key)
    if (cur && (cur.prio > prio || (cur.prio === prio && cur.versao >= versao))) continue
    best.set(key, { versao, prio, cnpj, ref, on: Number(r.Quantidade_Acoes_Ordinarias) || 0, pn: Number(r.Quantidade_Acoes_Preferenciais) || 0 })
  }
  const out: Record<string, { ref: number, on: number, pn: number }[]> = {}
  for (const b of best.values()) (out[b.cnpj] ??= []).push({ ref: b.ref, on: b.on, pn: b.pn })
  for (const l of Object.values(out)) l.sort((a, b) => a.ref - b.ref)
  return out
}

/** Emissor de ações na lista da B3. */
export interface B3Issuer {
  /** Código de 4 letras, ex.: WEGE */
  issuer: string
  cvmCode: string
  /** Só dígitos */
  cnpj: string
  name: string
}

const digits = (s: string) => s.replace(/\D/g, '').padStart(14, '0')
const maskCnpj = (d: string) => `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`

/** Sufixos tentados para cada emissor; só ficam os que têm cotação. */
export const CANDIDATE_SUFFIXES = ['3', '4', '5', '6', '11']

/**
 * Junta o cadastro da CVM (CNPJ, códigos do FCA, composição das units) com a lista de emissores
 * da B3, que é a fonte completa de quem tem ação na bolsa. Para cada emissor, os códigos
 * candidatos são o código de 4 letras com 3, 4, 5, 6 e 11; a cotação decide quais existem.
 * O CNPJ fica no formato da CVM, que é a chave dos balanços.
 */
export function mergeUniverse(cvm: ListedCompany[], b3: B3Issuer[]): ListedCompany[] {
  const byCnpj = new Map(cvm.map(c => [digits(c.cnpj), c]))
  const out = new Map<string, ListedCompany>()
  for (const i of b3) {
    const d = digits(i.cnpj)
    const base = byCnpj.get(d)
    const c: ListedCompany = base
      ? { ...base, tickers: [...base.tickers] }
      : { cnpj: maskCnpj(d), cvmCode: i.cvmCode, name: i.name, cvmSector: '', tickers: [] }
    for (const suffix of CANDIDATE_SUFFIXES) {
      const ticker = `${i.issuer}${suffix}`
      const kind = kindFromTicker(ticker)
      if (kind && !c.tickers.some(t => t.ticker === ticker)) c.tickers.push({ ticker, kind })
    }
    out.set(d, c)
  }
  // Empresas com código no FCA que não estão na lista da B3 (raro) também entram
  for (const c of cvm) if (c.tickers.length && !out.has(digits(c.cnpj))) out.set(digits(c.cnpj), c)
  return [...out.values()]
}

/* ------------------------------------ Valor de mercado ------------------------------------ */

/**
 * Valor de mercado somando as classes: ações ON × preço da ON + PN × preço da PN.
 * Classe sem cotação própria usa a unit (dividida pelo número de ações dela) ou a outra classe.
 */
export function marketCapOf(
  tickers: ListedTicker[],
  price: (ticker: string) => number | null,
  sharesOn: number | null,
  sharesPn: number | null
): number | null {
  const first = (kind: ShareKind) => {
    for (const t of tickers) {
      if (t.kind !== kind) continue
      const p = price(t.ticker)
      if (p != null && p > 0) return { t, p }
    }
    return null
  }
  const on = first('ON')
  const pn = first('PN')
  const unit = first('UNIT')
  const unitPerShare = unit?.t.unit && unit.t.unit.on + unit.t.unit.pn > 0 ? unit.p / (unit.t.unit.on + unit.t.unit.pn) : null
  const pOn = on?.p ?? unitPerShare ?? pn?.p ?? null
  const pPn = pn?.p ?? unitPerShare ?? on?.p ?? null
  const son = sharesOn ?? 0
  const spn = sharesPn ?? 0
  if (son + spn <= 0) return null
  if ((son > 0 && pOn == null) || (spn > 0 && pPn == null)) return null
  return son * (pOn ?? 0) + spn * (pPn ?? 0)
}

/**
 * A composição do capital não diz a escala: há empresas que informam o número de ações em
 * milhares. Valor de mercado abaixo de 3% do patrimônio é sinal disso (P/VP de 0,03 não existe
 * na bolsa); nesse caso multiplica por mil, desde que o resultado fique plausível.
 */
export function fixShareScale(marketCap: number | null, equity: number | null): { marketCap: number | null, scaled: boolean } {
  if (marketCap == null || equity == null || equity <= 0 || marketCap <= 0) return { marketCap, scaled: false }
  if (marketCap / equity < 0.03 && (marketCap * 1000) / equity < 100) return { marketCap: marketCap * 1000, scaled: true }
  return { marketCap, scaled: false }
}
