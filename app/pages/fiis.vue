<script setup lang="ts">
import { FII_TIPOS, type FiiRow, type FiiTipo } from '#shared/fii'
import type { Msg } from '#shared/msg'

const { t, tm, fmtPct } = useTexto()
useHead({ title: () => t('fiis.titulo') })

interface Resposta {
  loading: boolean
  message: Msg | null
  progress: { done: number, total: number } | null
  error: Msg | null
  rows: FiiRow[]
  semInforme: string[]
  cdi12m: number | null
  updatedAt: number | null
}

const { data, refresh } = await useFetch<Resposta>('/api/fii', { server: false, lazy: true })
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
const outcomeItems = computed(() => [
  { label: t('resultado.todos'), value: 'todas' },
  ...['aprovada', 'quase', 'reprovada'].map(o => ({ label: t(`resultado.filtro.${o}`), value: o }))
])
const tipoItems = computed(() => [
  { label: t('fiis.filtros.todosTipos'), value: 'todos' },
  ...FII_TIPOS.map(x => ({ label: t(`fiis.tipos.${x}`), value: x }))
])
const andamento = computed(() => {
  const texto = data.value?.message ? tm(data.value.message) : t('fiis.buscando')
  const p = data.value?.progress
  return p ? t('aoVivo.progresso', { texto, feito: p.done, total: p.total }) : texto
})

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
    <h1 class="sr-only">{{ t('fiis.titulo') }}</h1>
    <div class="pt-6" />

    <div v-if="carregando && !data?.error" class="mb-6 max-w-md text-sm text-[var(--ink-2)]">
      {{ andamento }}
      <UProgress v-if="data?.progress" class="mt-2" :model-value="data.progress.done" :max="data.progress.total" />
      <p class="mt-2 text-[var(--ink-3)]">{{ t('fiis.primeiraCarga') }}</p>
    </div>
    <UAlert
      v-if="data?.error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="t('fiis.erroTitulo')"
      :description="tm(data.error)"
      class="mb-6"
    />

    <div class="flex flex-wrap items-center gap-3 mb-4">
      <UInput v-model="search" icon="i-lucide-search" :placeholder="t('fiis.filtros.buscar')" class="w-56" :aria-label="t('fiis.filtros.buscar')" />
      <USelect v-model="outcome" :items="outcomeItems" value-key="value" class="w-48" :aria-label="t('fiis.filtros.resultado')" />
      <USelect v-model="tipo" :items="tipoItems" value-key="value" class="w-44" :aria-label="t('fiis.filtros.tipo')" />
      <USwitch v-model="soCarteira" :label="t('fiis.filtros.soCarteira')" />
      <span class="ml-auto text-sm text-[var(--ink-3)] num">{{ t('fiis.contagem', { visiveis: visible.length, total: rows.length }) }}</span>
      <UButton
        v-if="tabela?.personalizado"
        size="sm"
        variant="ghost"
        color="neutral"
        icon="i-lucide-rotate-ccw"
        :label="t('fiis.restaurar')"
        @click="tabela?.restaurar()"
      />
    </div>

    <FiiTable v-if="visible.length" ref="tabela" :rows="visible" />
    <div v-else-if="!carregando" class="rounded-lg border border-[var(--band-edge)] p-10 text-center text-[var(--ink-2)]">
      {{ t('fiis.vazio') }}
    </div>

    <p class="mt-4 text-sm text-[var(--ink-3)] max-w-3xl">
      {{ t('fiis.nota') }}
      <template v-if="data?.cdi12m != null">{{ t('fiis.notaPiso', { cdi: fmtPct(data.cdi12m, 1) }) }}</template>
      {{ t('fiis.notaFontes') }}
      <template v-if="data?.semInforme?.length">{{ t('fiis.notaSemInforme', { fundos: data.semInforme.join(', ') }) }}</template>
    </p>
  </div>
</template>
