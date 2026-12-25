import { useMemo, useState } from 'react'
import type { Trade } from '../lib/db'
import { matches, sum, useAllData } from '../lib/data'
import { amount, fmtDate, GRADE_LABELS, inRange, kg, MODE_LABELS, rangeFor, rangeLabel } from '../lib/format'
import { KEYS, useEntry, type TradeKind } from '../components/Entry'
import { Choice, Empty, Loading, PageHead } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { DateRangePicker, SearchBox, Toolbar } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

const TEXT = {
  purchases: { title: 'Purchases', add: 'New purchase', who: 'Farmer', paid: 'Paid' },
  sales: { title: 'Sales', add: 'New sale', who: 'Buyer', paid: 'Received' },
}

export function TradesPage({ kind }: { kind: TradeKind }) {
  const T = TEXT[kind]
  const data = useAllData()
  const open = useEntry()
  const [range, setRange] = useState(() => rangeFor('month'))
  const [q, setQ] = useState('')
  const [show, setShow] = useState<'all' | 'due'>('all')
  const rows = useMemo(
    () => (data?.[kind] || []).filter((t) => (show === 'due' ? t.balance > 0.004 : inRange(t.date, range)) && matches(q, t.partyName, t.billNo, t.vehicleNo, t.notes)),
    [data, kind, range, q, show],
  )
  if (!data) return <Loading />
  const total = sum(rows, (r) => r.total)
  const paid = sum(rows, (r) => r.paid)
  const balance = sum(rows, (r) => r.balance)
  const net = sum(rows, (r) => r.netKg)
  const period = show === 'due' ? 'All pending bills' : rangeLabel(range)
  const columns: Column<Trade>[] = [
    { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date), phone: 'line' },
    { key: 'bill', header: 'Bill no.', cell: (r) => r.billNo },
    { key: 'who', header: T.who, cell: (r) => <span className="text-zinc-900">{r.partyName}</span>, phone: 'title' },
    { key: 'net', header: 'Weight', cell: (r) => kg(r.netKg), align: 'right', phone: 'line' },
    { key: 'rate', header: 'Rate (₹)', cell: (r) => `${amount(r.rate)} / ${r.ratePer}`, align: 'right' },
    { key: 'total', header: 'Amount (₹)', cell: (r) => amount(r.total), align: 'right', phone: 'value' },
    { key: 'paid', header: `${T.paid} (₹)`, cell: (r) => amount(r.paid), align: 'right' },
    { key: 'balance', header: 'Pending (₹)', cell: (r) => (r.balance > 0.004 ? <span className="text-red-700">{amount(r.balance)}<span className="md:hidden"> pending</span></span> : <span className="text-zinc-500"><span className="max-md:hidden">0.00</span><span className="md:hidden">Paid</span></span>), align: 'right', phone: 'line' },
  ]
  const add = (
    <button className="btn btn-main" onClick={() => open({ kind })}>
      {T.add} <span className="key">{KEYS[kind]}</span>
    </button>
  )
  return (
    <>
      <PageHead title={T.title} note={`${period}, ${rows.length} ${rows.length === 1 ? 'bill' : 'bills'}`} actions={add} />
      <Toolbar>
        <Choice label="Which bills" value={show} onChange={setShow} options={[{ value: 'all', label: 'All bills' }, { value: 'due', label: 'Pending only' }]} />
        {show === 'all' && <DateRangePicker value={range} onChange={setRange} />}
        <SearchBox value={q} onChange={setQ} placeholder="Search name, bill no. or vehicle" />
        <ExportMenu
          spec={() => ({
            title: `${T.title} register`,
            subtitle: period,
            filename: `${T.title.toLowerCase()}-${show === 'due' ? 'pending' : `${range.from || 'all'}-${range.to}`}`,
            rows,
            landscape: true,
            columns: [
              { header: 'Date', value: (r) => r.date, type: 'date' },
              { header: 'Bill', value: (r) => r.billNo },
              { header: T.who, value: (r) => r.partyName },
              { header: 'Size', value: (r) => GRADE_LABELS[r.grade] },
              { header: 'Bags', value: (r) => r.bags, type: 'number' },
              { header: 'Weight kg', value: (r) => r.grossKg, type: 'number' },
              { header: 'Less kg', value: (r) => r.lessKg, type: 'number' },
              { header: 'Net kg', value: (r) => r.netKg, type: 'number' },
              { header: 'Rate', value: (r) => r.rate, type: 'money' },
              { header: 'Per', value: (r) => r.ratePer },
              { header: 'Total', value: (r) => r.total, type: 'money' },
              { header: T.paid, value: (r) => r.paid, type: 'money' },
              { header: 'Pending', value: (r) => r.balance, type: 'money' },
              { header: 'Mode', value: (r) => MODE_LABELS[r.mode] },
            ],
            totals: { Date: 'Total', Bags: sum(rows, (r) => r.bags), 'Net kg': net, Total: total, [T.paid]: paid, Pending: balance },
          })}
        />
      </Toolbar>
      <div className="sheet">
        <Table
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id!}
          onRowClick={(r) => open({ kind: 'bill', of: kind, trade: r })}
          footer={{ date: 'Total', net: kg(net), total: amount(total), paid: amount(paid), balance: amount(balance) }}
          empty={<Empty title="No bills here" text={show === 'due' ? 'Nothing is pending.' : `Press ${T.add}, or select another period.`} />}
        />
      </div>
    </>
  )
}
