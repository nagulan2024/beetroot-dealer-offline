import { Link } from 'react-router-dom'
import { capitalLines, moneyIn, outstanding, stockKg, sum, totalsFor, useAllData } from '../lib/data'
import { useAuth } from '../lib/auth'
import { amount, CATEGORY_LABELS, kg, longDate, money, today } from '../lib/format'
import { useEntry, KEYS } from '../components/Entry'
import { Empty, Lines, Loading, PageHead, Panel } from '../components/ui'
import { Table, type Column } from '../components/Table'

interface Line {
  id: string
  at: number
  type: string
  bill?: string
  name: string
  kg?: number
  value?: number
  due?: number
  go: () => void
}

/** First page: buttons for a new entry, today's register, and what is pending. */
export function Home() {
  const data = useAllData()
  const open = useEntry()
  const { isOwner } = useAuth()
  if (!data) return <Loading />
  const day = today()
  const t = totalsFor(data, { from: day, to: day })
  const owing = (type: 'customer' | 'supplier') => outstanding(data, type).filter((r) => r.balance > 0.004).sort((a, b) => b.balance - a.balance)
  const buyers = owing('customer')
  const farmers = owing('supplier')
  const stock = stockKg(data)
  const places = isOwner ? moneyIn(data) : new Map()
  const cash = places.get('cash') || 0
  const bank = sum([...places], ([k, v]) => (k === 'cash' ? 0 : v))
  const capital = capitalLines(data).at(-1)?.balance || 0
  const on = <T extends { date: string }>(rows: T[]) => rows.filter((r) => r.date === day)
  const bills = (['sales', 'purchases'] as const).flatMap((kind) => on(data[kind]).map((b): Line => ({ id: b.billNo, at: b.createdAt, type: kind === 'sales' ? 'Sale' : 'Purchase', bill: b.billNo, name: b.partyName, kg: b.netKg, value: b.total, due: b.balance, go: () => open({ kind: 'bill', of: kind, trade: b }) })))
  const older = (['sales', 'purchases'] as const).flatMap((kind) => data[kind].filter((b) => b.date !== day).flatMap((b) => on(b.payments).map((p, i): Line => ({ id: `${b.billNo}-${i}`, at: 0, type: kind === 'sales' ? 'Received' : 'Paid', bill: b.billNo, name: b.partyName, value: p.amount, go: () => open({ kind: 'bill', of: kind, trade: b }) }))))
  const lines: Line[] = [
    ...bills,
    ...on(data.expenses).map((e): Line => ({ id: `e${e.id}`, at: e.createdAt, type: 'Expense', name: `${CATEGORY_LABELS[e.category]}, ${e.paidTo}`, value: e.amount, go: () => open({ kind: 'expense', expense: e }) })),
    ...on(data.stock).map((s): Line => ({ id: `s${s.id}`, at: s.createdAt, type: s.kind === 'waste' ? 'Spoiled' : 'Stock added', name: s.reason || '', kg: s.kg, go: () => open({ kind: 'stock', entry: s }) })),
    ...older,
  ].sort((a, b) => b.at - a.at)
  const columns: Column<Line>[] = [
    { key: 'type', header: 'Type', cell: (r) => r.type, phone: 'line' },
    { key: 'bill', header: 'Bill no.', cell: (r) => r.bill },
    { key: 'name', header: 'Name', cell: (r) => <span className="text-zinc-900">{r.name || r.type}</span>, phone: 'title' },
    { key: 'kg', header: 'Weight', cell: (r) => (r.kg ? kg(r.kg) : ''), align: 'right', phone: 'line' },
    { key: 'value', header: 'Amount (₹)', cell: (r) => (r.value === undefined ? '' : amount(r.value)), align: 'right', phone: 'value' },
    { key: 'due', header: 'Pending (₹)', cell: (r) => (r.due && r.due > 0.004 ? <span className="text-red-700">{amount(r.due)}<span className="md:hidden"> pending</span></span> : ''), align: 'right', phone: 'line' },
  ]
  const actions = [
    { text: 'New purchase', key: KEYS.purchases, go: () => open({ kind: 'purchases' }) },
    { text: 'New sale', key: KEYS.sales, go: () => open({ kind: 'sales' }) },
    { text: 'Payment', key: KEYS.money, go: () => open({ kind: 'money' }) },
    { text: 'Expense', key: KEYS.expense, go: () => open({ kind: 'expense' }) },
  ]
  return (
    <>
      <PageHead title={longDate(day)} />
      <div className="grid grid-cols-2 md:flex gap-2 mb-3">
        {actions.map((a, i) => (
          <button key={a.text} className={`btn md:min-w-40 ${i < 2 ? 'btn-main' : 'btn-line'}`} onClick={a.go}>
            {a.text} <span className="key">{a.key}</span>
          </button>
        ))}
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_21rem] gap-3 items-start">
        <Panel className="max-lg:order-2" title="Today's entries" right={<Link to="/day-book" className="text-accent-700 font-semibold hover:underline">Day book</Link>}>
          <Table columns={columns} rows={lines} rowKey={(r) => r.id} onRowClick={(r) => r.go()} empty={<Empty title="No entries today" text="Start with New purchase or New sale." />} />
        </Panel>
        <div className="grid gap-3">
          <Panel title="Balance now">
            <Lines
              rows={[
                { label: 'To receive from buyers', to: '/people/buyers', value: money(sum(buyers, (r) => r.balance)), strong: true },
                { label: 'To pay to farmers', to: '/people/farmers', value: money(sum(farmers, (r) => r.balance)), strong: true },
                { label: 'Stock in hand', to: '/stock', value: kg(stock), warn: stock < 0, strong: true },
                ...(isOwner
                  ? [
                      { label: 'Cash in hand', to: '/bank', value: money(cash), warn: cash < 0, strong: true },
                      { label: 'In bank', to: '/bank', value: money(bank), warn: bank < 0, strong: true },
                      { label: 'Own capital', to: '/capital', value: money(capital), warn: capital < 0, strong: true },
                    ]
                  : []),
              ]}
            />
          </Panel>
          <Panel title="Today" className="max-lg:hidden" right={<Link to="/business" className="text-accent-700 font-semibold hover:underline">Business dashboard</Link>}>
            <Lines
              rows={[
                { label: 'Purchases', value: money(t.purchases) },
                { label: 'Sales', value: money(t.sales) },
                { label: 'Expenses', value: money(t.expenses) },
                { label: 'Money received', value: money(t.received) },
                { label: 'Money paid', value: money(t.paid + t.expenses) },
              ]}
            />
          </Panel>
          {buyers.length > 0 && (
            <Panel title="Highest pending buyers" className="max-lg:hidden">
              <Lines rows={buyers.slice(0, 5).map((r) => ({ label: r.party.name, to: `/people/buyers/${r.party.id}`, value: money(r.balance) }))} />
            </Panel>
          )}
        </div>
      </div>
    </>
  )
}
