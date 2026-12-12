import { msg } from '#shared/msg'
import type { HistoryStatus, LiveStatus, ScreenerSnapshot } from '#shared/types'

export type HubEvent =
  | { type: 'screener', data: ScreenerSnapshot }
  | { type: 'status', data: LiveStatus }
  | { type: 'history', data: HistoryStatus }

type Listener = (e: HubEvent) => void

interface HubState {
  listeners: Set<Listener>
  snapshot: ScreenerSnapshot | null
  status: LiveStatus
  history: HistoryStatus
}

// Guardado no globalThis para sobreviver ao recarregamento do servidor em modo dev
const g = globalThis as unknown as { __grahamHub?: HubState }
const state: HubState = g.__grahamHub ??= {
  listeners: new Set(),
  snapshot: null,
  status: { phase: 'closed', message: msg('servidor.iniciando'), loading: true, progress: null, nextRefreshAt: null, error: null },
  history: { state: 'idle', done: 0, total: 0, message: msg('historico.naoBaixado'), loadedAt: null, errors: [] }
}

function emit(e: HubEvent) {
  for (const fn of state.listeners) {
    try { fn(e) } catch { /* conexão fechada */ }
  }
}

export const hub = {
  subscribe(fn: Listener) {
    state.listeners.add(fn)
    return () => { state.listeners.delete(fn) }
  },
  get snapshot() { return state.snapshot },
  get status() { return state.status },
  get history() { return state.history },
  setSnapshot(s: ScreenerSnapshot) {
    state.snapshot = s
    emit({ type: 'screener', data: s })
  },
  setStatus(patch: Partial<LiveStatus>) {
    state.status = { ...state.status, ...patch }
    emit({ type: 'status', data: state.status })
  },
  setHistory(patch: Partial<HistoryStatus>) {
    state.history = { ...state.history, ...patch }
    emit({ type: 'history', data: state.history })
  }
}
