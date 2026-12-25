import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { Download, Plus, Trash2, Upload } from 'lucide-react'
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
    <>
      <PageHead title="Settings" />
      <div className="sheet divide-y divide-zinc-200">
        {isOwner && <Business />}
        <Phones />
        {isOwner && <Backup />}
        {isOwner && <People />}
        <MyPassword />
        {isOwner && <Entries />}
      </div>
    </>
  )
}

function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="grid lg:grid-cols-[18rem_1fr] gap-x-8 gap-y-4 px-4 sm:px-6 py-6">
      <div>
        <h2 className="text-lg font-bold text-zinc-900">{title}</h2>
        <p className="text-zinc-600">{text}</p>
      </div>
      <div className="min-w-0 max-w-2xl">{children}</div>
    </section>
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
    <Section title="Business details" text="Printed on bills and reports.">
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
    <Section title="Your password" text={`You are signed in as ${user?.username}.`}>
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
    <Section title="Logins" text="Owner can do everything. Staff can add and change entries, but not delete, see profit or open these settings.">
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
        <Field label="Password" hint="At least 6 characters. Tell it to the person; they can change it later.">
          <input className="input" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="off" required autoFocus={!!user} />
        </Field>
        {err && <p className="error" role="alert">{err}</p>}
      </form>
    </Drawer>
  )
}

function Backup() {
  const { toast, confirm } = useUi()
  const { logout } = useAuth()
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
  const restore = async (f?: File) => {
    if (file.current) file.current.value = ''
    if (!f || !(await confirm({ title: 'Load this backup?', message: 'Everything in the app now, including logins, will be replaced by the backup. Everyone must sign in again.', confirmText: 'Replace with backup' }))) return
    try {
      const body = await f.text().then(JSON.parse).catch(() => {
        throw new Error('This file is not a Beetroot Dealer backup')
      })
      await api('/restore', { body })
      logout()
      location.reload()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  return (
    <Section title="Backup" text="Everything is in one file on this computer. If the computer breaks, only a backup can bring it back. Keep a copy on a pen drive or phone.">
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
        <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={(e) => restore(e.target.files?.[0])} aria-label="Backup file" />
      </div>
    </Section>
  )
}

function Entries() {
  const { toast, confirm } = useUi()
  const { data } = useStore()
  const [busy, setBusy] = useState(false)
  if (!data) return null
  const count = data.parties.length + data.expenses.length + data.stock.length
  const run = async (path: string, done: string) => {
    setBusy(true)
    try {
      await mutate(() => api(path, { body: {} }))
      toast(done)
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    setBusy(false)
  }
  return (
    <Section title={count ? 'Delete all entries' : 'Try with sample entries'} text={count ? 'Use this once after trying the sample entries, to start fresh.' : 'Fills 4 months of made-up bills so you can look around. Delete them here before real use.'}>
      {count ? (
        <button
          className="btn btn-line text-red-700"
          disabled={busy}
          onClick={async () => {
            if (await confirm({ title: 'Delete all entries?', message: 'Every bill, payment, expense, stock entry, farmer and buyer will be deleted for good. Logins and business details stay.', confirmText: 'Delete all entries' })) run('/wipe', 'All entries deleted')
          }}
        >
          <Trash2 size={17} /> Delete all entries
        </button>
      ) : (
        <button className="btn btn-line" disabled={busy} onClick={() => run('/sample', 'Sample entries added')}>
          {busy ? 'Adding…' : 'Add sample entries'}
        </button>
      )}
    </Section>
  )
}

function Phones() {
  const [info, setInfo] = useState<{ urls: string[]; dbFile: string }>()
  useEffect(() => void api<{ urls: string[]; dbFile: string }>('/server-info').then(setInfo).catch(() => {}), [])
  return (
    <Section title="Use on phones" text="Phones on the same Wi-Fi can use the app. No internet is needed.">
      {info?.urls.length ? (
        <>
          <p>Type this in the phone's browser:</p>
          {info.urls.map((u) => (
            <p key={u} className="text-2xl font-bold text-beet-800 select-all break-all">
              {u}
            </p>
          ))}
        </>
      ) : (
        <p>Connect this computer to Wi-Fi to see the address for phones.</p>
      )}
      <p className="mt-2 text-zinc-600">Keep the Beetroot Dealer window open on the main computer. If the phone cannot connect, allow Node.js when Windows asks about the firewall.</p>
      {info?.dbFile && <p className="mt-2 text-sm text-zinc-600 break-all">Data file: {info.dbFile}</p>}
    </Section>
  )
}
