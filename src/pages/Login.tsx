import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useBusiness } from '../lib/store'
import { Field } from '../components/ui'

/** A single centred slip on a beetroot-coloured page. */
function Slip({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-beet-900 grid place-items-center p-4">
      <div className="w-full max-w-md bg-white rounded-lg p-6 sm:p-8 shadow-2xl">
        <img src="./favicon.svg" alt="" className="size-16 mb-4" />
        <h1 className="text-3xl font-bold text-zinc-900 leading-tight">{title}</h1>
        <p className="text-zinc-600 mb-6">{note}</p>
        {children}
      </div>
    </div>
  )
}

function Password({ value, onChange, autoComplete }: { value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false)
  return (
    <span className="relative block">
      <input className="input pr-11" type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} required />
      <button type="button" className="absolute right-0.5 top-0.5 icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </span>
  )
}

export function LoginPage() {
  const { login } = useAuth()
  const biz = useBusiness()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const err = await login(username, password, remember)
    setBusy(false)
    if (err) setError(err)
  }
  return (
    <Slip title={biz.name} note="Sign in to open the day book.">
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Username">
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required autoFocus />
        </Field>
        <Field label="Password">
          <Password value={password} onChange={setPassword} autoComplete="current-password" />
        </Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-5 accent-beet-700" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Keep me signed in on this device
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-main h-12 text-lg" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="text-sm text-zinc-600">Forgot the password? The owner can set a new one in Settings.</p>
      </form>
    </Slip>
  )
}

export function SetupPage() {
  const { setupOwner } = useAuth()
  const [f, setF] = useState({ business: '', fullName: '', username: '', password: '', confirm: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (f.password.length < 6) return setError('Password must be at least 6 characters')
    if (f.password !== f.confirm) return setError('The two passwords do not match')
    setBusy(true)
    try {
      await setupOwner(f)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <Slip title="Start your day book" note="First time only. This makes the owner's login.">
      <form onSubmit={submit} className="grid grid-cols-2 gap-x-3 gap-y-4">
        <Field label="Business name" className="col-span-2">
          <input className="input" value={f.business} onChange={set('business')} required autoFocus />
        </Field>
        <Field label="Your name">
          <input className="input" value={f.fullName} onChange={set('fullName')} required />
        </Field>
        <Field label="Username">
          <input className="input" value={f.username} onChange={set('username')} autoCapitalize="none" autoComplete="username" required />
        </Field>
        <Field label="Password">
          <Password value={f.password} onChange={(password) => setF({ ...f, password })} autoComplete="new-password" />
        </Field>
        <Field label="Password again">
          <Password value={f.confirm} onChange={(confirm) => setF({ ...f, confirm })} autoComplete="new-password" />
        </Field>
        {error && <p className="error col-span-2" role="alert">{error}</p>}
        <button className="btn btn-main h-12 text-lg col-span-2" disabled={busy}>
          {busy ? 'Starting…' : 'Start'}
        </button>
        <p className="text-sm text-zinc-600 col-span-2">Keep this password safe. Everything stays on this computer, so nobody else can recover it.</p>
      </form>
    </Slip>
  )
}
