import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, RATE_LIMIT_MESSAGE } from '../lib/api'
import { dateEN, dateTimeEN, left, timeEN, usd, useNow } from '../lib/format'
import { ErrorState, FieldError, ProductImg, errCls } from '../components/ui'

interface TrackLine {
  id: number; productName: string; sku: string; blankName: string; color: string; size: string; qty: number; unitPrice: number; ageGroup: string; image?: string | null; colorHex: string
  sizeOptions: { size: string; priceDelta: number }[]; colorOptions: { color: string; hex: string; priceDelta: number }[]
}
interface TrackView {
  code: string; email: string; name: string; status: string; statusLabel: string; placedAt: string; editableUntil: string; editable: boolean; total: number
  shippingMethod: string; arrives: string; items: number; address: { address1: string; city: string; state: string; zip: string }; carrier?: string; trackingNumber?: string; trackingUrl?: string | null
  stepIndex: number; timeline: { key: string; label: string; at?: string | null; note?: string | null }[]; lines: TrackLine[]; pendingRequests: { id: number; detail: string; createdAt: string }[]
}

interface ConsentViewData {
  token: string
  status: 'Pending' | 'Approved' | 'Declined' | 'Expired' | 'Cancelled'
  expiresAt: string
  respondedAt?: string | null
  orderCode: string
  orderStatus: string
  proposalTitle: string
  customerMessage: string
  priceDelta: number
  changes: { field: string; label: string; from: string; to: string }[]
}

export default function Track() {
  const [sp, setSp] = useSearchParams()
  const consentToken = sp.get('token') ?? ''
  const code = sp.get('code') ?? ''
  const email = sp.get('email') ?? ''
  const [f, setF] = useState({ code, email })
  const [lockedUntil, setLockedUntil] = useState(0)
  const now = useNow(1000)
  useEffect(() => { document.title = 'Track — Threadrop' }, [])
  const q = useQuery({
    queryKey: ['track', code, email],
    queryFn: () => api<TrackView>('/api/track', { body: { code, email } }),
    enabled: !!code && !!email,
    retry: false,
    // Đang bị 429 thì dừng poll 30s, tránh tự gia hạn khoá liên tục.
    refetchInterval: (query) => (query.state.error instanceof ApiError && query.state.error.status === 429 ? false : 30000),
  })

  // 429: chờ đúng Retry-After (tối thiểu 5s) rồi mới cho bấm lại.
  const rateLimited = q.error instanceof ApiError && q.error.status === 429
  const errorStamp = q.errorUpdatedAt
  useEffect(() => {
    if (!rateLimited) return
    const wait = (q.error as ApiError).retryAfterSeconds ?? 5
    setLockedUntil(Date.now() + Math.max(1, wait) * 1000)
    // Chỉ reset khi có lượt lỗi 429 mới, không theo mỗi lần render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rateLimited, errorStamp])
  const waitLeft = Math.max(0, Math.ceil((lockedUntil - Math.max(now, Date.now())) / 1000))
  const locked = waitLeft > 0

  if (consentToken && (!code || !email)) return <ConsentConfirm token={consentToken} />

  if (!code || !email || q.isError) return (
    <main id="store-main" className="trk" style={{ maxWidth: 680 }}>
      <div className="lbl">Your order</div>
      <h1 className="d2" style={{ marginTop: 12 }}>track an order</h1>
      <p className="muted" style={{ marginTop: 12 }}>Use the order number and email from your confirmation. You can change size, color or address until it goes to print.</p>
      {rateLimited && <div className="fix" role="alert" aria-live="polite"><div><b style={{ fontWeight: 600 }}>{RATE_LIMIT_MESSAGE}</b></div></div>}
      {q.isError && !rateLimited && <div className="fix" role="alert"><div><b style={{ fontWeight: 600 }}>{(q.error as ApiError).message}</b>{(q.error as ApiError).detail && (q.error as ApiError).detail !== (q.error as ApiError).message && <div className="muted">{(q.error as ApiError).detail}</div>}</div></div>}
      <form className="grid gap-3" style={{ marginTop: 32 }} onSubmit={(e) => {
        e.preventDefault()
        if (locked) return
        const nextCode = f.code.trim().toUpperCase()
        const nextEmail = f.email.trim()
        if (nextCode === code && nextEmail === email) {
          void q.refetch()
        } else {
          setSp({ code: nextCode, email: nextEmail })
        }
      }}>
        <label className="field"><span className="lbl">Order number</span><input className="inp mono" placeholder="TD1" required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></label>
        <label className="field"><span className="lbl">Email</span><input className="inp" type="email" required placeholder="you@email.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <button className="btn pri" style={{ marginTop: 8 }} disabled={locked || q.isFetching}>
          {locked ? `Try again in ${waitLeft}s` : q.isFetching ? 'Searching…' : 'Find my order'}
        </button>
      </form>
    </main>
  )
  if (q.isPending) return <main className="trk"><div className="skel h-24" /><div className="skel h-64 mt-10" /></main>
  const splitCodes = (sp.get('split') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  return <Order o={q.data} placed={sp.get('placed') === '1'} splitCodes={splitCodes} onSwitchOrder={(nextCode) => setSp({ code: nextCode, email, ...(splitCodes.length > 1 ? { split: splitCodes.join(',') } : {}) })} />
}

function Order({ o, placed, splitCodes, onSwitchOrder }: { o: TrackView; placed: boolean; splitCodes: string[]; onSwitchOrder: (code: string) => void }) {
  const now = useNow(15000)
  const qc = useQueryClient()
  const [selectedField, setField] = useState<'size' | 'color' | 'address' | 'cancel'>('size')
  const field = selectedField
  const [lineId, setLineId] = useState(o.lines[0]?.id)
  const line = o.lines.find((l) => l.id === lineId) ?? o.lines[0]
  const [to, setTo] = useState<string>()
  const [addr, setAddr] = useState(o.address)
  const [note, setNote] = useState('')
  const remaining = left(o.editableUntil, now)
  const editable = o.editable && !!remaining
  const m = useMutation({
    mutationFn: () => api<TrackView>('/api/track/change-request', { body: { code: o.code, email: o.email, field, lineId: line?.id, to: field === 'address' || field === 'cancel' ? null : to, address: field === 'address' ? addr : null, note } }),
    onSuccess: (d) => { qc.setQueryData(['track', o.code, o.email], d); setTo(undefined); setNote('') },
  })
  useEffect(() => { setTo(undefined); m.reset() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [field, lineId])

  const opts = field === 'size' ? line?.sizeOptions.map((x) => ({ v: x.size, d: x.priceDelta, hex: undefined as string | undefined })) : line?.colorOptions.map((x) => ({ v: x.color, d: x.priceDelta, hex: x.hex }))
  const cur = field === 'size' ? line?.size : line?.color
  const delta = opts?.find((x) => x.v === to)?.d ?? 0
  const exc = o.status === 'Exception'

  return (
    <main id="store-main" className="trk">
      {placed && (
        <div className="trk-placed-banner">
          <div className="row"><span className="dot" />Thanks {o.name.split(' ')[0]} — your order is in. A confirmation is on its way to {o.email}. You have 2 hours to request a change or cancellation; eligible orders are then sent to print automatically.</div>
          {splitCodes.length > 1 && (
            <div className="row flex-wrap" style={{ gap: 8, marginTop: 10 }}>
              <span className="muted" style={{ fontSize: 13 }}>Items from different print houses were split into {splitCodes.length} orders:</span>
              {splitCodes.map((c) => (
                <button key={c} type="button" className={`opt ${c === o.code ? 'on' : ''}`} style={{ height: 28, padding: '0 10px', fontSize: 12 }} onClick={() => onSwitchOrder(c)}>
                  {c}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="hd3">
        <div>
          <div className="lbl">Your order</div>
          <h1 className="d2" style={{ marginTop: 12 }}>order <span className="mono" style={{ fontSize: 'clamp(28px, 4vw, 42px)' }}>{o.code}</span></h1>
          <p className="muted" style={{ marginTop: 12 }}>Placed {dateTimeEN(o.placedAt)} · {o.items} item{o.items > 1 ? 's' : ''} · <span className="mono">{usd(o.total)}</span> · arrives {o.arrives}</p>
        </div>
        <div className="clock">
          {editable ? <>
            <div className="lbl">Still editable for</div>
            <div className="t" style={{ marginTop: 10 }}>{remaining}</div>
            <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>Locks when sent to print, ~{timeEN(o.editableUntil)}</p>
          </> : <>
            <div className="lbl">Status</div>
            <div className="d3" style={{ marginTop: 10 }}>{o.statusLabel}</div>
            {o.trackingNumber && (
              <div style={{ marginTop: 8 }}>
                <p className="mono muted" style={{ fontSize: 12 }}>{o.carrier} · {o.trackingNumber}</p>
                {o.trackingUrl && <a className="link" style={{ fontSize: 12, display: 'inline-block', marginTop: 4 }} href={o.trackingUrl} target="_blank" rel="noreferrer">Track shipment ↗</a>}
              </div>
            )}
          </>}
        </div>
      </div>

      <div className="body3">
        <div>
          <div className="lbl" style={{ marginBottom: 22 }}>Status</div>
          {o.stepIndex < 0 ? <div className="tag warn">{o.statusLabel}</div> : (
            <ul className="tl">
              {o.timeline.map((t, i) => (
                <li key={t.key} className={i < o.stepIndex ? '' : i === o.stepIndex ? (exc && i === 1 ? 'exc' : 'now') : 'todo'}>
                  {t.label}
                  <span className={`s ${t.at ? 'mono' : ''}`}>
                    {t.at ? (i === 0 ? timeEN(t.at) : dateEN(t.at)) : t.note?.startsWith('~') ? `~${timeEN(t.note.slice(1))}` : t.note ?? ''}
                    {t.at && t.note && i > 0 ? ` · ${t.note}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="faint" style={{ fontSize: 13, marginTop: 8 }}>Ship to: {o.address.address1}, {o.address.city} {o.address.state} {o.address.zip}</div>
        </div>

        <div>
          <div className="between flex-wrap" style={{ rowGap: 12 }}>
            <h2 className="d3">request a change</h2>
            {editable && (
              <div className="seg" role="group" aria-label="Order change options">
                {(['size', 'color', 'address'] as const).map((option) => (
                  <button key={option} type="button" className={field === option ? 'on' : ''} aria-pressed={field === option} onClick={() => setField(option)}>
                    {option[0].toUpperCase() + option.slice(1)}
                  </button>
                ))}
                <button type="button" className={field === 'cancel' ? 'on' : ''} aria-pressed={field === 'cancel'} onClick={() => setField('cancel')}>
                  Cancel / return
                </button>
              </div>
            )}
          </div>

          {o.pendingRequests.length > 0 && (
            <div style={{ marginTop: 20, padding: '14px 16px', background: 'var(--color-warn-bg)', border: '1px solid var(--color-amber)', fontSize: 14 }}>
              <div style={{ fontWeight: 500 }}>Change request received</div>
              {o.pendingRequests.map((r) => <div key={r.id} className="muted" style={{ fontSize: 13 }}>{dateTimeEN(r.createdAt)} — we’ll confirm by email within 15 minutes.</div>)}
            </div>
          )}

          {!editable ? (
            <p className="muted" style={{ marginTop: 24 }}>This order {['SentToSupplier', 'Shipped', 'Delivered'].includes(o.status) ? 'is already at the print shop' : 'can’t be edited anymore'}, so changes aren’t possible. If something’s wrong when it arrives, ask in chat — misprints are replaced free and we cover one size swap.</p>
          ) : (<>
            {o.lines.map((l) => (
              <button key={l.id} className="item w-full text-left" style={{ borderBottom: o.lines.length === 1 ? '1px solid var(--color-line)' : undefined, background: l.id === line?.id && o.lines.length > 1 ? 'var(--color-sunk)' : undefined, marginTop: l === o.lines[0] ? 28 : 0 }} onClick={() => setLineId(l.id)} aria-pressed={l.id === line?.id}>
                <ProductImg src={l.image} type="Tee" color={l.colorHex} alt={l.productName} />
                <div>{l.productName}{l.qty > 1 && <span className="muted"> ×{l.qty}</span>}<div className="mono muted" style={{ fontSize: 12, marginTop: 2 }}>{l.color} · {l.size}</div></div>
                <span className="mono">{usd(l.unitPrice * l.qty)}</span>
              </button>
            ))}

            {field !== 'address' && field !== 'cancel' && line && <>
              <div className="lbl" style={{ marginTop: 28 }}>New {field}{field === 'size' ? ` · ${line.ageGroup}` : ''}</div>
              <div className="flex flex-wrap gap-1.5" style={{ marginTop: 12 }}>
                {opts?.map((x) => field === 'color'
                  ? <button key={x.v} className={`opt ${to === x.v ? 'on' : ''}`} style={{ gap: 8, fontFamily: 'var(--font-sans)' }} disabled={x.v === cur} onClick={() => setTo(x.v)}><span className="sw" style={{ background: x.hex, width: 16, height: 16 }} />{x.v}</button>
                  : <button key={x.v} className={`opt ${to === x.v ? 'on' : ''}`} style={{ width: 64 }} disabled={x.v === cur} onClick={() => setTo(x.v)}>{x.v}</button>)}
              </div>
              <p className="faint" style={{ fontSize: 12, marginTop: 10 }}>Only {field === 'size' ? `sizes we can print on ${line.color}` : `colors we can print in ${line.size}`} are shown.</p>
            </>}

            {field === 'address' && (
              <div className="grid gap-3" style={{ marginTop: 28, maxWidth: 560 }}>
                <label className="field"><span className="lbl">Address</span><input className={`inp${errCls(m.error, 'address1')}`} value={addr.address1} onChange={(e) => setAddr({ ...addr, address1: e.target.value })} /><FieldError error={m.error} name="address1" /></label>
                <div className="grid gap-3" style={{ gridTemplateColumns: '2fr 1fr 1fr' }}>
                  <label className="field"><span className="lbl">City</span><input className={`inp${errCls(m.error, 'city')}`} value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} /></label>
                  <label className="field"><span className="lbl">State</span><input className={`inp${errCls(m.error, 'state')}`} maxLength={2} value={addr.state} onChange={(e) => setAddr({ ...addr, state: e.target.value })} /></label>
                  <label className="field"><span className="lbl">ZIP</span><input className={`inp${errCls(m.error, 'zip')}`} value={addr.zip} onChange={(e) => setAddr({ ...addr, zip: e.target.value })} /></label>
                </div>
                <FieldError error={m.error} name="state" /><FieldError error={m.error} name="zip" /><FieldError error={m.error} name="city" />
              </div>
            )}

            {field === 'cancel' && (
              <div className="fix" style={{ marginTop: 28 }}><div><b style={{ fontWeight: 600 }}>Request cancellation or return</b><div className="muted">We’ll pause automatic dispatch while the team reviews your request.</div></div></div>
            )}

            <label className="field" style={{ marginTop: 24, maxWidth: 560 }}><span className="lbl">Note · optional</span><input className="inp" maxLength={500} placeholder="Anything we should know" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            {m.error instanceof ApiError && Object.keys(m.error.errors).length === 0 && <div className="fix" role="alert"><div><b style={{ fontWeight: 600 }}>{m.error.message}</b> {m.error.detail && m.error.detail !== m.error.message && <span className="muted">{m.error.detail}</span>}</div></div>}
            {m.isError && !(m.error instanceof ApiError) && <ErrorState error={m.error} />}
            {m.isSuccess && <div className="row ox" style={{ marginTop: 16, fontSize: 14 }}><span className="dot" />Request sent — we’ll confirm by email within 15 minutes.</div>}
            <div className="between flex-wrap" style={{ marginTop: 32, paddingTop: 24, borderTop: '1px solid var(--color-line)', rowGap: 16 }}>
              <div>
                <div style={{ fontSize: 14 }}>{field === 'address' ? <span>New address · checked before we print</span> : field === 'cancel' ? <span>Cancellation / return request</span> : <><span className="mono">{cur} → {to ?? '…'}</span> · price difference <span className="mono">{usd(delta)}</span></>}</div>
                <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>We confirm by email within 15 minutes.</div>
              </div>
              <button className="btn pri" disabled={m.isPending || (field !== 'address' && field !== 'cancel' && !to)} onClick={() => m.mutate()}>{m.isPending ? <span className="spin" style={{ borderTopColor: '#10110a' }} /> : field === 'cancel' ? 'Request cancellation' : 'Request change'}</button>
            </div>
          </>)}
          <p className="faint" style={{ fontSize: 13, marginTop: 32 }}>Questions? Email us or <Link className="link" to="/shop">keep shopping</Link>.</p>
        </div>
      </div>
    </main>
  )
}

function ConsentConfirm({ token }: { token: string }) {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['track-consent', token],
    queryFn: () => api<ConsentViewData>(`/api/track/consent/${encodeURIComponent(token)}`),
  })
  const respond = useMutation({
    mutationFn: (approved: boolean) => api<ConsentViewData>(`/api/track/consent/${encodeURIComponent(token)}`, { body: { approved, source: 'track' } }),
    onSuccess: (data) => qc.setQueryData(['track-consent', token], data),
  })

  if (q.isPending) return <main className="trk" style={{ maxWidth: 680 }}><div className="skel h-24" /><div className="skel h-64 mt-8" /></main>
  if (q.isError) return (
    <main className="trk" style={{ maxWidth: 680 }}>
      <div className="lbl">Order confirmation</div>
      <h1 className="d2" style={{ marginTop: 12 }}>link not found</h1>
      <div className="fix" role="alert" style={{ marginTop: 20 }}>
        <div><b style={{ fontWeight: 600 }}>{(q.error as ApiError).message || 'Could not load this confirmation link.'}</b></div>
      </div>
      <p className="muted" style={{ marginTop: 20 }}>Check the link in your email, <Link className="link" to="/track">track your order</Link>, or contact us by email.</p>
    </main>
  )

  const c = q.data
  return (
    <main className="trk" style={{ maxWidth: 680 }}>
      <div className="lbl">Order update</div>
      <h1 className="d2" style={{ marginTop: 12 }}>confirm update for <span className="mono" style={{ fontSize: 'clamp(28px, 4vw, 42px)' }}>{c.orderCode}</span></h1>
      {c.customerMessage && (
        <p className="muted" style={{ marginTop: 14, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{c.customerMessage}</p>
      )}
      <div className="trk-consent-card">
        <div className="between flex-wrap" style={{ gap: 8 }}>
          <span style={{ fontWeight: 600 }}>{c.proposalTitle}</span>
          <span className="faint" style={{ fontSize: 13 }}>Expires {dateTimeEN(c.expiresAt)}</span>
        </div>
        {c.changes.length > 0 && (
          <div className="grid gap-2" style={{ marginTop: 14 }}>
            {c.changes.map((ch, idx) => (
              <div key={idx} className="between flex-wrap" style={{ gap: 8, paddingTop: 10, borderTop: '1px solid var(--color-line)', fontSize: 15 }}>
                <span className="muted">{ch.label}</span>
                <span>
                  <span className="mono faint" style={{ textDecoration: 'line-through' }}>{ch.from}</span>{' '}
                  <span className="faint">→</span>{' '}
                  <span className="mono trk-consent-chip">{ch.to}</span>
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="between" style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--color-line)', fontSize: 14 }}>
          <span className="muted">Price difference</span>
          <span className="mono">{c.priceDelta > 0 ? `+${usd(c.priceDelta)}` : 'No extra charge'}</span>
        </div>
      </div>

      {respond.error instanceof ApiError && (
        <div className="fix" role="alert" style={{ marginTop: 16 }}>
          <div><b style={{ fontWeight: 600 }}>{respond.error.message}</b> <span className="muted">{respond.error.detail}</span></div>
        </div>
      )}

      {c.status === 'Pending' ? (
        <div className="row flex-wrap" style={{ gap: 10, marginTop: 24 }}>
          <button type="button" className="btn pri" disabled={respond.isPending} onClick={() => respond.mutate(true)}>
            {respond.isPending ? 'Saving…' : 'Approve update'}
          </button>
          <button type="button" className="btn ghost" disabled={respond.isPending} onClick={() => respond.mutate(false)}>
            Decline
          </button>
        </div>
      ) : (
        <div style={{ marginTop: 24, padding: '14px 16px', background: c.status === 'Approved' ? 'var(--color-ox-bg)' : 'var(--color-warn-bg)', border: `1px solid ${c.status === 'Approved' ? 'var(--color-mint)' : 'var(--color-amber)'}`, fontSize: 14 }}>
          {c.status === 'Approved' && <><b>Confirmed.</b> Our team will apply this update to order {c.orderCode} and email you once it’s queued for print.</>}
          {c.status === 'Declined' && <><b>Declined.</b> Nothing was changed on order {c.orderCode}. Our team will review next steps or you can contact us by email.</>}
          {c.status === 'Expired' && <><b>This confirmation link has expired.</b> Please contact us by email so our team can send a fresh link.</>}
          {c.status === 'Cancelled' && <><b>This confirmation request is no longer active</b> because another update was chosen for order {c.orderCode}.</>}
        </div>
      )}

      <p className="faint" style={{ fontSize: 13, marginTop: 28 }}>
        <Link className="link" to={`/track?code=${encodeURIComponent(c.orderCode)}`}>Look up order {c.orderCode}</Link>
      </p>
    </main>
  )
}
