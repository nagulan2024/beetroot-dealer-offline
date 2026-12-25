import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Expense, ExpenseCategory } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { matches, sum, useAllData } from '../lib/data'
import { CATEGORIES, CATEGORY_LABELS, fmtDate, inRange, MODE_LABELS, money, rangeFor, rangeLabel } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry } from '../components/Entry'
import { Empty, Loading, PageHead, useUi } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { DateRangePicker, SearchBox, Toolbar } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

export function ExpensesPage() {
  const data = useAllData()
  const { isOwner } = useAuth()
  const { confirm, toast } = useUi()
  const open = useEntry()
  const [range, setRange] = useState(() => rangeFor('month'))
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<'all' | ExpenseCategory>('all')
  const found = useMemo(() => (data?.expenses || []).filter((e) => inRange(e.date, range) && matches(q, e.paidTo, e.notes, e.vehicleNo)), [data, range, q])
  if (!data) return <Loading />
  const rows = cat === 'all' ? found : found.filter((e) => e.category === cat)
  const total = sum(rows, (e) => e.amount)
  const all = sum(found, (e) => e.amount)

  const remove = async (e: Expense) => {
    if (!(await confirm({ title: 'Delete expense?', message: `${CATEGORY_LABELS[e.category]}, ${money(e.amount)} to ${e.paidTo}.`, confirmText: 'Delete expense' }))) return
    try {
      await mutate(() => api(`/expenses/${e.id}`, { method: 'DELETE' }))
      toast('Expense deleted')
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }
  const columns: Column<Expense>[] = [
    { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date), phone: 'line' },
    { key: 'to', header: 'Paid to', cell: (r) => <span className="font-semibold text-zinc-900">{r.paidTo}</span>, phone: 'title' },
    { key: 'cat', header: 'Type', cell: (r) => CATEGORY_LABELS[r.category], phone: 'line' },
    { key: 'mode', header: 'Paid by', cell: (r) => MODE_LABELS[r.mode], phone: 'line' },
    { key: 'note', header: 'Note', cell: (r) => <span className="inline-block max-w-64 truncate align-bottom">{[r.vehicleNo, r.notes].filter(Boolean).join(', ')}</span>, phone: 'line' },
    { key: 'amount', header: 'Amount', cell: (r) => <span className="font-semibold text-zinc-900">{money(r.amount)}</span>, align: 'right', phone: 'value' },
  ]
  const add = (
    <button className="btn btn-main" onClick={() => open({ kind: 'expense' })}>
      <Plus size={18} /> New expense
    </button>
  )
  return (
    <>
      <PageHead
        title="Expenses"
        note={rangeLabel(range)}
        actions={
          <>
            <ExportMenu
              spec={() => ({
                title: 'Expenses',
                subtitle: rangeLabel(range),
                filename: `expenses-${range.from || 'all'}`,
                rows,
                columns: [
                  { header: 'Date', value: (r) => r.date, type: 'date' },
                  { header: 'Type', value: (r) => CATEGORY_LABELS[r.category] },
                  { header: 'Paid to', value: (r) => r.paidTo },
                  { header: 'Mode', value: (r) => MODE_LABELS[r.mode] },
                  { header: 'Vehicle', value: (r) => r.vehicleNo || '' },
                  { header: 'Note', value: (r) => r.notes || '' },
                  { header: 'Amount', value: (r) => r.amount, type: 'money' },
                ],
                totals: { Date: 'Total', Amount: total },
              })}
            />
            {add}
          </>
        }
      />
      <Toolbar>
        <DateRangePicker value={range} onChange={setRange} />
        <SearchBox value={q} onChange={setQ} placeholder="Find who was paid, vehicle or note" />
      </Toolbar>
      <div className="grid lg:grid-cols-[17rem_1fr] gap-4 items-start">
        <div className="sheet py-1" role="group" aria-label="Type of expense">
          {(['all', ...CATEGORIES] as const).map((c) => {
            const n = c === 'all' ? all : sum(found.filter((e) => e.category === c), (e) => e.amount)
            return (
              <button key={c} aria-pressed={cat === c} onClick={() => setCat(c)} className={`w-full px-4 py-2.5 text-left -outline-offset-2 ${cat === c ? 'bg-iris-50 text-iris-700' : 'hover:bg-zinc-50'}`}>
                <span className="flex justify-between gap-3 font-semibold">
                  {c === 'all' ? 'All expenses' : CATEGORY_LABELS[c]} <span className="tabular-nums">{money(n)}</span>
                </span>
                {c !== 'all' && (
                  <span className="block h-1.5 mt-1 rounded-full bg-zinc-100">
                    <span className="block h-full rounded-full bg-iris-500" style={{ width: `${all ? (n / all) * 100 : 0}%` }} />
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <div className="sheet min-w-0">
          <Table
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id!}
            onRowClick={(r) => open({ kind: 'expense', expense: r })}
            footer={{ date: 'Total', amount: money(total) }}
            actions={
              isOwner
                ? (r) => (
                    <button className="icon-btn hover:text-red-700" onClick={() => remove(r)} title="Delete" aria-label={`Delete expense to ${r.paidTo}`}>
                      <Trash2 size={17} />
                    </button>
                  )
                : undefined
            }
            empty={<Empty title="No expenses here" text="Lorry hire, wages, bags and market fees go here." action={add} />}
          />
        </div>
      </div>
    </>
  )
}
