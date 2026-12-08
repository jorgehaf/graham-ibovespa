<script setup lang="ts">
import { Line } from 'vue-chartjs'
import {
  CategoryScale, Chart as ChartJS, Legend, LinearScale, LineElement, PointElement, Tooltip,
  type ChartData, type ChartOptions, type Plugin
} from 'chart.js'
import type { PontoHistorico } from '#shared/carteira'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend)

const props = defineProps<{ pontos: PontoHistorico[], mostrarInvestido?: boolean }>()

const colorMode = useColorMode()
const palette = ref<Record<string, string>>({})
function readPalette() {
  if (!import.meta.client) return
  const cs = getComputedStyle(document.documentElement)
  palette.value = Object.fromEntries(
    ['--series-1', '--ink-3', '--chart-grid', '--chart-axis', '--ink', '--ink-2', '--paper'].map(v => [v, cs.getPropertyValue(v).trim()])
  )
}
onMounted(readPalette)
watch(() => colorMode.value, () => nextTick(readPalette))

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

const data = computed<ChartData<'line'>>(() => ({
  labels: props.pontos.map(p => fmtDate(p.data)),
  datasets: [
    {
      label: 'Valor da carteira',
      data: props.pontos.map(p => p.valor),
      borderColor: palette.value['--series-1'] || '#257de0',
      backgroundColor: palette.value['--series-1'] || '#257de0',
      borderWidth: 2,
      pointRadius: 0,
      pointHoverRadius: 4,
      pointHoverBorderWidth: 2,
      pointHoverBorderColor: palette.value['--paper'] || '#fff',
      tension: 0
    },
    ...(props.mostrarInvestido === false ? [] : [{
      label: 'Quanto você colocou',
      data: props.pontos.map(p => p.investido),
      borderColor: palette.value['--ink-3'] || '#888',
      backgroundColor: palette.value['--ink-3'] || '#888',
      borderWidth: 2,
      borderDash: [5, 4],
      pointRadius: 0,
      pointHoverRadius: 4,
      tension: 0,
      stepped: true
    }])
  ]
}))

const options = computed<ChartOptions<'line'>>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: {
      position: 'top',
      align: 'start',
      labels: { usePointStyle: true, pointStyle: 'line', boxWidth: 18, color: palette.value['--ink-2'], font: { size: 13 } }
    },
    tooltip: {
      backgroundColor: palette.value['--paper'],
      titleColor: palette.value['--ink-2'],
      bodyColor: palette.value['--ink'],
      borderColor: palette.value['--chart-axis'],
      borderWidth: 1,
      padding: 10,
      usePointStyle: true,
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
      ticks: { color: palette.value['--ink-2'], maxTicksLimit: 8, maxRotation: 0, font: { size: 12 } }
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
  <div class="h-[300px]">
    <Line :data="data" :options="options" :plugins="[crosshair]" aria-label="Gráfico da evolução da carteira" role="img" />
  </div>
</template>
