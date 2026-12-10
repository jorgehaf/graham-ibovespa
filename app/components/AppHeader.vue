<script setup lang="ts">
const config = useRuntimeConfig()
const links = [
  { to: '/', label: 'Início' },
  { to: '/graham', label: 'Graham' },
  { to: '/fiis', label: 'FIIs' },
  { to: '/backteste', label: 'Backteste' },
  { to: '/metodologia', label: 'Como funciona' }
]
const refreshing = ref(false)
async function refresh() {
  refreshing.value = true
  try {
    await $fetch('/api/refresh', { method: 'POST' })
  } finally {
    refreshing.value = false
  }
}
</script>

<template>
  <header class="border-b border-[var(--band-edge)]">
    <div class="max-w-[1760px] mx-auto px-4 sm:px-6 lg:px-10 py-3 sm:py-0 sm:h-16 flex flex-wrap items-center gap-x-6 gap-y-2">
      <NuxtLink to="/" class="flex items-baseline gap-2 shrink-0">
        <span class="font-semibold text-lg tracking-tight">Graham na B3</span>
      </NuxtLink>
      <nav aria-label="Principal" class="order-last w-full sm:order-none sm:w-auto flex items-center gap-1 text-sm overflow-x-auto -mx-1 px-1">
        <NuxtLink
          v-for="l in links"
          :key="l.to"
          :to="l.to"
          class="px-3 py-1.5 rounded-md whitespace-nowrap text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--band)]"
          exact-active-class="!text-[var(--ink)] bg-[var(--band)] font-medium"
        >
          {{ l.label }}
        </NuxtLink>
      </nav>
      <div class="ml-auto flex items-center gap-2">
        <LiveIndicator class="hidden md:flex" />
        <UButton
          v-if="!config.public.demo"
          size="sm"
          variant="ghost"
          color="neutral"
          icon="i-lucide-refresh-cw"
          :loading="refreshing"
          aria-label="Atualizar cotações agora"
          @click="refresh"
        />
        <UColorModeButton size="sm" />
      </div>
    </div>
  </header>
</template>
