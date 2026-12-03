<script setup lang="ts">
import { Line } from 'vue-chartjs'
import {
  CategoryScale, Chart as ChartJS, Legend, LinearScale, LineElement, PointElement, Tooltip,
  type ChartData, type ChartOptions, type Plugin
} from 'chart.js'
import type { BenchmarkResult, StrategyResult } from '#shared/types'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend)

const props = defineProps<{ strategies: StrategyResult[], benchmarks: BenchmarkResult[] }>()

interface ChartSeries { key: string, name: string, values: number[], colorVar: string }

/** Ordem fixa das cores: a cor acompanha a série, nunca a posição. */
const series = computed<ChartSeries[]>(() => {
  const s = (k: string) => props.strategies.find(x => x.key === k)
  const b = (k: string) => props.benchmarks.find(x => x.key === k)
  const list: (ChartSeries | null)[] = [
    s('target') ? { key: 'target', name: 'Suas regras (vende com a meta)', values: s('target')!.curve.map(p => p.value), colorVar: '--series-1' } : null,
    s('rebalance')?.curve.length ? { key: 'rebalance', name: 'Graham sem meta (troca mensal)', values: s('rebalance')!.curve.map(p => p.value), colorVar: '--series-2' } : null,
    b('ibov') ? { key: 'ibov', name: 'Ibovespa', values: b('ibov')!.curve.map(p => p.value), colorVar: '--series-3' } : null,
    b('cdi') ? { key: 'cdi', name: 'CDI', values: b('cdi')!.curve.map(p => p.value), colorVar: '--series-4' } : null,
    b('poupanca') ? { key: 'poupanca', name: 'Poupança', values: b('poupanca')!.curve.map(p => p.value), colorVar: '--series-5' } : null
  ]
  return list.filter((x): x is ChartSeries => x !== null)
})

const labels = computed(() => (props.strategies[0]?.curve ?? props.benchmarks[0]?.curve ?? []).map((p, i, arr) =>
  i === arr.length - 1 ? fmtDate(p.date) : fmtMonth(p.date)))

const colorMode = useColorMode()
const palette = ref<Record<string, string>>({})
function readPalette() {
  if (!import.meta.client) return
  const cs = getComputedStyle(document.documentElement)
  const get = (v: string) => cs.getPropertyValue(v).trim()
  palette.value = Object.fromEntries(
    ['--series-1', '--series-2', '--series-3', '--series-4', '--series-5', '--chart-grid', '--chart-axis', '--ink', '--ink-2', '--paper']
      .map(v => [v, get(v)])
  )
}
onMounted(readPalette)
watch(() => colorMode.value, () => nextTick(readPalette))

// Linha vertical que acompanha o mouse (acha a data, não a linha)
const crosshair: Plugin<'line'> = {
  id: 'crosshair',
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements?.()
    if (!active?.length) return
    const x = active[0]!.element.x
    const { top, bottom } = chart.chartArea
    const ctx = chart.ctx
    ctx.save()
    ctx.strokeStyle = palette.value['--chart-axis'] || '#999'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, top)
    ctx.lineTo(x, bottom)
    ctx.stroke()
    ctx.restore()
  }
}

// Rótulo só no fim da série principal (as outras ficam na legenda e na tabela)
const endLabel: Plugin<'line'> = {
  id: 'endLabel',
  afterDatasetsDraw(chart) {
    const meta = chart.getDatasetMeta(0)
    const last = meta?.data?.[meta.data.length - 1]
    const value = series.value[0]?.values.at(-1)
    if (!last || value == null || meta.hidden) return
    const ctx = chart.ctx
    ctx.save()
    ctx.font = '600 13px "IBM Plex Sans", system-ui, sans-serif'
    ctx.fillStyle = palette.value['--ink'] || '#111'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'bottom'
    ctx.fillText(fmtMoneyShort(value), last.x - 6, last.y - 8)
    ctx.restore()
  }
}

const data = computed<ChartData<'line'>>(() => ({
  labels: labels.value,
  datasets: series.value.map(s => ({
    label: s.name,
    data: s.values,
    borderColor: palette.value[s.colorVar] || '#888',
    backgroundColor: palette.value[s.colorVar] || '#888',
    borderWidth: 2,
    pointRadius: 0,
    pointHoverRadius: 4,
    pointHoverBorderWidth: 2,
    pointHoverBorderColor: palette.value['--paper'] || '#fff',
    tension: 0,
    borderJoinStyle: 'round' as const,
    borderCapStyle: 'round' as const
  }))
}))

const options = computed<ChartOptions<'line'>>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  interaction: { mode: 'index', intersect: false },
  layout: { padding: { top: 24, right: 8 } },
  plugins: {
    legend: {
      position: 'top',
      align: 'start',
      labels: {
        usePointStyle: true,
        pointStyle: 'line',
        boxWidth: 18,
        color: palette.value['--ink-2'],
        font: { family: '"IBM Plex Sans", system-ui, sans-serif', size: 13 }
      }
    },
    tooltip: {
      backgroundColor: palette.value['--paper'],
      titleColor: palette.value['--ink-2'],
      bodyColor: palette.value['--ink'],
      borderColor: palette.value['--chart-axis'],
      borderWidth: 1,
      padding: 10,
      usePointStyle: true,
      boxWidth: 14,
      bodyFont: { family: '"IBM Plex Sans", system-ui, sans-serif', size: 13, weight: 500 },
      titleFont: { family: '"IBM Plex Sans", system-ui, sans-serif', size: 12 },
      callbacks: {
        label: ctx => ` ${fmtBRL(ctx.parsed.y, 0)}  ${ctx.dataset.label}`,
        labelPointStyle: () => ({ pointStyle: 'line', rotation: 0 })
      }
    }
  },
  scales: {
    x: {
      grid: { display: false },
      border: { color: palette.value['--chart-axis'] },
      ticks: { color: palette.value['--ink-2'], maxTicksLimit: 11, maxRotation: 0, font: { size: 12 } }
    },
    y: {
      grid: { color: palette.value['--chart-grid'] },
      border: { display: false },
      ticks: { color: palette.value['--ink-2'], font: { size: 12 }, callback: v => fmtMoneyShort(Number(v)) }
    }
  }
}))
</script>

<template>
  <div class="h-[440px]">
    <Line :data="data" :options="options" :plugins="[crosshair, endLabel]" aria-label="Gráfico da evolução da carteira" role="img" />
  </div>
</template>
