/** Números, dinheiro e datas em cada idioma. O dinheiro é sempre em reais, e a hora, a de Brasília. */

export const IDIOMAS = ['pt-BR', 'en-US'] as const
export type Idioma = (typeof IDIOMAS)[number]

const VAZIO = '—'
const FUSO = 'America/Sao_Paulo'

const SUFIXOS: Record<Idioma, { bi: string, mi: string, mil: string }> = {
  'pt-BR': { bi: ' bi', mi: ' mi', mil: ' mil' },
  'en-US': { bi: 'B', mi: 'M', mil: 'K' }
}

// Tabela própria: o Intl abrevia com ponto em português ("jan."), e aqui não cabe
const MESES: Record<Idioma, string[]> = {
  'pt-BR': ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
  'en-US': ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
}

type Num = number | null | undefined
const ok = (v: Num): v is number => v != null && Number.isFinite(v)

function criar(idioma: Idioma) {
  const cache = new Map<number, Intl.NumberFormat>()
  const nf = (d: number) => {
    let f = cache.get(d)
    if (!f) cache.set(d, f = new Intl.NumberFormat(idioma, { minimumFractionDigits: d, maximumFractionDigits: d }))
    return f
  }
  const hora = new Intl.DateTimeFormat(idioma, { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })
  const data = new Intl.DateTimeFormat(idioma, { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric' })
  // Datas puras (AAAA-MM-DD) não devem mudar de dia por causa do fuso
  const dataPura = new Intl.DateTimeFormat(idioma, { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' })
  const mesLongo = new Intl.DateTimeFormat(idioma, { timeZone: 'UTC', month: 'long', year: 'numeric' })
  const mesDe = (iso: string) => MESES[idioma][Number(iso.slice(5, 7)) - 1]!

  const fmtNum = (v: Num, d = 2): string => (ok(v) ? nf(d).format(v) : VAZIO)

  /** 459 mil, 1,2 mi, 96,6 bi (em inglês: 459K, 1.2M, 96.6B) */
  const fmtCurto = (v: Num): string => {
    if (!ok(v)) return VAZIO
    const a = Math.abs(v)
    const s = SUFIXOS[idioma]
    if (a >= 1e9) return nf(1).format(v / 1e9) + s.bi
    if (a >= 1e6) return nf(1).format(v / 1e6) + s.mi
    if (a >= 1e3) return nf(0).format(v / 1e3) + s.mil
    return nf(0).format(v)
  }

  return {
    fmtNum,
    fmtCurto,
    fmtBRL: (v: Num, d = 2): string => (ok(v) ? `R$ ${nf(d).format(v)}` : VAZIO),
    fmtBRLCurto: (v: Num): string => (ok(v) ? `R$ ${fmtCurto(v)}` : VAZIO),
    fmtPct: (v: Num, d = 0, sinal = false): string => (ok(v) ? `${sinal && v > 0 ? '+' : ''}${nf(d).format(v * 100)}%` : VAZIO),
    fmtHora: (iso: string | null | undefined): string => (iso ? hora.format(new Date(iso)) : VAZIO),
    fmtData: (iso: string | null | undefined): string => {
      if (!iso) return VAZIO
      return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? dataPura.format(new Date(`${iso}T00:00:00Z`)) : data.format(new Date(iso))
    },
    /** jan/17 (Jan ’17): eixo de gráfico */
    fmtMesCurto: (iso: string): string => (idioma === 'pt-BR' ? `${mesDe(iso)}/${iso.slice(2, 4)}` : `${mesDe(iso)} ’${iso.slice(2, 4)}`),
    /** jan/2017 (Jan 2017) */
    fmtMes: (iso: string): string => (idioma === 'pt-BR' ? `${mesDe(iso)}/${iso.slice(0, 4)}` : `${mesDe(iso)} ${iso.slice(0, 4)}`),
    /** janeiro de 2017 (January 2017) */
    fmtMesLongo: (iso: string): string => mesLongo.format(new Date(`${iso.slice(0, 7)}-01T00:00:00Z`))
  }
}

export type Formato = ReturnType<typeof criar>

const formatos = new Map<Idioma, Formato>()
export function formato(idioma: Idioma): Formato {
  let f = formatos.get(idioma)
  if (!f) formatos.set(idioma, f = criar(idioma))
  return f
}
