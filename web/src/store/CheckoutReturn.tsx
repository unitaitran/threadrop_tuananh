import { useEffect, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../lib/api'
import { useCart } from '../lib/cart'
import { useToast } from '../components/ui'
import { Footer, Logo, useSettings } from './Layout'

interface AttemptStatus {
  attemptKey: string
  status: 'pending' | 'paid' | 'failed' | 'expired'
  email: string
  amountCents: number
  failureReason?: string | null
  orders: { code: string; total: number; status: string; supplierId?: number | null }[]
}

export default function CheckoutReturn() {
  const [sp] = useSearchParams()
  const attemptKey = sp.get('attempt') ?? ''
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const { loading: cartLoading, refresh } = useCart()
  const { data: s } = useSettings()
  const redirected = useRef(false)

  useEffect(() => {
    document.title = 'Confirming payment — Threadrop'
  }, [])

  const q = useQuery({
    queryKey: ['stripe-attempt', attemptKey],
    queryFn: () => api<AttemptStatus>(`/api/payments/stripe/attempts/${encodeURIComponent(attemptKey)}`),
    enabled: !!attemptKey && !cartLoading,
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 1200 : false),
  })

  useEffect(() => {
    const data = q.data
    if (!data || data.status !== 'paid' || data.orders.length === 0 || redirected.current) return
    redirected.current = true
    void (async () => {
      await refresh()
      qc.invalidateQueries({ queryKey: ['products'] })
      const splitCodes = data.orders.length > 1 ? data.orders.map((o) => o.code) : []
      toast(
        splitCodes.length > 1
          ? `Placed ${splitCodes.length} orders: ${splitCodes.join(', ')}`
          : 'Order placed. You have 2 hours to request changes.',
      )
      const splitParam = splitCodes.length > 1 ? `&split=${encodeURIComponent(splitCodes.join(','))}` : ''
      nav(`/track?code=${encodeURIComponent(data.orders[0].code)}&email=${encodeURIComponent(data.email)}&placed=1${splitParam}`, { replace: true })
    })()
  }, [q.data, refresh, qc, toast, nav])

  return (
    <div className="storefront-root store-checkout min-h-screen flex flex-col">
      <header className="store-checkout-header" style={{ height: 72, borderBottom: '1px solid var(--color-line)' }}>
        <div className="store-order-header-inner h-full flex items-center justify-between">
          <Link to="/"><Logo s={s} size={30} /></Link>
          <span className="mono faint hidden min-[600px]:inline" style={{ fontSize: 12 }}>PAYMENT STATUS</span>
          <Link className="link" style={{ fontSize: 13 }} to="/bag">Back to bag</Link>
        </div>
      </header>
      <main className="store-order-shell page-appear store-page flex-1" style={{ maxWidth: 680 }}>
        {!attemptKey ? (
          <div className="fix" role="alert">
            <div>
              <b style={{ fontWeight: 600 }}>Missing checkout reference</b>
              <div className="muted" style={{ marginTop: 4 }}>Return to your bag or checkout to complete payment.</div>
              <div className="row" style={{ gap: 12, marginTop: 16 }}>
                <Link className="btn pri" to="/checkout">Return to checkout</Link>
                <Link className="btn ghost" to="/bag">View bag</Link>
              </div>
            </div>
          </div>
        ) : q.isError ? (
          <div className="fix" role="alert">
            <div>
              <b style={{ fontWeight: 600 }}>{q.error instanceof ApiError ? q.error.message : 'Unable to verify payment status'}</b>
              <div className="muted" style={{ marginTop: 4 }}>Your bag has not been cleared if payment did not go through.</div>
              <div className="row" style={{ gap: 12, marginTop: 16 }}>
                <button type="button" className="btn pri" onClick={() => void q.refetch()}>Check again</button>
                <Link className="btn ghost" to="/checkout">Return to checkout</Link>
              </div>
            </div>
          </div>
        ) : q.data?.status === 'failed' || q.data?.status === 'expired' ? (
          <div className="fix" role="alert">
            <div>
              <b style={{ fontWeight: 600 }}>Payment was not completed</b>
              <div className="muted" style={{ marginTop: 4 }}>{q.data.failureReason || 'Your card was declined or authentication was cancelled. Your bag has been saved.'}</div>
              <div className="row" style={{ gap: 12, marginTop: 16 }}>
                <Link className="btn pri" to="/checkout">Try another payment method</Link>
                <Link className="btn ghost" to="/bag">Edit bag</Link>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div className="lbl">Confirming your order</div>
            <h1 className="d2" style={{ marginTop: 12 }}>finalizing payment…</h1>
            <p className="muted" style={{ marginTop: 14 }}>
              Please wait a moment while we confirm your Stripe payment and create your order. Do not close this tab.
            </p>
            <div className="skel h-24 mt-8" />
          </div>
        )}
      </main>
      <Footer s={s} />
    </div>
  )
}

