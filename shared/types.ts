import type { Msg } from './msg'

/** Resultado de um critério de Graham. */
export type Verdict = 'pass' | 'caveat' | 'fail'

export type CriterionId = 1 | 2 | 3 | 4 | 5 | 6 | 7

export interface Criterion {
  id: CriterionId
  verdict: Verdict
  /** O número que decidiu o critério, ex.: "Liquidez corrente 1,67" */
  detail: Msg
  /** O dado que decide o critério (histórico de lucros ou proventos) ainda está chegando */
  pending?: boolean
}

/** 'cara' = superestimada: preço acima do preço justo de Graham (P/L × P/VP acima de 22,5) */
export type Outcome = 'aprovada' | 'quase' | 'reprovada' | 'cara'

/** Setores que pedem atenção: cíclicos, de commodity ou que dependem de crédito ao consumidor */
export type Attention = 'aviacao' | 'varejo' | 'construcao' | 'turismo' | 'frigorifico' | 'commodity'

/** Uma linha da triagem: uma ação do Ibovespa avaliada pelos 7 critérios. */
export interface ScreenerRow {
  ticker: string
  name: string
  sector: string
  subsector: string
  segment: string
  /** Peso no Ibovespa, em % */
  weight: number | null
  price: number | null
  pl: number | null
  pvp: number | null
  /** P/L × P/VP (Graham aceita até 22,5) */
  plTimesPvp: number | null
  lpa: number | null
  vpa: number | null
  /** √(22,5 × LPA × VPA) */
  fairPrice: number | null
  /** preço justo ÷ preço − 1 */
  upside: number | null
  marketCap: number | null
  currentRatio: number | null
  isFinancial: boolean
  isRetailOrAirline: boolean
  criteria: Criterion[]
  failures: number
  outcome: Outcome
  /** false enquanto o histórico (lucros e dividendos) ainda não foi baixado */
  complete: boolean
  /** Setor que você prefere evitar (aviação, varejo, construção civil, turismo e lazer, frigorífico, commodity) */
  attention: Attention | null
}

export interface ScreenerSnapshot {
  /** ISO da última atualização de preços */
  updatedAt: string
  /** ISO de quando os históricos (lucros, dividendos) foram baixados */
  fundamentalsAt: string | null
  rows: ScreenerRow[]
  /** Erros de fonte de dados, para mostrar na tela */
  warnings: Msg[]
  demo: boolean
}

export type MarketPhase = 'open' | 'closed'

export interface LiveStatus {
  phase: MarketPhase
  /** O que o servidor está fazendo agora */
  message: Msg
  loading: boolean
  progress: { done: number, total: number } | null
  nextRefreshAt: string | null
  error: Msg | null
}

/* ---------------------------------- Backteste ---------------------------------- */

export type StrategyKey = 'target'

export interface BacktestParams {
  /** Mês de início, AAAA-MM */
  start: string
  /** Mês final, AAAA-MM (inclusive) */
  end: string
  capital: number
  /** Valor investido em cada ação (regra da meta de venda) */
  positionSize: number
  /** Meta de venda, ex.: 0.10 = vende quando sobe 10% */
  target: number
  /** Mínimo de critérios (de 6 testáveis no passado) para comprar */
  minScore: number
  excludeRetail: boolean
  cashYieldsCdi: boolean
  /** Só ações do Ibovespa (carteira aproximada de cada época) ou as mais negociadas da B3 */
  market?: 'ibov' | 'b3'
  /**
   * 'meta': vende só quando bate a meta. 'graham': regra de Graham (1976), vende quando bate a meta
   * (50% a 100%) ou quando completa 2 anos na carteira, no lucro ou no prejuízo.
   */
  sellRule?: 'meta' | 'graham'
}

export interface CurvePoint {
  /** AAAA-MM-DD */
  date: string
  value: number
}

export interface Trade {
  date: string
  ticker: string
  side: 'compra' | 'venda'
  price: number
  value: number
  /** lucro/prejuízo da venda em R$ (antes do IR) */
  pnl: number | null
  pnlPct: number | null
  reason: 'ranking' | 'meta' | 'prazo' | 'deslistada'
}

export interface OpenPosition {
  ticker: string
  since: string
  value: number
  returnPct: number
}

export interface StrategyResult {
  key: StrategyKey
  label: Msg
  curve: CurvePoint[]
  finalValue: number
  totalReturn: number
  cagr: number
  maxDrawdown: number
  avgCashPct: number
  taxes: number
  fees: number
  buys: number
  sells: number
  avgHoldDays: number | null
  trades: Trade[]
  open: OpenPosition[]
  mostBought: { ticker: string, count: number }[]
}

export interface BenchmarkResult {
  key: 'ibov' | 'cdi' | 'poupanca'
  curve: CurvePoint[]
  finalValue: number
  totalReturn: number
  maxDrawdown: number
}

export interface BacktestResult {
  params: BacktestParams
  period: { start: string, end: string }
  strategies: StrategyResult[]
  benchmarks: BenchmarkResult[]
  /** Retratos antigos: avaliações que usaram preço ajustado no lugar do preço sem ajuste */
  valuationFallbacks?: number
  notes: Msg[]
  demo: boolean
}

export interface HistoryStatus {
  state: 'idle' | 'loading' | 'ready' | 'error'
  done: number
  total: number
  message: Msg
  loadedAt: string | null
  /** Empresas que ficaram de fora */
  errors: { ticker: string, error: Msg }[]
}
