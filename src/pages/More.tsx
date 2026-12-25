import { Link } from 'react-router-dom'
import { BarChart3, BookOpen, ChevronRight, LogOut, Package, ReceiptIndianRupee, Settings } from 'lucide-react'
import { useAuth } from '../lib/auth'

const ITEMS = [
  { to: '/expenses', icon: ReceiptIndianRupee, title: 'Expenses', text: 'Lorry, labour, bags and market fees' },
  { to: '/stock', icon: Package, title: 'Stock', text: 'Beetroot in hand and spoiled beetroot' },
  { to: '/day-book', icon: BookOpen, title: 'Day book', text: 'Everything from any one day' },
  { to: '/reports', icon: BarChart3, title: 'Reports', text: 'Month totals, pending money, profit' },
  { to: '/settings', icon: Settings, title: 'Settings', text: 'Business name, password, phones, backup' },
]
const ROW = 'w-full flex items-center gap-4 px-4 py-4 text-left hover:bg-beet-50/60 -outline-offset-2'

export function MorePage() {
  const { user, logout } = useAuth()
  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-3xl font-bold text-zinc-900 mb-4">More</h1>
      <ul className="sheet divide-y divide-zinc-200">
        {ITEMS.map(({ to, icon: Icon, title, text }) => (
          <li key={to}>
            <Link to={to} className={ROW}>
              <Icon size={26} className="text-beet-700 shrink-0" />
              <span className="flex-1">
                <span className="block text-lg font-semibold text-zinc-900 leading-tight">{title}</span>
                <span className="text-zinc-600">{text}</span>
              </span>
              <ChevronRight size={20} className="text-zinc-400" />
            </Link>
          </li>
        ))}
        <li>
          <button className={ROW} onClick={logout}>
            <LogOut size={26} className="text-beet-700 shrink-0" />
            <span>
              <span className="block text-lg font-semibold text-zinc-900 leading-tight">Sign out</span>
              <span className="text-zinc-600">You are {user?.fullName}</span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  )
}
