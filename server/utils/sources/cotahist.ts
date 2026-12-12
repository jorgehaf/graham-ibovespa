/**
 * COTAHIST, a série histórica oficial de cotações da B3 (https://www.b3.com.br, "Séries
 * históricas"). Um zip por ano (ou por mês), com todos os negócios do pregão em layout fixo.
 * Os arquivos são grandes (o de um ano passa de 300 MB descompactado): a leitura é em partes e o
 * cache guarda só fechamento e volume das ações.
 */
import { msg, MsgError } from '#shared/msg'
import { Inflate } from 'fflate'
import { parseCotahistLine, QuoteCollector, type QuoteFile } from '#shared/history'
import { fetchBuffer } from '../http'
import { cached, DAY } from '../cache'

const BASE = 'https://bvmf.bmfbovespa.com.br/InstDados/SerHist'

/**
 * Lê o único arquivo do zip direto do fluxo deflate, a partir do cabeçalho local. O leitor de zip
 * em partes do fflate falha nos arquivos anuais recentes (zip64 com tamanho no fim).
 */
function parseZip(buf: Uint8Array): QuoteFile {
  const out = new QuoteCollector()
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  if (view.getUint32(0, true) !== 0x04034b50 || view.getUint16(8, true) !== 8) throw new MsgError(msg('erros.fonte.formatoB3'))
  const start = 30 + view.getUint16(26, true) + view.getUint16(28, true)
  const decoder = new TextDecoder('latin1')
  let rest = ''
  const inflate = new Inflate((chunk, final) => {
    const lines = (rest + decoder.decode(chunk, { stream: !final })).split(/\r?\n/)
    rest = final ? '' : lines.pop()!
    for (const line of lines) {
      const r = parseCotahistLine(line)
      if (r) out.add(r)
    }
  })
  const step = 1 << 20
  for (let o = start; o < buf.length; o += step) inflate.push(buf.subarray(o, Math.min(buf.length, o + step)), o + step >= buf.length)
  return out.result()
}

async function load(name: string, ttl: number, partial = false): Promise<QuoteFile | null> {
  // O mês corrente tem outra chave: quando fechar, o arquivo completo é baixado de novo
  return cached(`cotahist:v1:${name}${partial ? ':parcial' : ''}`, ttl, async () => {
    const buf = await fetchBuffer(`${BASE}/COTAHIST_${name}.ZIP`, { gapMs: 500, timeoutMs: 600_000 })
    if (!buf) return null
    return parseZip(buf)
  })
}

/**
 * Cotações de um ano. Anos fechados vêm do arquivo anual; o ano corrente, dos arquivos mensais
 * (o anual é refeito todo dia e passa de 100 MB).
 */
export async function getCotahistYear(year: number): Promise<QuoteFile[]> {
  const now = new Date()
  const thisYear = now.getUTCFullYear()
  if (year < thisYear) {
    const f = await load(`A${year}`, 365 * DAY)
    return f ? [f] : []
  }
  const out: QuoteFile[] = []
  const thisMonth = now.getUTCMonth() + 1
  for (let m = 1; m <= thisMonth; m++) {
    const name = `M${String(m).padStart(2, '0')}${year}`
    const f = await load(name, m === thisMonth ? DAY / 2 : 365 * DAY, m === thisMonth)
    if (f) out.push(f)
  }
  return out
}
