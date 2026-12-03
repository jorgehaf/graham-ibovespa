import { refreshQuotes } from '../utils/screener'

/** Botão "Atualizar agora". */
export default defineEventHandler(async () => {
  if (useRuntimeConfig().public.demo) return { ok: false }
  await refreshQuotes(true)
  return { ok: true }
})
