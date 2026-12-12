/**
 * CVM, informes dos fundos imobiliários (https://dados.cvm.gov.br/dados/FII/DOC):
 * - mensal: patrimônio, valor da cota, composição do ativo e dívidas
 * - trimestral: cada imóvel (área, vacância, fatia da receita) e cada título da carteira
 * Fica só o informe mais recente de cada fundo.
 */
import { msg, MsgError } from '#shared/msg'
import { unzipSync } from 'fflate'
import { tickerDoIsin, tipoFii, type FiiTipo } from '#shared/fii'
import { fetchBuffer } from '../http'
import { cached, DAY } from '../cache'

const BASE = 'https://dados.cvm.gov.br/dados/FII/DOC'
const latin1 = new TextDecoder('latin1')

export interface CvmFii {
  cnpj: string
  ticker: string
  nome: string
  segmento: string | null
  tipo: FiiTipo
  dataRef: string
  patrimonio: number | null
  vpCota: number | null
  alavancagem: number | null
  vacancia: number | null
  imoveis: number | null
  maiorImovel: number | null
  titulos: number | null
  maiorTitulo: number | null
}

async function download(url: string, names: string[]): Promise<Record<string, string> | null> {
  const buf = await fetchBuffer(url, { gapMs: 200 })
  if (!buf) return null
  const files = unzipSync(buf, { filter: f => names.includes(f.name) })
  return Object.fromEntries(Object.entries(files).map(([name, data]) => [name, latin1.decode(data)]))
}

/** Linhas do CSV como objetos, pelo cabeçalho */
function rows(csv: string | undefined): Record<string, string>[] {
  if (!csv) return []
  const lines = csv.split(/\r?\n/)
  const head = lines[0]!.split(';')
  const out: Record<string, string>[] = []
  for (const l of lines.slice(1)) {
    if (!l) continue
    const v = l.split(';')
    const o: Record<string, string> = {}
    head.forEach((h, i) => { o[h] = v[i] ?? '' })
    out.push(o)
  }
  return out
}

const num = (s: string | undefined) => {
  if (s == null || s === '') return 0
  const n = Number(s)
  return Number.isFinite(n) ? n : 0
}
const numOrNull = (s: string | undefined) => (s == null || s === '' || !Number.isFinite(Number(s)) ? null : Number(s))

/** Só a versão mais nova do informe mais recente de cada fundo */
function latest(list: Record<string, string>[]): Map<string, Record<string, string>[]> {
  const best = new Map<string, { ref: string, ver: number }>()
  for (const r of list) {
    const k = r.CNPJ_Fundo_Classe!
    const b = best.get(k)
    const ver = num(r.Versao)
    if (!b || r.Data_Referencia! > b.ref || (r.Data_Referencia === b.ref && ver > b.ver)) best.set(k, { ref: r.Data_Referencia!, ver })
  }
  const out = new Map<string, Record<string, string>[]>()
  for (const r of list) {
    const b = best.get(r.CNPJ_Fundo_Classe!)!
    if (r.Data_Referencia !== b.ref || num(r.Versao) !== b.ver) continue
    const arr = out.get(r.CNPJ_Fundo_Classe!) ?? []
    arr.push(r)
    out.set(r.CNPJ_Fundo_Classe!, arr)
  }
  return out
}

async function informes(kind: 'INF_MENSAL' | 'INF_TRIMESTRAL', prefix: string, parts: string[]): Promise<Record<string, Record<string, string>[]>> {
  const year = new Date().getUTCFullYear()
  const out: Record<string, Record<string, string>[]> = Object.fromEntries(parts.map(p => [p, []]))
  for (const y of [year - 1, year]) {
    const names = parts.map(p => `${prefix}_${p}_${y}.csv`)
    const files = await download(`${BASE}/${kind}/DADOS/${prefix}_${y}.zip`, names)
    if (!files) continue
    for (const p of parts) out[p]!.push(...rows(files[`${prefix}_${p}_${y}.csv`]))
  }
  return out
}

export async function getCvmFiis(): Promise<CvmFii[]> {
  return cached('cvm:fii', DAY, async () => {
    const m = await informes('INF_MENSAL', 'inf_mensal_fii', ['geral', 'complemento', 'ativo_passivo'])
    const t = await informes('INF_TRIMESTRAL', 'inf_trimestral_fii', ['imovel', 'ativo'])
    const geral = latest(m.geral!)
    const compl = latest(m.complemento!)
    const ap = latest(m.ativo_passivo!)
    const imovel = latest(t.imovel!)
    const ativo = latest(t.ativo!)

    const out: CvmFii[] = []
    for (const [cnpj, [g]] of geral) {
      // O campo de negociação em bolsa do informe não é confiável: quem decide é a lista do IFIX
      if (!g) continue
      const ticker = tickerDoIsin(g.Codigo_ISIN)
      if (!ticker) continue
      const c = compl.get(cnpj)?.[0]
      const a = ap.get(cnpj)?.[0]

      const vImoveis = num(a?.Direitos_Bens_Imoveis) + num(a?.Acoes_Sociedades_Atividades_FII) + num(a?.Cotas_Sociedades_Atividades_FII)
      const vPapel = num(a?.CRI) + num(a?.CRI_CRA) + num(a?.LCI) + num(a?.LCI_LCA) + num(a?.LIG) + num(a?.Letras_Hipotecarias)
      const vFundos = num(a?.FII)

      const valorAtivo = numOrNull(c?.Valor_Ativo)
      const passivo = a ? num(a.Total_Passivo) - num(a.Rendimentos_Distribuir) : null
      const alavancagem = valorAtivo && passivo != null ? Math.max(0, passivo) / valorAtivo : null

      // Imóveis para renda: vacância ponderada pela área; maior fatia da receita
      const renda = (imovel.get(cnpj) ?? []).filter(r => r.Classe?.startsWith('Imóveis para renda'))
      let area = 0
      let vago = 0
      let maiorImovel = 0
      for (const r of renda) {
        const ar = num(r.Area)
        area += ar
        vago += ar * num(r.Percentual_Vacancia)
        maiorImovel = Math.max(maiorImovel, num(r.Percentual_Receitas_FII))
      }

      // Títulos e cotas de fundos imobiliários
      const tit = (ativo.get(cnpj) ?? []).filter(r => r.Tipo === 'CRI/CRA' || r.Tipo === 'FII' || r.Tipo === 'LCI/LCA' || r.Tipo === 'LIG')
      const totalTit = tit.reduce((s, r) => s + num(r.Valor), 0)
      const maiorTit = tit.reduce((s, r) => Math.max(s, num(r.Valor)), 0)

      out.push({
        cnpj,
        ticker,
        nome: g.Nome_Fundo_Classe ?? ticker,
        segmento: g.Segmento_Atuacao || null,
        tipo: tipoFii(vImoveis, vPapel, vFundos),
        dataRef: g.Data_Referencia!.slice(0, 7),
        patrimonio: numOrNull(c?.Patrimonio_Liquido),
        vpCota: numOrNull(c?.Valor_Patrimonial_Cotas),
        alavancagem,
        vacancia: area > 0 ? vago / area : null,
        imoveis: renda.length || null,
        maiorImovel: renda.length && maiorImovel > 0 ? maiorImovel : null,
        titulos: tit.length || null,
        maiorTitulo: totalTit > 0 ? maiorTit / totalTit : null
      })
    }
    if (!out.length) throw new MsgError(msg('erros.fonte.semInformes'))
    return out
  })
}

/**
 * Rendimento de cada mês dos últimos 6 anos, pelos informes mensais: dividend yield do mês sobre o
 * valor patrimonial. Em fração do patrimônio, e não em R$ por cota, para um desdobramento de cotas
 * não parecer corte. CNPJ → meses.
 */
export async function getCvmHistorico(): Promise<Record<string, { mes: string, valor: number }[]>> {
  return cached('cvm:fii-historico-dy', DAY, async () => {
    const year = new Date().getUTCFullYear()
    const melhor = new Map<string, { ver: number, valor: number }>()
    for (let y = year - 5; y <= year; y++) {
      const name = `inf_mensal_fii_complemento_${y}.csv`
      const files = await download(`${BASE}/INF_MENSAL/DADOS/inf_mensal_fii_${y}.zip`, [name])
      for (const r of rows(files?.[name])) {
        const dy = numOrNull(r.Percentual_Dividend_Yield_Mes)
        if (dy == null) continue
        const k = `${r.CNPJ_Fundo_Classe}|${r.Data_Referencia!.slice(0, 7)}`
        const ver = num(r.Versao)
        const antes = melhor.get(k)
        if (!antes || ver > antes.ver) melhor.set(k, { ver, valor: Math.max(0, dy) })
      }
    }
    const out: Record<string, { mes: string, valor: number }[]> = {}
    for (const [k, v] of melhor) {
      const [cnpj, mes] = k.split('|') as [string, string]
      ;(out[cnpj] ??= []).push({ mes, valor: v.valor })
    }
    return out
  })
}
