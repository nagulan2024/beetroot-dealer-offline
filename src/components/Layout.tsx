import { useEffect, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { House, LayoutGrid, ShoppingBasket, Sprout, Users } from 'lucide-react'
import { useBusiness } from '../lib/store'
import { EntryProvider } from './Entry'

/** Pages opened from More keep the More tab lit. */
const UNDER_MORE = ['/more', '/expenses', '/stock', '/day-book', '/reports', '/settings']
const NAV: { to: string; label: string; icon: ReactNode }[] = [
  { to: '/', label: 'Home', icon: <House size={24} /> },
  { to: '/buying', label: 'Buying', icon: <Sprout size={24} /> },
  { to: '/selling', label: 'Selling', icon: <ShoppingBasket size={24} /> },
  { to: '/people', label: 'People', icon: <Users size={24} /> },
  { to: '/more', label: 'More', icon: <LayoutGrid size={24} /> },
]

export function Layout() {
  const biz = useBusiness()
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  const lit = (to: string, isActive: boolean) => isActive || (to === '/more' && UNDER_MORE.some((p) => pathname.startsWith(p)))
  return (
    <EntryProvider>
      <div className="min-h-dvh pb-24 md:pb-8">
        <header className="bg-beet-900 text-white no-print" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          <div className="max-w-[1180px] mx-auto px-4 sm:px-6 h-16 md:h-20 flex items-center gap-3">
            <img src="./favicon.svg" alt="" className="size-9" />
            <div className="text-xl font-bold truncate flex-1">{biz.name}</div>
            <nav className="hidden md:flex gap-1" aria-label="Main">
              {NAV.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `px-4 h-12 flex items-center gap-2 text-lg font-semibold rounded-md ${lit(n.to, isActive) ? 'bg-white text-beet-900' : 'text-beet-100 hover:bg-white/10'}`}>
                  {n.icon}
                  {n.label}
                </NavLink>
              ))}
            </nav>
          </div>
        </header>
        <main className="max-w-[1180px] mx-auto px-4 sm:px-6 py-5 md:py-7">
          <Outlet />
        </main>
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-zinc-300 grid grid-cols-5 safe-bottom no-print" aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `flex flex-col items-center justify-center gap-0.5 h-18 text-sm font-semibold -outline-offset-2 ${lit(n.to, isActive) ? 'text-beet-700 bg-beet-50' : 'text-zinc-600'}`}>
              {n.icon}
              {n.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </EntryProvider>
  )
}
