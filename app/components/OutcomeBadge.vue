<script setup lang="ts">
import type { Outcome } from '#shared/types'

const props = defineProps<{ outcome: Outcome, failures: number }>()
const text = computed(() => {
  if (props.outcome === 'cara') return 'Hora de vender'
  if (props.outcome === 'aprovada') return 'Passa em tudo'
  if (props.outcome === 'quase') return 'Falha em 1'
  return `Falha em ${props.failures}`
})
const icon = computed(() => ({ aprovada: 'i-lucide-check', quase: 'i-lucide-minus', reprovada: 'i-lucide-x', cara: 'i-lucide-trending-down' })[props.outcome])
</script>

<template>
  <span class="outcome" :class="outcome">
    <UIcon :name="icon" class="size-3.5" />
    {{ text }}
  </span>
</template>
