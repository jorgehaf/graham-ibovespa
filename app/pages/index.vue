<script setup lang="ts">
import { CLASSES, MODELOS, type CarteiraResposta, type Classe, type Modelo } from '#shared/carteira'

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
    ? [{ id: 'sua', label: 'Sua meta', descricao: 'A divisão que você definiu no arquivo da carteira.', metas: Object.fromEntries(metas.map(c => [c.classe, c.meta!])) }]
    : []
  return [...sua, ...MODELOS]
})
const modeloId = useCookie<string>('carteira-modelo', { default: () => 'graham', maxAge: 60 * 60 * 24 * 365 })
const modelo = computed(() => modelos.value.find(m => m.id === modeloId.value) ?? modelos.value[0]!)
const linhas = computed(() => (resumo.value?.classes ?? [])
  .map(c => ({ ...c, alvo: modelo.value.metas[c.classe] ?? 0 }))
  .filter(c => c.valor > 0 || c.alvo > 0))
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
  <div class="pt-8 pb-12">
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
      <!-- Patrimônio -->
      <section class="mb-10">
        <p class="text-sm text-[var(--ink-2)]">Patrimônio</p>
        <p class="text-[clamp(2.2rem,5vw,3.4rem)] leading-none font-semibold tracking-[-0.02em] num mt-1">{{ fmtBRL(resumo.valor) }}</p>
        <p v-if="resumo.ganho != null" class="mt-3 text-lg">
          <span class="font-semibold num" :class="tomDe(resumo.ganho)">{{ fmtGanho(resumo.ganho) }}</span>
          <span class="num ml-2" :class="tomDe(resumo.ganho)">({{ fmtPct(resumo.ganhoPct, 1, true) }})</span>
          <span class="text-[var(--ink-2)]"> sobre {{ fmtBRL(resumo.investido) }} investidos</span>
        </p>
        <p v-if="resumo.semCusto.length" class="mt-1 text-sm text-[var(--ink-3)]">
          Sem o valor investido, fora do ganho: {{ resumo.semCusto.join(', ') }}.
        </p>
        <p class="mt-2 text-sm text-[var(--ink-3)] flex items-center gap-2">
          <UIcon v-if="status === 'pending'" name="i-lucide-loader-circle" class="animate-spin" />
          Atualizado às {{ fmtTime(data!.atualizadoEm) }}<template v-if="resumo.dolar"> · dólar a {{ fmtBRL(resumo.dolar) }}</template>
        </p>
        <p v-if="resumo.semPreco.length" class="mt-2 text-sm text-[var(--ink-2)] flex items-start gap-2">
          <UIcon name="i-lucide-triangle-alert" class="mt-0.5 shrink-0" />
          Sem cotação agora, entram pelo valor investido: {{ resumo.semPreco.join(', ') }}.
        </p>
      </section>

      <div class="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <!-- Distribuição por classe -->
        <section>
          <h2 class="text-xl font-semibold mb-4">Onde está o dinheiro</h2>
          <ClientOnly>
            <CarteiraPizza :classes="resumo.classes" />
            <template #fallback><div class="h-[260px]" /></template>
          </ClientOnly>
          <div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span class="text-sm text-[var(--ink-2)]">Comparar com</span>
            <USelect v-model="modeloId" :items="modelos.map(m => ({ label: m.label, value: m.id }))" value-key="value" class="min-w-56" aria-label="Divisão de referência" />
          </div>
          <p class="mt-2 text-sm text-[var(--ink-3)]">{{ modelo.descricao }}</p>
          <ul class="mt-4 divide-y divide-[var(--band-edge)]">
            <li v-for="c in linhas" :key="c.classe" class="py-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
              <span class="flex items-center gap-2 font-medium">
                <span class="inline-block size-2.5 rounded-full" :style="{ background: corDa(c.classe) }" />
                {{ c.label }}
              </span>
              <span class="num text-right">
                <span class="font-semibold">{{ fmtPct(c.peso, 1) }}</span>
                <span class="text-[var(--ink-3)]"> de {{ fmtPct(c.alvo, c.alvo * 100 % 1 ? 1 : 0) }}</span>
              </span>
              <span class="text-sm text-[var(--ink-2)] num pl-[18px]">
                {{ fmtBRL(c.valor) }}
                <span v-if="c.ganho != null" :class="tomDe(c.ganho)">· {{ fmtGanho(c.ganho) }} ({{ fmtPct(c.ganhoPct, 1, true) }})</span>
              </span>
              <span class="text-sm text-right num text-[var(--ink-2)]">
                <template v-if="Math.abs(c.peso - c.alvo) >= 0.005">{{ c.peso < c.alvo ? 'faltam' : 'sobram' }} {{ fmtBRL(Math.abs(c.alvo - c.peso) * resumo.valor) }}</template>
                <template v-else>na medida</template>
              </span>
            </li>
          </ul>
        </section>

        <!-- Evolução -->
        <section>
          <h2 class="text-xl font-semibold mb-4">Evolução</h2>
          <ClientOnly v-if="data!.historico.length >= 2">
            <CarteiraEvolucao :pontos="data!.historico" :mostrar-investido="!resumo.semCusto.length" />
            <template #fallback><div class="h-[300px]" /></template>
          </ClientOnly>
          <p v-else class="text-[var(--ink-2)]">
            A curva começa hoje: a cada dia que você abrir esta tela, o valor da carteira é guardado e o gráfico vai se formando.
          </p>
        </section>
      </div>

      <!-- Ativos -->
      <section class="mt-12">
        <h2 class="text-xl font-semibold mb-4">Quanto cada um está rendendo</h2>
        <div class="overflow-x-auto rounded-lg border border-[var(--band-edge)]">
          <table class="ledger">
            <thead>
              <tr>
                <th class="left">Ativo</th>
                <th class="left">Classe</th>
                <th>Quantidade</th>
                <th>Preço</th>
                <th>Investido</th>
                <th>Valor hoje</th>
                <th>Ganho</th>
                <th>%</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(a, i) in resumo.ativos" :key="i" class="row !cursor-default">
                <td class="left font-medium">
                  {{ a.nome }}
                  <span v-if="a.ticker && a.ticker.toUpperCase() !== a.nome.toUpperCase()" class="text-[var(--ink-3)] font-normal ml-1">{{ a.ticker.toUpperCase() }}</span>
                  <UIcon v-if="a.fonte !== 'cotacao'" :name="a.fonte === 'sem-preco' ? 'i-lucide-triangle-alert' : 'i-lucide-info'" class="ml-1 align-[-2px] text-[var(--ink-3)]" :title="fonteLabel[a.fonte]" />
                </td>
                <td class="left">
                  <span class="inline-flex items-center gap-2">
                    <span class="inline-block size-2 rounded-full" :style="{ background: corDa(a.classe) }" />
                    {{ classeLabel(a.classe) }}
                  </span>
                </td>
                <td>{{ a.quantidade != null ? fmtNum(a.quantidade, a.classe === 'cripto' ? 8 : a.quantidade % 1 ? 4 : 0) : '—' }}</td>
                <td>{{ a.preco != null ? (a.classe === 'exterior' ? `US$ ${fmtNum(a.preco)}` : fmtBRL(a.preco)) : '—' }}</td>
                <td>{{ a.investido != null ? fmtBRL(a.investido) : '—' }}</td>
                <td class="font-semibold">{{ fmtBRL(a.valor) }}</td>
                <td :class="tomDe(a.ganho)">{{ a.ganho != null ? fmtGanho(a.ganho) : '—' }}</td>
                <td :class="tomDe(a.ganho)">{{ fmtPct(a.ganhoPct, 1, true) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-3 text-sm text-[var(--ink-3)] max-w-3xl">
          Ganho = valor hoje menos o que você pagou, sem descontar IR e sem somar os proventos já recebidos.
          Renda fixa pelo CDI aparece bruta. Para editar, mude o arquivo {{ data!.arquivo }}.
        </p>
      </section>
    </template>
  </div>
</template>
