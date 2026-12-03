<script setup lang="ts">
import type { Outcome, ScreenerSnapshot } from '#shared/types'

useHead({ title: 'Triagem Graham do Ibovespa' })

const { data: initial, error } = await useFetch<ScreenerSnapshot>('/api/screener')
const live = useLive()
const snapshot = computed(() => live.snapshot.value ?? (initial.value?.rows.length ? initial.value : null))
const rows = computed(() => snapshot.value?.rows ?? [])

const search = ref('')
const outcome = ref<'todas' | Outcome>('todas')
const sector = ref('Todos os setores')
const hideRetail = ref(true)
const onlyBelowFair = ref(false)

const outcomeItems = [
  { label: 'Todos os resultados', value: 'todas' },
  { label: 'Passam em tudo', value: 'aprovada' },
  { label: 'Falham em 1', value: 'quase' },
  { label: 'Falham em 2 ou mais', value: 'reprovada' }
]
const sectorItems = computed(() => ['Todos os setores', ...[...new Set(rows.value.map(r => r.sector).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'))])

const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter(r =>
    (!q || r.ticker.toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
    && (outcome.value === 'todas' || r.outcome === outcome.value)
    && (sector.value === 'Todos os setores' || r.sector === sector.value)
    && (!hideRetail.value || !r.isRetailOrAirline)
    && (!onlyBelowFair.value || (r.upside ?? -1) > 0)
  )
})

const scope = computed(() => rows.value.filter(r => !hideRetail.value || !r.isRetailOrAirline))
const complete = computed(() => scope.value.every(r => r.complete))
const approved = computed(() => scope.value.filter(r => r.complete && r.outcome === 'aprovada'))
const almost = computed(() => scope.value.filter(r => r.complete && r.outcome === 'quase'))
const loadingProgress = computed(() => live.status.value?.loading ? live.status.value.progress : null)
const errorText = computed(() => (error.value?.data as { message?: string } | undefined)?.message ?? error.value?.message ?? '')
</script>

<template>
  <div>
    <section class="pt-10 pb-8 max-w-4xl">
      <template v-if="snapshot && complete">
        <h1 class="text-[clamp(1.9rem,4vw,3.1rem)] leading-[1.08] font-semibold tracking-[-0.015em]">
          {{ approved.length === 0 ? 'Nenhuma' : approved.length }} de {{ scope.length }} ações do Ibovespa
          {{ approved.length === 1 ? 'passa' : 'passam' }} em todos os critérios de Graham {{ snapshot.demo ? `em ${fmtDate(snapshot.updatedAt)}` : 'agora' }}.
        </h1>
        <p class="mt-4 text-lg text-[var(--ink-2)] max-w-3xl">
          <template v-if="approved.length">
            <span
              v-for="(r, i) in approved"
              :key="r.ticker"
              class="text-[var(--ink)] font-medium"
            >{{ r.ticker }}<span class="text-[var(--pass)]"> ({{ fmtPct(r.upside, 0, true) }})</span>{{ i < approved.length - 1 ? ', ' : '' }}</span>.
          </template>
          {{ almost.length }} {{ almost.length === 1 ? 'fica de fora' : 'ficam de fora' }} por um critério só.
          O número entre parênteses é o desconto em relação ao preço justo de Graham.
        </p>
      </template>
      <template v-else-if="snapshot">
        <h1 class="text-[clamp(1.9rem,4vw,3.1rem)] leading-[1.08] font-semibold tracking-[-0.015em]">
          Montando a triagem das {{ scope.length }} ações do Ibovespa.
        </h1>
        <p class="mt-4 text-lg text-[var(--ink-2)]">
          As cotações já chegaram. Falta o histórico de lucros e dividendos de cada empresa, que é baixado uma vez por dia
          <template v-if="loadingProgress">({{ loadingProgress.done }} de {{ loadingProgress.total }})</template>.
        </p>
        <UProgress v-if="loadingProgress" class="mt-4 max-w-md" :model-value="loadingProgress.done" :max="loadingProgress.total" />
      </template>
      <template v-else>
        <h1 class="text-[clamp(1.9rem,4vw,3.1rem)] leading-[1.08] font-semibold tracking-[-0.015em]">
          Buscando as cotações do Ibovespa.
        </h1>
      </template>
    </section>

    <UAlert
      v-if="error && !snapshot"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Não consegui buscar as cotações"
      :description="`${errorText}. Confira sua internet e tente o botão de atualizar no topo.`"
      class="mb-6"
    />
    <UAlert
      v-if="snapshot?.demo"
      color="neutral"
      variant="subtle"
      icon="i-lucide-info"
      title="Demonstração"
      description="Retrato fixo da triagem de 30/11/2026, sem atualização ao vivo. Rode o projeto na sua máquina para ver os números de hoje."
      class="mb-6"
    />
    <UAlert
      v-for="w in snapshot?.warnings ?? []"
      :key="w"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :description="w"
      class="mb-3"
    />

    <div class="flex flex-wrap items-center gap-3 mb-4">
      <UInput v-model="search" icon="i-lucide-search" placeholder="Buscar ação ou empresa" class="w-56" aria-label="Buscar ação ou empresa" />
      <USelect v-model="outcome" :items="outcomeItems" value-key="value" class="w-48" aria-label="Filtrar por resultado" />
      <USelect v-model="sector" :items="sectorItems" class="w-48" aria-label="Filtrar por setor" />
      <USwitch v-model="hideRetail" label="Esconder varejo e aéreas" />
      <USwitch v-model="onlyBelowFair" label="Só abaixo do preço justo" />
      <span class="ml-auto text-sm text-[var(--ink-3)] num">{{ visible.length }} de {{ rows.length }} ações</span>
    </div>

    <ScreenerTable v-if="visible.length" :rows="visible" />
    <div v-else-if="snapshot" class="rounded-lg border border-[var(--band-edge)] p-10 text-center text-[var(--ink-2)]">
      Nenhuma ação com esses filtros. Tire um filtro para ver mais.
    </div>

    <p class="mt-4 text-sm text-[var(--ink-3)] max-w-3xl">
      Clique numa linha para ver os números de cada critério. Bancos e seguradoras ficam com ressalva na liquidez corrente,
      porque o balanço deles não tem esse formato. Cotações do Status Invest, com atraso de alguns minutos.
    </p>
  </div>
</template>
