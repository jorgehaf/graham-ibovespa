import { msg } from '#shared/msg'
import { triagemFii } from '../../utils/fii'

export default defineEventHandler(async () => {
  if (useRuntimeConfig().public.demo) {
    return { loading: false, message: null, progress: null, error: msg('erros.fiisSemServidor'), rows: [], semInforme: [], cdi12m: null, updatedAt: null }
  }
  return triagemFii()
})
