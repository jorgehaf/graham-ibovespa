/**
 * Binance (API pública, sem chave): preço de cripto direto em reais, 24 horas por dia.
 * Fica guardado por 30 segundos para não pedir de novo a cada visita.
 */
import { fetchJson } from '../http'
import { cached } from '../cache'

/** Ex.: ['BTC'] → { BTC: 267287 }. Moeda sem par em reais fica de fora. */
export async function getBinanceBrl(coins: string[]): Promise<Record<string, number>> {
  const list = [...new Set(coins.map(c => c.toUpperCase()))].sort()
  if (!list.length) return {}
  return cached(`binance:brl:${list.join(',')}`, 30_000, async () => {
    const out: Record<string, number> = {}
    for (const c of list) {
      try {
        const r = await fetchJson<{ symbol: string, price: string }>(
          `https://api.binance.com/api/v3/ticker/price?symbol=${c}BRL`, { gapMs: 100, retries: 1, timeoutMs: 8000 }
        )
        const p = Number.parseFloat(r.price)
        if (p > 0) out[c] = p
      } catch {
        // Sem par em reais ou fora do ar: a carteira tenta o Yahoo
      }
    }
    return out
  })
}
