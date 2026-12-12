import type { Msg } from '#shared/msg'

/** Erro da API: a mensagem vai em `data`, sem idioma, e a tela traduz */
export function erroApi(statusCode: number, m: Msg) {
  return createError({ statusCode, message: m.key, data: m })
}
