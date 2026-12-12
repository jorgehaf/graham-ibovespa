import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createI18n } from 'vue-i18n'
import { describe, expect, it } from 'vitest'
import { formato, type Idioma } from '../shared/formato'
import { brlCurto, msg, MsgError, msgDeErro, num, pct, type Msg } from '../shared/msg'
import { chaveSetor, separarHolding } from '../shared/setores'
import { traduzir } from '../shared/traduzir'

type Arvore = { [k: string]: string | Arvore }
const raiz = join(import.meta.dirname, '..')
const pasta = (idioma: Idioma) => join(raiz, 'i18n/locales', idioma)
const ler = (idioma: Idioma, arquivo: string) => JSON.parse(readFileSync(join(pasta(idioma), arquivo), 'utf8')) as Arvore
const achatar = (a: Arvore, prefixo = ''): [string, string][] => Object.entries(a).flatMap(([k, v]) =>
  typeof v === 'string' ? [[prefixo + k, v] as [string, string]] : achatar(v, `${prefixo}${k}.`))

const arquivos = readdirSync(pasta('pt-BR')).sort()
const textos = (idioma: Idioma) => Object.assign({}, ...arquivos.map(a => ler(idioma, a))) as Arvore
const pt = new Map(achatar(textos('pt-BR')))
const en = new Map(achatar(textos('en-US')))

const i18n = createI18n({ legacy: false, locale: 'pt-BR', messages: { 'pt-BR': textos('pt-BR'), 'en-US': textos('en-US') } as never })
function escrever(m: Msg, idioma: Idioma) {
  i18n.global.locale.value = idioma as never
  const t = i18n.global.t as unknown as (k: string, named: object, n?: number) => string
  return traduzir(m, (k, named, n) => (n == null ? t(k, named) : t(k, named, n)), formato(idioma))
}

const variaveis = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]!))].sort()
const formas = (s: string) => s.split(' | ').length

function fontes(dir: string): string[] {
  return readdirSync(join(raiz, dir), { withFileTypes: true }).flatMap((f) => {
    const p = `${dir}/${f.name}`
    return f.isDirectory() ? fontes(p) : /\.(ts|vue)$/.test(f.name) ? [p] : []
  })
}

describe('textos em português e inglês', () => {
  it('têm os mesmos arquivos e as mesmas chaves', () => {
    expect(readdirSync(pasta('en-US')).sort()).toEqual(arquivos)
    for (const a of arquivos) {
      expect(achatar(ler('en-US', a)).map(([k]) => k).sort(), a).toEqual(achatar(ler('pt-BR', a)).map(([k]) => k).sort())
    }
  })

  it('usam as mesmas variáveis e a mesma quantidade de plurais', () => {
    for (const [k, texto] of pt) {
      expect(variaveis(en.get(k)!), k).toEqual(variaveis(texto))
      expect(formas(en.get(k)!), k).toBe(formas(texto))
    }
  })

  it('nenhum texto vazio', () => {
    for (const mapa of [pt, en]) for (const [k, v] of mapa) expect(v.trim(), k).not.toBe('')
  })

  it('toda chave usada no código existe', () => {
    const grupos = Object.keys(textos('pt-BR')).join('|')
    const fixa = new RegExp(`['"]((?:${grupos})\\.[\\w.-]+)['"]`, 'g')
    // `graham.criterios.c${id}.curto`: confere se alguma chave casa com o molde
    const molde = new RegExp(`\`((?:${grupos})\\.[^\`]*\\$\\{[^\`]*)\``, 'g')
    const faltando: string[] = []
    for (const f of [...fontes('app'), ...fontes('server'), ...fontes('shared')]) {
      const codigo = readFileSync(join(raiz, f), 'utf8')
      for (const m of codigo.matchAll(fixa)) if (!pt.has(m[1]!) && !m[1]!.endsWith('.json')) faltando.push(`${f}: ${m[1]}`)
      for (const m of codigo.matchAll(molde)) {
        const re = new RegExp(`^${m[1]!.replace(/\./g, '\\.').replace(/\$\{[^}]*\}/g, '[\\w-]+')}`)
        if (![...pt.keys()].some(k => re.test(k))) faltando.push(`${f}: ${m[1]}`)
      }
      // Atalhos d('...') dos critérios
      const grupo = f === 'shared/graham.ts' ? 'graham' : f === 'shared/fii.ts' ? 'fiis' : null
      if (grupo) for (const m of codigo.matchAll(/\bd\('(\w+)'/g)) if (!pt.has(`${grupo}.detalhe.${m[1]}`)) faltando.push(`${f}: ${m[1]}`)
    }
    expect(faltando).toEqual([])
  })
})

describe('mensagens dos cálculos', () => {
  it('formatam número, dinheiro e porcentagem no idioma', () => {
    const receita = msg('graham.detalhe.receita', { ano: 2025, valor: brlCurto(319.5e9) })
    expect(escrever(receita, 'pt-BR')).toBe('Receita 2025: R$ 319,5 bi')
    expect(escrever(receita, 'en-US')).toBe('2025 revenue: R$ 319.5B')
    const preco = msg('graham.detalhe.precoLucro', { vezes: num(3.7, 1), periodo: '2023–25' })
    expect(escrever(preco, 'pt-BR')).toBe('Preço a 3,7× o lucro médio 2023–25')
    expect(escrever(preco, 'en-US')).toBe('Price at 3.7× average 2023–25 earnings')
  })

  it('escolhem singular ou plural', () => {
    const imoveis = (n: number) => msg('fiis.detalhe.imoveis', { n, maior: pct(0.3) })
    expect(escrever(imoveis(1), 'pt-BR')).toBe('1 imóvel, o maior com 30% da receita')
    expect(escrever(imoveis(8), 'pt-BR')).toBe('8 imóveis, o maior com 30% da receita')
    expect(escrever(imoveis(1), 'en-US')).toBe('1 property, the largest with 30% of revenue')
    expect(escrever(imoveis(8), 'en-US')).toBe('8 properties, the largest with 30% of revenue')
  })

  it('aceitam uma mensagem dentro da outra, inclusive a de um erro', () => {
    const e = new MsgError(msg('erros.fonte.respondeu', { site: 'b3.com.br', status: 503 }))
    const m = msg('erros.atualizarCotacoes', { motivo: msgDeErro(e) })
    expect(escrever(m, 'pt-BR')).toBe('Não consegui atualizar as cotações: b3.com.br respondeu 503')
    expect(escrever(m, 'en-US')).toBe('Could not update the quotes: b3.com.br answered 503')
    expect(escrever(msgDeErro(new Error('disk full')), 'pt-BR')).toBe('disk full')
  })
})

describe('formatos', () => {
  const p = formato('pt-BR')
  const e = formato('en-US')

  it('números e dinheiro', () => {
    expect(p.fmtBRL(1234.5)).toBe('R$ 1.234,50')
    expect(e.fmtBRL(1234.5)).toBe('R$ 1,234.50')
    expect([p.fmtBRLCurto(459_272), p.fmtBRLCurto(1.2e6), p.fmtBRLCurto(96.6e9)]).toEqual(['R$ 459 mil', 'R$ 1,2 mi', 'R$ 96,6 bi'])
    expect([e.fmtBRLCurto(459_272), e.fmtBRLCurto(1.2e6), e.fmtBRLCurto(96.6e9)]).toEqual(['R$ 459K', 'R$ 1.2M', 'R$ 96.6B'])
    expect(p.fmtPct(0.125, 1, true)).toBe('+12,5%')
    expect(e.fmtPct(0.125, 1, true)).toBe('+12.5%')
    expect(p.fmtNum(null)).toBe('—')
  })

  it('datas e meses, sem mudar de dia pelo fuso', () => {
    expect(p.fmtData('2026-12-01')).toBe('01/12/2026')
    expect(e.fmtData('2026-12-01')).toBe('12/01/2026')
    expect([p.fmtMesCurto('2017-01-02'), p.fmtMes('2017-01'), p.fmtMesLongo('2017-01')]).toEqual(['jan/17', 'jan/2017', 'janeiro de 2017'])
    expect([e.fmtMesCurto('2017-01-02'), e.fmtMes('2017-01'), e.fmtMesLongo('2017-01')]).toEqual(['Jan ’17', 'Jan 2017', 'January 2017'])
  })
})

describe('setores', () => {
  it('a chave ignora acento e pontuação', () => {
    expect(chaveSetor('Petróleo, Gás e Biocombustíveis')).toBe('petroleo-gas-e-biocombustiveis')
    expect(en.get(`setores.${chaveSetor('Petróleo. Gás e Biocombustíveis')}`)).toBe('Oil, Gas and Biofuels')
  })

  it('a holding do cadastro da CVM é separada do setor', () => {
    expect(separarHolding('Emp. Adm. Part. - Energia Elétrica')).toEqual({ holding: true, setor: 'Energia Elétrica' })
    expect(separarHolding('Emp. Adm. Part.-Bolsas de Valores/Mercadorias e Futuros').holding).toBe(true)
    expect(separarHolding('Bancos')).toEqual({ holding: false, setor: 'Bancos' })
  })
})
