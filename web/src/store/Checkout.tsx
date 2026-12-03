import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js'
import { loadStripe } from '@stripe/stripe-js'
import { api, ApiError } from '../lib/api'
import { useCart } from '../lib/cart'
import { useAuth } from '../lib/auth'
import { usd } from '../lib/format'
import type { Quote } from '../lib/types'
import { ErrorState, FieldError, ProductImg, errCls, useToast } from '../components/ui'
import { Accordion, Reveal } from './experience'
import './storefront.css'
import './aesthetic.css'
import './home/home.css'
import './bag-checkout.css'
import { useQuote } from './Bag'
import { Footer, Logo, useSettings } from './Layout'


interface AddrRes {
  valid: boolean
  errors: Record<string, string>
  normalized: { address1: string; city: string; state: string; zip: string }
  changed: boolean
  source: string
}

interface CheckoutFieldsState {
  email: string
  firstName: string
  lastName: string
  address1: string
  city: string
  state: string
  zip: string
  note: string
}

function AmountSync({ amountCents }: { amountCents: number }) {
  const elements = useElements()
  useEffect(() => {
    if (elements && amountCents >= 50) {
      elements.update({ amount: amountCents })
    }
  }, [elements, amountCents])
  return null
}

export default function Checkout() {
  const { lines, version: cartVersion, discountCode, refresh, loading: cartLoading, error: cartError } = useCart()
  const { user } = useAuth()
  const { data: s } = useSettings()
  const [f, setF] = useState<CheckoutFieldsState>({
    email: '',
    firstName: '',
    lastName: '',
    address1: '',
    city: '',
    state: '',
    zip: '',
    note: '',
  })
  const [method, setMethod] = useState('Standard')
  const q = useQuote({ shippingMethod: method, state: f.state.length === 2 ? f.state.toUpperCase() : undefined })

  useEffect(() => {
    document.title = 'Secure checkout — Threadrop'
  }, [])
  useEffect(() => {
    if (user && user.role === 'Customer') {
      setF((x) => ({
        ...x,
        email: x.email || user.email,
        firstName: x.firstName || user.name.split(' ')[0],
        lastName: x.lastName || user.name.split(' ').slice(1).join(' '),
      }))
    }
  }, [user])

  const publishableKey = (s?.stripePublishableKey || (import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string | undefined) || '').trim()
  const stripePromise = useMemo(() => (publishableKey ? loadStripe(publishableKey) : null), [publishableKey])

  const header = (
    <header className="store-checkout-header">
      <div className="store-order-header-inner h-full flex items-center justify-between">
        <Link to="/"><Logo s={s} size={36} /></Link>
        <span className="store-checkout-badge hidden min-[600px]:inline-flex">Secure checkout</span>
        <Link className="store-order-text-link" to="/bag">Back to bag</Link>
      </div>
    </header>
  )

  if (cartLoading) {
    return (
      <div className="storefront-root store-checkout min-h-screen flex flex-col">
        {header}
        <main className="store-order-shell page-appear flex-1"><p>Loading your bag…</p></main>
        <Footer s={s} />
      </div>
    )
  }
  if (cartError) {
    return (
      <div className="storefront-root store-checkout min-h-screen flex flex-col">
        {header}
        <main className="store-order-shell page-appear flex-1">
          <p role="alert">{cartError}</p>
          <button className="btn ghost" onClick={() => void refresh()}>Retry</button>
          <Link to="/bag">Return to your bag</Link>
        </main>
        <Footer s={s} />
      </div>
    )
  }
  if (lines.length === 0) {
    return (
      <div className="storefront-root store-checkout min-h-screen flex flex-col">
        {header}
        <main className="store-order-shell page-appear flex-1">
          <div className="store-order-heading"><h1 className="d2">Checkout</h1></div>
          <Reveal>
            <section className="store-bag-empty">
              <div><p className="muted">Your bag is empty.</p><h2 className="d2">Find your next fit.</h2></div>
              <div>
                <p>Add something you love before checking out. Your next favorite is waiting in the shop.</p>
                <Link className="btn pri" to="/shop">Explore the shop</Link>
              </div>
            </section>
          </Reveal>
        </main>
        <Footer s={s} />
      </div>
    )
  }

  const totalCents = Math.max(50, Math.round((q.data?.total ?? 50) * 100))

  const body = stripePromise ? (
    <Elements
      stripe={stripePromise}
      options={{
        mode: 'payment',
        amount: totalCents,
        currency: 'usd',
        appearance: {
          theme: 'night',
          variables: {
            fontFamily: '"DM Sans", Inter, system-ui, sans-serif',
            fontSizeBase: '16px',
            fontLineHeight: '1.5',
            colorPrimary: '#d6ff3f',
            colorBackground: '#141513',
            colorText: '#f4f3ed',
            colorTextSecondary: '#b6b5ae',
            colorTextPlaceholder: '#8e8e87',
            colorIcon: '#b6b5ae',
            colorDanger: '#f59e0b',
            borderRadius: '6px',
            spacingUnit: '4px',
            spacingGridRow: '14px',
            spacingGridColumn: '12px',
          },
          rules: {
            '.Label': {
              fontSize: '12.5px',
              fontWeight: '700',
              lineHeight: '1.4',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#b6b5ae',
              marginBottom: '6px',
            },
            '.Input': {
              height: '50px',
              padding: '0 12px',
              fontSize: '16px',
              color: '#f4f3ed',
              backgroundColor: '#141513',
              border: '1px solid #494b43',
              borderRadius: '6px',
              boxShadow: 'none',
              transition: 'border-color 150ms ease-out',
            },
            '.Input:focus': {
              borderColor: '#d6ff3f',
              boxShadow: 'none',
              outline: '2px solid #d6ff3f',
              outlineOffset: '1px',
            },
            '.Input--invalid': {
              borderColor: '#f59e0b',
              backgroundColor: 'rgba(245, 158, 11, 0.14)',
              boxShadow: 'none',
            },
            '.Error': {
              color: '#f59e0b',
              fontSize: '13px',
              marginTop: '4px',
            },
            '.Tab': {
              backgroundColor: '#141513',
              color: '#b6b5ae',
              border: '1px solid #494b43',
              borderRadius: '8px',
              boxShadow: 'none',
            },
            '.Tab:hover': {
              color: '#f4f3ed',
              borderColor: '#d6ff3f',
            },
            '.Tab--selected': {
              backgroundColor: 'rgba(214, 255, 63, 0.1)',
              color: '#f4f3ed',
              borderColor: '#d6ff3f',
              boxShadow: 'none',
            },
            '.TabIcon--selected': {
              fill: '#d6ff3f',
            },
            '.Block': {
              backgroundColor: '#141513',
              border: '1px solid #2e2f2b',
              borderRadius: '8px',
              boxShadow: 'none',
            },
          },
        },
      }}
    >
      <AmountSync amountCents={totalCents} />
      <CheckoutInner
        f={f}
        setF={setF}
        method={method}
        setMethod={setMethod}
        q={q}
        lines={lines}
        cartVersion={cartVersion}
        discountCode={discountCode}
        editWindowMinutes={s?.editWindowMinutes ?? 120}
        stripeConfigured
      />
    </Elements>
  ) : (
    <CheckoutInner
      f={f}
      setF={setF}
      method={method}
      setMethod={setMethod}
      q={q}
      lines={lines}
      cartVersion={cartVersion}
      discountCode={discountCode}
      editWindowMinutes={s?.editWindowMinutes ?? 120}
      stripeConfigured={false}
    />
  )

  return (
    <>
      <div className="storefront-root store-checkout min-h-screen flex flex-col">
        {header}
        <main className="store-order-shell page-appear store-page flex-1">
          <div className="store-order-heading">
            <div>
              <h1 className="d2">Checkout</h1>
              <p className="muted">Your aesthetic. Made for you, after you order.</p>
            </div>
            <span className="muted">USD · United States</span>
          </div>
          {body}
        </main>
        <Footer s={s} />
      </div>
    </>
  )
}

interface InnerProps {
  f: CheckoutFieldsState
  setF: React.Dispatch<React.SetStateAction<CheckoutFieldsState>>
  method: string
  setMethod: (m: string) => void
  q: { data?: Quote; isFetching: boolean; isError: boolean; error: unknown; refetch: () => Promise<unknown> }
  lines: { variantId: number; qty: number }[]
  cartVersion: number
  discountCode: string
  editWindowMinutes: number
  stripeConfigured: boolean
}

function CheckoutInner({ f, setF, method, setMethod, q, lines, cartVersion, discountCode, editWindowMinutes, stripeConfigured }: InnerProps) {
  const nav = useNavigate()
  const toast = useToast()
  const [addr, setAddr] = useState<AddrRes | null>(null)
  const [kept, setKept] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [stripeReady, setStripeReady] = useState(false)
  const [errorSeq, setErrorSeq] = useState(0)
  const addressVersion = useRef(0)
  const formRef = useRef<HTMLFormElement>(null)

  const set = (k: keyof CheckoutFieldsState) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF((x) => ({ ...x, [k]: k === 'state' ? e.target.value.toUpperCase() : e.target.value }))
    setErr((current: unknown) => {
      if (!(current instanceof ApiError) || !current.field(k)) return current
      const errors = Object.fromEntries(Object.entries(current.errors).filter(([name]) => name.toLowerCase() !== k.toLowerCase()))
      return Object.keys(errors).length ? new ApiError(current.status, current.message, current.detail, errors) : null
    })
    if (['address1', 'city', 'state', 'zip'].includes(k)) {
      addressVersion.current++
      setAddr(null)
      setKept(false)
    }
  }

  useEffect(() => {
    if (!err || errorSeq === 0) return
    formRef.current?.querySelector<HTMLInputElement>('.inp.err')?.focus({ preventScroll: true })
    formRef.current?.querySelector<HTMLElement>('[data-checkout-error]')?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }, [err, errorSeq])

  async function validateAddress() {
    if (!f.address1 || !f.city || !f.state || !f.zip) return null
    const version = addressVersion.current
    const r = await api<AddrRes>('/api/address/validate', { body: { address1: f.address1, city: f.city, state: f.state, zip: f.zip } })
    if (version === addressVersion.current) setAddr(r)
    return r
  }

  function applySuggestion() {
    if (!addr) return
    addressVersion.current++
    setF((x) => ({ ...x, ...addr.normalized }))
    setAddr({ ...addr, changed: false })
    toast('Suggested address applied')
  }

  const d = q.data
  const items = lines.reduce((a, l) => a + l.qty, 0)
  const general = err instanceof Error && (!(err instanceof ApiError) || Object.keys(err.errors).length === 0) ? err : null

  return (
    <StripeSubmitShell
      stripeConfigured={stripeConfigured}
      formRef={formRef}
      f={f}
      addr={addr}
      kept={kept}
      method={method}
      discountCode={discountCode}
      cartVersion={cartVersion}
      q={q}
      busy={busy}
      setBusy={setBusy}
      onFocusError={() => setErrorSeq((n) => n + 1)}
      setErr={setErr}
      validateAddress={validateAddress}
      onNavigateReturn={(attemptKey) => nav(`/checkout/return?attempt=${encodeURIComponent(attemptKey)}`)}
    >
      <div>
        {general && (
          <div className="fix" data-checkout-error role="alert">
            <div>
              <b style={{ fontWeight: 600 }}>{general.message}</b>
              {general instanceof ApiError
                ? (general.detail && general.detail !== general.message ? <div className="muted">{general.detail}</div> : null)
                : <div className="muted">Please try again. Your bag has been saved.</div>}
            </div>
          </div>
        )}
        {err instanceof ApiError && !general && (
          <div className="fix" data-checkout-error role="alert">
            <div>Please fix the highlighted fields before placing your order.</div>
          </div>
        )}
        <fieldset disabled={busy} className="store-checkout-fields">
          <div className="sec">
            <div className="between"><span className="lbl">1 · Contact</span></div>
            <label className="field">
              <span className="lbl" id="checkout-email-label">Email</span>
              <input className={`inp${errCls(err, 'email')}`} id="checkout-email" name="email" aria-labelledby="checkout-email-label" aria-invalid={!!errCls(err, 'email')} aria-describedby={errCls(err, 'email') ? 'checkout-email-error' : undefined} type="email" autoComplete="email" value={f.email} onChange={set('email')} required />
            </label>
            <span id="checkout-email-error"><FieldError error={err} name="email" /></span>
          </div>

          <div className="sec">
            <div className="between"><span className="lbl">2 · Shipping address</span></div>
            <div className="grid grid-cols-2 gap-3">
              <label className="field">
                <span className="lbl" id="checkout-firstName-label">First name</span>
                <input className={`inp${errCls(err, 'firstName')}`} id="checkout-firstName" name="firstName" aria-labelledby="checkout-firstName-label" aria-invalid={!!errCls(err, 'firstName')} aria-describedby={errCls(err, 'firstName') ? 'checkout-firstName-error' : undefined} autoComplete="given-name" value={f.firstName} onChange={set('firstName')} />
                <span id="checkout-firstName-error"><FieldError error={err} name="firstName" /></span>
              </label>
              <label className="field">
                <span className="lbl" id="checkout-lastName-label">Last name</span>
                <input className={`inp${errCls(err, 'lastName')}`} id="checkout-lastName" name="lastName" aria-labelledby="checkout-lastName-label" aria-invalid={!!errCls(err, 'lastName')} aria-describedby={errCls(err, 'lastName') ? 'checkout-lastName-error' : undefined} autoComplete="family-name" value={f.lastName} onChange={set('lastName')} />
                <span id="checkout-lastName-error"><FieldError error={err} name="lastName" /></span>
              </label>
            </div>
            <label className="field" style={{ marginTop: 12 }}>
              <span className="lbl" id="checkout-address1-label">Address</span>
              <input className={`inp${errCls(err, 'address1')}`} id="checkout-address1" name="address1" aria-labelledby="checkout-address1-label" aria-invalid={!!errCls(err, 'address1')} aria-describedby={errCls(err, 'address1') ? 'checkout-address1-error' : undefined} autoComplete="address-line1" value={f.address1} onChange={set('address1')} onBlur={() => validateAddress().catch(() => {})} />
              <span id="checkout-address1-error"><FieldError error={err} name="address1" /></span>
            </label>
            <div className="grid gap-3 store-city-grid" style={{ gridTemplateColumns: '2fr 1fr 1fr', marginTop: 12 }}>
              <label className="field">
                <span className="lbl" id="checkout-city-label">City</span>
                <input className={`inp${errCls(err, 'city')}`} id="checkout-city" name="city" aria-labelledby="checkout-city-label" aria-invalid={!!errCls(err, 'city')} aria-describedby={errCls(err, 'city') ? 'checkout-city-error' : undefined} autoComplete="address-level2" value={f.city} onChange={set('city')} />
                <span id="checkout-city-error"><FieldError error={err} name="city" /></span>
              </label>
              <label className="field">
                <span className="lbl" id="checkout-state-label">State</span>
                <input className={`inp${errCls(err, 'state')}`} id="checkout-state" name="state" aria-labelledby="checkout-state-label" aria-invalid={!!errCls(err, 'state')} aria-describedby={errCls(err, 'state') ? 'checkout-state-error' : undefined} autoComplete="address-level1" maxLength={2} value={f.state} onChange={set('state')} />
                <span id="checkout-state-error"><FieldError error={err} name="state" /></span>
              </label>
              <label className="field">
                <span className="lbl" id="checkout-zip-label">ZIP</span>
                <input className={`inp${errCls(err, 'zip')}`} id="checkout-zip" name="zip" aria-labelledby="checkout-zip-label" aria-invalid={!!errCls(err, 'zip')} aria-describedby={errCls(err, 'zip') ? 'checkout-zip-error' : undefined} autoComplete="postal-code" inputMode="numeric" value={f.zip} onChange={set('zip')} onBlur={() => validateAddress().catch(() => {})} />
                <span id="checkout-zip-error"><FieldError error={err} name="zip" /></span>
              </label>
            </div>
            {addr && !addr.valid && (
              <div className="fix">
                <div>
                  <div style={{ fontWeight: 500 }}>We can’t verify this address yet</div>
                  <div className="muted" style={{ marginTop: 4 }}>{Object.values(addr.errors).join(' · ')}</div>
                </div>
              </div>
            )}
            {addr?.valid && addr.changed && !kept && (
              <div className="fix" data-address-suggestion role="status">
                <div>
                  <div style={{ fontWeight: 500 }}>Did you mean this address?</div>
                  <div className="muted" style={{ marginTop: 4 }}>{addr.normalized.address1}, {addr.normalized.city} {addr.normalized.state} <b className="mono" style={{ color: 'var(--color-ink)' }}>{addr.normalized.zip}</b></div>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn pri sm" style={{ height: 40 }} onClick={applySuggestion}>Use this</button>
                  <button type="button" className="btn ghost sm" style={{ height: 40 }} onClick={() => { setKept(true); toast('Your original address will be used') }}>Keep mine</button>
                </div>
              </div>
            )}
          </div>

          <div className="sec">
            <div className="between"><span className="lbl">3 · Delivery</span></div>
            {!d && <p className="muted">Loading delivery options…</p>}
            {(d?.shippingOptions ?? []).map((o) => (
              <button type="button" key={o.method} className={`ship ${method === o.method ? 'on' : ''}`} onClick={() => setMethod(o.method)} aria-pressed={method === o.method}>
                <span>{o.method}{o.arrives && <> · arrives <b style={{ fontWeight: 500 }}>{o.arrives}</b></>}</span>
                <span className="mono">{o.fee === 0 ? 'Free' : usd(o.fee)}</span>
              </button>
            ))}
          </div>

          <div className="sec">
            <div className="between">
              <span className="lbl">4 · Payment</span>
              <span className="faint" style={{ fontSize: 12 }}>Secured by Stripe</span>
            </div>
            {stripeConfigured ? (
              <div className="store-stripe-wrap">
                <PaymentElement
                  options={{
                    layout: 'tabs',
                    fields: {
                      billingDetails: {
                        name: 'never',
                        email: 'never',
                        address: 'never',
                      },
                    },
                  }}
                  onReady={() => setStripeReady(true)}
                />
                {!stripeReady && <div className="skel h-32 mt-2" />}
              </div>
            ) : (
              <div className="fix" role="alert">
                <div>
                  <b style={{ fontWeight: 600 }}>Stripe payment is not configured</b>
                  <div className="muted" style={{ marginTop: 4 }}>
                    Set <code>Stripe__PublishableKey</code> and <code>Stripe__SecretKey</code> in your server environment to enable card payments.
                  </div>
                </div>
              </div>
            )}
            <Accordion title="Add an order note (optional)">
              <label className="field">
                <span className="lbl">Order note</span>
                <input className="inp" maxLength={500} value={f.note} onChange={set('note')} />
              </label>
            </Accordion>
          </div>
        </fieldset>
      </div>

      <aside>
        <div className="sum store-order-summary">
          <div className="between"><span className="lbl">Order · {items} item{items > 1 ? 's' : ''}</span><Link className="link" style={{ fontSize: 13 }} to="/bag">Edit</Link></div>
          {q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !d ? <div className="skel h-40 mt-6" /> : <>
            <div style={{ marginTop: 22 }}>
              {d.lines.map((l) => (
                <div className="line" key={l.variantId}>
                  <ProductImg src={l.image} type={l.blankKind} color={l.colorHex} alt={l.productName} />
                  <div>
                    {l.productName}{l.qty > 1 && <span className="muted"> ×{l.qty}</span>}
                    <div className="mono muted" style={{ fontSize: 12, marginTop: 2 }}>{l.blankKind} · {l.color} · {l.size}</div>
                    {!l.available && <div className="warn" style={{ fontSize: 12 }}>{l.problem}</div>}
                  </div>
                  <span className="mono">{usd(l.lineTotal)}</span>
                </div>
              ))}
            </div>
            <hr style={{ margin: '24px 0 16px', borderColor: 'var(--color-line2)' }} />
            <div className="tot"><span className="muted">Subtotal</span><span className="mono">{usd(d.subtotal)}</span></div>
            {d.discount > 0 && <div className="tot"><span className="muted">Discount · {d.discountCode}</span><span className="mono">−{usd(d.discount)}</span></div>}
            <div className="tot"><span className="muted">Shipping</span><span className="mono">{d.shipping === 0 ? 'Free' : usd(d.shipping)}</span></div>
            <div className="tot"><span className="muted">Tax{f.state.length === 2 ? ` · ${f.state.toUpperCase()}` : ''}</span><span className="mono">{usd(d.tax)}</span></div>
            <hr style={{ margin: '16px 0', borderColor: 'var(--color-line2)' }} />
            <div className="tot store-order-total"><span>Total</span><strong>{usd(d.total)}</strong></div>
            <p className="muted store-order-caption" role="status">{q.isFetching ? 'Updating your total…' : 'USD · shipping and tax included.'}</p>
            <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>Arrives {d.arrives} · printed after you pay</p>
            <button
              className="btn pri block"
              style={{ height: 56, marginTop: 24 }}
              disabled={!stripeConfigured || !stripeReady || busy || q.isFetching || !d.lines.length || d.lines.some((l) => !l.available) || (addr?.changed === true && !kept)}
            >
              {busy ? 'Processing payment…' : q.isFetching ? 'Updating total…' : `Pay ${usd(d.total)}`}
            </button>
            {d.lines.some((l) => !l.available) && <p className="err-msg" role="alert">An item is unavailable. <Link className="link" to="/bag">Edit your bag</Link> to continue.</p>}
            {addr?.changed && !kept && <p className="warn" style={{ fontSize: 12, marginTop: 8, textAlign: 'center' }}>Confirm the suggested address first.</p>}
            <p className="faint" style={{ fontSize: 12, marginTop: 12, textAlign: 'center' }}>Change size, color or address free for {Math.round(editWindowMinutes / 60)} hours.</p>
          </>}
        </div>
      </aside>
    </StripeSubmitShell>
  )
}

interface ShellProps {
  stripeConfigured: boolean
  formRef: React.RefObject<HTMLFormElement | null>
  f: CheckoutFieldsState
  addr: AddrRes | null
  kept: boolean
  method: string
  discountCode: string
  cartVersion: number
  q: { data?: Quote; isFetching: boolean; isError: boolean }
  busy: boolean
  setBusy: (b: boolean) => void
  onFocusError: () => void
  setErr: (e: unknown) => void
  validateAddress: () => Promise<AddrRes | null>
  onNavigateReturn: (attemptKey: string) => void
  children: React.ReactNode
}

function StripeSubmitShell({ stripeConfigured, formRef, children, ...rest }: ShellProps) {
  if (!stripeConfigured) {
    return (
      <form ref={formRef} className="store-checkout-grid" onSubmit={(e) => e.preventDefault()} noValidate>
        {children}
      </form>
    )
  }
  return <StripeEnabledForm stripeConfigured={stripeConfigured} formRef={formRef} {...rest}>{children}</StripeEnabledForm>
}

function StripeEnabledForm({
  formRef, f, addr, kept, method, discountCode, cartVersion, q, busy, setBusy,
  onFocusError, setErr, validateAddress, onNavigateReturn, children,
}: ShellProps) {
  const stripe = useStripe()
  const elements = useElements()
  const toast = useToast()
  const submitting = useRef(false)

  async function pay(e: React.FormEvent) {
    e.preventDefault()
    if (submitting.current || !stripe || !elements || q.isFetching || q.isError || !q.data?.lines.length || q.data.lines.some((l) => !l.available)) return
    onFocusError()
    setErr(null)

    const errors: Record<string, string[]> = {}
    for (const [name, label] of Object.entries({ email: 'Email', firstName: 'First name', lastName: 'Last name', address1: 'Address', city: 'City', state: 'State', zip: 'ZIP code' })) {
      if (!f[name as keyof CheckoutFieldsState].trim()) errors[name] = [`Enter your ${label.toLowerCase()}.`]
    }
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) errors.email = ['Enter a valid email address.']
    if (f.state && !/^[A-Za-z]{2}$/.test(f.state)) errors.state = ['Use a two-letter state code.']
    if (f.zip && !/^\d{5}(-\d{4})?$/.test(f.zip)) errors.zip = ['Enter a valid US ZIP code.']
    if (Object.keys(errors).length) {
      setErr(new ApiError(400, 'Check your details', undefined, errors))
      return
    }

    submitting.current = true
    setBusy(true)
    try {
      const a = addr ?? await validateAddress()
      if (a && !a.valid) {
        setErr(new ApiError(400, 'Check your address', undefined, Object.fromEntries(Object.entries(a.errors).map(([k, v]) => [k, [v]]))))
        toast('Please check your shipping address.', 'warn')
        return
      }
      if (a?.changed && !kept) {
        toast('Confirm your shipping address to continue.', 'warn')
        formRef.current?.querySelector('[data-address-suggestion]')?.scrollIntoView({ block: 'center' })
        return
      }

      const { error: submitError } = await elements.submit()
      if (submitError) {
        setErr(new Error(submitError.message ?? 'Check your payment details and try again.'))
        toast(submitError.message ?? 'Check your payment details.', 'warn')
        return
      }

      const intent = await api<{ attemptKey: string; clientSecret: string }>('/api/payments/stripe/payment-intent', {
        body: {
          email: f.email,
          firstName: f.firstName,
          lastName: f.lastName,
          address1: f.address1,
          city: f.city,
          state: f.state.toUpperCase(),
          zip: f.zip,
          shippingMethod: method,
          discountCode: discountCode || null,
          note: f.note || null,
          cartVersion,
          expectedTotal: q.data.total,
        },
      })

      const { error: confirmError } = await stripe.confirmPayment({
        elements,
        clientSecret: intent.clientSecret,
        confirmParams: {
          return_url: `${window.location.origin}/checkout/return?attempt=${encodeURIComponent(intent.attemptKey)}`,
          payment_method_data: {
            billing_details: {
              name: `${f.firstName} ${f.lastName}`.trim(),
              email: f.email.trim(),
              address: {
                country: 'US',
                line1: f.address1.trim(),
                city: f.city.trim(),
                state: f.state.trim().toUpperCase(),
                postal_code: f.zip.trim(),
              },
            },
          },
        },
        redirect: 'if_required',
      })

      if (confirmError) {
        setErr(new Error(confirmError.message ?? 'Your card could not be charged. Please try again.'))
        toast(confirmError.message ?? 'Payment was not completed.', 'warn')
        return
      }

      onNavigateReturn(intent.attemptKey)
    } catch (ex) {
      setErr(ex)
      toast(ex instanceof ApiError ? ex.message : 'We couldn’t place your order. Please try again.', 'warn')
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <form ref={formRef} className="store-checkout-grid" onSubmit={pay} noValidate aria-busy={busy}>
      {children}
    </form>
  )
}
