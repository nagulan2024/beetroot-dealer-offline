import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import type { Trade } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { matches, outstanding, statement, sum, useAllData, type PartyOutstanding } from '../lib/data'
import { amount, fmtDate, kg, money, paidBy, today } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry } from '../components/Entry'
import { Choice, Empty, Figures, Loading, PageHead, Panel, useUi } from '../components/ui'
import { Table, type Column } from '../components/Table'
import { SearchBox } from '../components/Filters'
import { ExportMenu } from '../components/ExportMenu'

/** Names on the left, the chosen person's account on the right. On phones, one at a time. */
export function PeoplePage() {
  const { tab, id } = useParams()
  const nav = useNavigate()
  const data = useAllData()
  const open = useEntry()
  const [q, setQ] = useState('')
  const type = tab === 'farmers' ? 'supplier' : 'customer'
  const all = useMemo(() => (data ? outstanding(data, type).sort((a, b) => b.balance - a.balance || a.party.name.localeCompare(b.party.name)) : []), [data, type])
  if (tab !== 'farmers' && tab !== 'buyers') return <Navigate to="/people/buyers" replace />
  if (!data) return <Loading />
  const rows = all.filter((r) => matches(q, r.party.name, r.party.phone, r.party.address))
  const chosen = all.find((r) => String(r.party.id) === id)
  const due = sum(rows, (r) => r.balance)
  const who = type === 'supplier' ? 'farmer' : 'buyer'
  return (
    <>
      <div className={chosen ? 'hidden lg:block' : ''}>
        <PageHead
          title="Accounts"
          note={`${type === 'supplier' ? 'To pay to farmers' : 'To receive from buyers'}: ${money(due)}`}
          actions={
            <>
              <ExportMenu
                spec={() => ({
                  title: type === 'supplier' ? 'Farmers' : 'Buyers',
                  subtitle: `As on ${fmtDate(today())}`,
                  filename: `${tab}-${today()}`,
                  rows,
                  columns: [
                    { header: 'Name', value: (r) => r.party.name },
                    { header: 'Phone', value: (r) => r.party.phone || '' },
                    { header: 'Place', value: (r) => r.party.address || '' },
                    { header: 'Old balance', value: (r) => r.opening, type: 'money' },
                    { header: 'Bills', value: (r) => r.billed, type: 'money' },
                    { header: type === 'supplier' ? 'Paid' : 'Received', value: (r) => r.paid, type: 'money' },
                    { header: 'Balance', value: (r) => r.balance, type: 'money' },
                  ],
                  totals: { Name: 'Total', Balance: due },
                })}
              />
              <button className="btn btn-main" onClick={() => open({ kind: 'party', type })}>
                New {who}
              </button>
            </>
          }
        />
      </div>
      <div className="grid lg:grid-cols-[23rem_minmax(0,1fr)] gap-3 items-start">
        <div className={`grid gap-2 ${chosen ? 'hidden lg:grid' : ''}`}>
          <Choice wide label="Show" value={tab} onChange={(t) => nav(`/people/${t}`)} options={[{ value: 'buyers', label: 'Buyers' }, { value: 'farmers', label: 'Farmers' }]} />
          <SearchBox value={q} onChange={setQ} placeholder="Search name, phone or place" />
          <div className="sheet overflow-hidden">
            <div className="bar">
              <span>Name</span>
              <span>{type === 'supplier' ? 'To pay' : 'To receive'} (₹)</span>
            </div>
            {rows.length ? (
              <ul className="divide-y divide-zinc-200">
                {rows.map((r) => (
                  <li key={r.party.id}>
                    <Link to={`/people/${tab}/${r.party.id}`} aria-current={r === chosen ? 'page' : undefined} className={`flex items-baseline gap-3 px-3 py-2.5 md:py-1.5 -outline-offset-2 ${r === chosen ? 'bg-accent-100' : 'hover:bg-accent-50'}`}>
                      <span className="flex-1 min-w-0 text-zinc-900 truncate">{r.party.name}</span>
                      <span className={`tabular-nums ${r.balance > 0.004 ? 'text-zinc-900' : 'text-zinc-500'}`}>{amount(r.balance)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title={q ? 'No one found' : `No ${who}s yet`} text={q ? undefined : 'Names are also added when you save a bill.'} />
            )}
          </div>
        </div>
        {chosen ? <Account key={chosen.party.id} row={chosen} back={`/people/${tab}`} /> : <div className="hidden lg:block sheet"><Empty title={`Select a ${who}`} text="The ledger shows bills, payments and running balance." /></div>}
      </div>
    </>
  )
}

function Account({ row, back }: { row: PartyOutstanding; back: string }) {
  const data = useAllData()!
  const nav = useNavigate()
  const open = useEntry()
  const { isOwner } = useAuth()
  const { confirm, toast } = useUi()
  const { party } = row
  const sale = party.type === 'customer'
  const kind = sale ? 'sales' : 'purchases'
  const trades = data[kind].filter((t) => t.partyId === party.id)
  const pending = trades.filter((t) => t.balance > 0.004).reverse()
  const lines = statement(row, trades)
  const paidWord = sale ? 'Received' : 'Paid'
  const [view, setView] = useState<'ledger' | 'pending'>('ledger')
  const rows = [...[...lines].reverse().map((l, i) => ({ ...l, key: i })), { key: -1, date: '', text: 'Old balance', bill: 0, paid: 0, balance: row.opening }]
  const ledger: Column<(typeof rows)[number]>[] = [
    { key: 'date', header: 'Date', cell: (l) => fmtDate(l.date), phone: 'line' },
    { key: 'text', header: 'Details', cell: (l) => l.text, phone: 'title' },
    { key: 'bill', header: 'Bill (₹)', cell: (l) => (l.bill ? amount(l.bill) : ''), align: 'right' },
    { key: 'paid', header: `${paidWord} (₹)`, cell: (l) => (l.paid ? amount(l.paid) : ''), align: 'right' },
    { key: 'change', header: '', cell: (l) => (l.bill ? amount(l.bill) : l.paid ? `− ${amount(l.paid)}` : ''), phone: 'value' },
    { key: 'balance', header: 'Balance (₹)', cell: (l) => <span className="text-zinc-900">{amount(l.balance)}</span>, align: 'right', phone: 'note' },
  ]
  const bills: Column<Trade>[] = [
    { key: 'date', header: 'Date', cell: (t) => fmtDate(t.date), phone: 'line' },
    { key: 'bill', header: 'Bill no.', cell: (t) => t.billNo, phone: 'title' },
    { key: 'kg', header: 'Weight', cell: (t) => kg(t.netKg), align: 'right', phone: 'line' },
    { key: 'total', header: 'Amount (₹)', cell: (t) => amount(t.total), align: 'right', phone: 'note' },
    { key: 'due', header: 'Pending (₹)', cell: (t) => <span className="text-red-700">{amount(t.balance)}</span>, align: 'right', phone: 'value' },
  ]
  const remove = async () => {
    if (row.count) return toast(`${party.name} has ${row.count} bills, so the name cannot be deleted`, 'error')
    if (!(await confirm({ title: `Delete ${party.name}?`, message: 'The name, phone and old balance will be deleted for good.', confirmText: 'Delete' }))) return
    try {
      await mutate(() => api(`/parties/${party.id}`, { method: 'DELETE' }))
      toast(`${party.name} deleted`)
      nav(back)
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  return (
    <section className="min-w-0">
      <Link to={back} className="lg:hidden inline-flex items-center gap-1.5 h-11 font-semibold text-accent-700">
        <ArrowLeft size={18} /> All {sale ? 'buyers' : 'farmers'}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <h2 className="text-2xl font-semibold text-zinc-900 leading-tight">{party.name}</h2>
          <p className="text-zinc-600">
            {party.phone && (
              <a href={`tel:${party.phone}`} className="text-accent-700 hover:underline">
                {party.phone}
              </a>
            )}
            {party.phone && party.address && ', '}
            {party.address}
          </p>
          {party.notes && <p className="text-sm text-zinc-600">{party.notes}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pending.length > 0 && (
            <button className="btn btn-main" onClick={() => open({ kind: 'money', type: party.type, partyId: party.id })}>
              {sale ? 'Receive payment' : 'Make payment'}
            </button>
          )}
          <button className="btn btn-line" onClick={() => open({ kind: 'party', type: party.type, party })}>
            Edit
          </button>
          {isOwner && (
            <button className="btn btn-line text-red-700" onClick={remove} aria-label={`Delete ${party.name}`}>
              Delete
            </button>
          )}
          <ExportMenu
            spec={() => ({
              title: `Account of ${party.name}`,
              subtitle: `As on ${fmtDate(today())}`,
              filename: `account-${party.name.replace(/[\\/:*?"<>|]/g, ' ')}`,
              rows: [{ date: '', text: 'Old balance', bill: 0, paid: 0, balance: row.opening, by: undefined }, ...lines],
              columns: [
                { header: 'Date', value: (r) => r.date, type: 'date' },
                { header: 'Details', value: (r) => r.text },
                { header: 'Mode', value: (r) => (r.by ? paidBy(r.by, data.bankAccounts) : '') },
                { header: 'Bill', value: (r) => r.bill, type: 'money' },
                { header: paidWord, value: (r) => r.paid, type: 'money' },
                { header: 'Balance', value: (r) => r.balance, type: 'money' },
              ],
              totals: { Date: 'Total', Bill: row.billed, [paidWord]: row.paid, Balance: row.balance },
            })}
          />
        </div>
      </div>
      <Figures
        items={[
          { label: 'Old balance', value: money(row.opening) },
          { label: 'Bills', value: money(row.billed) },
          { label: paidWord, value: money(row.paid) },
          { label: row.balance < -0.004 ? 'Paid in advance' : sale ? 'To receive' : 'To pay', value: money(Math.abs(row.balance)), warn: row.balance > 0.004 },
        ]}
      />
      <Panel
        title={
          <Choice
            label="Show"
            value={view}
            onChange={setView}
            options={[
              { value: 'ledger', label: 'Ledger' },
              { value: 'pending', label: `Pending bills (${pending.length})` },
            ]}
          />
        }
        className="[&>.bar]:py-1.5"
      >
        {view === 'ledger' ? (
          <Table columns={ledger} rows={rows} rowKey={(l) => l.key} empty={null} />
        ) : (
          <Table
            columns={bills}
            rows={pending}
            rowKey={(t) => t.id!}
            onRowClick={(t) => open({ kind: 'bill', of: kind, trade: t })}
            footer={{ date: 'Total', due: amount(sum(pending, (t) => t.balance)) }}
            empty={<Empty title="No pending bills" />}
          />
        )}
      </Panel>
      {row.opening !== 0 && <p className="mt-2 text-sm text-zinc-600">When old balance is paid, lower it with Edit.</p>}
    </section>
  )
}
