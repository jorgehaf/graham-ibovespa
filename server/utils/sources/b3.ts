import { msg, MsgError } from '#shared/msg'
import type { B3Issuer } from '#shared/cvm'
import { brDate, brNumber } from '#shared/history'
import { fetchJson } from '../http'
import { cached, DAY } from '../cache'

const LISTED = 'https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall'

interface RawIssuer { issuingCompany: string, codeCVM: string, cnpj: string, companyName: string, type: string, status: string }

/** Todos os emissores de ações listados na B3 (a lista vem em páginas de 120). */
export async function getListedIssuers(): Promise<B3Issuer[]> {
  return cached('b3:issuers', 7 * DAY, async () => {
    const all: RawIssuer[] = []
    for (let page = 1; page <= 60; page++) {
      const b64 = btoa(JSON.stringify({ language: 'pt-br', pageNumber: page, pageSize: 120 }))
      const j = await fetchJson<{ page: { totalPages: number | null }, results?: RawIssuer[] }>(`${LISTED}/GetInitialCompanies/${b64}`, { gapMs: 350 })
      all.push(...(j.results ?? []))
      if (!j.results?.length || page >= (j.page.totalPages ?? 0)) break
    }
    // type 1 = ações; o resto é BDR, fundo, ETF, dívida
    const issuers = all
      .filter(r => r.type === '1' && r.status === 'A' && /^[A-Z0-9]{4}$/.test(r.issuingCompany?.trim() ?? ''))
      .map(r => ({ issuer: r.issuingCompany.trim(), cvmCode: String(Number(r.codeCVM)), cnpj: r.cnpj, name: r.companyName.trim() }))
    if (!issuers.length) throw new MsgError(msg('erros.fonte.listaB3Vazia'))
    return issuers
  })
}

export interface B3Classification {
  sector: string
  subsector: string
  segment: string
  /** Nome de pregão, ex.: "WEG" */
  tradingName: string
}

// A B3 escreve "Tecidos. Vestuário e Calçados" com ponto no lugar da vírgula
const tidy = (s: string) => s.replace(/\s*\.\s+/g, ', ').trim()

export interface B3CompanyDetail {
  /** Código de 4 letras do emissor */
  issuer: string
  /** Só dígitos */
  cnpj: string
  /** Nome de pregão, ex.: "WEG" (chave dos proventos) */
  tradingName: string
  /** "Setor / Subsetor / Segmento" */
  industry: string
}

/** Cadastro de uma empresa na B3, pelo código CVM. Vale também para quem já saiu da bolsa. */
export async function getCompanyDetail(cvmCode: string): Promise<B3CompanyDetail | null> {
  return cached(`b3:detail:${cvmCode}`, 30 * DAY, async () => {
    const b64 = btoa(JSON.stringify({ codeCVM: cvmCode, language: 'pt-br' }))
    const j = await fetchJson<{ issuingCompany?: string, cnpj?: string, industryClassification?: string, tradingName?: string } | null>(`${LISTED}/GetDetail/${b64}`, { gapMs: 350 })
    if (!j?.cnpj) return null
    return {
      issuer: (j.issuingCompany ?? '').trim(),
      cnpj: j.cnpj.replace(/\D/g, '').padStart(14, '0'),
      tradingName: (j.tradingName ?? '').trim(),
      industry: j.industryClassification ?? ''
    }
  })
}

/** Classificação setorial da B3 de uma empresa, pelo código CVM. */
export async function getClassification(cvmCode: string): Promise<B3Classification | null> {
  const d = await getCompanyDetail(cvmCode)
  const parts = (d?.industry ?? '').split('/').map(s => tidy(s)).filter(Boolean)
  if (!d || !parts.length) return null
  return { sector: parts[0]!, subsector: parts[1] ?? parts[0]!, segment: parts[2] ?? '', tradingName: d.tradingName }
}

interface RawStockDividend { factor: string, isinCode: string, label: string, lastDatePrior: string }

export interface IssuerEvents {
  cvmCode: string
  tradingName: string
  /** Desdobramentos, grupamentos e bonificações, por ISIN */
  stock: { isin: string, label: string, factor: number, date: number }[]
}

/**
 * Código CVM, nome de pregão e eventos em ações de um emissor (código de 4 letras).
 * A B3 guarda os eventos mesmo de quem saiu da bolsa. Emissor que trocou de código só responde
 * pelo código novo: devolve null.
 */
export async function getIssuerEvents(issuer: string): Promise<IssuerEvents | null> {
  return cached(`b3:events:${issuer}`, 30 * DAY, async () => {
    const b64 = btoa(JSON.stringify({ issuingCompany: issuer, language: 'pt-br' }))
    let j: { codeCVM?: string, tradingName?: string, stockDividends?: RawStockDividend[] }[] | null
    try {
      j = await fetchJson(`${LISTED}/GetListedSupplementCompany/${b64}`, { gapMs: 350, retries: 1 })
    } catch (e) {
      // A B3 responde com corpo vazio a emissor que não conhece
      if (e instanceof SyntaxError) return null
      throw e
    }
    const r = j?.[0]
    if (!r?.codeCVM) return null
    const seen = new Set<string>()
    const stock: IssuerEvents['stock'] = []
    for (const e of r.stockDividends ?? []) {
      const date = brDate(e.lastDatePrior)
      const key = `${e.isinCode}|${e.label}|${e.factor}|${e.lastDatePrior}`
      if (date == null || seen.has(key)) continue
      seen.add(key)
      stock.push({ isin: e.isinCode.trim(), label: e.label.trim(), factor: brNumber(e.factor), date })
    }
    return { cvmCode: String(Number(r.codeCVM)), tradingName: (r.tradingName ?? '').trim(), stock }
  })
}

interface RawCash { typeStock: string, valueCash: string, lastDatePriorEx: string, corporateAction: string }

export interface CashDividend {
  /** ON, PN, PNA, PNB, UNT… */
  kind: string
  /** Último dia "com", AAAAMMDD */
  date: number
  /** R$ por ação, bruto */
  value: number
}

/** Proventos em dinheiro de uma empresa, pelo nome de pregão. Histórico desde 2004 na maioria. */
export async function getCashDividends(tradingName: string): Promise<CashDividend[]> {
  return cached(`b3:cash:${tradingName}`, 7 * DAY, async () => {
    const out: CashDividend[] = []
    const seen = new Set<string>()
    for (let page = 1; page <= 40; page++) {
      const b64 = btoa(JSON.stringify({ language: 'pt-br', pageNumber: page, pageSize: 120, tradingName }))
      const j = await fetchJson<{ page: { totalPages: number | null }, results?: RawCash[] }>(`${LISTED}/GetListedCashDividends/${b64}`, { gapMs: 350 })
      for (const r of j.results ?? []) {
        const date = brDate(r.lastDatePriorEx)
        const value = brNumber(r.valueCash)
        const key = `${r.typeStock}|${r.lastDatePriorEx}|${r.valueCash}|${r.corporateAction}`
        if (date == null || !(value > 0) || seen.has(key)) continue
        seen.add(key)
        out.push({ kind: r.typeStock.trim(), date, value })
      }
      if (!j.results?.length || page >= (j.page.totalPages ?? 0)) break
    }
    return out.sort((a, b) => a.date - b.date)
  })
}

/** Carteira do dia do Ibovespa: código e peso em %. Atualizada a cada 12 horas. */
export async function getIbovespaPortfolio(): Promise<Map<string, number>> {
  const list = await cached('b3:carteira-ibov', DAY / 2, async () => {
    const b64 = btoa(JSON.stringify({ language: 'pt-br', pageNumber: 1, pageSize: 150, index: 'IBOV', segment: '1' }))
    const j = await fetchJson<{ results?: { cod: string, part: string }[] }>(
      `https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/${b64}`,
      { gapMs: 350 }
    )
    if (!j.results?.length) throw new MsgError(msg('erros.fonte.ibovespaVazio'))
    return j.results.map(r => [r.cod.trim(), brNumber(r.part)] as [string, number])
  })
  return new Map(list)
}

/** Fundos do IFIX hoje, com a participação de cada um (%) */
export async function getIfixPortfolio(): Promise<Map<string, number>> {
  const list = await cached('b3:carteira-ifix', DAY / 2, async () => {
    const b64 = btoa(JSON.stringify({ language: 'pt-br', pageNumber: 1, pageSize: 200, index: 'IFIX', segment: '1' }))
    const j = await fetchJson<{ results?: { cod: string, part: string }[] }>(
      `https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/${b64}`,
      { gapMs: 350 }
    )
    if (!j.results?.length) throw new MsgError(msg('erros.fonte.ifixVazio'))
    return j.results.map(r => [r.cod.trim(), brNumber(r.part)] as [string, number])
  })
  return new Map(list)
}
