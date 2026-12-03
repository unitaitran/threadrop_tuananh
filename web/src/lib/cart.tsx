import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, cartTokenStore } from './api'
import { useAuth } from './auth'

export interface CartLine { variantId: number; qty: number }
interface CartView { version: number; lines: CartLine[] }
interface CartCtx {
  lines: CartLine[]
  count: number
  version: number
  discountCode: string
  loading: boolean
  error: string | null
  legacyLines: CartLine[]
  restoreLegacy: () => Promise<void>
  add: (variantId: number, qty?: number, meta?: { sku?: string; slug?: string; price?: number }) => Promise<boolean>
  setQty: (variantId: number, qty: number) => Promise<void>
  remove: (variantId: number) => Promise<void>
  clear: () => Promise<void>
  refresh: () => Promise<void>
  setDiscountCode: (c: string) => void
  justAdded: number
}

const Ctx = createContext<CartCtx>(null!)
function readDiscount(scope: string) {
  try { return localStorage.getItem(`tr_discount:${scope}`) ?? '' } catch { return '' }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth()
  const scope = user ? `user:${user.id}` : 'guest'
  const key = `tr_server_cart:${scope}`
  const [view, setView] = useState<CartView>({ version: 0, lines: [] })
  const viewRef = useRef(view)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [discount, setDiscount] = useState(() => ({ scope, code: readDiscount(scope) }))
  const discountCode = discount.scope === scope ? discount.code : readDiscount(scope)
  const setDiscountCode = useCallback((code: string) => {
    setDiscount({ scope, code })
    try { localStorage.setItem(`tr_discount:${scope}`, code) } catch { /* ignore */ }
  }, [scope])
  const [justAdded, setJustAdded] = useState(0)
  const [legacyLines, setLegacyLines] = useState<CartLine[]>(() => {
    try {
      const lines = (JSON.parse(localStorage.getItem('tr_cart') ?? '{}') as { lines?: CartLine[] }).lines
      return Array.isArray(lines) ? lines : []
    }
    catch { return [] }
  })
  const ready = useRef<Promise<void> | null>(null)
  const connection = useRef<{ cancelled: boolean; creating: Promise<void> | null; key: string } | null>(null)
  const apply = useCallback((next: CartView) => { viewRef.current = next; setView(next) }, [])

  useEffect(() => {
    if (authLoading) return
    const session = { cancelled: false, creating: null as Promise<void> | null, key }
    connection.current = session
    setLoading(true); setError(null); apply({ version: 0, lines: [] })
    const connect = async () => {
      try {
        let saved: string | null = null
        try { saved = localStorage.getItem(key) } catch { /* use in-memory session */ }
        cartTokenStore.set(saved)
        if (!saved) return
        try {
          const current = await api<CartView>('/api/cart')
          if (!session.cancelled) apply(current)
        } catch (e) {
          if (!(e instanceof ApiError) || e.status !== 404 || session.cancelled) throw e
          // Expired capability: browsing must not create a replacement session.
          try { localStorage.removeItem(key) } catch { /* in-memory only */ }
          cartTokenStore.set(null)
        }
      } catch (e) {
        if (!session.cancelled) setError(e instanceof ApiError && e.status === 429 ? e.text : 'Your bag could not be loaded. Please try again.')
      } finally { if (!session.cancelled) setLoading(false) }
    }
    const pending = connect()
    ready.current = pending
    return () => { session.cancelled = true; cartTokenStore.set(null) }
  }, [key, scope, authLoading, apply])

  const ensureSession = useCallback(async () => {
    const session = connection.current
    await ready.current
    if (!session || session.cancelled) throw new Error('Bag session changed. Please try again.')
    if (cartTokenStore.get()) return
    if (!session.creating) {
      session.creating = (async () => {
        const created = await api<{ token: string }>('/api/cart/session', { body: {} })
        if (session.cancelled) throw new Error('Bag session changed. Please try again.')
        try { localStorage.setItem(session.key, created.token) } catch { /* in-memory only */ }
        cartTokenStore.set(created.token)
      })().finally(() => { session.creating = null })
    }
    await session.creating
  }, [])

  const run = useCallback(async (action: () => Promise<CartView>, create = false): Promise<boolean> => {
    const session = connection.current
    try {
      await ready.current
      if (!session || session.cancelled) return false
      if (create) await ensureSession()
      if (!cartTokenStore.get()) return true
      // Keep the last error until success: focus refreshes and route remounts
      // must not present an unconfirmed empty view while the request is pending.
      const next = await action()
      if (session.cancelled) return false
      apply(next)
      setError(null)
      return true
    } catch (e) {
      if (session?.cancelled) return false
      setError(e instanceof ApiError ? e.text : e instanceof Error ? e.message : 'Bag update failed')
      if (cartTokenStore.get()) {
        try { const current = await api<CartView>('/api/cart'); if (!session?.cancelled) apply(current) } catch { /* retain last view */ }
      }
      return false
    }
  }, [apply, ensureSession])

  const add = useCallback(async (variantId: number, qty = 1, meta?: { sku?: string; slug?: string; price?: number }) => {
    return run(async () => {
      const prepared = await api<{ nonce: string }>('/api/cart/prepare', { body: { variantId, quantity: qty, version: viewRef.current.version } })
      const result = await api<{ cart: CartView }>('/api/cart/confirm', { body: { nonce: prepared.nonce, idempotencyKey: crypto.randomUUID() } })
      setJustAdded(Date.now())
      api('/api/events', { body: { type: 'add_to_cart', sku: meta?.sku, productSlug: meta?.slug, value: meta?.price } }).catch(() => {})
      return result.cart
    }, true)
  }, [run])
  const setQty = useCallback(async (variantId: number, qty: number) => {
    await run(() => api<CartView>('/api/cart/quantity', {
      method: 'PUT', body: { variantId, quantity: qty, version: viewRef.current.version },
    }))
  }, [run])
  const remove = useCallback((variantId: number) => setQty(variantId, 0), [setQty])
  const clear = useCallback(async () => { await run(async () => { await api('/api/cart', { method: 'DELETE' }); return { version: viewRef.current.version + 1, lines: [] } }) }, [run])
  const refresh = useCallback(async () => { await run(() => api<CartView>('/api/cart')) }, [run])
  useEffect(() => {
    const sync = () => { if (!authLoading && document.visibilityState === 'visible') void refresh() }
    window.addEventListener('focus', sync)
    return () => window.removeEventListener('focus', sync)
  }, [authLoading, refresh])
  const restoreLegacy = useCallback(async () => {
    if (!legacyLines.length) return
    const restored = await run(async () => {
      return api<CartView>('/api/cart/restore', {
        body: { lines: legacyLines, version: viewRef.current.version },
      })
    }, true)
    if (restored) {
      try { localStorage.removeItem('tr_cart') } catch { /* server cart was restored */ }
      setLegacyLines([])
    }
  }, [legacyLines, run])
  const count = view.lines.reduce((sum, line) => sum + line.qty, 0)
  return <Ctx.Provider value={{ lines: view.lines, count, version: view.version, discountCode, loading, error, legacyLines, restoreLegacy, add, setQty, remove, clear, refresh, setDiscountCode, justAdded }}>{children}</Ctx.Provider>
}

export const useCart = () => useContext(Ctx)
