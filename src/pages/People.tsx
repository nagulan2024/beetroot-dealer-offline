import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronDown, HandCoins, Pencil, Phone, Plus, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { matches, outstanding, statement, sum, useAllData, type PartyOutstanding } from '../lib/data'
import { fmtDate, kg, MODE_LABELS, money, today } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry } from '../components/Entry'
import { Choice, Empty, Loading, PageHead, useUi } from '../components/ui'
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
          title="People"
          note={`${type === 'supplier' ? 'You owe farmers' : 'Buyers owe you'} ${money(due)}`}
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
                <Plus size={18} /> New {who}
              </button>
            </>
          }
        />
      </div>
      <div className="grid lg:grid-cols-[22rem_minmax(0,1fr)] gap-4 items-start">
        <div className={`grid gap-3 ${chosen ? 'hidden lg:grid' : ''}`}>
          <Choice wide label="Show" value={tab} onChange={(t) => nav(`/people/${t}`)} options={[{ value: 'buyers', label: 'Buyers' }, { value: 'farmers', label: 'Farmers' }]} />
          <SearchBox value={q} onChange={setQ} placeholder="Find name, phone or place" />
          <div className="sheet overflow-hidden">
            {rows.length ? (
              <ul className="divide-y divide-zinc-200">
                {rows.map((r) => (
                  <li key={r.party.id}>
                    <Link to={`/people/${tab}/${r.party.id}`} aria-current={r === chosen ? 'page' : undefined} className={`flex items-baseline gap-3 px-4 py-3 -outline-offset-2 ${r === chosen ? 'bg-beet-100' : 'hover:bg-beet-50/60'}`}>
                      <span className="flex-1 min-w-0">
                        <span className="block font-semibold text-zinc-900 truncate">{r.party.name}</span>
                        <span className="block text-sm text-zinc-600 truncate">{r.lastDate ? `Last bill ${fmtDate(r.lastDate)}` : 'No bills yet'}</span>
                      </span>
                      <span className={`font-bold tabular-nums ${r.balance > 0.004 ? 'text-zinc-900' : 'text-zinc-400'}`}>{money(r.balance)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title={q ? 'No one found' : `No ${who}s yet`} text={q ? undefined : 'Names are also added when you save a bill.'} />
            )}
          </div>
        </div>
        {chosen ? <Account key={chosen.party.id} row={chosen} back={`/people/${tab}`} /> : <div className="hidden lg:block sheet"><Empty title={`Pick a ${who}`} text="Their bills, payments and running balance show here." /></div>}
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
      <Link to={back} className="lg:hidden inline-flex items-center gap-1.5 h-11 font-semibold text-beet-700">
        <ArrowLeft size={18} /> All {sale ? 'buyers' : 'farmers'}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <h2 className="text-2xl font-bold text-zinc-900 leading-tight">{party.name}</h2>
          <p className="text-zinc-600">{[party.phone, party.address].filter(Boolean).join(', ') || 'No phone or place saved'}</p>
          {party.notes && <p className="text-sm text-zinc-600">{party.notes}</p>}
        </div>
        <div className="flex items-center">
          {party.phone && (
            <a className="icon-btn" href={`tel:${party.phone}`} title="Call" aria-label={`Call ${party.name}`}>
              <Phone size={18} />
            </a>
          )}
          <button className="icon-btn" onClick={() => open({ kind: 'party', type: party.type, party })} title="Change details" aria-label="Change details">
            <Pencil size={18} />
          </button>
          {isOwner && (
            <button className="icon-btn hover:text-red-700" onClick={remove} title="Delete" aria-label={`Delete ${party.name}`}>
              <Trash2 size={18} />
            </button>
          )}
          <ExportMenu
            spec={() => ({
              title: `Account of ${party.name}`,
              subtitle: `As on ${fmtDate(today())}`,
              filename: `account-${party.name.replace(/[\\/:*?"<>|]/g, ' ')}`,
              rows: [{ date: '', text: 'Old balance', bill: 0, paid: 0, balance: row.opening, mode: undefined }, ...lines],
              columns: [
                { header: 'Date', value: (r) => r.date, type: 'date' },
                { header: 'Details', value: (r) => r.text },
                { header: 'Mode', value: (r) => (r.mode ? MODE_LABELS[r.mode] : '') },
                { header: 'Bill', value: (r) => r.bill, type: 'money' },
                { header: paidWord, value: (r) => r.paid, type: 'money' },
                { header: 'Balance', value: (r) => r.balance, type: 'money' },
              ],
              totals: { Date: 'Total', Bill: row.billed, [paidWord]: row.paid, Balance: row.balance },
            })}
          />
        </div>
      </div>
      <div className="sheet p-4 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-zinc-600">{row.balance < -0.004 ? (sale ? 'Paid extra' : 'You paid extra') : sale ? 'Owes you' : 'You owe'}</div>
            <div className="text-4xl font-bold text-zinc-900 tabular-nums leading-tight">{money(Math.abs(row.balance))}</div>
            {row.opening !== 0 && (
              <div className="text-sm text-zinc-600">
                {money(row.opening)} of this is old balance. When it is paid, lower it with the pencil button.
              </div>
            )}
          </div>
          {pending.length > 0 && (
            <button className="btn btn-main h-13 px-6 text-lg" onClick={() => open({ kind: 'money', type: party.type, partyId: party.id })}>
              <HandCoins size={20} /> {sale ? 'Receive money' : 'Pay money'}
            </button>
          )}
        </div>
      </div>
      {pending.length > 0 && (
        <div className="sheet mb-4">
          <h3 className="px-4 pt-3 pb-1 text-lg font-bold text-zinc-900">Pending bills</h3>
          <ul className="divide-y divide-zinc-200">
            {pending.map((t) => (
              <li key={t.id}>
                <button className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-beet-50/60 -outline-offset-2" onClick={() => open({ kind: 'bill', of: kind, trade: t })}>
                  <span className="flex-1">
                    {fmtDate(t.date)}
                    <span className="block text-sm text-zinc-600">
                      {kg(t.netKg)}, total {money(t.total)}
                    </span>
                  </span>
                  <b className="text-red-700 tabular-nums">{money(t.balance)}</b>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <details className="sheet">
        <summary className="px-4 h-14 flex items-center justify-between font-semibold text-zinc-900">
          All bills and payments <ChevronDown size={20} />
        </summary>
        <div className="overflow-x-auto border-t border-zinc-200">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Date</th>
                <th className="th">Details</th>
                <th className="th text-right">Bill</th>
                <th className="th text-right">{paidWord}</th>
                <th className="th text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {[...lines].reverse().map((l, i) => (
                <tr key={i}>
                  <td className="td">{fmtDate(l.date)}</td>
                  <td className="td">{l.text}</td>
                  <td className="td num">{l.bill ? money(l.bill) : ''}</td>
                  <td className="td num">{l.paid ? money(l.paid) : ''}</td>
                  <td className="td num font-semibold text-zinc-900">{money(l.balance)}</td>
                </tr>
              ))}
              <tr>
                <td className="td" />
                <td className="td">Old balance</td>
                <td className="td" />
                <td className="td" />
                <td className="td num font-semibold text-zinc-900">{money(row.opening)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}
