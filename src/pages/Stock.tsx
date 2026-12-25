import { useState } from 'react'
import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import type { Grade, StockEntry } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { stockKg, sum, totalsFor, useAllData } from '../lib/data'
import { fmtDate, GRADE_LABELS, inRange, kg, money, rangeFor, rangeLabel, weight } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry } from '../components/Entry'
import { Empty, Figures, Loading, PageHead, Tag, useUi } from '../components/ui'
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
    { key: 'kind', header: 'Kind', cell: (r) => <Tag tone={r.kind === 'waste' ? 'red' : 'leaf'}>{r.kind === 'waste' ? 'Spoiled' : 'Added'}</Tag>, phone: 'title' },
    { key: 'reason', header: 'Reason', cell: (r) => r.reason, phone: 'line' },
    { key: 'kg', header: 'Weight', cell: (r) => <b className="text-zinc-900">{r.kind === 'waste' ? '−' : '+'}{kg(r.kg)}</b>, align: 'right', phone: 'value' },
  ]
  const add = (
    <button className="btn btn-main h-13 px-6 text-lg" onClick={() => open({ kind: 'stock' })}>
      <Plus size={18} /> Spoiled or added
    </button>
  )
  return (
    <>
      <PageHead title="Stock" actions={add} />
      <div className="sheet px-4 py-4 mb-4">
        <div className="text-zinc-600">In hand now</div>
        <div className={`text-5xl font-bold tabular-nums leading-none mt-1 ${now < 0 ? 'text-red-700' : 'text-zinc-900'}`}>{kg(now)}</div>
        <p className={`mt-2 ${now < 0 ? 'text-red-800' : 'text-zinc-600'}`}>{now < 0 ? 'More was sold than bought. Add the missing purchase, or add the stock you started with.' : 'Buying adds to this. Selling and spoiled beetroot take away.'}</p>
      </div>
      <Toolbar>
        <DateRangePicker value={range} onChange={setRange} />
      </Toolbar>
      <Figures
        items={[
          { label: 'Bought', value: weight(t.boughtKg) },
          { label: 'Added', value: weight(added) },
          { label: 'Sold', value: weight(t.soldKg) },
          { label: 'Spoiled', value: weight(t.wasteKg) },
        ]}
      />
      <div className="grid gap-4">
        <section className="sheet">
          <div className="flex items-center justify-between pl-3 pr-2 pt-2">
            <h2 className="text-lg font-bold text-zinc-900">Spoiled and added</h2>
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
            empty={<Empty title="No entries in this period" text="Write down spoiled beetroot here so the stock stays right." />}
          />
        </section>
        <details className="sheet overflow-x-auto">
          <summary className="px-4 h-14 flex items-center justify-between font-semibold text-zinc-900">
            Bought and sold by size <ChevronDown size={20} />
          </summary>
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Size</th>
                <th className="th text-right">Bought</th>
                <th className="th text-right">Sold</th>
                <th className="th text-right">Sold at, per kg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {(Object.keys(GRADE_LABELS) as Grade[]).map((g) => {
                const sold = byGrade('sales', g)
                const soldKg = sum(sold, (x) => x.netKg)
                return (
                  <tr key={g}>
                    <td className="td font-semibold text-zinc-900">{GRADE_LABELS[g]}</td>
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
