/**
 * Mensagens sem idioma. Os cálculos e o servidor não devolvem frase pronta: devolvem a chave do
 * texto (i18n/locales) e os valores. Quem traduz e formata é a tela, no idioma de quem lê.
 */

/** Valor que muda de formato conforme o idioma (1,5 ou 1.5; R$ 3,1 bi ou R$ 3.1B) */
export type Valor =
  | { f: 'num' | 'brl' | 'pct', v: number, d?: number, sinal?: boolean }
  | { f: 'brlCurto', v: number }
  | { f: 'mes', v: string }

export type MsgParam = string | number | Valor | Msg

export interface Msg {
  key: string
  /** Número e texto puros entram como estão (ano, código da ação). `n` também escolhe o plural. */
  params?: Record<string, MsgParam>
}

export const msg = (key: string, params?: Record<string, MsgParam>): Msg => (params ? { key, params } : { key })

export const num = (v: number, d = 2): Valor => ({ f: 'num', v, d })
export const brl = (v: number, d = 2): Valor => ({ f: 'brl', v, d })
export const brlCurto = (v: number): Valor => ({ f: 'brlCurto', v })
export const pct = (v: number, d = 0, sinal = false): Valor => ({ f: 'pct', v, d, sinal })
/** Mês AAAA-MM */
export const mes = (v: string): Valor => ({ f: 'mes', v })

export const ehMsg = (x: unknown): x is Msg => typeof x === 'object' && x !== null && typeof (x as Msg).key === 'string'

/** Erro com mensagem traduzível */
export class MsgError extends Error {
  constructor(readonly msg: Msg) {
    super(msg.params ? `${msg.key} ${JSON.stringify(msg.params)}` : msg.key)
  }
}

/** A mensagem de qualquer erro; o que não é nosso (rede, disco) entra com o texto original */
export function msgDeErro(e: unknown): Msg {
  if (e instanceof MsgError) return e.msg
  return msg('erros.outro', { texto: e instanceof Error ? e.message : String(e) })
}
