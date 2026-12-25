import { useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { Trade } from '../lib/db'
import { stockKg, totalsFor, useAllData } from '../lib/data'
import { addDays, CATEGORY_LABELS, kg, longDate, money, today, weight } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry, type TradeKind } from '../components/Entry'
import { Figures, Loading } from '../components/ui'

/** One day of business on one page, like the paper day book: bought, sold, spent, money in and out. */
export function DayBook() {
  const data = useAllData()
  const { isOwner } = useAuth()
  const open = useEntry()
  const [day, setDay] = useState(today)
  const isToday = day === today()
  const t = useMemo(() => data && totalsFor(data, { from: day, to: day }), [data, day])
  if (!data || !t) return <Loading />

  const on = <T extends { date: string }>(rows: T[]) => rows.filter((r) => r.date === day)
  const expenses = on(data.expenses)
  const waste = on(data.stock)
  // Money received or paid on this day for bills of other days.
  const older = (['sales', 'purchases'] as const).flatMap((kind) => data[kind].filter((b) => b.date !== day).flatMap((b) => on(b.payments).map((p) => ({ kind, b, amount: p.amount }))))
  const summary = (total: number, n: number) => (n ? `${weight(n)}, ${money(total / n)} per kg` : undefined)

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900 w-full lg:w-auto lg:mr-auto">{longDate(day)}</h1>
        <button className="btn btn-line px-3" onClick={() => setDay(addDays(day, -1))} aria-label="Day before">
          <ChevronLeft size={20} />
        </button>
        <input type="date" className="input w-auto font-semibold" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Pick a day" />
        <button className="btn btn-line px-3" onClick={() => setDay(addDays(day, 1))} disabled={isToday} aria-label="Day after">
          <ChevronRight size={20} />
        </button>
        {!isToday && (
          <button className="btn btn-text" onClick={() => setDay(today())}>
            Today
          </button>
        )}
      </div>

      <Figures
        items={[
          { label: 'Money in', value: money(t.received), note: 'From buyers' },
          { label: 'Money out', value: money(t.paid + t.expenses), note: 'Farmers and expenses' },
          { label: isToday ? 'Stock in hand' : 'Stock at day end', value: weight(stockKg(data, day)), warn: stockKg(data, day) < 0, note: stockKg(data, day) < 0 ? 'Sold more than bought. Add missing stock.' : t.wasteKg ? `${kg(t.wasteKg)} spoiled` : undefined },
          ...(isOwner ? [{ label: 'Profit', value: money(t.profit), warn: t.profit < 0, note: 'Sold − bought − expenses' }] : []),
        ]}
      />

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <DaySheet title="Bought" dot="bg-leaf-500" total={money(t.purchases)} note={summary(t.purchases, t.boughtKg)} add={() => open({ kind: 'purchases', date: day })} addLabel="Add purchase" empty="Nothing bought on this day.">
          {on(data.purchases).map((b) => (
            <BillRow key={b.id} b={b} kind="purchases" />
          ))}
        </DaySheet>
        <DaySheet title="Sold" dot="bg-beet-600" total={money(t.sales)} note={summary(t.sales, t.soldKg)} add={() => open({ kind: 'sales', date: day })} addLabel="Add sale" empty="Nothing sold on this day.">
          {on(data.sales).map((b) => (
            <BillRow key={b.id} b={b} kind="sales" />
          ))}
        </DaySheet>
        <DaySheet title="Expenses" dot="bg-iris-500" total={money(t.expenses)} add={() => open({ kind: 'expense', date: day })} addLabel="Add expense" empty="No expenses on this day.">
          {expenses.map((e) => (
            <Row key={e.id} onClick={() => open({ kind: 'expense', expense: e })} title={e.paidTo} line={[CATEGORY_LABELS[e.category], e.notes].filter(Boolean).join(', ')} value={money(e.amount)} />
          ))}
        </DaySheet>
        <DaySheet title="Older bills and stock changes" dot="bg-zinc-500" empty="No payments on older bills and no spoiled stock.">
          {[
            ...older.map(({ kind, b, amount }, i) => (
              <Row key={`p${i}`} onClick={() => open({ kind: 'bill', of: kind, trade: b })} title={b.partyName} line={`${kind === 'sales' ? 'Received' : 'Paid'} for bill ${b.billNo}`} value={money(amount)} />
            )),
            ...waste.map((s) => <Row key={s.id} onClick={() => open({ kind: 'stock', entry: s })} title={s.kind === 'waste' ? 'Spoiled' : 'Added to stock'} line={s.reason} value={kg(s.kg)} />),
          ]}
        </DaySheet>
      </div>

    </>
  )
}

function DaySheet({ title, dot, total, note, add, addLabel, empty, children }: { title: string; dot: string; total?: string; note?: string; add?: () => void; addLabel?: string; empty: string; children: ReactNode[] }) {
  return (
    <section className="sheet flex flex-col">
      <header className="px-4 pt-3 pb-2 border-b-2 border-zinc-800">
        <div className="flex items-center gap-2 text-lg font-bold text-zinc-900">
          <span className={`size-3 rounded-xs ${dot}`} />
          <h2 className="flex-1">{title}</h2>
          {total && <span className="tabular-nums">{total}</span>}
        </div>
        {note && <p className="text-sm text-zinc-600 tabular-nums">{note}</p>}
      </header>
      {children.length ? <ul className="divide-y divide-zinc-200">{children}</ul> : <p className="px-4 py-5 text-zinc-500">{empty}</p>}
      {add && (
        <button className="btn btn-text text-beet-700 justify-start mt-auto border-t border-zinc-200 rounded-t-none" onClick={add}>
          <Plus size={17} /> {addLabel}
        </button>
      )}
    </section>
  )
}

function Row({ onClick, title, line, value, note }: { onClick: () => void; title: string; line?: ReactNode; value: string; note?: ReactNode }) {
  return (
    <li>
      <button onClick={onClick} className="w-full text-left flex items-baseline gap-3 px-4 py-2.5 hover:bg-beet-50/60 -outline-offset-2">
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-zinc-900 truncate">{title}</span>
          <span className="block text-sm text-zinc-600 truncate tabular-nums">{line}</span>
        </span>
        <span className="text-right tabular-nums shrink-0">
          <span className="block font-semibold text-zinc-900">{value}</span>
          {note && <span className="block text-sm">{note}</span>}
        </span>
      </button>
    </li>
  )
}

function BillRow({ b, kind }: { b: Trade; kind: TradeKind }) {
  const open = useEntry()
  return (
    <Row
      onClick={() => open({ kind: 'bill', of: kind, trade: b })}
      title={b.partyName}
      line={`${b.bags ? `${b.bags} bags, ` : ''}${kg(b.netKg)} at ${money(b.rate)}/${b.ratePer}`}
      value={money(b.total)}
      note={b.balance > 0.004 ? <span className="text-red-700">{money(b.balance)} pending</span> : <span className="text-zinc-500">Paid</span>}
    />
  )
}
