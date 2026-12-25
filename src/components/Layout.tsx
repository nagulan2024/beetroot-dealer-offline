import { useEffect, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { House, Menu, ReceiptText, ShoppingCart, Users } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { fmtDate, today } from '../lib/format'
import { useBusiness } from '../lib/store'
import { MENU, menuFor } from '../pages/More'
import { EntryProvider } from './Entry'

const PHONE: { to: string; label: string; icon: ReactNode }[] = [
  { to: '/', label: 'Home', icon: <House size={20} /> },
  { to: '/buying', label: 'Purchases', icon: <ShoppingCart size={20} /> },
  { to: '/selling', label: 'Sales', icon: <ReceiptText size={20} /> },
  { to: '/people', label: 'Accounts', icon: <Users size={20} /> },
  { to: '/more', label: 'More', icon: <Menu size={20} /> },
]
const UNDER_MORE = MENU.flatMap((g) => g.items).filter((i) => !i.main)

/** Title bar on top, side menu on computers, five buttons at the bottom on phones and tablets. */
export function Layout() {
  const biz = useBusiness()
  const { user, isOwner, logout } = useAuth()
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  const underMore = UNDER_MORE.some((m) => pathname.startsWith(m.to))
  const side = (on: boolean) => `flex items-center px-4 h-[30px] border-l-[3px] -outline-offset-2 ${on ? 'border-accent-700 bg-accent-100 text-accent-800 font-semibold' : 'border-transparent text-zinc-800 hover:bg-accent-50'}`
  const phoneTab = (on: boolean) => `flex flex-col items-center justify-center gap-0.5 h-15 text-sm font-semibold -outline-offset-2 border-t-[3px] ${on ? 'text-accent-700 border-accent-700' : 'text-zinc-600 border-transparent'}`
  return (
    <EntryProvider>
      <div className="min-h-dvh pb-24 lg:pb-0 flex flex-col">
        <header className="bg-ink text-white no-print lg:sticky lg:top-0 z-30" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          <div className="px-4 h-12 md:h-10 flex items-center gap-4">
            <div className="text-lg font-semibold truncate flex-1">{biz.name}</div>
            <div className="hidden md:block text-sm text-zinc-300">
              {user?.fullName} ({isOwner ? 'Owner' : 'Staff'})
            </div>
            <div className="text-sm text-zinc-300 tabular-nums">{fmtDate(today())}</div>
          </div>
        </header>
        <div className="flex-1 lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)]">
          <nav className="hidden lg:block bg-white border-r border-zinc-300 no-print" aria-label="Main">
            <div className="sticky top-10 max-h-[calc(100dvh-2.5rem)] overflow-y-auto pb-3">
              {menuFor(isOwner).map((g) => (
                <div key={g.group}>
                  <h2 className="px-4 pt-3 pb-1 text-sm text-zinc-600">{g.group}</h2>
                  {g.items.map((i) => (
                    <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => side(isActive)}>
                      {i.title}
                    </NavLink>
                  ))}
                </div>
              ))}
              <button className={`w-full ${side(false)}`} onClick={logout}>
                Sign out
              </button>
            </div>
          </nav>
          <main className="w-full max-w-[1400px] px-3 sm:px-4 py-3 md:py-4 min-w-0">
            <Outlet />
          </main>
        </div>
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-zinc-300 grid grid-cols-5 safe-bottom no-print" aria-label="Main">
          {PHONE.map((n) => (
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
