import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { BarChart3, BookOpen, LogOut, Menu, Package, Plus, Receipt, Settings, ShoppingBasket, Sprout, Users } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useBusiness } from '../lib/store'
import { EntryProvider, useEntry, type EntryKind } from './Entry'

const NAV: { to: string; label: string; icon: ReactNode }[] = [
  { to: '/', label: 'Day book', icon: <BookOpen size={20} /> },
  { to: '/buying', label: 'Buying', icon: <Sprout size={20} /> },
  { to: '/selling', label: 'Selling', icon: <ShoppingBasket size={20} /> },
  { to: '/expenses', label: 'Expenses', icon: <Receipt size={20} /> },
  { to: '/stock', label: 'Stock', icon: <Package size={20} /> },
  { to: '/people', label: 'People', icon: <Users size={20} /> },
  { to: '/reports', label: 'Reports', icon: <BarChart3 size={20} /> },
]
const SETTINGS = { to: '/settings', label: 'Settings', icon: <Settings size={20} /> }

const NEW: { kind: EntryKind; label: string; dot: string }[] = [
  { kind: 'sales', label: 'Sale to a buyer', dot: 'bg-beet-600' },
  { kind: 'purchases', label: 'Purchase from a farmer', dot: 'bg-leaf-500' },
  { kind: 'expense', label: 'Expense', dot: 'bg-iris-500' },
  { kind: 'stock', label: 'Spoiled or added stock', dot: 'bg-zinc-500' },
]

/** Button with a small list that closes on any outside tap or page change. */
function Popup({ button, className, listClass, label, children }: { button: ReactNode; className: string; listClass: string; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', h)
    document.addEventListener('keydown', k)
    return () => {
      document.removeEventListener('mousedown', h)
      document.removeEventListener('keydown', k)
    }
  }, [open])
  return (
    <div className="relative" ref={ref}>
      <button className={className} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={label}>
        {button}
      </button>
      {open && (
        <div className={`absolute z-40 w-64 sheet py-1 shadow-2xl text-zinc-800 ${listClass}`} onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  )
}

const ITEM = 'w-full flex items-center gap-3 px-4 h-12 text-left font-semibold hover:bg-zinc-100'

function NewList() {
  const open = useEntry()
  return NEW.map((n) => (
    <button key={n.kind} className={ITEM} onClick={() => open({ kind: n.kind })}>
      <span className={`size-3 rounded-xs ${n.dot}`} /> {n.label}
    </button>
  ))
}

export function Layout() {
  return (
    <EntryProvider>
      <Shell />
    </EntryProvider>
  )
}

function Shell() {
  const { user, logout } = useAuth()
  const biz = useBusiness()
  const loc = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [loc.pathname])
  const phone = ({ isActive }: { isActive: boolean }) => `flex flex-col items-center justify-center gap-0.5 h-16 text-[13px] font-semibold ${isActive ? 'text-beet-700' : 'text-zinc-600'}`
  const more = [NAV[3], NAV[4], NAV[6], SETTINGS]
  const link = (n: (typeof NAV)[number]) => (
    <NavLink key={n.to} to={n.to} className={ITEM}>
      {n.icon} {n.label}
    </NavLink>
  )
  const signOut = (
    <button className={ITEM} onClick={logout}>
      <LogOut size={20} /> Sign out ({user?.fullName})
    </button>
  )
  return (
    <div className="min-h-dvh pb-24 md:pb-8">
      <header className="bg-beet-900 text-white no-print" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6">
          <div className="h-16 flex items-center gap-3">
            <img src="./favicon.svg" alt="" className="size-9" />
            <div className="text-xl font-bold truncate flex-1">{biz.name}</div>
            <div className="hidden md:block">
              <Popup label="New entry" className="btn bg-white text-beet-900 hover:bg-beet-100" listClass="right-0 mt-1" button={<><Plus size={18} /> New entry</>}>
                <NewList />
              </Popup>
            </div>
            <div className="hidden md:block">
              <Popup label="Account" className="btn px-3 text-beet-100 hover:bg-white/10" listClass="right-0 mt-1" button={<Menu size={20} />}>
                {link(SETTINGS)}
                {signOut}
              </Popup>
            </div>
          </div>
          <nav className="hidden md:flex gap-1 -mx-3" aria-label="Main">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `px-3 h-11 flex items-center font-semibold rounded-t-md -outline-offset-2 ${isActive ? 'bg-paper text-beet-900' : 'text-beet-100 hover:bg-white/10'}`}>
                {n.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 py-5 md:py-7">
        <Outlet />
      </main>

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-zinc-300 safe-bottom no-print" aria-label="Main">
        <div className="grid grid-cols-5 items-center">
          <NavLink to="/" end className={phone}>{NAV[0].icon}Day book</NavLink>
          <NavLink to="/selling" className={phone}>{NAV[2].icon}Selling</NavLink>
          <div className="grid place-items-center">
            <Popup label="New entry" className="size-14 rounded-full bg-beet-700 text-white grid place-items-center" listClass="bottom-16 left-1/2 -translate-x-1/2" button={<Plus size={28} />}>
              <NewList />
            </Popup>
          </div>
          <NavLink to="/buying" className={phone}>{NAV[1].icon}Buying</NavLink>
          <Popup label="More" className={`w-full ${phone({ isActive: false })}`} listClass="bottom-16 right-2" button={<><Menu size={20} />More</>}>
            {link(NAV[5])}
            {more.map(link)}
            {signOut}
          </Popup>
        </div>
      </nav>
    </div>
  )
}
