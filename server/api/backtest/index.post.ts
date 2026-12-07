import type { BacktestParams } from '#shared/types'
import { runBacktest } from '#shared/backtest'
import { getDataset } from '../../utils/history'
import { hub } from '../../utils/hub'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

function validate(body: Partial<BacktestParams>): BacktestParams {
  const n = (v: unknown, min: number, max: number, name: string) => {
    const x = Number(v)
    if (!Number.isFinite(x) || x < min || x > max) {
      throw createError({ statusCode: 400, message: `${name} precisa estar entre ${min} e ${max}.` })
    }
    return x
  }
  if (!MONTH.test(String(body.start)) || !MONTH.test(String(body.end))) {
    throw createError({ statusCode: 400, message: 'Use meses no formato AAAA-MM.' })
  }
  if (String(body.start) >= String(body.end)) {
    throw createError({ statusCode: 400, message: 'O início precisa ser antes do fim.' })
  }
  return {
    start: String(body.start),
    end: String(body.end),
    capital: n(body.capital, 1_000, 1e9, 'Capital'),
    positionSize: n(body.positionSize, 100, 1e9, 'Valor por ação'),
    target: n(body.target, 0.01, 5, 'Meta de venda'),
    minScore: n(body.minScore, 0, 6, 'Critérios mínimos'),
    rebalanceCount: n(body.rebalanceCount, 1, 40, 'Ações na carteira sem meta'),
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
    throw createError({ statusCode: 409, message: 'O histórico de 10 anos ainda não foi baixado.', data: hub.history })
  }
  try {
    const result = runBacktest(dataset.tickers, dataset.market, params)
    // Só a estratégia da meta leva a lista completa de operações (as outras têm centenas de ajustes)
    for (const s of result.strategies) if (s.key !== 'target') s.trades = []
    return result
  } catch (e) {
    throw createError({ statusCode: 422, message: (e as Error).message })
  }
})
