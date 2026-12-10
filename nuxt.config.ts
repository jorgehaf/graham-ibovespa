// https://nuxt.com/docs/api/configuration/nuxt-config
const isDemo = process.env.NUXT_PUBLIC_DEMO === 'true'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },

  modules: ['@nuxt/ui'],
  css: ['~/assets/css/main.css'],

  // Fontes vêm de pacotes npm (@fontsource), então tudo funciona offline.
  ui: { fonts: false },

  icon: {
    serverBundle: 'local',
    clientBundle: {
      scan: true,
      icons: [
        'lucide:check', 'lucide:x', 'lucide:minus', 'lucide:trending-up', 'lucide:chevron-down', 'lucide:chevron-up',
        'lucide:chevrons-up-down', 'lucide:search', 'lucide:sun', 'lucide:moon', 'lucide:monitor',
        'lucide:loader-circle', 'lucide:circle-alert', 'lucide:info', 'lucide:triangle-alert', 'lucide:arrow-up-down', 'lucide:rotate-ccw'
      ]
    }
  },

  app: {
    head: {
      htmlAttrs: { lang: 'pt-BR' },
      title: 'Graham na B3',
      meta: [
        { name: 'description', content: 'Triagem das ações do Ibovespa pelos critérios de Benjamin Graham, atualizando ao vivo, e backteste de 10 anos.' }
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }]
    }
  },

  runtimeConfig: {
    // Minutos entre atualizações durante o pregão (NUXT_REFRESH_MINUTES)
    refreshMinutes: 5,
    // Minutos entre atualizações com o mercado fechado (NUXT_CLOSED_REFRESH_MINUTES)
    closedRefreshMinutes: 60,
    public: {
      // true = modo demonstração, com dados fixos de 30/11/2026 (NUXT_PUBLIC_DEMO)
      demo: false
    }
  },

  nitro: {
    storage: {
      cache: { driver: 'fs', base: './.data/cache' }
    },
    prerender: isDemo
      ? { routes: ['/', '/graham', '/fiis', '/backteste', '/metodologia', '/api/screener', '/api/backtest/demo'], crawlLinks: true }
      : undefined
  },

  typescript: {
    strict: true
  }
})
