<script setup lang="ts">
import { FII_TIPO_LABEL, type FiiRow, type FiiTipo } from '#shared/fii'

useHead({ title: 'Triagem de fundos imobiliários' })

interface Resposta {
  loading: boolean
  message: string
  progress: { done: number, total: number } | null
  error: string | null
  rows: FiiRow[]
  semInforme: string[]
  cdi12m: number | null
  updatedAt: number | null
}

const { data, refresh } = await useFetch<Resposta>('/api/fii', { server: false })
const rows = computed(() => data.value?.rows ?? [])
const carregando = computed(() => !data.value || (data.value.loading && !rows.value.length))

// Enquanto a primeira carga roda, pergunta de novo a cada 3 s; depois, a cada 5 min (cotação)
let timer: ReturnType<typeof setTimeout> | null = null
function agendar() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(async () => { await refresh(); agendar() }, data.value?.loading || !data.value ? 3000 : 5 * 60_000)
}
onMounted(agendar)
onBeforeUnmount(() => { if (timer) clearTimeout(timer) })

const search = ref('')
const outcome = ref<'todas' | FiiRow['outcome']>('todas')
const tipo = ref<'todos' | FiiTipo>('todos')
const soCarteira = ref(false)
const outcomeItems = [
  { label: 'Todos os resultados', value: 'todas' },
  { label: 'Passam em tudo', value: 'aprovada' },
  { label: 'Falham em 1', value: 'quase' },
  { label: 'Falham em 2 ou mais', value: 'reprovada' }
]
const tipoItems = [
  { label: 'Todos os tipos', value: 'todos' },
  ...(Object.keys(FII_TIPO_LABEL) as FiiTipo[]).map(t => ({ label: FII_TIPO_LABEL[t], value: t }))
]

const tabela = ref<{ restaurar: () => void, personalizado: boolean } | null>(null)

const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter(r =>
    (!q || r.ticker.toLowerCase().includes(q) || r.nome.toLowerCase().includes(q))
    && (outcome.value === 'todas' || r.outcome === outcome.value)
    && (tipo.value === 'todos' || r.tipo === tipo.value)
    && (!soCarteira.value || r.naCarteira)
  )
})
</script>

<template>
  <div>
    <h1 class="sr-only">Triagem de fundos imobiliários</h1>
    <div class="pt-6" />

    <div v-if="carregando && !data?.error" class="mb-6 max-w-md text-sm text-[var(--ink-2)]">
      {{ data?.message || 'Buscando os fundos do IFIX…' }}
      <template v-if="data?.progress">({{ data.progress.done }} de {{ data.progress.total }})</template>
      <UProgress v-if="data?.progress" class="mt-2" :model-value="data.progress.done" :max="data.progress.total" />
      <p class="mt-2 text-[var(--ink-3)]">A primeira carga leva cerca de um minuto; depois fica guardada por um dia.</p>
    </div>
    <UAlert
      v-if="data?.error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Não foi possível carregar os fundos"
      :description="data.error"
      class="mb-6"
    />

    <div class="flex flex-wrap items-center gap-3 mb-4">
      <UInput v-model="search" icon="i-lucide-search" placeholder="Buscar fundo" class="w-56" aria-label="Buscar fundo" />
      <USelect v-model="outcome" :items="outcomeItems" value-key="value" class="w-48" aria-label="Filtrar por resultado" />
      <USelect v-model="tipo" :items="tipoItems" value-key="value" class="w-44" aria-label="Filtrar por tipo" />
      <USwitch v-model="soCarteira" label="Só os da minha carteira" />
      <span class="ml-auto text-sm text-[var(--ink-3)] num">{{ visible.length }} de {{ rows.length }} fundos</span>
      <UButton
        v-if="tabela?.personalizado"
        size="sm"
        variant="ghost"
        color="neutral"
        icon="i-lucide-rotate-ccw"
        label="Restaurar colunas"
        @click="tabela?.restaurar()"
      />
    </div>

    <FiiTable v-if="visible.length" ref="tabela" :rows="visible" />
    <div v-else-if="!carregando" class="rounded-lg border border-[var(--band-edge)] p-10 text-center text-[var(--ink-2)]">
      Nenhum fundo com esses filtros. Tire um filtro para ver mais.
    </div>

    <p class="mt-4 text-sm text-[var(--ink-3)] max-w-3xl">
      Fundos do IFIX e os da sua carteira. Clique numa linha para ver os números de cada critério.
      Arraste o título de uma coluna para mudar a ordem e puxe a borda direita dele para afinar ou alargar.
      <template v-if="data?.cdi12m != null">O piso de rendimento é o CDI dos últimos 12 meses ({{ fmtPct(data.cdi12m, 1) }}) menos 15% de imposto de renda.</template>
      Patrimônio, dívidas, imóveis e títulos vêm dos informes dos fundos à CVM; rendimentos, liquidez e cotação, do Yahoo Finance.
      <template v-if="data?.semInforme?.length">Sem informe na CVM com o mesmo código, ficaram de fora: {{ data.semInforme.join(', ') }}.</template>
    </p>
  </div>
</template>
