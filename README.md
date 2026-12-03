# Graham na B3

Triagem de todas as ações da B3 pelos 7 critérios do investidor defensivo de Benjamin Graham,
atualizando sozinha durante o pregão, e um backteste de 10 anos que compara a estratégia com
Ibovespa, CDI e poupança.

![Triagem](docs/triagem.png)

![Backteste](docs/backteste.png)

## Rodar na sua máquina

Precisa de Node 20.19 ou mais novo.

```bash
npm install
npm run dev
```

Abra http://localhost:3000. Se o `npm install` reclamar de um módulo nativo faltando, apague
`node_modules` e `package-lock.json` e rode de novo.

- **Triagem:** cerca de 400 ações. As cotações aparecem em segundos. Na primeira vez, o servidor
  baixa os balanços da CVM desde 2010 (uns 250 MB em zips), o setor de cada empresa na B3 e os
  proventos no Yahoo. Leva uns 5 minutos e fica guardado em disco (balanços antigos por 30 dias,
  o resto por um dia).
- **Ao vivo:** o servidor busca as cotações a cada 5 minutos durante o pregão e de hora em hora
  fora dele, e empurra as mudanças para a tela (Server-Sent Events). O preço que mudou pisca.
- **Backteste:** na primeira vez, o botão baixa 10 anos de cerca de 75 empresas. Leva uns 6 minutos
  e também fica em `.data/`. Depois, cada teste roda na hora.

### Modo demonstração

```bash
npm run demo
```

Usa um retrato fixo de 30/11/2026, sem buscar nada na internet.

### Site estático para um subdomínio

```bash
npm run generate:demo
```

Gera `.output/public`, um site estático com o modo demonstração. Na Vercel, Netlify ou Cloudflare
Pages, use `npm run generate:demo` como comando de build e `.output/public` como pasta de saída;
depois aponte um CNAME (ex.: `graham.seudominio.com`) para o serviço.

A versão ao vivo é para rodar localmente: ela usa endpoints não oficiais do Yahoo Finance (e do
Status Invest no backteste), que costumam bloquear IPs de servidores na nuvem, e publicar esses
dados num site aberto pode ir contra os termos de uso deles.

## Configuração

Copie `.env.example` para `.env` se quiser mudar algo:

| Variável | Padrão | O que faz |
| --- | --- | --- |
| `NUXT_REFRESH_MINUTES` | `5` | Minutos entre atualizações durante o pregão |
| `NUXT_CLOSED_REFRESH_MINUTES` | `60` | Minutos entre atualizações com o mercado fechado |
| `NUXT_PUBLIC_DEMO` | `false` | Liga o modo demonstração |

## Os critérios

| # | Critério | Regra usada |
| --- | --- | --- |
| 1 | Empresa grande | Receita anual ≥ R$ 3 bi ou valor de mercado ≥ R$ 10 bi |
| 2 | Finanças sólidas | Liquidez corrente ≥ 2 (entre 1,5 e 2 é ressalva; bancos e seguradoras ficam com ressalva) |
| 3 | Lucro 10 anos | Lucro em cada um dos últimos 10 anos fechados |
| 4 | Dividendos 20 anos | Proventos em todos os últimos 20 anos (a série começa em 2008) |
| 5 | Lucro cresceu | Média dos últimos 3 anos pelo menos 1/3 maior que a de 10 anos atrás |
| 6 | P/L médio ≤ 15 | Valor de mercado ≤ 15 × lucro médio dos últimos 3 anos |
| 7 | P/VP ≤ 1,5 | Preço ≤ 1,5 × valor patrimonial |

Preço justo de Graham: √(22,5 × LPA × VPA).

## Backteste

No primeiro pregão de cada mês, o teste refaz a triagem só com o que já era público naquele dia
(trimestre conta 45 dias depois de fechar; balanço anual, a partir de 31 de março) e compara:

- **Suas regras:** compra um valor fixo de cada uma das melhores, vende quando bate a meta
  (padrão +10%) e guarda o dinheiro para o mês seguinte.
- **Graham sem meta:** fica com as 10 melhores em partes iguais e só vende quem sai do ranking.
- **Segurar:** compra as primeiras do ranking no começo e nunca vende.

Desconta 15% de IR nos meses com vendas acima de R$ 20 mil e 0,05% por operação. O P/L e o P/VP
de cada mês usam o preço sem ajuste por dividendos (Yahoo); o ganho usa o preço ajustado, então os
dividendos entram no resultado.

Limitações: as empresas são as que estão no Ibovespa hoje (quem quebrou ou saiu do índice não entra,
o que infla os resultados); o número de ações é o atual; liquidez corrente histórica não entra
(são 6 dos 7 critérios).

## Estrutura

```
app/       telas: Nuxt 4, Vue 3, Nuxt UI, Chart.js
server/    API, fontes de dados, cache em disco e atualização ao vivo (SSE)
shared/    critérios de Graham e motor do backteste, em TypeScript puro
tests/     testes (Vitest)
```

## Scripts

```bash
npm run test        # testes da lógica de Graham e do backteste
npm run typecheck   # checagem de tipos
npm run build       # build de produção (node .output/server/index.mjs)
```

## Fontes de dados

Triagem:

- B3: lista de empresas listadas e classificação setorial.
- CVM (dados abertos, oficial): cadastro (FCA), demonstrações anuais (DFP) e trimestrais (ITR),
  com lucro, receita, patrimônio, ativo e passivo circulante, número de ações e dividendos pagos.
- Yahoo Finance: cotações e proventos por ação (não oficial).

Backteste:

- B3: carteira teórica do Ibovespa.
- Status Invest: lucros, patrimônio, proventos e preços ajustados (não oficial; hoje bloqueia
  pedidos feitos fora do navegador, então o backteste ao vivo não consegue baixar o histórico).
- Yahoo Finance: preços sem ajuste por proventos (não oficial).
- Banco Central (SGS): CDI (série 12) e poupança (série 25).

Estudo pessoal. Não é recomendação de investimento.
