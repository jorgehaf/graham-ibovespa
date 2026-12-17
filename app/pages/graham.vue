<script setup lang="ts">
import type { Outcome, ScreenerSnapshot } from '#shared/types'

const { t, tm, setor, erroDePedido, idioma, fmtData } = useTexto()
useHead({ title: () => t('graham.titulo') })

const { data: initial, error } = await useFetch<ScreenerSnapshot>('/api/screener', { lazy: true })
const live = useLive()
const snapshot = computed(() => live.snapshot.value ?? (initial.value?.rows.length ? initial.value : null))
const rows = computed(() => snapshot.value?.rows ?? [])

// Há quantos dias cada ação está no status atual; atualiza quando a tabela muda
const { data: desde, refresh: refreshDesde } = await useFetch<Record<string, { outcome: string, since: string, fonte: 'historico' | 'registro' | 'inicio' }>>('/api/graham/status', { server: false, lazy: true })
watch(() => snapshot.value?.updatedAt, () => refreshDesde())

const search = ref('')
const outcome = ref<'todas' | Outcome>('todas')
const onlyBelowFair = ref(false)

const outcomeItems = computed(() => [
  { label: t('resultado.todos'), value: 'todas' },
  ...['aprovada', 'quase', 'reprovada', 'cara'].map(o => ({ label: t(`resultado.filtro.${o}`), value: o }))
])
const NO_SECTOR = '—'
// Subsetor da B3 (ex.: Comércio, Energia Elétrica): separa o varejo, que o setor junta com outros
const sectorOf = (r: { sector: string, subsector: string }) => r.subsector || r.sector || NO_SECTOR
// O filtro guarda o nome original da B3; na tela aparece o traduzido
const nomeSetor = (s: string) => (s === NO_SECTOR ? t('graham.filtros.semSetor') : setor(s))
const sectorItems = computed(() => [...new Set(rows.value.map(sectorOf))]
  .sort((a, b) => nomeSetor(a).localeCompare(nomeSetor(b), idioma.value)))
const sectorOptions = computed(() => sectorItems.value.map(s => ({ label: nomeSetor(s), value: s })))

// Começa com todos os setores marcados; desmarque o que não quiser ver.
// Setor que aparecer depois (nova cotação) entra marcado.
const hiddenSectors = ref<string[]>([])
const sectors = computed({
  get: () => sectorItems.value.filter(s => !hiddenSectors.value.includes(s)),
  set: (chosen: string[]) => { hiddenSectors.value = sectorItems.value.filter(s => !chosen.includes(s)) }
})
const sectorLabel = computed(() => {
  const n = sectors.value.length
  if (n === sectorItems.value.length) return t('graham.filtros.todosSetores')
  if (n === 0) return t('graham.filtros.nenhumSetor')
  if (n === 1) return nomeSetor(sectors.value[0]!)
  return t('graham.filtros.algunsSetores', { n, total: sectorItems.value.length })
})

// Ibovespa = está na carteira do dia da B3 (tem peso). Sem a carteira, mostra a bolsa toda.
const market = ref<'ibov' | 'b3'>('ibov')
const marketItems = computed(() => [
  { label: t('comum.soIbovespa'), value: 'ibov' },
  { label: t('comum.todaB3'), value: 'b3' }
])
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
const errorText = computed(() => erroDePedido(error.value))
</script>

<template>
  <div>
    <h1 class="sr-only">{{ t('graham.titulo') }}</h1>
    <div class="pt-6" />
    <div v-if="!snapshot" class="mb-6 text-[var(--ink-2)]">{{ t('graham.buscando') }}</div>
    <div v-else-if="!complete" class="mb-6 max-w-md text-sm text-[var(--ink-2)]">
      {{ loadingProgress ? t('graham.baixandoProgresso', { feito: loadingProgress.done, total: loadingProgress.total }) : t('graham.baixando') }}
      <UProgress v-if="loadingProgress" class="mt-2" :model-value="loadingProgress.done" :max="loadingProgress.total" />
    </div>

    <UAlert
      v-if="error && !snapshot"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="t('graham.erroTitulo')"
      :description="t('graham.erroTexto', { motivo: errorText })"
      class="mb-6"
    />
    <UAlert
      v-if="snapshot?.demo"
      color="neutral"
      variant="subtle"
      icon="i-lucide-info"
      :title="t('comum.demonstracao')"
      :description="t('graham.demoTexto', { data: fmtData(DEMO_DATA) })"
      class="mb-6"
    />
    <UAlert
      v-for="(w, i) in snapshot?.warnings ?? []"
      :key="i"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :description="tm(w)"
      class="mb-3"
    />

    <div class="flex flex-wrap items-center gap-3 mb-4">
      <UInput v-model="search" icon="i-lucide-search" :placeholder="t('graham.filtros.buscar')" class="w-56" :aria-label="t('graham.filtros.buscar')" />
      <USelect v-model="market" :items="marketItems" value-key="value" class="w-36" :aria-label="t('graham.filtros.mercado')" />
      <USelect v-model="outcome" :items="outcomeItems" value-key="value" class="w-48" :aria-label="t('graham.filtros.resultado')" />
      <USelectMenu
        v-model="sectors"
        :items="sectorOptions"
        value-key="value"
        multiple
        :search-input="{ placeholder: t('graham.filtros.buscarSetor') }"
        class="w-56"
        :aria-label="t('graham.filtros.setor')"
      >
        <span class="truncate">{{ sectorLabel }}</span>
        <template #content-top>
          <div class="flex gap-3 px-2.5 py-1.5 text-sm border-b border-[var(--band-edge)]">
            <button class="underline underline-offset-2" @click="hiddenSectors = []">{{ t('graham.filtros.marcarTodos') }}</button>
            <button class="underline underline-offset-2" @click="hiddenSectors = [...sectorItems]">{{ t('graham.filtros.desmarcarTodos') }}</button>
          </div>
        </template>
      </USelectMenu>
      <USwitch v-model="onlyBelowFair" :label="t('graham.filtros.abaixoDoJusto')" />
      <span class="ml-auto text-sm text-[var(--ink-3)] num">{{ t('graham.contagem', { visiveis: visible.length, total: inMarket.length }) }}</span>
    </div>

    <ScreenerTable v-if="visible.length" :rows="visible" :desde="desde ?? undefined" />
    <div v-else-if="snapshot" class="rounded-lg border border-[var(--band-edge)] p-10 text-center text-[var(--ink-2)]">
      {{ t('graham.vazio') }}
    </div>

    <p class="mt-4 text-sm text-[var(--ink-3)] max-w-3xl">
      {{ t('graham.nota') }}
    </p>
  </div>
</template>
