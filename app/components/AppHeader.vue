<script setup lang="ts">
const config = useRuntimeConfig()
const { t } = useTexto()
const localePath = useLocalePath()
const links = computed(() => [
  { to: localePath('index'), label: t('menu.inicio') },
  { to: localePath('graham'), label: t('menu.graham') },
  { to: localePath('fiis'), label: t('menu.fiis') },
  { to: localePath('backteste'), label: t('menu.backteste') },
  { to: localePath('metodologia'), label: t('menu.metodologia') }
])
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
    <div class="max-w-[1760px] mx-auto px-4 sm:px-6 lg:px-10 py-3 xl:py-0 xl:h-16 flex flex-wrap xl:flex-nowrap items-center gap-x-6 gap-y-2">
      <NuxtLink :to="localePath('index')" class="flex items-baseline gap-2 shrink-0">
        <span class="font-semibold text-lg tracking-tight">{{ t('comum.marca') }}</span>
      </NuxtLink>
      <nav :aria-label="t('menu.principal')" class="order-last w-full xl:order-none xl:w-auto xl:shrink-0 flex items-center gap-1 text-sm overflow-x-auto -mx-1 px-1">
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
      <div class="ml-auto min-w-0 flex items-center gap-2">
        <LiveIndicator class="hidden md:flex min-w-0" />
        <UButton
          v-if="!config.public.demo"
          size="sm"
          variant="ghost"
          color="neutral"
          icon="i-lucide-refresh-cw"
          :loading="refreshing"
          :aria-label="t('menu.atualizar')"
          @click="refresh"
        />
        <LanguageSwitch />
        <UColorModeButton size="sm" />
      </div>
    </div>
  </header>
</template>
