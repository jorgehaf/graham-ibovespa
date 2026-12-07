<script setup lang="ts">
import type { Trade } from '#shared/types'

const props = defineProps<{ trades: Trade[] }>()
const limit = ref(40)
const ordered = computed(() => [...props.trades].reverse())
const shown = computed(() => ordered.value.slice(0, limit.value))
const reasonText: Record<Trade['reason'], string> = {
  'ranking': 'Entrou no ranking',
  'meta': 'Bateu a meta',
  'prazo': '2 anos na carteira',
  'saiu do ranking': 'Saiu do ranking',
  'rebalanceamento': 'Rebalanceamento',
  'saiu da bolsa': 'Saiu da bolsa'
}
</script>

<template>
  <div>
    <div class="overflow-x-auto rounded-lg border border-[var(--band-edge)] max-h-[60vh]">
      <table class="ledger">
        <thead>
          <tr>
            <th class="left">Data</th>
            <th class="left">Ação</th>
            <th class="left">Operação</th>
            <th>Preço</th>
            <th>Valor</th>
            <th>Resultado</th>
            <th class="left">Motivo</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(t, i) in shown" :key="i" class="row !cursor-default">
            <td class="left">{{ fmtDate(t.date) }}</td>
            <td class="left font-medium">{{ t.ticker }}</td>
            <td class="left">{{ t.side === 'compra' ? 'Compra' : 'Venda' }}</td>
            <td>{{ fmtNum(t.price) }}</td>
            <td>{{ fmtBRL(t.value, 0) }}</td>
            <td :class="t.pnl == null ? '' : t.pnl >= 0 ? 'text-[var(--pass)]' : 'text-[var(--fail)]'">
              {{ t.pnl == null ? '—' : `${fmtBRL(t.pnl, 0)} (${fmtPct(t.pnlPct, 1, true)})` }}
            </td>
            <td class="left text-[var(--ink-2)]">{{ reasonText[t.reason] }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="mt-3 flex items-center gap-3 text-sm text-[var(--ink-3)]">
      <span>Mostrando {{ shown.length }} de {{ trades.length }} operações, da mais recente para a mais antiga.</span>
      <UButton v-if="shown.length < trades.length" size="xs" variant="soft" color="neutral" @click="limit += 80">Mostrar mais</UButton>
    </div>
  </div>
</template>
