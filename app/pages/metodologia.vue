<script setup lang="ts">
import { FII_CRITERIOS } from '#shared/fii'

const { t } = useTexto()
useHead({ title: () => t('metodologia.aba') })

// Cada item é um trecho em negrito e o texto que vem depois dele
const LEITURA = ['passa', 'precoJusto', 'cara', 'tempo', 'pvp']
const FONTES = ['bolsa', 'balancos', 'cotacoes', 'setor']
const LIMITACOES = ['incorporacao', 'cisoes', 'reapresentacao', 'liquidez', 'ibovespa', 'semDono', 'yahoo', 'preenchimento', 'recomendacao']
</script>

<template>
  <article class="pt-10 max-w-3xl leading-relaxed">
    <h1 class="text-[clamp(1.8rem,3.6vw,2.6rem)] leading-[1.1] font-semibold tracking-[-0.015em]">{{ t('metodologia.titulo') }}</h1>
    <p class="mt-4 text-lg text-[var(--ink-2)]">{{ t('metodologia.intro') }}</p>

    <ol class="mt-8 space-y-5">
      <li v-for="id in 7" :key="id" class="grid grid-cols-[2rem_1fr] gap-3">
        <span class="font-semibold text-[var(--ink-3)] num">{{ id }}.</span>
        <div>
          <h2 class="font-semibold">{{ t(`graham.criterios.c${id}.curto`) }}</h2>
          <p class="text-[var(--ink-2)]">{{ t(`graham.criterios.c${id}.longo`) }}.</p>
        </div>
      </li>
    </ol>

    <h2 class="mt-10 text-xl font-semibold">{{ t('metodologia.leitura.titulo') }}</h2>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li v-for="i in LEITURA" :key="i">
        <strong class="text-[var(--ink)]">{{ t(`metodologia.leitura.itens.${i}.titulo`) }}</strong> {{ t(`metodologia.leitura.itens.${i}.texto`) }}
      </li>
    </ul>

    <h2 class="mt-10 text-xl font-semibold">{{ t('metodologia.fontes.titulo') }}</h2>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li v-for="i in FONTES" :key="i">
        <strong class="text-[var(--ink)]">{{ t(`metodologia.fontes.itens.${i}.titulo`) }}</strong> {{ t(`metodologia.fontes.itens.${i}.texto`) }}
      </li>
    </ul>

    <h2 class="mt-10 text-xl font-semibold">{{ t('metodologia.aoVivo.titulo') }}</h2>
    <p class="mt-3 text-[var(--ink-2)]">{{ t('metodologia.aoVivo.texto') }}</p>

    <h2 class="mt-10 text-xl font-semibold">{{ t('metodologia.fiis.titulo') }}</h2>
    <p class="mt-3 text-[var(--ink-2)]">{{ t('metodologia.fiis.intro') }}</p>
    <ol class="mt-3 list-decimal pl-6 space-y-2 text-[var(--ink-2)]">
      <li v-for="id in FII_CRITERIOS" :key="id">
        <strong class="text-[var(--ink)]">{{ t(`fiis.criterios.c${id}.curto`) }}</strong>: {{ t(`metodologia.fiis.criterios.c${id}`) }}
      </li>
    </ol>
    <p class="mt-3 text-[var(--ink-2)]">{{ t('metodologia.fiis.tipo') }}</p>

    <h2 class="mt-10 text-xl font-semibold">{{ t('metodologia.backteste.titulo') }}</h2>
    <p class="mt-3 text-[var(--ink-2)]">{{ t('metodologia.backteste.texto') }}</p>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li v-for="i in ['meta', 'graham']" :key="i">
        <strong class="text-[var(--ink)]">{{ t(`metodologia.backteste.${i}.titulo`) }}</strong> {{ t(`metodologia.backteste.${i}.texto`) }}
      </li>
      <li>{{ t('metodologia.backteste.caixa') }}</li>
    </ul>

    <h2 class="mt-10 text-xl font-semibold">{{ t('metodologia.limitacoes.titulo') }}</h2>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li v-for="i in LIMITACOES" :key="i">{{ t(`metodologia.limitacoes.itens.${i}`) }}</li>
    </ul>
  </article>
</template>
