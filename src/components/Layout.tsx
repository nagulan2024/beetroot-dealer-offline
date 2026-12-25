import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { ChevronDown, House, Menu, ReceiptText, ShoppingCart, Users } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { fmtDate, today } from '../lib/format'
import { useBusiness } from '../lib/store'
import { MORE } from '../pages/More'
import { EntryProvider } from './Entry'

const NAV: { to: string; label: string; icon: ReactNode }[] = [
  { to: '/', label: 'Home', icon: <House size={20} /> },
  { to: '/buying', label: 'Purchases', icon: <ShoppingCart size={20} /> },
  { to: '/selling', label: 'Sales', icon: <ReceiptText size={20} /> },
  { to: '/people', label: 'Accounts', icon: <Users size={20} /> },
]
const TAB = 'px-4 h-9 flex items-center gap-1 font-semibold border-b-[3px] -outline-offset-2 '
const tab = (on: boolean) => TAB + (on ? 'border-accent-700 text-accent-800 bg-accent-50' : 'border-transparent text-zinc-700 hover:bg-zinc-100')

export function Layout() {
  const biz = useBusiness()
  const { user } = useAuth()
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  const underMore = pathname === '/more' || MORE.some((m) => pathname.startsWith(m.to))
  const phoneTab = (on: boolean) => `flex flex-col items-center justify-center gap-0.5 h-15 text-sm font-semibold -outline-offset-2 border-t-[3px] ${on ? 'text-accent-700 border-accent-700' : 'text-zinc-600 border-transparent'}`
  return (
    <EntryProvider>
      <div className="min-h-dvh pb-24 md:pb-8">
        <header className="bg-ink text-white no-print" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          <div className="max-w-[1400px] mx-auto px-4 h-12 md:h-10 flex items-center gap-4">
            <div className="text-lg font-semibold truncate flex-1">{biz.name}</div>
            <div className="hidden md:block text-sm text-zinc-300">
              {user?.fullName} ({user?.role === 'owner' ? 'Owner' : 'Staff'})
            </div>
            <div className="text-sm text-zinc-300 tabular-nums">{fmtDate(today())}</div>
          </div>
        </header>
        <nav className="hidden md:block bg-white border-b border-zinc-300 no-print" aria-label="Main">
          <div className="max-w-[1400px] mx-auto flex">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => tab(isActive)}>
                {n.label}
              </NavLink>
            ))}
            <MoreMenu key={pathname} lit={underMore} />
          </div>
        </nav>
        <main className="max-w-[1400px] mx-auto px-3 sm:px-4 py-3 md:py-4">
          <Outlet />
        </main>
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-zinc-300 grid grid-cols-5 safe-bottom no-print" aria-label="Main">
          {[...NAV, { to: '/more', label: 'More', icon: <Menu size={20} /> }].map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => phoneTab(isActive || (n.to === '/more' && underMore))}>
              {n.icon}
              {n.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </EntryProvider>
  )
}

/** On computers the other pages drop down from the menu row. Phones use the More page. */
function MoreMenu({ lit }: { lit: boolean }) {
  const { logout } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  const item = 'w-full flex items-center px-3 h-9 text-left hover:bg-accent-50 -outline-offset-2'
  return (
    <div className="relative" ref={ref}>
      <button className={tab(lit || open)} onClick={() => setOpen(!open)} aria-expanded={open}>
        More <ChevronDown size={15} />
      </button>
      {open && (
        <div className="absolute left-0 top-full w-52 sheet py-1 shadow-lg z-30">
          {MORE.map((m) => (
            <NavLink key={m.to} to={m.to} className={({ isActive }) => `${item} ${isActive ? 'font-semibold text-accent-800' : ''}`} onClick={() => setOpen(false)}>
              {m.title}
            </NavLink>
          ))}
          <button className={`${item} border-t border-zinc-200 mt-1`} onClick={logout}>
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}
