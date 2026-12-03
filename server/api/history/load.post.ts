import { hub } from '../../utils/hub'
import { startHistoryLoad } from '../../utils/history'

/** Começa a baixar os 10 anos de histórico (leva alguns minutos na primeira vez). */
export default defineEventHandler(() => {
  if (useRuntimeConfig().public.demo) return hub.history
  void startHistoryLoad()
  return hub.history
})
