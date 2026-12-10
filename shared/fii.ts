/**
 * Triagem de fundos imobiliários. Seis critérios, adaptados do Graham, do Bazin (rendimento)
 * e do Brad Thomas (REITs): margem de segurança, rendimento, histórico de pagamentos,
 * tamanho e liquidez, solidez e diversificação.
 */
import type { Outcome, Verdict } from './types'

export type FiiTipo = 'tijolo' | 'papel' | 'fof' | 'hibrido'
export type FiiCriterionId = 1 | 2 | 3 | 4 | 5 | 6

export const FII_TIPO_LABEL: Record<FiiTipo, string> = {
  tijolo: 'Tijolo',
  papel: 'Papel',
  fof: 'Fundo de fundos',
  hibrido: 'Híbrido'
}

export const FII_CRITERIA: Record<FiiCriterionId, { short: string, long: string }> = {
  1: { short: 'Margem de segurança', long: 'P/VP abaixo de 1: pagar menos do que valem os imóveis ou os títulos do fundo' },
  2: { short: 'Rendimento', long: 'Rendimento dos últimos 12 meses acima do CDI líquido de imposto de renda' },
  3: { short: 'Histórico', long: 'Rendimento pago todo mês nos últimos 5 anos, sem cortes grandes' },
  4: { short: 'Tamanho e liquidez', long: 'Patrimônio acima de R$ 1 bilhão e mais de R$ 2 milhões negociados por dia' },
  5: { short: 'Solidez', long: 'Pouca dívida no fundo e, nos de imóveis, pouca vacância' },
  6: { short: 'Diversificação', long: 'Vários imóveis ou títulos, sem um só pesando demais' }
}

/** Imposto de renda do CDI em aplicações acima de 2 anos; o rendimento de FII é isento para pessoa física */
export const IR_CDI = 0.15

export interface FiiInput {
  ticker: string
  nome: string
  segmento: string | null
  tipo: FiiTipo
  /** Cotação atual */
  price: number | null
  /** Valor patrimonial por cota, do último informe mensal */
  vpCota: number | null
  /** Patrimônio líquido */
  patrimonio: number | null
  /** Está no IFIX hoje */
  ifix?: boolean
  /** Mês do último informe mensal, AAAA-MM */
  dataRef: string | null
  /** Dívidas do fundo (sem os rendimentos a pagar) ÷ ativo total */
  alavancagem: number | null
  /** Vacância física ponderada pela área, de 0 a 1 (só fundos com imóveis) */
  vacancia: number | null
  /** Imóveis para renda */
  imoveis: number | null
  /** Maior fatia da receita vinda de um só imóvel, de 0 a 1 */
  maiorImovel: number | null
  /** Títulos e cotas de outros fundos na carteira */
  titulos: number | null
  /** Maior fatia de um só título ou fundo no total desses ativos, de 0 a 1 */
  maiorTitulo: number | null
  /** Rendimento de cada mês sobre o valor patrimonial, dos informes mensais à CVM (AAAA-MM) */
  historico: { mes: string, valor: number }[]
  /** Rendimentos por cota, data ex (AAAA-MM-DD) */
  rendimentos: { data: string, valor: number }[]
  /** Fundo que está na carteira do investidor */
  naCarteira?: boolean
  /** Média negociada por dia, em R$ */
  volumeDiario: number | null
  /** CDI acumulado nos últimos 12 meses, ex.: 0.14 */
  cdi12m: number | null
  /** Hoje, AAAA-MM-DD */
  hoje: string
}

export interface FiiCriterion {
  id: FiiCriterionId
  verdict: Verdict
  detail: string
}

export interface FiiRow {
  ticker: string
  nome: string
  segmento: string | null
  tipo: FiiTipo
  price: number | null
  vpCota: number | null
  pvp: number | null
  /** Rendimento dos últimos 12 meses ÷ cotação */
  dy12m: number | null
  /** Soma dos rendimentos por cota dos últimos 12 meses */
  rend12m: number
  ultimoRend: { data: string, valor: number } | null
  patrimonio: number | null
  volumeDiario: number | null
  dataRef: string | null
  naCarteira: boolean
  /** Fundo do IFIX (os da carteira podem estar fora do índice) */
  ifix: boolean
  criteria: FiiCriterion[]
  failures: number
  outcome: Exclude<Outcome, 'cara'>
}

const nf = (v: number, d = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
const pct = (v: number, d = 1) => `${nf(v * 100, d)}%`
function brl(v: number): string {
  if (v >= 1e9) return `R$ ${nf(v / 1e9, 1)} bi`
  if (v >= 1e6) return `R$ ${nf(v / 1e6, 1)} mi`
  return `R$ ${nf(v / 1e3, 0)} mil`
}

/** Mês AAAA-MM deslocado em n meses */
export function shiftMonth(ym: string, n: number): string {
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(5, 7)) - 1 + n
  const yy = y + Math.floor(m / 12)
  const mm = ((m % 12) + 12) % 12 + 1
  return `${yy}-${String(mm).padStart(2, '0')}`
}

/** Rendimento de cada um dos `n` meses que terminam em `fim` (AAAA-MM); mês sem informe vale null */
export function rendimentoPorMes(historico: FiiInput['historico'], fim: string, n: number): (number | null)[] {
  const porMes = new Map<string, number>()
  for (const r of historico) porMes.set(r.mes, (porMes.get(r.mes) ?? 0) + r.valor)
  const out: (number | null)[] = []
  for (let i = n - 1; i >= 0; i--) out.push(porMes.get(shiftMonth(fim, -i)) ?? null)
  return out
}

const caveatSemDado = (id: FiiCriterionId, o_que: string): FiiCriterion =>
  ({ id, verdict: 'caveat', detail: `Sem ${o_que} no informe do fundo à CVM.` })

function grade(v: number, pass: (x: number) => boolean, caveat: (x: number) => boolean): Verdict {
  return pass(v) ? 'pass' : caveat(v) ? 'caveat' : 'fail'
}

const RANK: Record<Verdict, number> = { pass: 0, caveat: 1, fail: 2 }
const pior = (a: Verdict, b: Verdict): Verdict => (RANK[a] >= RANK[b] ? a : b)

export function avaliarFii(input: FiiInput): FiiRow {
  const criteria: FiiCriterion[] = []
  const pvp = input.price != null && input.vpCota ? input.price / input.vpCota : null

  // 1. Margem de segurança
  if (pvp == null) criteria.push(caveatSemDado(1, 'valor patrimonial por cota'))
  else {
    criteria.push({
      id: 1,
      verdict: grade(pvp, x => x < 1, x => x <= 1.05),
      detail: pvp < 1
        ? `P/VP ${nf(pvp)}: a cota sai ${pct(1 - pvp, 0)} abaixo do valor patrimonial (R$ ${nf(input.vpCota!)}).`
        : `P/VP ${nf(pvp)}: a cota custa ${pct(pvp - 1, 0)} acima do valor patrimonial (R$ ${nf(input.vpCota!)}).`
    })
  }

  // 2. Rendimento: últimos 12 meses corridos, pela data ex
  const umAnoAtras = `${Number(input.hoje.slice(0, 4)) - 1}${input.hoje.slice(4)}`
  const rend12m = input.rendimentos.filter(r => r.data > umAnoAtras && r.data <= input.hoje).reduce((s, r) => s + r.valor, 0)
  const dy12m = input.price ? rend12m / input.price : null
  const piso = (input.cdi12m ?? 0.1) * (1 - IR_CDI)
  if (dy12m == null) criteria.push({ id: 2, verdict: 'caveat', detail: 'Sem cotação para calcular o rendimento.' })
  else {
    criteria.push({
      id: 2,
      verdict: grade(dy12m, x => x >= piso, x => x >= piso * 0.85),
      detail: `Rendeu ${pct(dy12m)} em 12 meses (R$ ${nf(rend12m)} por cota), isento de IR. O CDI líquido de IR rendeu ${pct(piso)}.`
    })
  }

  // 3. Histórico: 60 meses até o último informe; cortes comparando cada 12 meses com os 12 anteriores
  const fim = input.historico.reduce((m, r) => (r.mes > m ? r.mes : m), '') || shiftMonth(input.hoje.slice(0, 7), -1)
  const meses = rendimentoPorMes(input.historico, fim, 60)
  // Mês sem informe à CVM não conta como mês sem pagamento: fica de fora
  const informados = meses.filter(v => v != null).length
  const pagos = meses.filter(v => v != null && v > 0).length
  const semPagar = informados - pagos
  // Cortes só entre blocos de 12 meses com todos os informes
  const anos = [0, 1, 2, 3, 4].map((i) => {
    const bloco = meses.slice(i * 12, i * 12 + 12)
    return bloco.every(v => v != null) ? bloco.reduce<number>((t, v) => t + v!, 0) : null
  })
  let piorQueda = 0
  for (let i = 1; i < anos.length; i++) {
    const antes = anos[i - 1]
    const depois = anos[i]
    if (antes != null && depois != null && antes > 0) piorQueda = Math.min(piorQueda, depois / antes - 1)
  }
  const v3: Verdict = informados >= 48 && semPagar <= 2 && piorQueda >= -0.2
    ? 'pass'
    : semPagar <= 6 && piorQueda >= -0.35 ? 'caveat' : 'fail'
  const queda = piorQueda < 0 ? `; maior queda de um ano para o outro: ${pct(-piorQueda, 0)}` : '; sem queda de um ano para o outro'
  const base = informados === 60
    ? `Pagou em ${pagos} dos 60 meses até ${fim.slice(5, 7)}/${fim.slice(0, 4)}`
    : `Pagou em ${pagos} dos ${informados} meses com informe à CVM, dos 60 até ${fim.slice(5, 7)}/${fim.slice(0, 4)}`
  criteria.push({ id: 3, verdict: v3, detail: `${base}${queda}.` })

  // 4. Tamanho e liquidez
  if (input.patrimonio == null || input.volumeDiario == null) {
    criteria.push(caveatSemDado(4, input.patrimonio == null ? 'patrimônio' : 'volume negociado'))
  } else {
    const pl = input.patrimonio
    const vol = input.volumeDiario
    criteria.push({
      id: 4,
      verdict: pl >= 1e9 && vol >= 2e6 ? 'pass' : pl >= 5e8 && vol >= 1e6 ? 'caveat' : 'fail',
      detail: `Patrimônio de ${brl(pl)}; negocia ${brl(vol)} por dia, em média.`
    })
  }

  // 5. Solidez: dívida e, com imóveis, vacância
  const temImoveis = input.tipo === 'tijolo' || input.tipo === 'hibrido'
  if (input.alavancagem == null) criteria.push(caveatSemDado(5, 'balanço'))
  else {
    let v = grade(input.alavancagem, x => x <= 0.15, x => x <= 0.3)
    const partes = [`Dívidas de ${pct(input.alavancagem, 0)} do ativo`]
    if (temImoveis && input.vacancia != null) {
      v = pior(v, grade(input.vacancia, x => x <= 0.1, x => x <= 0.2))
      partes.push(`vacância de ${pct(input.vacancia)} da área`)
    }
    criteria.push({ id: 5, verdict: v, detail: `${partes.join('; ')}.` })
  }

  // 6. Diversificação
  const vImoveis = input.imoveis != null && input.imoveis > 0
    ? (input.imoveis >= 5 && (input.maiorImovel ?? 0) <= 0.3 ? 'pass' : input.imoveis >= 3 && (input.maiorImovel ?? 0) <= 0.5 ? 'caveat' : 'fail') as Verdict
    : null
  const vTitulos = input.titulos != null && input.titulos > 0
    ? (input.titulos >= 20 && (input.maiorTitulo ?? 1) <= 0.15 ? 'pass' : input.titulos >= 10 && (input.maiorTitulo ?? 1) <= 0.25 ? 'caveat' : 'fail') as Verdict
    : null
  const dImoveis = vImoveis
    ? `${input.imoveis} ${input.imoveis === 1 ? 'imóvel' : 'imóveis'}${input.maiorImovel != null ? `, o maior com ${pct(input.maiorImovel, 0)} da receita` : ' (o fundo não informa a receita de cada um)'}`
    : null
  const dTitulos = vTitulos ? `${input.titulos} títulos ou fundos, o maior com ${pct(input.maiorTitulo ?? 1, 0)} do total` : null
  let v6: Verdict | null
  let d6: string | null
  if (input.tipo === 'tijolo') [v6, d6] = [vImoveis, dImoveis]
  else if (input.tipo === 'papel' || input.tipo === 'fof') [v6, d6] = [vTitulos, dTitulos]
  else {
    // Híbrido: vale o lado mais diversificado
    v6 = vImoveis && vTitulos ? (RANK[vImoveis] <= RANK[vTitulos] ? vImoveis : vTitulos) : vImoveis ?? vTitulos
    d6 = [dImoveis, dTitulos].filter(Boolean).join('; ') || null
  }
  criteria.push(v6 && d6 ? { id: 6, verdict: v6, detail: `${d6}.` } : caveatSemDado(6, 'carteira detalhada'))

  const failures = criteria.filter(c => c.verdict === 'fail').length
  const ordenados = [...input.rendimentos].sort((a, b) => a.data.localeCompare(b.data))
  return {
    ticker: input.ticker,
    nome: input.nome,
    segmento: input.segmento,
    tipo: input.tipo,
    price: input.price,
    vpCota: input.vpCota,
    pvp,
    dy12m,
    rend12m,
    ultimoRend: ordenados.at(-1) ?? null,
    patrimonio: input.patrimonio,
    volumeDiario: input.volumeDiario,
    dataRef: input.dataRef,
    naCarteira: !!input.naCarteira,
    ifix: input.ifix ?? true,
    criteria,
    failures,
    outcome: failures === 0 ? 'aprovada' : failures === 1 ? 'quase' : 'reprovada'
  }
}

/** Menos reprovações primeiro, depois menos ressalvas, depois o maior rendimento */
export function compareFii(a: FiiRow, b: FiiRow): number {
  const ressalvas = (r: FiiRow) => r.criteria.filter(c => c.verdict === 'caveat').length
  return a.failures - b.failures || ressalvas(a) - ressalvas(b) || (b.dy12m ?? -1) - (a.dy12m ?? -1)
}

/** Tipo do fundo pela composição do ativo: mais de 60% numa classe define o tipo */
export function tipoFii(imoveis: number, papel: number, fundos: number): FiiTipo {
  const total = imoveis + papel + fundos
  if (total <= 0) return 'hibrido'
  if (imoveis / total > 0.6) return 'tijolo'
  if (papel / total > 0.6) return 'papel'
  if (fundos / total > 0.6) return 'fof'
  return 'hibrido'
}

/** Código de negociação pelo ISIN da cota: BRHGLGCTF004 → HGLG11 */
export function tickerDoIsin(isin: string | null | undefined): string | null {
  const m = /^BR([A-Z0-9]{4})CTF/.exec(isin ?? '')
  return m ? `${m[1]}11` : null
}
