<script setup lang="ts">
const config = useRuntimeConfig()
const { t, tm, fmtData, fmtHora } = useTexto()
const { status, snapshot, connected } = useLive()

const state = computed(() => {
  if (config.public.demo) return { tone: 'idle', text: t('aoVivo.demonstracao', { data: fmtData(DEMO_DATA) }) }
  const s = status.value
  if (!connected.value && !s) return { tone: 'idle', text: t('aoVivo.conectando') }
  if (!connected.value) return { tone: 'error', text: t('aoVivo.semConexao') }
  if (s?.error) return { tone: 'error', text: tm(s.error) }
  if (s?.loading) {
    const texto = tm(s.message)
    return { tone: 'busy', text: s.progress ? t('aoVivo.progresso', { texto, feito: s.progress.done, total: s.progress.total }) : texto }
  }
  const at = snapshot.value?.updatedAt
  if (s?.phase === 'open') return { tone: 'live', text: t('aoVivo.aberto', { hora: fmtHora(at) }) }
  return { tone: 'idle', text: t('aoVivo.fechado', { hora: fmtHora(at) }) }
})
</script>

<template>
  <div class="items-center gap-2 text-sm text-[var(--ink-2)] max-w-[22rem]" role="status" aria-live="polite">
    <span
      class="size-2 rounded-full shrink-0"
      :class="{
        'bg-[var(--pass)] animate-pulse motion-reduce:animate-none': state.tone === 'live',
        'bg-[var(--ink-3)]': state.tone === 'idle',
        'bg-[var(--caveat)]': state.tone === 'busy',
        'bg-[var(--fail)]': state.tone === 'error'
      }"
    />
    <span class="truncate" :title="state.text">{{ state.text }}</span>
  </div>
</template>
