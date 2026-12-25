import { useMemo, useState } from 'react'
import { FileDown, Plus, Printer, Trash2 } from 'lucide-react'
import type { Trade } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { matches, sum, useAllData } from '../lib/data'
import { fmtDate, GRADE_LABELS, inRange, kg, MODE_LABELS, money, rangeFor, rangeLabel, weight } from '../lib/format'
import { useAuth } from '../lib/auth'
import { billPDF, printBill } from '../lib/bill'
import { useEntry, type TradeKind } from '../components/Entry'
import { Choice, Empty, Figures, Loading, PageHead, useUi } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { DateRangePicker, SearchBox, Toolbar } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

const TEXT = {
  purchases: { title: 'Buying', one: 'purchase', who: 'Farmer', paid: 'Paid', pay: 'Pay' },
  sales: { title: 'Selling', one: 'sale', who: 'Buyer', paid: 'Received', pay: 'Receive' },
}

export function TradesPage({ kind }: { kind: TradeKind }) {
  const T = TEXT[kind]
  const data = useAllData()
  const { isOwner } = useAuth()
  const { confirm, toast } = useUi()
  const open = useEntry()
  const [range, setRange] = useState(() => rangeFor('month'))
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'all' | 'due' | 'paid'>('all')
  const rows = useMemo(
    () =>
      (data?.[kind] || []).filter(
        (t) => inRange(t.date, range) && matches(q, t.partyName, t.billNo, GRADE_LABELS[t.grade], t.vehicleNo, t.notes) && (status === 'all' || (status === 'due') === t.balance > 0.004),
      ),
    [data, kind, range, q, status],
  )
  if (!data) return <Loading />
  const total = sum(rows, (r) => r.total)
  const paid = sum(rows, (r) => r.paid)
  const balance = sum(rows, (r) => r.balance)
  const net = sum(rows, (r) => r.netKg)
  const bags = sum(rows, (r) => r.bags)

  const remove = async (t: Trade) => {
    if (!(await confirm({ title: `Delete bill ${t.billNo}?`, message: `${t.partyName}, ${money(t.total)}. The bill and its payments will be deleted for good.`, confirmText: 'Delete bill' }))) return
    try {
      await mutate(() => api(`/trades/${kind}/${t.id}`, { method: 'DELETE' }))
      toast(`Bill ${t.billNo} deleted`)
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const columns: Column<Trade>[] = [
    { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date), phone: 'line' },
    { key: 'bill', header: 'Bill', cell: (r) => r.billNo, phone: 'line' },
    { key: 'who', header: T.who, cell: (r) => <span className="font-semibold text-zinc-900">{r.partyName}</span>, phone: 'title' },
    { key: 'grade', header: 'Size', cell: (r) => GRADE_LABELS[r.grade], phone: 'line' },
    { key: 'bags', header: 'Bags', cell: (r) => r.bags || '-', align: 'right' },
    { key: 'net', header: 'Net weight', cell: (r) => kg(r.netKg), align: 'right', phone: 'line' },
    { key: 'rate', header: 'Rate', cell: (r) => `${money(r.rate)}/${r.ratePer}`, align: 'right', phone: 'line' },
    { key: 'total', header: 'Total', cell: (r) => <span className="font-semibold text-zinc-900">{money(r.total)}</span>, align: 'right', phone: 'value' },
    { key: 'balance', header: 'Pending', cell: (r) => (r.balance > 0.004 ? <span className="font-semibold text-red-700">{money(r.balance)}</span> : <span className="text-zinc-500">Paid</span>), align: 'right', phone: 'note' },
  ]
  const add = (
    <button className="btn btn-main" onClick={() => open({ kind })}>
      <Plus size={18} /> New {T.one}
    </button>
  )
  return (
    <>
      <PageHead
        title={T.title}
        note={`${rangeLabel(range)}, ${rows.length} ${rows.length === 1 ? 'bill' : 'bills'}`}
        actions={
          <>
            <ExportMenu
              spec={() => ({
                title: `${T.title} register`,
                subtitle: rangeLabel(range),
                filename: `${T.title.toLowerCase()}-${range.from || 'all'}-${range.to}`,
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
                totals: { Date: 'Total', Bags: bags, 'Net kg': net, Total: total, [T.paid]: paid, Pending: balance },
              })}
            />
            {add}
          </>
        }
      />
      <Figures
        items={[
          { label: 'Total', value: money(total) },
          { label: T.paid, value: money(paid) },
          { label: 'Pending', value: money(balance), warn: balance > 0 },
          { label: 'Net weight', value: weight(net), note: net ? `${money(total / net)} per kg on average` : undefined },
        ]}
      />
      <Toolbar>
        <DateRangePicker value={range} onChange={setRange} />
        <SearchBox value={q} onChange={setQ} placeholder={`Find ${T.who.toLowerCase()}, bill, size or vehicle`} />
        <Choice label="Payment status" value={status} onChange={setStatus} options={[{ value: 'all', label: 'All' }, { value: 'due', label: 'Pending' }, { value: 'paid', label: 'Paid' }]} />
      </Toolbar>
      <div className="sheet">
        <Table
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id!}
          onRowClick={(r) => open({ kind, trade: r })}
          footer={{ date: 'Total', bags, net: kg(net), total: money(total), balance: money(balance) }}
          actions={(r) => (
            <>
              {r.balance > 0.004 && (
                <button className="btn btn-sm btn-text text-beet-700" onClick={() => open({ kind: 'pay', of: kind, trade: r })}>
                  {T.pay}
                </button>
              )}
              <button className="icon-btn" onClick={() => printBill(r, kind)} title="Print bill" aria-label={`Print bill ${r.billNo}`}>
                <Printer size={17} />
              </button>
              <button className="icon-btn" onClick={() => billPDF(r, kind).catch((e: Error) => toast(e.message, 'error'))} title="Bill as PDF" aria-label={`Bill ${r.billNo} as PDF`}>
                <FileDown size={17} />
              </button>
              {isOwner && (
                <button className="icon-btn hover:text-red-700" onClick={() => remove(r)} title="Delete" aria-label={`Delete bill ${r.billNo}`}>
                  <Trash2 size={17} />
                </button>
              )}
            </>
          )}
          empty={<Empty title="No bills here" text="Pick another period, clear the search, or add a new one." action={add} />}
        />
      </div>
    </>
  )
}
