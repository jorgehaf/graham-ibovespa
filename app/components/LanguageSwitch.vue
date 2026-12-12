<script setup lang="ts">
const { t, locale, locales, setLocale } = useI18n()
const idiomas = computed(() => locales.value.map(l => ({ label: l.name, value: l.code, lang: l.language })))
</script>

<template>
  <USelect
    :model-value="locale"
    :items="idiomas"
    value-key="value"
    size="sm"
    :content="{ align: 'end' }"
    :ui="{ base: 'shrink-0 ps-9', content: 'w-auto min-w-48', item: 'items-center gap-2.5 px-2.5 py-2 text-sm' }"
    :aria-label="t('menu.idioma')"
    @update:model-value="setLocale"
  >
    <template #leading>
      <FlagIcon :idioma="locale" />
    </template>
    <span class="text-xs uppercase">{{ locale }}</span>
    <template #item-leading="{ item }">
      <FlagIcon :idioma="item.value" />
    </template>
    <template #item-label="{ item }">
      <span :lang="item.lang">{{ item.label }}</span>
    </template>
  </USelect>
</template>
