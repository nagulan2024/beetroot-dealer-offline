import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import type { Trade } from '../lib/db'
import { matches, sum, useAllData } from '../lib/data'
import { fmtDate, GRADE_LABELS, inRange, kg, MODE_LABELS, money, rangeFor, rangeLabel, weight } from '../lib/format'
import { useEntry, type TradeKind } from '../components/Entry'
import { Choice, Empty, Loading, PageHead } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { DateRangePicker, SearchBox, Toolbar } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

const TEXT = {
  purchases: { title: 'Buying', add: 'Buy', who: 'Farmer', paid: 'Paid', did: 'bought' },
  sales: { title: 'Selling', add: 'Sell', who: 'Buyer', paid: 'Received', did: 'sold' },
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
    { key: 'who', header: T.who, cell: (r) => <span className="font-semibold text-zinc-900">{r.partyName}</span>, phone: 'title' },
    { key: 'net', header: 'Weight', cell: (r) => kg(r.netKg), align: 'right', phone: 'line' },
    { key: 'total', header: 'Total', cell: (r) => <span className="font-semibold text-zinc-900">{money(r.total)}</span>, align: 'right', phone: 'value' },
    { key: 'balance', header: 'Pending', cell: (r) => (r.balance > 0.004 ? <span className="font-semibold text-red-700">{money(r.balance)}<span className="md:hidden"> pending</span></span> : <span className="text-leaf-700">Paid</span>), align: 'right', phone: 'line' },
  ]
  const add = (
    <button className="btn btn-main h-13 px-6 text-lg" onClick={() => open({ kind })}>
      <Plus size={20} /> {T.add}
    </button>
  )
  return (
    <>
      <PageHead title={T.title} note={`${weight(net)} ${T.did} for ${money(total)}${balance > 0 ? `, ${money(balance)} pending` : ''}`} actions={add} />
      <Toolbar>
        <Choice label="Which bills" value={show} onChange={setShow} options={[{ value: 'all', label: 'All bills' }, { value: 'due', label: 'Pending only' }]} />
        {show === 'all' && <DateRangePicker value={range} onChange={setRange} />}
        <SearchBox value={q} onChange={setQ} placeholder="Find a name" />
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
          empty={<Empty title="No bills here" text={show === 'due' ? 'Nothing is pending.' : `Press ${T.add} to write the first one, or pick another period.`} />}
        />
      </div>
    </>
  )
}
