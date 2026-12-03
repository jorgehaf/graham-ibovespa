const cache = new Map<string, Intl.NumberFormat>()
function nf(min: number, max = min): Intl.NumberFormat {
  const key = `${min}-${max}`
  let f = cache.get(key)
  if (!f) {
    f = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max })
    cache.set(key, f)
  }
  return f
}

const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v)

export function fmtNum(v: number | null | undefined, digits = 2): string {
  return ok(v) ? nf(digits).format(v) : '—'
}

export function fmtBRL(v: number | null | undefined, digits = 2): string {
  return ok(v) ? `R$ ${nf(digits).format(v)}` : '—'
}

export function fmtPct(v: number | null | undefined, digits = 0, sign = false): string {
  if (!ok(v)) return '—'
  const s = nf(digits).format(v * 100)
  return `${sign && v > 0 ? '+' : ''}${s}%`
}

/** R$ 459 mil, R$ 1,2 mi, R$ 96,6 bi */
export function fmtMoneyShort(v: number | null | undefined): string {
  if (!ok(v)) return '—'
  const a = Math.abs(v)
  if (a >= 1e9) return `R$ ${nf(1).format(v / 1e9)} bi`
  if (a >= 1e6) return `R$ ${nf(1).format(v / 1e6)} mi`
  if (a >= 1e3) return `R$ ${nf(0).format(v / 1e3)} mil`
  return `R$ ${nf(0).format(v)}`
}

const timeFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
const dateFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })

export function fmtTime(iso: string | null | undefined): string {
  return iso ? timeFmt.format(new Date(iso)) : '—'
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  // Datas puras (AAAA-MM-DD) não devem mudar de dia por causa do fuso
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-')
    return `${d}/${m}/${y}`
  }
  return dateFmt.format(new Date(iso))
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** "2017-01-02" → "jan/17" */
export function fmtMonth(iso: string): string {
  const [y, m] = iso.split('-')
  return `${MONTHS[Number(m) - 1]}/${y!.slice(2)}`
}

export function monthLabelLong(month: string): string {
  const [y, m] = month.split('-')
  return `${MONTHS[Number(m) - 1]}/${y}`
}
