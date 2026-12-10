import { triagemFii } from '../../utils/fii'

export default defineEventHandler(async () => {
  if (useRuntimeConfig().public.demo) {
    return { loading: false, message: '', progress: null, error: 'A triagem de fundos imobiliários só funciona com o servidor rodando.', rows: [], semInforme: [], cdi12m: null, updatedAt: null }
  }
  return triagemFii()
})
