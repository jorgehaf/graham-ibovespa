<script setup lang="ts">
import type { CriterionId, ScreenerRow, Verdict } from '#shared/types'
import { CRITERIA_LABELS, compareRows } from '#shared/graham'

const props = defineProps<{ rows: ScreenerRow[], desde?: Record<string, { outcome: string, since: string, fonte: 'historico' | 'registro' | 'inicio' }> }>()

const OUTCOME_TEXTO: Record<string, string> = { aprovada: 'Passa em tudo', quase: 'Falha em 1', reprovada: 'Falha em 2 ou mais', cara: 'Superestimada' }
const hojeIso = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })).toLocaleDateString('sv-SE')
/** Dias corridos no status atual; só quando o registro é do mesmo status da linha */
function diasNoStatus(r: ScreenerRow): { dias: number, dica: string } | null {
  const d = props.desde?.[r.ticker]
  if (!d || d.outcome !== r.outcome) return null
  const dias = Math.max(0, Math.round((Date.parse(hojeIso()) - Date.parse(d.since)) / 86_400_000))
  const quando = d.fonte === 'historico'
    ? `desde ${fmtMonthLong(d.since)} (estimado pelo histórico mês a mês)`
    : d.fonte === 'inicio'
      ? `contando desde ${fmtDate(d.since)}: o histórico não tem o mesmo status para estimar antes`
      : `desde ${fmtDate(d.since)}`
  return { dias, dica: `${OUTCOME_TEXTO[r.outcome]} ${quando}` }
}
function fmtMonthLong(iso: string) {
  const m = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
  return `${m[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`
}
function fmtDias(n: number) {
  if (n < 1) return 'hoje'
  if (n < 60) return `${n} ${n === 1 ? 'dia' : 'dias'}`
  if (n < 730) return `${Math.round(n / 30.4)} meses`
  return `${(n / 365.25).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} anos`
}

type NumKey = 'pl' | 'pvp' | 'plTimesPvp' | 'price' | 'fairPrice' | 'upside'
type CritKey = `c${CriterionId}`
type SortKey = 'default' | 'ticker' | 'sector' | NumKey | CritKey
const sortKey = ref<SortKey>('default')
const sortDir = ref<'asc' | 'desc'>('asc')

// Primeiro clique: o potencial começa do maior; o resto, do menor
function setSort(k: SortKey) {
  if (sortKey.value === k) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else {
    sortKey.value = k
    sortDir.value = k === 'upside' ? 'desc' : 'asc'
  }
}

const critKey = (id: number) => `c${id}` as CritKey
const VERDICT_RANK: Record<Verdict, number> = { pass: 0, caveat: 1, fail: 2 }

function sortValue(r: ScreenerRow, k: Exclude<SortKey, 'default'>): string | number | null {
  if (k === 'ticker') return r.ticker
  if (k === 'sector') return r.subsector || r.sector || null
  if (k.startsWith('c')) {
    const c = r.criteria.find(x => x.id === Number(k.slice(1)))
    return c ? VERDICT_RANK[c.verdict] : null
  }
  return r[k as NumKey]
}

const sorted = computed(() => {
  const rows = [...props.rows]
  const k = sortKey.value
  const dir = sortDir.value === 'asc' ? 1 : -1
  if (k === 'default') return rows.sort((a, b) => dir * compareRows(a, b))
  return rows.sort((a, b) => {
    const va = sortValue(a, k)
    const vb = sortValue(b, k)
    // Vazios sempre no fim, nos dois sentidos; empate cai na ordem padrão
    if (va == null && vb == null) return compareRows(a, b)
    if (va == null) return 1
    if (vb == null) return -1
    const d = typeof va === 'string' ? va.localeCompare(String(vb), 'pt-BR') : va - (vb as number)
    return d !== 0 ? dir * d : compareRows(a, b)
  })
})

function ariaSort(k: SortKey) {
  if (sortKey.value !== k) return 'none'
  return sortDir.value === 'asc' ? 'ascending' : 'descending'
}

function arrow(k: SortKey) {
  if (sortKey.value !== k) return ''
  return sortDir.value === 'asc' ? ' ↑' : ' ↓'
}

const open = ref(new Set<string>())
function toggle(t: string) {
  const s = new Set(open.value)
  if (s.has(t)) s.delete(t)
  else s.add(t)
  open.value = s
}

// Pisca a célula de preço quando a cotação muda ao vivo
const flashing = ref(new Set<string>())
let previous = new Map<string, number | null>()
watch(() => props.rows, (rows) => {
  const changed = new Set<string>()
  for (const r of rows) {
    const before = previous.get(r.ticker)
    if (before !== undefined && before !== r.price) changed.add(r.ticker)
  }
  previous = new Map(rows.map(r => [r.ticker, r.price]))
  if (changed.size) {
    flashing.value = changed
    setTimeout(() => { flashing.value = new Set() }, 2600)
  }
}, { immediate: true })

const headers: { key: NumKey, label: string, title: string }[] = [
  { key: 'pl', label: 'P/L', title: 'Preço ÷ lucro por ação (últimos 12 meses)' },
  { key: 'pvp', label: 'P/VP', title: 'Preço ÷ valor patrimonial por ação' },
  { key: 'plTimesPvp', label: 'P/L × P/VP', title: 'Graham aceita até 22,5' },
  { key: 'price', label: 'Preço', title: 'Cotação atual' },
  { key: 'fairPrice', label: 'Preço justo', title: '√(22,5 × LPA × VPA)' },
  { key: 'upside', label: 'Potencial', title: 'Quanto o preço precisa subir para chegar no preço justo' }
]

const statusInvestUrl = (t: string) => `https://statusinvest.com.br/acoes/${t.toLowerCase()}`
</script>

<template>
  <div class="overflow-x-auto rounded-lg border border-[var(--band-edge)] max-h-[75vh]">
    <table class="ledger">
      <thead>
        <tr>
          <th class="left sticky-col !z-3" :aria-sort="ariaSort('ticker')">
            <span class="inline-block w-7 text-right mr-2" title="Posição na ordem atual da tabela">#</span><button class="hover:text-[var(--ink)]" @click="setSort('ticker')">Ação{{ arrow('ticker') }}</button>
          </th>
          <th class="left" :aria-sort="ariaSort('default')">
            <button class="hover:text-[var(--ink)]" title="Menos critérios reprovados primeiro" @click="setSort('default')">Graham{{ arrow('default') }}</button>
          </th>
          <th v-for="h in headers" :key="h.key" :aria-sort="ariaSort(h.key)">
            <button class="hover:text-[var(--ink)]" :title="h.title" @click="setSort(h.key)">{{ h.label }}{{ arrow(h.key) }}</button>
          </th>
          <th v-for="id in 7" :key="`c${id}`" class="center" :aria-sort="ariaSort(critKey(id))">
            <UTooltip :text="`${id}. ${CRITERIA_LABELS[id]!.long}`">
              <button class="hover:text-[var(--ink)] whitespace-nowrap" @click="setSort(critKey(id))">{{ id }}{{ arrow(critKey(id)) }}</button>
            </UTooltip>
          </th>
          <th class="left" :aria-sort="ariaSort('sector')">
            <button class="hover:text-[var(--ink)]" @click="setSort('sector')">Setor{{ arrow('sector') }}</button>
          </th>
        </tr>
      </thead>
      <tbody>
        <template v-for="(r, pos) in sorted" :key="r.ticker">
          <tr
            class="row"
            tabindex="0"
            :aria-expanded="open.has(r.ticker)"
            @click="toggle(r.ticker)"
            @keydown.enter.prevent="toggle(r.ticker)"
            @keydown.space.prevent="toggle(r.ticker)"
          >
            <td class="left sticky-col">
              <div class="flex items-baseline">
                <span class="w-7 mr-2 shrink-0 text-right text-xs text-[var(--ink-3)] num">{{ pos + 1 }}</span>
                <div>
                  <div class="font-semibold text-[var(--ink)] flex items-center gap-1">
                    {{ r.ticker }}
                    <UTooltip v-if="r.attention" :text="`Atenção: ${r.attention}`">
                      <UIcon name="i-lucide-triangle-alert" class="size-3.5 text-[var(--caveat)]" :aria-label="`Atenção: ${r.attention}`" />
                    </UTooltip>
                    <UTooltip v-if="diasNoStatus(r)" :text="diasNoStatus(r)!.dica">
                      <span
                        class="ml-0.5 px-1.5 py-px rounded-full text-[0.6875rem] leading-4 font-medium num whitespace-nowrap bg-[var(--band)] text-[var(--ink-2)] border border-[var(--band-edge)]"
                        :aria-label="diasNoStatus(r)!.dica"
                      >{{ fmtDias(diasNoStatus(r)!.dias) }}</span>
                    </UTooltip>
                  </div>
                  <div class="text-xs text-[var(--ink-3)] max-w-[11rem] truncate">{{ r.name }}</div>
                </div>
              </div>
            </td>
            <td class="left">
              <OutcomeBadge v-if="r.complete || r.outcome === 'cara'" :outcome="r.outcome" :failures="r.failures" />
              <UIcon v-else name="i-lucide-loader-circle" class="size-4 animate-spin text-[var(--ink-3)]" aria-label="Carregando o histórico" />
            </td>
            <td>{{ fmtNum(r.pl) }}</td>
            <td>{{ fmtNum(r.pvp) }}</td>
            <td :class="r.plTimesPvp != null && r.plTimesPvp <= 22.5 ? 'text-[var(--pass)] font-medium' : ''">
              {{ fmtNum(r.plTimesPvp, 1) }}
            </td>
            <td :class="{ flash: flashing.has(r.ticker) }">{{ fmtNum(r.price) }}</td>
            <td>{{ fmtNum(r.fairPrice) }}</td>
            <td :class="(r.upside ?? -1) > 0 ? 'text-[var(--pass)] font-medium' : 'text-[var(--ink-3)]'">
              {{ fmtPct(r.upside, 0, true) }}
            </td>
            <td v-for="c in r.criteria" :key="c.id" class="center">
              <UIcon v-if="c.pending" name="i-lucide-loader-circle" class="size-3.5 animate-spin text-[var(--ink-3)]" aria-label="Carregando o histórico" />
              <VerdictIcon v-else :verdict="c.verdict" />
            </td>
            <td class="left text-[var(--ink-2)]" :title="[r.sector, r.subsector, r.segment].filter(Boolean).join(' / ')">{{ r.subsector || r.sector }}</td>
          </tr>
          <tr v-if="open.has(r.ticker)" class="details">
            <td :colspan="16" class="!px-4 !py-4">
              <div class="grid gap-x-10 gap-y-2 md:grid-cols-2 max-w-5xl">
                <div v-for="c in r.criteria" :key="c.id" class="flex items-start gap-3">
                  <VerdictIcon :verdict="c.verdict" />
                  <div>
                    <div class="font-medium">{{ c.id }}. {{ CRITERIA_LABELS[c.id]!.short }}</div>
                    <div class="text-sm text-[var(--ink-2)]">{{ c.detail }}</div>
                  </div>
                </div>
              </div>
              <p class="mt-4 text-sm text-[var(--ink-2)]">
                <template v-if="r.fairPrice">
                  Preço justo de Graham: √(22,5 × LPA {{ fmtNum(r.lpa) }} × VPA {{ fmtNum(r.vpa) }}) = <strong class="text-[var(--ink)]">{{ fmtBRL(r.fairPrice) }}</strong>.
                </template>
                <template v-else>Sem preço justo: o lucro ou o patrimônio por ação é negativo.</template>
                <a :href="statusInvestUrl(r.ticker)" target="_blank" rel="noopener" class="ml-2 text-[var(--color-ribbon-600)] dark:text-[var(--color-ribbon-300)] underline underline-offset-2">Ver no Status Invest</a>
              </p>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>
