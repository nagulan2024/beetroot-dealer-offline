import { useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Expense, StockEntry, Trade } from '../lib/db'
import { stockKg, totalsFor, useAllData } from '../lib/data'
import { addDays, amount, CATEGORY_LABELS, kg, longDate, money, paidBy, today } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry, type TradeKind } from '../components/Entry'
import { Figures, Loading, PageHead, Panel } from '../components/ui'
import { Table, type Column } from '../components/Table'

interface OldPayment {
  id: string
  kind: TradeKind
  bill: Trade
  amount: number
}

/** One day of business on one page, like the paper day book: purchases, sales, expenses, money in and out. */
export function DayBook() {
  const data = useAllData()
  const { isOwner } = useAuth()
  const open = useEntry()
  const [day, setDay] = useState(today)
  const isToday = day === today()
  const t = useMemo(() => data && totalsFor(data, { from: day, to: day }), [data, day])
  if (!data || !t) return <Loading />

  const on = <T extends { date: string }>(rows: T[]) => rows.filter((r) => r.date === day)
  const stockRows = on(data.stock)
  // Money received or paid on this day for bills of other days.
  const older = (['sales', 'purchases'] as const).flatMap((kind) => data[kind].filter((b) => b.date !== day).flatMap((b) => on(b.payments).map((p, i): OldPayment => ({ id: `${b.billNo}-${i}`, kind, bill: b, amount: p.amount }))))
  const stock = stockKg(data, day)
  const billColumns = (who: string): Column<Trade>[] => [
    { key: 'bill', header: 'Bill no.', cell: (r) => r.billNo, phone: 'line' },
    { key: 'who', header: who, cell: (r) => <span className="text-zinc-900">{r.partyName}</span>, phone: 'title' },
    { key: 'kg', header: 'Weight', cell: (r) => kg(r.netKg), align: 'right', phone: 'line' },
    { key: 'total', header: 'Amount (₹)', cell: (r) => amount(r.total), align: 'right', phone: 'value' },
    { key: 'due', header: 'Pending (₹)', cell: (r) => (r.balance > 0.004 ? <span className="text-red-700">{amount(r.balance)}<span className="md:hidden"> pending</span></span> : <span className="max-md:hidden text-zinc-500">0.00</span>), align: 'right', phone: 'line' },
  ]
  const expenseColumns: Column<Expense>[] = [
    { key: 'type', header: 'Type', cell: (r) => CATEGORY_LABELS[r.category], phone: 'line' },
    { key: 'to', header: 'Paid to', cell: (r) => <span className="text-zinc-900">{r.paidTo}</span>, phone: 'title' },
    { key: 'mode', header: 'Paid by', cell: (r) => paidBy(r, data.bankAccounts), phone: 'line' },
    { key: 'amount', header: 'Amount (₹)', cell: (r) => amount(r.amount), align: 'right', phone: 'value' },
  ]
  const oldColumns: Column<OldPayment>[] = [
    { key: 'type', header: 'Type', cell: (r) => (r.kind === 'sales' ? 'Received' : 'Paid'), phone: 'line' },
    { key: 'name', header: 'Name', cell: (r) => <span className="text-zinc-900">{r.bill.partyName}</span>, phone: 'title' },
    { key: 'bill', header: 'Bill no.', cell: (r) => r.bill.billNo, phone: 'line' },
    { key: 'amount', header: 'Amount (₹)', cell: (r) => amount(r.amount), align: 'right', phone: 'value' },
  ]
  const stockColumns: Column<StockEntry>[] = [
    { key: 'type', header: 'Type', cell: (r) => (r.kind === 'waste' ? 'Spoiled' : 'Stock added'), phone: 'title' },
    { key: 'why', header: 'Reason', cell: (r) => r.reason, phone: 'line' },
    { key: 'kg', header: 'Weight', cell: (r) => kg(r.kg), align: 'right', phone: 'value' },
  ]
  const bills = (kind: TradeKind, title: string, who: string, total: number, weightKg: number) => (
    <Panel title={title} right={<Add onClick={() => open({ kind, date: day })} />}>
      <Table columns={billColumns(who)} rows={on(data[kind])} rowKey={(r) => r.id!} onRowClick={(r) => open({ kind: 'bill', of: kind, trade: r })} footer={{ bill: 'Total', kg: kg(weightKg), total: amount(total) }} empty={<None />} />
    </Panel>
  )
  return (
    <>
      <PageHead
        title="Day book"
        note={longDate(day)}
        actions={
          <>
            <button className="btn btn-line px-2" onClick={() => setDay(addDays(day, -1))} aria-label="Day before">
              <ChevronLeft size={18} />
            </button>
            <input type="date" className="input w-auto" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Select a day" />
            <button className="btn btn-line px-2" onClick={() => setDay(addDays(day, 1))} disabled={isToday} aria-label="Day after">
              <ChevronRight size={18} />
            </button>
            <button className="btn btn-line" onClick={() => setDay(today())} disabled={isToday}>
              Today
            </button>
          </>
        }
      />
      <Figures
        items={[
          { label: 'Money received', value: money(t.received) },
          { label: 'Money paid, with expenses', value: money(t.paid + t.expenses) },
          { label: isToday ? 'Stock in hand' : 'Stock at day end', value: kg(stock), warn: stock < 0, note: stock < 0 ? 'Sales are more than purchases. Add the missing stock.' : undefined },
          ...(isOwner ? [{ label: 'Profit', value: money(t.profit), warn: t.profit < 0 }] : []),
        ]}
      />
      <div className="grid xl:grid-cols-2 gap-3 items-start">
        {bills('purchases', 'Purchases', 'Farmer', t.purchases, t.boughtKg)}
        {bills('sales', 'Sales', 'Buyer', t.sales, t.soldKg)}
        <Panel title="Expenses" right={<Add onClick={() => open({ kind: 'expense', date: day })} />}>
          <Table columns={expenseColumns} rows={on(data.expenses)} rowKey={(r) => r.id!} onRowClick={(r) => open({ kind: 'expense', expense: r })} footer={{ type: 'Total', amount: amount(t.expenses) }} empty={<None />} />
        </Panel>
        <Panel title="Payments on older bills">
          <Table columns={oldColumns} rows={older} rowKey={(r) => r.id} onRowClick={(r) => open({ kind: 'bill', of: r.kind, trade: r.bill })} empty={<None />} />
        </Panel>
        {stockRows.length > 0 && (
          <Panel title="Spoiled and added stock">
            <Table columns={stockColumns} rows={stockRows} rowKey={(r) => r.id!} onRowClick={(r) => open({ kind: 'stock', entry: r })} />
          </Panel>
        )}
      </div>
    </>
  )
}

const None = (): ReactNode => <p className="px-3 py-3 text-zinc-600">No entries</p>
const Add = ({ onClick }: { onClick: () => void }) => (
  <button className="text-accent-700 hover:underline h-9 px-1" onClick={onClick}>
    Add
  </button>
)
