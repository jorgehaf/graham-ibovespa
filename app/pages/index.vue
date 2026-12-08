<script setup lang="ts">
import { CLASSES, MODELOS, type AtivoAvaliado, type CarteiraResposta, type Classe, type Modelo } from '#shared/carteira'

useHead({ title: 'Meus investimentos' })

const { data, error, refresh, status } = await useFetch<CarteiraResposta>('/api/carteira')
const resumo = computed(() => data.value?.resumo ?? null)

// Atualiza a cada minuto com a tela aberta (cripto negocia 24 horas; a B3 vem com atraso do Yahoo)
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => refresh(), 60_000) })
onBeforeUnmount(() => clearInterval(timer))

const classeLabel = (c: Classe) => CLASSES[c].label
const corDa = (c: Classe) => `var(${CLASSES[c].color})`
const tomDe = (v: number | null | undefined) => v == null || Math.abs(v) < 0.005 ? '' : v > 0 ? 'text-[var(--pass)]' : 'text-[var(--fail)]'
const sinal = (v: number) => v > 0 ? '+' : v < 0 ? '-' : ''
const fmtGanho = (v: number | null) => v == null ? '' : `${sinal(v)}${fmtBRL(Math.abs(v))}`

// Divisão de referência: a meta do arquivo (se houver) ou um dos modelos prontos
const modelos = computed<Modelo[]>(() => {
  const metas = resumo.value?.classes.filter(c => c.meta != null)
  const sua: Modelo[] = metas?.length
    ? [{ id: 'sua', label: 'Sua meta', metas: Object.fromEntries(metas.map(c => [c.classe, c.meta!])) }]
    : []
  return [...sua, ...MODELOS]
})
const modeloId = useCookie<string>('carteira-modelo-v2', { default: () => 'sua', maxAge: 60 * 60 * 24 * 365 })
const modelo = computed(() => modelos.value.find(m => m.id === modeloId.value) ?? modelos.value[0]!)
const linhas = computed(() => (resumo.value?.classes ?? [])
  .map(c => ({ ...c, alvo: modelo.value.metas[c.classe] ?? 0 }))
  .filter(c => c.valor > 0 || c.alvo > 0))
// Caixinhas agrupadas pela classe (mesma ordem da pizza) e, dentro dela, pelo valor
const ordemClasse = Object.keys(CLASSES) as Classe[]
// Filtro por classe (um clique) e ordenação
const filtroClasse = ref<Classe | null>(null)
const classesComAtivo = computed(() => ordemClasse
  .map(c => ({ classe: c, label: CLASSES[c].label, n: resumo.value?.ativos.filter(a => a.classe === c).length ?? 0 })))
function alternarClasse(c: Classe) {
  filtroClasse.value = filtroClasse.value === c ? null : c
}
type Ordem = 'classe' | 'valor-desc' | 'valor-asc' | 'ganho-desc' | 'ganho-asc' | 'pct-desc' | 'pct-asc'
const ordem = ref<Ordem>('classe')
const ordemItems: { label: string, value: Ordem }[] = [
  { label: 'Por classe', value: 'classe' },
  { label: 'Maior valor', value: 'valor-desc' },
  { label: 'Menor valor', value: 'valor-asc' },
  { label: 'Maior lucro (R$)', value: 'ganho-desc' },
  { label: 'Maior prejuízo (R$)', value: 'ganho-asc' },
  { label: 'Maior lucro (%)', value: 'pct-desc' },
  { label: 'Maior prejuízo (%)', value: 'pct-asc' }
]
// Sem valor investido, o ganho é desconhecido: vai para o fim nas ordens por lucro
const porNumero = (f: (a: AtivoAvaliado) => number | null, dir: 1 | -1) => (x: AtivoAvaliado, y: AtivoAvaliado) => {
  const a = f(x)
  const b = f(y)
  if (a == null) return b == null ? 0 : 1
  if (b == null) return -1
  return (a - b) * dir
}
const ativosOrdenados = computed(() => {
  const lista = (resumo.value?.ativos ?? []).filter(a => !filtroClasse.value || a.classe === filtroClasse.value)
  const cmp = {
    'classe': (x: AtivoAvaliado, y: AtivoAvaliado) => ordemClasse.indexOf(x.classe) - ordemClasse.indexOf(y.classe) || y.valor - x.valor,
    'valor-desc': porNumero(a => a.valor, -1),
    'valor-asc': porNumero(a => a.valor, 1),
    'ganho-desc': porNumero(a => a.ganho, -1),
    'ganho-asc': porNumero(a => a.ganho, 1),
    'pct-desc': porNumero(a => a.ganhoPct, -1),
    'pct-asc': porNumero(a => a.ganhoPct, 1)
  }[ordem.value]
  return [...lista].sort(cmp)
})
const fonteLabel: Record<string, string> = {
  'cotacao': 'Cotação ao vivo',
  'cdi': 'Calculado pelo CDI (bruto, antes do IR)',
  'manual': 'Valor atual informado por você',
  'sem-preco': 'Sem cotação: entra pelo valor investido'
}

const exemplo = `{
  "ativos": [
    { "classe": "renda-fixa", "nome": "CDB Banco X", "investido": 10000, "desde": "2025-03-10", "taxaCdi": 110 },
    { "classe": "acoes", "nome": "Itaú", "ticker": "ITUB4", "quantidade": 100, "investido": 3200 },
    { "classe": "fii", "nome": "HGLG11", "ticker": "HGLG11", "quantidade": 20, "investido": 3100 },
    { "classe": "cripto", "nome": "Bitcoin", "ticker": "BTC", "quantidade": 0.01, "investido": 4500 },
    { "classe": "exterior", "nome": "Apple", "ticker": "AAPL", "quantidade": 3, "investido": 3600 },
    { "classe": "renda-fixa", "nome": "Tesouro IPCA 2035", "investido": 5000, "valorAtual": 5480 }
  ],
  "metas": { "renda-fixa": 0.4, "acoes": 0.3, "fii": 0.15, "exterior": 0.1, "cripto": 0.05 }
}`
</script>

<template>
  <div class="pt-6 pb-12">
    <h1 class="sr-only">Meus investimentos</h1>

    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="(error.data as { message?: string } | undefined)?.message ?? error.message" class="mb-6" />
    <UAlert v-else-if="data?.erro" color="error" variant="subtle" icon="i-lucide-circle-alert" title="O arquivo da carteira tem problemas" :description="data.erro" class="mb-6" />

    <!-- Carteira ainda não cadastrada -->
    <section v-if="data && !resumo && !data.erro" class="max-w-3xl">
      <h2 class="text-[clamp(1.6rem,3vw,2.2rem)] leading-[1.15] font-semibold tracking-[-0.015em]">Sua carteira ainda está vazia</h2>
      <p class="mt-3 text-[var(--ink-2)]">
        Os investimentos ficam num arquivo só seu, nesta máquina, que não vai para o GitHub:
      </p>
      <p class="mt-2 font-mono text-sm break-all">{{ data.arquivo }}</p>
      <p class="mt-4 text-[var(--ink-2)]">Formato (os valores são de exemplo):</p>
      <pre class="mt-2 p-4 rounded-lg border border-[var(--band-edge)] bg-[var(--band)] text-xs overflow-x-auto">{{ exemplo }}</pre>
      <ul class="mt-4 space-y-1.5 text-sm text-[var(--ink-2)] list-disc pl-5">
        <li><strong class="text-[var(--ink)]">investido</strong>: quanto você pagou no total, em reais.</li>
        <li>Ações e FIIs usam a cotação da B3; cripto, o preço em reais; exterior, o preço em dólar vezes o dólar do dia.</li>
        <li>Renda fixa com <strong class="text-[var(--ink)]">desde</strong> e <strong class="text-[var(--ink)]">taxaCdi</strong> é calculada pelo CDI de cada dia. Para Tesouro, fundo ou previdência, use <strong class="text-[var(--ink)]">valorAtual</strong>.</li>
        <li><strong class="text-[var(--ink)]">metas</strong> é opcional: quanto de cada classe você quer ter (0,4 = 40%).</li>
      </ul>
    </section>

    <template v-if="resumo">
      <div class="grid gap-6 xl:grid-cols-12">
        <!-- Patrimônio -->
        <section class="card xl:col-span-4">
          <p class="text-sm text-[var(--ink-2)]">Patrimônio</p>
          <p class="text-[clamp(2.2rem,4vw,3.2rem)] leading-none font-semibold tracking-[-0.02em] num mt-2">{{ fmtBRL(resumo.valor) }}</p>
          <p v-if="resumo.ganho != null" class="mt-4 text-lg">
            <span class="font-semibold num" :class="tomDe(resumo.ganho)">{{ fmtGanho(resumo.ganho) }}</span>
            <span class="num ml-2" :class="tomDe(resumo.ganho)">({{ fmtPct(resumo.ganhoPct, 1, true) }})</span>
          </p>
          <p v-if="resumo.ganho != null" class="text-sm text-[var(--ink-2)]">sobre {{ fmtBRL(resumo.investido) }} investidos</p>
          <p v-if="resumo.semCusto.length" class="mt-3 text-sm text-[var(--ink-3)]">
            Sem o valor investido, fora do ganho: {{ resumo.semCusto.join(', ') }}.
          </p>
          <p v-if="resumo.semPreco.length" class="mt-3 text-sm text-[var(--ink-2)] flex items-start gap-2">
            <UIcon name="i-lucide-triangle-alert" class="mt-0.5 shrink-0" />
            Sem cotação agora, entram pelo valor investido: {{ resumo.semPreco.join(', ') }}.
          </p>
          <p class="mt-4 text-sm text-[var(--ink-3)] flex items-center gap-2">
            <UIcon v-if="status === 'pending'" name="i-lucide-loader-circle" class="animate-spin" />
            Atualizado às {{ fmtTime(data!.atualizadoEm) }}<template v-if="resumo.dolar"> · dólar a {{ fmtBRL(resumo.dolar) }}</template>
          </p>
        </section>

        <!-- Distribuição por classe -->
        <section class="card xl:col-span-8">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 class="text-lg font-semibold">Onde está o dinheiro</h2>
            <label class="flex items-center gap-2 text-sm text-[var(--ink-2)]">
              Comparar com
              <USelect v-model="modeloId" :items="modelos.map(m => ({ label: m.label, value: m.id }))" value-key="value" size="sm" class="min-w-52" />
            </label>
          </div>
          <div class="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)] items-center">
            <ClientOnly>
              <CarteiraPizza :classes="resumo.classes" />
              <template #fallback><div class="h-[220px]" /></template>
            </ClientOnly>
            <div class="overflow-x-auto">
              <table class="ledger compact">
                <thead>
                  <tr>
                    <th class="left">Classe</th>
                    <th>Atual</th>
                    <th>Meta</th>
                    <th>Valor</th>
                    <th>Ganho</th>
                    <th>Para a meta</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="c in linhas" :key="c.classe" class="row !cursor-default">
                    <td class="left">
                      <span class="inline-flex items-center gap-2 font-medium">
                        <span class="inline-block size-2.5 rounded-full" :style="{ background: corDa(c.classe) }" />
                        {{ c.label }}
                      </span>
                    </td>
                    <td class="font-semibold">{{ fmtPct(c.peso, 1) }}</td>
                    <td class="text-[var(--ink-2)]">{{ fmtPct(c.alvo, c.alvo * 100 % 1 ? 1 : 0) }}</td>
                    <td>{{ fmtBRL(c.valor) }}</td>
                    <td :class="tomDe(c.ganho)">{{ c.ganho != null ? `${fmtGanho(c.ganho)} (${fmtPct(c.ganhoPct, 1, true)})` : '—' }}</td>
                    <td :class="c.peso < c.alvo ? '' : 'text-[var(--ink-2)]'">
                      <template v-if="Math.abs(c.peso - c.alvo) >= 0.005">{{ c.peso < c.alvo ? 'faltam' : 'sobram' }} {{ fmtBRL(Math.abs(c.alvo - c.peso) * resumo.valor) }}</template>
                      <template v-else>na medida</template>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <!-- Ativos: uma caixinha para cada -->
        <section class="card xl:col-span-8">
          <div class="flex flex-wrap items-center gap-x-4 gap-y-3 mb-4">
            <h2 class="text-lg font-semibold mr-auto">Quanto cada um está rendendo</h2>
            <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Mostrar só uma classe">
              <UButton
                size="sm"
                :variant="filtroClasse === null ? 'solid' : 'outline'"
                color="neutral"
                :aria-pressed="filtroClasse === null"
                @click="filtroClasse = null"
              >
                Todos
              </UButton>
              <UButton
                v-for="c in classesComAtivo"
                :key="c.classe"
                size="sm"
                :variant="filtroClasse === c.classe ? 'solid' : 'outline'"
                color="neutral"
                :disabled="!c.n"
                :aria-pressed="filtroClasse === c.classe"
                @click="alternarClasse(c.classe)"
              >
                <span class="inline-block size-2 rounded-full" :style="{ background: corDa(c.classe) }" />
                {{ c.label }}
                <span class="num opacity-70">{{ c.n }}</span>
              </UButton>
            </div>
            <USelect v-model="ordem" :items="ordemItems" value-key="value" size="sm" icon="i-lucide-arrow-up-down" class="min-w-48" aria-label="Ordenar" />
          </div>
          <div class="grid gap-3 grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
            <article
              v-for="(a, i) in ativosOrdenados"
              :key="i"
              class="rounded-lg border border-[var(--band-edge)] bg-[var(--band)]/40 p-3.5 border-l-4"
              :style="{ borderLeftColor: corDa(a.classe) }"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-semibold truncate" :title="a.nome">{{ a.ticker ? a.ticker.toUpperCase() : a.nome }}</p>
                  <p class="text-xs text-[var(--ink-3)] truncate">{{ a.ticker && a.ticker.toUpperCase() !== a.nome.toUpperCase() ? a.nome : classeLabel(a.classe) }}</p>
                </div>
                <span
                  v-if="a.ganhoPct != null"
                  class="text-sm font-semibold num shrink-0"
                  :class="tomDe(a.ganho)"
                >{{ fmtPct(a.ganhoPct, 1, true) }}</span>
              </div>
              <p class="mt-3 text-xl font-semibold num">{{ fmtBRL(a.valor) }}</p>
              <p class="text-sm num" :class="a.ganho != null ? tomDe(a.ganho) : 'text-[var(--ink-3)]'">
                {{ a.ganho != null ? fmtGanho(a.ganho) : 'sem valor investido' }}
              </p>
              <p class="mt-2 text-xs text-[var(--ink-2)] num flex items-center gap-1">
                <template v-if="a.quantidade != null && a.preco != null">
                  {{ fmtNum(a.quantidade, a.classe === 'cripto' ? 8 : a.quantidade % 1 ? 4 : 0) }} ×
                  {{ a.classe === 'exterior' ? `US$ ${fmtNum(a.preco)}` : fmtBRL(a.preco) }}
                  <template v-if="a.precoMedio != null"> · PM {{ fmtBRL(a.precoMedio) }}</template>
                </template>
                <template v-else-if="a.investido != null">Investido {{ fmtBRL(a.investido) }}</template>
                <template v-else>{{ fonteLabel[a.fonte] }}</template>
                <UIcon v-if="a.fonte === 'sem-preco'" name="i-lucide-triangle-alert" :title="fonteLabel[a.fonte]" />
              </p>
            </article>
          </div>
          <p class="mt-3 text-xs text-[var(--ink-3)]">
            Ganho = valor hoje menos o que você pagou, sem IR e sem os proventos já recebidos.
          </p>
        </section>

        <!-- Evolução -->
        <section class="card xl:col-span-4">
          <h2 class="text-lg font-semibold mb-4">Evolução</h2>
          <ClientOnly v-if="data!.historico.length">
            <CarteiraEvolucao :pontos="data!.historico" />
            <template #fallback><div class="h-[320px]" /></template>
          </ClientOnly>
          <p class="mt-2 text-xs text-[var(--ink-3)]">
            Uma barra por mês, com o valor do último dia em que a tela abriu naquele mês.
          </p>
        </section>

        <!-- Movimentações -->
        <section class="card xl:col-span-12">
          <h2 class="text-lg font-semibold mb-4">Movimentações</h2>
          <p v-if="!resumo.movimentacoes.length" class="text-sm text-[var(--ink-2)]">
            Nenhuma compra ou venda registrada ainda.
          </p>
          <div v-else class="overflow-x-auto">
            <table class="ledger compact">
              <thead>
                <tr>
                  <th class="left">Data</th>
                  <th class="left">Operação</th>
                  <th class="left">Ativo</th>
                  <th>Quantidade</th>
                  <th>Preço</th>
                  <th>Total</th>
                  <th class="left">Dinheiro</th>
                  <th>Resultado da venda</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(m, i) in resumo.movimentacoes" :key="i" class="row !cursor-default">
                  <td class="left">{{ fmtDate(m.data) }}</td>
                  <td class="left">
                    <span :class="m.tipo === 'compra' ? 'text-[var(--pass)]' : 'text-[var(--fail)]'">{{ m.tipo === 'compra' ? 'Compra' : 'Venda' }}</span>
                  </td>
                  <td class="left font-medium">{{ m.ativo.toUpperCase() }}</td>
                  <td>{{ m.quantidade != null ? fmtNum(m.quantidade, m.quantidade % 1 ? 8 : 0) : '—' }}</td>
                  <td>{{ m.preco != null ? fmtBRL(m.preco) : '—' }}</td>
                  <td class="font-semibold">{{ fmtBRL(m.total) }}</td>
                  <td class="left text-[var(--ink-2)]">{{ m.conta ? (m.tipo === 'compra' ? `saiu de ${m.conta}` : `foi para ${m.conta}`) : '—' }}</td>
                  <td :class="tomDe(m.resultado)">{{ m.resultado != null ? fmtGanho(m.resultado) : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
