import type { BacktestParams } from '#shared/types'
import { runBacktest } from '#shared/backtest'
import { brlCurto, msg, msgDeErro, num, pct, type Valor } from '#shared/msg'
import { erroApi } from '../../utils/erro'
import { getDataset } from '../../utils/history'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

function validate(body: Partial<BacktestParams>): BacktestParams {
  const n = (v: unknown, min: number, max: number, campo: string, f: (v: number) => Valor = v => num(v, 0)) => {
    const x = Number(v)
    if (!Number.isFinite(x) || x < min || x > max) {
      throw erroApi(400, msg('erros.backteste.entre', { campo: msg(`backteste.campos.${campo}`), min: f(min), max: f(max) }))
    }
    return x
  }
  if (!MONTH.test(String(body.start)) || !MONTH.test(String(body.end))) {
    throw erroApi(400, msg('erros.backteste.mes'))
  }
  if (String(body.start) >= String(body.end)) {
    throw erroApi(400, msg('erros.backteste.ordem'))
  }
  return {
    start: String(body.start),
    end: String(body.end),
    capital: n(body.capital, 1_000, 1e9, 'capital', brlCurto),
    positionSize: n(body.positionSize, 100, 1e9, 'valorPorAcao', brlCurto),
    target: n(body.target, 0.01, 5, 'meta', v => pct(v)),
    minScore: n(body.minScore, 0, 6, 'criterios'),
    excludeRetail: Boolean(body.excludeRetail),
    cashYieldsCdi: Boolean(body.cashYieldsCdi),
    market: body.market === 'b3' ? 'b3' : 'ibov',
    sellRule: body.sellRule === 'graham' ? 'graham' : 'meta'
  }
}

export default defineEventHandler(async (event) => {
  const params = validate(await readBody<Partial<BacktestParams>>(event))
  const dataset = getDataset()
  if (!dataset) {
    throw erroApi(409, msg('historico.naoBaixado'))
  }
  try {
    const result = runBacktest(dataset.tickers, dataset.market, params)
    // Só a estratégia da meta leva a lista completa de operações (as outras têm centenas de ajustes)
    for (const s of result.strategies) if (s.key !== 'target') s.trades = []
    return result
  } catch (e) {
    throw erroApi(422, msgDeErro(e))
  }
})
