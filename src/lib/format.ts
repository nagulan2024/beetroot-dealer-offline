import type { BankAccount, CapitalType, ExpenseCategory, Grade, PaidBy } from './db'

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })
const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const num = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })

/** Rupees, with paise only when there are any. */
export const money = (n: number) => (Number.isInteger(round2(n || 0)) ? inr0 : inr).format(round2(n || 0))
export const moneyShort = (n: number) => {
  const a = Math.abs(n)
  if (a >= 1e7) return `₹${round2(n / 1e7)} Cr`
  if (a >= 1e5) return `₹${round2(n / 1e5)} L`
  return inr0.format(n || 0)
}
/** Plain number with Indian grouping, for PDF/Excel where the ₹ glyph may not render. */
export const amount = (n: number) => new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(round2(n || 0))
export const kg = (n: number) => `${num.format(n || 0)} kg`
/** Big weights in tons, small ones in kg. */
export const weight = (n: number) => (Math.abs(n) >= 1000 ? `${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n / 1000)} ton` : kg(n))
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

const pad = (n: number) => String(n).padStart(2, '0')
/** Keys (yyyy-mm) of the last n months, oldest first. */
export function lastMonths(n: number) {
  const d = new Date()
  return Array.from({ length: n }, (_, i) => isoDate(new Date(d.getFullYear(), d.getMonth() - n + 1 + i, 1)).slice(0, 7))
}
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const today = () => isoDate(new Date())
export const monthKey = (iso: string) => iso.slice(0, 7)

export function fmtDate(iso: string) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function fmtMonth(key: string) {
  const [y, m] = key.split('-')
  return `${MONTHS[Number(m) - 1]} ${y}`
}
export const shortMonth = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1]

export type RangePreset = 'today' | 'yesterday' | 'week' | 'month' | 'lastMonth' | 'year' | 'fy' | 'all' | 'custom'
export interface DateRange {
  preset: RangePreset
  from: string
  to: string
}

export function rangeFor(preset: RangePreset, custom?: { from: string; to: string }): DateRange {
  const now = new Date()
  const t = isoDate(now)
  switch (preset) {
    case 'today':
      return { preset, from: t, to: t }
    case 'yesterday': {
      const y = new Date(now)
      y.setDate(y.getDate() - 1)
      return { preset, from: isoDate(y), to: isoDate(y) }
    }
    case 'week': {
      const s = new Date(now)
      s.setDate(s.getDate() - ((s.getDay() + 6) % 7))
      return { preset, from: isoDate(s), to: t }
    }
    case 'month':
      return { preset, from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: t }
    case 'lastMonth':
      return {
        preset,
        from: isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
        to: isoDate(new Date(now.getFullYear(), now.getMonth(), 0)),
      }
    case 'year':
      return { preset, from: `${now.getFullYear()}-01-01`, to: t }
    case 'fy': {
      const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1
      return { preset, from: `${y}-04-01`, to: t }
    }
    case 'custom':
      return { preset, from: custom?.from || t, to: custom?.to || t }
    default:
      return { preset: 'all', from: '', to: '' }
  }
}

export const inRange = (iso: string, r: { from: string; to: string }) =>
  (!r.from || iso >= r.from) && (!r.to || iso <= r.to)

export const PRESET_LABELS: Record<RangePreset, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'This week',
  month: 'This month',
  lastMonth: 'Last month',
  year: 'This year',
  fy: 'Financial year',
  all: 'All time',
  custom: 'Custom',
}

export function rangeLabel(r: DateRange) {
  if (r.preset === 'all') return 'All time'
  if (r.from === r.to) return fmtDate(r.from)
  return `${fmtDate(r.from)} to ${fmtDate(r.to)}`
}

export const MODE_LABELS = { cash: 'Cash', bank: 'Bank', upi: 'UPI', cheque: 'Cheque' } as const
/** "Indian Bank 5678" */
export const accountLabel = (a: BankAccount) => [a.bankName, a.last4].filter(Boolean).join(' ')
/** How an entry was paid, with the bank account if one was selected: "UPI, Indian Bank 5678". */
export function paidBy(p: PaidBy, accounts: BankAccount[]) {
  const a = accounts.find((x) => x.id === p.bankAccountId)
  return a ? `${MODE_LABELS[p.mode]}, ${accountLabel(a)}` : MODE_LABELS[p.mode]
}
export const CAPITAL_LABELS: Record<CapitalType, string> = { opening: 'Opening capital', add: 'Capital added', credit: 'Credit', deposit: 'Deposit', withdraw: 'Taken out' }
/** 1 raises the capital balance, -1 lowers it. */
export const CAPITAL_SIGN: Record<CapitalType, 1 | -1> = { opening: 1, add: 1, credit: 1, deposit: -1, withdraw: -1 }
export const CATEGORY_LABELS: Record<ExpenseCategory, string> = { lorry: 'Lorry / van', labour: 'Labour', packing: 'Bags and packing', market: 'Market fee', other: 'Other' }
export const CATEGORIES = Object.keys(CATEGORY_LABELS) as ExpenseCategory[]
export const GRADE_LABELS: Record<Grade, string> = { mixed: 'Mixed', big: 'Big', medium: 'Medium', small: 'Small' }
export const longDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + n)
  return isoDate(d)
}
