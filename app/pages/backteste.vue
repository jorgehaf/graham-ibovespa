<script setup lang="ts">
import type { BacktestParams, BacktestResult, HistoryStatus } from '#shared/types'

const { t, tm, erroDePedido, fmtNum, fmtBRL, fmtBRLCurto, fmtPct, fmtData, fmtMes } = useTexto()
useHead({ title: () => t('backteste.titulo') })

const config = useRuntimeConfig()
const demo = Boolean(config.public.demo)
const live = useLive()

function currentMonth(): string {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

const params = reactive<BacktestParams>({
  start: '2017-01',
  end: currentMonth(),
  capital: 100_000,
  positionSize: 10_000,
  target: 0.10,
  minScore: 4,
  excludeRetail: true,
  cashYieldsCdi: true,
  market: 'ibov',
  sellRule: 'meta'
})

// Regra do Graham: meta entre 50% e 100%, com saída em 2 anos
const sellRuleItems = computed(() => [
  { label: t('backteste.campos.regraMeta'), value: 'meta' },
  { label: t('backteste.campos.regraGraham'), value: 'graham' }
])
const marketItems = computed(() => [
  { label: t('comum.soIbovespa'), value: 'ibov' },
  { label: t('comum.todaB3'), value: 'b3' }
])
watch(() => params.sellRule, (r) => {
  if (r === 'graham') params.target = Math.min(1, Math.max(0.5, params.target))
})

const result = ref<BacktestResult | null>(null)
const running = ref(false)
const runError = ref<unknown>(null)

const { data: demoResult } = await useFetch<BacktestResult>('/api/backtest/demo', { immediate: demo })
if (demo && demoResult.value) {
  result.value = demoResult.value
  Object.assign(params, demoResult.value.params)
}

const { data: historyInitial } = await useFetch<HistoryStatus>('/api/history/status', { immediate: !demo, lazy: true })
const history = computed(() => live.history.value ?? historyInitial.value ?? null)
const historyReady = computed(() => demo || history.value?.state === 'ready')

let runWhenReady = false
async function loadHistory() {
  runWhenReady = true
  await $fetch('/api/history/load', { method: 'POST' })
}
watch(() => history.value?.state, (s) => {
  if (s === 'ready' && runWhenReady) {
    runWhenReady = false
    void run()
  }
})

async function run() {
  if (demo) return
  running.value = true
  runError.value = null
  try {
    result.value = await $fetch<BacktestResult>('/api/backtest', { method: 'POST', body: { ...params } })
  } catch (e) {
    if ((e as { statusCode?: number }).statusCode === 409) await loadHistory()
    else runError.value = e
  } finally {
    running.value = false
  }
}

const scoreItems = computed(() => [0, 1, 2, 3, 4, 5, 6].map(n => ({
  label: n === 0 ? t('backteste.campos.qualquer') : t('backteste.campos.deSeis', { v: n }), value: n
})))

const target = computed(() => result.value?.strategies.find(s => s.key === 'target') ?? null)
const bench = (k: string) => result.value?.benchmarks.find(b => b.key === k) ?? null
const startLabel = computed(() => result.value ? fmtMes(result.value.period.start) : '')
const endLabel = computed(() => result.value ? fmtMes(result.value.period.end) : '')
const years = computed(() => result.value
  ? (Date.parse(result.value.period.end) - Date.parse(result.value.period.start)) / (365.25 * 86400000)
  : 0)
const progressPct = computed(() => history.value && history.value.total ? Math.round(history.value.done / history.value.total * 100) : 0)
</script>

<template>
  <div>
    <section class="pt-10 pb-6 max-w-4xl">
      <h1 v-if="result && target" class="text-[clamp(1.8rem,3.6vw,2.9rem)] leading-[1.1] font-semibold tracking-[-0.015em]">
        {{ t('backteste.manchete', { capital: fmtBRLCurto(result.params.capital), inicio: startLabel, final: fmtBRLCurto(target.finalValue), fim: endLabel }) }}
      </h1>
      <h1 v-else class="text-[clamp(1.8rem,3.6vw,2.9rem)] leading-[1.1] font-semibold tracking-[-0.015em]">
        {{ t('backteste.mancheteVazia') }}
      </h1>
      <p class="mt-4 text-lg text-[var(--ink-2)]">
        {{ result
          ? t('backteste.comparacao', { ibov: fmtBRLCurto(bench('ibov')?.finalValue), cdi: fmtBRLCurto(bench('cdi')?.finalValue), poupanca: fmtBRLCurto(bench('poupanca')?.finalValue) })
          : t('backteste.explicacao') }}
      </p>
    </section>

    <UAlert
      v-if="demo"
      color="neutral"
      variant="subtle"
      icon="i-lucide-info"
      :title="t('comum.demonstracao')"
      :description="t('backteste.demoTexto', { inicio: startLabel, fim: endLabel })"
      class="mb-6"
    />

    <form class="rounded-lg border border-[var(--band-edge)] p-4 mb-8" @submit.prevent="run">
      <fieldset :disabled="demo" class="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-4 items-start">
        <UFormField :label="t('backteste.campos.comeco')">
          <UInput v-model="params.start" type="month" min="2017-01" :max="params.end" class="w-full" />
        </UFormField>
        <UFormField :label="t('backteste.campos.fim')">
          <UInput v-model="params.end" type="month" :min="params.start" class="w-full" />
        </UFormField>
        <UFormField :label="t('backteste.campos.capital')">
          <UInputNumber v-model="params.capital" :min="1000" :step="1000" :format-options="{ style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }" class="w-full" />
        </UFormField>
        <UFormField :label="t('backteste.campos.valorPorAcao')">
          <UInputNumber v-model="params.positionSize" :min="100" :step="500" :format-options="{ style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }" class="w-full" />
        </UFormField>
        <UFormField :label="t('backteste.campos.regra')" :help="t(params.sellRule === 'graham' ? 'backteste.campos.regraGrahamAjuda' : 'backteste.campos.regraMetaAjuda')">
          <USelect v-model="params.sellRule" :items="sellRuleItems" value-key="value" class="w-full" />
        </UFormField>
        <UFormField :label="t('backteste.campos.meta')" :help="params.sellRule === 'graham' ? t('backteste.campos.metaGrahamAjuda') : undefined">
          <UInputNumber
            v-model="params.target"
            :min="params.sellRule === 'graham' ? 0.5 : 0.01"
            :max="params.sellRule === 'graham' ? 1 : 5"
            :step="params.sellRule === 'graham' ? 0.05 : 0.01"
            :format-options="{ style: 'percent', maximumFractionDigits: 0 }"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('backteste.campos.acoes')" :help="t('backteste.campos.acoesAjuda')">
          <USelect v-model="params.market" :items="marketItems" value-key="value" class="w-full" />
        </UFormField>
        <UFormField :label="t('backteste.campos.criterios')" :help="t('backteste.campos.criteriosAjuda')">
          <USelect v-model="params.minScore" :items="scoreItems" value-key="value" class="w-full" />
        </UFormField>
        <div class="flex flex-col gap-3 pt-1 sm:pt-6">
          <USwitch v-model="params.excludeRetail" :label="t('backteste.campos.semVarejo')" />
          <USwitch v-model="params.cashYieldsCdi" :label="t('backteste.campos.caixaCdi')" />
        </div>
      </fieldset>
      <div v-if="!demo" class="mt-4 flex flex-wrap items-center gap-3">
        <UButton type="submit" :loading="running" :disabled="history?.state === 'loading'">
          {{ t(historyReady ? 'backteste.rodar' : 'backteste.baixarERodar') }}
        </UButton>
        <span v-if="history?.state === 'loading'" class="text-sm text-[var(--ink-2)] flex items-center gap-3">
          <UProgress :model-value="progressPct" class="w-40" />
          {{ tm(history.message) }}
        </span>
        <span v-else-if="!historyReady" class="text-sm text-[var(--ink-3)]">
          {{ t('backteste.primeiraVez') }}
        </span>
        <span v-else-if="history?.loadedAt" class="text-sm text-[var(--ink-3)]">{{ tm(history.message) }}</span>
      </div>
      <p v-if="runError" class="mt-3 text-sm text-[var(--fail)]">{{ erroDePedido(runError) }}</p>
      <p v-if="history?.state === 'error'" class="mt-3 text-sm text-[var(--fail)]">{{ tm(history.message) }}</p>
    </form>

    <template v-if="result">
      <section class="mb-10" :class="{ 'opacity-60 transition-opacity': running }">
        <ClientOnly>
          <BacktestChart :strategies="result.strategies" :benchmarks="result.benchmarks" />
          <template #fallback>
            <div class="h-[440px]" />
          </template>
        </ClientOnly>
      </section>

      <section class="mb-10">
        <h2 class="text-xl font-semibold mb-3">{{ t('backteste.resumo.titulo') }}</h2>
        <StrategySummary :strategies="result.strategies" :benchmarks="result.benchmarks" :capital="result.params.capital" :years="years" />
        <p class="mt-3 text-sm text-[var(--ink-3)] max-w-3xl">
          {{ t('backteste.resumo.nota') }}
        </p>
        <details class="mt-4">
          <summary class="cursor-pointer text-sm font-medium">{{ t('backteste.resumo.anoAAno') }}</summary>
          <div class="mt-3"><YearTable :strategies="result.strategies" :benchmarks="result.benchmarks" /></div>
        </details>
      </section>

      <section v-if="target" class="mb-10 grid gap-8 lg:grid-cols-2">
        <div>
          <h2 class="text-xl font-semibold mb-3">{{ t('backteste.regra.titulo') }}</h2>
          <ul class="space-y-2 text-[var(--ink-2)]">
            <i18n-t keypath="backteste.regra.operacoes" tag="li" scope="global">
              <template #compras><strong class="text-[var(--ink)] num">{{ target.buys }}</strong></template>
              <template #vendas><strong class="text-[var(--ink)] num">{{ target.sells }}</strong></template>
            </i18n-t>
            <i18n-t v-if="target.avgHoldDays" keypath="backteste.regra.meses" tag="li" scope="global">
              <template #tempo><strong class="text-[var(--ink)] num">{{ t('backteste.regra.mesesValor', { v: fmtNum(target.avgHoldDays / 21, 1) }) }}</strong></template>
            </i18n-t>
            <i18n-t keypath="backteste.regra.caixa" tag="li" scope="global">
              <template #pct><strong class="text-[var(--ink)] num">{{ fmtPct(target.avgCashPct) }}</strong></template>
            </i18n-t>
          </ul>
          <h3 v-if="target.mostBought.length" class="font-semibold mt-6 mb-2">{{ t('backteste.regra.maisCompradas') }}</h3>
          <p v-if="target.mostBought.length" class="text-[var(--ink-2)]">
            <span v-for="(m, i) in target.mostBought" :key="m.ticker">
              {{ m.ticker }} <span class="text-[var(--ink-3)] num">({{ m.count }}×)</span>{{ i < target.mostBought.length - 1 ? ', ' : '' }}
            </span>
          </p>
        </div>
        <div>
          <h2 class="text-xl font-semibold mb-3">{{ t('backteste.presas.titulo') }}</h2>
          <p v-if="!target.open.length" class="text-[var(--ink-2)]">{{ t('backteste.presas.nenhuma') }}</p>
          <div v-else class="overflow-x-auto rounded-lg border border-[var(--band-edge)]">
            <table class="ledger">
              <thead>
                <tr><th class="left">{{ t('backteste.presas.acao') }}</th><th v-if="target.open[0]?.since" class="left">{{ t('backteste.presas.desde') }}</th><th>{{ t('backteste.presas.valor') }}</th><th>{{ t('backteste.presas.resultado') }}</th></tr>
              </thead>
              <tbody>
                <tr v-for="o in target.open" :key="o.ticker" class="row !cursor-default">
                  <td class="left font-medium">{{ o.ticker }}</td>
                  <td v-if="target.open[0]?.since" class="left">{{ fmtData(o.since) }}</td>
                  <td>{{ fmtBRL(o.value, 0) }}</td>
                  <td :class="o.returnPct >= 0 ? 'text-[var(--pass)]' : 'text-[var(--fail)]'">{{ fmtPct(o.returnPct, 0, true) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section v-if="target?.trades.length" class="mb-10">
        <h2 class="text-xl font-semibold mb-3">{{ t('backteste.operacoes.titulo') }}</h2>
        <TradesTable :trades="target.trades" />
      </section>

      <section class="max-w-3xl text-sm text-[var(--ink-2)] space-y-2">
        <h2 class="text-base font-semibold text-[var(--ink)]">{{ t('backteste.notas.titulo') }}</h2>
        <p v-for="(n, i) in result.notes" :key="i">{{ tm(n) }}</p>
        <p>{{ t('backteste.notas.universo') }}</p>
        <p>{{ t('backteste.notas.criterios') }}</p>
      </section>
    </template>
  </div>
</template>
