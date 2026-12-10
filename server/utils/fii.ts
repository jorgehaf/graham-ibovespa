/**
 * Triagem dos fundos do IFIX: informes da CVM, rendimentos e liquidez do Yahoo, cotação ao vivo
 * e o CDI dos últimos 12 meses. A primeira carga baixa tudo em segundo plano; a tela pergunta
 * de novo até ficar pronta.
 */
import { avaliarFii, compareFii, type FiiRow } from '#shared/fii'
import { getIfixPortfolio } from './sources/b3'
import { getCvmFiis, getCvmHistorico, type CvmFii } from './sources/cvm-fii'
import { getYahooFiiHistory, getYahooQuotes } from './sources/yahoo'
import { getCdiDaily } from './sources/bcb'
import { fiisDaCarteira } from './carteira'

interface Base {
  fundos: { cvm: CvmFii, ifix: number | null, historico: { mes: string, valor: number }[], hist: Awaited<ReturnType<typeof getYahooFiiHistory>> }[]
  /** Fundos do IFIX sem informe na CVM */
  semInforme: string[]
}

export interface FiiResposta {
  loading: boolean
  message: string
  progress: { done: number, total: number } | null
  error: string | null
  rows: FiiRow[]
  semInforme: string[]
  cdi12m: number | null
  updatedAt: number | null
}

const hoje = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })).toLocaleDateString('sv-SE')

const state = {
  base: null as Base | null,
  baseAt: 0,
  loading: null as Promise<void> | null,
  message: '',
  progress: null as FiiResposta['progress'],
  error: null as string | null
}

async function carregarBase(): Promise<void> {
  state.error = null
  state.message = 'Buscando a carteira do IFIX na B3…'
  const ifix = await getIfixPortfolio()
  state.message = 'Baixando os informes dos fundos na CVM…'
  const cvm = await getCvmFiis()
  state.message = 'Baixando 6 anos de rendimentos mensais na CVM…'
  const historico = await getCvmHistorico()
  const porTicker = new Map<string, CvmFii>()
  for (const c of cvm) {
    // Dois fundos com o mesmo código: fica o de informe mais novo
    const antes = porTicker.get(c.ticker)
    if (!antes || c.dataRef > antes.dataRef) porTicker.set(c.ticker, c)
  }
  const fundos: Base['fundos'] = []
  const semInforme: string[] = []
  const daCarteira = await fiisDaCarteira().catch(() => [] as string[])
  const lista = [...new Set([...ifix.keys(), ...daCarteira])]
  for (let i = 0; i < lista.length; i++) {
    const t = lista[i]!
    state.message = `Buscando rendimentos e liquidez: ${t}`
    state.progress = { done: i, total: lista.length }
    const c = porTicker.get(t)
    if (!c) { semInforme.push(t); continue }
    const hist = await getYahooFiiHistory(t).catch(() => ({ rendimentos: [], volumeDiario: null }))
    fundos.push({ cvm: c, ifix: ifix.get(t) ?? null, historico: historico[c.cnpj] ?? [], hist })
  }
  state.base = { fundos, semInforme }
  state.baseAt = Date.now()
  state.progress = null
  state.message = ''
}

function garantirBase() {
  const velha = Date.now() - state.baseAt > 12 * 3600_000
  if ((state.base && !velha) || state.loading) return
  state.loading = carregarBase()
    .catch((e) => { state.error = `Não foi possível carregar os fundos: ${(e as Error).message}` })
    .finally(() => { state.loading = null })
}

async function cdi12m(): Promise<number | null> {
  const to = new Date()
  const from = new Date(to.getTime() - 365 * 86400_000)
  try {
    const serie = await getCdiDaily(from, to)
    return serie.reduce((f, [, taxa]) => f * (1 + taxa / 100), 1) - 1
  } catch {
    return null
  }
}

export async function triagemFii(): Promise<FiiResposta> {
  garantirBase()
  const base = state.base
  if (!base) {
    return { loading: true, message: state.message, progress: state.progress, error: state.error, rows: [], semInforme: [], cdi12m: null, updatedAt: null }
  }
  const tickers = base.fundos.map(f => f.cvm.ticker)
  const [quotes, cdi] = await Promise.all([getYahooQuotes(tickers).catch(() => ({} as Record<string, { price: number }>)), cdi12m()])
  const dia = hoje()
  const minhas = new Set(await fiisDaCarteira().catch(() => [] as string[]))
  const rows = base.fundos.map(({ cvm: c, hist, ifix, historico }) => avaliarFii({
    ticker: c.ticker,
    nome: c.nome,
    segmento: c.segmento,
    tipo: c.tipo,
    price: quotes[c.ticker]?.price ?? null,
    vpCota: c.vpCota,
    patrimonio: c.patrimonio,
    dataRef: c.dataRef,
    ifix: ifix != null,
    naCarteira: minhas.has(c.ticker),
    alavancagem: c.alavancagem,
    vacancia: c.vacancia,
    imoveis: c.imoveis,
    maiorImovel: c.maiorImovel,
    titulos: c.titulos,
    maiorTitulo: c.maiorTitulo,
    historico,
    rendimentos: hist.rendimentos,
    volumeDiario: hist.volumeDiario,
    cdi12m: cdi,
    hoje: dia
  })).sort(compareFii)
  return {
    loading: !!state.loading,
    message: state.message,
    progress: state.progress,
    error: state.error,
    rows,
    semInforme: base.semInforme,
    cdi12m: cdi,
    updatedAt: Date.now()
  }
}
