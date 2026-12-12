<script setup lang="ts">
import { Pie } from 'vue-chartjs'
import { ArcElement, Chart as ChartJS, Tooltip, type ChartData, type ChartOptions } from 'chart.js'
import type { ClasseResumo } from '#shared/carteira'

ChartJS.register(ArcElement, Tooltip)

const { t, idioma, fmtBRL, fmtPct } = useTexto()
const props = defineProps<{ classes: ClasseResumo[] }>()

const colorMode = useColorMode()
const palette = ref<Record<string, string>>({})
function readPalette() {
  if (!import.meta.client) return
  const cs = getComputedStyle(document.documentElement)
  palette.value = Object.fromEntries(
    ['--series-1', '--series-2', '--series-3', '--series-4', '--series-5', '--paper', '--ink', '--ink-2', '--chart-axis']
      .map(v => [v, cs.getPropertyValue(v).trim()])
  )
}
onMounted(readPalette)
watch(() => colorMode.value, () => nextTick(readPalette))

const fatias = computed(() => props.classes.filter(c => c.valor > 0))

const data = computed<ChartData<'pie'>>(() => ({
  labels: fatias.value.map(c => t(`classes.${c.classe}`)),
  datasets: [{
    data: fatias.value.map(c => c.valor),
    backgroundColor: fatias.value.map(c => palette.value[c.color] || '#888'),
    // Espaço de 2px na cor do fundo entre as fatias
    borderColor: palette.value['--paper'] || '#fff',
    borderWidth: 2,
    hoverOffset: 6
  }]
}))

const options = computed<ChartOptions<'pie'>>(() => ({
  locale: idioma.value,
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  layout: { padding: 8 },
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: palette.value['--paper'],
      titleColor: palette.value['--ink-2'],
      bodyColor: palette.value['--ink'],
      borderColor: palette.value['--chart-axis'],
      borderWidth: 1,
      padding: 10,
      callbacks: {
        label: (ctx) => {
          const c = fatias.value[ctx.dataIndex]!
          return ` ${fmtBRL(c.valor)} (${fmtPct(c.peso, 1)})`
        }
      }
    }
  }
}))
</script>

<template>
  <div class="h-[220px]">
    <Pie
      :data="data"
      :options="options"
      role="img"
      :aria-label="t('carteira.distribuicao.grafico', { classes: fatias.map(c => `${t(`classes.${c.classe}`)} ${fmtPct(c.peso, 1)}`).join(', ') })"
    />
  </div>
</template>
