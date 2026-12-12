import { msg, msgDeErro } from '#shared/msg'
import { demoSnapshot } from '../utils/demo'
import { erroApi } from '../utils/erro'
import { hub } from '../utils/hub'
import { refreshQuotes } from '../utils/screener'

export default defineEventHandler(async () => {
  if (useRuntimeConfig().public.demo) return demoSnapshot()
  if (hub.snapshot) return hub.snapshot
  // Primeira visita: espera no máximo 8 s; se a internet estiver lenta, a tela recebe
  // a tabela pelos eventos ao vivo assim que ela ficar pronta.
  const timeout = new Promise<'timeout'>(r => setTimeout(() => r('timeout'), 8000))
  try {
    await Promise.race([refreshQuotes(), timeout])
  } catch (e) {
    throw erroApi(502, msg('erros.buscarCotacoes', { motivo: msgDeErro(e) }))
  }
  // Ainda carregando: devolve uma tabela vazia (a tela mostra "Buscando as cotações")
  return hub.snapshot ?? { updatedAt: new Date().toISOString(), fundamentalsAt: null, rows: [], warnings: [], demo: false }
})
