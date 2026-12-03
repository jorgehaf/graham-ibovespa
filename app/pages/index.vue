<script setup lang="ts">
import type { Outcome, ScreenerSnapshot } from '#shared/types'

useHead({ title: 'Triagem Graham das ações da B3' })

const { data: initial, error } = await useFetch<ScreenerSnapshot>('/api/screener')
const live = useLive()
const snapshot = computed(() => live.snapshot.value ?? (initial.value?.rows.length ? initial.value : null))
const rows = computed(() => snapshot.value?.rows ?? [])

const search = ref('')
const outcome = ref<'todas' | Outcome>('todas')
const onlyBelowFair = ref(false)

const outcomeItems = [
  { label: 'Todos os resultados', value: 'todas' },
  { label: 'Passam em tudo', value: 'aprovada' },
  { label: 'Falham em 1', value: 'quase' },
  { label: 'Falham em 2 ou mais', value: 'reprovada' }
]
const NO_SECTOR = 'Sem setor'
// Subsetor da B3 (ex.: Comércio, Energia Elétrica): separa o varejo, que o setor junta com outros
const sectorOf = (r: { sector: string, subsector: string }) => r.subsector || r.sector || NO_SECTOR
const sectorItems = computed(() => [...new Set(rows.value.map(sectorOf))].sort((a, b) => a.localeCompare(b, 'pt-BR')))

// Começa com todos os setores marcados; desmarque o que não quiser ver.
// Setor que aparecer depois (nova cotação) entra marcado.
const hiddenSectors = ref<string[]>([])
const sectors = computed({
  get: () => sectorItems.value.filter(s => !hiddenSectors.value.includes(s)),
  set: (chosen: string[]) => { hiddenSectors.value = sectorItems.value.filter(s => !chosen.includes(s)) }
})
const sectorLabel = computed(() => {
  const n = sectors.value.length
  if (n === sectorItems.value.length) return 'Todos os setores'
  if (n === 0) return 'Nenhum setor'
  if (n === 1) return sectors.value[0]
  return `${n} de ${sectorItems.value.length} setores`
})

const scope = computed(() => rows.value.filter(r => !hiddenSectors.value.includes(sectorOf(r))))

const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  return scope.value.filter(r =>
    (!q || r.ticker.toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
    && (outcome.value === 'todas' || r.outcome === outcome.value)
    && (!onlyBelowFair.value || (r.upside ?? -1) > 0)
  )
})
const complete = computed(() => scope.value.every(r => r.complete))
const approved = computed(() => scope.value.filter(r => r.complete && r.outcome === 'aprovada'))
const almost = computed(() => scope.value.filter(r => r.complete && r.outcome === 'quase'))
// A demonstração é o retrato do Ibovespa; a versão ao vivo pega a bolsa inteira
const universe = computed(() => (snapshot.value?.demo ? 'ações do Ibovespa' : 'ações da B3'))
const loadingProgress = computed(() => live.status.value?.loading ? live.status.value.progress : null)
const errorText = computed(() => (error.value?.data as { message?: string } | undefined)?.message ?? error.value?.message ?? '')
</script>

<template>
  <div>
    <section class="pt-10 pb-8 max-w-4xl">
      <template v-if="snapshot && complete">
        <h1 class="text-[clamp(1.9rem,4vw,3.1rem)] leading-[1.08] font-semibold tracking-[-0.015em]">
          {{ approved.length === 0 ? 'Nenhuma' : approved.length }} de {{ scope.length }} {{ universe }}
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
          Montando a triagem das {{ scope.length }} {{ universe }}.
        </h1>
        <p class="mt-4 text-lg text-[var(--ink-2)]">
          As cotações já chegaram. Falta o histórico de lucros e dividendos de cada empresa, que é baixado uma vez por dia
          <template v-if="loadingProgress">({{ loadingProgress.done }} de {{ loadingProgress.total }})</template>.
        </p>
        <UProgress v-if="loadingProgress" class="mt-4 max-w-md" :model-value="loadingProgress.done" :max="loadingProgress.total" />
      </template>
      <template v-else>
        <h1 class="text-[clamp(1.9rem,4vw,3.1rem)] leading-[1.08] font-semibold tracking-[-0.015em]">
          Buscando as cotações da B3.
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
      <USelectMenu
        v-model="sectors"
        :items="sectorItems"
        multiple
        :search-input="{ placeholder: 'Buscar setor' }"
        class="w-56"
        aria-label="Filtrar por setor"
      >
        <span class="truncate">{{ sectorLabel }}</span>
        <template #content-top>
          <div class="flex gap-3 px-2.5 py-1.5 text-sm border-b border-[var(--band-edge)]">
            <button class="underline underline-offset-2" @click="hiddenSectors = []">Marcar todos</button>
            <button class="underline underline-offset-2" @click="hiddenSectors = [...sectorItems]">Desmarcar todos</button>
          </div>
        </template>
      </USelectMenu>
      <USwitch v-model="onlyBelowFair" label="Só abaixo do preço justo" />
      <span class="ml-auto text-sm text-[var(--ink-3)] num">{{ visible.length }} de {{ rows.length }} ações</span>
    </div>

    <ScreenerTable v-if="visible.length" :rows="visible" />
    <div v-else-if="snapshot" class="rounded-lg border border-[var(--band-edge)] p-10 text-center text-[var(--ink-2)]">
      Nenhuma ação com esses filtros. Tire um filtro para ver mais.
    </div>

    <p class="mt-4 text-sm text-[var(--ink-3)] max-w-3xl">
      Clique numa linha para ver os números de cada critério. Bancos e seguradoras ficam com ressalva na liquidez corrente,
      porque o balanço deles não tem esse formato. Cotações do Yahoo Finance, com atraso de alguns minutos; balanços da CVM.
    </p>
  </div>
</template>
