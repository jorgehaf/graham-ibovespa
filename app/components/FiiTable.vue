<script setup lang="ts">
import type { Verdict } from '#shared/types'
import { compareFii, FII_CRITERIA, FII_TIPO_LABEL, type FiiRow } from '#shared/fii'

const props = defineProps<{ rows: FiiRow[] }>()

/* ------------------------------- Colunas ------------------------------- */

type ColId = 'resultado' | 'setor' | 'tipo' | 'price' | 'vpCota' | 'pvp' | 'dy12m' | 'patrimonio' | 'volumeDiario' | 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6'
interface Col { id: ColId, label: string, title: string, width: number, align: 'left' | 'right' | 'center' }

const COLS: Col[] = [
  { id: 'resultado', label: 'Resultado', title: 'Quantos critérios o fundo reprova', width: 92, align: 'center' },
  { id: 'setor', label: 'Setor', title: 'Segmento informado pelo fundo à CVM', width: 140, align: 'left' },
  { id: 'tipo', label: 'Tipo', title: 'Tijolo, papel, fundo de fundos ou híbrido, pela composição do ativo', width: 110, align: 'left' },
  { id: 'price', label: 'Cotação', title: 'Cotação atual', width: 84, align: 'right' },
  { id: 'vpCota', label: 'VP/cota', title: 'Valor patrimonial por cota, do último informe mensal à CVM', width: 84, align: 'right' },
  { id: 'pvp', label: 'P/VP', title: 'Cotação ÷ valor patrimonial por cota', width: 70, align: 'right' },
  { id: 'dy12m', label: 'Rend. 12m', title: 'Rendimentos dos últimos 12 meses ÷ cotação (isento de IR)', width: 92, align: 'right' },
  { id: 'patrimonio', label: 'Patrimônio', title: 'Patrimônio líquido do fundo, em R$', width: 96, align: 'right' },
  { id: 'volumeDiario', label: 'Liquidez', title: 'Média negociada por dia nas últimas 13 semanas, em R$', width: 84, align: 'right' },
  ...([1, 2, 3, 4, 5, 6] as const).map(i => ({
    id: `c${i}` as ColId, label: String(i), title: `${FII_CRITERIA[i].short}: ${FII_CRITERIA[i].long}`, width: 44, align: 'center' as const
  }))
]
const POR_ID = Object.fromEntries(COLS.map(c => [c.id, c])) as Record<ColId, Col>
const FUNDO_LARGURA = 230
const MIN_LARGURA = 40

// Ordem e larguras ficam guardadas no navegador
const STORAGE = 'fii-colunas-v1'
const ordem = ref<ColId[]>(COLS.map(c => c.id))
const larguras = ref<Partial<Record<ColId | 'fundo', number>>>({})
onMounted(() => {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE) ?? 'null') as { ordem?: ColId[], larguras?: typeof larguras.value } | null
    if (s?.ordem) {
      const validas = s.ordem.filter(id => POR_ID[id])
      ordem.value = [...validas, ...COLS.map(c => c.id).filter(id => !validas.includes(id))]
    }
    if (s?.larguras) larguras.value = s.larguras
  } catch { /* preferência corrompida: fica o padrão */ }
})
function salvar() {
  localStorage.setItem(STORAGE, JSON.stringify({ ordem: ordem.value, larguras: larguras.value }))
}
const personalizado = computed(() => Object.keys(larguras.value).length > 0 || ordem.value.some((id, i) => id !== COLS[i]!.id))
function restaurar() {
  ordem.value = COLS.map(c => c.id)
  larguras.value = {}
  localStorage.removeItem(STORAGE)
}
defineExpose({ restaurar, personalizado })

const colunas = computed(() => ordem.value.map(id => POR_ID[id]))
const larguraDe = (id: ColId | 'fundo') => larguras.value[id] ?? (id === 'fundo' ? FUNDO_LARGURA : POR_ID[id].width)
const larguraTabela = computed(() => larguraDe('fundo') + colunas.value.reduce((s, c) => s + larguraDe(c.id), 0))

// Arrastar o cabeçalho troca a coluna de lugar
const arrastando = ref<ColId | null>(null)
const alvo = ref<ColId | null>(null)
function onDragStart(e: DragEvent, id: ColId) {
  arrastando.value = id
  e.dataTransfer?.setData('text/plain', id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}
function onDragOver(e: DragEvent, id: ColId) {
  if (!arrastando.value) return
  e.preventDefault()
  alvo.value = id
}
function onDrop(id: ColId) {
  const de = arrastando.value
  arrastando.value = null
  alvo.value = null
  if (!de || de === id) return
  const lista = ordem.value.filter(x => x !== de)
  const antesDe = ordem.value.indexOf(de) < ordem.value.indexOf(id)
  lista.splice(lista.indexOf(id) + (antesDe ? 1 : 0), 0, de)
  ordem.value = lista
  salvar()
}
function onDragEnd() {
  arrastando.value = null
  alvo.value = null
}

// Puxar a borda direita do cabeçalho muda a largura
function iniciarResize(e: PointerEvent, id: ColId | 'fundo') {
  e.preventDefault()
  e.stopPropagation()
  const x0 = e.clientX
  const w0 = larguraDe(id)
  const mover = (ev: PointerEvent) => {
    larguras.value = { ...larguras.value, [id]: Math.max(MIN_LARGURA, Math.round(w0 + ev.clientX - x0)) }
  }
  const soltar = () => {
    window.removeEventListener('pointermove', mover)
    window.removeEventListener('pointerup', soltar)
    document.body.style.cursor = ''
    salvar()
  }
  document.body.style.cursor = 'col-resize'
  window.addEventListener('pointermove', mover)
  window.addEventListener('pointerup', soltar)
}

/* ------------------------------- Ordenação ------------------------------ */

type SortKey = 'default' | 'ticker' | Exclude<ColId, 'resultado'>
const sortKey = ref<SortKey>('default')
const sortDir = ref<'asc' | 'desc'>('asc')
// Rendimento, patrimônio e liquidez começam do maior; o resto, do menor
const DESC_FIRST: SortKey[] = ['dy12m', 'patrimonio', 'volumeDiario']
function setSort(k: SortKey) {
  if (sortKey.value === k) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else {
    sortKey.value = k
    sortDir.value = DESC_FIRST.includes(k) ? 'desc' : 'asc'
  }
}
const sortDe = (id: ColId): SortKey => (id === 'resultado' ? 'default' : id)

const VERDICT_RANK: Record<Verdict, number> = { pass: 0, caveat: 1, fail: 2 }
function sortValue(r: FiiRow, k: Exclude<SortKey, 'default'>): string | number | null {
  if (k === 'ticker') return r.ticker
  if (k === 'tipo') return FII_TIPO_LABEL[r.tipo]
  if (k === 'setor') return r.segmento
  if (/^c\d$/.test(k)) {
    const c = r.criteria.find(x => x.id === Number(k.slice(1)))
    return c ? VERDICT_RANK[c.verdict] : null
  }
  return r[k as 'price' | 'vpCota' | 'pvp' | 'dy12m' | 'patrimonio' | 'volumeDiario']
}

const sorted = computed(() => {
  const rows = [...props.rows]
  const k = sortKey.value
  const dir = sortDir.value === 'asc' ? 1 : -1
  if (k === 'default') return rows.sort((a, b) => dir * compareFii(a, b))
  return rows.sort((a, b) => {
    const va = sortValue(a, k)
    const vb = sortValue(b, k)
    if (va == null && vb == null) return compareFii(a, b)
    if (va == null) return 1
    if (vb == null) return -1
    const d = typeof va === 'string' ? va.localeCompare(String(vb), 'pt-BR') : va - (vb as number)
    return d !== 0 ? dir * d : compareFii(a, b)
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

/* -------------------------------- Linhas -------------------------------- */

const open = ref(new Set<string>())
function toggle(t: string) {
  const s = new Set(open.value)
  if (s.has(t)) s.delete(t)
  else s.add(t)
  open.value = s
}

function fmtMi(v: number | null) {
  if (v == null) return '–'
  if (v >= 1e9) return `${fmtNum(v / 1e9, 1)} bi`
  if (v >= 1e6) return `${fmtNum(v / 1e6, 1)} mi`
  return `${fmtNum(v / 1e3, 0)} mil`
}
const criterio = (r: FiiRow, id: ColId) => r.criteria.find(c => `c${c.id}` === id)!
const resultadoTexto = (r: FiiRow) => (r.failures === 0 ? 'Passa em tudo' : `Falha em ${r.failures} ${r.failures === 1 ? 'critério' : 'critérios'}`)

const statusInvestUrl = (t: string) => `https://statusinvest.com.br/fundos-imobiliarios/${t.toLowerCase()}`
</script>

<template>
  <div class="overflow-x-auto rounded-lg border border-[var(--band-edge)] max-h-[75vh]">
    <table class="ledger fii-table" :style="{ width: `${larguraTabela}px` }">
      <colgroup>
        <col :style="{ width: `${larguraDe('fundo')}px` }">
        <col v-for="c in colunas" :key="c.id" :style="{ width: `${larguraDe(c.id)}px` }">
      </colgroup>
      <thead>
        <tr>
          <th class="left sticky-col !z-3 relative" :aria-sort="ariaSort('ticker')">
            <span class="inline-block w-7 text-right mr-2" title="Posição na ordem atual da tabela">#</span><button class="hover:text-[var(--ink)]" @click="setSort('ticker')">Fundo{{ arrow('ticker') }}</button>
            <span class="resize" title="Arraste para mudar a largura" @pointerdown="iniciarResize($event, 'fundo')" @click.stop />
          </th>
          <th
            v-for="c in colunas"
            :key="c.id"
            :class="[c.align, 'relative select-none', { 'opacity-40': arrastando === c.id, 'drop-alvo': alvo === c.id && arrastando !== c.id }]"
            :aria-sort="ariaSort(sortDe(c.id))"
            draggable="true"
            @dragstart="onDragStart($event, c.id)"
            @dragover="onDragOver($event, c.id)"
            @dragleave="alvo === c.id && (alvo = null)"
            @drop.prevent="onDrop(c.id)"
            @dragend="onDragEnd"
          >
            <button class="hover:text-[var(--ink)] cursor-grab truncate max-w-full" :title="`${c.title}. Arraste para mudar de lugar.`" @click="setSort(sortDe(c.id))">
              {{ c.label }}{{ arrow(sortDe(c.id)) }}
            </button>
            <span class="resize" title="Arraste para mudar a largura" draggable="false" @pointerdown="iniciarResize($event, c.id)" @dragstart.prevent @click.stop />
          </th>
        </tr>
      </thead>
      <tbody>
        <template v-for="(r, pos) in sorted" :key="r.ticker">
          <tr
            class="row cursor-pointer"
            tabindex="0"
            :aria-expanded="open.has(r.ticker)"
            @click="toggle(r.ticker)"
            @keydown.enter.prevent="toggle(r.ticker)"
            @keydown.space.prevent="toggle(r.ticker)"
          >
            <td class="left sticky-col">
              <div class="flex items-baseline min-w-0">
                <span class="w-7 mr-2 shrink-0 text-right text-xs text-[var(--ink-3)] num">{{ pos + 1 }}</span>
                <div class="min-w-0">
                  <div class="font-semibold text-[var(--ink)] flex items-center gap-1">
                    {{ r.ticker }}
                    <UTooltip v-if="r.naCarteira" text="Está na sua carteira">
                      <span class="ml-0.5 px-1.5 py-px rounded-full text-[0.6875rem] leading-4 font-medium whitespace-nowrap bg-[var(--band)] text-[var(--ink-2)] border border-[var(--band-edge)]">na carteira</span>
                    </UTooltip>
                  </div>
                  <div class="text-xs text-[var(--ink-3)] truncate" :title="r.nome">{{ r.nome }}</div>
                </div>
              </div>
            </td>
            <td v-for="c in colunas" :key="c.id" :class="[c.align, 'truncate']">
              <template v-if="c.id === 'resultado'">
                <UTooltip :text="resultadoTexto(r)">
                  <span v-if="r.failures === 0" class="res res-ok" :aria-label="resultadoTexto(r)" role="img">
                    <UIcon name="i-lucide-check" class="size-4" />
                  </span>
                  <span v-else-if="r.failures === 1" class="res res-quase num" :aria-label="resultadoTexto(r)">1</span>
                  <span v-else class="res res-fantasma num" :aria-label="resultadoTexto(r)">{{ r.failures }}</span>
                </UTooltip>
              </template>
              <span v-else-if="c.id === 'setor'" class="text-[var(--ink-2)]" :title="r.segmento ?? ''">{{ r.segmento ?? '–' }}</span>
              <span v-else-if="c.id === 'tipo'" class="text-[var(--ink-2)]">{{ FII_TIPO_LABEL[r.tipo] }}</span>
              <template v-else-if="c.id === 'price'">{{ fmtNum(r.price) }}</template>
              <template v-else-if="c.id === 'vpCota'">{{ fmtNum(r.vpCota) }}</template>
              <span v-else-if="c.id === 'pvp'" :class="r.pvp != null && r.pvp < 1 ? 'text-[var(--pass)] font-medium' : ''">{{ fmtNum(r.pvp) }}</span>
              <template v-else-if="c.id === 'dy12m'">{{ fmtPct(r.dy12m, 1) }}</template>
              <template v-else-if="c.id === 'patrimonio'">{{ fmtMi(r.patrimonio) }}</template>
              <template v-else-if="c.id === 'volumeDiario'">{{ fmtMi(r.volumeDiario) }}</template>
              <UTooltip v-else :text="criterio(r, c.id).detail">
                <VerdictIcon :verdict="criterio(r, c.id).verdict" />
              </UTooltip>
            </td>
          </tr>
          <tr v-if="open.has(r.ticker)" class="details">
            <td :colspan="colunas.length + 1" class="!px-4 !py-4 !whitespace-normal">
              <div class="sticky left-4 max-w-5xl">
                <div class="grid gap-x-10 gap-y-2 md:grid-cols-2">
                  <div v-for="c in r.criteria" :key="c.id" class="flex items-start gap-3">
                    <VerdictIcon :verdict="c.verdict" />
                    <div>
                      <div class="font-medium">{{ c.id }}. {{ FII_CRITERIA[c.id].short }}</div>
                      <div class="text-sm text-[var(--ink-2)]">{{ c.detail }}</div>
                    </div>
                  </div>
                </div>
                <p class="mt-4 text-sm text-[var(--ink-2)]">
                  <template v-if="r.ultimoRend">
                    Último rendimento: <strong class="text-[var(--ink)]">{{ fmtBRL(r.ultimoRend.valor, 2) }}</strong> por cota, data ex {{ fmtDate(r.ultimoRend.data) }}.
                  </template>
                  <template v-if="r.dataRef"> Informe da CVM de {{ r.dataRef.slice(5, 7) }}/{{ r.dataRef.slice(0, 4) }}.</template>
                  <template v-if="!r.ifix"> Fora do IFIX hoje.</template>
                  <a :href="statusInvestUrl(r.ticker)" target="_blank" rel="noopener" class="ml-2 text-[var(--color-ribbon-600)] dark:text-[var(--color-ribbon-300)] underline underline-offset-2">Ver no Status Invest</a>
                </p>
              </div>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.fii-table {
  table-layout: fixed;
}
.fii-table td,
.fii-table th {
  overflow: hidden;
  text-overflow: ellipsis;
}
.resize {
  position: absolute;
  top: 0;
  right: 0;
  width: 7px;
  height: 100%;
  cursor: col-resize;
  touch-action: none;
}
.resize:hover,
.resize:active {
  background: var(--band-edge);
}
.drop-alvo {
  box-shadow: inset 2px 0 0 var(--color-ribbon-500, currentColor);
}
.res {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.5rem;
  height: 1.5rem;
  border-radius: 9999px;
  font-size: 0.8125rem;
  font-weight: 600;
}
.res-ok {
  color: var(--pass);
  background: var(--pass-bg);
}
.res-quase {
  color: var(--caveat);
  background: var(--caveat-bg);
}
.res-fantasma {
  color: var(--ink-3);
  border: 1px dashed var(--band-edge);
}
</style>
