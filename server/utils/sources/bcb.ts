/** Banco Central (SGS): CDI (série 12) e poupança (série 25). Dados abertos oficiais. */
import { fetchJson } from '../http'
import { cached, DAY } from '../cache'

const fmt = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`

async function sgs(series: number, from: Date, to: Date): Promise<{ data: string, valor: string }[]> {
  // A API limita consultas diárias a 10 anos: pedimos em blocos de 5
  const out: { data: string, valor: string }[] = []
  let start = new Date(from)
  while (start <= to) {
    const end = new Date(Math.min(to.getTime(), Date.UTC(start.getUTCFullYear() + 5, start.getUTCMonth(), start.getUTCDate()) - 86400000))
    const rows = await fetchJson<{ data: string, valor: string }[]>(
      `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${series}/dados?formato=json&dataInicial=${fmt(start)}&dataFinal=${fmt(end)}`,
      { gapMs: 300 }
    )
    out.push(...rows)
    start = new Date(end.getTime() + 86400000)
  }
  return out
}

/** AAAAMM → CDI acumulado no mês, em %. */
export async function getCdiMonthly(from: Date, to: Date): Promise<Record<number, number>> {
  return cached(`bcb:cdi:${from.toISOString().slice(0, 7)}`, DAY, async () => {
    const rows = await sgs(12, from, to)
    const factor: Record<number, number> = {}
    for (const r of rows) {
      const [, m, y] = r.data.split('/')
      const ym = Number(y) * 100 + Number(m)
      factor[ym] = (factor[ym] ?? 1) * (1 + Number.parseFloat(r.valor) / 100)
    }
    return Object.fromEntries(Object.entries(factor).map(([k, f]) => [k, (f - 1) * 100]))
  })
}

/** CDI de cada dia útil desde uma data: [AAAA-MM-DD, taxa do dia em %]. */
export async function getCdiDaily(from: Date, to: Date): Promise<[string, number][]> {
  return cached(`bcb:cdi-diario:${from.toISOString().slice(0, 10)}`, DAY / 4, async () => {
    const rows = await sgs(12, from, to)
    return rows.map((r) => {
      const [d, m, y] = r.data.split('/')
      return [`${y}-${m}-${d}`, Number.parseFloat(r.valor)] as [string, number]
    })
  })
}

/** AAAAMM → rendimento da poupança para depósitos com aniversário no dia 1, em %. */
export async function getPoupancaMonthly(from: Date, to: Date): Promise<Record<number, number>> {
  return cached(`bcb:poupanca:${from.toISOString().slice(0, 7)}`, DAY, async () => {
    const rows = await sgs(25, from, to)
    const out: Record<number, number> = {}
    for (const r of rows) {
      if (!r.data.startsWith('01/')) continue
      const [, m, y] = r.data.split('/')
      out[Number(y) * 100 + Number(m)] = Number.parseFloat(r.valor)
    }
    return out
  })
}
