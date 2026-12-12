/**
 * Lê a carteira do arquivo local, busca as cotações e guarda um ponto por dia
 * para o gráfico de evolução. Nada disso vai para o git (pasta dados-pessoais/).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import {
  aplicarMovimentacoes,
  fatorCdi, registrarPonto, resumirCarteira, validarCarteira,
  type CarteiraArquivo, type CarteiraResposta, type PontoHistorico, type Precos
} from '#shared/carteira'
import { getYahooQuotes, type YahooQuote } from './sources/yahoo'
import { getCdiDaily } from './sources/bcb'
import { getBinanceBrl } from './sources/binance'
import { MINUTE } from './cache'

function pasta(): string {
  return resolve(process.env.NUXT_CARTEIRA_DIR || 'dados-pessoais')
}

async function lerJson<T>(arquivo: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(arquivo, 'utf8')) as T
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** Códigos dos fundos imobiliários da carteira, já com as compras e vendas registradas */
export async function fiisDaCarteira(): Promise<string[]> {
  const arq = await lerJson<CarteiraArquivo>(resolve(pasta(), 'carteira.json'))
  if (!arq || validarCarteira(arq).length) return []
  return aplicarMovimentacoes(arq).ativos.filter(a => a.classe === 'fii' && a.ticker).map(a => a.ticker!.toUpperCase())
}

const hoje = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })).toLocaleDateString('sv-SE')

async function precosPara(arq: CarteiraArquivo): Promise<Precos> {
  // Um ativo novo pode existir só nas movimentações
  const { ativos } = aplicarMovimentacoes(arq)
  const tickers = (c: string) => ativos.filter(a => a.classe === c && a.ticker).map(a => a.ticker!.toUpperCase())
  const b3 = [...tickers('acoes'), ...tickers('fii')]
  const cripto = tickers('cripto')
  const exterior = tickers('exterior')
  const desdes = arq.ativos.filter(a => a.classe === 'renda-fixa' && a.desde && a.valorAtual == null).map(a => a.desde!).sort()

  // Cripto direto em reais pela Binance; o Yahoo (em dólar, convertido) fica de reserva
  const emDolar = [...exterior, ...cripto.map(t => `${t}-USD`)]
  const vazio: Record<string, YahooQuote> = {}
  const [qB3, qUsd, brl, serie] = await Promise.all([
    b3.length ? getYahooQuotes(b3) : vazio,
    emDolar.length ? getYahooQuotes([...emDolar, 'USDBRL=X'], MINUTE, '') : vazio,
    getBinanceBrl(cripto),
    desdes.length ? getCdiDaily(new Date(`${desdes[0]}T00:00:00Z`), new Date()) : [] as [string, number][]
  ])
  const dolar = qUsd['USDBRL=X']?.price ?? null
  const preco = (q: Record<string, { price: number }>): Record<string, number> => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, v.price]))
  return {
    b3: preco(qB3),
    cripto: Object.fromEntries(cripto.flatMap((t) => {
      if (brl[t] != null) return [[t, brl[t]]]
      const usd = qUsd[`${t}-USD`]?.price
      return usd != null && dolar != null ? [[t, usd * dolar]] : []
    })),
    exterior: preco(qUsd),
    dolar,
    cdiDesde: (d, taxa) => serie.length ? fatorCdi(serie, d, taxa) : null
  }
}

export async function carteira(): Promise<CarteiraResposta> {
  const dir = pasta()
  const arquivo = resolve(dir, 'carteira.json')
  const histArq = resolve(dir, 'historico.json')
  const base = { resumo: null, historico: [], atualizadoEm: new Date().toISOString(), arquivo, erros: [] }

  const arq = await lerJson<CarteiraArquivo>(arquivo)
  if (!arq) return base
  const erros = validarCarteira(arq)
  if (erros.length) return { ...base, erros }

  const resumo = resumirCarteira(arq, await precosPara(arq))
  let historico = (await lerJson<PontoHistorico[]>(histArq)) ?? []
  // Só grava o dia com todos os preços: um ativo sem cotação distorceria a curva
  if (!resumo.semPreco.length && resumo.valor > 0) {
    historico = registrarPonto(historico, { data: hoje(), valor: resumo.valor, ganho: resumo.ganho ?? 0 })
    await mkdir(dirname(histArq), { recursive: true })
    await writeFile(histArq, JSON.stringify(historico, null, 2))
  }
  return { ...base, resumo, historico }
}
