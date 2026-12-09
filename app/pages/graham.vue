<script setup lang="ts">
import type { Outcome, ScreenerSnapshot } from '#shared/types'

useHead({ title: 'Triagem Graham das ações da B3' })

const { data: initial, error } = await useFetch<ScreenerSnapshot>('/api/screener')
const live = useLive()
const snapshot = computed(() => live.snapshot.value ?? (initial.value?.rows.length ? initial.value : null))
const rows = computed(() => snapshot.value?.rows ?? [])

// Há quantos dias cada ação está no status atual; atualiza quando a tabela muda
const { data: desde, refresh: refreshDesde } = await useFetch<Record<string, { outcome: string, since: string, fonte: 'historico' | 'registro' | 'inicio' }>>('/api/graham/status', { server: false })
watch(() => snapshot.value?.updatedAt, () => refreshDesde())

const search = ref('')
const outcome = ref<'todas' | Outcome>('todas')
const onlyBelowFair = ref(false)

const outcomeItems = [
  { label: 'Todos os resultados', value: 'todas' },
  { label: 'Passam em tudo', value: 'aprovada' },
  { label: 'Falham em 1', value: 'quase' },
  { label: 'Falham em 2 ou mais', value: 'reprovada' },
  { label: 'Superestimadas', value: 'cara' }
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

// Ibovespa = está na carteira do dia da B3 (tem peso). Sem a carteira, mostra a bolsa toda.
const market = ref<'ibov' | 'b3'>('ibov')
const marketItems = [
  { label: 'Só Ibovespa', value: 'ibov' },
  { label: 'Toda a B3', value: 'b3' }
]
const hasIbov = computed(() => rows.value.some(r => r.weight != null))
const inMarket = computed(() => (market.value === 'ibov' && hasIbov.value ? rows.value.filter(r => r.weight != null) : rows.value))

const scope = computed(() => inMarket.value.filter(r => !hiddenSectors.value.includes(sectorOf(r))))

const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  return scope.value.filter(r =>
    (!q || r.ticker.toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
    && (outcome.value === 'todas' || r.outcome === outcome.value)
    && (!onlyBelowFair.value || (r.upside ?? -1) > 0)
  )
})
const complete = computed(() => scope.value.every(r => r.complete))
const loadingProgress = computed(() => live.status.value?.loading ? live.status.value.progress : null)
const errorText = computed(() => (error.value?.data as { message?: string } | undefined)?.message ?? error.value?.message ?? '')
</script>

<template>
  <div>
    <h1 class="sr-only">Triagem Graham das ações da B3</h1>
    <div class="pt-6" />
    <div v-if="!snapshot" class="mb-6 text-[var(--ink-2)]">Buscando as cotações da B3…</div>
    <div v-else-if="!complete" class="mb-6 max-w-md text-sm text-[var(--ink-2)]">
      Baixando o histórico de lucros e dividendos de cada empresa, uma vez por dia
      <template v-if="loadingProgress">({{ loadingProgress.done }} de {{ loadingProgress.total }})</template>.
      <UProgress v-if="loadingProgress" class="mt-2" :model-value="loadingProgress.done" :max="loadingProgress.total" />
    </div>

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
      <USelect v-model="market" :items="marketItems" value-key="value" class="w-36" aria-label="Ibovespa ou toda a B3" />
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
      <span class="ml-auto text-sm text-[var(--ink-3)] num">{{ visible.length }} de {{ inMarket.length }} ações</span>
    </div>

    <ScreenerTable v-if="visible.length" :rows="visible" :desde="desde ?? undefined" />
    <div v-else-if="snapshot" class="rounded-lg border border-[var(--band-edge)] p-10 text-center text-[var(--ink-2)]">
      Nenhuma ação com esses filtros. Tire um filtro para ver mais.
    </div>

    <p class="mt-4 text-sm text-[var(--ink-3)] max-w-3xl">
      Clique numa linha para ver os números de cada critério. Bancos e seguradoras ficam com ressalva na liquidez corrente,
      porque o balanço deles não tem esse formato. Cotações do Yahoo Finance, com atraso de alguns minutos; balanços da CVM.
    </p>
  </div>
</template>
