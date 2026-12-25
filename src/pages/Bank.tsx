import { useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { Link, Navigate } from 'react-router-dom'
import type { BankAccount } from '../lib/db'
import { api } from '../lib/api'
import { mutate } from '../lib/store'
import { moneyIn, sum, useAllData } from '../lib/data'
import { accountLabel, amount, money } from '../lib/format'
import { useAuth } from '../lib/auth'
import { useEntry } from '../components/Entry'
import { Drawer, Empty, Field, Figures, FormButtons, Loading, PageHead, Panel, useUi } from '../components/ui'
import { Table, type Column } from '../components/Table'

/** The cash box and the dealer's bank accounts, with the money in each. Owner only. */
export function BankPage() {
  const data = useAllData()
  const { isOwner } = useAuth()
  const { confirm, toast } = useUi()
  const open = useEntry()
  const [cashForm, setCashForm] = useState(false)
  if (!isOwner) return <Navigate to="/" replace />
  if (!data) return <Loading />
  const m = moneyIn(data)
  const cash = m.get('cash') || 0
  const unnamed = m.get('unnamed') || 0
  const bank = sum(data.bankAccounts, (a) => m.get(a.id) || 0)
  const remove = async (a: BankAccount) => {
    if (!(await confirm({ title: `Delete ${accountLabel(a)}?`, message: 'The account details will be deleted for good.', confirmText: 'Delete account' }))) return
    try {
      await mutate(() => api(`/bank-accounts/${a.id}`, { method: 'DELETE' }))
      toast('Bank account deleted')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const columns: Column<BankAccount>[] = [
    { key: 'bank', header: 'Bank', cell: (a) => <span className="text-zinc-900">{a.bankName}</span>, phone: 'title' },
    { key: 'no', header: 'Account no.', cell: (a) => a.accountNo, phone: 'line' },
    { key: 'ifsc', header: 'IFSC', cell: (a) => a.ifsc },
    { key: 'upi', header: 'UPI ID', cell: (a) => a.upiId },
    { key: 'use', header: 'In use', cell: (a) => (a.active ? 'Yes' : 'No') },
    { key: 'balance', header: 'Balance (₹)', cell: (a) => <span className={(m.get(a.id) || 0) < 0 ? 'text-red-700' : 'text-zinc-900'}>{amount(m.get(a.id) || 0)}</span>, align: 'right', phone: 'value' },
  ]
  return (
    <>
      <PageHead
        title="Cash and bank"
        actions={
          <>
            <button className="btn btn-line" onClick={() => setCashForm(true)}>
              Opening cash
            </button>
            <button className="btn btn-main" onClick={() => open({ kind: 'account' })}>
              New bank account
            </button>
          </>
        }
      />
      <Figures
        items={[
          { label: 'Cash in hand', value: money(cash), warn: cash < 0, note: `Started with ${money(data.openingCash)}` },
          { label: 'In bank accounts', value: money(bank), warn: bank < 0 },
          ...(unnamed ? [{ label: 'Bank, account not selected', value: money(unnamed), warn: unnamed < 0, note: 'Payments saved without an account' }] : []),
          { label: 'Total', value: money(cash + bank + unnamed), warn: cash + bank + unnamed < 0 },
        ]}
      />
      <Panel title="Bank accounts" right={<Link to="/business/cash-book" className="text-accent-700 hover:underline">Cash book</Link>}>
        <Table
          columns={columns}
          rows={data.bankAccounts}
          rowKey={(a) => a.id}
          onRowClick={(a) => open({ kind: 'account', account: a })}
          footer={{ bank: 'Total', balance: amount(bank) }}
          actions={(a) => (
            <button className="icon-btn hover:text-red-700" onClick={() => remove(a)} title="Delete" aria-label={`Delete ${accountLabel(a)}`}>
              <Trash2 size={17} />
            </button>
          )}
          empty={<Empty title="No bank accounts yet" text="Add one to choose it when you enter a payment." />}
        />
      </Panel>
      {cash < 0 && <p className="mt-2 text-sm text-zinc-600">Cash is below zero. Enter the cash you had when you started, with Opening cash.</p>}
      {cashForm && <OpeningCash now={data.openingCash} onClose={() => setCashForm(false)} />}
    </>
  )
}

function OpeningCash({ now, onClose }: { now: number; onClose: () => void }) {
  const { toast } = useUi()
  const [v, setV] = useState(now ? String(now) : '')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await mutate(() => api('/settings/opening-cash', { method: 'PUT', body: { amount: Number(v) || 0 } }))
      toast('Opening cash saved')
      onClose()
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }
  return (
    <Drawer form onClose={onClose} title="Opening cash" footer={<FormButtons form="cash-form" onClose={onClose} save="Save" />}>
      <form id="cash-form" onSubmit={save}>
        <Field label="Cash you had before the first entry (₹)">
          <input className="input" type="number" step="0.01" value={v} onChange={(e) => setV(e.target.value)} autoFocus />
        </Field>
      </form>
    </Drawer>
  )
}
