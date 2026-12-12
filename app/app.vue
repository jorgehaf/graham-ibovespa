<script setup lang="ts">
import { en, pt_br } from '@nuxt/ui/locale'

const { t, locale } = useI18n()
const uiLocale = computed(() => (locale.value === 'en' ? en : pt_br))
const i18nHead = useLocaleHead({ seo: false })

useHead({
  htmlAttrs: { lang: () => i18nHead.value.htmlAttrs.lang },
  title: () => t('comum.marca'),
  meta: [{ name: 'description', content: () => t('comum.descricao') }]
})
</script>

<template>
  <UApp :locale="uiLocale">
    <div class="min-h-dvh flex flex-col">
      <AppHeader />
      <main class="flex-1 w-full max-w-[1760px] mx-auto px-4 sm:px-6 lg:px-10 pb-20">
        <NuxtPage />
      </main>
      <AppFooter />
    </div>
  </UApp>
</template>
