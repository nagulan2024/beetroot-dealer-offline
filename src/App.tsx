import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AuthProvider, useAuth } from './lib/auth'
import { Loading, UiProvider } from './components/ui'
import { Layout } from './components/Layout'
import { LoginPage, SetupPage } from './pages/Login'
import { Home } from './pages/Home'
import { MorePage } from './pages/More'
import { DayBook } from './pages/DayBook'
import { TradesPage } from './pages/Trades'
import { ExpensesPage } from './pages/Expenses'
import { BusinessPage } from './pages/Business'
import { BankPage } from './pages/Bank'
import { CapitalPage } from './pages/Capital'
import { StockPage } from './pages/Stock'
import { PeoplePage } from './pages/People'
import { ReportsPage } from './pages/Reports'
import { SettingsPage } from './pages/Settings'

function Gate({ children }: { children: ReactNode }) {
  const { user, loading, needsSetup, serverDown, retry } = useAuth()
  if (loading) return <Loading />
  if (serverDown)
    return (
      <div className="min-h-dvh grid place-items-center p-6">
        <div className="max-w-md">
          <h1 className="text-2xl font-bold text-zinc-900">Cannot open the app</h1>
          <p className="mt-2 text-lg text-zinc-700">{serverDown}</p>
          <button className="btn btn-main mt-5" onClick={retry}>
            Try again
          </button>
        </div>
      </div>
    )
  if (needsSetup) return <SetupPage />
  if (!user) return <LoginPage />
  return <>{children}</>
}

export default function App() {
  return (
    <UiProvider>
      <AuthProvider>
        <Gate>
          <HashRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<Home />} />
                <Route path="more" element={<MorePage />} />
                <Route path="day-book" element={<DayBook />} />
                <Route path="buying" element={<TradesPage key="b" kind="purchases" />} />
                <Route path="selling" element={<TradesPage key="s" kind="sales" />} />
                <Route path="expenses" element={<ExpensesPage />} />
                <Route path="business/:tab?" element={<BusinessPage />} />
                <Route path="bank" element={<BankPage />} />
                <Route path="capital" element={<CapitalPage />} />
                <Route path="stock" element={<StockPage />} />
                <Route path="people/:tab?/:id?" element={<PeoplePage />} />
                <Route path="reports/:id?" element={<ReportsPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </HashRouter>
        </Gate>
      </AuthProvider>
    </UiProvider>
  )
}
