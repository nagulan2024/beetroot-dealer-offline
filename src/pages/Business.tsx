import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Link, Navigate, NavLink, useParams } from 'react-router-dom'
import type { Trade } from '../lib/db'
import { cashLines, groupBy, groupByPeriod, outstanding, sum, totalsFor, useAllData, type AllData, type CashLine } from '../lib/data'
import { amount, CATEGORIES, CATEGORY_LABELS, fmtDate, kg, lastMonths, money, paidBy, rangeFor, shortMonth } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry, type TradeKind } from '../components/Entry'
import { Columns, type Series } from '../components/Columns'
import { Empty, Figures, Lines, Loading, PageHead, Panel } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { CashBook } from './CashBook'

const TABS = [
  { id: 'sales', label: 'Sales' },
  { id: 'purchases', label: 'Purchases' },
  { id: 'income', label: 'Income' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'cash-book', label: 'Cash book', owner: true },
]
const day = () => rangeFor('today')
const month = () => rangeFor('month')

/** The business at a glance: one tab each for sales, purchases, money received, expenses and the cash book. */
export function BusinessPage() {
  const { tab } = useParams()
  const { isOwner } = useAuth()
  const data = useAllData()
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab])
  const tabs = TABS.filter((t) => isOwner || !t.owner)
  if (!tabs.some((t) => t.id === tab)) return <Navigate to="/business/sales" replace />
  return (
    <>
      <PageHead title="Business dashboard" />
      <nav ref={nav} className="flex overflow-x-auto border-b border-zinc-400 mb-3 no-print" aria-label="Business">
        {tabs.map((t) => (
          <NavLink key={t.id} to={`/business/${t.id}`} className={({ isActive }) => `px-3 md:px-4 h-11 md:h-9 flex items-center shrink-0 font-semibold border-b-[3px] -outline-offset-2 ${isActive ? 'border-accent-700 text-accent-800 bg-white' : 'border-transparent text-zinc-700 hover:bg-zinc-200'}`}>
            {t.label}
          </NavLink>
        ))}
      </nav>
      {!data ? <Loading /> : tab === 'sales' || tab === 'purchases' ? <Bills key={tab} kind={tab} data={data} /> : tab === 'income' ? <Income data={data} /> : tab === 'expenses' ? <Spending data={data} /> : <CashBook data={data} />}
    </>
  )
}

const More = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="text-accent-700 hover:underline">
    {children}
  </Link>
)

/** Chart and side panel in one row, the latest entries below. */
function Board({ chart, side, latest }: { chart: ReactNode; side: ReactNode; latest: ReactNode }) {
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-3 items-start">
      <div className="sheet p-3">{chart}</div>
      {side}
      <div className="lg:col-span-2 min-w-0">{latest}</div>
    </div>
  )
}

function useMonths(data: AllData, n: number) {
  return useMemo(() => {
    const rows = new Map(groupByPeriod(data, { from: '', to: '' }, 'month').map((r) => [r.key, r]))
    return lastMonths(n).map((k) => ({ label: shortMonth(k), sales: rows.get(k)?.sales || 0, purchases: rows.get(k)?.purchases || 0, received: rows.get(k)?.received || 0, paid: rows.get(k)?.paid || 0, expenses: rows.get(k)?.expenses || 0 }))
  }, [data, n])
}

function Bills({ kind, data }: { kind: TradeKind; data: AllData }) {
  const open = useEntry()
  const sale = kind === 'sales'
  const t = totalsFor(data, day())
  const m = totalsFor(data, month())
  const people = outstanding(data, sale ? 'customer' : 'supplier').filter((r) => r.balance > 0.004).sort((a, b) => b.balance - a.balance)
  const color = sale ? 'var(--color-chart-2)' : 'var(--color-chart-1)'
  const series: Series[] = sale ? [{ key: 'sales', label: 'Sales', color }, { key: 'received', label: 'Received', color: 'var(--color-chart-3)' }] : [{ key: 'purchases', label: 'Purchases', color }, { key: 'paid', label: 'Paid', color: 'var(--color-chart-2)' }]
  const tab = sale ? 'buyers' : 'farmers'
  const columns: Column<Trade>[] = [
    { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date), phone: 'line' },
    { key: 'bill', header: 'Bill no.', cell: (r) => r.billNo },
    { key: 'who', header: sale ? 'Buyer' : 'Farmer', cell: (r) => <span className="text-zinc-900">{r.partyName}</span>, phone: 'title' },
    { key: 'kg', header: 'Weight', cell: (r) => kg(r.netKg), align: 'right', phone: 'line' },
    { key: 'total', header: 'Amount (₹)', cell: (r) => amount(r.total), align: 'right', phone: 'value' },
    { key: 'due', header: 'Pending (₹)', cell: (r) => (r.balance > 0.004 ? <span className="text-red-700">{amount(r.balance)}<span className="md:hidden"> pending</span></span> : <span className="max-md:hidden text-zinc-500">0.00</span>), align: 'right', phone: 'line' },
  ]
  return (
    <>
      <Figures
        items={[
          { label: `${sale ? 'Sales' : 'Purchases'} today`, value: money(sale ? t.sales : t.purchases), note: kg(sale ? t.soldKg : t.boughtKg) },
          { label: `${sale ? 'Sales' : 'Purchases'} this month`, value: money(sale ? m.sales : m.purchases), note: kg(sale ? m.soldKg : m.boughtKg) },
          { label: `${sale ? 'Received' : 'Paid'} this month`, value: money(sale ? m.received : m.paid) },
          { label: sale ? 'To receive from buyers' : 'To pay to farmers', value: money(sum(people, (r) => r.balance)) },
        ]}
      />
      <Board
        chart={<Columns title="Last 6 months" data={useMonths(data, 6)} series={series} />}
        side={
          <Panel title={sale ? 'Highest to receive' : 'Highest to pay'} right={<More to={`/people/${tab}`}>All</More>}>
            {people.length ? <Lines rows={people.slice(0, 8).map((r) => ({ label: r.party.name, to: `/people/${tab}/${r.party.id}`, value: money(r.balance) }))} /> : <Empty title="Nothing pending" />}
          </Panel>
        }
        latest={
          <Panel title="Latest bills" right={<More to={sale ? '/selling' : '/buying'}>{sale ? 'All sales' : 'All purchases'}</More>}>
            <Table columns={columns} rows={data[kind].slice(0, 8)} rowKey={(r) => r.id!} onRowClick={(r) => open({ kind: 'bill', of: kind, trade: r })} empty={<Empty title="No bills yet" />} />
          </Panel>
        }
      />
    </>
  )
}

function Income({ data }: { data: AllData }) {
  const open = useEntry()
  const received = useMemo(() => cashLines(data).filter((l) => l.type === 'Received' && l.in > 0).reverse(), [data])
  const m = month()
  const thisMonth = received.filter((l) => l.date >= m.from && l.date <= m.to)
  const byBuyer = groupBy(thisMonth, (l) => l.name).map(([name, l]) => ({ name, n: sum(l, (x) => x.in), id: l[0].bill!.trade.partyId })).sort((a, b) => b.n - a.n)
  const columns: Column<CashLine>[] = [
    { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date), phone: 'line' },
    { key: 'who', header: 'Received from', cell: (r) => <span className="text-zinc-900">{r.name}</span>, phone: 'title' },
    { key: 'bill', header: 'Bill no.', cell: (r) => r.bill!.trade.billNo, phone: 'line' },
    { key: 'by', header: 'Paid by', cell: (r) => paidBy(r.by, data.bankAccounts), phone: 'line' },
    { key: 'in', header: 'Amount (₹)', cell: (r) => amount(r.in), align: 'right', phone: 'value' },
  ]
  return (
    <>
      <Figures
        items={[
          { label: 'Received today', value: money(totalsFor(data, day()).received) },
          { label: 'Received this month', value: money(totalsFor(data, m).received) },
          { label: 'Received last month', value: money(totalsFor(data, rangeFor('lastMonth')).received) },
          { label: 'This financial year', value: money(totalsFor(data, rangeFor('fy')).received) },
        ]}
      />
      <Board
        chart={<Columns title="Money received, last 12 months" data={useMonths(data, 12)} series={[{ key: 'received', label: 'Received', color: 'var(--color-chart-3)' }]} />}
        side={
          <Panel title="Paid most this month">
            {byBuyer.length ? <Lines rows={byBuyer.slice(0, 8).map((r) => ({ label: r.name, to: `/people/buyers/${r.id}`, value: money(r.n) }))} /> : <Empty title="Nothing received yet" />}
          </Panel>
        }
        latest={
          <Panel title="Latest money received" right={<More to="/reports/income">Report</More>}>
            <Table columns={columns} rows={received.slice(0, 10)} rowKey={(r) => r.id} onRowClick={(r) => open({ kind: 'bill', of: 'sales', trade: r.bill!.trade })} empty={<Empty title="Nothing received yet" />} />
          </Panel>
        }
      />
    </>
  )
}

function Spending({ data }: { data: AllData }) {
  const open = useEntry()
  const m = totalsFor(data, month())
  const fy = totalsFor(data, rangeFor('fy'))
  const columns: Column<AllData['expenses'][number]>[] = [
    { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date), phone: 'line' },
    { key: 'to', header: 'Paid to', cell: (r) => <span className="text-zinc-900">{r.paidTo}</span>, phone: 'title' },
    { key: 'cat', header: 'Type', cell: (r) => CATEGORY_LABELS[r.category], phone: 'line' },
    { key: 'by', header: 'Paid by', cell: (r) => paidBy(r, data.bankAccounts), phone: 'line' },
    { key: 'amount', header: 'Amount (₹)', cell: (r) => amount(r.amount), align: 'right', phone: 'value' },
  ]
  return (
    <>
      <Figures
        items={[
          { label: 'Expenses today', value: money(totalsFor(data, day()).expenses) },
          { label: 'Expenses this month', value: money(m.expenses) },
          { label: 'Expenses last month', value: money(totalsFor(data, rangeFor('lastMonth')).expenses) },
          { label: 'This financial year', value: money(fy.expenses) },
        ]}
      />
      <Board
        chart={<Columns title="Last 6 months" data={useMonths(data, 6)} series={[{ key: 'expenses', label: 'Expenses', color: 'var(--color-chart-3)' }]} />}
        side={
          <Panel title="By type, this month">
            <Lines rows={[...CATEGORIES.map((c) => ({ label: CATEGORY_LABELS[c], value: money(m.by[c]) })), { label: 'Total', value: money(m.expenses), strong: true }]} />
          </Panel>
        }
        latest={
          <Panel title="Latest expenses" right={<More to="/expenses">All expenses</More>}>
            <Table columns={columns} rows={data.expenses.slice(0, 8)} rowKey={(r) => r.id!} onRowClick={(r) => open({ kind: 'expense', expense: r })} empty={<Empty title="No expenses yet" />} />
          </Panel>
        }
      />
    </>
  )
}
