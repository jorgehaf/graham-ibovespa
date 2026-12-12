# Graham on B3

[Leia em português](README.pt-BR.md)

Screens the stocks on B3, the Brazilian stock exchange (all of them or only those in the Ibovespa
index), against Benjamin Graham's 7 criteria for the defensive investor, and updates itself during
the trading session. A 10-year backtest compares the strategy with the Ibovespa, the CDI (Brazil's
interbank rate) and a savings account.

![Screener](docs/screener.png)

![Backtest](docs/backtest.png)

## Run it on your machine

You need Node 20.19 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. If `npm install` complains about a missing native module, delete
`node_modules` and `package-lock.json` and run it again.

- **Screener:** about 400 stocks. Quotes show up within seconds. On the first run, the server
  downloads the financial statements filed since 2010 with the CVM, Brazil's securities regulator
  (about 250 MB of zip files), each company's sector from B3 and the dividends from Yahoo. It takes
  about 5 minutes and stays on disk (old statements for 30 days, the rest for one day).
- **Live updates:** the server fetches quotes every 5 minutes during the trading session and hourly
  outside it, and pushes the changes to the screen (Server-Sent Events). A price that changed
  flashes.
- **Backtest:** the first time, the button downloads 10 years of official B3 quotes (COTAHIST), CVM
  statements and dividends for about 250 companies: close to 1 GB and a few minutes. The extracted
  data stays in the disk cache; after that, each test runs instantly.

### Demo mode

```bash
npm run demo
```

Uses a fixed snapshot from November 30, 2026, and fetches nothing from the internet.

### Static site for a subdomain

```bash
npm run generate:demo
```

Generates `.output/public`, a static site in demo mode. On Vercel, Netlify or Cloudflare Pages, use
`npm run generate:demo` as the build command and `.output/public` as the output folder; then point a
CNAME (e.g. `graham.yourdomain.com`) to the service.

The live version is meant to run locally: it uses unofficial Yahoo Finance endpoints, which often
block cloud server IPs, and publishing that data on an open site may go against their terms of use.

## Languages

The site is in Portuguese (`/`) and English (`/en`). The first visit follows the browser's language;
the flag selector at the top switches it, and the choice is kept in a cookie.

- The texts are in `i18n/locales/pt-BR` and `i18n/locales/en-US`, one file per subject, with the same
  keys in both.
- The calculations and the server do not write sentences: they return a key and its values, and the
  screen translates and formats numbers, money and dates (`shared/msg.ts`, `shared/formato.ts`,
  `app/composables/useTexto.ts`).
- `npm run test` fails if a key, a variable or a plural is missing in one of the languages.

To add a language, copy one of the folders, translate the files, add the language to
`nuxt.config.ts`, to `shared/formato.ts` and, for the components, to `app/app.vue`, and its flag to
`app/components/FlagIcon.vue`.

## Settings

Copy `.env.example` to `.env` if you want to change anything:

| Variable | Default | What it does |
| --- | --- | --- |
| `NUXT_REFRESH_MINUTES` | `5` | Minutes between updates during the trading session |
| `NUXT_CLOSED_REFRESH_MINUTES` | `60` | Minutes between updates while the market is closed |
| `NUXT_PUBLIC_DEMO` | `false` | Turns on demo mode |
| `NUXT_CARTEIRA_DIR` | `dados-pessoais` | Folder of your personal portfolio (outside git) |

## Home: your portfolio

The home page shows your portfolio: net worth, the gain on each asset, the split by class against
the target and the day-by-day history. The data is in `dados-pessoais/carteira.json`, which
`.gitignore` keeps out of the repository; the empty page shows the format. Stocks and FIIs (Brazil's
listed real estate funds) use the B3 quote, crypto and foreign assets use the price in US dollars
converted at the day's rate (Yahoo Finance), and fixed income paid as a % of the CDI is calculated
from the Central Bank's daily CDI (gross value). Each day the page is opened, the total is saved in
`dados-pessoais/historico.json` for the history chart.

## The criteria

| # | Criterion | Rule used |
| --- | --- | --- |
| 1 | Large company | Annual revenue ≥ R$ 3 billion or market cap ≥ R$ 10 billion |
| 2 | Strong finances | Current ratio ≥ 2 (between 1.5 and 2 is a caveat; banks and insurers get a caveat) |
| 3 | 10 years of earnings | A profit in each of the last 10 full years |
| 4 | 20 years of dividends | Dividends in every one of the last 20 years (the series starts in 2008) |
| 5 | Earnings growth | Average of the last 3 years at least 1/3 higher than that of 10 years ago |
| 6 | Average P/E ≤ 15 | Market cap ≤ 15 × average earnings of the last 3 years |
| 7 | P/B ≤ 1.5 | Price ≤ 1.5 × book value |

Graham fair price: √(22.5 × EPS × BVPS).

## Backtest

On the first trading day of each month, the test reruns the screener using only what was already
public that day: each statement counts from the day after it was filed with the CVM, and market cap
uses the official price of the day with the share count at the time (before 2020, from the annual
Reference Form). There are two options for each month's universe: **Ibovespa only**, the index
portfolio at that time, rebuilt from B3's rule (B3 does not publish the old portfolios), or **All of
B3**, the 150 most traded companies of the previous 12 months (one share class per company). Both
include the ones that later went bankrupt, were acquired or went private.

Every month it buys a fixed amount of each of the top stocks not yet in the portfolio. It only sells
by the chosen rule, never because a stock dropped out of the ranking:

- **Sell target:** sells when the stock has risen by the target since it was bought (default +10%).
- **Graham's rule:** sells when it has risen by the target (50% to 100%) or after 2 years in the
  portfolio, at a gain or a loss.

Sale proceeds stay in cash until the next month's purchases. The result is compared with the
Ibovespa, the CDI and a savings account.

It deducts 15% income tax in months with sales above R$ 20,000 and 0.05% per trade. The gain is the
total return: official price plus cash dividends reinvested on the ex-date, adjusted for the splits,
reverse splits and bonus shares reported to B3 (an event only counts if the price confirms it; a jump
with no event counts as a split if the share count at the CVM confirms it). A stock that stops
trading for a month is sold at its last price.

Limitations: in a merger, the test sells at the last price instead of following the acquirer's
shares; spin-offs look like a price drop; dividends are counted gross; the figures in each statement
come from its latest version, counted from the first filing; the historical current ratio is left out
(6 of the 7 criteria are used).

## Structure

```
app/       screens: Nuxt 4, Vue 3, Nuxt UI, Chart.js
server/    API, data sources, disk cache and live updates (SSE)
shared/    Graham's criteria and the backtest engine, in plain TypeScript
i18n/      texts in Portuguese and English
tests/     tests (Vitest)
```

## Scripts

```bash
npm run test        # tests of Graham's logic and the backtest
npm run typecheck   # type check
npm run build       # production build (node .output/server/index.mjs)
```

## Data sources

Screener:

- B3: list of listed companies and sector classification.
- CVM (open data, official): company registry (FCA), annual (DFP) and quarterly (ITR) statements,
  with earnings, revenue, equity, current assets and liabilities, share count and dividends paid.
- Yahoo Finance: quotes and dividends per share (unofficial).

Backtest:

- B3 (official): historical quotes (COTAHIST), splits, reverse splits, bonus shares and cash
  dividends of each company, including those that left the exchange.
- CVM (open data, official): annual and quarterly statements with their filing dates.
- Yahoo Finance: Ibovespa series (unofficial).
- Central Bank of Brazil (SGS): CDI (series 12) and savings account (series 25).

Personal study. Not investment advice.
