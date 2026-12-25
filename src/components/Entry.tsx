// Every form for adding or changing an entry opens from here, on any page.
import { FileDown, HandCoins, Pencil, Printer, Trash2 } from 'lucide-react'
import { createContext, useCallback, useContext, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import type { Expense, ExpenseCategory, Grade, Party, PartyType, PayMode, RatePer, StockEntry, Trade } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { useAuth } from '../lib/auth'
import { billPDF, printBill } from '../lib/bill'
import { stockKg, sum, useAllData } from '../lib/data'
import { CATEGORIES, CATEGORY_LABELS, fmtDate, GRADE_LABELS, kg, MODE_LABELS, money, round2, today } from '../lib/format'
import { Choice, Drawer, Field, FormButtons, useUi } from './ui'

export type TradeKind = 'purchases' | 'sales'
type Entry =
  | { kind: TradeKind; trade?: Trade; date?: string }
  | { kind: 'expense'; expense?: Expense; date?: string }
  | { kind: 'stock'; entry?: StockEntry; date?: string }
  | { kind: 'bill'; of: TradeKind; trade: Trade }
  | { kind: 'money'; type?: PartyType; partyId?: number; bill?: Trade }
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
      {e?.kind === 'bill' && <BillView of={e.of} trade={e.trade} onClose={close} />}
      {e?.kind === 'money' && <MoneyForm type={e.type} partyId={e.partyId} bill={e.bill} onClose={close} />}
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

type PayChoice = '' | 'full' | 'none' | 'part'

/** Asks only what every bill needs: who, weight, rate, paid or not. The rest is under "More details". */
function TradeForm({ kind, trade, date, onClose }: { kind: TradeKind; trade?: Trade; date?: string; onClose: () => void }) {
  const sale = kind === 'sales'
  const who = sale ? 'Buyer name' : 'Farmer name'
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
    mode: (trade?.mode || 'cash') as PayMode,
    notes: trade?.notes || '',
  })
  const [pay, setPay] = useState<PayChoice>(!trade ? '' : trade.balance <= 0.004 ? 'full' : trade.paid ? 'part' : 'none')
  const [part, setPart] = useState(trade?.paid ? String(trade.paid) : '')
  const [more, setMore] = useState(!!trade && !!(trade.bags || trade.lessKg || trade.vehicleNo || trade.notes || trade.grade !== 'mixed' || trade.ratePer !== 'kg'))
  const set = (k: keyof typeof f) => (e: AnyInput) => setF({ ...f, [k]: e.target.value })
  const n = (v: string) => Number(v) || 0
  const net = Math.round((n(f.grossKg) - n(f.lessKg)) * 1000) / 1000
  const total = Math.max(0, round2(n(f.rate) * (f.ratePer === 'bag' ? n(f.bags) : f.ratePer === 'ton' ? net / 1000 : net)))
  const paid = pay === 'full' ? total : pay === 'part' ? round2(n(part)) : 0
  const names = data?.parties.filter((p) => p.type === (sale ? 'customer' : 'supplier')) || []
  const name = f.partyName.trim()
  const isNew = name && !names.some((p) => p.name.toLowerCase() === name.toLowerCase())
  const inHand = data ? stockKg(data) + (sale && trade ? trade.netKg : 0) : 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name) return setErr(`Write the ${who.toLowerCase()}`)
    if (!(n(f.grossKg) > 0)) return setErr('Write the weight in kg')
    if (!(net > 0)) return setErr('Less weight must be smaller than the weight')
    if (!(n(f.rate) > 0)) return setErr('Write the rate')
    if (f.ratePer === 'bag' && !n(f.bags)) return setErr('The rate is for one bag, so write how many bags')
    if (!pay) return setErr('Choose if the money is paid')
    if (pay === 'part' && !(paid > 0 && paid <= total)) return setErr(`Write how much is paid, up to ${money(total)}`)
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
      title={trade ? `Change bill ${trade.billNo}` : sale ? 'Sell' : 'Buy'}
      footer={
        <>
          <div className="flex items-baseline justify-between mb-3 text-zinc-900">
            <span className="text-lg">{f.lessKg ? `${kg(Math.max(0, net))}, total` : 'Total'}</span>
            <b className="text-3xl tabular-nums">{money(total)}</b>
          </div>
          <ErrorLine text={err} />
          <div className={err ? 'mt-3' : ''}>
            <FormButtons form="trade-form" onClose={onClose} save="Save" busy={busy} />
          </div>
        </>
      }
    >
      <form id="trade-form" onSubmit={submit} noValidate className="grid grid-cols-2 gap-x-3 gap-y-5">
        <Field label={who} className="col-span-2" hint={isNew ? 'New name. It will be saved.' : undefined}>
          <input className="input input-big" list="party-names" value={f.partyName} onChange={set('partyName')} autoComplete="off" autoFocus={!trade} />
          <datalist id="party-names">
            {names.map((p) => (
              <option key={p.id} value={p.name} />
            ))}
          </datalist>
        </Field>
        <Field label="Weight (kg)">
          <input {...number} step="0.001" className="input input-big" value={f.grossKg} onChange={set('grossKg')} />
        </Field>
        <Field label={`Rate for 1 ${f.ratePer} (₹)`}>
          <input {...number} step="0.01" className="input input-big" value={f.rate} onChange={set('rate')} />
        </Field>
        {sale && net > inHand && <p className="col-span-2 -mt-2 text-sm text-red-800">Stock shows only {kg(inHand)}. You can still save.</p>}
        <div className="col-span-2">
          <span className="label">{sale ? 'Did the buyer pay?' : 'Did you pay the farmer?'}</span>
          <Choice wide label="Paid or not" value={pay} onChange={setPay} options={[{ value: 'full', label: 'Full' }, { value: 'part', label: 'Some' }, { value: 'none', label: 'Not yet' }]} />
        </div>
        {pay === 'part' && (
          <Field label={sale ? 'How much did you get? (₹)' : 'How much did you pay? (₹)'} className="col-span-2" hint={paid > 0 && paid <= total ? `${money(total - paid)} still pending` : undefined}>
            <input {...number} step="0.01" className="input input-big" value={part} onChange={(e) => setPart(e.target.value)} autoFocus={!trade} />
          </Field>
        )}
        {(pay === 'full' || pay === 'part') && (
          <div className="col-span-2">
            <span className="label">Paid by</span>
            <ModeChoice value={f.mode} onChange={(mode) => setF({ ...f, mode })} />
          </div>
        )}
        <button type="button" className="col-span-2 btn btn-text text-beet-700 justify-start -mx-4" onClick={() => setMore(!more)} aria-expanded={more}>
          {more ? 'Hide details' : 'More details: date, bags, less weight, size'}
        </button>
        {more && (
          <>
            <Field label="Date">
              <input type="date" className="input" value={f.date} onChange={set('date')} required />
            </Field>
            <Field label="Number of bags">
              <input {...number} inputMode="numeric" step="1" className="input" value={f.bags} onChange={set('bags')} />
            </Field>
            <Field label="Less weight (kg)" hint="Soil, leaves, damaged">
              <input {...number} step="0.001" className="input" value={f.lessKg} onChange={set('lessKg')} />
            </Field>
            <Field label="Vehicle number">
              <input className="input uppercase" value={f.vehicleNo} onChange={set('vehicleNo')} />
            </Field>
            <div className="col-span-2">
              <span className="label">Rate is for one</span>
              <Choice wide label="Rate is for one" value={f.ratePer} onChange={(ratePer) => setF({ ...f, ratePer })} options={[{ value: 'kg', label: 'Kg' }, { value: 'bag', label: 'Bag' }, { value: 'ton', label: 'Ton' }]} />
            </div>
            <div className="col-span-2">
              <span className="label">Beetroot size</span>
              <Choice wide label="Beetroot size" value={f.grade} onChange={(grade) => setF({ ...f, grade })} options={options(GRADE_LABELS) as { value: Grade; label: string }[]} />
            </div>
            <Field label="Note" className="col-span-2">
              <input className="input" value={f.notes} onChange={set('notes')} />
            </Field>
          </>
        )}
      </form>
    </Drawer>
  )
}

/** One bill to read, with everything that can be done to it as named buttons. */
function BillView({ of, trade: opened, onClose }: { of: TradeKind; trade: Trade; onClose: () => void }) {
  const sale = of === 'sales'
  const open = useEntry()
  const data = useAllData()
  const { isOwner } = useAuth()
  const { confirm, toast } = useUi()
  const t = data?.[of].find((x) => x.id === opened.id) || opened
  const remove = async () => {
    if (!(await confirm({ title: `Delete bill ${t.billNo}?`, message: `${t.partyName}, ${money(t.total)}. The bill and its payments will be deleted for good.`, confirmText: 'Delete bill' }))) return
    try {
      await mutate(() => api(`/trades/${of}/${t.id}`, { method: 'DELETE' }))
      toast(`Bill ${t.billNo} deleted`)
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const facts: [string, ReactNode][] = [
    ['Date', fmtDate(t.date)],
    ['Weight', kg(t.grossKg)],
    ...(t.lessKg ? ([['Less weight', kg(t.lessKg)], ['Net weight', kg(t.netKg)]] as [string, string][]) : []),
    ...(t.bags ? ([['Bags', t.bags]] as [string, number][]) : []),
    ['Rate', `${money(t.rate)} for 1 ${t.ratePer}`],
    ...(t.grade !== 'mixed' ? ([['Size', GRADE_LABELS[t.grade]]] as [string, string][]) : []),
    ...(t.vehicleNo ? ([['Vehicle', t.vehicleNo]] as [string, string][]) : []),
    ...(t.notes ? ([['Note', t.notes]] as [string, string][]) : []),
    ['Total', <b key="t" className="text-zinc-900">{money(t.total)}</b>],
  ]
  return (
    <Drawer
      onClose={onClose}
      title={`Bill ${t.billNo}`}
      footer={
        <div className="grid grid-cols-2 gap-2">
          {t.balance > 0.004 && (
            <button className="btn btn-main h-13 text-lg col-span-2" onClick={() => open({ kind: 'money', type: sale ? 'customer' : 'supplier', partyId: t.partyId, bill: t })}>
              <HandCoins size={20} /> {sale ? 'Receive money' : 'Pay money'}
            </button>
          )}
          <button className="btn btn-line" onClick={() => printBill(t, of)}>
            <Printer size={18} /> Print
          </button>
          <button className="btn btn-line" onClick={() => billPDF(t, of).catch((e: Error) => toast(e.message, 'error'))}>
            <FileDown size={18} /> PDF
          </button>
          <button className={`btn btn-line ${isOwner ? '' : 'col-span-2'}`} onClick={() => open({ kind: of, trade: t })}>
            <Pencil size={18} /> Change
          </button>
          {isOwner && (
            <button className="btn btn-line text-red-700" onClick={remove}>
              <Trash2 size={18} /> Delete
            </button>
          )}
        </div>
      }
    >
      <p className="text-zinc-600">{sale ? 'Sold to' : 'Bought from'}</p>
      <p className="text-2xl font-bold text-zinc-900 leading-tight">{t.partyName}</p>
      <p className={`mt-3 rounded-md px-4 py-3 text-lg font-bold ${t.balance > 0.004 ? 'bg-red-50 text-red-800' : 'bg-leaf-50 text-leaf-700'}`}>{t.balance > 0.004 ? `${money(t.balance)} pending` : 'Fully paid'}</p>
      <dl className="mt-3 divide-y divide-zinc-200">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 py-2.5">
            <dt className="text-zinc-600">{k}</dt>
            <dd className="text-right tabular-nums">{v}</dd>
          </div>
        ))}
        {t.payments.map((p, i) => (
          <div key={i} className="flex justify-between gap-4 py-2.5">
            <dt className="text-zinc-600">
              {sale ? 'Received' : 'Paid'} {fmtDate(p.date)}, {MODE_LABELS[p.mode]}
              {p.note ? ` (${p.note})` : ''}
            </dt>
            <dd className="tabular-nums">{money(p.amount)}</dd>
          </div>
        ))}
      </dl>
    </Drawer>
  )
}

/** Money received from a buyer or paid to a farmer: for one bill, or for all their bills with the oldest settled first. */
function MoneyForm({ type: startType, partyId, bill, onClose }: { type?: PartyType; partyId?: number; bill?: Trade; onClose: () => void }) {
  const data = useAllData()
  const { err, setErr, busy, save } = useSave(onClose)
  const [type, setType] = useState<PartyType>(startType || 'customer')
  const [id, setId] = useState(partyId ? String(partyId) : '')
  const pendingOf = (pid: number, of: PartyType) => sum((data?.[of === 'customer' ? 'sales' : 'purchases'] || []).filter((t) => t.partyId === pid), (t) => t.balance)
  const [f, setF] = useState({ date: today(), amount: bill ? String(bill.balance) : partyId ? String(pendingOf(partyId, type)) : '', mode: 'cash' as PayMode })
  const people = (data?.parties || []).filter((p) => p.type === type).map((p) => ({ id: p.id!, name: p.name, due: bill ? bill.balance : pendingOf(p.id!, type) })).filter((p) => p.due > 0.004).sort((a, b) => b.due - a.due)
  const chosen = people.find((p) => String(p.id) === id)
  const buyer = type === 'customer'
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const amount = round2(Number(f.amount) || 0)
    if (!chosen) return setErr(`Choose the ${buyer ? 'buyer' : 'farmer'}`)
    if (amount <= 0) return setErr('Write the amount')
    if (amount > chosen.due) return setErr(`Only ${money(chosen.due)} is pending on bills`)
    save(() => (bill ? api(`/trades/${buyer ? 'sales' : 'purchases'}/${bill.id}/payments`, { body: { ...f, amount } }) : api(`/parties/${chosen.id}/pay`, { body: { ...f, amount } })), () => `${money(amount)} ${buyer ? 'received from' : 'paid to'} ${chosen.name}`)
  }
  return (
    <Drawer form onClose={onClose} title={partyId ? (buyer ? 'Receive money' : 'Pay money') : 'Money'} footer={<FormButtons form="money-form" onClose={onClose} save="Save" busy={busy} />}>
      <form id="money-form" onSubmit={submit} noValidate className="grid gap-5">
        {partyId ? (
          <p className="text-2xl font-bold text-zinc-900">
            {chosen?.name}
            <span className="block text-base font-normal text-zinc-600">{bill ? `Bill ${bill.billNo} of ${fmtDate(bill.date)}` : 'All pending bills, oldest first'}</span>
          </p>
        ) : (
          <>
            <Choice
              wide
              label="Received or paid"
              value={type}
              onChange={(t) => {
                setType(t)
                setId('')
                setF({ ...f, amount: '' })
              }}
              options={[{ value: 'customer', label: 'I got money' }, { value: 'supplier', label: 'I paid money' }]}
            />
            <Field label={buyer ? 'From which buyer?' : 'To which farmer?'} hint={people.length ? undefined : 'No bills are pending.'}>
              <select
                className="input input-big"
                value={id}
                onChange={(e) => {
                  setId(e.target.value)
                  setF({ ...f, amount: String(people.find((p) => String(p.id) === e.target.value)?.due || '') })
                }}
              >
                <option value="">Choose a name</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}, {money(p.due)} pending
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <Field label="Amount (₹)" hint={chosen && `${money(chosen.due)} is pending. Write less if only some was paid.`}>
          <input {...number} step="0.01" className="input input-big" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
        <div>
          <span className="label">Paid by</span>
          <ModeChoice value={f.mode} onChange={(mode) => setF({ ...f, mode })} />
        </div>
        <Field label="Date">
          <input type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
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
