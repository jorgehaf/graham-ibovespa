import { fetchJson } from '../http'
import { cached, HOUR } from '../cache'

export interface IbovMember {
  ticker: string
  name: string
  /** Participação no índice, em % */
  weight: number
}

/** Carteira do Ibovespa em 30/11/2026, usada se a B3 não responder. */
const FALLBACK: [string, number][] = [
  ['ALOS3', 0.56], ['ABEV3', 2.665], ['ASAI3', 0.603], ['AURE3', 0.17], ['AXIA3', 4.681], ['AZZA3', 0.087], ['B3SA3', 3.483],
  ['BBSE3', 0.933], ['BBDC3', 0.861], ['BBDC4', 3.323], ['BRAP4', 0.17], ['BBAS3', 1.948], ['BRAV3', 0.151], ['BPAC11', 2.919],
  ['CXSE3', 0.499], ['CEAB3', 0.074], ['CMIG4', 0.837], ['COGN3', 0.153], ['CSMG3', 0.967], ['CPLE3', 1.953], ['CSAN3', 0.356],
  ['CPFE3', 0.344], ['CMIN3', 0.332], ['CURY3', 0.193], ['CYRE3', 0.232], ['DIRR3', 0.137], ['EMBJ3', 2.941], ['ENGI11', 0.8],
  ['ENEV3', 2.283], ['EGIE3', 0.475], ['EQTL3', 1.943], ['FLRY3', 0.438], ['GGBR4', 1.306], ['GOAU4', 0.39], ['HAPV3', 0.08],
  ['HYPE3', 0.293], ['IGTI11', 0.222], ['ISAE4', 0.499], ['ITSA4', 3.416], ['ITUB4', 9.247], ['KLBN11', 0.537], ['RENT3', 1.372],
  ['LREN3', 0.411], ['MGLU3', 0.167], ['POMO4', 0.112], ['MBRF3', 0.546], ['BEEF3', 0.07], ['MOTV3', 0.723], ['MRVE3', 0.09],
  ['MULT3', 0.393], ['NATU3', 0.165], ['PETR3', 4.707], ['PETR4', 7.535], ['PSSA3', 0.316], ['PRIO3', 1.893], ['RADL3', 0.904],
  ['RDOR3', 1.652], ['RAIL3', 1.015], ['SBSP3', 4.279], ['SANB11', 0.4], ['CSNA3', 0.115], ['SMFT3', 0.474], ['SUZB3', 1.282],
  ['TAEE11', 0.366], ['VIVT3', 1.003], ['TEND3', 0.09], ['TIMS3', 0.691], ['TOTS3', 0.783], ['UGPA3', 1.406], ['USIM5', 0.104],
  ['VALE3', 8.549], ['VAMO3', 0.071], ['VBBR3', 1.654], ['VIVA3', 0.089], ['WEGE3', 2.953], ['YDUQ3', 0.119]
]

interface B3Portfolio {
  results: { cod: string, asset: string, part: string }[]
}

export async function getIbovespaMembers(): Promise<{ members: IbovMember[], fromFallback: boolean }> {
  try {
    const members = await cached('b3:ibov', 12 * HOUR, async () => {
      const params = { language: 'pt-br', pageNumber: 1, pageSize: 150, index: 'IBOV', segment: '1' }
      const b64 = btoa(JSON.stringify(params))
      const j = await fetchJson<B3Portfolio>(
        `https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/${b64}`,
        { gapMs: 500 }
      )
      if (!j.results?.length) throw new Error('B3 devolveu a carteira vazia')
      return j.results.map(r => ({
        ticker: r.cod.trim(),
        name: (r.asset ?? '').trim(),
        weight: Number.parseFloat(String(r.part).replace(',', '.')) || 0
      }))
    })
    return { members, fromFallback: false }
  } catch {
    return { members: FALLBACK.map(([ticker, weight]) => ({ ticker, name: ticker, weight })), fromFallback: true }
  }
}
