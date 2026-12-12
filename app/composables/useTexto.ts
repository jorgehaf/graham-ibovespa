import { formato, type Formato, type Idioma } from '#shared/formato'
import { ehMsg, msg, type Msg } from '#shared/msg'
import { chaveSetor, separarHolding } from '#shared/setores'
import { traduzir } from '#shared/traduzir'

/**
 * Tudo que a tela precisa para escrever no idioma escolhido: `t` (textos fixos), `tm` (mensagens
 * dos cálculos e do servidor), `setor` (nomes que vêm em português da B3 e da CVM) e os formatos
 * de número, dinheiro e data. Acompanha a troca de idioma sem recarregar.
 */
export function useTexto() {
  const { t, te, localeProperties } = useI18n()
  const idioma = computed(() => localeProperties.value.language as Idioma)

  // Cada função consulta o idioma na hora de escrever, então continua reativa depois de desestruturada
  const formatos = Object.fromEntries(
    (Object.keys(formato('pt-BR')) as (keyof Formato)[])
      .map(k => [k, (...args: unknown[]) => (formato(idioma.value)[k] as (...a: unknown[]) => string)(...args)])
  ) as unknown as Formato

  const tm = (m: Msg | null | undefined): string =>
    m ? traduzir(m, (k, named, n) => (n == null ? t(k, named) : t(k, named, n)), formato(idioma.value)) : ''

  /** Nome de setor no idioma da tela; sem tradução, fica o original */
  function setor(nome: string | null | undefined): string {
    if (!nome) return ''
    const inteiro = `setores.${chaveSetor(nome)}`
    if (te(inteiro)) return t(inteiro)
    const { holding, setor: base } = separarHolding(nome)
    const chave = `setores.${chaveSetor(base)}`
    return holding && te(chave) ? t('comum.holdingDe', { setor: t(chave) }) : nome
  }

  /** Mensagem de um pedido que falhou: a nossa, se o servidor mandou; senão, a original */
  function erroDePedido(e: unknown): string {
    const err = e as { message?: string, data?: { message?: string, data?: unknown } } | null | undefined
    if (!err) return ''
    const nossa = err.data?.data
    return tm(ehMsg(nossa) ? nossa : msg('erros.outro', { texto: err.data?.message ?? err.message ?? '' }))
  }

  return { t, tm, setor, erroDePedido, idioma, ...formatos }
}
