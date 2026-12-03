import type { BacktestResult, ScreenerSnapshot } from '#shared/types'
import screener from '../demo/screener.json'
import backtest from '../demo/backtest.json'

/** Retrato fixo de 30/11/2026, para o modo demonstração e para o site estático. */
export function demoSnapshot(): ScreenerSnapshot {
  return screener as unknown as ScreenerSnapshot
}

export function demoBacktest(): BacktestResult {
  return backtest as unknown as BacktestResult
}
