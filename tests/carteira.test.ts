import { describe, expect, it } from 'vitest'
import { aplicarMovimentacoes, avaliarAtivo, barrasEvolucao, fatorCdi, registrarPonto, resumirCarteira, validarCarteira, type Precos } from '../shared/carteira'

const precos: Precos = {
  b3: { ITUB4: 40, HGLG11: 160 },
  cripto: { BTC: 500_000 },
  exterior: { AAPL: 200 },
  dolar: 5,
  cdiDesde: (_d, taxa) => 1 + 0.1 * (taxa / 100)
}

describe('carteira', () => {
  it('avalia cada classe pela fonte certa', () => {
    expect(avaliarAtivo({ classe: 'acoes', nome: 'Itaú', ticker: 'itub4', quantidade: 100, investido: 3200 }, precos))
      .toMatchObject({ valor: 4000, ganho: 800, fonte: 'cotacao', preco: 40 })
    expect(avaliarAtivo({ classe: 'cripto', nome: 'Bitcoin', ticker: 'BTC', quantidade: 0.01, investido: 4500 }, precos).valor).toBe(5000)
    const apple = avaliarAtivo({ classe: 'exterior', nome: 'Apple', ticker: 'AAPL', quantidade: 3, investido: 3600 }, precos)
    expect(apple.valor).toBe(3000)
    expect(apple.preco).toBe(200)
    expect(apple.ganhoPct).toBeCloseTo(-1 / 6, 6)
    const cdb = avaliarAtivo({ classe: 'renda-fixa', nome: 'CDB', investido: 10_000, desde: '2025-01-02', taxaCdi: 110 }, precos)
    expect(cdb.valor).toBeCloseTo(11_100, 6)
    expect(cdb.fonte).toBe('cdi')
  })

  it('valor digitado vence a cotação; sem preço entra pelo investido', () => {
    expect(avaliarAtivo({ classe: 'acoes', nome: 'X', ticker: 'ITUB4', quantidade: 1, investido: 10, valorAtual: 12 }, precos).fonte).toBe('manual')
    const s = avaliarAtivo({ classe: 'acoes', nome: 'Sumiu', ticker: 'ZZZZ3', quantidade: 1, investido: 10 }, precos)
    expect(s).toMatchObject({ valor: 10, ganho: 0, fonte: 'sem-preco' })
  })

  it('resume por classe com peso e meta', () => {
    const r = resumirCarteira({
      ativos: [
        { classe: 'acoes', nome: 'Itaú', ticker: 'ITUB4', quantidade: 100, investido: 3200 },
        { classe: 'renda-fixa', nome: 'Tesouro', investido: 5000, valorAtual: 6000 }
      ],
      metas: { 'acoes': 0.5, 'renda-fixa': 0.5, 'cripto': 0.1 }
    }, precos)
    expect(r.valor).toBe(10_000)
    expect(r.ganho).toBe(1800)
    const acoes = r.classes.find(c => c.classe === 'acoes')!
    expect(acoes.peso).toBeCloseTo(0.4, 6)
    expect(acoes.meta).toBe(0.5)
    // Classe sem dinheiro mas com meta continua na lista
    expect(r.classes.find(c => c.classe === 'cripto')!.valor).toBe(0)
    expect(r.ativos[0]!.nome).toBe('Tesouro')
  })

  it('CDI acumula só os dias desde a aplicação, na taxa contratada', () => {
    const serie: [string, number][] = [['2026-01-02', 1], ['2026-01-05', 1], ['2026-01-06', 1]]
    expect(fatorCdi(serie, '2026-01-05', 100)).toBeCloseTo(1.01 * 1.01, 10)
    expect(fatorCdi(serie, '2026-01-01', 50)).toBeCloseTo(1.005 ** 3, 10)
  })

  it('guarda um ponto por dia', () => {
    const h = registrarPonto([{ data: '2026-12-01', valor: 1, investido: 1 }], { data: '2026-12-02', valor: 2, investido: 1 })
    expect(registrarPonto(h, { data: '2026-12-02', valor: 3, investido: 1 }).map(p => p.valor)).toEqual([1, 3])
  })

  it('aponta erro no arquivo', () => {
    expect(validarCarteira({})).toHaveLength(1)
    expect(validarCarteira({ ativos: [{ classe: 'poupanca', nome: 'X', investido: '10' }] })).toHaveLength(2)
    expect(validarCarteira({ ativos: [] })).toEqual([])
  })
})

describe('preço médio', () => {
  it('investido = quantidade × preço médio', () => {
    const x = avaliarAtivo({ classe: 'acoes', nome: 'X', ticker: 'ITUB4', quantidade: 50, precoMedio: 30 }, precos)
    expect(x.investido).toBe(1500)
    expect(x.ganho).toBe(500)
  })

  it('sem custo, o ganho fica em branco e sai do total', () => {
    const r = resumirCarteira({ ativos: [
      { classe: 'renda-fixa', nome: 'Caixinha', valorAtual: 1000 },
      { classe: 'cripto', nome: 'Cripto', valorAtual: 80, investido: 100 }
    ] }, precos)
    expect(r.ativos.find(a => a.nome === 'Caixinha')!.ganho).toBeNull()
    expect(r.valor).toBe(1080)
    expect(r.investido).toBe(100)
    expect(r.ganho).toBe(-20)
    expect(r.semCusto).toEqual(['Caixinha'])
  })
})

describe('evolução', () => {
  it('uma barra por mês; ganho negativo não vira barra laranja', () => {
    const b = barrasEvolucao([
      { data: '2027-01-04', valor: 110, ganho: -5 },
      { data: '2026-12-08', valor: 100, ganho: 10 },
      { data: '2026-12-07', valor: 90, ganho: 1 }
    ])
    expect(b.map(x => x.rotulo)).toEqual(['dez/2026', 'jan/2027'])
    expect(b[0]).toMatchObject({ mes: 'dezembro de 2026', valor: 100, ganho: 10, ganhoReal: 10 })
    expect(b[1]).toMatchObject({ ganho: 0, ganhoReal: -5 })
  })

  it('o último dia de cada mês', () => {
    const pts = Array.from({ length: 40 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 10, 1 + i))
      return { data: d.toISOString().slice(0, 10), valor: i, ganho: 0 }
    })
    const b = barrasEvolucao(pts)
    expect(b.map(x => x.rotulo)).toEqual(['nov/2026', 'dez/2026'])
    expect(b[0]!.valor).toBe(29)
  })
})

describe('movimentações', () => {
  const base = {
    ativos: [
      { classe: 'renda-fixa' as const, nome: 'Caixinha', valorAtual: 1000, investido: 900 },
      { classe: 'acoes' as const, nome: 'Itaú', ticker: 'ITUB4', quantidade: 10, precoMedio: 30 }
    ]
  }

  it('compra soma ao custo, refaz o preço médio e tira da conta', () => {
    const r = aplicarMovimentacoes({ ...base, movimentacoes: [{ data: '2026-12-08', tipo: 'compra', ativo: 'itub4', quantidade: 10, total: 401.5, conta: 'Caixinha' }] })
    const itau = r.ativos.find(a => a.ticker === 'ITUB4')!
    expect(itau).toMatchObject({ quantidade: 20, investido: 701.5 })
    expect(itau.precoMedio).toBeCloseTo(35.075, 6)
    expect(r.ativos.find(a => a.nome === 'Caixinha')).toMatchObject({ valorAtual: 598.5, investido: 498.5 })
    expect(r.movimentacoes[0]!.preco).toBeCloseTo(40.15, 6)
  })

  it('venda tira pelo preço médio e mostra o resultado', () => {
    const r = aplicarMovimentacoes({ ...base, movimentacoes: [{ data: '2026-12-08', tipo: 'venda', ativo: 'ITUB4', quantidade: 5, total: 200, conta: 'Caixinha' }] })
    expect(r.ativos.find(a => a.ticker === 'ITUB4')).toMatchObject({ quantidade: 5, investido: 150 })
    expect(r.movimentacoes[0]!.resultado).toBe(50)
    expect(r.ativos.find(a => a.nome === 'Caixinha')!.valorAtual).toBe(1200)
  })

  it('compra de ativo novo precisa da classe; vender tudo tira da carteira', () => {
    const r = aplicarMovimentacoes({ ...base, movimentacoes: [
      { data: '2026-12-08', tipo: 'compra', ativo: 'XPLG11', classe: 'fii', quantidade: 2, total: 180 },
      { data: '2026-12-09', tipo: 'venda', ativo: 'ITUB4', quantidade: 10, total: 400 }
    ] })
    expect(r.ativos.find(a => a.ticker === 'XPLG11')).toMatchObject({ classe: 'fii', quantidade: 2, investido: 180 })
    expect(r.ativos.find(a => a.ticker === 'ITUB4')).toBeUndefined()
    expect(r.movimentacoes.map(m => m.data)).toEqual(['2026-12-09', '2026-12-08'])
    expect(aplicarMovimentacoes({ ...base, movimentacoes: [{ data: '2026-12-08', tipo: 'compra', ativo: 'ZZZZ3', total: 1 }] }).erros).toHaveLength(1)
  })
})
