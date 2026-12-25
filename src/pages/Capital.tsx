import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import type { CapitalType } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { capitalLines, groupBy, matches, sum, useAllData, type CapitalLine } from '../lib/data'
import { amount, CAPITAL_LABELS, fmtDate, inRange, lastMonths, money, paidBy, rangeFor, rangeLabel, shortMonth } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry } from '../components/Entry'
import { Columns } from '../components/Columns'
import { Empty, Figures, Lines, Loading, PageHead, Panel, useUi } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { DateRangePicker, SearchBox, Toolbar } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

/** The owner's own money. The server never sends it to staff. */
export function CapitalPage() {
  const data = useAllData()
  const { isOwner } = useAuth()
  const { confirm, toast } = useUi()
  const open = useEntry()
  const [range, setRange] = useState(() => rangeFor('all'))
  const [type, setType] = useState<'all' | CapitalType>('all')
  const [q, setQ] = useState('')
  const all = useMemo(() => (data ? capitalLines(data) : []), [data])
  if (!isOwner) return <Navigate to="/" replace />
  if (!data) return <Loading />
  const rows = all.filter((c) => inRange(c.date, range) && (type === 'all' || c.type === type) && matches(q, c.person, c.notes)).reverse()
  const of = (...t: CapitalType[]) => sum(all.filter((c) => t.includes(c.type)), (c) => c.amount)
  const balance = all.at(-1)?.balance || 0
  const months = lastMonths(6).map((k) => {
    const l = all.filter((c) => c.date.startsWith(k))
    return { label: shortMonth(k), in: sum(l.filter((c) => c.signed > 0), (c) => c.amount), out: sum(l.filter((c) => c.signed < 0), (c) => c.amount) }
  })
  const people = groupBy(all.filter((c) => c.person), (c) => c.person).map(([name, l]) => ({ name, n: sum(l, (c) => c.signed) })).sort((a, b) => Math.abs(b.n) - Math.abs(a.n))
  const remove = async (c: CapitalLine) => {
    if (!(await confirm({ title: 'Delete this entry?', message: `${CAPITAL_LABELS[c.type]}, ${money(c.amount)}, ${fmtDate(c.date)}.`, confirmText: 'Delete entry' }))) return
    try {
      await mutate(() => api(`/capital/${c.id}`, { method: 'DELETE' }))
      toast('Entry deleted')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const columns: Column<CapitalLine>[] = [
    { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date), phone: 'line' },
    { key: 'type', header: 'Type', cell: (r) => <span className="text-zinc-900">{CAPITAL_LABELS[r.type]}</span>, phone: 'title' },
    { key: 'person', header: 'Name', cell: (r) => r.person, phone: 'line' },
    { key: 'by', header: 'Paid by', cell: (r) => paidBy(r, data.bankAccounts) },
    { key: 'note', header: 'Note', cell: (r) => <span className="inline-block max-w-56 truncate align-bottom">{r.notes}</span>, phone: 'line' },
    { key: 'in', header: 'In (₹)', cell: (r) => (r.signed > 0 ? amount(r.amount) : ''), align: 'right' },
    { key: 'out', header: 'Out (₹)', cell: (r) => (r.signed < 0 ? amount(r.amount) : ''), align: 'right' },
    { key: 'change', header: '', cell: (r) => `${r.signed < 0 ? '− ' : ''}${amount(r.amount)}`, phone: 'value' },
    { key: 'balance', header: 'Balance (₹)', cell: (r) => <span className={r.balance < 0 ? 'text-red-700' : 'text-zinc-900'}>{amount(r.balance)}</span>, align: 'right', phone: 'note' },
  ]
  return (
    <>
      <PageHead
        title="Cash & Capital"
        note="Your own money. Staff cannot see this page."
        actions={
          <button className="btn btn-main" onClick={() => open({ kind: 'capital' })}>
            New entry
          </button>
        }
      />
      <Figures
        items={[
          { label: 'Capital balance', value: money(balance), warn: balance < 0 },
          { label: 'Capital put in', value: money(of('opening', 'add')) },
          { label: 'Credits', value: money(of('credit')) },
          { label: 'Deposits', value: money(of('deposit')) },
          { label: 'Taken out', value: money(of('withdraw')) },
        ]}
      />
      {all.length > 0 && (
        <div className="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-3 items-start mb-3">
          <div className="sheet p-3">
            <Columns title="Last 6 months" data={months} series={[{ key: 'in', label: 'In', color: 'var(--color-chart-1)' }, { key: 'out', label: 'Out', color: 'var(--color-chart-2)' }]} />
          </div>
          <Panel title="By name (in − out)">{people.length ? <Lines rows={people.slice(0, 8).map((p) => ({ label: p.name, value: money(p.n) }))} /> : <Empty title="No names yet" />}</Panel>
        </div>
      )}
      <Toolbar>
        <select className="input w-auto pr-7" value={type} onChange={(e) => setType(e.target.value as typeof type)} aria-label="Type">
          <option value="all">All types</option>
          {Object.entries(CAPITAL_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <DateRangePicker value={range} onChange={setRange} />
        <SearchBox value={q} onChange={setQ} placeholder="Search name or note" />
        <ExportMenu
          spec={() => ({
            title: 'Cash & Capital',
            subtitle: rangeLabel(range),
            filename: `capital-${range.from || 'all'}`,
            rows,
            landscape: true,
            columns: [
              { header: 'Date', value: (r) => r.date, type: 'date' },
              { header: 'Type', value: (r) => CAPITAL_LABELS[r.type] },
              { header: 'Name', value: (r) => r.person },
              { header: 'Paid by', value: (r) => paidBy(r, data.bankAccounts) },
              { header: 'Note', value: (r) => r.notes },
              { header: 'In', value: (r) => (r.signed > 0 ? r.amount : 0), type: 'money' },
              { header: 'Out', value: (r) => (r.signed < 0 ? r.amount : 0), type: 'money' },
              { header: 'Balance', value: (r) => r.balance, type: 'money' },
            ],
            totals: { Date: 'Total', In: sum(rows, (r) => Math.max(0, r.signed)), Out: sum(rows, (r) => Math.max(0, -r.signed)) },
          })}
        />
      </Toolbar>
      <div className="sheet">
        <Table
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          onRowClick={(r) => open({ kind: 'capital', entry: r })}
          footer={{ date: 'Total', in: amount(sum(rows, (r) => Math.max(0, r.signed))), out: amount(sum(rows, (r) => Math.max(0, -r.signed))) }}
          actions={(r) => (
            <button className="icon-btn hover:text-red-700" onClick={() => remove(r)} title="Delete" aria-label={`Delete ${CAPITAL_LABELS[r.type]} ${money(r.amount)}`}>
              <Trash2 size={17} />
            </button>
          )}
          empty={<Empty title={all.length ? 'No entries here' : 'No entries yet'} text={all.length ? 'Select another type or period.' : 'Start with your opening capital.'} />}
        />
      </div>
      <p className="mt-2 text-sm text-zinc-600">Balance = opening capital + capital added + credits − deposits − taken out. It is kept apart from the business, so it does not change profit or the cash book.</p>
    </>
  )
}
