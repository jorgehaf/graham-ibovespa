/**
 * fetch com fila por site, intervalo mínimo entre pedidos e novas tentativas.
 * Os sites de dados limitam pedidos em sequência; por isso cada site tem a sua fila.
 */
import { msg, MsgError, type Msg } from '#shared/msg'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const queues = new Map<string, Promise<void>>()
const lastStart = new Map<string, number>()

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export class SourceError extends MsgError {
  constructor(m: Msg, readonly status?: number) { super(m) }
}

const semConexao = (site: string, motivo: string | undefined) =>
  new SourceError(msg('erros.fonte.semConexao', { site, motivo: motivo ?? msg('erros.fonte.rede') }))

async function inQueue<T>(host: string, gapMs: number, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(host) ?? Promise.resolve()
  let release!: () => void
  const mine = new Promise<void>(r => { release = r })
  queues.set(host, previous.then(() => mine))
  await previous
  try {
    const wait = (lastStart.get(host) ?? 0) + gapMs - Date.now()
    if (wait > 0) await sleep(wait)
    lastStart.set(host, Date.now())
    return await task()
  } finally {
    release()
  }
}

export interface FetchOptions {
  /** Intervalo mínimo entre pedidos ao mesmo site, em ms */
  gapMs?: number
  retries?: number
  timeoutMs?: number
  headers?: Record<string, string>
}

/** Baixa um arquivo inteiro (os zips da CVM). 404 devolve null: o arquivo do ano ainda não existe. */
export async function fetchBuffer(url: string, opts: FetchOptions = {}): Promise<Uint8Array | null> {
  const host = new URL(url).host
  const retries = opts.retries ?? 2
  return inQueue(host, opts.gapMs ?? 0, async () => {
    let lastError: unknown
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': UA, ...opts.headers },
          signal: AbortSignal.timeout(opts.timeoutMs ?? 180_000)
        })
        if (res.status === 404) return null
        if (!res.ok) throw new SourceError(msg('erros.fonte.respondeu', { site: host, status: res.status }), res.status)
        return new Uint8Array(await res.arrayBuffer())
      } catch (e) {
        lastError = e
        if (attempt < retries) await sleep(2000 * 2 ** attempt)
      }
    }
    const cause = (lastError as { cause?: { code?: string } }).cause
    throw lastError instanceof TypeError && cause
      ? semConexao(host, cause.code)
      : lastError
  })
}

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const host = new URL(url).host
  const retries = opts.retries ?? 3
  return inQueue(host, opts.gapMs ?? 0, async () => {
    let lastError: unknown
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': UA,
            'Accept': 'application/json, text/plain, */*',
            'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
            ...opts.headers
          },
          signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000)
        })
        if (res.status === 429 || res.status >= 500) throw new SourceError(msg('erros.fonte.respondeu', { site: host, status: res.status }), res.status)
        if (!res.ok) {
          // 4xx (fora o 429) não melhora tentando de novo
          throw Object.assign(new SourceError(msg('erros.fonte.respondeu', { site: host, status: res.status }), res.status), { fatal: true })
        }
        const text = await res.text()
        if (text.trimStart().startsWith('<')) throw new SourceError(msg('erros.fonte.pagina', { site: host }))
        return JSON.parse(text) as T
      } catch (e) {
        // fetch do Node falha com "fetch failed"; o motivo real fica em cause
        const cause = (e as { cause?: { code?: string, message?: string } }).cause
        lastError = e instanceof TypeError && cause
          ? semConexao(host, cause.code ?? cause.message)
          : e
        // Sem DNS ou conexão recusada: uma nova tentativa basta
        if (cause?.code && ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(cause.code) && attempt >= 1) break
        if ((e as { fatal?: boolean }).fatal) break
        if (attempt < retries) await sleep(1500 * 2 ** attempt + Math.random() * 500)
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError))
  })
}
