/**
 * Cache em disco (pasta .data/cache) com validade. Se a fonte falhar,
 * devolve o último valor guardado, mesmo vencido, para a tela não ficar vazia.
 */
export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

interface Entry<T> { at: number, data: T }

const inflight = new Map<string, Promise<unknown>>()

export async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const storage = useStorage('cache')
  const hit = await storage.getItem<Entry<T>>(key)
  if (hit && Date.now() - hit.at < ttlMs) return hit.data

  const running = inflight.get(key) as Promise<T> | undefined
  if (running) return running

  const job = (async () => {
    try {
      const data = await loader()
      await storage.setItem(key, { at: Date.now(), data })
      return data
    } catch (e) {
      if (hit) return hit.data
      throw e
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, job)
  return job
}

/** Último valor guardado, mesmo vencido (ou null), sem ir à fonte. */
export async function peekCached<T>(key: string): Promise<T | null> {
  const hit = await useStorage('cache').getItem<Entry<T>>(key)
  return hit?.data ?? null
}

/** Quando a chave foi gravada pela última vez (ou null). */
export async function cachedAt(key: string): Promise<number | null> {
  const hit = await useStorage('cache').getItem<Entry<unknown>>(key)
  return hit?.at ?? null
}
