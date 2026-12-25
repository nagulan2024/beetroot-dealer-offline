import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { ChevronDown, Download, Plus, Trash2, Upload } from 'lucide-react'
import type { BusinessProfile, Role, User } from '../lib/db'
import { useAuth } from '../lib/auth'
import { api, getToken } from '../lib/api'
import { mutate, setBusiness, useBusiness, useStore } from '../lib/store'
import { downloadBlob } from '../lib/export'
import { today } from '../lib/format'
import { Choice, Drawer, Field, FormButtons, PageHead, Tag, useUi } from '../components/ui'

export function SettingsPage() {
  const { isOwner } = useAuth()
  return (
    <div className="max-w-3xl mx-auto">
      <PageHead title="Settings" />
      <Group title="Your business">
        {isOwner && <Business />}
        {isOwner && <Backup />}
      </Group>
      <Group title="Security">
        <MyPassword />
        {isOwner && <People />}
        {isOwner && <Phones />}
        {isOwner && <Activity />}
      </Group>
      {isOwner && (
        <Group title="Other">
          <Entries />
        </Group>
      )}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  if (Array.isArray(children) && !children.some(Boolean)) return null
  return (
    <section className="mb-6">
      <h2 className="text-lg font-bold text-zinc-900 mb-2">{title}</h2>
      <div className="sheet divide-y divide-zinc-200">{children}</div>
    </section>
  )
}

/** One closed line that opens when tapped, so the page stays short. */
function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <details>
      <summary className="flex items-center gap-3 px-4 py-3.5 hover:bg-beet-50/60 -outline-offset-2">
        <span className="flex-1">
          <span className="block text-lg font-semibold text-zinc-900 leading-tight">{title}</span>
          <span className="text-zinc-600">{text}</span>
        </span>
        <ChevronDown size={20} className="text-zinc-400 shrink-0" />
      </summary>
      <div className="px-4 pt-2 pb-5">{children}</div>
    </details>
  )
}

/** Asks for the owner's password again before a step that cannot be undone. */
function PasswordCheck({ title, text, save, run, onClose }: { title: string; text: string; save: string; run: (password: string) => Promise<void>; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr('')
    setBusy(true)
    try {
      await run(password)
      onClose()
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Drawer form onClose={onClose} title={title} footer={<FormButtons form="check-form" onClose={onClose} save={save} busy={busy} />}>
      <p className="mb-5">{text}</p>
      <form id="check-form" onSubmit={submit} className="grid gap-4">
        <Field label="Your password">
          <input className="input input-big" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required autoFocus />
        </Field>
        {err && <p className="error" role="alert">{err}</p>}
      </form>
    </Drawer>
  )
}

function Business() {
  const { toast } = useUi()
  const [f, setF] = useState<BusinessProfile>(useBusiness())
  const set = (k: keyof BusinessProfile) => (e: ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const save = async (e: FormEvent) => {
    e.preventDefault()
    try {
      setBusiness(await api<BusinessProfile>('/settings/business', { method: 'PUT', body: f }))
      toast('Business details saved')
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }
  return (
    <Section title="Business details" text="Name, phone and address on your bills">
      <form onSubmit={save} className="grid sm:grid-cols-2 gap-4">
        <Field label="Business name">
          <input className="input" value={f.name} onChange={set('name')} required />
        </Field>
        <Field label="Owner">
          <input className="input" value={f.owner || ''} onChange={set('owner')} />
        </Field>
        <Field label="Phone">
          <input className="input" type="tel" value={f.phone || ''} onChange={set('phone')} />
        </Field>
        <Field label="GSTIN (optional)">
          <input className="input uppercase" value={f.gstin || ''} onChange={set('gstin')} />
        </Field>
        <Field label="Address" className="sm:col-span-2">
          <input className="input" value={f.address || ''} onChange={set('address')} />
        </Field>
        <button className="btn btn-main justify-self-start">Save details</button>
      </form>
    </Section>
  )
}

function MyPassword() {
  const { user } = useAuth()
  const { toast } = useUi()
  const [f, setF] = useState({ current: '', next: '', confirm: '' })
  const [err, setErr] = useState('')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    setErr('')
    if (f.next !== f.confirm) return setErr('The two new passwords do not match')
    try {
      await api('/me/password', { body: f })
      setF({ current: '', next: '', confirm: '' })
      toast('Password changed')
    } catch (err) {
      setErr((err as Error).message)
    }
  }
  const input = (k: keyof typeof f, label: string) => (
    <Field label={label}>
      <input className="input" type="password" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} autoComplete={k === 'current' ? 'current-password' : 'new-password'} required />
    </Field>
  )
  return (
    <Section title="Your password" text={`Change the password of ${user?.username}`}>
      <form onSubmit={save} className="grid sm:grid-cols-3 gap-4">
        {input('current', 'Password now')}
        {input('next', 'New password')}
        {input('confirm', 'New password again')}
        {err && <p className="error sm:col-span-3" role="alert">{err}</p>}
        <button className="btn btn-line justify-self-start">Change password</button>
      </form>
    </Section>
  )
}

function People() {
  const { user } = useAuth()
  const { toast, confirm } = useUi()
  const [users, setUsers] = useState<User[]>([])
  const [form, setForm] = useState<'new' | User | null>(null)
  const load = () => void api<User[]>('/users').then(setUsers).catch((e: Error) => toast(e.message, 'error'))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [])
  const act = async (call: () => Promise<unknown>, done: string) => {
    try {
      await call()
      toast(done)
      load()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const remove = async (u: User) => {
    if (await confirm({ title: `Delete ${u.fullName}?`, message: 'They will not be able to sign in. Their entries stay.', confirmText: 'Delete login' })) act(() => api(`/users/${u.id}`, { method: 'DELETE' }), 'Login deleted')
  }
  return (
    <Section title="Logins" text="Who can open this app">
      <p className="mb-3">Owner can do everything. Staff can add and change entries, but cannot delete, see profit or open these settings.</p>
      <ul className="border-y border-zinc-200 divide-y divide-zinc-200 mb-4">
        {users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-x-2 py-2">
            <span className="flex-1 min-w-40">
              <b className="text-zinc-900">{u.fullName}</b>
              <span className="block text-sm text-zinc-600">{u.username}</span>
            </span>
            <Tag tone={u.role === 'owner' ? 'beet' : 'plain'}>{u.role === 'owner' ? 'Owner' : 'Staff'}</Tag>
            {!u.active && <Tag tone="red">Turned off</Tag>}
            <button className="btn btn-sm btn-text" onClick={() => setForm(u)}>
              New password
            </button>
            {u.id !== user?.id && (
              <>
                <button className="btn btn-sm btn-text" onClick={() => act(() => api(`/users/${u.id}`, { method: 'PUT', body: { active: !u.active } }), u.active ? `${u.fullName} cannot sign in now` : `${u.fullName} can sign in again`)}>
                  {u.active ? 'Turn off' : 'Turn on'}
                </button>
                <button className="icon-btn hover:text-red-700" onClick={() => remove(u)} aria-label={`Delete login ${u.username}`}>
                  <Trash2 size={17} />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <button className="btn btn-line" onClick={() => setForm('new')}>
        <Plus size={17} /> Add login
      </button>
      {form && <LoginForm user={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={load} />}
    </Section>
  )
}

function LoginForm({ user, onClose, onSaved }: { user: User | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi()
  const [f, setF] = useState({ fullName: '', username: '', password: '', role: 'staff' as Role })
  const [err, setErr] = useState('')
  const save = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await (user ? api(`/users/${user.id}`, { method: 'PUT', body: { password: f.password } }) : api('/users', { body: f }))
      toast(user ? `New password set for ${user.fullName}` : `${f.fullName} can now sign in`)
      onSaved()
      onClose()
    } catch (err) {
      setErr((err as Error).message)
    }
  }
  return (
    <Drawer form onClose={onClose} title={user ? `New password for ${user.fullName}` : 'Add login'} footer={<FormButtons form="login-form" onClose={onClose} save={user ? 'Set password' : 'Add login'} />}>
      <form id="login-form" onSubmit={save} className="grid gap-4">
        {!user && (
          <>
            <Field label="Name">
              <input className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} required autoFocus />
            </Field>
            <Field label="Username">
              <input className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoCapitalize="none" autoComplete="off" required />
            </Field>
            <Choice wide label="Role" value={f.role} onChange={(role) => setF({ ...f, role })} options={[{ value: 'staff', label: 'Staff' }, { value: 'owner', label: 'Owner' }]} />
          </>
        )}
        <Field label="Password" hint="At least 8 characters and not easy to guess. Tell it to the person; they can change it later.">
          <input className="input" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="off" required autoFocus={!!user} />
        </Field>
        {err && <p className="error" role="alert">{err}</p>}
      </form>
    </Drawer>
  )
}

function Backup() {
  const { toast } = useUi()
  const { logout } = useAuth()
  const [chosen, setChosen] = useState<unknown>()
  const file = useRef<HTMLInputElement>(null)
  const [last, setLast] = useState<number>()
  useEffect(() => void api<{ lastBackup: number }>('/meta').then((m) => setLast(m.lastBackup)).catch(() => {}), [])
  const download = async () => {
    try {
      const res = await fetch('./api/backup', { headers: { Authorization: `Bearer ${getToken()}` } })
      if (!res.ok) throw new Error('Backup failed. Please try again.')
      downloadBlob(await res.blob(), `beetroot-dealer-backup-${today()}.json`)
      setLast(Date.now())
      toast('Backup file downloaded')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const choose = async (f?: File) => {
    if (file.current) file.current.value = ''
    if (!f) return
    try {
      setChosen(JSON.parse(await f.text()))
    } catch {
      toast('This file is not a Beetroot Dealer backup', 'error')
    }
  }
  return (
    <Section title="Backup" text="Save a copy, in case this computer breaks">
      <p className="mb-3">
        Last backup: <b className="text-zinc-900">{last === undefined ? '' : last ? new Date(last).toLocaleString('en-IN') : 'never'}</b>
      </p>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-main" onClick={download}>
          <Download size={17} /> Download backup
        </button>
        <button className="btn btn-line" onClick={() => file.current?.click()}>
          <Upload size={17} /> Load a backup
        </button>
        <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={(e) => choose(e.target.files?.[0])} aria-label="Backup file" />
      </div>
      <p className="mt-3 text-zinc-600">Keep the file on a pen drive or your phone. Anyone who has it can read your accounts, so do not share it.</p>
      {!!chosen && (
        <PasswordCheck
          title="Load this backup?"
          text="Everything in the app now, including logins, will be replaced by the backup. Everyone must sign in again."
          save="Replace with backup"
          onClose={() => setChosen(undefined)}
          run={async (password) => {
            await api('/restore', { body: { password, backup: chosen } })
            logout()
            location.reload()
          }}
        />
      )}
    </Section>
  )
}

function Entries() {
  const { toast } = useUi()
  const { data } = useStore()
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  if (!data) return null
  const count = data.parties.length + data.expenses.length + data.stock.length
  const sample = async () => {
    setBusy(true)
    try {
      await mutate(() => api('/sample', { body: {} }))
      toast('Sample entries added')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    setBusy(false)
  }
  if (!count)
    return (
      <Section title="Try with sample entries" text="Fill made-up bills to look around">
        <p className="mb-3">Adds 4 months of made-up bills. Delete them here before real use.</p>
        <button className="btn btn-line" disabled={busy} onClick={sample}>
          {busy ? 'Adding…' : 'Add sample entries'}
        </button>
      </Section>
    )
  return (
    <Section title="Delete all entries" text="Start fresh after trying sample entries">
      <button className="btn btn-line text-red-700" onClick={() => setAsking(true)}>
        <Trash2 size={17} /> Delete all entries
      </button>
      {asking && (
        <PasswordCheck
          title="Delete all entries?"
          text="Every bill, payment, expense, stock entry, farmer and buyer will be deleted for good. Logins and business details stay."
          save="Delete all entries"
          onClose={() => setAsking(false)}
          run={async (password) => {
            await mutate(() => api('/wipe', { body: { password } }))
            toast('All entries deleted')
          }}
        />
      )}
    </Section>
  )
}

function Phones() {
  const { toast } = useUi()
  const [info, setInfo] = useState<{ phones: boolean; urls: string[] }>()
  useEffect(() => void api<{ phones: boolean; urls: string[] }>('/server-info').then(setInfo).catch(() => {}), [])
  const turn = async (on: boolean) => {
    try {
      await api('/settings/phones', { method: 'PUT', body: { on } })
      setInfo((i) => i && { ...i, phones: on })
      toast(on ? 'Phones can open the app now' : 'Only this computer can open the app now')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  if (!info) return null
  return (
    <Section title="Use on phones" text={info.phones ? 'On: phones on your Wi-Fi can open the app' : 'Off: only this computer can open the app'}>
      {info.phones ? (
        <>
          {info.urls.length ? <p>Type this in the phone's browser:</p> : <p>Connect this computer to Wi-Fi to see the address for phones.</p>}
          {info.urls.map((u) => (
            <p key={u} className="text-2xl font-bold text-beet-800 select-all break-all">
              {u}
            </p>
          ))}
          <p className="my-3 text-zinc-600">The phone must be on the same Wi-Fi, and still needs a login. If it cannot connect, allow Node.js when Windows asks about the firewall.</p>
          <button className="btn btn-line" onClick={() => turn(false)}>
            Turn off
          </button>
        </>
      ) : (
        <>
          <p className="mb-3">Turn this on only on your own Wi-Fi with a password. Do not use it on shop or public Wi-Fi that strangers can join.</p>
          <button className="btn btn-main" onClick={() => turn(true)}>
            Turn on for phones
          </button>
        </>
      )}
    </Section>
  )
}

function Activity() {
  const [rows, setRows] = useState<{ id: number; at: number; username: string; text: string }[]>([])
  const { version } = useStore()
  useEffect(() => void api<typeof rows>('/activity').then(setRows).catch(() => {}), [version])
  return (
    <Section title="Activity" text="Who added, changed or deleted what">
      <ul className="max-h-96 overflow-y-auto border-y border-zinc-200 divide-y divide-zinc-200">
        {rows.map((r) => (
          <li key={r.id} className="py-2">
            <b className="text-zinc-900">{r.username}</b> {r.text}
            <span className="block text-sm text-zinc-600">{new Date(r.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}
