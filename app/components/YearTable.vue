<script setup lang="ts">
import type { BenchmarkResult, StrategyResult } from '#shared/types'

/** A versão em tabela do gráfico: valor da carteira no fim de cada ano. */
const props = defineProps<{ strategies: StrategyResult[], benchmarks: BenchmarkResult[] }>()

const columns = computed(() => [
  ...props.strategies.filter(s => s.curve.length).map(s => ({ key: s.key, label: s.key === 'target' ? 'Suas regras' : s.key === 'rebalance' ? 'Sem meta' : 'Segurar', curve: s.curve })),
  ...props.benchmarks.map(b => ({ key: b.key, label: b.label, curve: b.curve }))
])

const years = computed(() => {
  const curve = columns.value[0]?.curve ?? []
  const out: { label: string, index: number }[] = []
  // O valor do primeiro pregão de janeiro é o fechamento do ano anterior
  curve.forEach((p, i) => {
    const prev = curve[i - 1]
    if (prev && prev.date.slice(0, 4) !== p.date.slice(0, 4)) out.push({ label: `Fim de ${prev.date.slice(0, 4)}`, index: i })
  })
  if (curve.length) out.push({ label: `Em ${fmtDate(curve.at(-1)!.date)}`, index: curve.length - 1 })
  return out
})
</script>

<template>
  <div class="overflow-x-auto rounded-lg border border-[var(--band-edge)]">
    <table class="ledger">
      <thead>
        <tr>
          <th class="left">Quando</th>
          <th v-for="c in columns" :key="c.key">{{ c.label }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="y in years" :key="y.label" class="row !cursor-default">
          <td class="left">{{ y.label }}</td>
          <td v-for="c in columns" :key="c.key">{{ fmtBRL(c.curve[y.index]?.value, 0) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
