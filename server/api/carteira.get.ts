import { carteira } from '../utils/carteira'

export default defineEventHandler(async () => {
  if (useRuntimeConfig().public.demo) {
    return { resumo: null, historico: [], atualizadoEm: new Date().toISOString(), arquivo: '', erro: null }
  }
  try {
    return await carteira()
  } catch (e) {
    throw createError({ statusCode: 502, message: `Não consegui montar a carteira: ${(e as Error).message}` })
  }
})
