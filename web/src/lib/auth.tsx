import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, tokenStores, type AuthScope } from './api'
import type { User } from './types'

interface AuthCtx {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<User>
  register: (name: string, email: string, password: string) => Promise<User>
  logout: () => void
}

const Ctx = createContext<AuthCtx>(null!)

function belongsToScope(user: User, scope: AuthScope) {
  return scope === 'customer' ? user.role === 'Customer' : isStaff(user)
}

export function AuthProvider({ children, scope }: { children: ReactNode; scope: AuthScope }) {
  const tokenStore = tokenStores[scope]
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(!!tokenStore.get())

  useEffect(() => {
    const token = tokenStore.get()
    if (!token) return
    let active = true
    const clear = () => { if (active && tokenStore.get() === token) tokenStore.set(null) }
    api<User>('/api/auth/me', { auth: scope }).then((current) => {
      if (!active || tokenStore.get() !== token) return
      if (belongsToScope(current, scope)) setUser(current)
      else clear()
    }).catch(clear).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [scope, tokenStore])

  useEffect(() => {
    if (scope !== 'staff') return
    const out = () => setUser(null)
    window.addEventListener('tr:staff-logout', out)
    return () => window.removeEventListener('tr:staff-logout', out)
  }, [scope])

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ token: string; user: User }>('/api/auth/login', { body: { email, password } })
    if (belongsToScope(r.user, scope)) {
      tokenStore.set(r.token)
      setUser(r.user)
    }
    return r.user
  }, [scope, tokenStore])
  const register = useCallback(async (name: string, email: string, password: string) => {
    const r = await api<{ token: string; user: User }>('/api/auth/register', { body: { name, email, password } })
    if (belongsToScope(r.user, scope)) {
      tokenStore.set(r.token)
      setUser(r.user)
    }
    return r.user
  }, [scope, tokenStore])
  const logout = useCallback(() => { tokenStore.set(null); setUser(null) }, [tokenStore])

  return <Ctx.Provider value={{ user, loading, login, register, logout }}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
export const isStaff = (u: User | null) => !!u && u.role !== 'Customer'
