# Graham na B3

[Read in English](README.md)

Triagem das ações da B3 (todas ou só as do Ibovespa) pelos 7 critérios do investidor defensivo de Benjamin Graham,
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
- **Backteste:** na primeira vez, o botão baixa 10 anos de cotações oficiais da B3 (COTAHIST),
  balanços da CVM e proventos de cerca de 250 empresas: perto de 1 GB e alguns minutos. O que foi
  extraído fica no cache em disco; depois, cada teste roda na hora.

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

A versão ao vivo é para rodar localmente: ela usa endpoints não oficiais do Yahoo Finance, que costumam bloquear IPs de servidores na nuvem, e publicar esses
dados num site aberto pode ir contra os termos de uso deles.

## Idiomas

O site tem português (`/`) e inglês (`/en`). Na primeira visita segue o idioma do navegador; o
seletor com bandeiras no topo troca, e a escolha fica guardada num cookie.

- Os textos ficam em `i18n/locales/pt-BR` e `i18n/locales/en-US`, um arquivo por assunto, com as
  mesmas chaves nos dois.
- Os cálculos e o servidor não escrevem frases: devolvem uma chave e os valores, e a tela traduz e
  formata números, dinheiro e datas (`shared/msg.ts`, `shared/formato.ts`, `app/composables/useTexto.ts`).
- `npm run test` falha se faltar uma chave, uma variável ou um plural em um dos idiomas.

Para um idioma novo, copie uma das pastas, traduza os arquivos, inclua o idioma em `nuxt.config.ts`,
em `shared/formato.ts` e, para os componentes, em `app/app.vue`, e a bandeira em
`app/components/FlagIcon.vue`.

## Configuração

Copie `.env.example` para `.env` se quiser mudar algo:

| Variável | Padrão | O que faz |
| --- | --- | --- |
| `NUXT_REFRESH_MINUTES` | `5` | Minutos entre atualizações durante o pregão |
| `NUXT_CLOSED_REFRESH_MINUTES` | `60` | Minutos entre atualizações com o mercado fechado |
| `NUXT_PUBLIC_DEMO` | `false` | Liga o modo demonstração |
| `NUXT_CARTEIRA_DIR` | `dados-pessoais` | Pasta da carteira pessoal (fora do git) |

## Início: sua carteira

A página inicial mostra a sua carteira: patrimônio, ganho de cada ativo, distribuição por classe
contra a meta e a evolução dia a dia. Os dados ficam em `dados-pessoais/carteira.json`, que o
`.gitignore` deixa fora do repositório; a página vazia mostra o formato. Ações e FIIs usam a
cotação da B3, cripto e exterior o preço em dólar convertido pelo dólar do dia (Yahoo Finance), e
renda fixa em % do CDI é calculada pelo CDI diário do Banco Central (valor bruto). A cada dia que a
página abre, o total é guardado em `dados-pessoais/historico.json` para o gráfico de evolução.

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

No primeiro pregão de cada mês, o teste refaz a triagem só com o que já era público naquele dia:
cada balanço vale a partir do dia seguinte à entrega na CVM, e o valor de mercado usa o preço
oficial do dia com o número de ações da época (antes de 2020, pelo Formulário de Referência).
O universo de cada mês tem duas opções: **Só Ibovespa**, a carteira do índice naquela época,
refeita pela regra da B3 (a B3 não publica as carteiras antigas), ou **Toda a B3**, as 150
empresas mais negociadas nos 12 meses anteriores (uma classe por empresa). Nos dois casos entram
as que depois quebraram, foram compradas ou fecharam o capital.

Todo mês compra um valor fixo de cada uma das melhores que ainda não estão na carteira. Só vende
pela regra escolhida, nunca porque a ação saiu do ranking:

- **Meta de venda:** vende quando a ação sobe a meta desde a compra (padrão +10%).
- **Regra do Graham:** vende quando sobe a meta (de 50% a 100%) ou com 2 anos na carteira, no
  lucro ou no prejuízo.

O dinheiro da venda fica em caixa até a compra do mês seguinte. O resultado é comparado com
Ibovespa, CDI e poupança.

Desconta 15% de IR nos meses com vendas acima de R$ 20 mil e 0,05% por operação. O ganho é o
retorno total: preço oficial mais proventos em dinheiro reinvestidos no dia ex, corrigido pelos
desdobramentos, grupamentos e bonificações informados à B3 (um evento só vale se o preço confirmar;
um salto sem evento vale como desdobramento se a quantidade de ações na CVM confirmar). Ação que
para de negociar por um mês é vendida pelo último preço.

Limitações: numa incorporação o teste vende pelo último preço em vez de acompanhar as ações da
compradora; cisões aparecem como queda; proventos entram brutos; os números de cada balanço são os
da versão mais recente, valendo da primeira entrega; liquidez corrente histórica não entra (são 6
dos 7 critérios).

## Estrutura

```
app/       telas: Nuxt 4, Vue 3, Nuxt UI, Chart.js
server/    API, fontes de dados, cache em disco e atualização ao vivo (SSE)
shared/    critérios de Graham e motor do backteste, em TypeScript puro
i18n/      textos em português e inglês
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

- B3 (oficial): série histórica de cotações (COTAHIST), desdobramentos, grupamentos,
  bonificações e proventos em dinheiro de cada empresa, inclusive as que saíram da bolsa.
- CVM (dados abertos, oficial): demonstrações anuais e trimestrais com a data de entrega.
- Yahoo Finance: série do Ibovespa (não oficial).
- Banco Central (SGS): CDI (série 12) e poupança (série 25).

Estudo pessoal. Não é recomendação de investimento.
