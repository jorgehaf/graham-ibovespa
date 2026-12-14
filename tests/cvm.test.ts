import { describe, expect, it } from 'vitest'
import {
  assembleCompany, extractFinancials, extractListedCompanies, fixShareScale, kindFromTicker, marketCapOf, mergeUniverse, parseUnitComposition,
  preferConsolidated,
  type CvmFinancials
} from '../shared/cvm'

const DRE_HEAD = 'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC;DT_INI_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA'
const BP_HEAD = 'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA'
const CAP_HEAD = 'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;QT_ACAO_ORDIN_CAP_INTEGR;QT_ACAO_PREF_CAP_INTEGR;QT_ACAO_TOTAL_CAP_INTEGR;QT_ACAO_ORDIN_TESOURO;QT_ACAO_PREF_TESOURO;QT_ACAO_TOTAL_TESOURO'

const dre = (cnpj: string, refer: string, ordem: string, ini: string, fim: string, code: string, desc: string, v: number, versao = 1) =>
  `${cnpj};${refer};${versao};X;1;DRE;REAL;MIL;${ordem};${ini};${fim};${code};${desc};${v};S`
const bp = (cnpj: string, refer: string, code: string, desc: string, v: number) =>
  `${cnpj};${refer};1;X;1;BP;REAL;MIL;ÚLTIMO;${refer};${code};${desc};${v};S`

describe('extractFinancials', () => {
  it('lê lucro dos controladores, receita, patrimônio, liquidez e ações de uma indústria', () => {
    const f = extractFinancials({
      dre: [DRE_HEAD,
        dre('A', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '3.01', 'Receita de Venda de Bens e/ou Serviços', 40_000),
        dre('A', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '3.09', 'Resultado Líquido das Operações Continuadas', 7_000),
        dre('A', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '3.11', 'Lucro/Prejuízo Consolidado do Período', 7_000),
        dre('A', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '3.11.01', 'Atribuído a Sócios da Empresa Controladora', 6_500),
        dre('A', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '3.11.02', 'Atribuído a Sócios Não Controladores', 500),
        dre('A', '2025-12-31', 'PENÚLTIMO', '2024-01-01', '2024-12-31', '3.11', 'Lucro/Prejuízo Consolidado do Período', 1)
      ].join('\n'),
      bpa: [BP_HEAD, bp('A', '2025-12-31', '1.01', 'Ativo Circulante', 27_000)].join('\n'),
      bpp: [BP_HEAD,
        bp('A', '2025-12-31', '2.01', 'Passivo Circulante', 17_000),
        bp('A', '2025-12-31', '2.03', 'Patrimônio Líquido Consolidado', 18_500),
        bp('A', '2025-12-31', '2.03.09', 'Participação dos Acionistas Não Controladores', 1_100)
      ].join('\n'),
      capital: [CAP_HEAD, 'A;2025-12-31;1;X;1000;200;1200;10;0;10'].join('\n')
    }).get('A')!
    expect(f.end).toBe('2025-12-31')
    expect(f.revenue).toBe(40_000_000)
    expect(f.netIncome).toBe(6_500_000)
    expect(f.equity).toBe(17_400_000)
    expect(f.currentAssets).toBe(27_000_000)
    expect(f.currentLiabilities).toBe(17_000_000)
    expect(f.sharesOn).toBe(990)
    expect(f.sharesPn).toBe(200)
  })

  it('banco: patrimônio na conta 2.07 e sem circulante', () => {
    const f = extractFinancials({
      bpp: [BP_HEAD,
        bp('B', '2025-12-31', '2.02', 'Passivos Financeiros ao Custo Amortizado', 2_000_000),
        bp('B', '2025-12-31', '2.07', 'Patrimônio Líquido Consolidado', 193_000),
        bp('B', '2025-12-31', '2.07.01', 'Patrimônio Líquido Atribuído ao Controlador', 189_000),
        bp('B', '2025-12-31', '2.07.02', 'Patrimônio Líquido Atribuído aos Não Controladores', 4_000)
      ].join('\n')
    }).get('B')!
    expect(f.equity).toBe(189_000_000)
    expect(f.currentLiabilities).toBeNull()
  })

  it('usa o total quando a parte dos controladores veio zerada', () => {
    const f = extractFinancials({
      dre: [DRE_HEAD,
        dre('T', '2026-09-30', 'ÚLTIMO', '2026-01-01', '2026-09-30', '3.11', 'Lucro/Prejuízo Consolidado do Período', 1_281),
        dre('T', '2026-09-30', 'ÚLTIMO', '2026-01-01', '2026-09-30', '3.11.01', 'Atribuído a Sócios da Empresa Controladora', 0),
        dre('T', '2026-09-30', 'ÚLTIMO', '2026-01-01', '2026-09-30', '3.11.02', 'Atribuído a Sócios Não Controladores', 0)
      ].join('\n')
    }).get('T')!
    expect(f.netIncome).toBe(1_281_000)
  })

  it('ITR: fica o trimestre mais recente, o acumulado do ano e o mesmo período do ano anterior', () => {
    const lucro = 'Lucro/Prejuízo Consolidado do Período'
    const f = extractFinancials({
      dre: [DRE_HEAD,
        dre('C', '2026-06-30', 'ÚLTIMO', '2026-01-01', '2026-06-30', '3.11', lucro, 200),
        dre('C', '2026-09-30', 'ÚLTIMO', '2026-07-01', '2026-09-30', '3.11', lucro, 100),
        dre('C', '2026-09-30', 'ÚLTIMO', '2026-01-01', '2026-09-30', '3.11', lucro, 300),
        dre('C', '2026-09-30', 'PENÚLTIMO', '2025-07-01', '2025-09-30', '3.11', lucro, 90),
        dre('C', '2026-09-30', 'PENÚLTIMO', '2025-01-01', '2025-09-30', '3.11', lucro, 250)
      ].join('\n')
    }, true).get('C')!
    expect(f.end).toBe('2026-09-30')
    expect(f.netIncome).toBe(300_000)
    expect(f.netIncomePrevYtd).toBe(250_000)
  })

  it('dividendos e JCP pagos vêm do fluxo de caixa, sem o pago a não controladores', () => {
    const dfc = [DRE_HEAD,
      dre('E', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '6.02.11', 'Dividendos e juros sobre capital próprio recebidos', 8_000),
      dre('E', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '6.03.04', 'Dividendos ou juros sobre o capital próprio pagos aos acionistas controladores', -6_000),
      dre('E', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '6.03.05', 'Dividendos ou juros sobre o capital próprio pagos aos acionistas não controladores', -2_000),
      dre('E', '2025-12-31', 'PENÚLTIMO', '2024-01-01', '2024-12-31', '6.03.04', 'Dividendos ou juros sobre o capital próprio pagos aos acionistas controladores', -5_000)
    ].join('\n')
    const f = extractFinancials({ dfc: [dfc] }).get('E')!
    expect(f.dividendsPaid).toBe(6_000_000)
    expect(f.dividendsPaidPrev).toBe(5_000_000)
  })

  it('lucro dos controladores zerado no consolidado: vale o individual', () => {
    const lucro = (cnpj: string, desc: string, v: number) => dre(cnpj, '2016-12-31', 'ÚLTIMO', '2016-01-01', '2016-12-31', desc === 'total' ? '3.11' : desc === 'ctrl' ? '3.11.01' : '3.11.02',
      desc === 'total' ? 'Lucro/Prejuízo Consolidado do Período' : desc === 'ctrl' ? 'Atribuído a Sócios da Empresa Controladora' : 'Atribuído a Sócios Não Controladores', v)
    const con = extractFinancials({ dre: [DRE_HEAD, lucro('R', 'total', 625), lucro('R', 'ctrl', 0), lucro('R', 'min', 625)].join('\n') })
    const ind = extractFinancials({ dre: [DRE_HEAD, dre('R', '2016-12-31', 'ÚLTIMO', '2016-01-01', '2016-12-31', '3.11', 'Lucro/Prejuízo do Período', 625)].join('\n') })
    expect(con.get('R')!.netIncome).toBe(0)
    expect(preferConsolidated(con, ind).get('R')!.netIncome).toBe(625_000)
  })

  it('reapresentação: vale a versão mais nova do documento', () => {
    const lucro = 'Lucro/Prejuízo Consolidado do Período'
    const f = extractFinancials({
      dre: [DRE_HEAD,
        dre('D', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '3.11', lucro, 10, 1),
        dre('D', '2025-12-31', 'ÚLTIMO', '2025-01-01', '2025-12-31', '3.11', lucro, 12, 2)
      ].join('\n')
    }).get('D')!
    expect(f.netIncome).toBe(12_000)
  })
})

describe('extractListedCompanies', () => {
  it('pega ON, PN e units negociadas na bolsa de empresas ativas', () => {
    const geral = [
      'CNPJ_Companhia;Data_Referencia;Versao;ID_Documento;Nome_Empresarial;Codigo_CVM;Situacao_Registro_CVM;Setor_Atividade',
      '1;2026-01-01;1;1;TAESA;020257;Ativo;Energia Elétrica',
      '2;2026-01-01;1;2;CANCELADA SA;000001;Cancelado;Outros'
    ].join('\n')
    const valores = [
      'CNPJ_Companhia;Data_Referencia;Versao;ID_Documento;Nome_Empresarial;Valor_Mobiliario;Sigla_Classe_Acao_Preferencial;Classe_Acao_Preferencial;Codigo_Negociacao;Composicao_BDR_Unit;Mercado;Sigla_Entidade_Administradora;Entidade_Administradora;Data_Inicio_Negociacao;Data_Fim_Negociacao',
      '1;2026-01-01;1;1;TAESA;Ações Ordinárias;;;TAEE3;;Bolsa;B3;B3;2006-01-01;',
      '1;2026-01-01;1;1;TAESA;Ações Preferenciais;;;TAEE4;;Bolsa;B3;B3;2006-01-01;',
      '1;2026-01-01;1;1;TAESA;Units;;;TAEE11;1 ON / 2 PN;Bolsa;B3;B3;2006-01-01;',
      '1;2026-01-01;1;1;TAESA;Debêntures;;;TAEE17;;Balcão Organizado;B3;B3;2020-01-01;',
      '1;2026-01-01;1;1;TAESA;Ações Ordinárias;;;TAEE9;;Bolsa;B3;B3;2006-01-01;2010-01-01',
      '2;2026-01-01;1;2;CANCELADA SA;Ações Ordinárias;;;CANC3;;Bolsa;B3;B3;2006-01-01;'
    ].join('\n')
    const list = extractListedCompanies(geral, valores)
    expect(list).toHaveLength(1)
    expect(list[0]!.cvmCode).toBe('20257')
    expect(list[0]!.tickers).toEqual([
      { ticker: 'TAEE3', kind: 'ON', unit: undefined },
      { ticker: 'TAEE4', kind: 'PN', unit: undefined },
      { ticker: 'TAEE11', kind: 'UNIT', unit: { on: 1, pn: 2 } }
    ])
  })

  it('lê a composição da unit', () => {
    expect(parseUnitComposition('1 ON / 4 PN')).toEqual({ on: 1, pn: 4 })
    expect(parseUnitComposition('2 ON')).toEqual({ on: 2, pn: 0 })
    expect(parseUnitComposition('1 KLBN3 + 4 KLBN4')).toEqual({ on: 1, pn: 4 })
    expect(parseUnitComposition('')).toBeUndefined()
  })
})

describe('mergeUniverse', () => {
  // CNPJs fictícios, com dígitos verificadores inválidos
  it('completa os códigos pela lista da B3 e mantém o CNPJ no formato da CVM', () => {
    const cvm = [{
      cnpj: '11.111.111/0001-11', cvmCode: '12653', name: 'KLABIN S.A.', cvmSector: 'Papel e Celulose',
      tickers: [{ ticker: 'KLBN11', kind: 'UNIT' as const, unit: { on: 1, pn: 4 } }]
    }]
    const b3 = [
      { issuer: 'KLBN', cvmCode: '12653', cnpj: '11111111000111', name: 'KLABIN S.A.' },
      { issuer: 'CSNA', cvmCode: '4030', cnpj: '22222222000122', name: 'CIA SIDERURGICA NACIONAL' }
    ]
    const [klabin, csn] = mergeUniverse(cvm, b3)
    expect(klabin!.tickers.map(t => t.ticker)).toEqual(['KLBN11', 'KLBN3', 'KLBN4', 'KLBN5', 'KLBN6'])
    expect(klabin!.tickers[0]!.unit).toEqual({ on: 1, pn: 4 })
    expect(csn!.cnpj).toBe('22.222.222/0001-22')
    expect(csn!.tickers.map(t => `${t.ticker}:${t.kind}`)).toEqual(['CSNA3:ON', 'CSNA4:PN', 'CSNA5:PN', 'CSNA6:PN', 'CSNA11:UNIT'])
  })

  it('CNPJ da B3 sem zeros à esquerda casa com o da CVM', () => {
    const cvm = [{ cnpj: '03.333.333/0001-33', cvmCode: '20257', name: 'TAESA', cvmSector: '', tickers: [] }]
    const [c] = mergeUniverse(cvm, [{ issuer: 'TAEE', cvmCode: '20257', cnpj: '3333333000133', name: 'TAESA' }])
    expect(c!.cnpj).toBe('03.333.333/0001-33')
    expect(c!.cvmSector).toBe('')
    expect(kindFromTicker('TAEE11')).toBe('UNIT')
  })
})

describe('marketCapOf', () => {
  const tickers = [
    { ticker: 'X3', kind: 'ON' as const },
    { ticker: 'X4', kind: 'PN' as const },
    { ticker: 'X11', kind: 'UNIT' as const, unit: { on: 1, pn: 2 } }
  ]
  it('soma as classes pelo preço de cada uma', () => {
    const prices: Record<string, number> = { X3: 10, X4: 12 }
    expect(marketCapOf(tickers, t => prices[t] ?? null, 100, 50)).toBe(1600)
  })
  it('classe sem cotação usa a unit dividida pelo número de ações dela', () => {
    const prices: Record<string, number> = { X11: 30 }
    expect(marketCapOf(tickers, t => prices[t] ?? null, 100, 50)).toBe(1500)
  })
  it('sem número de ações não há valor de mercado', () => {
    expect(marketCapOf(tickers, () => 10, null, null)).toBeNull()
  })
})

describe('fixShareScale', () => {
  it('multiplica por mil quando as ações vieram em milhares', () => {
    expect(fixShareScale(1e7, 7.6e9)).toEqual({ marketCap: 1e10, scaled: true })
  })
  it('não mexe em P/VP normal', () => {
    expect(fixShareScale(5e9, 7.6e9)).toEqual({ marketCap: 5e9, scaled: false })
  })
})

describe('assembleCompany', () => {
  const fin = (end: string, netIncome: number, extra: Partial<CvmFinancials> = {}): CvmFinancials => ({
    end, netIncome, netIncomePrevYtd: null, revenue: null, equity: 100, currentAssets: null,
    currentLiabilities: null, sharesOn: 10, sharesPn: 0, dividendsPaid: null, dividendsPaidPrev: null, ...extra
  })
  it('lucro de 12 meses = ano fechado + acumulado do ano − mesmo período do ano anterior', () => {
    const c = assembleCompany(
      [fin('2024-12-31', 80), fin('2025-12-31', 100)],
      [fin('2026-09-30', 90, { netIncomePrevYtd: 70, equity: 120 })]
    )!
    expect(c.annualNetIncome).toEqual({ 2024: 80, 2025: 100 })
    expect(c.ttmNetIncome).toBe(120)
    expect(c.equity).toBe(120)
    expect(c.latestEnd).toBe('2026-09-30')
  })
  it('dividendo pago irrisório perto do patrimônio não conta', () => {
    const c = assembleCompany([
      fin('2016-12-31', 10, { equity: 10_000, dividendsPaid: 1, dividendsPaidPrev: 300 }),
      fin('2017-12-31', 10, { equity: 10_000, dividendsPaid: 250 })
    ], [])!
    expect(c.dividendsPaidByYear).toEqual({ 2015: 300, 2017: 250 })
  })

  it('sem ITR mais novo, vale o último ano fechado', () => {
    const c = assembleCompany([fin('2025-12-31', 100)], [fin('2025-09-30', 60, { netIncomePrevYtd: 50 })])!
    expect(c.ttmNetIncome).toBe(100)
    expect(c.latestEnd).toBe('2025-12-31')
  })
})
