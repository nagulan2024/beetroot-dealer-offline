import { useMemo, useState } from 'react'
import { cashLines, moneyIn, placeOf, sum, type AllData, type CashLine, type Place } from '../lib/data'
import { accountLabel, amount, fmtDate, inRange, money, paidBy, rangeFor, rangeLabel, round2 } from '../lib/format'
import { useEntry } from '../components/Entry'
import { Empty, Figures } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { DateRangePicker, Toolbar } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

type Row = CashLine & { balance: number }

/** Every rupee in and out of the business with a running balance, for all money or for the cash box or one bank account. */
export function CashBook({ data }: { data: AllData }) {
  const open = useEntry()
  const [range, setRange] = useState(() => rangeFor('month'))
  const [place, setPlace] = useState('all')
  const places = useMemo(() => [...moneyIn(data).keys()], [data])
  const name = (p: Place) => (p === 'cash' ? 'Cash' : p === 'unnamed' ? 'Bank, account not selected' : accountLabel(data.bankAccounts.find((a) => a.id === p)!))
  const { rows, opening, closing } = useMemo(() => {
    const here = (p: Place) => place === 'all' || String(p) === place
    const first = (here('cash') ? data.openingCash : 0) + sum(data.bankAccounts.filter((a) => here(a.id)), (a) => a.openingBalance || 0)
    const lines = cashLines(data).filter((l) => here(placeOf(l.by)))
    const opening = round2(first + sum(lines.filter((l) => range.from && l.date < range.from), (l) => l.in - l.out))
    let balance = opening
    const rows = lines.filter((l) => inRange(l.date, range)).map((l): Row => ({ ...l, balance: (balance = round2(balance + l.in - l.out)) }))
    return { rows, opening, closing: balance }
  }, [data, range, place])
  const totalIn = sum(rows, (r) => r.in)
  const totalOut = sum(rows, (r) => r.out)
  const columns: Column<Row>[] = [
    { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date), phone: 'line' },
    { key: 'type', header: 'Type', cell: (r) => r.type, phone: 'line' },
    { key: 'name', header: 'Name', cell: (r) => <span className="text-zinc-900">{r.name}</span>, phone: 'title' },
    { key: 'detail', header: 'Details', cell: (r) => r.detail, phone: 'line' },
    { key: 'by', header: 'Paid by', cell: (r) => paidBy(r.by, data.bankAccounts), phone: 'line' },
    { key: 'in', header: 'Money in (₹)', cell: (r) => (r.in ? amount(r.in) : ''), align: 'right' },
    { key: 'out', header: 'Money out (₹)', cell: (r) => (r.out ? amount(r.out) : ''), align: 'right' },
    { key: 'change', header: '', cell: (r) => (r.in ? amount(r.in) : `− ${amount(r.out)}`), phone: 'value' },
    { key: 'balance', header: 'Balance (₹)', cell: (r) => <span className={r.balance < 0 ? 'text-red-700' : 'text-zinc-900'}>{amount(r.balance)}</span>, align: 'right', phone: 'note' },
  ]
  return (
    <>
      <Toolbar>
        <select className="input w-auto pr-7 max-w-full" value={place} onChange={(e) => setPlace(e.target.value)} aria-label="Cash or bank account">
          <option value="all">All cash and bank</option>
          {places.map((p) => (
            <option key={p} value={p}>
              {name(p)}
            </option>
          ))}
        </select>
        <DateRangePicker value={range} onChange={setRange} />
        <div className="ml-auto">
          <ExportMenu
            spec={() => ({
              title: 'Cash book',
              subtitle: `${place === 'all' ? 'All cash and bank' : name(places.find((p) => String(p) === place)!)}, ${rangeLabel(range)}`,
              filename: `cash-book-${range.from || 'all'}`,
              rows,
              landscape: true,
              summary: [['Opening balance', amount(opening)], ['Closing balance', amount(closing)]],
              columns: [
                { header: 'Date', value: (r) => r.date, type: 'date' },
                { header: 'Type', value: (r) => r.type },
                { header: 'Name', value: (r) => r.name },
                { header: 'Details', value: (r) => r.detail },
                { header: 'Paid by', value: (r) => paidBy(r.by, data.bankAccounts) },
                { header: 'Money in', value: (r) => r.in, type: 'money' },
                { header: 'Money out', value: (r) => r.out, type: 'money' },
                { header: 'Balance', value: (r) => r.balance, type: 'money' },
              ],
              totals: { Date: 'Total', 'Money in': totalIn, 'Money out': totalOut, Balance: closing },
            })}
          />
        </div>
      </Toolbar>
      <Figures
        items={[
          { label: 'Opening balance', value: money(opening), warn: opening < 0 },
          { label: 'Money in', value: money(totalIn) },
          { label: 'Money out', value: money(totalOut) },
          { label: 'Closing balance', value: money(closing), warn: closing < 0 },
        ]}
      />
      <div className="sheet">
        <Table
          columns={columns}
          rows={[...rows].reverse()}
          rowKey={(r) => r.id}
          onRowClick={(r) => (r.expense ? open({ kind: 'expense', expense: r.expense }) : r.bill && open({ kind: 'bill', of: r.bill.kind, trade: r.bill.trade }))}
          footer={{ date: 'Total', in: amount(totalIn), out: amount(totalOut), balance: amount(closing) }}
          empty={<Empty title="No money moved in this period" text="Select another period." />}
        />
      </div>
      <p className="mt-2 text-sm text-zinc-600">Balance = opening money + received from buyers − paid to farmers − expenses. Enter your opening cash and bank balances in Cash and bank. Your own money is in Cash & Capital.</p>
    </>
  )
}
