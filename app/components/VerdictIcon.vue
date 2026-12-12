<script setup lang="ts">
import type { Verdict } from '#shared/types'

const { t } = useTexto()
const props = defineProps<{ verdict: Verdict, size?: 'sm' | 'md' }>()
const icon = computed(() => ({ pass: 'i-lucide-check', caveat: 'i-lucide-minus', fail: 'i-lucide-x' })[props.verdict])
const label = computed(() => t(`veredito.${props.verdict}`))
</script>

<template>
  <span class="verdict" :class="verdict" :aria-label="label" role="img">
    <UIcon :name="icon" class="size-3.5" />
  </span>
</template>
