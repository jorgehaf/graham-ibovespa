<script setup lang="ts">
import { pt_br } from '@nuxt/ui/locale'
</script>

<template>
  <UApp :locale="pt_br">
    <div class="min-h-dvh flex flex-col">
      <AppHeader />
      <main class="flex-1 w-full max-w-[1760px] mx-auto px-4 sm:px-6 lg:px-10 pb-20">
        <NuxtPage />
      </main>
      <AppFooter />
    </div>
  </UApp>
</template>
