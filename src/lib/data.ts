import type { CapitalEntry, Expense, ExpenseCategory, PaidBy, Party, PartyType, Trade } from './db'
import { CAPITAL_SIGN, CATEGORIES, CATEGORY_LABELS, inRange, monthKey, round2 } from './format'
import { useStore, type AllData } from './store'

export type { AllData }

/** All business data from the server (already sorted newest first). Updates after every change. */
export function useAllData(): AllData | undefined {
  return useStore().data
}

export const sum = <T,>(rows: T[], f: (r: T) => number) => round2(rows.reduce((a, r) => a + (Number(f(r)) || 0), 0))

export function groupBy<T>(rows: T[], key: (r: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>()
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) || []), r])
  return [...m]
}

export interface Totals {
  /** Value of bills made in the period. */
  sales: number
  purchases: number
  salesCount: number
  soldKg: number
  boughtKg: number
  wasteKg: number
  /** Money that moved in the period, counted on the day it was paid (also for older bills). */
  received: number
  paid: number
  by: Record<ExpenseCategory, number>
  expenses: number
  profit: number
}

const empty = (): Totals => ({ sales: 0, purchases: 0, salesCount: 0, soldKg: 0, boughtKg: 0, wasteKg: 0, received: 0, paid: 0, by: { lorry: 0, labour: 0, packing: 0, market: 0, other: 0 }, expenses: 0, profit: 0 })

type Range = { from: string; to: string }

function collect(d: AllData, r: Range, at: (date: string) => Totals) {
  const each = <T extends { date: string }>(rows: T[], f: (t: Totals, x: T) => void) => rows.forEach((x) => inRange(x.date, r) && f(at(x.date), x))
  each(d.sales, (t, x) => {
    t.sales += x.total
    t.soldKg += x.netKg
    t.salesCount++
  })
  each(d.purchases, (t, x) => {
    t.purchases += x.total
    t.boughtKg += x.netKg
  })
  each(d.sales.flatMap((x) => x.payments), (t, p) => void (t.received += p.amount))
  each(d.purchases.flatMap((x) => x.payments), (t, p) => void (t.paid += p.amount))
  each(d.expenses, (t, x) => void (t.by[x.category] += x.amount))
  each(d.stock, (t, x) => void (x.kind === 'waste' && (t.wasteKg += x.kg)))
}

function finish(t: Totals): Totals {
  for (const k of ['sales', 'purchases', 'received', 'paid'] as const) t[k] = round2(t[k])
  for (const c of CATEGORIES) t.by[c] = round2(t.by[c])
  t.expenses = sum(CATEGORIES, (c) => t.by[c])
  t.profit = round2(t.sales - t.purchases - t.expenses)
  return t
}

export function totalsFor(d: AllData, r: Range): Totals {
  const t = empty()
  collect(d, r, () => t)
  return finish(t)
}

export type PeriodRow = Totals & { key: string }

/** Group activity by day (yyyy-mm-dd) or month (yyyy-mm), newest first. */
export function groupByPeriod(d: AllData, r: Range, period: 'day' | 'month'): PeriodRow[] {
  const map = new Map<string, Totals>()
  collect(d, r, (date) => {
    const k = period === 'day' ? date : monthKey(date)
    if (!map.has(k)) map.set(k, empty())
    return map.get(k)!
  })
  return [...map].map(([key, t]) => ({ key, ...finish(t) })).sort((a, b) => b.key.localeCompare(a.key))
}

/** Beetroot in hand at the end of a day (or now): bought + added − sold − spoiled. */
export function stockKg(d: AllData, until = '9999-12-31') {
  const kg = <T extends { date: string }>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => (r.date <= until ? a + f(r) : a), 0)
  const n = kg(d.purchases, (t) => t.netKg) - kg(d.sales, (t) => t.netKg) + kg(d.stock, (s) => (s.kind === 'add' ? s.kg : -s.kg))
  return Math.round(n * 1000) / 1000
}

export interface PartyOutstanding {
  party: Party
  opening: number
  billed: number
  paid: number
  balance: number
  count: number
  lastDate?: string
}

/** Outstanding per party: opening balance + bill totals − amounts paid/received. */
export function outstanding(d: AllData, type: PartyType): PartyOutstanding[] {
  const byParty = new Map<number, Trade[]>()
  for (const t of type === 'customer' ? d.sales : d.purchases) {
    const list = byParty.get(t.partyId)
    if (list) list.push(t)
    else byParty.set(t.partyId, [t])
  }
  return d.parties
    .filter((p) => p.type === type)
    .map((party) => {
      const t = byParty.get(party.id!) || []
      const billed = sum(t, (x) => x.total)
      const paid = sum(t, (x) => x.paid)
      const opening = party.openingBalance || 0
      return { party, opening, billed, paid, balance: round2(opening + billed - paid), count: t.length, lastDate: t[0]?.date }
    })
}

export interface StatementLine {
  date: string
  text: string
  by?: PaidBy
  bill: number
  paid: number
  balance: number
}

/** Every bill and payment of one party in date order, with the running balance. */
export function statement(row: PartyOutstanding, trades: Trade[]): StatementLine[] {
  const lines = trades
    .flatMap((t) => [
      { date: t.date, order: 0, at: t.createdAt, text: `Bill ${t.billNo}`, bill: t.total, paid: 0, by: undefined as PaidBy | undefined },
      ...t.payments.map((p) => ({ date: p.date, order: 1, at: t.createdAt, text: `Payment for ${t.billNo}`, bill: 0, paid: p.amount, by: p })),
    ])
    .sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.at - b.at)
  let balance = row.opening
  return lines.map(({ date, text, bill, paid, by }) => ({ date, text, bill, paid, by, balance: (balance = round2(balance + bill - paid)) }))
}

export interface CashLine {
  id: string
  date: string
  type: 'Received' | 'Paid' | 'Expense'
  name: string
  detail: string
  by: PaidBy
  in: number
  out: number
  bill?: { kind: 'sales' | 'purchases'; trade: Trade }
  expense?: Expense
}

/** Every payment of the business in date order: money from buyers, money to farmers and expenses. The owner's own money is not in it. */
export function cashLines(d: AllData): CashLine[] {
  const lines: (CashLine & { at: number })[] = []
  for (const kind of ['sales', 'purchases'] as const)
    for (const t of d[kind])
      t.payments.forEach((p, i) => {
        // A correction on an edited bill can be negative, so the money goes the other way.
        const n = kind === 'sales' ? p.amount : -p.amount
        lines.push({ id: `${t.billNo}-${i}`, at: t.createdAt, date: p.date, type: kind === 'sales' ? 'Received' : 'Paid', name: t.partyName, detail: `Bill ${t.billNo}`, by: p, in: Math.max(0, n), out: Math.max(0, -n), bill: { kind, trade: t } })
      })
  for (const e of d.expenses) lines.push({ id: `e${e.id}`, at: e.createdAt, date: e.date, type: 'Expense', name: e.paidTo, detail: CATEGORY_LABELS[e.category], by: e, in: 0, out: e.amount, expense: e })
  return lines.sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at)
}

/** Where money is kept: the cash box, one bank account, or bank payments that did not name an account. */
export type Place = 'cash' | 'unnamed' | number
export const placeOf = (by: PaidBy): Place => (by.mode === 'cash' ? 'cash' : by.bankAccountId ?? 'unnamed')

/** Money now in each place: opening amount + in - out. */
export function moneyIn(d: AllData): Map<Place, number> {
  const m = new Map<Place, number>([['cash', d.openingCash], ...d.bankAccounts.map((a): [Place, number] => [a.id, a.openingBalance || 0])])
  for (const l of cashLines(d)) m.set(placeOf(l.by), (m.get(placeOf(l.by)) || 0) + l.in - l.out)
  for (const [k, v] of m) m.set(k, round2(v))
  return m
}

export type CapitalLine = CapitalEntry & { signed: number; balance: number }

/** The owner's own money in date order, with the balance after each entry. */
export function capitalLines(d: AllData): CapitalLine[] {
  let balance = 0
  return [...d.capital]
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
    .map((c) => {
      const signed = CAPITAL_SIGN[c.type] * c.amount
      return { ...c, signed, balance: (balance = round2(balance + signed)) }
    })
}

export const matches = (q: string, ...fields: (string | number | undefined)[]) => {
  const s = q.trim().toLowerCase()
  return !s || fields.some((f) => String(f ?? '').toLowerCase().includes(s))
}
