import type { Formato } from './formato'
import { ehMsg, type Msg, type MsgParam } from './msg'

/** A função t do vue-i18n: chave, valores e o número que escolhe o plural */
export type Traduz = (key: string, named: Record<string, string>, plural?: number) => string

function valor(p: MsgParam, t: Traduz, f: Formato): string {
  if (typeof p === 'string') return p
  if (typeof p === 'number') return String(p)
  if (ehMsg(p)) return traduzir(p, t, f)
  switch (p.f) {
    case 'num': return f.fmtNum(p.v, p.d)
    case 'brl': return f.fmtBRL(p.v, p.d)
    case 'brlCurto': return f.fmtBRLCurto(p.v)
    case 'pct': return f.fmtPct(p.v, p.d, p.sinal)
    case 'mes': return f.fmtMes(p.v)
  }
}

/** Mensagem sem idioma → texto no idioma da tela */
export function traduzir(m: Msg, t: Traduz, f: Formato): string {
  const params = m.params ?? {}
  const named = Object.fromEntries(Object.entries(params).map(([k, p]) => [k, valor(p, t, f)]))
  const n = params.n
  return typeof n === 'number' ? t(m.key, named, n) : t(m.key, named)
}
