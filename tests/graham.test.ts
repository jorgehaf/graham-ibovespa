import { describe, expect, it } from 'vitest'
import { attentionOf, compareRows, evaluateGraham, fairPrice, isRetailOrAirline, type GrahamInput } from '../shared/graham'
import { marketPhase } from '../shared/market'

const years = (from: number, to: number, f: (y: number) => number) =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, f(from + i)]))

/** Banco do Brasil em 30/11/2026, com histórico de lucros aproximado. */
const bb: GrahamInput = {
  ticker: 'BBAS3', name: 'Banco do Brasil', sector: 'Financeiro e Outros', subsector: 'Intermediários Financeiros',
  segment: 'Bancos', weight: 1.9, price: 16.9, pl: 6.81, pvp: 0.52, lpa: 2.47, vpa: 32.48, currentRatio: 8.8,
  marketCap: 96.6e9,
  annualNetIncome: { 2016: 8.0e9, 2017: 11.0e9, 2018: 13.0e9, 2019: 18.2e9, 2020: 13.9e9, 2021: 21.0e9, 2022: 31.8e9, 2023: 33.2e9, 2024: 29.2e9, 2025: 16.8e9 },
  annualRevenue: { 2025: 319e9 },
  dividendsByYear: years(2007, 2026, () => 1),
  year: 2026
}

describe('evaluateGraham', () => {
  it('aprova o Banco do Brasil, com ressalva na liquidez por ser banco', () => {
    const r = evaluateGraham(bb)
    expect(r.criteria.map(c => c.verdict)).toEqual(['pass', 'caveat', 'pass', 'pass', 'pass', 'pass', 'pass'])
    expect(r.outcome).toBe('aprovada')
    expect(r.failures).toBe(0)
    expect(r.isFinancial).toBe(true)
    expect(r.fairPrice).toBeCloseTo(42.49, 1)
    expect(r.upside).toBeCloseTo(42.49 / 16.9 - 1, 2)
    expect(r.plTimesPvp).toBeCloseTo(3.54, 2)
    expect(r.complete).toBe(true)
  })

  it('marca como pendente só o critério cujo dado ainda não chegou', () => {
    const r = evaluateGraham({ ...bb, dividendsByYear: null })
    expect(r.complete).toBe(false)
    expect(r.criteria.filter(c => c.pending).map(c => c.id)).toEqual([4])
    const s = evaluateGraham({ ...bb, annualNetIncome: null, dividendsByYear: null })
    expect(s.criteria.filter(c => c.pending).map(c => c.id)).toEqual([3, 4, 5, 6])
    expect(evaluateGraham(bb).criteria.some(c => c.pending)).toBe(false)
  })

  it('setores de atenção continuam na lista, só com o aviso', () => {
    expect(attentionOf('Bens Industriais', 'Transporte', 'Transporte Aéreo')).toBe('Aviação civil')
    expect(attentionOf('Consumo Cíclico', 'Comércio', 'Eletrodomésticos')).toBe('Varejo')
    expect(attentionOf('Consumo não Cíclico', 'Comércio e Distribuição', 'Alimentos')).toBe('Varejo')
    expect(attentionOf('Consumo Cíclico', 'Construção Civil', 'Incorporações')).toBe('Construção civil')
    expect(attentionOf('Consumo Cíclico', 'Viagens e Lazer', 'Viagens e Turismo')).toBe('Turismo e lazer')
    expect(attentionOf('Consumo não Cíclico', 'Alimentos Processados', 'Carnes e Derivados')).toBe('Frigorífico')
    expect(attentionOf('Materiais Básicos', 'Mineração', 'Minerais Metálicos')).toBe('Commodity')
    expect(attentionOf('Petróleo, Gás e Biocombustíveis', 'Petróleo, Gás e Biocombustíveis', 'Exploração, Refino e Distribuição')).toBe('Commodity')
    expect(attentionOf('Financeiro', 'Intermediários Financeiros', 'Bancos')).toBeNull()
    expect(attentionOf('Utilidade Pública', 'Energia Elétrica', 'Energia Elétrica')).toBeNull()
    expect(evaluateGraham({ ...bb, subsector: 'Mineração', segment: 'Minerais Metálicos' }).attention).toBe('Commodity')
  })

  it('superestimada quando o preço passa do preço justo', () => {
    const r = evaluateGraham({ ...bb, price: 50, pl: 20.2, pvp: 1.54 })
    expect(r.outcome).toBe('cara')
    expect(r.upside!).toBeLessThan(0)
    // Prejuízo não tem preço justo: continua só reprovada
    expect(evaluateGraham({ ...bb, lpa: -1, pl: -5 }).outcome).not.toBe('cara')
  })

  it('reprova lucro de 10 anos quando há um ano de prejuízo', () => {
    const r = evaluateGraham({ ...bb, annualNetIncome: { ...bb.annualNetIncome!, 2020: -1e9 } })
    expect(r.criteria[2]!.verdict).toBe('fail')
    expect(r.outcome).toBe('quase')
  })

  it('dá ressalva quando só faltam dividendos em 2008/2009 (começo da série)', () => {
    const r = evaluateGraham({ ...bb, dividendsByYear: years(2010, 2025, () => 1) })
    expect(r.criteria[3]!.verdict).toBe('caveat')
  })

  it('reprova dividendos quando falta um ano recente', () => {
    const r = evaluateGraham({ ...bb, dividendsByYear: { ...years(2007, 2025, () => 1), 2019: 0 } })
    expect(r.criteria[3]!.verdict).toBe('fail')
  })

  it('usa a liquidez corrente para empresas não financeiras', () => {
    const base = { ...bb, sector: 'Utilidade Pública', subsector: 'Energia Elétrica', segment: 'Energia Elétrica' }
    expect(evaluateGraham({ ...base, currentRatio: 2.4 }).criteria[1]!.verdict).toBe('pass')
    expect(evaluateGraham({ ...base, currentRatio: 1.6 }).criteria[1]!.verdict).toBe('caveat')
    expect(evaluateGraham({ ...base, currentRatio: 1.1 }).criteria[1]!.verdict).toBe('fail')
  })

  it('marca incompleto enquanto o histórico não chegou', () => {
    const r = evaluateGraham({ ...bb, annualNetIncome: null, dividendsByYear: null })
    expect(r.complete).toBe(false)
    expect(r.criteria[0]!.verdict).toBe('pass') // valor de mercado já basta
  })

  it('ordena por menos falhas e depois maior desconto', () => {
    const a = evaluateGraham(bb)
    const b = evaluateGraham({ ...bb, ticker: 'XXXX3', price: 30 })
    const c = evaluateGraham({ ...bb, ticker: 'YYYY3', pvp: 3 })
    expect([c, b, a].sort(compareRows).map(r => r.ticker)).toEqual(['BBAS3', 'XXXX3', 'YYYY3'])
  })
})

describe('auxiliares', () => {
  it('preço justo só existe com LPA e VPA positivos', () => {
    expect(fairPrice(2, 10)).toBeCloseTo(Math.sqrt(450), 6)
    expect(fairPrice(-1, 10)).toBeNull()
  })

  it('reconhece varejo e aéreas', () => {
    expect(isRetailOrAirline('Comércio', 'Tecidos, Vestuário e Calçados')).toBe(true)
    expect(isRetailOrAirline('Comércio e Distribuição', 'Alimentos')).toBe(true)
    expect(isRetailOrAirline('Transporte', 'Transporte Aéreo')).toBe(true)
    expect(isRetailOrAirline('Energia Elétrica', 'Energia Elétrica')).toBe(false)
  })

  it('sabe quando o pregão está aberto (horário de Brasília)', () => {
    expect(marketPhase(new Date('2026-12-02T14:00:00-03:00'))).toBe('open')
    expect(marketPhase(new Date('2026-12-02T08:00:00-03:00'))).toBe('closed')
    expect(marketPhase(new Date('2026-12-05T14:00:00-03:00'))).toBe('closed') // sábado
  })
})
