import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { PageHead } from '../components/ui'

interface Item {
  to: string
  title: string
  owner?: boolean
  /** Has its own button at the bottom on phones. */
  main?: boolean
}

/** Every page, in the groups of the side menu. */
export const MENU: { group: string; items: Item[] }[] = [
  { group: 'Overview', items: [{ to: '/', title: 'Home', main: true }, { to: '/business', title: 'Business dashboard' }, { to: '/day-book', title: 'Day book' }] },
  { group: 'Business', items: [{ to: '/buying', title: 'Purchases', main: true }, { to: '/selling', title: 'Sales', main: true }, { to: '/expenses', title: 'Expenses' }, { to: '/stock', title: 'Stock' }] },
  { group: 'Accounts', items: [{ to: '/people/buyers', title: 'Buyers', main: true }, { to: '/people/farmers', title: 'Farmers', main: true }, { to: '/bank', title: 'Cash and bank', owner: true }, { to: '/reports', title: 'Reports' }] },
  { group: 'Personal', items: [{ to: '/capital', title: 'Cash & Capital', owner: true }] },
  { group: 'Software', items: [{ to: '/settings', title: 'Settings' }] },
]
export const menuFor = (isOwner: boolean) => MENU.map((g) => ({ ...g, items: g.items.filter((i) => isOwner || !i.owner) })).filter((g) => g.items.length)

const ROW = 'w-full flex items-center justify-between px-3 h-12 text-left hover:bg-accent-50 -outline-offset-2'

export function MorePage() {
  const { user, isOwner, logout } = useAuth()
  return (
    <div className="max-w-xl">
      <PageHead title="More" note={`Signed in as ${user?.fullName}`} />
      <ul className="sheet divide-y divide-zinc-200">
        {menuFor(isOwner)
          .flatMap((g) => g.items.filter((i) => !i.main))
          .map((m) => (
            <li key={m.to}>
              <Link to={m.to} className={ROW}>
                {m.title} <ChevronRight size={17} className="text-zinc-500" />
              </Link>
            </li>
          ))}
        <li>
          <button className={ROW} onClick={logout}>
            Sign out
          </button>
        </li>
      </ul>
    </div>
  )
}
