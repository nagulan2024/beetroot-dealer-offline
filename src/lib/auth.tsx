import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { BusinessProfile, User } from './db'
import { api, getToken, setToken, setUnauthorizedHandler } from './api'
import { clearStore, refresh, setBusiness } from './store'

export type SessionUser = Pick<User, 'id' | 'username' | 'fullName' | 'role'>

interface AuthCtx {
  user: SessionUser | null
  loading: boolean
  needsSetup: boolean
  /** Why the app cannot be used right now, or empty. */
  serverDown: string
  login: (username: string, password: string, remember: boolean) => Promise<string | null>
  logout: () => void
  setupOwner: (p: { business: string; fullName: string; username: string; password: string }) => Promise<void>
  isOwner: boolean
  retry: () => void
}

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx)
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [needsSetup, setNeedsSetup] = useState(false)
  const [serverDown, setServerDown] = useState('')
  const [attempt, setAttempt] = useState(0)

  const signedOut = useCallback(() => {
    setToken(null)
    clearStore()
    // Always land on the dashboard after the next sign-in.
    if (location.hash && location.hash !== '#/') location.hash = '/'
    setUser(null)
  }, [])

  const logout = useCallback(() => {
    api('/logout', { body: {} }).catch(() => {})
    signedOut()
  }, [signedOut])

  useEffect(() => {
    setUnauthorizedHandler(signedOut)
  }, [signedOut])

  useEffect(() => {
    ;(async () => {
      setLoading(true)
      try {
        const s = await api<{ needsSetup: boolean; business: BusinessProfile | null }>('/status')
        setServerDown('')
        setNeedsSetup(s.needsSetup)
        if (s.business) setBusiness(s.business)
        if (getToken() && !s.needsSetup) {
          const me = await api<{ user: SessionUser }>('/me').catch(() => null)
          if (me) {
            setUser(me.user)
            refresh()
          }
        }
      } catch (e) {
        setServerDown((e as Error).message)
      }
      setLoading(false)
    })()
  }, [attempt])

  const login = useCallback(async (username: string, password: string, remember: boolean) => {
    try {
      const r = await api<{ token: string; user: SessionUser }>('/login', { body: { username, password, remember } })
      setToken(r.token, remember)
      setUser(r.user)
      refresh()
      return null
    } catch (e) {
      return (e as Error).message
    }
  }, [])

  const setupOwner = useCallback(async (p: { business: string; fullName: string; username: string; password: string }) => {
    const r = await api<{ token: string; user: SessionUser }>('/setup', { body: p })
    setToken(r.token, false)
    setNeedsSetup(false)
    setUser(r.user)
    refresh()
  }, [])

  return (
    <Ctx.Provider value={{ user, loading, needsSetup, serverDown, login, logout, setupOwner, isOwner: user?.role === 'owner', retry: () => setAttempt((a) => a + 1) }}>
      {children}
    </Ctx.Provider>
  )
}
