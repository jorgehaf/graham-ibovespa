<script setup lang="ts">
const config = useRuntimeConfig()
const { status, snapshot, connected } = useLive()

const state = computed(() => {
  if (config.public.demo) return { tone: 'idle', text: 'Demonstração: dados de 30/11/2026' }
  const s = status.value
  if (!connected.value && !s) return { tone: 'idle', text: 'Conectando ao servidor…' }
  if (!connected.value) return { tone: 'error', text: 'Sem conexão com o servidor local' }
  if (s?.error) return { tone: 'error', text: s.error }
  if (s?.loading) {
    const p = s.progress ? ` (${s.progress.done} de ${s.progress.total})` : ''
    return { tone: 'busy', text: `${s.message}${p}` }
  }
  const at = snapshot.value?.updatedAt
  if (s?.phase === 'open') return { tone: 'live', text: `Ao vivo, atualizado às ${fmtTime(at)}` }
  return { tone: 'idle', text: `Pregão fechado, atualizado às ${fmtTime(at)}` }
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
