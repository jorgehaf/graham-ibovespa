/**
 * CVM, dados abertos (https://dados.cvm.gov.br). Fonte oficial e pública:
 * - FCA: empresas abertas e os códigos de negociação de cada uma
 * - DFP: demonstrações anuais; ITR: trimestrais
 * Os zips são grandes (12 a 30 MB); o cache guarda só os números já extraídos.
 */
import { unzipSync } from 'fflate'
import {
  extractFinancials, extractListedCompanies, preferConsolidated,
  type CvmFinancials, type ListedCompany, type StatementFiles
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
    if (!byCnpj.size) throw new Error('CVM não devolveu o cadastro das empresas')
    return [...byCnpj.values()]
  })
}

export type FinancialsByCnpj = Record<string, CvmFinancials>

/**
 * Demonstrações de um arquivo anual (DFP) ou trimestral (ITR), consolidado quando existe.
 * Devolve null se o arquivo do ano ainda não foi publicado.
 */
export async function getStatements(kind: 'DFP' | 'ITR', year: number): Promise<FinancialsByCnpj | null> {
  const thisYear = new Date().getUTCFullYear()
  // Anos antigos quase não mudam; os recentes recebem documentos novos todo dia
  const ttl = year >= thisYear - 1 ? DAY : 30 * DAY
  // v2: com dividendos pagos (fluxo de caixa) e o individual quando o consolidado veio zerado
  const key = `cvm:v2:${kind.toLowerCase()}:${year}`
  return cached(key, ttl, async () => {
    const p = `${kind.toLowerCase()}_cia_aberta`
    const name = (part: string) => `${p}_${part}_${year}.csv`
    const parts = ['DRE_con', 'DRE_ind', 'BPA_con', 'BPA_ind', 'BPP_con', 'BPP_ind', 'DFC_MI_con', 'DFC_MI_ind', 'DFC_MD_con', 'DFC_MD_ind', 'composicao_capital']
    const files = await download(`${BASE}/${kind}/DADOS/${p}_${year}.zip`, parts.map(name))
    if (!files) return null
    const pick = (scope: 'con' | 'ind'): StatementFiles => ({
      dre: files[name(`DRE_${scope}`)],
      bpa: files[name(`BPA_${scope}`)],
      bpp: files[name(`BPP_${scope}`)],
      capital: files[name('composicao_capital')],
      dfc: [files[name(`DFC_MI_${scope}`)], files[name(`DFC_MD_${scope}`)]].filter((x): x is string => !!x)
    })
    const withPrev = kind === 'ITR'
    const merged = preferConsolidated(extractFinancials(pick('con'), withPrev), extractFinancials(pick('ind'), withPrev))
    return Object.fromEntries(merged)
  })
}
