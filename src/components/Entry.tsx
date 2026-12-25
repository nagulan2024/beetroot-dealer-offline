// Every form for adding or changing an entry opens from here, on any page.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import type { BankAccount, CapitalEntry, CapitalType, Charge, Expense, ExpenseCategory, Grade, PaidBy, Party, PartyType, PayMode, RatePer, StockEntry, Trade } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { useAuth } from '../lib/auth'
import { billPDF, printBill } from '../lib/bill'
import { smallPhoto } from '../lib/image'
import { stockKg, sum, useAllData } from '../lib/data'
import { accountLabel, amount, CAPITAL_LABELS, CATEGORIES, CATEGORY_LABELS, fmtDate, GRADE_LABELS, kg, MODE_LABELS, money, paidBy, round2, today } from '../lib/format'
import { Choice, Drawer, Field, FormButtons, Lines, useUi } from './ui'

export type TradeKind = 'purchases' | 'sales'
type Entry =
  | { kind: TradeKind; trade?: Trade; date?: string }
  | { kind: 'expense'; expense?: Expense; date?: string }
  | { kind: 'stock'; entry?: StockEntry; date?: string }
  | { kind: 'bill'; of: TradeKind; trade: Trade }
  | { kind: 'money'; type?: PartyType; partyId?: number; bill?: Trade }
  | { kind: 'party'; type: PartyType; party?: Party }
  | { kind: 'capital'; type?: CapitalType; entry?: CapitalEntry }
  | { kind: 'account'; account?: BankAccount }

const Ctx = createContext<(e: Entry) => void>(() => {})
export const useEntry = () => useContext(Ctx)

/** Keys that open a new entry from any page. */
export const KEYS = { sales: 'F8', purchases: 'F9', money: 'F2', expense: 'F4' } as const

export function EntryProvider({ children }: { children: ReactNode }) {
  const [e, setE] = useState<Entry | null>(null)
  const close = useCallback(() => setE(null), [])
  useEffect(() => {
    const onKey = (k: KeyboardEvent) => {
      const kind = (Object.keys(KEYS) as (keyof typeof KEYS)[]).find((x) => KEYS[x] === k.key)
      if (!kind || k.altKey || k.ctrlKey || k.metaKey || k.shiftKey) return
      k.preventDefault()
      if (!k.repeat && !document.querySelector('[role=dialog], [role=alertdialog]')) setE({ kind })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <Ctx.Provider value={setE}>
      {children}
      {(e?.kind === 'sales' || e?.kind === 'purchases') && <TradeForm kind={e.kind} trade={e.trade} date={e.date} onClose={close} />}
      {e?.kind === 'expense' && <ExpenseForm expense={e.expense} date={e.date} onClose={close} />}
      {e?.kind === 'stock' && <StockForm entry={e.entry} date={e.date} onClose={close} />}
      {e?.kind === 'bill' && <BillView of={e.of} trade={e.trade} onClose={close} />}
      {e?.kind === 'money' && <MoneyForm type={e.type} partyId={e.partyId} bill={e.bill} onClose={close} />}
      {e?.kind === 'party' && <PartyForm type={e.type} party={e.party} onClose={close} />}
      {e?.kind === 'capital' && <CapitalForm type={e.type} entry={e.entry} onClose={close} />}
      {e?.kind === 'account' && <AccountForm account={e.account} onClose={close} />}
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

/** Cash, bank, UPI or cheque and, except for cash, which of the dealer's bank accounts. */
function PaidByField({ value, onChange, label = 'Paid by', className = '' }: { value: PaidBy; onChange: (v: PaidBy) => void; label?: string; className?: string }) {
  const all = useAllData()?.bankAccounts || []
  const accounts = all.filter((a) => a.active || a.id === value.bankAccountId)
  const change = (mode: PayMode) => onChange({ mode, bankAccountId: mode === 'cash' ? undefined : value.bankAccountId ?? (accounts.length === 1 ? accounts[0].id : undefined) })
  return (
    <div className={className}>
      <span className="label">{label}</span>
      <Choice wide label="Payment mode" value={value.mode} onChange={change} options={options(MODE_LABELS) as { value: PayMode; label: string }[]} />
      {value.mode !== 'cash' && accounts.length > 0 && (
        <select className="input mt-2" value={value.bankAccountId ?? ''} onChange={(e) => onChange({ ...value, bankAccountId: Number(e.target.value) || undefined })} aria-label="Bank account">
          <option value="">Select bank account</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {accountLabel(a)}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}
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
    loadedKg: String(trade?.loadedKg ?? ''),
    emptyKg: String(trade?.emptyKg ?? ''),
    slipNo: trade?.slipNo || '',
    notes: trade?.notes || '',
  })
  const [by, setBy] = useState<PaidBy>({ mode: trade?.mode || 'cash', bankAccountId: trade?.bankAccountId })
  const [charges, setCharges] = useState<ChargeLine[]>(() => (trade?.charges || data?.defaultCharges[kind] || []).map((c) => ({ ...c, amount: c.amount ? String(c.amount) : '' })))
  /** undefined: not touched, null: remove, text: a new photo */
  const [photo, setPhoto] = useState<string | null>()
  const savedId = useRef(trade?.id)
  const [pay, setPay] = useState<PayChoice>(!trade ? '' : trade.balance <= 0.004 ? 'full' : trade.paid ? 'part' : 'none')
  const [part, setPart] = useState(trade?.paid ? String(trade.paid) : '')
  const [more, setMore] = useState(!!trade && !!(trade.bags || trade.lessKg || trade.vehicleNo || trade.slipNo || trade.hasPhoto || trade.loadedKg !== undefined || trade.notes || trade.grade !== 'mixed' || trade.ratePer !== 'kg'))
  const set = (k: keyof typeof f) => (e: AnyInput) => setF({ ...f, [k]: e.target.value })
  const n = (v: string) => Number(v) || 0
  /** Both weighbridge weights typed: they give the weight. */
  const weighed = f.loadedKg !== '' && f.emptyKg !== ''
  const weigh = (k: 'loadedKg' | 'emptyKg') => (e: AnyInput) => {
    const next = { ...f, [k]: e.target.value }
    const load = Math.round((n(next.loadedKg) - n(next.emptyKg)) * 1000) / 1000
    setF(next.loadedKg !== '' && next.emptyKg !== '' ? { ...next, grossKg: load > 0 ? String(load) : '' } : next)
  }
  const net = Math.round((n(f.grossKg) - n(f.lessKg)) * 1000) / 1000
  const goods = Math.max(0, round2(n(f.rate) * (f.ratePer === 'bag' ? n(f.bags) : f.ratePer === 'ton' ? net / 1000 : net)))
  const extra = round2(charges.reduce((a, c) => a + c.sign * n(c.amount), 0))
  const total = goods ? round2(goods + extra) : 0
  const paid = pay === 'full' ? total : pay === 'part' ? round2(n(part)) : 0
  const names = data?.parties.filter((p) => p.type === (sale ? 'customer' : 'supplier')) || []
  const name = f.partyName.trim()
  const isNew = name && !names.some((p) => p.name.toLowerCase() === name.toLowerCase())
  const inHand = data ? stockKg(data) + (sale && trade ? trade.netKg : 0) : 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name) return setErr(`Enter the ${who.toLowerCase()}`)
    if ((f.loadedKg === '') !== (f.emptyKg === '')) return setErr(`Enter the ${f.emptyKg === '' ? 'empty' : 'loaded'} lorry weight`)
    if (weighed && !(n(f.loadedKg) > n(f.emptyKg))) return setErr('The loaded lorry must weigh more than the empty lorry')
    if (!(n(f.grossKg) > 0)) return setErr('Enter the weight in kg')
    if (!(net > 0)) return setErr('Less weight must be smaller than the weight')
    if (!(n(f.rate) > 0)) return setErr('Enter the rate')
    if (f.ratePer === 'bag' && !n(f.bags)) return setErr('The rate is per bag, so enter the number of bags')
    if (charges.some((c) => n(c.amount) && !c.label.trim())) return setErr('Enter a name for each charge')
    if (!(total > 0)) return setErr('The bill total must be more than 0. Check the charges.')
    if (!pay) return setErr('Choose the payment')
    if (pay === 'part' && !(paid > 0 && paid <= total)) return setErr(`Enter the amount paid, up to ${money(total)}`)
    // The server works out net weight, total and balance again and gives the bill number.
    const body = { ...f, partyName: name, bags: n(f.bags), grossKg: n(f.grossKg), lessKg: n(f.lessKg), rate: n(f.rate), paid, ...by, charges: charges.map((c) => ({ ...c, amount: n(c.amount) })) }
    save(
      async () => {
        const id = savedId.current
        const r = await (id ? api<Trade>(`/trades/${kind}/${id}`, { method: 'PUT', body }) : api<Trade>(`/trades/${kind}`, { body }))
        savedId.current = r.id // if only the photo fails, pressing Save again must not make a second bill
        if (photo !== undefined) await api(`/trades/${kind}/${r.id}/photo`, { method: 'PUT', body: { photo } })
        return r
      },
      (r) => `Bill ${r.billNo} saved`,
    )
  }
  return (
    <Drawer
      form
      wide
      onClose={onClose}
      title={trade ? `Edit bill ${trade.billNo}` : sale ? 'New sale' : 'New purchase'}
      footer={
        <>
          <ErrorLine text={err} />
          <div className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-3 ${err ? 'mt-3' : ''}`}>
            <div className="flex items-baseline justify-between gap-3 max-sm:w-full text-zinc-900">
              Bill total <b className="text-3xl tabular-nums font-semibold">{money(total)}</b>
            </div>
            <div className="max-sm:w-full">
              <FormButtons form="trade-form" onClose={onClose} save="Save" busy={busy} />
            </div>
          </div>
        </>
      }
    >
      <form id="trade-form" onSubmit={submit} onChange={() => setErr('')} noValidate className="grid grid-cols-2 sm:grid-cols-6 gap-x-3 gap-y-4">
        <Field label={who} className="col-span-2 sm:col-span-4" hint={isNew ? 'New name. An account will be opened.' : undefined}>
          <input className="input" list="party-names" value={f.partyName} onChange={set('partyName')} autoComplete="off" autoFocus={!trade} />
          <datalist id="party-names">
            {names.map((p) => (
              <option key={p.id} value={p.name} />
            ))}
          </datalist>
        </Field>
        <Field label="Bill date" className="col-span-2">
          <input type="date" data-skip className="input" value={f.date} onChange={set('date')} required />
        </Field>
        <Field label="Weight (kg)" className="sm:col-span-2">
          <input {...number} step="0.001" className="input" value={f.grossKg} onChange={set('grossKg')} readOnly={weighed} title={weighed ? 'From the weighbridge weights below' : undefined} />
        </Field>
        <Field label={`Rate per ${f.ratePer} (₹)`} className="sm:col-span-2">
          <input {...number} step="0.01" className="input" value={f.rate} onChange={set('rate')} />
        </Field>
        <div className="max-sm:hidden sm:col-span-2">
          <span className="label">{n(f.lessKg) ? `Amount for ${kg(Math.max(0, net))}` : 'Amount (₹)'}</span>
          <output className="block h-[34px] leading-8 px-2 border border-zinc-300 rounded-md bg-zinc-100 text-right tabular-nums">{amount(goods)}</output>
        </div>
        <ChargeLines lines={charges} onChange={setCharges} />
        {sale && net > inHand && <p className="col-span-full -mt-2 text-sm text-red-800">Stock in hand is only {kg(inHand)}. You can still save.</p>}
        <div className="col-span-2 sm:col-span-3">
          <span className="label">Payment</span>
          <Choice wide label="Payment" value={pay} onChange={setPay} options={[{ value: 'full', label: 'Full' }, { value: 'part', label: 'Part' }, { value: 'none', label: 'Not paid' }]} />
        </div>
        {(pay === 'full' || pay === 'part') && (
          <PaidByField className="col-span-2 sm:col-span-3" value={by} onChange={setBy} />
        )}
        {pay === 'part' && (
          <Field label={`${sale ? 'Amount received' : 'Amount paid'} (₹)`} className="col-span-2 sm:col-span-3" hint={paid > 0 && paid <= total ? `${money(total - paid)} pending` : undefined}>
            <input {...number} step="0.01" className="input" value={part} onChange={(e) => setPart(e.target.value)} />
          </Field>
        )}
        <div className="col-span-full flex flex-wrap gap-x-6">
          <button type="button" className="h-9 font-semibold text-accent-700 hover:underline" onClick={() => setMore(!more)} aria-expanded={more}>
            {more ? 'Hide more details' : 'More details (bags, less weight, weighbridge)'}
          </button>
          {charges.length < 20 && (
            <button type="button" className="h-9 font-semibold text-accent-700 hover:underline" onClick={() => setCharges([...charges, { label: '', amount: '', sign: 1 }])}>
              Add charge
            </button>
          )}
        </div>
        {more && (
          <>
            <Field label="Bags" className="sm:col-span-2">
              <input {...number} inputMode="numeric" step="1" className="input" value={f.bags} onChange={set('bags')} />
            </Field>
            <Field label="Less weight (kg)" className="sm:col-span-2">
              <input {...number} step="0.001" className="input" value={f.lessKg} onChange={set('lessKg')} title="Soil, leaves, damaged" />
            </Field>
            <Field label="Rate per" className="sm:col-span-2">
              <select className="input" value={f.ratePer} onChange={set('ratePer')}>
                <option value="kg">Kg</option>
                <option value="bag">Bag</option>
                <option value="ton">Ton</option>
              </select>
            </Field>
            <Field label="Size" className="sm:col-span-2">
              <select className="input" value={f.grade} onChange={set('grade')}>
                {options(GRADE_LABELS).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Vehicle no." className="col-span-2">
              <input className="input uppercase" value={f.vehicleNo} onChange={set('vehicleNo')} />
            </Field>
            <h3 className="col-span-full font-semibold text-zinc-900 border-t border-zinc-300 pt-3">Weighbridge</h3>
            <Field label="Loaded lorry (kg)" className="sm:col-span-2">
              <input {...number} step="0.001" className="input" value={f.loadedKg} onChange={weigh('loadedKg')} />
            </Field>
            <Field label="Empty lorry (kg)" className="sm:col-span-2">
              <input {...number} step="0.001" className="input" value={f.emptyKg} onChange={weigh('emptyKg')} />
            </Field>
            <Field label="Slip no." className="col-span-2">
              <input className="input" value={f.slipNo} onChange={set('slipNo')} />
            </Field>
            <SlipPhoto has={photo === undefined ? !!trade?.hasPhoto : !!photo} preview={photo || undefined} onChange={setPhoto} onError={setErr} />
            <Field label="Note" className="col-span-full">
              <input className="input" value={f.notes} onChange={set('notes')} />
            </Field>
          </>
        )}
      </form>
    </Drawer>
  )
}

type ChargeLine = Omit<Charge, 'amount'> & { amount: string }

/** Extra lines on a bill, such as loading or commission. Nothing shows until there is one. */
export function ChargeLines({ lines, onChange }: { lines: ChargeLine[]; onChange: (v: ChargeLine[]) => void }) {
  const set = (i: number, v: Partial<ChargeLine>) => onChange(lines.map((c, j) => (j === i ? { ...c, ...v } : c)))
  if (!lines.length) return null
  return (
    <div className="col-span-full grid gap-2">
      <span className="label mb-0">Charges</span>
      {lines.map((c, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_auto] gap-2">
          <input className="input" value={c.label} maxLength={40} onChange={(e) => set(i, { label: e.target.value })} placeholder="Loading, commission" aria-label="Charge name" />
          <select className="input" value={c.sign} onChange={(e) => set(i, { sign: e.target.value === '-1' ? -1 : 1 })} aria-label="Add or less">
            <option value="1">Add</option>
            <option value="-1">Less</option>
          </select>
          <input {...number} step="0.01" className="input" value={c.amount} onChange={(e) => set(i, { amount: e.target.value })} placeholder="₹" aria-label="Charge amount" />
          <button type="button" className="icon-btn -ml-1" onClick={() => onChange(lines.filter((_, j) => j !== i))} aria-label={`Remove charge ${c.label}`}>
            <Trash2 size={17} />
          </button>
        </div>
      ))}
    </div>
  )
}

function SlipPhoto({ has, preview, onChange, onError }: { has: boolean; preview?: string; onChange: (v: string | null) => void; onError: (text: string) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try {
      onChange(await smallPhoto(f))
    } catch (err) {
      onError((err as Error).message)
    }
  }
  return (
    <div className="col-span-full flex flex-wrap items-center gap-2">
      <input ref={file} type="file" accept="image/*" className="hidden" data-skip onChange={choose} aria-label="Slip photo file" />
      {preview && <img src={preview} alt="Weighbridge slip" className="h-20 border border-zinc-300" />}
      <button type="button" className="btn btn-line" onClick={() => file.current?.click()}>
        {has ? 'Change slip photo' : 'Add slip photo'}
      </button>
      {has && (
        <button type="button" className="btn btn-text" onClick={() => onChange(null)}>
          Remove photo
        </button>
      )}
    </div>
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
  const [slip, setSlip] = useState<string>()
  useEffect(() => {
    if (t.hasPhoto) api<{ photo: string }>(`/trades/${of}/${t.id}/photo`).then((r) => setSlip(r.photo), () => {})
  }, [of, t.id, t.hasPhoto])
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
    ...(t.loadedKg !== undefined ? ([['Loaded lorry', kg(t.loadedKg)], ['Empty lorry', kg(t.emptyKg || 0)]] as [string, string][]) : []),
    ['Weight', kg(t.grossKg)],
    ...(t.lessKg ? ([['Less weight', kg(t.lessKg)], ['Net weight', kg(t.netKg)]] as [string, string][]) : []),
    ...(t.bags ? ([['Bags', t.bags]] as [string, number][]) : []),
    ['Rate', `${money(t.rate)} per ${t.ratePer}`],
    ...(t.grade !== 'mixed' ? ([['Size', GRADE_LABELS[t.grade]]] as [string, string][]) : []),
    ...(t.vehicleNo ? ([['Vehicle', t.vehicleNo]] as [string, string][]) : []),
    ...(t.slipNo ? ([['Weighbridge slip', t.slipNo]] as [string, string][]) : []),
    ...(t.notes ? ([['Note', t.notes]] as [string, string][]) : []),
  ]
  const due = t.balance > 0.004
  return (
    <Drawer
      onClose={onClose}
      title={`${sale ? 'Sales' : 'Purchase'} bill ${t.billNo}`}
      footer={
        <div className="flex flex-wrap gap-2">
          {due && (
            <button className="btn btn-main max-sm:w-full" onClick={() => open({ kind: 'money', type: sale ? 'customer' : 'supplier', partyId: t.partyId, bill: t })}>
              {sale ? 'Receive payment' : 'Make payment'}
            </button>
          )}
          <button className="btn btn-line max-sm:flex-1" onClick={() => printBill(t, of)}>
            Print
          </button>
          <button className="btn btn-line max-sm:flex-1" onClick={() => billPDF(t, of).catch((e: Error) => toast(e.message, 'error'))}>
            PDF
          </button>
          <button className="btn btn-line max-sm:flex-1" onClick={() => open({ kind: of, trade: t })}>
            Edit
          </button>
          {isOwner && (
            <button className="btn btn-line text-red-700 max-sm:flex-1 sm:ml-auto" onClick={remove}>
              Delete
            </button>
          )}
        </div>
      }
    >
      <p className="text-sm text-zinc-600">{sale ? 'Buyer' : 'Farmer'}</p>
      <p className="text-xl font-semibold text-zinc-900 mb-3">{t.partyName}</p>
      <div className="border border-zinc-300">
        <Lines
          rows={[
            ...facts.map(([label, value]) => ({ label, value })),
            ...t.charges.map((c) => ({ label: `${c.sign < 0 ? 'Less: ' : 'Add: '}${c.label}`, value: money(c.amount) })),
            { label: 'Total', value: money(t.total), strong: true },
            ...t.payments.map((p) => ({ label: `${sale ? 'Received' : 'Paid'} ${fmtDate(p.date)}, ${paidBy(p, data?.bankAccounts || [])}${p.note ? ` (${p.note})` : ''}`, value: money(p.amount) })),
            { label: 'Pending', value: due ? money(t.balance) : 'Nil', warn: due, strong: true },
          ]}
        />
      </div>
      {t.hasPhoto && slip && <img src={slip} alt="Weighbridge slip" className="mt-3 w-full border border-zinc-300" />}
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
  const [f, setF] = useState({ date: today(), amount: bill ? String(bill.balance) : partyId ? String(pendingOf(partyId, type)) : '' })
  const [by, setBy] = useState<PaidBy>({ mode: 'cash' })
  const people = (data?.parties || []).filter((p) => p.type === type).map((p) => ({ id: p.id!, name: p.name, due: bill ? bill.balance : pendingOf(p.id!, type) })).filter((p) => p.due > 0.004).sort((a, b) => b.due - a.due)
  const chosen = people.find((p) => String(p.id) === id)
  const buyer = type === 'customer'
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const amount = round2(Number(f.amount) || 0)
    if (!chosen) return setErr(`Choose the ${buyer ? 'buyer' : 'farmer'}`)
    if (amount <= 0) return setErr('Enter the amount')
    if (amount > chosen.due) return setErr(`Only ${money(chosen.due)} is pending on bills`)
    save(() => (bill ? api(`/trades/${buyer ? 'sales' : 'purchases'}/${bill.id}/payments`, { body: { ...f, ...by, amount } }) : api(`/parties/${chosen.id}/pay`, { body: { ...f, ...by, amount } })), () => `${money(amount)} ${buyer ? 'received from' : 'paid to'} ${chosen.name}`)
  }
  return (
    <Drawer form onClose={onClose} title={buyer ? 'Payment received' : 'Payment made'} footer={<FormButtons form="money-form" onClose={onClose} save="Save" busy={busy} />}>
      <form id="money-form" onSubmit={submit} noValidate className="grid gap-4">
        {partyId ? (
          <p className="text-xl font-semibold text-zinc-900">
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
              options={[{ value: 'customer', label: 'Received' }, { value: 'supplier', label: 'Paid' }]}
            />
            <Field label={buyer ? 'Buyer' : 'Farmer'} hint={people.length ? undefined : 'No bills are pending.'}>
              <select
                className="input"
                value={id}
                onChange={(e) => {
                  setId(e.target.value)
                  setF({ ...f, amount: String(people.find((p) => String(p.id) === e.target.value)?.due || '') })
                }}
              >
                <option value="">Select a name</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}, {money(p.due)} pending
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <Field label="Amount (₹)" hint={chosen && `${money(chosen.due)} pending. Change the amount for a part payment.`}>
          <input {...number} step="0.01" className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
        <PaidByField value={by} onChange={setBy} />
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
    vehicleNo: expense?.vehicleNo || '',
    notes: expense?.notes || '',
  })
  const [by, setBy] = useState<PaidBy>({ mode: expense?.mode || 'cash', bankAccountId: expense?.bankAccountId })
  const set = (k: keyof typeof f) => (e: AnyInput) => setF({ ...f, [k]: e.target.value })
  const names = [...new Set((data?.expenses || []).filter((x) => x.category === f.category).map((x) => x.paidTo))]
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const amount = round2(Number(f.amount) || 0)
    if (!f.paidTo.trim()) return setErr('Enter the name paid to')
    if (amount <= 0) return setErr('Amount must be more than 0')
    const body = { ...f, ...by, amount }
    save(() => (expense ? api(`/expenses/${expense.id}`, { method: 'PUT', body }) : api('/expenses', { body })), () => 'Expense saved')
  }
  return (
    <Drawer form onClose={onClose} title={expense ? 'Edit expense' : 'New expense'} footer={<FormButtons form="exp-form" onClose={onClose} save="Save" busy={busy} />}>
      <form id="exp-form" onSubmit={submit} className="grid grid-cols-2 gap-x-3 gap-y-4">
        <Field label="Type of expense" className="col-span-2">
          <select className="input" value={f.category} onChange={set('category')} autoFocus={!expense}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount (₹)">
          <input {...number} step="0.01" className="input" value={f.amount} onChange={set('amount')} required />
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
        <PaidByField className="col-span-2" value={by} onChange={setBy} />
        {f.category === 'lorry' && (
          <Field label="Vehicle" className="col-span-2">
            <input className="input uppercase" value={f.vehicleNo} onChange={set('vehicleNo')} />
          </Field>
        )}
        <Field label="Note" className="col-span-2">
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
    <Drawer form onClose={onClose} title={entry ? 'Edit stock entry' : 'Stock entry'} footer={<FormButtons form="stock-form" onClose={onClose} save="Save" busy={busy} />}>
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
        <Field label="Reason">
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
    <Drawer form onClose={onClose} title={party ? `Edit ${who}` : `New ${who}`} footer={<FormButtons form="party-form" onClose={onClose} save="Save" busy={busy} />}>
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

const CAPITAL_HINT: Record<CapitalType, string> = {
  opening: 'Your own money when you start using this page.',
  add: 'Your own money that you add.',
  credit: 'Money that comes to you from outside this business, such as rent, or a deposit paid back.',
  deposit: 'Money you give or keep somewhere, such as a fixed deposit or an advance.',
  withdraw: 'Money you take out to spend.',
}

/** The owner's own money. It does not change the business accounts. */
function CapitalForm({ type, entry, onClose }: { type?: CapitalType; entry?: CapitalEntry; onClose: () => void }) {
  const data = useAllData()
  const { err, setErr, busy, save } = useSave(onClose)
  const [f, setF] = useState({ date: entry?.date || today(), type: entry?.type || type || (data?.capital.length ? 'add' : 'opening'), person: entry?.person || '', amount: entry ? String(entry.amount) : '', notes: entry?.notes || '' })
  const [by, setBy] = useState<PaidBy>({ mode: entry?.mode || 'cash', bankAccountId: entry?.bankAccountId })
  const set = (k: keyof typeof f) => (e: AnyInput) => setF({ ...f, [k]: e.target.value })
  const needsName = f.type === 'credit' || f.type === 'deposit'
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const amount = round2(Number(f.amount) || 0)
    if (amount <= 0) return setErr('Amount must be more than 0')
    if (needsName && !f.person.trim()) return setErr('Enter the name')
    const body = { ...f, ...by, amount }
    save(() => (entry ? api(`/capital/${entry.id}`, { method: 'PUT', body }) : api('/capital', { body })), () => 'Entry saved')
  }
  return (
    <Drawer form onClose={onClose} title={entry ? 'Edit capital entry' : 'New capital entry'} footer={<FormButtons form="capital-form" onClose={onClose} save="Save" busy={busy} />}>
      <form id="capital-form" onSubmit={submit} noValidate className="grid grid-cols-2 gap-x-3 gap-y-4">
        <Field label="Type" className="col-span-2" hint={CAPITAL_HINT[f.type]}>
          <select className="input" value={f.type} onChange={set('type')}>
            {options(CAPITAL_LABELS).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount (₹)">
          <input {...number} step="0.01" className="input" value={f.amount} onChange={set('amount')} autoFocus={!entry} />
        </Field>
        <Field label="Date">
          <input type="date" className="input" value={f.date} onChange={set('date')} required />
        </Field>
        <Field label={needsName ? 'Person, bank or place' : 'Name (optional)'} className="col-span-2">
          <input className="input" list="capital-names" value={f.person} onChange={set('person')} autoComplete="off" />
          <datalist id="capital-names">
            {[...new Set((data?.capital || []).map((c) => c.person).filter(Boolean))].map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </Field>
        <PaidByField className="col-span-2" value={by} onChange={setBy} />
        <Field label="Note" className="col-span-2">
          <input className="input" value={f.notes} onChange={set('notes')} />
        </Field>
        <div className="col-span-2">
          <ErrorLine text={err} />
        </div>
      </form>
    </Drawer>
  )
}

const BANKS = ['State Bank of India', 'Indian Bank', 'Indian Overseas Bank', 'Canara Bank', 'Union Bank of India', 'Bank of Baroda', 'Bank of India', 'Punjab National Bank', 'Central Bank of India', 'UCO Bank', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak Mahindra Bank', 'IDBI Bank', 'Federal Bank', 'South Indian Bank', 'Karur Vysya Bank', 'City Union Bank', 'Tamilnad Mercantile Bank', 'IndusInd Bank', 'Yes Bank', 'IDFC First Bank', 'Tamil Nadu Grama Bank', 'India Post Payments Bank', 'District Central Co-operative Bank']

function AccountForm({ account, onClose }: { account?: BankAccount; onClose: () => void }) {
  const { err, setErr, busy, save } = useSave(onClose)
  const [f, setF] = useState({ bankName: account?.bankName || '', holder: account?.holder || '', accountNo: account?.accountNo || '', ifsc: account?.ifsc || '', branch: account?.branch || '', upiId: account?.upiId || '', openingBalance: account?.openingBalance ? String(account.openingBalance) : '', active: account?.active ?? true })
  const set = (k: keyof typeof f) => (e: AnyInput) => setF({ ...f, [k]: e.target.value })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!f.bankName.trim()) return setErr('Enter the bank name')
    const body = { ...f, openingBalance: Number(f.openingBalance) || 0 }
    save(() => (account ? api(`/bank-accounts/${account.id}`, { method: 'PUT', body }) : api('/bank-accounts', { body })), () => `${f.bankName.trim()} saved`)
  }
  return (
    <Drawer form onClose={onClose} title={account ? 'Edit bank account' : 'New bank account'} footer={<FormButtons form="account-form" onClose={onClose} save="Save" busy={busy} />}>
      <form id="account-form" onSubmit={submit} noValidate className="grid grid-cols-2 gap-x-3 gap-y-4">
        <Field label="Bank name" className="col-span-2">
          <input className="input" list="banks" value={f.bankName} onChange={set('bankName')} autoComplete="off" autoFocus={!account} />
          <datalist id="banks">
            {BANKS.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </Field>
        <Field label="Account no." className="col-span-2">
          <input className="input" inputMode="numeric" value={f.accountNo} onChange={set('accountNo')} autoComplete="off" />
        </Field>
        <Field label="Balance before using this app (₹)" className="col-span-2">
          <input className="input" type="number" step="0.01" value={f.openingBalance} onChange={set('openingBalance')} />
        </Field>
        <Field label="Name on account" className="col-span-2">
          <input className="input" value={f.holder} onChange={set('holder')} />
        </Field>
        <Field label="IFSC">
          <input className="input uppercase" maxLength={11} value={f.ifsc} onChange={set('ifsc')} />
        </Field>
        <Field label="Branch">
          <input className="input" value={f.branch} onChange={set('branch')} />
        </Field>
        <Field label="UPI ID" className="col-span-2">
          <input className="input" value={f.upiId} onChange={set('upiId')} autoCapitalize="none" />
        </Field>
        <label className="col-span-2 flex items-center gap-2 h-9">
          <input type="checkbox" className="size-4 accent-accent-700" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> In use (shown when you enter a payment)
        </label>
        <div className="col-span-2">
          <ErrorLine text={err} />
        </div>
      </form>
    </Drawer>
  )
}
