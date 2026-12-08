/**
 * Carteira pessoal: o que você tem, quanto pagou e quanto vale hoje.
 * Os dados ficam num arquivo local (dados-pessoais/carteira.json), fora do git.
 */

export type Classe = 'renda-fixa' | 'acoes' | 'fii' | 'cripto' | 'exterior'

/** Ordem fixa (cores vizinhas conferidas para daltonismo no claro e no escuro). */
export const CLASSES: Record<Classe, { label: string, color: string }> = {
  'exterior': { label: 'Exterior', color: '--series-5' },
  'renda-fixa': { label: 'Renda fixa', color: '--series-4' },
  'fii': { label: 'Fundos imobiliários', color: '--series-3' },
  'acoes': { label: 'Ações', color: '--series-1' },
  'cripto': { label: 'Bitcoin', color: '--series-2' }
}

export interface Ativo {
  classe: Classe
  /** Nome que aparece na tela, ex.: "CDB Inter" ou "Itaú" */
  nome: string
  /** Código para buscar a cotação: ITUB4 (B3), BTC (cripto, em reais), AAPL (exterior, em dólar) */
  ticker?: string
  quantidade?: number
  /** Preço médio de compra; com a quantidade, dá o valor investido */
  precoMedio?: number
  /** Quanto você pagou no total, em reais (sem isso, o ganho fica em branco) */
  investido?: number
  /** Renda fixa: data da aplicação (AAAA-MM-DD) */
  desde?: string
  /** Renda fixa: rendimento em % do CDI, ex.: 100 ou 110 */
  taxaCdi?: number
  /** Valor atual digitado à mão; tem prioridade sobre a cotação */
  valorAtual?: number
}

export interface CarteiraArquivo {
  /** Posição de partida; as movimentações são aplicadas por cima */
  ativos: Ativo[]
  /** Meta de cada classe, ex.: { "renda-fixa": 0.4, "acoes": 0.3 } */
  metas?: Partial<Record<Classe, number>>
  movimentacoes?: Movimentacao[]
}

export interface Movimentacao {
  /** AAAA-MM-DD */
  data: string
  tipo: 'compra' | 'venda'
  /** Código (BBAS3, BTC) ou nome do ativo, como está em "ativos" */
  ativo: string
  quantidade?: number
  /** Valor total da operação, em reais, como saiu na corretora */
  total: number
  /** De onde saiu o dinheiro da compra ou para onde foi o da venda (nome de outro ativo, ex.: "Caixinhas Nubank") */
  conta?: string
  /** Para comprar um ativo que ainda não está na carteira */
  classe?: Classe
  nome?: string
}

export interface MovimentacaoRegistrada extends Movimentacao {
  /** Preço por unidade (total ÷ quantidade) */
  preco: number | null
  /** Venda: lucro ou prejuízo sobre o preço médio */
  resultado: number | null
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
  ganho: number | null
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
  ganho: number | null
  ganhoPct: number | null
  peso: number
  meta: number | null
}

export interface CarteiraResumo {
  ativos: AtivoAvaliado[]
  classes: ClasseResumo[]
  investido: number
  valor: number
  ganho: number | null
  ganhoPct: number | null
  dolar: number | null
  /** Ativos sem preço: entram pelo valor investido */
  semPreco: string[]
  /** Ativos sem o valor investido: ficam fora do ganho total */
  semCusto: string[]
  /** Da mais recente para a mais antiga */
  movimentacoes: MovimentacaoRegistrada[]
}

export interface PontoHistorico {
  data: string
  valor: number
  /** Ganho acumulado nesse dia (só dos ativos com valor investido conhecido) */
  ganho?: number
  /** Formato antigo: guardado antes do ganho */
  investido?: number
}

export interface BarraEvolucao {
  /** dez/2026 */
  rotulo: string
  /** dezembro de 2026 */
  mes: string
  data: string
  valor: number
  /** Parte do valor que é ganho (rendimento, valorização); nunca negativa no gráfico */
  ganho: number
  /** Ganho de verdade, pode ser negativo */
  ganhoReal: number | null
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** Uma barra por mês, com o último dia guardado de cada mês (o mês atual mostra o valor de hoje). */
export function barrasEvolucao(pontos: PontoHistorico[]): BarraEvolucao[] {
  const ultimo = new Map<string, PontoHistorico>()
  for (const p of [...pontos].sort((a, b) => a.data.localeCompare(b.data))) ultimo.set(p.data.slice(0, 7), p)
  return [...ultimo.values()].map((p) => {
    const [y, m] = p.data.split('-')
    const nome = MESES[Number(m) - 1]!
    const g = p.ganho ?? null
    return {
      rotulo: `${nome.slice(0, 3)}/${y}`,
      mes: `${nome} de ${y}`,
      data: p.data,
      valor: p.valor,
      ganho: g != null && g > 0 ? g : 0,
      ganhoReal: g
    }
  })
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

export function avaliarAtivo(ativo: Ativo, p: Precos): AtivoAvaliado {
  const a = ativo.investido == null && ativo.precoMedio != null && ativo.quantidade != null
    ? { ...ativo, investido: ativo.precoMedio * ativo.quantidade }
    : ativo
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
      valor = (a.investido ?? 0) * f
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

  const v = valor ?? a.investido ?? 0
  if (a.investido == null) return { ...base, valor: v, ganho: null, ganhoPct: null, fonte }
  return { ...base, valor: v, ganho: v - a.investido, ganhoPct: pct(v - a.investido, a.investido), fonte }
}

/** Soma investido e ganho só dos ativos com custo conhecido. */
function somar(ativos: AtivoAvaliado[]) {
  const comCusto = ativos.filter(a => a.investido != null)
  const investido = comCusto.reduce((s, a) => s + a.investido!, 0)
  const ganho = comCusto.reduce((s, a) => s + a.ganho!, 0)
  return { investido, ganho: comCusto.length ? ganho : null, ganhoPct: comCusto.length ? pct(ganho, investido) : null }
}

const centavos = (v: number) => Math.round(v * 100) / 100

/**
 * Aplica as movimentações sobre a posição de partida.
 * Compra soma quantidade e custo (o preço médio sai daí); venda tira pelo preço médio.
 * A conta de origem ou destino (ex.: a caixinha) perde ou ganha o total, no saldo e no investido.
 */
export function aplicarMovimentacoes(arq: CarteiraArquivo): { ativos: Ativo[], movimentacoes: MovimentacaoRegistrada[], erros: string[] } {
  const ativos: Ativo[] = arq.ativos.map((a) => {
    const investido = a.investido ?? (a.precoMedio != null && a.quantidade != null ? a.precoMedio * a.quantidade : undefined)
    return { ...a, investido }
  })
  const achar = (ref: string) => {
    const r = ref.toUpperCase()
    return ativos.find(a => a.ticker?.toUpperCase() === r || a.nome.toUpperCase() === r)
  }
  const erros: string[] = []
  const registradas: MovimentacaoRegistrada[] = []
  const ordem = [...(arq.movimentacoes ?? [])].sort((a, b) => a.data.localeCompare(b.data))
  for (const m of ordem) {
    let alvo = achar(m.ativo)
    if (!alvo && m.tipo === 'compra' && m.classe) {
      alvo = { classe: m.classe, nome: m.nome ?? m.ativo, ticker: m.ativo, quantidade: 0, investido: 0 }
      ativos.push(alvo)
    }
    if (!alvo) {
      erros.push(`Movimentação de ${m.data}: ativo "${m.ativo}" não está na carteira (para um novo, informe "classe").`)
      continue
    }
    let resultado: number | null = null
    const q = m.quantidade ?? 0
    if (m.tipo === 'compra') {
      alvo.quantidade = (alvo.quantidade ?? 0) + q
      alvo.investido = centavos((alvo.investido ?? 0) + m.total)
      if (alvo.valorAtual != null) alvo.valorAtual = centavos(alvo.valorAtual + m.total)
    } else {
      const qAntes = alvo.quantidade ?? 0
      const custo = qAntes > 0 && alvo.investido != null ? alvo.investido * (q / qAntes) : null
      if (custo != null) {
        resultado = centavos(m.total - custo)
        alvo.investido = centavos(alvo.investido! - custo)
      }
      alvo.quantidade = qAntes - q
      if (alvo.valorAtual != null) alvo.valorAtual = centavos(alvo.valorAtual - m.total)
    }
    if (alvo.investido != null && alvo.quantidade) alvo.precoMedio = alvo.investido / alvo.quantidade

    if (m.conta) {
      const conta = achar(m.conta)
      if (!conta) {
        erros.push(`Movimentação de ${m.data}: conta "${m.conta}" não está na carteira.`)
      } else {
        const sinal = m.tipo === 'compra' ? -1 : 1
        if (conta.valorAtual != null) conta.valorAtual = centavos(conta.valorAtual + sinal * m.total)
        if (conta.investido != null) conta.investido = centavos(conta.investido + sinal * m.total)
      }
    }
    registradas.push({ ...m, preco: q > 0 ? m.total / q : null, resultado })
  }
  return { ativos: ativos.filter(a => a.quantidade !== 0 || a.valorAtual != null), movimentacoes: registradas.reverse(), erros }
}

export function resumirCarteira(arq: CarteiraArquivo, p: Precos): CarteiraResumo {
  const mov = aplicarMovimentacoes(arq)
  const ativos = mov.ativos.map(a => avaliarAtivo(a, p))
  const valor = ativos.reduce((s, a) => s + a.valor, 0)
  // Todas as classes, mesmo vazias: a tela compara com modelos que podem pedir qualquer uma
  const classes = (Object.keys(CLASSES) as Classe[]).map((c) => {
    const da = ativos.filter(a => a.classe === c)
    const val = da.reduce((s, a) => s + a.valor, 0)
    return {
      classe: c, label: CLASSES[c].label, color: CLASSES[c].color,
      valor: val, ...somar(da),
      peso: valor > 0 ? val / valor : 0, meta: arq.metas?.[c] ?? null
    }
  })
  return {
    ativos: ativos.sort((a, b) => b.valor - a.valor),
    classes,
    valor, ...somar(ativos),
    dolar: p.dolar,
    semPreco: ativos.filter(a => a.fonte === 'sem-preco').map(a => a.nome),
    semCusto: ativos.filter(a => a.investido == null).map(a => a.nome),
    movimentacoes: mov.movimentacoes
  }
}

export interface Modelo {
  id: string
  label: string
  metas: Partial<Record<Classe, number>>
}

/** Divisões de referência para comparar com a carteira. */
export const MODELOS: Modelo[] = [
  {
    id: 'graham',
    label: 'Graham: metade e metade',
    metas: { 'renda-fixa': 0.5, 'acoes': 0.3, 'fii': 0.1, 'exterior': 0.1 }
  },
  {
    id: 'quatro',
    label: '25% em cada (sem Bitcoin)',
    metas: { 'renda-fixa': 0.25, 'acoes': 0.25, 'fii': 0.25, 'exterior': 0.25 }
  },
  {
    id: 'cinco',
    label: '20% em cada',
    metas: { 'renda-fixa': 0.2, 'acoes': 0.2, 'fii': 0.2, 'exterior': 0.2, 'cripto': 0.2 }
  },
  {
    id: 'cripto10',
    label: '22,5% em cada + 10% Bitcoin',
    metas: { 'renda-fixa': 0.225, 'acoes': 0.225, 'fii': 0.225, 'exterior': 0.225, 'cripto': 0.1 }
  }
]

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
    if (x?.investido != null && typeof x.investido !== 'number') erros.push(`${onde}: "investido" precisa ser um número.`)
    if (x?.investido == null && x?.valorAtual == null && x?.quantidade == null) erros.push(`${onde}: informe "investido", "valorAtual" ou "quantidade".`)
    if (x?.desde && !/^\d{4}-\d{2}-\d{2}$/.test(x.desde)) erros.push(`${onde}: "desde" no formato AAAA-MM-DD.`)
  })
  if (a.movimentacoes != null && !Array.isArray(a.movimentacoes)) return [...erros, '"movimentacoes" precisa ser uma lista.']
  ;(a.movimentacoes ?? []).forEach((m, i) => {
    const onde = `Movimentação ${i + 1}`
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m?.data ?? '')) erros.push(`${onde}: "data" no formato AAAA-MM-DD.`)
    if (m?.tipo !== 'compra' && m?.tipo !== 'venda') erros.push(`${onde}: "tipo" precisa ser compra ou venda.`)
    if (typeof m?.total !== 'number') erros.push(`${onde}: "total" precisa ser um número.`)
    if (!m?.ativo) erros.push(`${onde}: falta o "ativo".`)
  })
  if (!erros.length) erros.push(...aplicarMovimentacoes(a).erros)
  return erros
}

/** Fator acumulado do CDI de cada dia útil a partir de `desde` (inclusive), rendendo `taxaCdi`% do CDI. */
export function fatorCdi(serie: [string, number][], desde: string, taxaCdi: number): number {
  let f = 1
  for (const [d, r] of serie) if (d >= desde) f *= 1 + (r / 100) * (taxaCdi / 100)
  return f
}
