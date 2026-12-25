// Small shared cache of server data. Screens read it with hooks; any change calls refresh() so every screen updates.
import { useEffect, useSyncExternalStore } from 'react'
import { api, getToken } from './api'
import type { BankAccount, BusinessProfile, CapitalEntry, Charge, Expense, Party, StockEntry, Trade } from './db'

export interface AllData {
  parties: Party[]
  purchases: Trade[]
  sales: Trade[]
  expenses: Expense[]
  stock: StockEntry[]
  bankAccounts: BankAccount[]
  /** Empty for staff, and opening cash is 0. */
  capital: CapitalEntry[]
  openingCash: number
  /** Lines that a new bill starts with. */
  defaultCharges: Record<'sales' | 'purchases', Charge[]>
}

interface State {
  data?: AllData
  business: BusinessProfile
  version: number
}

let state: State = { business: { name: 'Beetroot Dealer' }, version: 0 }
const subs = new Set<() => void>()
const emit = (next: Partial<State>) => {
  state = { ...state, ...next, version: state.version + 1 }
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => subs.delete(f)
}

let inflight: Promise<void> | null = null
export function refresh() {
  if (!getToken()) return Promise.resolve()
  inflight ??= Promise.all([api<AllData>('/data'), api<BusinessProfile>('/settings/business')])
    .then(([data, business]) => emit({ data, business }))
    .catch(() => {})
    .finally(() => (inflight = null))
  return inflight
}

// Another phone or computer may have added entries: reload when this screen is opened again.
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh())

export function clearStore() {
  emit({ data: undefined, business: { name: 'Beetroot Dealer' } })
}

export function setBusiness(business: BusinessProfile) {
  emit({ business })
}

/** Run a change on the server, then reload the shared data. */
export async function mutate<T>(fn: () => Promise<T>): Promise<T> {
  const r = await fn()
  await refresh()
  return r
}

export function useStore() {
  const s = useSyncExternalStore(subscribe, () => state)
  useEffect(() => {
    if (!s.data) refresh()
  }, [s.data])
  return s
}

export const useBusiness = () => useStore().business
export const getBusiness = () => state.business
