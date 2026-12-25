// Every form for adding or changing an entry opens from here, on any page.
import { createContext, useCallback, useContext, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import type { Expense, ExpenseCategory, Grade, Party, PartyType, PayMode, RatePer, StockEntry, Trade } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { stockKg, useAllData } from '../lib/data'
import { CATEGORIES, CATEGORY_LABELS, fmtDate, GRADE_LABELS, kg, MODE_LABELS, money, round2, today } from '../lib/format'
import { Choice, Drawer, Field, FormButtons, useUi } from './ui'

export type TradeKind = 'purchases' | 'sales'
export type EntryKind = TradeKind | 'expense' | 'stock'
type Entry =
  | { kind: TradeKind; trade?: Trade; date?: string }
  | { kind: 'expense'; expense?: Expense; date?: string }
  | { kind: 'stock'; entry?: StockEntry; date?: string }
  | { kind: 'pay'; of: TradeKind; trade: Trade }
  | { kind: 'party'; type: PartyType; party?: Party }

const Ctx = createContext<(e: Entry) => void>(() => {})
export const useEntry = () => useContext(Ctx)

export function EntryProvider({ children }: { children: ReactNode }) {
  const [e, setE] = useState<Entry | null>(null)
  const close = useCallback(() => setE(null), [])
  return (
    <Ctx.Provider value={setE}>
      {children}
      {(e?.kind === 'sales' || e?.kind === 'purchases') && <TradeForm kind={e.kind} trade={e.trade} date={e.date} onClose={close} />}
      {e?.kind === 'expense' && <ExpenseForm expense={e.expense} date={e.date} onClose={close} />}
      {e?.kind === 'stock' && <StockForm entry={e.entry} date={e.date} onClose={close} />}
      {e?.kind === 'pay' && <PayForm of={e.of} trade={e.trade} onClose={close} />}
      {e?.kind === 'party' && <PartyForm type={e.type} party={e.party} onClose={close} />}
    </Ctx.Provider>
  )
}

/** Saves, reloads the data, shows a message and closes the form; or shows what went wrong. */
function useSave(onClose: () => void) {
  const { toast } = useUi()
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async <T,>(call: () => Promise<T>, done: (r: T) => string) => {
    setErr('')
    setBusy(true)
    try {
      toast(done(await mutate(call)))
      onClose()
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }
  return { err, setErr, busy, save }
}

type AnyInput = ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))
const ModeChoice = ({ value, onChange }: { value: PayMode; onChange: (m: PayMode) => void }) => <Choice wide label="Payment mode" value={value} onChange={onChange} options={options(MODE_LABELS) as { value: PayMode; label: string }[]} />
const ErrorLine = ({ text }: { text: string }) => (text ? <p className="error" role="alert">{text}</p> : null)
const number = { type: 'number', inputMode: 'decimal', min: '0' } as const

function TradeForm({ kind, trade, date, onClose }: { kind: TradeKind; trade?: Trade; date?: string; onClose: () => void }) {
  const sale = kind === 'sales'
  const who = sale ? 'Buyer' : 'Farmer / supplier'
  const data = useAllData()
  const { err, setErr, busy, save } = useSave(onClose)
  const [f, setF] = useState({
    date: trade?.date || date || today(),
    partyName: trade?.partyName || '',
    vehicleNo: trade?.vehicleNo || '',
    grade: (trade?.grade || 'mixed') as Grade,
    bags: trade?.bags ? String(trade.bags) : '',
    grossKg: trade ? String(trade.grossKg) : '',
    lessKg: trade?.lessKg ? String(trade.lessKg) : '',
    rate: trade ? String(trade.rate) : '',
    ratePer: (trade?.ratePer || 'kg') as RatePer,
    paid: trade ? String(trade.paid) : '',
    mode: (trade?.mode || 'cash') as PayMode,
    notes: trade?.notes || '',
  })
  const set = (k: keyof typeof f) => (e: AnyInput) => setF({ ...f, [k]: e.target.value })
  const n = (v: string) => Number(v) || 0
  const net = Math.round((n(f.grossKg) - n(f.lessKg)) * 1000) / 1000
  const total = Math.max(0, round2(n(f.rate) * (f.ratePer === 'bag' ? n(f.bags) : f.ratePer === 'ton' ? net / 1000 : net)))
  const paid = round2(n(f.paid))
  const names = data?.parties.filter((p) => p.type === (sale ? 'customer' : 'supplier')) || []
  const name = f.partyName.trim()
  const isNew = name && !names.some((p) => p.name.toLowerCase() === name.toLowerCase())
  const inHand = data ? stockKg(data) + (sale && trade ? trade.netKg : 0) : 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name) return setErr(`${who} name is required`)
    if (!(n(f.grossKg) > 0)) return setErr('Weight must be more than 0')
    if (!(net > 0)) return setErr('Less weight must be smaller than the total weight')
    if (f.ratePer === 'bag' && !n(f.bags)) return setErr('Enter the number of bags to use a rate per bag')
    if (!(n(f.rate) > 0)) return setErr('Rate must be more than 0')
    if (paid > total + 0.004) return setErr(`${sale ? 'Received' : 'Paid'} amount is more than the total (${money(total)})`)
    // The server works out net weight, total and balance again and gives the bill number.
    const body = { ...f, partyName: name, bags: n(f.bags), grossKg: n(f.grossKg), lessKg: n(f.lessKg), rate: n(f.rate), paid }
    save(
      () => (trade ? api<Trade>(`/trades/${kind}/${trade.id}`, { method: 'PUT', body }) : api<Trade>(`/trades/${kind}`, { body })),
      (r) => `Bill ${r.billNo} saved`,
    )
  }
  return (
    <Drawer
      form
      onClose={onClose}
      title={trade ? `Change bill ${trade.billNo}` : sale ? 'New sale' : 'New purchase'}
      footer={
        <>
          <dl className="grid grid-cols-3 mb-3 tabular-nums">
            {[
              ['Net weight', kg(Math.max(0, net))],
              ['Total', money(total)],
              [sale ? 'Buyer owes' : 'You owe', money(Math.max(0, total - paid))],
            ].map(([k, v], i) => (
              <div key={k} className={i ? 'pl-3 border-l border-zinc-200' : ''}>
                <dt className="text-sm text-zinc-600">{k}</dt>
                <dd className="text-lg font-bold text-zinc-900 leading-tight">{v}</dd>
              </div>
            ))}
          </dl>
          <FormButtons form="trade-form" onClose={onClose} save={sale ? 'Save sale' : 'Save purchase'} busy={busy} />
        </>
      }
    >
      <form id="trade-form" onSubmit={submit} className="grid grid-cols-2 gap-x-3 gap-y-4">
        <Field label={who} className="col-span-2" hint={isNew ? 'New name. It will be added to People.' : undefined}>
          <input className="input" list="party-names" value={f.partyName} onChange={set('partyName')} placeholder="Type or pick a name" autoComplete="off" required autoFocus={!trade} />
          <datalist id="party-names">
            {names.map((p) => (
              <option key={p.id} value={p.name} />
            ))}
          </datalist>
        </Field>
        <Field label="Date">
          <input type="date" className="input" value={f.date} onChange={set('date')} required />
        </Field>
        <Field label="Vehicle (optional)">
          <input className="input uppercase" value={f.vehicleNo} onChange={set('vehicleNo')} />
        </Field>
        <div className="col-span-2">
          <span className="label">Beetroot size</span>
          <Choice wide label="Beetroot size" value={f.grade} onChange={(grade) => setF({ ...f, grade })} options={options(GRADE_LABELS) as { value: Grade; label: string }[]} />
        </div>
        <Field label="Weight (kg)" hint={n(f.bags) > 0 && n(f.grossKg) > 0 ? `${kg(Math.round((n(f.grossKg) / n(f.bags)) * 10) / 10)} in one bag` : undefined}>
          <input {...number} step="0.001" className="input" value={f.grossKg} onChange={set('grossKg')} required />
        </Field>
        <Field label="Bags">
          <input {...number} inputMode="numeric" step="1" className="input" value={f.bags} onChange={set('bags')} />
        </Field>
        <Field label="Less weight (kg)" hint="Soil, leaves, damaged">
          <input {...number} step="0.001" className="input" value={f.lessKg} onChange={set('lessKg')} />
        </Field>
        <Field label="Rate (₹)">
          <input {...number} step="0.01" className="input" value={f.rate} onChange={set('rate')} required />
        </Field>
        {sale && net > inHand && (
          <p className="col-span-2 text-sm text-red-800">
            Stock shows only {kg(inHand)}. You can still save. Add the missing purchase or stock later.
          </p>
        )}
        <div className="col-span-2">
          <span className="label">Rate is for one</span>
          <Choice wide label="Rate is for one" value={f.ratePer} onChange={(ratePer) => setF({ ...f, ratePer })} options={[{ value: 'kg', label: 'Kg' }, { value: 'bag', label: 'Bag' }, { value: 'ton', label: 'Ton' }]} />
        </div>
        <div className="col-span-2">
          <label className="label" htmlFor="paid">{sale ? 'Received now (₹)' : 'Paid now (₹)'}</label>
          <div className="flex gap-2">
            <input id="paid" {...number} step="0.01" className="input" value={f.paid} onChange={set('paid')} placeholder="0" />
            <button type="button" className="btn btn-line" onClick={() => setF({ ...f, paid: String(total) })}>
              Full amount
            </button>
          </div>
        </div>
        <div className="col-span-2">
          <span className="label">Paid by</span>
          <ModeChoice value={f.mode} onChange={(mode) => setF({ ...f, mode })} />
        </div>
        <Field label="Note (optional)" className="col-span-2">
          <textarea className="input" rows={2} value={f.notes} onChange={set('notes')} />
        </Field>
        {!!trade?.payments.length && (
          <div className="col-span-2">
            <span className="label">Payments on this bill</span>
            <ul className="border-y border-zinc-200 divide-y divide-zinc-200">
              {trade.payments.map((p, i) => (
                <li key={i} className="flex justify-between gap-3 py-2">
                  <span>
                    {fmtDate(p.date)}, {MODE_LABELS[p.mode]}
                    {p.note ? ` (${p.note})` : ''}
                  </span>
                  <b className="tabular-nums">{money(p.amount)}</b>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="col-span-2">
          <ErrorLine text={err} />
        </div>
      </form>
    </Drawer>
  )
}

function PayForm({ of, trade, onClose }: { of: TradeKind; trade: Trade; onClose: () => void }) {
  const sale = of === 'sales'
  const { err, setErr, busy, save } = useSave(onClose)
  const [f, setF] = useState({ date: today(), amount: String(trade.balance), mode: 'cash' as PayMode, note: '' })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const amount = round2(Number(f.amount) || 0)
    if (amount <= 0) return setErr('Enter an amount more than 0')
    if (amount > trade.balance + 0.004) return setErr(`Only ${money(trade.balance)} is pending on this bill`)
    save(() => api(`/trades/${of}/${trade.id}/payments`, { body: { ...f, amount } }), () => `${money(amount)} ${sale ? 'received from' : 'paid to'} ${trade.partyName}`)
  }
  return (
    <Drawer form onClose={onClose} title={sale ? 'Receive money' : 'Pay money'} footer={<FormButtons form="pay-form" onClose={onClose} save="Save payment" busy={busy} />}>
      <p className="mb-5">
        <b className="text-lg text-zinc-900">{trade.partyName}</b>
        <br />
        Bill {trade.billNo} of {fmtDate(trade.date)}: total {money(trade.total)}, pending <b className="text-red-700">{money(trade.balance)}</b>
      </p>
      <form id="pay-form" onSubmit={submit} className="grid gap-4">
        <Field label="Amount (₹)">
          <input {...number} step="0.01" className="input h-14 text-2xl font-bold" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required autoFocus />
        </Field>
        <Field label="Date">
          <input type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
        </Field>
        <div>
          <span className="label">Paid by</span>
          <ModeChoice value={f.mode} onChange={(mode) => setF({ ...f, mode })} />
        </div>
        <Field label="Note (optional)">
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <ErrorLine text={err} />
      </form>
    </Drawer>
  )
}

function ExpenseForm({ expense, date, onClose }: { expense?: Expense; date?: string; onClose: () => void }) {
  const data = useAllData()
  const { err, setErr, busy, save } = useSave(onClose)
  const [f, setF] = useState({
    date: expense?.date || date || today(),
    category: (expense?.category || 'lorry') as ExpenseCategory,
    paidTo: expense?.paidTo || '',
    amount: expense ? String(expense.amount) : '',
    mode: (expense?.mode || 'cash') as PayMode,
    vehicleNo: expense?.vehicleNo || '',
    notes: expense?.notes || '',
  })
  const set = (k: keyof typeof f) => (e: AnyInput) => setF({ ...f, [k]: e.target.value })
  const names = [...new Set((data?.expenses || []).filter((x) => x.category === f.category).map((x) => x.paidTo))]
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const amount = round2(Number(f.amount) || 0)
    if (!f.paidTo.trim()) return setErr('Enter who was paid')
    if (amount <= 0) return setErr('Amount must be more than 0')
    const body = { ...f, amount }
    save(() => (expense ? api(`/expenses/${expense.id}`, { method: 'PUT', body }) : api('/expenses', { body })), () => 'Expense saved')
  }
  return (
    <Drawer form onClose={onClose} title={expense ? 'Change expense' : 'New expense'} footer={<FormButtons form="exp-form" onClose={onClose} save="Save expense" busy={busy} />}>
      <form id="exp-form" onSubmit={submit} className="grid grid-cols-2 gap-x-3 gap-y-4">
        <fieldset className="col-span-2">
          <legend className="label">Type</legend>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <button type="button" key={c} aria-pressed={f.category === c} onClick={() => setF({ ...f, category: c })} className={`btn btn-sm ${f.category === c ? 'bg-beet-900 text-white' : 'btn-line'}`}>
                {CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label="Amount (₹)">
          <input {...number} step="0.01" className="input" value={f.amount} onChange={set('amount')} required autoFocus={!expense} />
        </Field>
        <Field label="Date">
          <input type="date" className="input" value={f.date} onChange={set('date')} required />
        </Field>
        <Field label="Paid to" className="col-span-2">
          <input className="input" list="paid-to" value={f.paidTo} onChange={set('paidTo')} autoComplete="off" required />
          <datalist id="paid-to">
            {names.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </Field>
        <div className="col-span-2">
          <span className="label">Paid by</span>
          <ModeChoice value={f.mode} onChange={(mode) => setF({ ...f, mode })} />
        </div>
        {f.category === 'lorry' && (
          <Field label="Vehicle (optional)" className="col-span-2">
            <input className="input uppercase" value={f.vehicleNo} onChange={set('vehicleNo')} />
          </Field>
        )}
        <Field label="Note (optional)" className="col-span-2">
          <textarea className="input" rows={2} value={f.notes} onChange={set('notes')} />
        </Field>
        <div className="col-span-2">
          <ErrorLine text={err} />
        </div>
      </form>
    </Drawer>
  )
}

function StockForm({ entry, date, onClose }: { entry?: StockEntry; date?: string; onClose: () => void }) {
  const { err, setErr, busy, save } = useSave(onClose)
  const [f, setF] = useState({ date: entry?.date || date || today(), kind: (entry?.kind || 'waste') as StockEntry['kind'], kg: entry ? String(entry.kg) : '', reason: entry?.reason || '' })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = Number(f.kg) || 0
    if (n <= 0) return setErr('Weight must be more than 0')
    const body = { ...f, kg: n }
    save(() => (entry ? api(`/stock/${entry.id}`, { method: 'PUT', body }) : api('/stock', { body })), () => (f.kind === 'waste' ? `${kg(n)} taken out of stock` : `${kg(n)} added to stock`))
  }
  return (
    <Drawer form onClose={onClose} title={entry ? 'Change stock entry' : 'Spoiled or added stock'} footer={<FormButtons form="stock-form" onClose={onClose} save="Save" busy={busy} />}>
      <form id="stock-form" onSubmit={submit} className="grid gap-4">
        <div>
          <Choice wide label="Kind" value={f.kind} onChange={(kind) => setF({ ...f, kind })} options={[{ value: 'waste', label: 'Spoiled (out)' }, { value: 'add', label: 'Added (in)' }]} />
          <p className="text-sm text-zinc-500 mt-1">{f.kind === 'waste' ? 'Rotten, dried or thrown away.' : 'Beetroot you already had before using this app, or found when weighing again.'}</p>
        </div>
        <Field label="Weight (kg)">
          <input {...number} step="0.001" className="input" value={f.kg} onChange={(e) => setF({ ...f, kg: e.target.value })} required autoFocus={!entry} />
        </Field>
        <Field label="Date">
          <input type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
        </Field>
        <Field label="Reason (optional)">
          <input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </Field>
        <ErrorLine text={err} />
      </form>
    </Drawer>
  )
}

function PartyForm({ type, party, onClose }: { type: PartyType; party?: Party; onClose: () => void }) {
  const who = type === 'supplier' ? 'farmer' : 'buyer'
  const { err, setErr, busy, save } = useSave(onClose)
  const [f, setF] = useState({ name: party?.name || '', phone: party?.phone || '', address: party?.address || '', openingBalance: String(party?.openingBalance || ''), notes: party?.notes || '' })
  const set = (k: keyof typeof f) => (e: AnyInput) => setF({ ...f, [k]: e.target.value })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!f.name.trim()) return setErr('Name is required')
    const body = { ...f, type, openingBalance: Number(f.openingBalance) || 0 }
    save(() => (party ? api(`/parties/${party.id}`, { method: 'PUT', body }) : api('/parties', { body })), () => `${f.name.trim()} saved`)
  }
  return (
    <Drawer form onClose={onClose} title={party ? `Change ${who}` : `New ${who}`} footer={<FormButtons form="party-form" onClose={onClose} save={`Save ${who}`} busy={busy} />}>
      <form id="party-form" onSubmit={submit} className="grid gap-4">
        <Field label="Name">
          <input className="input" value={f.name} onChange={set('name')} required autoFocus />
        </Field>
        <Field label="Phone">
          <input className="input" type="tel" value={f.phone} onChange={set('phone')} />
        </Field>
        <Field label="Place">
          <input className="input" value={f.address} onChange={set('address')} />
        </Field>
        <Field label="Old balance (₹)" hint={`${type === 'customer' ? 'What this buyer already owed you' : 'What you already owed this farmer'} before using this app. Lower it here when it is paid.`}>
          <input className="input" type="number" step="0.01" value={f.openingBalance} onChange={set('openingBalance')} />
        </Field>
        <Field label="Note">
          <textarea className="input" rows={2} value={f.notes} onChange={set('notes')} />
        </Field>
        <ErrorLine text={err} />
      </form>
    </Drawer>
  )
}
