import type { MarketPhase } from './types'

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
})

/**
 * Pregão regular da B3: segunda a sexta, das 10h às 18h30 (horário de Brasília),
 * com folga para o leilão de fechamento. Feriados não são considerados.
 */
export function marketPhase(date = new Date()): MarketPhase {
  const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]))
  if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return 'closed'
  const minutes = Number(parts.hour) % 24 * 60 + Number(parts.minute)
  return minutes >= 10 * 60 && minutes <= 18 * 60 + 30 ? 'open' : 'closed'
}

/** Ano corrente em Brasília. */
export function currentYearBR(date = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(date))
}
