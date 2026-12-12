import { msg, msgDeErro } from '#shared/msg'
import { carteira } from '../utils/carteira'
import { erroApi } from '../utils/erro'

export default defineEventHandler(async () => {
  if (useRuntimeConfig().public.demo) {
    return { resumo: null, historico: [], atualizadoEm: new Date().toISOString(), arquivo: '', erros: [] }
  }
  try {
    return await carteira()
  } catch (e) {
    throw erroApi(502, msg('erros.montarCarteira', { motivo: msgDeErro(e) }))
  }
})
