import { useMemo, useState } from 'react'
import { NavLink, Navigate, useParams } from 'react-router-dom'
import { groupByPeriod, outstanding, sum, totalsFor, useAllData, type AllData, type PartyOutstanding, type PeriodRow } from '../lib/data'
import { amount, CATEGORIES, CATEGORY_LABELS, fmtDate, fmtMonth, kg, money, PRESET_LABELS, rangeFor, rangeLabel, today } from '../lib/format'
import { useAuth } from '../lib/auth'
import { fullReport } from '../lib/fullReport'
import type { ExportSpec } from '../lib/export'
import { Columns } from '../components/Columns'
import { Empty, Figures, Lines, Loading, PageHead, useUi } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { DateRangePicker, Toolbar } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

const REPORTS = [
  { id: 'daily', label: 'Daily accounts' },
  { id: 'monthly', label: 'Monthly accounts' },
  { id: 'income', label: 'Sales income' },
  { id: 'buyers', label: 'To receive from buyers' },
  { id: 'farmers', label: 'To pay to farmers' },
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
      <PageHead title="Reports" actions={isOwner && data && <FullReport data={data} />} />
      <div className="grid lg:grid-cols-[14rem_minmax(0,1fr)] gap-3 items-start">
        <nav className="flex lg:flex-col overflow-x-auto sheet no-print" aria-label="Reports">
          {list.map((r) => (
            <NavLink key={r.id} to={`/reports/${r.id}`} className={({ isActive }) => `px-3 h-11 md:h-9 flex items-center shrink-0 -outline-offset-2 lg:border-b last:border-b-0 border-zinc-200 ${isActive ? 'bg-accent-100 text-accent-800 font-semibold' : 'hover:bg-accent-50'}`}>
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

/** Everything of the chosen period in one Excel file. */
function FullReport({ data }: { data: AllData }) {
  const { toast } = useUi()
  const [preset, setPreset] = useState<'month' | 'lastMonth' | 'fy' | 'all'>('fy')
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await fullReport(data, rangeFor(preset))
      toast('Full report downloaded')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    setBusy(false)
  }
  return (
    <>
      <select className="input w-auto pr-7" value={preset} onChange={(e) => setPreset(e.target.value as typeof preset)} aria-label="Period of the full report">
        {(['month', 'lastMonth', 'fy', 'all'] as const).map((p) => (
          <option key={p} value={p}>
            {PRESET_LABELS[p]}
          </option>
        ))}
      </select>
      <button className="btn btn-main" onClick={run} disabled={busy}>
        {busy ? 'Preparing…' : 'Full report (Excel)'}
      </button>
    </>
  )
}

const strong = (v: string) => <span className="font-semibold text-zinc-900">{v}</span>
const signed = (n: number) => <span className={`font-semibold ${n < 0 ? 'text-red-700' : 'text-zinc-900'}`}>{amount(n)}</span>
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
    { key: 'purchases', header: 'Purchases', get: (r) => r.purchases },
    { key: 'paid', header: 'Paid to farmers', get: (r) => r.paid },
    { key: 'sales', header: 'Sales', get: (r) => r.sales },
    { key: 'received', header: 'Received', get: (r) => r.received },
    { key: 'expenses', header: 'Expenses', get: (r) => r.expenses },
    ...(isOwner ? [{ key: 'profit', header: 'Profit', get: (r: Omit<PeriodRow, 'key'>) => r.profit }] : []),
  ]
  const columns: Column<PeriodRow>[] = [
    { key: 'key', header: first, cell: (r) => strong(label(r)), phone: 'title' },
    ...figures.map((f): Column<PeriodRow> => ({ key: f.key, header: f.header, cell: (r) => (f.key === 'profit' ? signed(r.profit) : amount(f.get(r))), align: 'right', phone: f.key === 'profit' ? 'value' : 'note' })),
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
        <Table columns={columns} rows={rows} rowKey={(r) => r.key} footer={{ key: 'Total', ...Object.fromEntries(figures.map((f) => [f.key, amount(f.get(t))])) }} empty={nothing} />
      </div>
      {chart.length > 1 && (
        <section className="sheet p-3 mt-3 max-w-3xl">
          <Columns
            title="Last 6 months"
            data={chart}
            series={[
              { key: 'purchases', label: 'Purchases', color: 'var(--color-chart-1)' },
              { key: 'sales', label: 'Sales', color: 'var(--color-chart-2)' },
              { key: 'expenses', label: 'Expenses', color: 'var(--color-chart-3)' },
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
    { key: 'avg', header: 'Average rate', cell: (r) => (r.soldKg ? amount(r.sales / r.soldKg) : '-'), align: 'right', phone: 'note' },
    { key: 'received', header: 'Received', cell: (r) => amount(r.received), align: 'right', phone: 'note' },
    { key: 'sales', header: 'Sales', cell: (r) => strong(amount(r.sales)), align: 'right', phone: 'value' },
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
                { header: 'Sales', value: (r) => r.sales, type: 'money' },
                { header: 'Received', value: (r) => r.received, type: 'money' },
              ],
              totals: { Date: 'Total', Bills: t.salesCount, 'Weight kg': t.soldKg, 'Sales': t.sales, Received: t.received },
            })}
          />
        </div>
      </Toolbar>
      <div className="sheet">
        <Table columns={columns} rows={rows} rowKey={(r) => r.key} footer={{ key: 'Total', count: t.salesCount, kg: kg(t.soldKg), avg: t.soldKg ? amount(t.sales / t.soldKg) : '-', received: amount(t.received), sales: amount(t.sales) }} empty={nothing} />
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
    { key: 'opening', header: 'Old balance', cell: (r) => amount(r.opening), align: 'right' },
    { key: 'billed', header: 'Bills', cell: (r) => amount(r.billed), align: 'right', phone: 'note' },
    { key: 'paid', header: paid, cell: (r) => amount(r.paid), align: 'right', phone: 'note' },
    { key: 'balance', header: 'Balance', cell: (r) => strong(amount(r.balance)), align: 'right', phone: 'value' },
  ]
  return (
    <>
      <Toolbar>
        <label className="flex items-center gap-2 h-11">
          <input type="checkbox" className="size-4 accent-accent-700" checked={settled} onChange={(e) => setSettled(e.target.checked)} /> Also show those with no balance
        </label>
        <div className="ml-auto">
          <ExportMenu
            spec={() => ({
              title: buyer ? 'To receive from buyers' : 'To pay to farmers',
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
        <Table columns={columns} rows={rows} rowKey={(r) => r.party.id!} footer={{ name: 'Total', balance: amount(total) }} empty={<Empty title="Nothing pending" text="Everything is settled." />} />
      </div>
    </>
  )
}

function ProfitLoss() {
  const data = useAllData()!
  const [range, setRange] = useState(() => rangeFor('month'))
  const t = totalsFor(data, range)
  const lines: { text: string; n: number; kind?: 'less' | 'sum' }[] = [
    { text: 'Sales', n: t.sales },
    { text: 'Purchases', n: t.purchases, kind: 'less' },
    { text: 'Gross profit', n: t.sales - t.purchases, kind: 'sum' },
    ...CATEGORIES.map((c) => ({ text: CATEGORY_LABELS[c], n: t.by[c], kind: 'less' as const })),
    { text: t.profit < 0 ? 'Net loss' : 'Net profit', n: t.profit, kind: 'sum' },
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
          { label: 'Purchase rate per kg', value: perKg(t.purchases, t.boughtKg) },
          { label: 'Sale rate per kg', value: perKg(t.sales, t.soldKg) },
          { label: 'Profit from each ₹100 sold', value: t.sales ? money((t.profit / t.sales) * 100) : '-', warn: t.profit < 0 },
        ]}
      />
      <div className="sheet max-w-2xl">
        <Lines rows={lines.map((l) => ({ label: l.kind === 'less' ? `Less: ${l.text}` : l.text, value: amount(l.n), strong: l.kind === 'sum', warn: l.kind === 'sum' && l.n < 0 }))} />
      </div>
      <p className="mt-2 text-sm text-zinc-600">Beetroot still in stock is counted as purchased, so profit looks lower until it is sold.</p>
    </>
  )
}
