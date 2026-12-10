import { describe, expect, it } from 'vitest'
import { avaliarFii, rendimentoPorMes, shiftMonth, tickerDoIsin, tipoFii, type FiiInput } from '../shared/fii'

/** Rendimento mensal fixo, mês a mês, terminando no mês passado */
function historico(valor: number, meses = 60, hoje = '2026-12-10'): FiiInput['historico'] {
  const out: FiiInput['historico'] = []
  for (let i = 1; i <= meses; i++) out.push({ mes: shiftMonth(hoje.slice(0, 7), -i), valor })
  return out
}

/** 5 anos de rendimento mensal fixo, pela data ex, terminando no mês passado */
function mensais(valor: number, meses = 60, hoje = '2026-12-10'): FiiInput['rendimentos'] {
  const out: FiiInput['rendimentos'] = []
  for (let i = 1; i <= meses; i++) out.push({ data: `${shiftMonth(hoje.slice(0, 7), -i)}-15`, valor })
  return out
}

const base: FiiInput = {
  ticker: 'TEST11',
  nome: 'Fundo Teste',
  segmento: 'Logística',
  tipo: 'tijolo',
  price: 90,
  vpCota: 100,
  patrimonio: 2e9,
  dataRef: '2026-10',
  alavancagem: 0.05,
  vacancia: 0.03,
  imoveis: 12,
  maiorImovel: 0.12,
  titulos: null,
  maiorTitulo: null,
  historico: historico(1),
  rendimentos: mensais(1),
  volumeDiario: 5e6,
  cdi12m: 0.12,
  hoje: '2026-12-10'
}

const verdict = (input: FiiInput, id: number) => avaliarFii(input).criteria.find(c => c.id === id)!.verdict

describe('avaliarFii', () => {
  it('fundo bom passa em tudo', () => {
    const r = avaliarFii(base)
    expect(r.criteria.map(c => c.verdict)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'pass'])
    expect(r.outcome).toBe('aprovada')
    expect(r.pvp).toBeCloseTo(0.9)
    // 12 rendimentos de R$ 1 a R$ 90
    expect(r.dy12m).toBeCloseTo(12 / 90)
  })

  it('margem: P/VP acima de 1 tem ressalva até 1,05 e reprova depois', () => {
    expect(verdict({ ...base, price: 103 }, 1)).toBe('caveat')
    expect(verdict({ ...base, price: 110 }, 1)).toBe('fail')
  })

  it('rendimento compara com o CDI líquido de 15% de IR', () => {
    // piso = 12% × 0,85 = 10,2%; 12/90 = 13,3% passa; com CDI de 18%, piso 15,3%
    expect(verdict({ ...base, cdi12m: 0.18 }, 2)).toBe('caveat')
    expect(verdict({ ...base, cdi12m: 0.25 }, 2)).toBe('fail')
  })

  it('histórico reprova fundo novo e corte grande', () => {
    // Fundo novo: poucos meses de informe ficam com ressalva; meses informados sem pagamento reprovam
    expect(verdict({ ...base, historico: historico(1, 30) }, 3)).toBe('caveat')
    const semPagar = historico(1).map((r, i) => (i % 5 === 0 ? { ...r, valor: 0 } : r))
    expect(verdict({ ...base, historico: semPagar }, 3)).toBe('fail')
    // historico() vem do mês mais recente para o mais antigo: os 12 primeiros são o último ano
    const comCorte = historico(1).map((r, i) => (i < 12 ? { ...r, valor: 0.5 } : r))
    expect(verdict({ ...base, historico: comCorte }, 3)).toBe('fail')
    const quedaLeve = historico(1).map((r, i) => (i < 12 ? { ...r, valor: 0.75 } : r))
    expect(verdict({ ...base, historico: quedaLeve }, 3)).toBe('caveat')
  })

  it('tamanho e liquidez', () => {
    expect(verdict({ ...base, patrimonio: 7e8, volumeDiario: 1.5e6 }, 4)).toBe('caveat')
    expect(verdict({ ...base, volumeDiario: 3e5 }, 4)).toBe('fail')
  })

  it('solidez pega a pior entre dívida e vacância', () => {
    expect(verdict({ ...base, vacancia: 0.15 }, 5)).toBe('caveat')
    expect(verdict({ ...base, alavancagem: 0.4 }, 5)).toBe('fail')
    // Fundo de papel não olha vacância
    expect(verdict({ ...base, tipo: 'papel', vacancia: 0.5, titulos: 40, maiorTitulo: 0.05 }, 5)).toBe('pass')
  })

  it('diversificação conforme o tipo', () => {
    expect(verdict({ ...base, imoveis: 1, maiorImovel: 1 }, 6)).toBe('fail')
    expect(verdict({ ...base, tipo: 'papel', titulos: 15, maiorTitulo: 0.2 }, 6)).toBe('caveat')
    expect(verdict({ ...base, tipo: 'papel', titulos: null }, 6)).toBe('caveat')
  })

  it('resultado conta as reprovações', () => {
    expect(avaliarFii({ ...base, price: 110 }).outcome).toBe('quase')
    expect(avaliarFii({ ...base, price: 110, alavancagem: 0.5 }).outcome).toBe('reprovada')
  })
})

describe('auxiliares', () => {
  it('rendimento por mês termina no mês pedido e zera mês sem informe', () => {
    const m = rendimentoPorMes([{ mes: '2026-12', valor: 9 }, { mes: '2026-10', valor: 1 }], '2026-11', 3)
    expect(m).toEqual([null, 1, null])
  })

  it('tipo pela composição do ativo', () => {
    expect(tipoFii(80, 10, 10)).toBe('tijolo')
    expect(tipoFii(10, 80, 10)).toBe('papel')
    expect(tipoFii(10, 10, 80)).toBe('fof')
    expect(tipoFii(50, 50, 0)).toBe('hibrido')
  })

  it('código pelo ISIN', () => {
    expect(tickerDoIsin('BRTESTCTF001')).toBe('TEST11')
    expect(tickerDoIsin('BRTESTACNOR5')).toBeNull()
  })
})
