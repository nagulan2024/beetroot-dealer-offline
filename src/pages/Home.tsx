import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { HandCoins, ReceiptIndianRupee, ShoppingBasket, Sprout } from 'lucide-react'
import { outstanding, stockKg, sum, useAllData } from '../lib/data'
import { CATEGORY_LABELS, kg, longDate, money, today, weight } from '../lib/format'
import { useEntry } from '../components/Entry'
import { Loading } from '../components/ui'

/** First page: four big buttons, three numbers, and what was written today. */
export function Home() {
  const data = useAllData()
  const open = useEntry()
  if (!data) return <Loading />
  const day = today()
  const due = (type: 'customer' | 'supplier') => sum(outstanding(data, type).filter((r) => r.balance > 0), (r) => r.balance)
  const stock = stockKg(data)
  const on = <T extends { date: string }>(rows: T[]) => rows.filter((r) => r.date === day)
  const older = (['sales', 'purchases'] as const).flatMap((kind) => data[kind].filter((b) => b.date !== day).flatMap((b) => on(b.payments).map((p) => ({ kind, b, p }))))
  const lines = [
    ...on(data.sales).map((b) => ({ at: b.createdAt, dot: 'bg-beet-600', what: 'Sold to', name: b.partyName, more: `${kg(b.netKg)}${b.balance > 0 ? `, ${money(b.balance)} pending` : ', paid'}`, value: money(b.total), go: () => open({ kind: 'bill', of: 'sales', trade: b }) })),
    ...on(data.purchases).map((b) => ({ at: b.createdAt, dot: 'bg-leaf-500', what: 'Bought from', name: b.partyName, more: `${kg(b.netKg)}${b.balance > 0 ? `, ${money(b.balance)} pending` : ', paid'}`, value: money(b.total), go: () => open({ kind: 'bill', of: 'purchases', trade: b }) })),
    ...on(data.expenses).map((e) => ({ at: e.createdAt, dot: 'bg-iris-500', what: 'Spent on', name: CATEGORY_LABELS[e.category], more: e.paidTo, value: money(e.amount), go: () => open({ kind: 'expense', expense: e }) })),
    ...on(data.stock).map((s) => ({ at: s.createdAt, dot: 'bg-zinc-500', what: s.kind === 'waste' ? 'Spoiled' : 'Added to stock', name: '', more: s.reason || '', value: kg(s.kg), go: () => open({ kind: 'stock', entry: s }) })),
    ...older.map(({ kind, b, p }) => ({ at: 0, dot: 'bg-zinc-800', what: kind === 'sales' ? 'Money from' : 'Money to', name: b.partyName, more: `For bill ${b.billNo}`, value: money(p.amount), go: () => open({ kind: 'bill', of: kind, trade: b }) })),
  ].sort((a, b) => b.at - a.at)
  return (
    <div className="max-w-4xl mx-auto">
      <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900 mb-4">{longDate(day)}</h1>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Big color="bg-leaf-700 hover:bg-leaf-800" icon={<Sprout size={32} />} title="Buy" text="From a farmer" onClick={() => open({ kind: 'purchases' })} />
        <Big color="bg-beet-700 hover:bg-beet-800" icon={<ShoppingBasket size={32} />} title="Sell" text="To a buyer" onClick={() => open({ kind: 'sales' })} />
        <Big color="bg-beet-950 hover:bg-beet-900" icon={<HandCoins size={32} />} title="Money" text="Received or paid" onClick={() => open({ kind: 'money' })} />
        <Big color="bg-iris-700 hover:bg-iris-800" icon={<ReceiptIndianRupee size={32} />} title="Expense" text="Lorry, labour, bags" onClick={() => open({ kind: 'expense' })} />
      </div>
      <div className="sheet grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 mb-4">
        <Fact to="/people/buyers" label="Buyers owe you" value={money(due('customer'))} />
        <Fact to="/people/farmers" label="You owe farmers" value={money(due('supplier'))} />
        <Fact to="/stock" label="Beetroot in stock" value={weight(stock)} warn={stock < 0} />
      </div>
      <section className="sheet">
        <div className="flex items-center justify-between gap-3 px-4 h-14 border-b border-zinc-200">
          <h2 className="text-xl font-bold text-zinc-900">Today</h2>
          <Link to="/day-book" className="font-semibold text-beet-700 py-2 hover:underline">
            Other days
          </Link>
        </div>
        {lines.length ? (
          <ul className="divide-y divide-zinc-200">
            {lines.map((l, i) => (
              <li key={i}>
                <button onClick={l.go} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-beet-50/60 -outline-offset-2">
                  <span className={`size-3 rounded-xs shrink-0 ${l.dot}`} />
                  <span className="flex-1 min-w-0">
                    <span className="block truncate">
                      {l.what} <b className="text-zinc-900">{l.name}</b>
                    </span>
                    <span className="block text-sm text-zinc-600 truncate">{l.more}</span>
                  </span>
                  <b className="text-lg text-zinc-900 tabular-nums">{l.value}</b>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-8 text-center text-zinc-600">Nothing written today. Press Buy or Sell to start.</p>
        )}
      </section>
    </div>
  )
}

function Big({ color, icon, title, text, onClick }: { color: string; icon: ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`${color} text-white rounded-lg p-4 text-left transition-colors`}>
      {icon}
      <span className="block mt-3 text-2xl font-bold leading-tight">{title}</span>
      <span className="block text-white/85">{text}</span>
    </button>
  )
}

function Fact({ to, label, value, warn }: { to: string; label: string; value: string; warn?: boolean }) {
  return (
    <Link to={to} className="flex sm:block items-baseline justify-between gap-3 px-4 py-3 hover:bg-beet-50/60 -outline-offset-2">
      <span className="text-zinc-600">{label}</span>
      <span className={`block text-2xl font-bold tabular-nums ${warn ? 'text-red-700' : 'text-zinc-900'}`}>{value}</span>
    </Link>
  )
}
