<script setup lang="ts">
import type { Outcome } from '#shared/types'

const { t } = useTexto()
const props = defineProps<{ outcome: Outcome, failures: number }>()
const text = computed(() => {
  if (props.outcome === 'cara') return t('resultado.cara')
  if (props.outcome === 'aprovada') return t('resultado.aprovada')
  return t('resultado.falha', { n: props.failures })
})
const icon = computed(() => ({ aprovada: 'i-lucide-check', quase: 'i-lucide-minus', reprovada: 'i-lucide-x', cara: 'i-lucide-trending-up' })[props.outcome])
</script>

<template>
  <span class="outcome" :class="outcome">
    <UIcon :name="icon" class="size-3.5" />
    {{ text }}
  </span>
</template>
