import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { PageHead } from '../components/ui'

export const MORE = [
  { to: '/expenses', title: 'Expenses' },
  { to: '/stock', title: 'Stock' },
  { to: '/day-book', title: 'Day book' },
  { to: '/reports', title: 'Reports' },
  { to: '/settings', title: 'Settings' },
]
const ROW = 'w-full flex items-center justify-between px-3 h-12 text-left hover:bg-accent-50 -outline-offset-2'

export function MorePage() {
  const { user, logout } = useAuth()
  return (
    <div className="max-w-xl">
      <PageHead title="More" note={`Signed in as ${user?.fullName}`} />
      <ul className="sheet divide-y divide-zinc-200">
        {MORE.map((m) => (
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
