<script setup lang="ts">
import type { Trade } from '#shared/types'

const { t, fmtNum, fmtBRL, fmtPct, fmtData } = useTexto()
const props = defineProps<{ trades: Trade[] }>()
const limit = ref(40)
const ordered = computed(() => [...props.trades].reverse())
const shown = computed(() => ordered.value.slice(0, limit.value))
</script>

<template>
  <div>
    <div class="overflow-x-auto rounded-lg border border-[var(--band-edge)] max-h-[60vh]">
      <table class="ledger">
        <thead>
          <tr>
            <th class="left">{{ t('backteste.operacoes.data') }}</th>
            <th class="left">{{ t('backteste.operacoes.acao') }}</th>
            <th class="left">{{ t('backteste.operacoes.operacao') }}</th>
            <th>{{ t('backteste.operacoes.preco') }}</th>
            <th>{{ t('backteste.operacoes.valor') }}</th>
            <th>{{ t('backteste.operacoes.resultado') }}</th>
            <th class="left">{{ t('backteste.operacoes.motivo') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(op, i) in shown" :key="i" class="row !cursor-default">
            <td class="left">{{ fmtData(op.date) }}</td>
            <td class="left font-medium">{{ op.ticker }}</td>
            <td class="left">{{ t(`backteste.operacoes.${op.side}`) }}</td>
            <td>{{ fmtNum(op.price) }}</td>
            <td>{{ fmtBRL(op.value, 0) }}</td>
            <td :class="op.pnl == null ? '' : op.pnl >= 0 ? 'text-[var(--pass)]' : 'text-[var(--fail)]'">
              {{ op.pnl == null ? '—' : `${fmtBRL(op.pnl, 0)} (${fmtPct(op.pnlPct, 1, true)})` }}
            </td>
            <td class="left text-[var(--ink-2)]">{{ t(`backteste.operacoes.motivos.${op.reason}`) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="mt-3 flex items-center gap-3 text-sm text-[var(--ink-3)]">
      <span>{{ t('backteste.operacoes.mostrando', { visiveis: shown.length, total: trades.length }) }}</span>
      <UButton v-if="shown.length < trades.length" size="xs" variant="soft" color="neutral" @click="limit += 80">{{ t('backteste.operacoes.mais') }}</UButton>
    </div>
  </div>
</template>
