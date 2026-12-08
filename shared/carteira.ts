/**
 * Carteira pessoal: o que você tem, quanto pagou e quanto vale hoje.
 * Os dados ficam num arquivo local (.data/carteira.json), fora do git.
 */

export type Classe = 'renda-fixa' | 'acoes' | 'fii' | 'cripto' | 'exterior'

/** Ordem fixa (cores vizinhas conferidas para daltonismo no claro e no escuro). */
export const CLASSES: Record<Classe, { label: string, color: string }> = {
  'exterior': { label: 'Exterior', color: '--series-5' },
  'renda-fixa': { label: 'Renda fixa', color: '--series-4' },
  'fii': { label: 'Fundos imobiliários', color: '--series-3' },
  'acoes': { label: 'Ações', color: '--series-1' },
  'cripto': { label: 'Cripto', color: '--series-2' }
}

export interface Ativo {
  classe: Classe
  /** Nome que aparece na tela, ex.: "CDB Inter" ou "Itaú" */
  nome: string
  /** Código para buscar a cotação: ITUB4 (B3), BTC (cripto, em reais), AAPL (exterior, em dólar) */
  ticker?: string
  quantidade?: number
  /** Quanto você pagou no total, em reais */
  investido: number
  /** Renda fixa: data da aplicação (AAAA-MM-DD) */
  desde?: string
  /** Renda fixa: rendimento em % do CDI, ex.: 100 ou 110 */
  taxaCdi?: number
  /** Valor atual digitado à mão; tem prioridade sobre a cotação */
  valorAtual?: number
}

export interface CarteiraArquivo {
  ativos: Ativo[]
  /** Meta de cada classe, ex.: { "renda-fixa": 0.4, "acoes": 0.3 } */
  metas?: Partial<Record<Classe, number>>
}

export interface Precos {
  /** Código da B3 → preço em reais */
  b3: Record<string, number>
  /** Cripto → preço em reais */
  cripto: Record<string, number>
  /** Exterior → preço em dólar */
  exterior: Record<string, number>
  dolar: number | null
  /** Fator acumulado desde uma data (AAAA-MM-DD) até hoje, rendendo uma % do CDI */
  cdiDesde: (data: string, taxaCdi: number) => number | null
}

export type Fonte = 'cotacao' | 'cdi' | 'manual' | 'sem-preco'

export interface AtivoAvaliado extends Ativo {
  valor: number
  ganho: number
  ganhoPct: number | null
  fonte: Fonte
  /** Preço unitário usado (na moeda da cotação) */
  preco: number | null
}

export interface ClasseResumo {
  classe: Classe
  label: string
  color: string
  investido: number
  valor: number
  ganho: number
  ganhoPct: number | null
  peso: number
  meta: number | null
}

export interface CarteiraResumo {
  ativos: AtivoAvaliado[]
  classes: ClasseResumo[]
  investido: number
  valor: number
  ganho: number
  ganhoPct: number | null
  dolar: number | null
  /** Ativos sem preço: entram pelo valor investido */
  semPreco: string[]
}

export interface PontoHistorico {
  data: string
  valor: number
  investido: number
}

export interface CarteiraResposta {
  resumo: CarteiraResumo | null
  historico: PontoHistorico[]
  atualizadoEm: string
  /** Caminho do arquivo, para a tela explicar onde editar */
  arquivo: string
  erro: string | null
}

const pct = (ganho: number, base: number) => base > 0 ? ganho / base : null

export function avaliarAtivo(a: Ativo, p: Precos): AtivoAvaliado {
  const base = { ...a, preco: null as number | null }
  const t = a.ticker?.toUpperCase()
  let valor: number | null = null
  let fonte: Fonte = 'sem-preco'

  if (a.valorAtual != null) {
    valor = a.valorAtual
    fonte = 'manual'
  } else if (a.classe === 'renda-fixa' && a.desde) {
    const f = p.cdiDesde(a.desde, a.taxaCdi ?? 100)
    if (f != null) {
      // Valor bruto, antes do IR
      valor = a.investido * f
      fonte = 'cdi'
    }
  } else if (t && a.quantidade != null) {
    let preco: number | undefined
    if (a.classe === 'cripto') preco = p.cripto[t]
    else if (a.classe === 'exterior') preco = p.exterior[t] != null && p.dolar != null ? p.exterior[t]! * p.dolar : undefined
    else preco = p.b3[t]
    if (preco != null) {
      valor = preco * a.quantidade
      base.preco = a.classe === 'exterior' ? p.exterior[t]! : preco
      fonte = 'cotacao'
    }
  }

  const v = valor ?? a.investido
  return { ...base, valor: v, ganho: v - a.investido, ganhoPct: pct(v - a.investido, a.investido), fonte }
}

export function resumirCarteira(arq: CarteiraArquivo, p: Precos): CarteiraResumo {
  const ativos = arq.ativos.map(a => avaliarAtivo(a, p))
  const valor = ativos.reduce((s, a) => s + a.valor, 0)
  const investido = ativos.reduce((s, a) => s + a.investido, 0)
  const classes = (Object.keys(CLASSES) as Classe[])
    .map((c) => {
      const da = ativos.filter(a => a.classe === c)
      const inv = da.reduce((s, a) => s + a.investido, 0)
      const val = da.reduce((s, a) => s + a.valor, 0)
      return {
        classe: c, label: CLASSES[c].label, color: CLASSES[c].color,
        investido: inv, valor: val, ganho: val - inv, ganhoPct: pct(val - inv, inv),
        peso: valor > 0 ? val / valor : 0, meta: arq.metas?.[c] ?? null
      }
    })
    .filter(c => c.valor > 0 || c.meta != null)
  return {
    ativos: ativos.sort((a, b) => b.valor - a.valor),
    classes,
    investido, valor, ganho: valor - investido, ganhoPct: pct(valor - investido, investido),
    dolar: p.dolar,
    semPreco: ativos.filter(a => a.fonte === 'sem-preco').map(a => a.nome)
  }
}

/** Guarda um ponto por dia (o último do dia vale). */
export function registrarPonto(hist: PontoHistorico[], ponto: PontoHistorico, max = 3650): PontoHistorico[] {
  const out = hist.filter(h => h.data !== ponto.data)
  out.push(ponto)
  out.sort((a, b) => a.data.localeCompare(b.data))
  return out.slice(-max)
}

/** Confere o arquivo e devolve a lista de problemas (vazia = ok). */
export function validarCarteira(arq: unknown): string[] {
  const erros: string[] = []
  const a = arq as CarteiraArquivo
  if (!a || !Array.isArray(a.ativos)) return ['O arquivo precisa ter uma lista "ativos".']
  a.ativos.forEach((x, i) => {
    const onde = `Ativo ${i + 1}${x?.nome ? ` (${x.nome})` : ''}`
    if (!x || !(x.classe in CLASSES)) erros.push(`${onde}: classe precisa ser ${Object.keys(CLASSES).join(', ')}.`)
    if (!x?.nome) erros.push(`${onde}: falta o nome.`)
    if (typeof x?.investido !== 'number') erros.push(`${onde}: "investido" precisa ser um número.`)
    if (x?.desde && !/^\d{4}-\d{2}-\d{2}$/.test(x.desde)) erros.push(`${onde}: "desde" no formato AAAA-MM-DD.`)
  })
  return erros
}

/** Fator acumulado do CDI de cada dia útil a partir de `desde` (inclusive), rendendo `taxaCdi`% do CDI. */
export function fatorCdi(serie: [string, number][], desde: string, taxaCdi: number): number {
  let f = 1
  for (const [d, r] of serie) if (d >= desde) f *= 1 + (r / 100) * (taxaCdi / 100)
  return f
}
