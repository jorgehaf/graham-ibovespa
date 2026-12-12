<script setup lang="ts">
/** Bandeira do idioma. Em SVG porque o emoji de bandeira não aparece no Windows */
defineProps<{ idioma: string }>()
</script>

<template>
  <svg viewBox="0 0 20 14" aria-hidden="true" class="w-5 h-3.5 shrink-0 rounded-[2px] ring-1 ring-[var(--band-edge)]">
    <template v-if="idioma === 'pt'">
      <rect width="20" height="14" fill="#009c3b" />
      <path d="M10 2 18 7l-8 5-8-5z" fill="#ffdf00" />
      <circle cx="10" cy="7" r="3" fill="#002776" />
      <path d="M7.3 6.3c1.8-.5 3.7 0 5.3 1" stroke="#fff" stroke-width=".6" fill="none" />
    </template>
    <template v-else-if="idioma === 'en'">
      <rect width="20" height="14" fill="#fff" />
      <path d="M0 1h20M0 3.2h20M0 5.4h20M0 7.6h20M0 9.8h20M0 12h20" stroke="#b22234" stroke-width="1.1" />
      <rect width="9" height="7.6" fill="#3c3b6e" />
      <path
        d="M1.5 1.5h1M3.5 1.5h1M5.5 1.5h1M7.5 1.5h1M2.5 3h1M4.5 3h1M6.5 3h1M1.5 4.5h1M3.5 4.5h1M5.5 4.5h1M7.5 4.5h1M2.5 6h1M4.5 6h1M6.5 6h1"
        stroke="#fff"
        stroke-width=".9"
        stroke-linecap="round"
      />
    </template>
  </svg>
</template>
