import { useMemo, useState } from 'react'
import { NavLink, Navigate, useParams } from 'react-router-dom'
import { groupByPeriod, outstanding, sum, totalsFor, useAllData, type PartyOutstanding, type PeriodRow } from '../lib/data'
import { CATEGORIES, CATEGORY_LABELS, fmtDate, fmtMonth, kg, money, rangeFor, rangeLabel, today } from '../lib/format'
import { useAuth } from '../lib/auth'
import type { ExportSpec } from '../lib/export'
import { Columns } from '../components/Columns'
import { Empty, Figures, Loading, PageHead } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { DateRangePicker, Toolbar } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

const REPORTS = [
  { id: 'daily', label: 'Day by day' },
  { id: 'monthly', label: 'Month by month' },
  { id: 'income', label: 'Sales income' },
  { id: 'buyers', label: 'Buyers who owe you' },
  { id: 'farmers', label: 'Farmers to pay' },
  { id: 'profit', label: 'Profit and loss', owner: true },
]

export function ReportsPage() {
  const { isOwner } = useAuth()
  const { id } = useParams()
  const data = useAllData()
  const list = REPORTS.filter((r) => isOwner || !r.owner)
  if (!list.some((r) => r.id === id)) return <Navigate to="/reports/daily" replace />
  return (
    <>
      <PageHead title="Reports" />
      <div className="grid lg:grid-cols-[15rem_1fr] gap-4 items-start">
        <nav className="flex lg:flex-col overflow-x-auto sheet lg:py-1 no-print" aria-label="Reports">
          {list.map((r) => (
            <NavLink key={r.id} to={`/reports/${r.id}`} className={({ isActive }) => `px-4 h-11 flex items-center shrink-0 font-semibold -outline-offset-2 ${isActive ? 'bg-beet-900 text-white' : 'text-zinc-700 hover:bg-zinc-50'}`}>
              {r.label}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0">
          {!data ? <Loading /> : id === 'daily' ? <Accounts key="d" period="day" /> : id === 'monthly' ? <Accounts key="m" period="month" /> : id === 'income' ? <Income /> : id === 'profit' ? <ProfitLoss /> : <Dues key={id} type={id === 'buyers' ? 'customer' : 'supplier'} />}
        </div>
      </div>
    </>
  )
}

const strong = (v: string) => <span className="font-semibold text-zinc-900">{v}</span>
const signed = (n: number) => <span className={`font-semibold ${n < 0 ? 'text-red-700' : 'text-zinc-900'}`}>{money(n)}</span>
const nothing = <Empty title="Nothing in this period" text="Pick another period." />

function Accounts({ period }: { period: 'day' | 'month' }) {
  const data = useAllData()!
  const { isOwner } = useAuth()
  const [range, setRange] = useState(() => rangeFor(period === 'day' ? 'month' : 'fy'))
  const chart = useMemo(() => {
    if (period === 'day') return []
    const last = groupByPeriod(data, { from: '', to: '' }, 'month').slice(0, 6).reverse()
    return last.map((r) => ({ label: fmtMonth(r.key), sales: r.sales, purchases: r.purchases, expenses: r.expenses }))
  }, [data, period])
  const rows = useMemo(() => groupByPeriod(data, range, period), [data, range, period])
  const t = totalsFor(data, range)
  const label = (r: PeriodRow) => (period === 'day' ? fmtDate(r.key) : fmtMonth(r.key))
  const first = period === 'day' ? 'Date' : 'Month'
  const figures: { key: string; header: string; get: (r: Omit<PeriodRow, 'key'>) => number }[] = [
    { key: 'purchases', header: 'Bought', get: (r) => r.purchases },
    { key: 'paid', header: 'Paid to farmers', get: (r) => r.paid },
    { key: 'sales', header: 'Sold', get: (r) => r.sales },
    { key: 'received', header: 'Received', get: (r) => r.received },
    { key: 'expenses', header: 'Expenses', get: (r) => r.expenses },
    ...(isOwner ? [{ key: 'profit', header: 'Profit', get: (r: Omit<PeriodRow, 'key'>) => r.profit }] : []),
  ]
  const columns: Column<PeriodRow>[] = [
    { key: 'key', header: first, cell: (r) => strong(label(r)), phone: 'title' },
    ...figures.map((f): Column<PeriodRow> => ({ key: f.key, header: f.header, cell: (r) => (f.key === 'profit' ? signed(r.profit) : money(f.get(r))), align: 'right', phone: f.key === 'profit' ? 'value' : 'note' })),
  ]
  return (
    <>
      <Toolbar>
        <DateRangePicker value={range} onChange={setRange} />
        <div className="ml-auto">
          <ExportMenu
            spec={() => ({
              title: period === 'day' ? 'Daily accounts' : 'Monthly accounts',
              subtitle: rangeLabel(range),
              filename: `${period === 'day' ? 'daily' : 'monthly'}-accounts-${range.from || 'all'}`,
              rows,
              landscape: true,
              columns: [{ header: first, value: label }, ...figures.map((f) => ({ header: f.header, value: f.get, type: 'money' as const }))],
              totals: { [first]: 'Total', ...Object.fromEntries(figures.map((f) => [f.header, f.get(t)])) },
            })}
          />
        </div>
      </Toolbar>
      <div className="sheet">
        <Table columns={columns} rows={rows} rowKey={(r) => r.key} footer={{ key: 'Total', ...Object.fromEntries(figures.map((f) => [f.key, money(f.get(t))])) }} empty={nothing} />
      </div>
      {chart.length > 1 && (
        <section className="sheet p-4 mt-4 max-w-3xl">
          <Columns
            title="Last 6 months"
            data={chart}
            series={[
              { key: 'purchases', label: 'Bought', color: 'var(--color-leaf-500)' },
              { key: 'sales', label: 'Sold', color: 'var(--color-beet-600)' },
              { key: 'expenses', label: 'Expenses', color: 'var(--color-iris-500)' },
            ]}
          />
        </section>
      )}
      <p className="mt-2 text-sm text-zinc-600">Paid and Received count money on the day it changed hands, also for older bills.{isOwner && ' Profit is low on days you buy and high on days you sell that stock, so check it by month.'}</p>
    </>
  )
}

function Income() {
  const data = useAllData()!
  const [range, setRange] = useState(() => rangeFor('month'))
  const rows = useMemo(() => groupByPeriod(data, range, 'day').filter((r) => r.salesCount || r.received), [data, range])
  const t = totalsFor(data, range)
  const columns: Column<PeriodRow>[] = [
    { key: 'key', header: 'Date', cell: (r) => strong(fmtDate(r.key)), phone: 'title' },
    { key: 'count', header: 'Bills', cell: (r) => r.salesCount, align: 'right', phone: 'note' },
    { key: 'kg', header: 'Weight', cell: (r) => kg(r.soldKg), align: 'right', phone: 'note' },
    { key: 'avg', header: 'Per kg', cell: (r) => (r.soldKg ? money(r.sales / r.soldKg) : '-'), align: 'right', phone: 'note' },
    { key: 'received', header: 'Received', cell: (r) => money(r.received), align: 'right', phone: 'note' },
    { key: 'sales', header: 'Sold for', cell: (r) => strong(money(r.sales)), align: 'right', phone: 'value' },
  ]
  return (
    <>
      <Toolbar>
        <DateRangePicker value={range} onChange={setRange} />
        <div className="ml-auto">
          <ExportMenu
            spec={() => ({
              title: 'Sales income',
              subtitle: rangeLabel(range),
              filename: `income-${range.from || 'all'}`,
              rows,
              columns: [
                { header: 'Date', value: (r) => r.key, type: 'date' },
                { header: 'Bills', value: (r) => r.salesCount, type: 'number' },
                { header: 'Weight kg', value: (r) => r.soldKg, type: 'number' },
                { header: 'Sold for', value: (r) => r.sales, type: 'money' },
                { header: 'Received', value: (r) => r.received, type: 'money' },
              ],
              totals: { Date: 'Total', Bills: t.salesCount, 'Weight kg': t.soldKg, 'Sold for': t.sales, Received: t.received },
            })}
          />
        </div>
      </Toolbar>
      <div className="sheet">
        <Table columns={columns} rows={rows} rowKey={(r) => r.key} footer={{ key: 'Total', count: t.salesCount, kg: kg(t.soldKg), avg: t.soldKg ? money(t.sales / t.soldKg) : '-', received: money(t.received), sales: money(t.sales) }} empty={nothing} />
      </div>
    </>
  )
}

function Dues({ type }: { type: 'customer' | 'supplier' }) {
  const data = useAllData()!
  const [settled, setSettled] = useState(false)
  const buyer = type === 'customer'
  const rows = outstanding(data, type).filter((r) => settled || Math.abs(r.balance) > 0.004).sort((a, b) => b.balance - a.balance)
  const total = sum(rows, (r) => r.balance)
  const who = buyer ? 'Buyer' : 'Farmer'
  const paid = buyer ? 'Received' : 'Paid'
  const columns: Column<PartyOutstanding>[] = [
    { key: 'name', header: who, cell: (r) => strong(r.party.name), phone: 'title' },
    { key: 'phone', header: 'Phone', cell: (r) => r.party.phone, phone: 'line' },
    { key: 'last', header: 'Last bill', cell: (r) => (r.lastDate ? fmtDate(r.lastDate) : '-'), phone: 'line' },
    { key: 'opening', header: 'Old balance', cell: (r) => money(r.opening), align: 'right' },
    { key: 'billed', header: 'Bills', cell: (r) => money(r.billed), align: 'right', phone: 'note' },
    { key: 'paid', header: paid, cell: (r) => money(r.paid), align: 'right', phone: 'note' },
    { key: 'balance', header: 'Balance', cell: (r) => strong(money(r.balance)), align: 'right', phone: 'value' },
  ]
  return (
    <>
      <Toolbar>
        <label className="flex items-center gap-2 h-11">
          <input type="checkbox" className="size-5 accent-beet-700" checked={settled} onChange={(e) => setSettled(e.target.checked)} /> Also show those with no balance
        </label>
        <div className="ml-auto">
          <ExportMenu
            spec={() => ({
              title: buyer ? 'Buyers who owe you' : 'Farmers to pay',
              subtitle: `As on ${fmtDate(today())}`,
              filename: `${buyer ? 'buyers' : 'farmers'}-balance-${today()}`,
              rows,
              columns: [
                { header: who, value: (r) => r.party.name },
                { header: 'Phone', value: (r) => r.party.phone || '' },
                { header: 'Last bill', value: (r) => r.lastDate || '', type: 'date' },
                { header: 'Old balance', value: (r) => r.opening, type: 'money' },
                { header: 'Bills', value: (r) => r.billed, type: 'money' },
                { header: paid, value: (r) => r.paid, type: 'money' },
                { header: 'Balance', value: (r) => r.balance, type: 'money' },
              ],
              totals: { [who]: 'Total', Balance: total },
            })}
          />
        </div>
      </Toolbar>
      <div className="sheet">
        <Table columns={columns} rows={rows} rowKey={(r) => r.party.id!} footer={{ name: 'Total', balance: money(total) }} empty={<Empty title="Nothing pending" text="Everything is settled." />} />
      </div>
    </>
  )
}

function ProfitLoss() {
  const data = useAllData()!
  const [range, setRange] = useState(() => rangeFor('month'))
  const t = totalsFor(data, range)
  const lines: { text: string; n: number; kind?: 'less' | 'sum' }[] = [
    { text: 'Beetroot sold', n: t.sales },
    { text: 'Beetroot bought', n: t.purchases, kind: 'less' },
    { text: 'Left after buying', n: t.sales - t.purchases, kind: 'sum' },
    ...CATEGORIES.map((c) => ({ text: CATEGORY_LABELS[c], n: t.by[c], kind: 'less' as const })),
    { text: t.profit < 0 ? 'Loss' : 'Profit', n: t.profit, kind: 'sum' },
  ]
  const spec = (): ExportSpec<(typeof lines)[number]> => ({
    title: 'Profit and loss',
    subtitle: rangeLabel(range),
    filename: `profit-loss-${range.from || 'all'}`,
    rows: lines,
    columns: [
      { header: 'Details', value: (r) => (r.kind === 'less' ? `Less: ${r.text}` : r.text) },
      { header: 'Amount', value: (r) => r.n, type: 'money' },
    ],
  })
  const perKg = (n: number, w: number) => (w ? money(n / w) : '-')
  return (
    <>
      <Toolbar>
        <DateRangePicker value={range} onChange={setRange} />
        <div className="ml-auto">
          <ExportMenu spec={spec} />
        </div>
      </Toolbar>
      <Figures
        items={[
          { label: 'Bought at, per kg', value: perKg(t.purchases, t.boughtKg) },
          { label: 'Sold at, per kg', value: perKg(t.sales, t.soldKg) },
          { label: 'Profit from each ₹100 sold', value: t.sales ? money((t.profit / t.sales) * 100) : '-', warn: t.profit < 0 },
        ]}
      />
      <dl className="sheet px-4 py-1 divide-y divide-zinc-200">
        {lines.map((l, i) => (
          <div key={l.text} className={`flex justify-between gap-4 py-2.5 tabular-nums ${l.kind === 'sum' ? 'font-bold text-zinc-900 text-lg' : ''} ${i === lines.length - 1 ? 'border-t-2 border-zinc-800! text-2xl!' : ''}`}>
            <dt>{l.text}</dt>
            <dd className={l.kind === 'sum' && l.n < 0 ? 'text-red-700' : ''}>
              {l.kind === 'less' && l.n ? '− ' : ''}
              {money(l.n)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-sm text-zinc-600">Beetroot still in stock is counted as bought, so profit looks lower until it is sold.</p>
    </>
  )
}
