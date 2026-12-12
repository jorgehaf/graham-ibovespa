<script setup lang="ts">
import { Bar } from 'vue-chartjs'
import {
  BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip,
  type ChartData, type ChartOptions
} from 'chart.js'
import { barrasEvolucao, type PontoHistorico } from '#shared/carteira'

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend)

const { t, idioma, fmtBRL, fmtBRLCurto, fmtMes, fmtMesLongo } = useTexto()
const props = defineProps<{ pontos: PontoHistorico[] }>()

const colorMode = useColorMode()
const palette = ref<Record<string, string>>({})
function readPalette() {
  if (!import.meta.client) return
  const cs = getComputedStyle(document.documentElement)
  palette.value = Object.fromEntries(
    ['--series-1', '--series-2', '--chart-grid', '--chart-axis', '--ink', '--ink-2', '--paper'].map(v => [v, cs.getPropertyValue(v).trim()])
  )
}
onMounted(readPalette)
watch(() => colorMode.value, () => nextTick(readPalette))

const barras = computed(() => barrasEvolucao(props.pontos))

// Azul: o patrimônio sem o ganho. Laranja, em cima: o ganho (juros e valorização).
const data = computed<ChartData<'bar'>>(() => ({
  labels: barras.value.map(b => fmtMes(b.mes)),
  datasets: [
    {
      label: t('carteira.evolucao.patrimonio'),
      data: barras.value.map(b => b.valor - b.ganho),
      backgroundColor: palette.value['--series-1'] || '#257de0',
      stack: 'a',
      maxBarThickness: 56
    },
    {
      label: t('carteira.evolucao.ganhoSerie'),
      data: barras.value.map(b => b.ganho),
      backgroundColor: palette.value['--series-2'] || '#f47230',
      // 2px na cor do fundo separando as duas partes
      borderColor: palette.value['--paper'] || '#fff',
      borderWidth: { top: 0, right: 0, bottom: 2, left: 0 },
      borderRadius: { topLeft: 4, topRight: 4 },
      borderSkipped: false,
      stack: 'a',
      maxBarThickness: 56
    }
  ]
}))

const options = computed<ChartOptions<'bar'>>(() => ({
  locale: idioma.value,
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: {
      position: 'top',
      align: 'start',
      labels: { usePointStyle: true, pointStyle: 'rectRounded', boxWidth: 12, color: palette.value['--ink-2'], font: { size: 13 } }
    },
    tooltip: {
      backgroundColor: palette.value['--paper'],
      titleColor: palette.value['--ink-2'],
      bodyColor: palette.value['--ink'],
      footerColor: palette.value['--ink'],
      borderColor: palette.value['--chart-axis'],
      borderWidth: 1,
      padding: 10,
      usePointStyle: true,
      callbacks: {
        title: items => fmtMesLongo(barras.value[items[0]!.dataIndex]!.mes),
        label: (ctx) => {
          const b = barras.value[ctx.dataIndex]!
          if (ctx.datasetIndex === 1) return ` ${t('carteira.evolucao.ganho', { valor: fmtBRL(b.ganhoReal) })}`
          return ` ${t('carteira.evolucao.semGanho', { valor: fmtBRL(b.valor - b.ganho) })}`
        },
        footer: items => t('carteira.evolucao.total', { valor: fmtBRL(barras.value[items[0]!.dataIndex]!.valor) })
      }
    }
  },
  scales: {
    x: {
      stacked: true,
      grid: { display: false },
      border: { color: palette.value['--chart-axis'] },
      ticks: { color: palette.value['--ink-2'], maxRotation: 0, autoSkip: true, font: { size: 12 } }
    },
    y: {
      stacked: true,
      beginAtZero: true,
      grid: { color: palette.value['--chart-grid'] },
      border: { display: false },
      ticks: { color: palette.value['--ink-2'], font: { size: 12 }, callback: v => fmtBRLCurto(Number(v)) }
    }
  }
}))
</script>

<template>
  <div class="h-[320px]">
    <Bar
      :data="data"
      :options="options"
      role="img"
      :aria-label="t('carteira.evolucao.grafico', { meses: barras.map(b => t('carteira.evolucao.graficoMes', { mes: fmtMes(b.mes), valor: fmtBRL(b.valor), ganho: fmtBRL(b.ganhoReal) })).join('; ') })"
    />
  </div>
</template>
