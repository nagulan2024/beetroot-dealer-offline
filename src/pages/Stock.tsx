import { useState } from 'react'
import { ChevronDown, Trash2 } from 'lucide-react'
import type { Grade, StockEntry } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { stockKg, sum, totalsFor, useAllData } from '../lib/data'
import { fmtDate, GRADE_LABELS, inRange, kg, money, rangeFor, rangeLabel } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry } from '../components/Entry'
import { Empty, Figures, Loading, PageHead, useUi } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { DateRangePicker, Toolbar } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

export function StockPage() {
  const data = useAllData()
  const { isOwner } = useAuth()
  const { confirm, toast } = useUi()
  const open = useEntry()
  const [range, setRange] = useState(() => rangeFor('month'))
  if (!data) return <Loading />
  const now = stockKg(data)
  const t = totalsFor(data, range)
  const rows = data.stock.filter((s) => inRange(s.date, range))
  const added = sum(rows.filter((s) => s.kind === 'add'), (s) => s.kg)
  const byGrade = (kind: 'purchases' | 'sales', g: Grade) => data[kind].filter((x) => x.grade === g && inRange(x.date, range))

  const remove = async (s: StockEntry) => {
    if (!(await confirm({ title: 'Delete stock entry?', message: `${s.kind === 'waste' ? 'Spoiled' : 'Added'} ${kg(s.kg)} on ${fmtDate(s.date)}.`, confirmText: 'Delete entry' }))) return
    try {
      await mutate(() => api(`/stock/${s.id}`, { method: 'DELETE' }))
      toast('Stock entry deleted')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const columns: Column<StockEntry>[] = [
    { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date), phone: 'line' },
    { key: 'kind', header: 'Kind', cell: (r) => (r.kind === 'waste' ? 'Spoiled' : 'Added'), phone: 'title' },
    { key: 'reason', header: 'Reason', cell: (r) => r.reason, phone: 'line' },
    { key: 'kg', header: 'Weight', cell: (r) => `${r.kind === 'waste' ? '−' : '+'} ${kg(r.kg)}`, align: 'right', phone: 'value' },
  ]
  const add = (
    <button className="btn btn-main" onClick={() => open({ kind: 'stock' })}>
      New stock entry
    </button>
  )
  return (
    <>
      <PageHead title="Stock" note={<>In hand now: <b className={now < 0 ? 'text-red-700' : 'text-zinc-900'}>{kg(now)}</b></>} actions={add} />
      {now < 0 && <p className="error mb-3">Sales are more than purchases. Enter the missing purchase, or add the stock you started with.</p>}
      <Toolbar>
        <DateRangePicker value={range} onChange={setRange} />
      </Toolbar>
      <Figures
        items={[
          { label: 'Purchased', value: kg(t.boughtKg) },
          { label: 'Added', value: kg(added) },
          { label: 'Sold', value: kg(t.soldKg) },
          { label: 'Spoiled', value: kg(t.wasteKg) },
        ]}
      />
      <div className="grid gap-3">
        <section className="sheet">
          <div className="bar py-1">
            <h2>Spoiled and added stock</h2>
            <ExportMenu
              spec={() => ({
                title: 'Spoiled and added stock',
                subtitle: rangeLabel(range),
                filename: `stock-${range.from || 'all'}`,
                rows,
                columns: [
                  { header: 'Date', value: (r) => r.date, type: 'date' },
                  { header: 'Kind', value: (r) => (r.kind === 'waste' ? 'Spoiled' : 'Added') },
                  { header: 'Weight kg', value: (r) => r.kg, type: 'number' },
                  { header: 'Reason', value: (r) => r.reason || '' },
                ],
              })}
            />
          </div>
          <Table
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id!}
            onRowClick={(r) => open({ kind: 'stock', entry: r })}
            actions={
              isOwner
                ? (r) => (
                    <button className="icon-btn hover:text-red-700" onClick={() => remove(r)} title="Delete" aria-label="Delete stock entry">
                      <Trash2 size={17} />
                    </button>
                  )
                : undefined
            }
            empty={<Empty title="No entries in this period" text="Enter spoiled beetroot here to keep the stock correct." />}
          />
        </section>
        <details className="sheet overflow-x-auto">
          <summary className="bar">
            Purchases and sales by size <ChevronDown size={17} />
          </summary>
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Size</th>
                <th className="th text-right">Purchased</th>
                <th className="th text-right">Sold</th>
                <th className="th text-right">Average sale rate per kg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {(Object.keys(GRADE_LABELS) as Grade[]).map((g) => {
                const sold = byGrade('sales', g)
                const soldKg = sum(sold, (x) => x.netKg)
                return (
                  <tr key={g}>
                    <td className="td">{GRADE_LABELS[g]}</td>
                    <td className="td num">{kg(sum(byGrade('purchases', g), (x) => x.netKg))}</td>
                    <td className="td num">{kg(soldKg)}</td>
                    <td className="td num">{soldKg ? money(sum(sold, (x) => x.total) / soldKg) : '-'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </details>
      </div>
    </>
  )
}
