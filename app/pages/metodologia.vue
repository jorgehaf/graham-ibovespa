<script setup lang="ts">
import { CRITERIA_LABELS } from '#shared/graham'

useHead({ title: 'Como funciona: Graham na B3' })
</script>

<template>
  <article class="pt-10 max-w-3xl leading-relaxed">
    <h1 class="text-[clamp(1.8rem,3.6vw,2.6rem)] leading-[1.1] font-semibold tracking-[-0.015em]">
      Os 7 critérios do investidor defensivo, aplicados ao Ibovespa
    </h1>
    <p class="mt-4 text-lg text-[var(--ink-2)]">
      Benjamin Graham listou, em O Investidor Inteligente, o que uma ação precisa ter para um investidor que não quer
      correr atrás de modismo. A triagem aplica essas regras às ações do Ibovespa, com os valores corrigidos para o Brasil de hoje.
    </p>

    <ol class="mt-8 space-y-5">
      <li v-for="id in 7" :key="id" class="grid grid-cols-[2rem_1fr] gap-3">
        <span class="font-semibold text-[var(--ink-3)] num">{{ id }}.</span>
        <div>
          <h2 class="font-semibold">{{ CRITERIA_LABELS[id]!.short }}</h2>
          <p class="text-[var(--ink-2)]">{{ CRITERIA_LABELS[id]!.long }}.</p>
        </div>
      </li>
    </ol>

    <h2 class="mt-10 text-xl font-semibold">Como ler o resultado</h2>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li>
        <strong class="text-[var(--ink)]">Passa em tudo</strong> quando nenhum critério reprova. Uma ressalva não reprova:
        é o caso de bancos e seguradoras na liquidez corrente, que não se aplica ao balanço deles.
      </li>
      <li>
        <strong class="text-[var(--ink)]">Preço justo de Graham</strong> = √(22,5 × lucro por ação × patrimônio por ação).
        É o mesmo que pedir P/L × P/VP de no máximo 22,5. O desconto mostra quanto o preço justo está acima do preço atual.
      </li>
      <li>
        <strong class="text-[var(--ink)]">P/VP abaixo de 1</strong> quer dizer pagar menos que o patrimônio contábil.
        Não é o mesmo que "abaixo do que vale": às vezes o mercado desconta um risco real.
      </li>
    </ul>

    <h2 class="mt-10 text-xl font-semibold">Ao vivo</h2>
    <p class="mt-3 text-[var(--ink-2)]">
      O servidor que roda na sua máquina busca as cotações a cada 5 minutos durante o pregão (10h às 18h30) e de hora em
      hora fora dele, e manda as mudanças para a tela na hora. Lucros e dividendos de cada empresa são baixados uma vez
      por dia e guardados na pasta .data, então o segundo início é bem mais rápido.
    </p>

    <h2 class="mt-10 text-xl font-semibold">Backteste</h2>
    <p class="mt-3 text-[var(--ink-2)]">
      No primeiro pregão de cada mês, o teste refaz a triagem só com o que já era público naquele dia: resultados
      trimestrais contam 45 dias depois do fim do trimestre e o balanço anual a partir de 31 de março. Usa o preço sem
      ajuste por dividendos para o P/L e o P/VP, e o preço ajustado para medir o ganho, então os dividendos entram no
      resultado. Compara três jeitos de investir:
    </p>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li><strong class="text-[var(--ink)]">Suas regras:</strong> compra um valor fixo de cada uma das melhores, vende quando bate a meta e guarda o dinheiro para o mês seguinte.</li>
      <li><strong class="text-[var(--ink)]">Graham sem meta:</strong> fica com as melhores do ranking em partes iguais e só vende quando a ação sai do ranking.</li>
      <li><strong class="text-[var(--ink)]">Segurar:</strong> compra as primeiras do ranking no começo e nunca vende.</li>
    </ul>

    <h2 class="mt-10 text-xl font-semibold">Limitações</h2>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li>As empresas do teste são as que estão no Ibovespa hoje. Quem quebrou ou saiu do índice não entra, e isso infla os resultados.</li>
      <li>O número de ações de cada empresa é o atual. Fusões e grandes emissões (Eletrobras, Marfrig/BRF) distorcem o passado dessas empresas.</li>
      <li>Liquidez corrente histórica não entra no backteste, que usa 6 dos 7 critérios.</li>
      <li>Status Invest e Yahoo Finance não têm API oficial; os endereços podem mudar e quebrar a busca.</li>
      <li>Não é recomendação de investimento.</li>
    </ul>
  </article>
</template>
