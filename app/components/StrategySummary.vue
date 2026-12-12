<script setup lang="ts">
import type { BenchmarkResult, StrategyResult } from '#shared/types'

const { t, tm, fmtBRL, fmtPct } = useTexto()
const props = defineProps<{ strategies: StrategyResult[], benchmarks: BenchmarkResult[], capital: number, years: number }>()

const colorOf: Record<string, string | null> = {
  target: '--series-1', ibov: '--series-3', cdi: '--series-4', poupanca: '--series-5'
}

const rows = computed(() => [
  ...props.strategies.map(s => ({
    key: s.key, label: tm(s.label), final: s.finalValue, ret: s.totalReturn, cagr: s.cagr as number | null,
    dd: s.maxDrawdown, taxes: s.taxes as number | null
  })),
  ...props.benchmarks.map(b => ({
    key: b.key, label: t(`backteste.indices.${b.key}`), final: b.finalValue, ret: b.totalReturn,
    cagr: props.years > 0 ? Math.pow(b.finalValue / props.capital, 1 / props.years) - 1 : null,
    dd: b.maxDrawdown, taxes: null as number | null
  }))
])
</script>

<template>
  <div class="overflow-x-auto rounded-lg border border-[var(--band-edge)]">
    <table class="ledger">
      <thead>
        <tr>
          <th class="left">{{ t('backteste.resumo.como') }}</th>
          <th>{{ t('backteste.resumo.valorFinal') }}</th>
          <th>{{ t('backteste.resumo.retorno') }}</th>
          <th>{{ t('backteste.resumo.aoAno') }}</th>
          <th :title="t('backteste.resumo.maiorQuedaDica')">{{ t('backteste.resumo.maiorQueda') }}</th>
          <th :title="t('backteste.resumo.irDica')">{{ t('backteste.resumo.ir') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.key" class="row !cursor-default">
          <td class="left">
            <span class="inline-flex items-center gap-2">
              <span
                class="inline-block w-4 h-0.5 rounded-full"
                :style="colorOf[r.key] ? { background: `var(${colorOf[r.key]})` } : { background: 'transparent', borderTop: '2px dashed var(--ink-3)' }"
              />
              <span :class="r.key === 'target' ? 'font-semibold' : ''">{{ r.label }}</span>
            </span>
          </td>
          <td :class="r.key === 'target' ? 'font-semibold' : ''">{{ fmtBRL(r.final, 0) }}</td>
          <td>{{ fmtPct(r.ret, 0, true) }}</td>
          <td>{{ r.cagr == null ? '—' : fmtPct(r.cagr, 1) }}</td>
          <td>{{ r.dd > 0.0005 ? `−${fmtPct(r.dd, 0)}` : '—' }}</td>
          <td>{{ r.taxes == null ? '—' : fmtBRL(r.taxes, 0) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
