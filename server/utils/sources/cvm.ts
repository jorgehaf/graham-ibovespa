/**
 * CVM, dados abertos (https://dados.cvm.gov.br). Fonte oficial e pública:
 * - FCA: empresas abertas e os códigos de negociação de cada uma
 * - DFP: demonstrações anuais; ITR: trimestrais
 * Os zips são grandes (12 a 30 MB); o cache guarda só os números já extraídos.
 */
import { msg, MsgError } from '#shared/msg'
import { unzipSync } from 'fflate'
import {
  extractFinancials, extractListedCompanies, extractTickerOwners, parseCvmRegistry, parseFreCapital, parseReceived, preferConsolidated,
  type CvmFinancials, type ListedCompany, type StatementFiles, type TickerOwner
} from '#shared/cvm'
import { fetchBuffer } from '../http'
import { cached, DAY } from '../cache'

const BASE = 'https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC'
const latin1 = new TextDecoder('latin1')

async function download(url: string, names: string[]): Promise<Record<string, string> | null> {
  const buf = await fetchBuffer(url, { gapMs: 200 })
  if (!buf) return null
  const files = unzipSync(buf, { filter: f => names.includes(f.name) })
  return Object.fromEntries(Object.entries(files).map(([name, data]) => [name, latin1.decode(data)]))
}

/** Empresas com ações na bolsa: junta o FCA do ano passado e o deste ano (o mais novo vale). */
export async function getListedCompanies(): Promise<ListedCompany[]> {
  return cached('cvm:fca', DAY, async () => {
    const year = new Date().getUTCFullYear()
    const byCnpj = new Map<string, ListedCompany>()
    for (const y of [year - 1, year]) {
      const files = await download(`${BASE}/FCA/DADOS/fca_cia_aberta_${y}.zip`, [
        `fca_cia_aberta_geral_${y}.csv`, `fca_cia_aberta_valor_mobiliario_${y}.csv`
      ])
      if (!files) continue
      const list = extractListedCompanies(files[`fca_cia_aberta_geral_${y}.csv`] ?? '', files[`fca_cia_aberta_valor_mobiliario_${y}.csv`] ?? '')
      for (const c of list) byCnpj.set(c.cnpj, c)
    }
    if (!byCnpj.size) throw new MsgError(msg('erros.fonte.semCadastroCvm'))
    return [...byCnpj.values()]
  })
}

/**
 * Donos de cada código de ação, ano a ano, pelo FCA (de `from` até hoje). O ano corrente e o
 * anterior são relidos todo dia; os fechados ficam 30 dias no cache.
 */
export async function getTickerOwners(from: number): Promise<Map<string, TickerOwner[]>> {
  const year = new Date().getUTCFullYear()
  const out = new Map<string, TickerOwner[]>()
  for (let y = from; y <= year; y++) {
    const list = await cached(`cvm:fca-codigos:${y}`, y >= year - 1 ? DAY : 30 * DAY, async () => {
      const files = await download(`${BASE}/FCA/DADOS/fca_cia_aberta_${y}.zip`, [
        `fca_cia_aberta_geral_${y}.csv`, `fca_cia_aberta_valor_mobiliario_${y}.csv`
      ])
      if (!files) return []
      return extractTickerOwners(files[`fca_cia_aberta_geral_${y}.csv`] ?? '', files[`fca_cia_aberta_valor_mobiliario_${y}.csv`] ?? '', y)
    })
    for (const o of list) {
      let l = out.get(o.ticker)
      if (!l) out.set(o.ticker, l = [])
      l.push(o)
    }
  }
  return out
}

/** Cadastro geral da CVM, código CVM → empresa (inclusive canceladas). Cache de 7 dias. */
export async function getCvmRegistry(): Promise<Map<string, Omit<TickerOwner, 'ticker' | 'year' | 'unit'>>> {
  const list = await cached('cvm:cadastro', 7 * DAY, async () => {
    const buf = await fetchBuffer('https://dados.cvm.gov.br/dados/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv', { gapMs: 200 })
    if (!buf) throw new MsgError(msg('erros.fonte.semCadastroGeral'))
    return [...parseCvmRegistry(latin1.decode(buf)).values()]
  })
  return new Map(list.map(c => [c.cvmCode, c]))
}

/** Aprovações de capital (quantidade de ações) do Formulário de Referência de um ano. */
export async function getFreCapital(year: number): Promise<Record<string, { ref: number, on: number, pn: number }[]>> {
  const now = new Date().getUTCFullYear()
  return cached(`cvm:fre-capital:${year}`, year >= now - 1 ? DAY : 30 * DAY, async () => {
    const name = `fre_cia_aberta_capital_social_${year}.csv`
    const files = await download(`${BASE}/FRE/DADOS/fre_cia_aberta_${year}.zip`, [name])
    return files?.[name] ? parseFreCapital(files[name]) : {}
  })
}

export type FinancialsByCnpj = Record<string, CvmFinancials>

/** Um documento entregue à CVM: os números e a data em que chegou (AAAA-MM-DD). */
export type CvmFiling = CvmFinancials & { received: string | null }

/**
 * Todos os documentos de um arquivo anual (DFP) ou trimestral (ITR), um por período entregue,
 * consolidado quando existe. Chave CNPJ|DT_REFER. Devolve null se o arquivo ainda não saiu.
 */
export async function getFilings(kind: 'DFP' | 'ITR', year: number): Promise<Record<string, CvmFiling> | null> {
  const thisYear = new Date().getUTCFullYear()
  // Anos antigos quase não mudam; os recentes recebem documentos novos todo dia
  const ttl = year >= thisYear - 1 ? DAY : 30 * DAY
  // v3: um registro por período, com a data de entrega
  const key = `cvm:v3:${kind.toLowerCase()}:${year}`
  return cached(key, ttl, async () => {
    const p = `${kind.toLowerCase()}_cia_aberta`
    const name = (part: string) => `${p}_${part}_${year}.csv`
    const index = `${p}_${year}.csv`
    const parts = ['DRE_con', 'DRE_ind', 'BPA_con', 'BPA_ind', 'BPP_con', 'BPP_ind', 'DFC_MI_con', 'DFC_MI_ind', 'DFC_MD_con', 'DFC_MD_ind', 'composicao_capital']
    const files = await download(`${BASE}/${kind}/DADOS/${p}_${year}.zip`, [...parts.map(name), index])
    if (!files) return null
    const pick = (scope: 'con' | 'ind'): StatementFiles => ({
      dre: files[name(`DRE_${scope}`)],
      bpa: files[name(`BPA_${scope}`)],
      bpp: files[name(`BPP_${scope}`)],
      capital: files[name('composicao_capital')],
      dfc: [files[name(`DFC_MI_${scope}`)], files[name(`DFC_MD_${scope}`)]].filter((x): x is string => !!x)
    })
    const withPrev = kind === 'ITR'
    const merged = preferConsolidated(extractFinancials(pick('con'), withPrev, true), extractFinancials(pick('ind'), withPrev, true))
    const received = parseReceived(files[index] ?? '')
    return Object.fromEntries([...merged].map(([k, f]) => [k, { ...f, received: received.get(k) ?? null }]))
  })
}

/**
 * Demonstrações mais recentes de cada empresa num arquivo anual (DFP) ou trimestral (ITR).
 * Devolve null se o arquivo do ano ainda não foi publicado.
 */
export async function getStatements(kind: 'DFP' | 'ITR', year: number): Promise<FinancialsByCnpj | null> {
  const filings = await getFilings(kind, year)
  if (!filings) return null
  const out: FinancialsByCnpj = {}
  const refer: Record<string, string> = {}
  for (const [k, { received: _, ...f }] of Object.entries(filings)) {
    const [cnpj, ref] = k.split('|') as [string, string]
    if (refer[cnpj] == null || ref > refer[cnpj]!) { refer[cnpj] = ref; out[cnpj] = f }
  }
  return out
}
