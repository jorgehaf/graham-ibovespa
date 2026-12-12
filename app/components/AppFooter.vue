<script setup lang="ts">
const { t } = useTexto()
</script>

<template>
  <footer class="border-t border-[var(--band-edge)] text-sm text-[var(--ink-3)]">
    <div class="max-w-[1760px] mx-auto px-4 sm:px-6 lg:px-10 py-6 flex flex-col sm:flex-row gap-2 sm:gap-6">
      <p>{{ t('rodape.fontes') }}</p>
      <p class="sm:ml-auto">{{ t('rodape.aviso') }}</p>
    </div>
  </footer>
</template>
