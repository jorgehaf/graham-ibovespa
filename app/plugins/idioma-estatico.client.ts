/**
 * No site estático, a página inicial já chega pronta em português. Se o idioma do navegador entrar
 * antes de o Vue assumir a página, a bandeira e os links do português ficam para trás. Aqui a
 * primeira troca espera a página terminar de montar.
 */
export default defineNuxtPlugin({
  enforce: 'pre',
  setup(nuxtApp) {
    let detectado: typeof nuxtApp.$i18n.defaultLocale | undefined

    nuxtApp.hook('i18n:beforeLocaleSwitch', (troca) => {
      const { defaultLocale } = nuxtApp.$i18n
      if (!nuxtApp.payload.prerenderedAt || !nuxtApp.isHydrating || location.pathname !== '/' || troca.newLocale === defaultLocale) return
      detectado = troca.newLocale
      troca.newLocale = defaultLocale
    })

    nuxtApp.hooks.hookOnce('app:suspense:resolve', async () => {
      if (detectado) await nuxtApp.$router.replace(nuxtApp.$switchLocalePath(detectado))
    })
  }
})
