import { describe, expect, it } from 'vitest'
import {
  alignCloses, asOf, brDate, brNumber, forwardFill, ibovespaLike, isStockIsin, liquidUniverse, marketCapAt, mergeQuoteFiles, parseCotahistLine,
  pointInTime, QuoteCollector, stockEventMultiplier, totalReturn, withCapitalHistory, type ClassQuotes, type Filing
} from '../shared/history'
import { extractFinancials, extractTickerOwners, ownerAt, parseFreCapital, parseReceived } from '../shared/cvm'

const LINE = '012020010202AALR3       010ALLIAR      ON      NM   R$  000000000182900000000019000000000001828000000000186800000000019000000000001899000000000190102443000000000000585800000000001094619600000000000000009999123100000010000000000000BRAALRACNOR6101'

describe('parseCotahistLine', () => {
  it('lê data, código, fechamento, volume e ISIN', () => {
    expect(parseCotahistLine(LINE)).toEqual({ date: 20200102, ticker: 'AALR3', isin: 'BRAALRACNOR6', close: 19, volume: 10_946_196 })
  })

  it('divide pelo fator de cotação (preço por lote de mil)', () => {
    const l = LINE.slice(0, 210) + '0001000' + LINE.slice(217)
    expect(parseCotahistLine(l)!.close).toBeCloseTo(0.019, 9)
  })

  it('ignora BDR, fundo, fracionário e o cabeçalho', () => {
    expect(parseCotahistLine(LINE.replace('AALR3       ', 'AAPL34      '))).toBeNull()
    expect(parseCotahistLine(LINE.slice(0, 10) + '96' + LINE.slice(12))).toBeNull()
    expect(parseCotahistLine(LINE.slice(0, 24) + '020' + LINE.slice(27))).toBeNull()
    expect(parseCotahistLine('00COTAHIST.2020BOVESPA 20201230'.padEnd(245))).toBeNull()
  })
})

const series = (rows: [string, string, number, number, number][]) => {
  const c = new QuoteCollector()
  for (const [isin, ticker, date, close, volume] of rows) c.add({ isin, ticker, date, close, volume })
  return c.result()
}

describe('cotações por ISIN', () => {
  it('guarda a troca de código do mesmo papel e junta os anos em ordem', () => {
    const a = series([['BRVVARACNOR1', 'VVAR3', 20191230, 9, 1]])
    const b = series([['BRVVARACNOR1', 'VIIA3', 20200102, 10, 1], ['BRVVARACNOR1', 'VIIA3', 20200103, 11, 1]])
    const m = mergeQuoteFiles([b, a])
    expect(m.days).toEqual([20191230, 20200102, 20200103])
    expect(m.series.BRVVARACNOR1!.names).toEqual([['VVAR3', 20191230], ['VIIA3', 20200102]])
    expect(alignCloses([20191230, 20191231, 20200102], m.series.BRVVARACNOR1!)).toEqual([9, null, 10])
  })
})

describe('liquidUniverse', () => {
  it('fica com a classe mais negociada de cada empresa, nos 12 meses anteriores', () => {
    const f = series([
      ['BRPETRACNOR9', 'PETR3', 20201201, 30, 100],
      ['BRPETRACNPR6', 'PETR4', 20201201, 29, 300],
      ['BRWEGEACNOR0', 'WEGE3', 20201201, 80, 200],
      ['BRXXXXACNOR0', 'XXXX3', 20200601, 1, 9999] // parou de negociar antes de dezembro
    ])
    const u = liquidUniverse(f, [202101], 2)
    expect(u.get(202101)).toEqual(['BRPETRACNPR6', 'BRWEGEACNOR0'])
    expect(liquidUniverse(f, [202101], 1).get(202101)).toEqual(['BRPETRACNPR6'])
  })
})

describe('isStockIsin', () => {
  it('aceita ações e units, recusa ETF', () => {
    expect(isStockIsin('BRPETRACNPR6')).toBe(true)
    expect(isStockIsin('BRTAEECDAM10')).toBe(true)
    expect(isStockIsin('BRBOVACTF003')).toBe(false)
  })

  it('ETF fica fora do universo mesmo sendo o mais negociado', () => {
    const f = series([['BRBOVACTF003', 'BOVA11', 20201201, 100, 9e9], ['BRWEGEACNOR0', 'WEGE3', 20201201, 80, 200]])
    expect(liquidUniverse(f, [202101], 2).get(202101)).toEqual(['BRWEGEACNOR0'])
  })
})

describe('ibovespaLike', () => {
  // Pregões de todos os dias úteis de 2020, para medir a presença
  const days: number[] = []
  for (let m = 1; m <= 12; m++) for (let d = 1; d <= 20; d++) days.push(20200000 + m * 100 + d)
  const rows: [string, string, number, number, number][] = []
  for (const d of days) {
    rows.push(['BRBIGGACNOR0', 'BIGG3', d, 10, 900]) // 90% do volume
    rows.push(['BRMIDDACNOR0', 'MIDD3', d, 10, 90])
    rows.push(['BRSMALACNOR0', 'SMAL3', d, 10, 10])
    rows.push(['BRPENYACNOR0', 'PENY3', d, 0.5, 1000]) // penny stock
  }
  rows.push(['BRRAREACNOR0', 'RARE3', 20201201, 10, 1e6]) // muito volume em um dia só
  const f = series(rows)

  it('na troca de janeiro, entram as mais negociadas até 85%, com presença e preço mínimo', () => {
    const m = ibovespaLike(f, [202101, 202104])
    expect([...m.get(202101)!]).toEqual(['BIGG'])
    // Vale até a próxima troca (maio)
    expect(m.get(202104)).toBe(m.get(202101))
  })
})

describe('donos dos códigos (FCA)', () => {
  // CNPJs fictícios, com dígitos verificadores inválidos
  const geral = (cnpj: string, cvm: string, nome: string) =>
    ['CNPJ_Companhia;Codigo_CVM;Nome_Empresarial;Setor_Atividade', `${cnpj};${cvm};${nome};Comércio (Atacado e Varejo)`].join('\n')
  const valores = (cnpj: string, ticker: string) =>
    ['CNPJ_Companhia;Valor_Mobiliario;Codigo_Negociacao;Mercado;Composicao_BDR_Unit', `${cnpj};Ações Ordinárias;${ticker};Bolsa;`].join('\n')

  it('lê CNPJ, código CVM e setor de cada código de negociação', () => {
    const o = extractTickerOwners(geral('04.444.444/0001-44', '000123', 'VELHA SA'), valores('04.444.444/0001-44', 'RUMO3'), 2018)
    expect(o).toEqual([{ ticker: 'RUMO3', year: 2018, cnpj: '04444444000144', cvmCode: '123', name: 'VELHA SA', cvmSector: 'Comércio (Atacado e Varejo)', unit: undefined }])
  })

  it('o código passa para outra empresa: vale o FCA do ano do pregão', () => {
    const a = extractTickerOwners(geral('1', '1', 'A'), valores('1', 'RUMO3'), 2018)
    const b = extractTickerOwners(geral('2', '2', 'B'), valores('2', 'RUMO3'), 2022)
    expect(ownerAt([...a, ...b], 20190105)!.cvmCode).toBe('1')
    expect(ownerAt([...a, ...b], 20230105)!.cvmCode).toBe('2')
    expect(ownerAt(undefined, 20230105)).toBeNull()
  })
})

describe('eventos da B3', () => {
  it('desdobramento e bonificação vêm em %, grupamento como multiplicador', () => {
    expect(stockEventMultiplier('DESDOBRAMENTO', 100)).toBe(2)
    expect(stockEventMultiplier('BONIFICACAO', 30)).toBeCloseTo(1.3)
    expect(stockEventMultiplier('GRUPAMENTO', 0.1)).toBe(0.1)
    expect(stockEventMultiplier('CIS RED CAP', 100)).toBeNull()
  })

  it('lê datas e números no formato brasileiro', () => {
    expect(brDate('18/09/2026')).toBe(20260918)
    expect(brNumber('0,107212121')).toBeCloseTo(0.107212121, 9)
    expect(brNumber('1.234,5')).toBe(1234.5)
  })
})

describe('totalReturn', () => {
  const cal = [20200102, 20200103, 20200106, 20200107, 20200108]

  it('reinveste o provento no dia ex', () => {
    const { index } = totalReturn(cal, [10, 10, 9, 9, 9], [], [{ date: 20200103, value: 1 }])
    expect(index).toEqual([10, 10, 10, 10, 10])
  })

  it('aplica desdobramento confirmado pelo preço', () => {
    const { index, splits } = totalReturn(cal, [10, 10, 5, 5.5, null], [{ date: 20200103, mult: 2 }], [])
    expect(index.map(v => +v!.toFixed(6))).toEqual([10, 10, 10, 11, 11])
    expect(splits).toEqual([{ i: 2, mult: 2 }])
  })

  it('descarta desdobramento que o preço não confirma', () => {
    const { index, splits } = totalReturn(cal, [10, 10, 10.2, 10, 10], [{ date: 20200103, mult: 0.01 }], [])
    expect(index[2]).toBeCloseTo(10.2, 6)
    expect(splits).toEqual([])
  })

  it('acha desdobramento não listado quando a quantidade de ações confirma', () => {
    const shares = [{ ref: 20191231, total: 1e6 }, { ref: 20200331, total: 4e6 }]
    const r = totalReturn(cal, [8, 8, 2, 2, 2], [], [], shares)
    expect(r.index[4]).toBeCloseTo(8, 6)
    expect(r.splits).toEqual([{ i: 2, mult: 4 }])
    // Sem confirmação, a queda de 75% fica como queda
    expect(totalReturn(cal, [8, 8, 2, 2, 2], [], []).index[4]).toBeCloseTo(2, 6)
  })

  it('ignora eventos antes do primeiro pregão e repete o valor em dia sem negócio', () => {
    const { index } = totalReturn(cal, [null, 10, null, 11, 11], [], [{ date: 20200102, value: 5 }])
    expect(index).toEqual([null, 10, 10, 11, 11])
  })
})

const filing = (ref: number, avail: number, annual: boolean, ni: number, prev: number | null, equity: number): Filing => ({
  ref, avail, annual, netIncome: ni, netIncomePrevYtd: prev, revenue: ni * 10, equity, sharesOn: 100, sharesPn: 0
})

describe('pointInTime', () => {
  const f = [
    filing(20191231, 20200320, true, 100, null, 1000),
    filing(20200331, 20200514, false, 30, 20, 1010),
    filing(20200630, 20200813, false, 50, 45, 1020),
    filing(20190930, 20200901, false, 70, 60, 990) // reapresentação atrasada de um trimestre velho
  ]
  const p = pointInTime(f)

  it('lucro de 12 meses = ano fechado + acumulado − mesmo período do ano anterior', () => {
    expect(p.ttm).toEqual([
      { avail: 20200320, value: 100 },
      { avail: 20200514, value: 110 },
      { avail: 20200813, value: 105 }
    ])
  })

  it('só vale depois da entrega, e período velho não passa na frente', () => {
    expect(asOf(p.equity, 20200514)!.value).toBe(1000)
    expect(asOf(p.equity, 20200515)!.value).toBe(1010)
    expect(asOf(p.equity, 20201001)!.value).toBe(1020)
    expect(asOf(p.ttm, 20200301)).toBeNull()
  })

  it('usa o prazo da CVM quando falta a data de entrega', () => {
    const q = pointInTime([filing(20201231, 0, true, 1, null, 1)])
    expect(q.annual[0]!.avail).toBe(20210331)
  })
})

describe('marketCapAt', () => {
  const cal = [20200102, 20200103, 20200106]
  const cls = (kind: ClassQuotes['kind'], closes: (number | null)[], splits: ClassQuotes['splits'] = [], unit?: ClassQuotes['unit']): ClassQuotes =>
    ({ kind, unit, splits, ...forwardFill(closes) })
  const shares = [{ ref: 20191231, avail: 20200101, on: 100, pn: 200 }]

  it('soma ON × preço da ON e PN × preço da PN', () => {
    expect(marketCapAt(0, cal, [cls('ON', [10, 10, 10]), cls('PN', [8, 8, 8])], shares)).toBe(100 * 10 + 200 * 8)
  })

  it('corrige a quantidade de ações por desdobramento depois do balanço', () => {
    const on = cls('ON', [10, 5, 5], [{ i: 1, mult: 2 }])
    const pn = cls('PN', [8, 4, 4], [{ i: 1, mult: 2 }])
    expect(marketCapAt(2, cal, [on, pn], shares)).toBe(100 * 10 + 200 * 8)
  })

  it('usa a unit quando a classe não negocia', () => {
    expect(marketCapAt(0, cal, [cls('UNIT', [30, 30, 30], [], { on: 1, pn: 2 })], shares)).toBe(300 * 10)
  })

  it('sem balanço público, sem valor de mercado', () => {
    expect(marketCapAt(0, cal, [cls('ON', [10, 10, 10])], [{ ref: 20191231, avail: 20200102, on: 1, pn: 0 }])).toBeNull()
  })
})

describe('quantidade de ações antes de 2020 (FRE)', () => {
  // CNPJs fictícios, com dígitos verificadores inválidos
  it('fica com o capital integralizado da versão mais recente de cada aprovação', () => {
    const text = [
      'CNPJ_Companhia;Data_Referencia;Versao;ID_Documento;Nome_Companhia;ID_Capital_Social;Tipo_Capital;Data_Autorizacao_Aprovacao;Valor_Capital;Prazo_Integralizacao;Quantidade_Acoes_Ordinarias;Quantidade_Acoes_Preferenciais;Quantidade_Total_Acoes',
      '04.444.444/0001-44;2017-01-01;1;1;X;1;Capital Integralizado;2017-04-27;1;;100;50;150',
      '04.444.444/0001-44;2017-01-01;2;2;X;2;Capital Integralizado;2017-04-27;1;;110;50;160',
      '04.444.444/0001-44;2017-01-01;2;2;X;3;Capital Autorizado;2017-04-27;1;;999;0;999',
      '04.444.444/0001-44;2017-01-01;2;2;X;4;Capital Emitido;2016-03-01;1;;90;50;140'
    ].join('\n')
    expect(parseFreCapital(text)).toEqual({ '04444444000144': [{ ref: 20160301, on: 90, pn: 50 }, { ref: 20170427, on: 110, pn: 50 }] })
  })

  it('completa só antes do primeiro balanço com ações, e espera o dia ex do desdobramento', () => {
    const pit = [{ ref: 20200331, avail: 20200515, on: 400, pn: 0 }]
    const cap = [{ ref: 20170427, on: 100, pn: 0 }, { ref: 20190301, on: 200, pn: 0 }, { ref: 20200601, on: 999, pn: 0 }]
    const r = withCapitalHistory(pit, cap, [20190320])
    expect(r).toEqual([
      { ref: 20170427, avail: 20170427, on: 100, pn: 0 },
      { ref: 20190320, avail: 20190320, on: 200, pn: 0 },
      { ref: 20200331, avail: 20200515, on: 400, pn: 0 }
    ])
  })
})

describe('CVM por período', () => {
  const HEAD = 'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC;DT_INI_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA'
  const row = (refer: string, versao: number, v: number) =>
    `A;${refer};${versao};X;1;DRE;REAL;MIL;ÚLTIMO;${refer.slice(0, 4)}-01-01;${refer};3.11;Lucro/Prejuízo do Período;${v};S`

  it('guarda cada trimestre, na versão mais recente', () => {
    const dre = [HEAD, row('2020-03-31', 1, 10), row('2020-06-30', 1, 20), row('2020-06-30', 2, 25)].join('\n')
    const f = extractFinancials({ dre }, false, true)
    expect(f.get('A|2020-03-31')!.netIncome).toBe(10_000)
    expect(f.get('A|2020-06-30')!.netIncome).toBe(25_000)
    expect(extractFinancials({ dre }).get('A')!.netIncome).toBe(25_000)
  })

  it('a data de entrega é a da primeira versão', () => {
    const index = [
      'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;CATEG_DOC;ID_DOC;DT_RECEB;LINK_DOC',
      'A;2020-06-30;2;X;1;ITR;2;2020-10-01;x',
      'A;2020-06-30;1;X;1;ITR;1;2020-08-10;x'
    ].join('\n')
    expect(parseReceived(index).get('A|2020-06-30')).toBe('2020-08-10')
  })
})
