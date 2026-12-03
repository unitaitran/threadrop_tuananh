import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useCart } from '../lib/cart'
import { usd } from '../lib/format'
import type { Quote } from '../lib/types'
import { ErrorState, ProductImg, useToast } from '../components/ui'
import './bag-checkout.css'

export function useQuote(extra: { shippingMethod?: string; state?: string } = {}) {
  const { lines, discountCode } = useCart()
  return useQuery({
    queryKey: ['quote', lines, discountCode, extra.shippingMethod, extra.state],
    queryFn: () => api<Quote>('/api/cart/quote', { body: { lines, discountCode: discountCode || null, shippingMethod: extra.shippingMethod, state: extra.state } }),
    enabled: lines.length > 0,
    placeholderData: (p) => p,
  })
}

export default function Bag() {
  const { lines, count, add, setQty, remove, discountCode, setDiscountCode, loading, error, legacyLines, restoreLegacy, refresh } = useCart()
  const q = useQuote()
  const nav = useNavigate()
  const [code, setCode] = useState(discountCode)
  // Immediate loading feedback for explicit Retry; other refreshes retain the provider error.
  const [retrying, setRetrying] = useState(false)
  const retry = async () => {
    setRetrying(true)
    try { await refresh() } finally { setRetrying(false) }
  }
  const toast = useToast()
  const applying = useRef(false)
  useEffect(() => {
    if (!applying.current || q.isFetching) return
    applying.current = false
    if (q.isError) return
    if (q.data?.discountError) toast(q.data.discountError, 'warn')
    else if (q.data?.discountCode) toast(`${q.data.discountCode} applied to your bag`)
  }, [q.isFetching, q.isError, q.data, toast])
  const removeLine = (id: number) => { remove(id); toast('Item removed from your bag') }

  if (loading || (retrying && lines.length === 0)) return <main id="store-main" className="store-bag store-order-shell"><p>Loading your bag…</p></main>
  if (lines.length === 0) return (
    <main id="store-main" className="store-bag store-order-shell">
      <div className="store-order-heading"><h1 className="d2">Your bag</h1><p className="muted">A little room for your next favorite.</p></div>
      {error && <p role="alert">{error} <button className="link" onClick={() => void retry()}>Retry</button></p>}
      {legacyLines.length > 0 && <p>Your previous bag is saved. <button className="btn ghost" onClick={() => void restoreLegacy()}>Restore previous bag</button></p>}
      {!error && <section className="store-bag-empty"><div><p className="muted">Your bag is empty.</p><h2 className="d2">Find your world.</h2></div><div><p>Explore graphic collections for your aesthetic. Dark, grunge, Y2K, or a world of your own.</p><Link to="/shop" className="btn pri">Explore the collections</Link><p className="muted">Printed after you order. Never off the shelf.</p></div></section>}
    </main>
  )

  return (
    <main id="store-main" className="store-bag store-order-shell">
      <div className="store-order-heading"><div><h1 className="d2">Your bag</h1><p className="muted">{count} item{count === 1 ? '' : 's'}</p></div><Link className="store-order-text-link" to="/shop">Continue shopping</Link></div>
      {error && <p role="alert">{error} <button className="link" onClick={() => void retry()}>Retry</button></p>}
      {legacyLines.length > 0 && <p>Your previous bag is saved. <button className="btn ghost" onClick={() => void restoreLegacy()}>Add previous items</button></p>}
      {q.isError && <ErrorState error={q.error} retry={() => q.refetch()} />}
      {q.isPending && <div className="skel h-48 mt-8" />}
      {q.data && !q.isError && (
        <div className="store-bag-grid" aria-busy={q.isFetching}>
          <div>
            {q.data.lines.map((l) => {
              const styleVal = l.optionValues?.Style ?? l.optionValues?.style ?? l.ageGroup
              const sizeVal = l.optionValues?.Size ?? l.optionValues?.size ?? l.size
              const colorVal = l.optionValues?.Màu ?? l.optionValues?.Color ?? l.color
              return (
                <div key={l.variantId} className="store-bag-line">
                  <Link to={`/p/${l.slug}`} className="store-bag-line-thumb"><ProductImg src={l.image} type={l.blankKind} color={l.colorHex} alt={l.productName} className="r11" fit="contain" /></Link>
                  <div className="store-bag-line-info">
                    <Link to={`/p/${l.slug}`} className="store-bag-line-title">{l.productName}</Link>
                    <div className="muted store-bag-line-meta">Style: {styleVal} · Size: {sizeVal} · {colorVal}</div>
                    {!l.available && <div className="tag warn" style={{ marginTop: 8 }}>{l.problem}</div>}
                    <div className="row store-bag-controls" style={{ gap: 0 }}>
                      <button className="opt" disabled={q.isFetching} onClick={() => l.qty === 1 ? removeLine(l.variantId) : setQty(l.variantId, l.qty - 1)} aria-label={`Decrease quantity of ${l.productName}`}>−</button>
                      <span className="opt" style={{ minWidth: 44, height: 36, borderLeft: 0, borderRight: 0 }}>{l.qty}</span>
                      <button className="opt" disabled={q.isFetching || l.qty >= 20} onClick={() => void add(l.variantId, 1)} aria-label={`Increase quantity of ${l.productName}`}>+</button>
                      <button className="link muted" disabled={q.isFetching} style={{ marginLeft: 16 }} onClick={() => removeLine(l.variantId)}>Remove</button>
                    </div>
                  </div>
                  <span className="mono store-bag-line-price">{usd(l.lineTotal)}</span>
                </div>
              )
            })}
          </div>
          <aside className="sum store-order-summary" style={{ alignSelf: 'start' }}>
            <h2>Order summary</h2>
            <form className="row store-bag-discount" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (!code.trim() || q.isFetching) return; applying.current = true; const value = code.trim().toUpperCase(); if (value === discountCode) void q.refetch(); else setDiscountCode(value) }}>
              <input className="inp" placeholder="Discount code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Discount code" />
              <button className="btn ghost" disabled={!code.trim() || q.isFetching}>Apply</button>
            </form>
            {q.data.discountError && <div className="err-msg">{q.data.discountError}</div>}
            {q.data.discountCode && <div className="ox" style={{ fontSize: 13, marginTop: 6 }}>{q.data.discountCode} applied · <button className="link" onClick={() => { setDiscountCode(''); setCode('') }}>remove</button></div>}
            <hr style={{ margin: '20px 0 12px', borderColor: 'var(--color-line2)' }} />
            <div className="tot"><span className="muted">Subtotal</span><span className="mono">{usd(q.data.subtotal)}</span></div>
            {q.data.discount > 0 && <div className="tot"><span className="muted">Discount</span><span className="mono">−{usd(q.data.discount)}</span></div>}
            <div className="tot"><span className="muted">Shipping</span><span className="mono">{q.data.shipping === 0 ? 'Free' : usd(q.data.shipping)}</span></div>
            <div className="tot"><span className="muted">Tax</span><span className="faint" style={{ fontSize: 13 }}>at checkout</span></div>
            <div className="tot store-order-total"><span>Estimated total</span><strong>{usd(q.data.subtotal - q.data.discount + q.data.shipping)}</strong></div>
            <p className="muted store-order-caption" role="status">{q.isFetching ? 'Updating your bag…' : 'USD · final tax calculated at checkout.'}</p>
            <button className="btn pri block" style={{ height: 56, marginTop: 20 }} disabled={q.isFetching || !q.data.lines.length || q.data.lines.some((l) => !l.available)} onClick={() => nav('/checkout')}>Checkout</button>
            {q.data.lines.some((l) => !l.available) && <p className="err-msg" role="alert">Remove unavailable items to continue.</p>}
            <p className="faint" style={{ fontSize: 12, marginTop: 12, textAlign: 'center' }}>Arrives {q.data.arrives} · printed after you pay</p>
          </aside>
        </div>
      )}
    </main>
  )
}
