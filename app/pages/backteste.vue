<script setup lang="ts">
import type { BacktestParams, BacktestResult, HistoryStatus } from '#shared/types'

useHead({ title: 'Backteste: Graham na B3 desde 2017' })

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
  rebalanceCount: 10,
  excludeRetail: true,
  cashYieldsCdi: true,
  market: 'ibov',
  sellRule: 'meta'
})

// Regra do Graham: meta entre 50% e 100%, com saída em 2 anos
const sellRuleItems = [
  { label: 'Meta de venda', value: 'meta' },
  { label: 'Graham: meta ou 2 anos', value: 'graham' }
]
watch(() => params.sellRule, (r) => {
  if (r === 'graham') params.target = Math.min(1, Math.max(0.5, params.target))
})

const result = ref<BacktestResult | null>(null)
const running = ref(false)
const runError = ref<string | null>(null)

const { data: demoResult } = await useFetch<BacktestResult>('/api/backtest/demo', { immediate: demo })
if (demo && demoResult.value) {
  result.value = demoResult.value
  Object.assign(params, demoResult.value.params)
}

const { data: historyInitial } = await useFetch<HistoryStatus>('/api/history/status', { immediate: !demo })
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
    const err = e as { statusCode?: number, message?: string, data?: { message?: string } }
    if (err.statusCode === 409) await loadHistory()
    else runError.value = err.data?.message ?? 'Não consegui rodar o backteste.'
  } finally {
    running.value = false
  }
}

const scoreItems = [0, 1, 2, 3, 4, 5, 6].map(n => ({ label: n === 0 ? 'Qualquer um' : `${n} de 6`, value: n }))

const target = computed(() => result.value?.strategies.find(s => s.key === 'target') ?? null)
const rebalance = computed(() => result.value?.strategies.find(s => s.key === 'rebalance') ?? null)
const hold = computed(() => result.value?.strategies.find(s => s.key === 'hold') ?? null)
const bench = (k: string) => result.value?.benchmarks.find(b => b.key === k) ?? null
const startLabel = computed(() => result.value ? monthLabelLong(result.value.period.start.slice(0, 7)) : '')
const endLabel = computed(() => result.value ? monthLabelLong(result.value.period.end.slice(0, 7)) : '')
const years = computed(() => result.value
  ? (Date.parse(result.value.period.end) - Date.parse(result.value.period.start)) / (365.25 * 86400000)
  : 0)
const progressPct = computed(() => history.value && history.value.total ? Math.round(history.value.done / history.value.total * 100) : 0)
</script>

<template>
  <div>
    <section class="pt-10 pb-6 max-w-4xl">
      <h1 v-if="result && target" class="text-[clamp(1.8rem,3.6vw,2.9rem)] leading-[1.1] font-semibold tracking-[-0.015em]">
        {{ fmtMoneyShort(result.params.capital) }} em {{ startLabel }} seguindo as suas regras viraram
        {{ fmtMoneyShort(target.finalValue) }} em {{ endLabel }}.
      </h1>
      <h1 v-else class="text-[clamp(1.8rem,3.6vw,2.9rem)] leading-[1.1] font-semibold tracking-[-0.015em]">
        E se você tivesse seguido o Graham desde 2017?
      </h1>
      <p class="mt-4 text-lg text-[var(--ink-2)]">
        <template v-if="result">
          No mesmo período, o Ibovespa virou {{ fmtMoneyShort(bench('ibov')?.finalValue) }}, o CDI {{ fmtMoneyShort(bench('cdi')?.finalValue) }}
          e a poupança {{ fmtMoneyShort(bench('poupanca')?.finalValue) }}.
          <template v-if="rebalance && rebalance.finalValue > (target?.finalValue ?? 0)">
            Sem a meta de venda, trocando a carteira todo mês, seria {{ fmtMoneyShort(rebalance.finalValue) }}.
          </template>
        </template>
        <template v-else>
          Todo mês o teste refaz a triagem só com os balanços que já tinham saído, compra as melhores, vende quando batem a meta
          e compara com Ibovespa, CDI e poupança.
        </template>
      </p>
    </section>

    <UAlert
      v-if="demo"
      color="neutral"
      variant="subtle"
      icon="i-lucide-info"
      title="Demonstração"
      description="Resultado fixo do teste de jan/2017 a nov/2026 com os parâmetros padrão. Rode o projeto na sua máquina para testar outras regras."
      class="mb-6"
    />

    <form class="rounded-lg border border-[var(--band-edge)] p-4 mb-8" @submit.prevent="run">
      <fieldset :disabled="demo" class="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-4 items-start">
        <UFormField label="Começo">
          <UInput v-model="params.start" type="month" min="2017-01" :max="params.end" class="w-full" />
        </UFormField>
        <UFormField label="Fim">
          <UInput v-model="params.end" type="month" :min="params.start" class="w-full" />
        </UFormField>
        <UFormField label="Capital inicial">
          <UInputNumber v-model="params.capital" :min="1000" :step="1000" :format-options="{ style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }" class="w-full" />
        </UFormField>
        <UFormField label="Valor por ação">
          <UInputNumber v-model="params.positionSize" :min="100" :step="500" :format-options="{ style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }" class="w-full" />
        </UFormField>
        <UFormField label="Regra de venda" :help="params.sellRule === 'graham' ? 'Vende na meta ou com 2 anos, no lucro ou no prejuízo' : 'Vende só quando bate a meta'">
          <USelect v-model="params.sellRule" :items="sellRuleItems" value-key="value" class="w-full" />
        </UFormField>
        <UFormField label="Meta de venda" :help="params.sellRule === 'graham' ? 'De 50% a 100%' : undefined">
          <UInputNumber
            v-model="params.target"
            :min="params.sellRule === 'graham' ? 0.5 : 0.01"
            :max="params.sellRule === 'graham' ? 1 : 5"
            :step="params.sellRule === 'graham' ? 0.05 : 0.01"
            :format-options="{ style: 'percent', maximumFractionDigits: 0 }"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Ações" help="Ibovespa de cada época ou as 150 mais negociadas">
          <USelect v-model="params.market" :items="[{ label: 'Só Ibovespa', value: 'ibov' }, { label: 'Toda a B3', value: 'b3' }]" value-key="value" class="w-full" />
        </UFormField>
        <UFormField label="Critérios mínimos" help="Dos 6 que dá para checar no passado">
          <USelect v-model="params.minScore" :items="scoreItems" value-key="value" class="w-full" />
        </UFormField>
        <UFormField label="Ações sem meta" help="Na carteira que troca todo mês">
          <UInputNumber v-model="params.rebalanceCount" :min="1" :max="40" class="w-full" />
        </UFormField>
        <div class="flex flex-col gap-3 pt-1 sm:pt-6">
          <USwitch v-model="params.excludeRetail" label="Sem varejo e aéreas" />
          <USwitch v-model="params.cashYieldsCdi" label="Caixa rende CDI" />
        </div>
      </fieldset>
      <div v-if="!demo" class="mt-4 flex flex-wrap items-center gap-3">
        <UButton type="submit" :loading="running" :disabled="history?.state === 'loading'">
          {{ historyReady ? 'Rodar backteste' : 'Baixar histórico e rodar' }}
        </UButton>
        <span v-if="history?.state === 'loading'" class="text-sm text-[var(--ink-2)] flex items-center gap-3">
          <UProgress :model-value="progressPct" class="w-40" />
          {{ history.message }}
        </span>
        <span v-else-if="!historyReady" class="text-sm text-[var(--ink-3)]">
          Na primeira vez são baixados 10 anos de cerca de 75 empresas. Leva uns 6 minutos; depois fica guardado na pasta .data.
        </span>
        <span v-else-if="history?.loadedAt" class="text-sm text-[var(--ink-3)]">{{ history.message }}</span>
      </div>
      <p v-if="runError" class="mt-3 text-sm text-[var(--fail)]">{{ runError }}</p>
      <p v-if="history?.state === 'error'" class="mt-3 text-sm text-[var(--fail)]">{{ history.message }}</p>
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
        <h2 class="text-xl font-semibold mb-3">Resultado de cada jeito de investir</h2>
        <StrategySummary :strategies="result.strategies" :benchmarks="result.benchmarks" :capital="result.params.capital" :years="years" />
        <p class="mt-3 text-sm text-[var(--ink-3)] max-w-3xl">
          As estratégias já descontam IR (15% nos meses com vendas acima de R$ 20 mil) e 0,05% de custo por operação.
          Ibovespa e CDI aparecem sem imposto. "Segurar" compra as primeiras da lista no começo e nunca vende.
        </p>
        <details class="mt-4">
          <summary class="cursor-pointer text-sm font-medium">Ver os valores ano a ano</summary>
          <div class="mt-3"><YearTable :strategies="result.strategies" :benchmarks="result.benchmarks" /></div>
        </details>
      </section>

      <section v-if="target" class="mb-10 grid gap-8 lg:grid-cols-2">
        <div>
          <h2 class="text-xl font-semibold mb-3">Como foi a sua regra</h2>
          <ul class="space-y-2 text-[var(--ink-2)]">
            <li><strong class="text-[var(--ink)] num">{{ target.buys }}</strong> compras e <strong class="text-[var(--ink)] num">{{ target.sells }}</strong> vendas.</li>
            <li v-if="target.avgHoldDays">Em média, <strong class="text-[var(--ink)] num">{{ fmtNum(target.avgHoldDays / 21, 1) }} meses</strong> até bater a meta.</li>
            <li><strong class="text-[var(--ink)] num">{{ fmtPct(target.avgCashPct) }}</strong> do dinheiro ficou em caixa, em média, esperando a próxima compra.</li>
            <li v-if="hold">Comprar as primeiras e nunca vender daria {{ fmtMoneyShort(hold.finalValue) }}.</li>
          </ul>
          <h3 v-if="target.mostBought.length" class="font-semibold mt-6 mb-2">Mais compradas</h3>
          <p v-if="target.mostBought.length" class="text-[var(--ink-2)]">
            <span v-for="(m, i) in target.mostBought" :key="m.ticker">
              {{ m.ticker }} <span class="text-[var(--ink-3)] num">({{ m.count }}×)</span>{{ i < target.mostBought.length - 1 ? ', ' : '' }}
            </span>
          </p>
        </div>
        <div>
          <h2 class="text-xl font-semibold mb-3">Ficaram presas no fim</h2>
          <p v-if="!target.open.length" class="text-[var(--ink-2)]">Nenhuma: tudo bateu a meta.</p>
          <div v-else class="overflow-x-auto rounded-lg border border-[var(--band-edge)]">
            <table class="ledger">
              <thead>
                <tr><th class="left">Ação</th><th v-if="target.open[0]?.since" class="left">Desde</th><th>Valor hoje</th><th>Resultado</th></tr>
              </thead>
              <tbody>
                <tr v-for="o in target.open" :key="o.ticker" class="row !cursor-default">
                  <td class="left font-medium">{{ o.ticker }}</td>
                  <td v-if="target.open[0]?.since" class="left">{{ fmtDate(o.since) }}</td>
                  <td>{{ fmtBRL(o.value, 0) }}</td>
                  <td :class="o.returnPct >= 0 ? 'text-[var(--pass)]' : 'text-[var(--fail)]'">{{ fmtPct(o.returnPct, 0, true) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section v-if="target?.trades.length" class="mb-10">
        <h2 class="text-xl font-semibold mb-3">Todas as operações da sua regra</h2>
        <TradesTable :trades="target.trades" />
      </section>

      <section class="max-w-3xl text-sm text-[var(--ink-2)] space-y-2">
        <h2 class="text-base font-semibold text-[var(--ink)]">Antes de levar a sério</h2>
        <p v-for="n in result.notes" :key="n">{{ n }}</p>
        <p>
          Cada mês usa as empresas daquela época, inclusive as que depois quebraram ou saíram da bolsa. A carteira do
          Ibovespa de cada época é refeita pela regra do índice, porque a B3 não publica as antigas. Compare as estratégias
          entre si, mais do que o valor final.
        </p>
        <p>Liquidez corrente histórica não entra no teste: são 6 dos 7 critérios. Passado não garante futuro.</p>
      </section>
    </template>
  </div>
</template>
