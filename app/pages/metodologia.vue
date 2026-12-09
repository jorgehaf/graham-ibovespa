<script setup lang="ts">
import { CRITERIA_LABELS } from '#shared/graham'

useHead({ title: 'Como funciona: Graham na B3' })
</script>

<template>
  <article class="pt-10 max-w-3xl leading-relaxed">
    <h1 class="text-[clamp(1.8rem,3.6vw,2.6rem)] leading-[1.1] font-semibold tracking-[-0.015em]">
      Os 7 critérios do investidor defensivo, aplicados à B3
    </h1>
    <p class="mt-4 text-lg text-[var(--ink-2)]">
      Benjamin Graham listou, em O Investidor Inteligente, o que uma ação precisa ter para um investidor que não quer
      correr atrás de modismo. A triagem aplica essas regras a todas as ações negociadas na B3, com os valores corrigidos para o Brasil de hoje.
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
        É o mesmo que pedir P/L × P/VP de no máximo 22,5. O potencial mostra quanto o preço precisa subir para chegar no preço justo (negativo quando já passou dele).
      </li>
      <li>
        <strong class="text-[var(--ink)]">Superestimada</strong> quando o preço passa do preço justo de Graham (P/L × P/VP acima
        de 22,5). Não é ordem de venda: é um aviso de que o preço já está acima do que a fórmula de Graham aceita. Esse status
        vale mais que os outros: aparece mesmo que a ação passe nos demais critérios.
      </li>
      <li>
        <strong class="text-[var(--ink)]">Tempo no status</strong>: o selo ao lado do código diz há quanto tempo a ação está
        no resultado de hoje. Na primeira vez, é estimado pelo histórico mês a mês (6 dos 7 critérios, como no backteste);
        se o histórico não tem o mesmo resultado, a contagem começa no dia em que a ação apareceu aqui. Daí em diante, cada
        mudança de resultado zera a contagem.
      </li>
      <li>
        <strong class="text-[var(--ink)]">P/VP abaixo de 1</strong> quer dizer pagar menos que o patrimônio contábil.
        Não é o mesmo que "abaixo do que vale": às vezes o mercado desconta um risco real.
      </li>
    </ul>

    <h2 class="mt-10 text-xl font-semibold">De onde vêm os números</h2>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li><strong class="text-[var(--ink)]">Quem está na bolsa:</strong> a lista de empresas da B3, cruzada com o cadastro da CVM. Ficam as ações com negócio nos últimos 45 dias.</li>
      <li><strong class="text-[var(--ink)]">Balanços:</strong> dados abertos da CVM, como as empresas entregaram. Demonstrações anuais desde 2010 e o trimestre mais recente; o lucro de 12 meses soma o último ano fechado com o acumulado deste ano.</li>
      <li><strong class="text-[var(--ink)]">Cotações e proventos:</strong> Yahoo Finance, com atraso de alguns minutos. Ano sem proventos no Yahoo é conferido nos dividendos pagos do fluxo de caixa entregue à CVM.</li>
      <li><strong class="text-[var(--ink)]">Setor:</strong> classificação setorial da B3.</li>
    </ul>

    <h2 class="mt-10 text-xl font-semibold">Ao vivo</h2>
    <p class="mt-3 text-[var(--ink-2)]">
      O servidor que roda na sua máquina busca as cotações a cada 5 minutos durante o pregão (10h às 18h30) e de hora em
      hora fora dele, e manda as mudanças para a tela na hora. Balanços, setores e proventos são baixados uma vez
      por dia e guardados em disco, então o segundo início é bem mais rápido.
    </p>

    <h2 class="mt-10 text-xl font-semibold">Backteste</h2>
    <p class="mt-3 text-[var(--ink-2)]">
      No primeiro pregão de cada mês, o teste refaz a triagem só com o que já era público naquele dia. Cada balanço
      conta a partir do dia seguinte à entrega na CVM, e o valor de mercado usa o preço oficial do dia (COTAHIST da B3)
      com o número de ações da época (antes de 2020, pelo Formulário de Referência). Em "Toda a B3" entram as 150
      empresas mais negociadas nos 12 meses anteriores; em "Só Ibovespa", as que estariam na carteira do índice naquela
      época, refeita pela regra da B3 (troca em janeiro, maio e setembro, negócio em 95% dos pregões, preço de R$ 1 ou
      mais, das mais negociadas até somar 85% do volume). Nos dois casos entram as que depois quebraram, foram compradas
      ou fecharam o capital; quem para de negociar é vendido pelo último preço. O ganho soma os proventos em dinheiro e os desdobramentos informados à B3. Todo mês compra um valor fixo de cada uma das melhores que ainda não estão na carteira. Só vende pela regra escolhida, nunca porque a ação saiu do ranking:
    </p>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li><strong class="text-[var(--ink)]">Meta de venda:</strong> vende quando a ação sobe a meta desde a compra.</li>
      <li><strong class="text-[var(--ink)]">Regra do Graham:</strong> vende quando sobe a meta (de 50% a 100%) ou quando completa 2 anos na carteira, no lucro ou no prejuízo.</li>
      <li>O dinheiro da venda fica em caixa até a compra do mês seguinte. O resultado é comparado com Ibovespa, CDI e poupança.</li>
    </ul>

    <h2 class="mt-10 text-xl font-semibold">Limitações</h2>
    <ul class="mt-3 space-y-2 text-[var(--ink-2)] list-disc pl-5">
      <li>Quem é vendido por ter saído da bolsa sai pelo último preço. Numa incorporação o acionista recebe ações da compradora, que o teste não acompanha.</li>
      <li>Cisões e reduções de capital com entrega de ações aparecem como queda de preço. Proventos entram brutos, sem o IR do JCP.</li>
      <li>Os números de cada balanço são os da versão mais recente entregue à CVM, mas só valem a partir da primeira entrega. Uma reapresentação pode corrigir o passado com informação que o mercado só teve depois.</li>
      <li>Liquidez corrente histórica não entra no backteste, que usa 6 dos 7 critérios.</li>
      <li>A carteira antiga do Ibovespa é uma aproximação: a B3 também pesa o número de negócios, e aqui conta só o volume. Na triagem ao vivo, o filtro usa a carteira oficial do dia.</li>
      <li>Alguns papéis que saíram da bolsa antes de 2018 não têm o dono identificado nos dados abertos e ficam de fora (KROT3, PARC3, BRIN3, VAGR3, MLFT4, DMMO3 e CCPR3).</li>
      <li>As cotações ao vivo e a série do Ibovespa vêm do Yahoo Finance, que não tem API oficial; o endereço pode mudar e quebrar a busca. CVM e B3 são fontes oficiais.</li>
      <li>Erros de preenchimento nos balanços entregues à CVM passam para a triagem. Os mais comuns (lucro dos controladores zerado, número de ações em milhares) são corrigidos.</li>
      <li>Não é recomendação de investimento.</li>
    </ul>
  </article>
</template>
