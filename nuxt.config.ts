// https://nuxt.com/docs/api/configuration/nuxt-config
const isDemo = process.env.NUXT_PUBLIC_DEMO === 'true'

// Um arquivo de textos por assunto, com os mesmos nomes em cada idioma (i18n/locales)
const textos = (idioma: string) =>
  ['comum', 'carteira', 'graham', 'fiis', 'backteste', 'metodologia', 'servidor', 'setores'].map(a => `${idioma}/${a}.json`)

const paginas = ['/', '/graham', '/fiis', '/backteste', '/metodologia']
const paginasEn = ['/en', '/en/graham', '/en/fiis', '/en/backtest', '/en/methodology']

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },

  modules: ['@nuxt/ui', '@nuxtjs/i18n'],
  css: ['~/assets/css/main.css'],

  // Fontes vêm de pacotes npm (@fontsource), então tudo funciona offline.
  ui: { fonts: false },

  i18n: {
    locales: [
      { code: 'pt', language: 'pt-BR', name: 'Português (Brasil)', files: textos('pt-BR') },
      { code: 'en', language: 'en-US', name: 'English (US)', files: textos('en-US') }
    ],
    defaultLocale: 'pt',
    // Português sem prefixo, inglês em /en
    strategy: 'prefix_except_default',
    customRoutes: 'config',
    pages: {
      backteste: { pt: '/backteste', en: '/backtest' },
      metodologia: { pt: '/metodologia', en: '/methodology' }
    },
    // Na primeira visita à página inicial segue o idioma do navegador; depois, o último escolhido
    detectBrowserLanguage: { useCookie: true, cookieKey: 'idioma', redirectOn: 'root' }
  },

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
      ? { routes: [...paginas, ...paginasEn, '/api/screener', '/api/backtest/demo'], crawlLinks: true }
      : undefined
  },

  typescript: {
    strict: true
  }
})
