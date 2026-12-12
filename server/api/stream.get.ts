import { msg } from '#shared/msg'
import { erroApi } from '../utils/erro'
import { hub } from '../utils/hub'

/** Eventos ao vivo (Server-Sent Events): tabela, status do servidor e do histórico. */
export default defineEventHandler(async (event) => {
  if (useRuntimeConfig().public.demo) {
    throw erroApi(404, msg('erros.semAoVivo'))
  }
  const stream = createEventStream(event)
  const send = (type: string, data: unknown) => {
    void stream.push({ event: type, data: JSON.stringify(data) })
  }
  const off = hub.subscribe(e => send(e.type, e.data))
  send('status', hub.status)
  send('history', hub.history)
  if (hub.snapshot) send('screener', hub.snapshot)
  const ping = setInterval(() => send('ping', Date.now()), 25_000)
  stream.onClosed(async () => {
    clearInterval(ping)
    off()
    await stream.close()
  })
  return stream.send()
})
