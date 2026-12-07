import type { Criterion, Outcome, ScreenerRow, Verdict } from './types'

/** Os 7 critérios do investidor defensivo de Graham, como aparecem na tela. */
export const CRITERIA_LABELS: Record<number, { short: string, long: string }> = {
  1: { short: 'Empresa grande', long: 'Receita anual de pelo menos R$ 3 bi ou valor de mercado de pelo menos R$ 10 bi' },
  2: { short: 'Finanças sólidas', long: 'Liquidez corrente de pelo menos 2 (bancos e seguradoras ficam com ressalva)' },
  3: { short: 'Lucro 10 anos', long: 'Lucro em cada um dos últimos 10 anos' },
  4: { short: 'Dividendos 20 anos', long: 'Dividendos pagos em todos os últimos 20 anos' },
  5: { short: 'Lucro cresceu', long: 'Lucro médio dos últimos 3 anos pelo menos 1/3 maior que o de 10 anos atrás' },
  6: { short: 'P/L médio ≤ 15', long: 'Preço de no máximo 15 vezes o lucro médio dos últimos 3 anos' },
  7: { short: 'P/VP ≤ 1,5', long: 'Preço de no máximo 1,5 vez o valor patrimonial' }
}

export const BIG_REVENUE = 3e9
export const BIG_MARKET_CAP = 10e9

/** Subsetores da B3 em que liquidez corrente não faz sentido. */
const FINANCIAL_SUBSECTORS = [
  'intermediários financeiros',
  'previdência e seguros',
  'serviços financeiros diversos',
  'holdings diversificadas',
  'securitizadoras de recebíveis'
]

export function isFinancialCompany(sector: string, subsector: string): boolean {
  const sub = subsector.toLowerCase()
  if (FINANCIAL_SUBSECTORS.some(s => sub.includes(s))) return true
  return sector.toLowerCase().startsWith('financeiro') && !sub.includes('imóveis')
}

/** Varejo e aéreas: o filtro "Esconder varejo e aéreas". */
export function isRetailOrAirline(subsector: string, segment: string): boolean {
  const sub = subsector.toLowerCase()
  const seg = segment.toLowerCase()
  return sub.includes('comércio') || sub.includes('tecidos, vestuário e calçados') || seg.includes('transporte aéreo')
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/**
 * Setores que pedem atenção: lucro que sobe e desce com o ciclo, o preço de commodity ou o
 * crédito ao consumidor. A ação continua na lista; só ganha o aviso.
 */
export function attentionOf(sector: string, subsector: string, segment: string): string | null {
  const se = norm(sector)
  const sub = norm(subsector)
  const seg = norm(segment)
  if (seg.includes('transporte aereo')) return 'Aviação civil'
  if (sub === 'comercio' && se.includes('consumo ciclico')) return 'Varejo'
  if (sub.includes('comercio e distribuicao') && (se.includes('consumo nao ciclico') || se.includes('saude'))) return 'Varejo'
  if (sub.includes('construcao civil') || seg.includes('construcao pesada')) return 'Construção civil'
  if (sub.includes('viagens e lazer') || sub.includes('hoteis e restaurantes')) return 'Turismo e lazer'
  if (seg.includes('carnes e derivados')) return 'Frigorífico'
  if (
    sub.includes('mineracao') || sub.includes('siderurgia') || sub.includes('madeira e papel') || sub.includes('agropecuaria')
    || seg.includes('exploracao, refino') || seg.includes('petroquimicos') || seg.includes('acucar e alcool') || seg.includes('fertilizantes')
  ) return 'Commodity'
  return null
}

export interface GrahamInput {
  ticker: string
  name: string
  sector: string
  subsector: string
  segment: string
  weight: number | null
  price: number | null
  pl: number | null
  pvp: number | null
  lpa: number | null
  vpa: number | null
  currentRatio: number | null
  marketCap: number | null
  /** Lucro líquido por ano fechado (não incluir o ano corrente) */
  annualNetIncome: Record<number, number> | null
  /** Receita líquida por ano fechado */
  annualRevenue: Record<number, number> | null
  /** Proventos por ação, por ano */
  dividendsByYear: Record<number, number> | null
  /** Ano de referência (o ano corrente) */
  year: number
}

const nf = (n: number, digits = 2) => n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const bi = (n: number) => `R$ ${nf(n / 1e9, 1)} bi`

export function fairPrice(lpa: number | null, vpa: number | null): number | null {
  if (lpa == null || vpa == null || lpa <= 0 || vpa <= 0) return null
  return Math.sqrt(22.5 * lpa * vpa)
}

function lastClosedYear(ni: Record<number, number>, year: number): number | null {
  const years = Object.keys(ni).map(Number).filter(y => y < year)
  return years.length ? Math.max(...years) : null
}

export function evaluateGraham(input: GrahamInput): ScreenerRow {
  const financial = isFinancialCompany(input.sector, input.subsector)
  const ni = input.annualNetIncome
  const complete = ni != null && input.dividendsByYear != null
  const criteria: Criterion[] = []
  const ly = ni ? lastClosedYear(ni, input.year) : null

  // 1. Empresa grande
  {
    const rev = ly != null ? input.annualRevenue?.[ly] ?? null : null
    const mc = input.marketCap
    let verdict: Verdict = 'fail'
    let detail = 'Sem dado de receita ou valor de mercado'
    if ((rev ?? 0) >= BIG_REVENUE) { verdict = 'pass'; detail = `Receita ${ly}: ${bi(rev!)}` }
    else if ((mc ?? 0) >= BIG_MARKET_CAP) { verdict = 'pass'; detail = `Valor de mercado: ${bi(mc!)}` }
    else if (rev != null || mc != null) detail = `Receita ${rev != null ? bi(rev) : 'n/d'}, valor de mercado ${mc != null ? bi(mc) : 'n/d'}`
    criteria.push({ id: 1, verdict, detail })
  }

  // 2. Finanças sólidas
  {
    const cr = input.currentRatio
    let verdict: Verdict
    let detail: string
    if (financial) { verdict = 'caveat'; detail = 'Banco, seguradora ou holding: liquidez corrente não se aplica' }
    else if (cr == null || cr <= 0) { verdict = 'caveat'; detail = 'Sem dado de liquidez corrente' }
    else if (cr >= 2) { verdict = 'pass'; detail = `Liquidez corrente ${nf(cr)}` }
    else if (cr >= 1.5) { verdict = 'caveat'; detail = `Liquidez corrente ${nf(cr)}, abaixo de 2` }
    else { verdict = 'fail'; detail = `Liquidez corrente ${nf(cr)}` }
    criteria.push({ id: 2, verdict, detail })
  }

  // 3. Lucro em cada um dos últimos 10 anos
  {
    let verdict: Verdict = 'fail'
    let detail = 'Histórico de lucros ainda não carregado'
    if (ni && ly != null) {
      const years = Array.from({ length: 10 }, (_, i) => ly - 9 + i)
      const known = years.filter(y => ni[y] != null)
      const positive = known.filter(y => ni[y]! > 0)
      verdict = known.length === 10 && positive.length === 10 ? 'pass' : 'fail'
      detail = known.length === 10
        ? `Lucro em ${positive.length} dos 10 anos (${ly - 9}–${ly})`
        : `Só ${known.length} anos de histórico, ${positive.length} com lucro`
    }
    criteria.push({ id: 3, verdict, detail })
  }

  // 4. Dividendos por 20 anos seguidos
  {
    let verdict: Verdict = 'fail'
    let detail = 'Histórico de dividendos ainda não carregado'
    const dv = input.dividendsByYear
    if (dv) {
      // A série de proventos (Yahoo e fluxo de caixa da CVM) começa em 2008; anos antes não contam contra a empresa.
      const from = Math.max(input.year - 20, 2008)
      const missing: number[] = []
      for (let y = from; y <= input.year - 1; y++) if (!((dv[y] ?? 0) > 0)) missing.push(y)
      const paid = input.year - from - missing.length
      if (missing.length === 0) { verdict = 'pass'; detail = `Pagou em todos os anos de ${from} a ${input.year - 1}` }
      else if (missing.every(y => y <= 2009)) { verdict = 'caveat'; detail = `Falta ${missing.join(' e ')}, início da série de dados` }
      else { verdict = 'fail'; detail = `Pagou em ${paid} de ${input.year - from} anos; faltou ${missing.slice(-3).join(', ')}` }
    }
    criteria.push({ id: 4, verdict, detail })
  }

  // 5. Lucro ao menos 1/3 maior em 10 anos  e  6. preço ≤ 15× lucro médio de 3 anos
  let avgRecent: number | null = null
  {
    let verdict: Verdict = 'fail'
    let detail = 'Histórico de lucros ainda não carregado'
    if (ni && ly != null) {
      const recent = [ly - 2, ly - 1, ly].map(y => ni[y])
      const old = [ly - 9, ly - 8, ly - 7].map(y => ni[y])
      if (recent.every(v => v != null)) avgRecent = (recent as number[]).reduce((a, b) => a + b, 0) / 3
      if (avgRecent != null && old.every(v => v != null)) {
        const avgOld = (old as number[]).reduce((a, b) => a + b, 0) / 3
        if (avgOld > 0) {
          const growth = avgRecent / avgOld - 1
          verdict = growth >= 1 / 3 ? 'pass' : 'fail'
          detail = `${growth >= 0 ? '+' : ''}${nf(growth * 100, 0)}% (média ${ly - 2}–${String(ly).slice(2)} vs ${ly - 9}–${String(ly - 7).slice(2)})`
        } else detail = 'Lucro médio de 10 anos atrás era negativo'
      } else detail = 'Menos de 10 anos de histórico'
    }
    criteria.push({ id: 5, verdict, detail })
  }
  {
    let verdict: Verdict = 'fail'
    let detail = 'Lucro médio de 3 anos indisponível'
    if (avgRecent != null && input.marketCap != null) {
      if (avgRecent <= 0) detail = 'Lucro médio de 3 anos negativo'
      else {
        const m = input.marketCap / avgRecent
        verdict = m <= 15 ? 'pass' : 'fail'
        detail = `Preço a ${nf(m, 1)}× o lucro médio ${ly! - 2}–${String(ly).slice(2)}`
      }
    }
    criteria.push({ id: 6, verdict, detail })
  }

  // 7. P/VP ≤ 1,5
  {
    const pvp = input.pvp
    let verdict: Verdict = 'fail'
    let detail = 'Sem P/VP'
    if (pvp != null) {
      verdict = pvp > 0 && pvp <= 1.5 ? 'pass' : 'fail'
      detail = pvp > 0 ? `P/VP ${nf(pvp)}` : `P/VP ${nf(pvp)} (patrimônio negativo)`
    }
    criteria.push({ id: 7, verdict, detail })
  }

  // Lucros de 10 anos (3, 5, 6) vêm dos balanços; proventos (4), da série de cada ação
  for (const c of criteria) {
    if ((c.id === 3 || c.id === 5 || c.id === 6) && ni == null) c.pending = true
    if (c.id === 4 && input.dividendsByYear == null) c.pending = true
  }

  const fp = fairPrice(input.lpa, input.vpa)
  const failures = criteria.filter(c => c.verdict === 'fail').length
  // Acima do preço justo: superestimada, mesmo que o resto passe
  const expensive = fp != null && input.price != null && input.price > fp
  const outcome: Outcome = expensive ? 'cara' : failures === 0 ? 'aprovada' : failures === 1 ? 'quase' : 'reprovada'

  return {
    ticker: input.ticker,
    name: input.name,
    sector: input.sector,
    subsector: input.subsector,
    segment: input.segment,
    weight: input.weight,
    price: input.price,
    pl: input.pl,
    pvp: input.pvp,
    plTimesPvp: input.pl != null && input.pvp != null && input.pl > 0 && input.pvp > 0 ? input.pl * input.pvp : null,
    lpa: input.lpa,
    vpa: input.vpa,
    fairPrice: fp,
    upside: fp != null && input.price ? fp / input.price - 1 : null,
    marketCap: input.marketCap,
    currentRatio: input.currentRatio,
    isFinancial: financial,
    isRetailOrAirline: isRetailOrAirline(input.subsector, input.segment),
    criteria,
    failures,
    outcome,
    complete,
    attention: attentionOf(input.sector, input.subsector, input.segment)
  }
}

/** Ordem padrão da triagem: menos falhas primeiro, depois maior potencial; as caras no fim. */
export function compareRows(a: ScreenerRow, b: ScreenerRow): number {
  const ca = a.outcome === 'cara' ? 1 : 0
  const cb = b.outcome === 'cara' ? 1 : 0
  if (ca !== cb) return ca - cb
  if (a.failures !== b.failures) return a.failures - b.failures
  return (b.upside ?? -Infinity) - (a.upside ?? -Infinity)
}
