<script setup lang="ts">
const { t, locale, locales, setLocale } = useI18n()
</script>

<template>
  <div role="group" :aria-label="t('menu.idioma')" class="shrink-0 flex items-center rounded-md border border-[var(--band-edge)] p-0.5 text-xs">
    <button
      v-for="l in locales"
      :key="l.code"
      type="button"
      class="px-2 py-1 rounded-[5px] uppercase text-[var(--ink-2)] hover:text-[var(--ink)]"
      :class="{ '!text-[var(--ink)] bg-[var(--band)] font-medium': l.code === locale }"
      :aria-pressed="l.code === locale"
      :title="l.name"
      :lang="l.language"
      @click="setLocale(l.code)"
    >
      {{ l.code }}
    </button>
  </div>
</template>
