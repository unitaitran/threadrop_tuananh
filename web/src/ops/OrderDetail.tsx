import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, download, saveBlob } from '../lib/api'
import { dateTimeVN, left, usd, useNow } from '../lib/format'
import { Badge, Button, Confirm, Empty, ErrorState, Skeleton, Modal, PageHeader, Tabs, errText, useToast } from './ui'
import { EXCEPTION_TONE, EXCEPTION_VN, Field, STATUS_TONE, STATUS_VN, Select, useMeta } from './common'
import { useAuth } from '../lib/auth'
import LineItem, { CopyBtn, type Design } from './LineItem'
import './OrderDetail.css'

interface Detail {
  id: number; code: string; email: string; firstName: string; lastName: string; address1: string; city: string; state: string; zip: string; country: string; addressVerified: boolean
  shippingMethod: string; subtotal: number; discount: number; discountCode?: string; shippingFee: number; tax: number; total: number; status: string; supplierId?: number; supplier?: string
  carrier?: string; trackingNumber?: string; trackingUrl?: string | null; shipmentAddedAt?: string | null; channel: string; note?: string; paymentRef?: string; cardLast4?: string; amountChargedCents?: number | null; refundedCents?: number; isStripeOrder?: boolean
  refunds?: { id: number; stripeRefundId?: string | null; amountCents: number; status: string; reason?: string | null; actor: string; failureReason?: string | null; createdAt: string; completedAt?: string | null }[]
  placedAt: string; editableUntil: string; sentAt?: string; shippedAt?: string; deliveredAt?: string
  editable: boolean; locked: boolean; allowed: string[]; conversation?: { id: number; status: string } | null
  lines: { id: number; productName: string; sku: string; blankName: string; color: string; size: string; qty: number; unitPrice: number; variantId: number; slug?: string | null; productType?: string | null; blankKind?: string | null; image?: string | null; supplierName?: string | null; variantOptions: { id: number; label: string; price: number }[]; mapping?: { supplierVariantId: string; supplierColor: string; cost: number; inStock: boolean } | null; designs: Design[]; colorHex?: string; ageGroup?: string }[]
  exceptions: { id: number; code: string; status: string; detail: string; source: string; createdAt: string; dueAt: string; proposals: number }[]
  audit: { at: string; actor: string; action: string; before?: string; after?: string }[]
  emails: { id: number; to: string; subject: string; body: string; createdAt: string; sentAt: string | null; deliveryAttempts: number; nextAttemptAt: string | null; lastDeliveryError: string | null; deliveryStatus: 'sent' | 'queued' | 'failed' | 'notConfigured' | 'unknown' }[]
}

const CHANNEL_VN: Record<string, string> = {
  web: 'Cửa hàng trực tuyến',
  store: 'Cửa hàng trực tuyến',
  chatbot: 'Trợ lý tự động',
  form: 'Biểu mẫu tra đơn',
  staff: 'Nhân viên',
}

const SOURCE_LABEL_VN: Record<string, string> = {
  AutoCheck: 'Kiểm tra tự động',
  Chatbot: 'Trợ lý tự động',
  Form: 'Biểu mẫu tra đơn',
  Supplier: 'Xưởng',
  Staff: 'Nhân viên',
}

const AUDIT_ACTION_VN: Record<string, string> = {
  Approved: 'Đã duyệt',
  Rejected: 'Đã từ chối',
  call: 'Gọi hệ thống',
}

function channelLabel(channel: string) {
  return CHANNEL_VN[channel.toLowerCase()] ?? 'Kênh khác'
}

function auditActionLabel(action: string) {
  const mapped = AUDIT_ACTION_VN[action]
  if (mapped) return mapped
  const translated = action
    .replace(/\bNeedReview\b/g, STATUS_VN.NeedReview)
    .replace(/\bSentToSupplier\b/g, STATUS_VN.SentToSupplier)
    .replace(/\bPending\b/g, STATUS_VN.Pending)
    .replace(/\bShipped\b/g, STATUS_VN.Shipped)
    .replace(/\bDelivered\b/g, STATUS_VN.Delivered)
    .replace(/\bCancelled\b/g, STATUS_VN.Cancelled)
    .replace(/\bRefunded\b/g, STATUS_VN.Refunded)
    .replace(/\bAutoCheck\b/g, 'kiểm tra tự động')
    .replace(/\bChatbot\b/g, 'trợ lý tự động')
    .replace(/\bSupplier\b/g, 'xưởng')
    .replace(/\bStaff\b/g, 'nhân viên')
    .replace(/\bUpload\b/g, 'Tải lên')
    .replace(/\bfile in\b/gi, 'tệp in')
    .replace(/\bException\b/g, 'vấn đề')
    .replace(/\b(Front|Back|Label)\b/g, (placement) => ({ Front: 'mặt trước', Back: 'mặt sau', Label: 'nhãn áo' }[placement] ?? placement))
  return /^[A-Za-z][A-Za-z0-9_ -]*$/.test(action) && translated === action ? 'Cập nhật đơn hàng' : translated
}

export default function OrderDetail() {
  const { id } = useParams()
  const location = useLocation()
  const state = location.state as { from?: string; search?: string } | null
  const from = state?.from
  const backTo = from && /^\/ops\/orders\/?(?:\?[^#]*|)$/.test(from)
    ? from.replace(/^\/ops\/orders\//, '/ops/orders')
    : `/ops/orders${state?.search?.startsWith('?') ? state.search : location.search}`
  const q = useQuery({ queryKey: ['order', id], queryFn: () => api<Detail>(`/api/admin/orders/${id}`) })
  return (
    <div className="page od-container">
      <Link to={backTo} className="ops-btn od-back" data-variant="ghost" data-size="sm">← Đơn hàng</Link>
      {q.isPending ? <Skeleton rows={8} label="Đang tải đơn hàng" />
        : q.isError ? <ErrorState title="Không tải được đơn hàng" error={q.error} retry={() => q.refetch()} />
        : <Body key={q.data.id} o={q.data} />}
    </div>
  )
}

function Body({ o }: { o: Detail }) {
  const qc = useQueryClient()
  const toast = useToast()
  const meta = useMeta()
  const { user } = useAuth()
  const now = useNow()
  const [modal, setModal] = useState<null | 'status' | 'send' | 'edit' | 'recheck' | 'refund'>(null)
  const statusChoices = o.allowed.filter((s) => s !== 'SentToSupplier' && !(o.isStripeOrder && s === 'Refunded'))
  const remainingRefundCents = o.isStripeOrder && o.amountChargedCents ? Math.max(0, o.amountChargedCents - (o.refundedCents ?? 0)) : 0
  const [to, setTo] = useState(statusChoices[0] ?? '')
  const [track, setTrack] = useState({ carrier: o.carrier ?? 'USPS', trackingNumber: o.trackingNumber ?? '', trackingUrl: o.trackingUrl ?? '' })
  const [edit, setEdit] = useState({ address1: o.address1, city: o.city, state: o.state, zip: o.zip, shippingMethod: o.shippingMethod, note: o.note ?? '', supplierId: o.supplierId ?? 0, lines: Object.fromEntries(o.lines.map((l) => [l.id, l.variantId])) as Record<number, number> })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['order', String(o.id)] }); qc.invalidateQueries({ queryKey: ['orders'] }); qc.invalidateQueries({ queryKey: ['meta'] }); qc.invalidateQueries({ queryKey: ['exceptions'] }) }
  const openEx = o.exceptions.filter((e) => e.status === 'Open')
  const lft = left(o.editableUntil, now)
  const canAct = user?.role === 'Admin' || user?.role === 'Fulfill' || user?.role === 'Ops'
  const canSend = canAct && !!o.supplierId && ['Pending', 'NeedReview'].includes(o.status) && openEx.length === 0 && o.lines.length > 0 && o.lines.every((l) => l.designs.some((d) => d.placement === 'Front'))
  type TabKey = 'production' | 'history' | 'emails' | 'related'
  const [tab, setTab] = useState<TabKey>('production')
  const [openAuditIdx, setOpenAuditIdx] = useState<number | null>(null)
  const [openEmailIdx, setOpenEmailIdx] = useState<number | null>(0)

  const totalQty = o.lines.reduce((n, l) => n + l.qty, 0)
  const readyDesignLines = o.lines.filter((l) => l.designs.some((d) => d.placement === 'Front')).length
  const mappedLines = o.lines.filter((l) => l.mapping && l.mapping.inStock).length
  const allMapped = o.lines.length > 0 && o.lines.every((l) => l.mapping)
  const totalCost = allMapped ? o.lines.reduce((s, l) => s + (l.mapping?.cost ?? 0) * l.qty, 0) : null
  const isTerminal = o.status === 'Cancelled' || o.status === 'Refunded'

  const steps = [
    { key: 'placed', label: 'Đặt hàng', sub: dateTimeVN(o.placedAt), done: true, active: false },
    {
      key: 'review',
      label: openEx.length > 0 ? `Cần xử lý (${openEx.length})` : o.locked ? 'Đã chốt sản xuất' : 'Chờ xử lý / Tạm sửa',
      sub: o.sentAt ? `Khoá tự sửa lúc ${dateTimeVN(o.editableUntil)}` : lft ? `Còn ${lft} tự sửa` : `Hết tự sửa · ${dateTimeVN(o.editableUntil)}`,
      done: Boolean(o.sentAt || o.shippedAt || o.deliveredAt),
      active: !o.sentAt && !isTerminal,
      warn: openEx.length > 0,
    },
    {
      key: 'print',
      label: 'Gửi xưởng in',
      sub: o.sentAt ? `${o.supplier ?? 'Xưởng'} · ${dateTimeVN(o.sentAt)}` : o.supplier ? `Dự kiến: ${o.supplier}` : 'Chưa gán xưởng',
      done: Boolean(o.sentAt),
      active: o.status === 'SentToSupplier',
    },
    {
      key: 'ship',
      label: o.status === 'Delivered' ? 'Đã giao hàng' : o.status === 'Shipped' ? 'Đang vận chuyển' : isTerminal ? (STATUS_VN[o.status] ?? o.status) : 'Giao vận & Hoàn tất',
      sub: o.deliveredAt ? dateTimeVN(o.deliveredAt) : o.shippedAt ? `${o.carrier ?? 'VC'} · ${dateTimeVN(o.shippedAt)}` : 'Chưa giao vận',
      done: Boolean(o.deliveredAt),
      active: o.status === 'Shipped' || isTerminal,
      warn: isTerminal,
    },
  ]

  return (
    <>
      <div className="od-page">
        <section className="panel od-hero" aria-label="Tổng quan đơn hàng">
          <PageHeader title={<span className="od-heading"><span>{o.code}</span><CopyBtn text={o.code} /><Badge tone={STATUS_TONE[o.status] ?? 'off'}>{STATUS_VN[o.status] ?? o.status}</Badge></span>} actions={
            <div className="row flex-wrap od-actions" style={{ gap: 8 }}>

              {canAct && !o.locked && <Button variant="secondary" onClick={() => { setEdit({ address1: o.address1, city: o.city, state: o.state, zip: o.zip, shippingMethod: o.shippingMethod, note: o.note ?? '', supplierId: o.supplierId ?? 0, lines: Object.fromEntries(o.lines.map((l) => [l.id, l.variantId])) }); setModal('edit') }}>Sửa đơn</Button>}
              {canAct && statusChoices.length > 0 && <Button variant="secondary" onClick={() => { setTo(statusChoices[0] ?? ''); setModal('status') }}>Đổi trạng thái</Button>}
              {canAct && o.isStripeOrder && remainingRefundCents > 0 && <Button variant="danger" onClick={() => setModal('refund')}>Hoàn tiền Stripe</Button>}
              {['SentToSupplier', 'Shipped', 'Delivered'].includes(o.status) && <Link className="ops-btn" data-variant="secondary" to={`/ops/shipments?q=${encodeURIComponent(o.code)}`}>Vận đơn</Link>}
              {canSend && <Button variant="primary" onClick={() => setModal('send')}>Gửi xưởng</Button>}
            </div>
          }>
            <div className="od-hero-summary"><strong>{usd(o.total)}</strong> · {totalQty} sản phẩm</div>
              <div className="od-hero-sub">
                <span>Đơn của <strong style={{ color: 'var(--ops-ink)' }}>{o.firstName} {o.lastName}</strong></span>
                <span>·</span>
                <span>Đặt {dateTimeVN(o.placedAt)}</span>
                <span>·</span>
                <span>{channelLabel(o.channel)}</span>
                <span>·</span>
                <span>{o.supplier ? <>Xưởng: <strong style={{ color: 'var(--ops-ink)' }}>{o.supplier}</strong></> : 'Chưa gán xưởng'}</span>
                <span>·</span>
                <span>{o.locked ? 'Đã khoá chỉnh sửa' : lft ? <span className="ok">Còn sửa được {lft}</span> : 'Hết thời gian khách tự sửa'}</span>
              </div>
          </PageHeader>

          <div className="od-stepper" aria-label="Tiến độ đơn hàng">
            {steps.map((st, idx) => (
              <div key={st.key} className={`od-step ${st.done ? 'done' : ''} ${st.active ? 'active' : ''} ${st.warn ? 'warn' : ''}`}>
                <span className="od-step-dot">{st.done ? '✓' : idx + 1}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{st.label}</div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 2, overflowWrap: 'anywhere' }}>{st.sub}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="od-grid">
          <div className="od-stack">
            {openEx.length > 0 && (
              <section className="panel panel-danger">
                <div className="hd">
                  <h2 className="sub-h danger">Cần xử lý <span className="tag danger" style={{ marginLeft: 8 }}>{openEx.length} vấn đề</span></h2>
                  <Link className="btn danger-ghost sm" to={`/ops/exceptions?id=${openEx[0].id}`}>Xem phương án</Link>
                </div>
                {openEx.map((e) => (
                  <div className="od-section" key={e.id} style={{ borderBottom: '1px solid var(--ops-line)' }}>
                    <div className={`status ${EXCEPTION_TONE[e.code] ?? 'warn'}`}><i />{EXCEPTION_VN[e.code] ?? 'Vấn đề cần kiểm tra'}</div>
                    <p style={{ marginTop: 8, overflowWrap: 'anywhere' }}>{e.detail}</p>
                    <p className="muted" style={{ marginTop: 6, fontSize: 12 }}>{SOURCE_LABEL_VN[e.source] ?? 'Hệ thống'} · {e.proposals} phương án đề xuất</p>
                  </div>
                ))}
              </section>
            )}

            <section className="panel">
              <div className="hd flex-wrap" style={{ gap: 10 }}>
                <div className="row flex-wrap" style={{ gap: 8 }}>
                  <h2 className="sub-h">Sản phẩm & tệp in</h2>
                  <span className="muted">({totalQty} sản phẩm)</span>
                </div>
                <div className="row flex-wrap" style={{ gap: 6 }}>
                  <span className={`tag ${readyDesignLines === o.lines.length && o.lines.length > 0 ? 'ok' : 'warn'}`}>
                    Tệp in: {readyDesignLines}/{o.lines.length}
                  </span>
                  <span className={`tag ${mappedLines === o.lines.length && o.lines.length > 0 ? 'ok' : 'warn'}`}>
                    Liên kết xưởng: {mappedLines}/{o.lines.length}
                  </span>
                </div>
              </div>
              <div className="od-section" style={{ paddingTop: 0, paddingBottom: 0 }}>
                {o.lines.length === 0 ? <Empty title="Đơn chưa có sản phẩm">Kiểm tra lại nội dung đơn trước khi gửi xưởng.</Empty>
                  : o.lines.map((l) => <LineItem key={l.id} orderId={o.id} supplier={l.supplierName ?? o.supplier} canEdit={canAct && !o.locked} onChanged={refresh} line={l} />)}
              </div>
              <div className="od-section muted" style={{ fontSize: 12, borderTop: '1px solid var(--ops-line)' }}>
                {o.locked ? 'Đơn đã khoá. Bấm vào ảnh Mockup hoặc tệp Mặt trước để phóng to/kiểm tra độ nét.' : !canAct ? 'Tài khoản này chỉ có quyền xem tệp in.' : 'Kéo thả hoặc chọn tệp PNG, JPG, WEBP, SVG, PDF, TIFF. Bấm ảnh để phóng to.'}
              </div>
            </section>

            <section className="panel" aria-label="Chi tiết kiểm soát đơn hàng">
              <Tabs label="Chi tiết kiểm soát đơn hàng" value={tab} onChange={(value) => setTab(value as TabKey)} items={[
                { value: 'production', label: 'Sản xuất & giá vốn', count: o.lines.length },
                { value: 'history', label: 'Lịch sử đơn', count: o.audit.length },
                { value: 'emails', label: 'Email', count: o.emails.length },
                ...(openEx.length > 0 ? [{ value: 'related', label: 'Đơn cùng vấn đề', count: openEx.length }] : []),
              ]} />

              {tab === 'production' && (
                <div key="tab-production" className="od-tab-panel">
                  <div className="od-table">
                    <table className="t" aria-label="Chi tiết sản xuất">
                      <thead>
                        <tr>
                          <th>Sản phẩm</th>
                          <th>Liên kết xưởng</th>
                          <th className="num">SL</th>
                          <th className="num">Giá vốn</th>
                          <th className="num">Đơn giá bán</th>
                        </tr>
                      </thead>
                      <tbody>
                        {o.lines.map((l) => (
                          <tr key={l.id}>
                            <td>
                              <div style={{ fontWeight: 500 }}>{l.productName}</div>
                              <div className="muted" style={{ fontSize: 12 }}>{l.color} · {l.size} · <span className="mono">{l.sku}</span></div>
                            </td>
                            <td>
                              {l.mapping ? (
                                <div>
                                  <div className="row flex-wrap" style={{ gap: 6 }}>
                                    <span className="mono" style={{ fontSize: 12.5 }}>{l.mapping.supplierVariantId}</span>
                                    <span className={`tag ${l.mapping.inStock ? 'ok' : 'danger'}`}>{l.mapping.inStock ? 'Sẵn hàng xưởng' : 'Hết hàng xưởng'}</span>
                                  </div>
                                  <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>{l.supplierName ?? o.supplier} · Màu xưởng: {l.mapping.supplierColor || '—'}</div>
                                </div>
                              ) : (
                                <span className="tag warn">{l.supplierName ?? o.supplier ?? 'Chưa gán xưởng'} · Chưa liên kết SKU</span>
                              )}
                            </td>
                            <td className="num">{l.qty}</td>
                            <td className="num mono">{l.mapping ? usd(l.mapping.cost * l.qty) : '—'}</td>
                            <td className="num mono">{usd(l.unitPrice * l.qty)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {totalCost !== null && (
                    <div className="between flex-wrap od-section" style={{ borderTop: '1px solid var(--ops-line)', background: 'var(--ops-subtle)', gap: 12 }}>
                      <span className="muted" style={{ fontSize: 13 }}>Ước tính biên gộp sản phẩm (trước ship/thuế):</span>
                      <div className="row" style={{ gap: 16 }}>
                        <span className="muted">Vốn xưởng: <strong className="mono" style={{ color: 'var(--ops-ink)' }}>{usd(totalCost)}</strong></span>
                        <span className="ok">Lãi gộp: <strong className="mono">{usd(o.subtotal - o.discount - totalCost)}</strong></span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'history' && (
                <div key="tab-history" className="od-section od-tab-panel">
                  {o.audit.length === 0 ? <p className="muted">Chưa có thay đổi được ghi nhận.</p> : (
                    <div className="od-tl">
                      {o.audit.map((a, i) => {
                        const hasDiff = Boolean(a.before || a.after)
                        const opened = openAuditIdx === i
                        return (
                          <div key={i} className="od-tl-item">
                            <span className="od-tl-dot" aria-hidden="true" />
                            <div className="between flex-wrap" style={{ gap: 8 }}>
                              <div className="row flex-wrap" style={{ gap: 8 }}>
                                <strong style={{ fontSize: 13.5 }}>{auditActionLabel(a.action)}</strong>
                                <span className="tag off">{a.actor}</span>
                              </div>
                              <div className="row" style={{ gap: 10 }}>
                                <span className="muted mono" style={{ fontSize: 12 }}>{dateTimeVN(a.at)}</span>
                                {hasDiff && (
                                  <button type="button" className="link" style={{ fontSize: 12 }} onClick={() => setOpenAuditIdx(opened ? null : i)}>
                                    {opened ? 'Ẩn chi tiết' : 'Chi tiết'}
                                  </button>
                                )}
                              </div>
                            </div>
                            {hasDiff && opened && (
                              <div className="grid grid-cols-1 min-[700px]:grid-cols-2 gap-3" style={{ marginTop: 8, padding: 10, borderRadius: 8, background: 'var(--ops-subtle)', border: '1px solid var(--ops-line)' }}>
                                <div><div className="muted" style={{ fontSize: 11.5, marginBottom: 4 }}>Trước thay đổi</div><pre>{fmt(a.before)}</pre></div>
                                <div><div className="muted" style={{ fontSize: 11.5, marginBottom: 4 }}>Sau thay đổi</div><pre>{fmt(a.after)}</pre></div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}


              {tab === 'emails' && (
                <div key="tab-emails" className="od-section od-tab-panel" style={{ display: 'grid', gap: 10 }}>
                  {o.emails.length === 0 ? <p className="muted">Chưa có email cho khách.</p> : o.emails.map((e, i) => {
                    const opened = openEmailIdx === i
                    const deliveryLabel = e.deliveryStatus === 'sent' ? `Đã gửi ${dateTimeVN(e.sentAt!)}`
                      : e.deliveryStatus === 'queued' ? `Đang chờ gửi${e.deliveryAttempts ? ` · thử ${e.deliveryAttempts} lần` : ''}`
                      : e.deliveryStatus === 'failed' ? `Gửi thất bại sau ${e.deliveryAttempts} lần`
                      : e.deliveryStatus === 'notConfigured' ? 'Chưa cấu hình SMTP' : 'Chưa rõ trạng thái email cũ'
                    return (
                      <div key={e.id} className="od-mail">
                        <button type="button" className="od-mail-hd" onClick={() => setOpenEmailIdx(opened ? null : i)}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 13.5 }}>{e.subject}</div>
                            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>Tới: {e.to} · {deliveryLabel} · Tạo {dateTimeVN(e.createdAt)}</div>
                          </div>
                          <span className="muted" style={{ fontSize: 12, flex: 'none' }}>{opened ? 'Thu gọn ▴' : 'Xem nội dung ▾'}</span>
                        </button>
                        {opened && <div className="od-mail-body">{e.body}{e.lastDeliveryError && <p className="muted" style={{ marginTop: 12 }}>Lỗi gửi gần nhất: {e.lastDeliveryError}</p>}{e.deliveryStatus === 'failed' && <div style={{ marginTop: 12 }}><Button type="button" variant="secondary" size="sm" onClick={async () => {
                          try { await api(`/api/admin/orders/${o.id}/emails/${e.id}/retry`, { method: 'POST' }); toast('Đã xếp email vào hàng đợi gửi lại', 'ok'); refresh() }
                          catch (error) { toast(errText(error), 'warn') }
                        }}>Gửi lại email</Button></div>}</div>}
                      </div>
                    )
                  })}
                </div>
              )}

              {tab === 'related' && <div key="tab-related" className="od-tab-panel"><Related orderId={o.id} codes={openEx.map((e) => e.code)} /></div>}
            </section>
          </div>

          <aside className="od-stack">
            <section className="panel">
              <div className="hd"><h2 className="sub-h">Thanh toán</h2><strong className="ok" style={{ fontSize: 20, fontWeight: 600 }}>{usd(o.total)}</strong></div>
              <dl className="kv od-section">
                <dt>Tạm tính</dt><dd style={{ textAlign: 'right' }}>{usd(o.subtotal)}</dd>
                {o.discount > 0 && <><dt>Giảm giá {o.discountCode}</dt><dd className="ok" style={{ textAlign: 'right' }}>−{usd(o.discount)}</dd></>}
                <dt>Phí giao hàng</dt><dd style={{ textAlign: 'right' }}>{usd(o.shippingFee)}</dd>
                <dt>Thuế</dt><dd style={{ textAlign: 'right' }}>{usd(o.tax)}</dd>
                {o.isStripeOrder && o.amountChargedCents != null && (
                  <>
                    <dt>Đã thu Stripe</dt><dd className="mono" style={{ textAlign: 'right' }}>{usd(o.amountChargedCents / 100)}</dd>
                    {(o.refundedCents ?? 0) > 0 && <><dt>Đã hoàn tiền</dt><dd className="mono danger" style={{ textAlign: 'right' }}>−{usd((o.refundedCents ?? 0) / 100)}</dd></>}
                  </>
                )}
              </dl>
              {(o.paymentRef || o.cardLast4) && <div className="od-section muted mono" style={{ borderTop: '1px solid var(--ops-line)', fontSize: 12 }}>{o.paymentRef}{o.cardLast4 && ` · Thẻ •••• ${o.cardLast4}`}</div>}
              {o.refunds && o.refunds.length > 0 && (
                <div className="od-section" style={{ borderTop: '1px solid var(--ops-line)', display: 'grid', gap: 8 }}>
                  <div className="lbl">Lịch sử hoàn tiền Stripe</div>
                  {o.refunds.map((rf) => (
                    <div key={rf.id} style={{ fontSize: 12.5, padding: '8px 10px', borderRadius: 8, background: 'var(--ops-subtle)', border: '1px solid var(--ops-line)' }}>
                      <div className="between">
                        <strong className="mono">{usd(rf.amountCents / 100)}</strong>
                        <span className={`tag ${rf.status === 'Succeeded' ? 'ok' : rf.status === 'Failed' ? 'danger' : 'warn'}`}>{rf.status}</span>
                      </div>
                      {rf.stripeRefundId && <div className="mono muted" style={{ fontSize: 11.5, marginTop: 2 }}>{rf.stripeRefundId}</div>}
                      {rf.reason && <div className="muted" style={{ marginTop: 3 }}>{rf.reason}</div>}
                      {rf.failureReason && <div className="danger" style={{ marginTop: 3 }}>{rf.failureReason}</div>}
                      <div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>{rf.actor} · {dateTimeVN(rf.createdAt)}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="panel">
              <div className="hd">
                <h2 className="sub-h">Khách hàng & giao hàng</h2>
                <span className={`tag ${o.addressVerified ? 'ok' : 'warn'}`}>{o.addressVerified ? 'Địa chỉ chuẩn' : 'Chưa xác thực'}</span>
              </div>
              <dl className="kv od-section">
                <dt>Khách hàng</dt><dd style={{ fontWeight: 500 }}>{o.firstName} {o.lastName}</dd>
                <dt>Email</dt><dd>{o.email}</dd>
                <dt>Địa chỉ</dt><dd>{o.address1}<br />{o.city}, {o.state} {o.zip}<br />{o.country}</dd>
                <dt>Giao hàng</dt><dd>{o.shippingMethod === 'Express' ? 'Giao nhanh' : o.shippingMethod === 'Standard' ? 'Tiêu chuẩn' : o.shippingMethod}</dd>
                <dt>Xưởng in</dt><dd>{o.supplier ?? 'Chưa chọn xưởng'}</dd>
                {o.trackingNumber && <><dt>Mã vận đơn</dt><dd><div className="mono">{o.carrier ? `${o.carrier} · ` : ''}{o.trackingNumber}</div>{o.trackingUrl && <a className="link" style={{ fontSize: 12.5, display: 'inline-block', marginTop: 4 }} href={o.trackingUrl} target="_blank" rel="noreferrer">Mở trang theo dõi ↗</a>}</dd></>}
                {o.note && <><dt>Ghi chú</dt><dd style={{ whiteSpace: 'pre-wrap', background: 'var(--ops-subtle)', padding: '6px 8px', borderRadius: 6, border: '1px solid var(--ops-line)' }}>{o.note}</dd></>}
              </dl>
            </section>

            <section className="panel">
              <div className="hd"><h2 className="sub-h">Công cụ xử lý</h2></div>
              <div className="od-section" style={{ display: 'grid', gap: 8 }}>
                <Button variant="secondary" className="w-full" onClick={() => download(`/api/admin/orders/${o.id}/supplier-file`, `${o.code}-supplier.csv`).then(() => toast('Đã tải tệp cho xưởng')).catch((e) => toast(errText(e), 'warn'))}>Tải tệp cho xưởng (.csv)</Button>
                {!o.locked && <Button variant="secondary" className="w-full" onClick={() => setModal('recheck')}>Kiểm tra lại đơn tự động</Button>}
              </div>
            </section>
          </aside>
        </div>
      </div>

      {modal === 'status' && (
        <Confirm title={`Đổi trạng thái ${o.code}`} danger={to === 'Cancelled' || to === 'Refunded'} confirmLabel="Lưu trạng thái" onClose={() => setModal(null)}
          onConfirm={async () => { if (!statusChoices.includes(to)) throw new Error('Vui lòng chọn trạng thái hợp lệ.'); await api(`/api/admin/orders/${o.id}/status`, { body: { status: to, ...(to === 'Shipped' ? track : {}) } }); toast(`${o.code} → ${STATUS_VN[to] ?? to}`); refresh() }}>
          <div className="grid gap-3">
            <Field label="Trạng thái mới"><Select value={to} onChange={setTo} options={statusChoices.map((s) => ({ value: s, label: STATUS_VN[s] ?? s, tone: STATUS_TONE[s] ?? 'off' }))} /></Field>
            {to === 'Shipped' && <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Hãng vận chuyển"><input className="inp" value={track.carrier} onChange={(e) => setTrack({ ...track, carrier: e.target.value })} /></Field>
                <Field label="Mã vận đơn"><input className="inp" value={track.trackingNumber} onChange={(e) => setTrack({ ...track, trackingNumber: e.target.value })} /></Field>
              </div>
              <Field label="Link theo dõi (tuỳ chọn)"><input className="inp" placeholder="https://tools.usps.com/..." value={track.trackingUrl} onChange={(e) => setTrack({ ...track, trackingUrl: e.target.value })} /></Field>
            </div>}
            <p className="muted" style={{ fontSize: 13 }}>{to === 'Shipped' ? 'Khách nhận thư thông báo giao hàng kèm mã vận đơn.' : to === 'Cancelled' || to === 'Refunded' ? 'Khách nhận thư thông báo. Thao tác được ghi vào lịch sử.' : 'Thao tác được ghi vào lịch sử.'}</p>
          </div>
        </Confirm>
      )}
      {modal === 'send' && (
        <Confirm title={`Gửi ${o.code} sang ${o.supplier}?`} confirmLabel="Gửi xưởng" onClose={() => setModal(null)}
          body="Từ lúc này đơn bị khoá: khách và nhân viên không sửa được nữa. Hệ thống tải về file theo định dạng xưởng."
          onConfirm={async () => { if (!canSend) throw new Error('Đơn chưa đủ điều kiện gửi xưởng.'); const r = await api<{ file: string }>(`/api/admin/orders/${o.id}/send`, { method: 'POST' }); saveBlob(new Blob([r.file], { type: 'text/csv' }), `${o.code}-supplier.csv`); toast(`Đã gửi ${o.code} sang xưởng`); refresh() }} />
      )}
      {modal === 'recheck' && (
        <Confirm title="Chạy lại kiểm tra tự động?" confirmLabel="Kiểm tra" onClose={() => setModal(null)} body="Kiểm tra màu, kích cỡ, mã sản phẩm, liên kết xưởng, địa chỉ và tệp in. Vấn đề mới sẽ được ghi nhận kèm phương án đề xuất."
          onConfirm={async () => { await api(`/api/admin/orders/${o.id}/recheck`, { method: 'POST' }); toast('Đã kiểm tra lại'); refresh() }} />
      )}
      {modal === 'edit' && (
        <EditModal o={o} edit={edit} setEdit={setEdit} suppliers={meta.data?.suppliers ?? []} onClose={() => setModal(null)} onSaved={() => { toast('Đã lưu đơn'); refresh() }} />
      )}
      {modal === 'refund' && (
        <RefundModal o={o} remainingCents={remainingRefundCents} onClose={() => setModal(null)} onRefunded={(msg) => { toast(msg); refresh() }} />
      )}
    </>
  )
}

function RefundModal({ o, remainingCents, onClose, onRefunded }: { o: Detail; remainingCents: number; onClose: () => void; onRefunded: (msg: string) => void }) {
  const [mode, setMode] = useState<'full' | 'partial'>('full')
  const [amountUsd, setAmountUsd] = useState((remainingCents / 100).toFixed(2))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const parsedCents = mode === 'full' ? remainingCents : Math.round((Number(amountUsd) || 0) * 100)
  const valid = parsedCents > 0 && parsedCents <= remainingCents

  async function submit() {
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ stripeRefundId?: string; status: string; amountCents: number }>(`/api/admin/orders/${o.id}/refund`, {
        body: { amountCents: parsedCents, reason: reason.trim() || null },
      })
      onRefunded(`Đã tạo hoàn tiền Stripe ${usd(r.amountCents / 100)} (${r.status})`)
      onClose()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`Hoàn tiền Stripe · ${o.code}`}
      onClose={() => { if (!busy) onClose() }}
      footer={(
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Huỷ</Button>
          <Button variant="primary" disabled={busy || !valid} onClick={() => void submit()}>
            {busy ? 'Đang gửi Stripe…' : `Hoàn ${usd(Math.max(0, parsedCents) / 100)}`}
          </Button>
        </>
      )}
    >
      <div className="grid gap-3">
        <p className="muted" style={{ fontSize: 13 }}>
          Số tiền tối đa còn có thể hoàn cho đơn này: <strong className="mono">{usd(remainingCents / 100)}</strong>
        </p>
        <div className="row" style={{ gap: 8 }}>
          <Button type="button" size="sm" variant={mode === 'full' ? 'primary' : 'secondary'} onClick={() => setMode('full')}>
            Hoàn toàn phần ({usd(remainingCents / 100)})
          </Button>
          <Button type="button" size="sm" variant={mode === 'partial' ? 'primary' : 'secondary'} onClick={() => setMode('partial')}>
            Hoàn một phần
          </Button>
        </div>
        {mode === 'partial' && (
          <Field label="Số tiền hoàn (USD)" hint={`Tối đa ${usd(remainingCents / 100)}`}>
            <input className="inp mono" type="number" step="0.01" min="0.01" max={(remainingCents / 100).toFixed(2)} value={amountUsd} onChange={(e) => setAmountUsd(e.target.value)} />
          </Field>
        )}
        <Field label="Lý do hoàn tiền (tuỳ chọn)">
          <input className="inp" maxLength={200} placeholder="Khách huỷ trước khi in / lỗi sản xuất…" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {error && <div className="err-msg" role="alert">{error}</div>}
      </div>
    </Modal>
  )
}

type EditState = { address1: string; city: string; state: string; zip: string; shippingMethod: string; note: string; supplierId: number; lines: Record<number, number> }
function EditModal({ o, edit, setEdit, suppliers, onClose, onSaved }: { o: Detail; edit: EditState; setEdit: (e: EditState) => void; suppliers: { id: number; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [confirm, setConfirm] = useState(false)
  return confirm ? (
    <Confirm title={`Lưu thay đổi cho ${o.code}?`} confirmLabel="Lưu" onClose={onClose} body="Mọi thay đổi được ghi vào lịch sử và đơn được kiểm tra tự động lại."
      onConfirm={async () => {
        const lines = o.lines.filter((l) => edit.lines[l.id] !== l.variantId).map((l) => ({ lineId: l.id, variantId: edit.lines[l.id] }))
        const addrChanged = edit.address1 !== o.address1 || edit.city !== o.city || edit.state !== o.state || edit.zip !== o.zip
        await api(`/api/admin/orders/${o.id}`, { method: 'PATCH', body: {
          address: addrChanged ? { address1: edit.address1, city: edit.city, state: edit.state, zip: edit.zip } : null,
          shippingMethod: edit.shippingMethod !== o.shippingMethod ? edit.shippingMethod : null, note: edit.note !== (o.note ?? '') ? edit.note : null,
          supplierId: edit.supplierId && edit.supplierId !== o.supplierId ? edit.supplierId : null, lines,
        } })
        onSaved()
      }} />
  ) : (
    <Modal title={`Sửa đơn ${o.code}`} onClose={onClose} wide footer={<><Button variant="secondary" onClick={onClose}>Huỷ</Button><Button variant="primary" onClick={() => setConfirm(true)}>Tiếp tục</Button></>}>
      <div className="grid gap-3">
        <Field label="Địa chỉ"><input className="inp" value={edit.address1} onChange={(e) => setEdit({ ...edit, address1: e.target.value })} /></Field>
        <div className="grid gap-3" style={{ gridTemplateColumns: '2fr 1fr 1fr' }}>
          <Field label="Thành phố"><input className="inp" value={edit.city} onChange={(e) => setEdit({ ...edit, city: e.target.value })} /></Field>
          <Field label="Bang"><input className="inp" maxLength={2} value={edit.state} onChange={(e) => setEdit({ ...edit, state: e.target.value })} /></Field>
          <Field label="Mã bưu chính"><input className="inp" value={edit.zip} onChange={(e) => setEdit({ ...edit, zip: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Dịch vụ giao hàng"><Select value={edit.shippingMethod} onChange={(v) => setEdit({ ...edit, shippingMethod: v })} options={[{ value: 'Standard', label: 'Tiêu chuẩn' }, { value: 'Express', label: 'Giao nhanh', tone: 'info' }]} /></Field>
          <Field label="Xưởng"><Select value={String(edit.supplierId)} onChange={(v) => setEdit({ ...edit, supplierId: Number(v) })} options={suppliers.map((s) => ({ value: String(s.id), label: s.name }))} /></Field>
        </div>
        {o.lines.map((l) => (
          <Field key={l.id} label={`Biến thể · ${l.productName}`}><Select value={String(edit.lines[l.id])} onChange={(v) => setEdit({ ...edit, lines: { ...edit.lines, [l.id]: Number(v) } })}
            options={l.variantOptions.map((v) => ({ value: String(v.id), label: `${v.label} · ${usd(v.price)}` }))} /></Field>
        ))}
        <Field label="Ghi chú"><textarea className="inp" rows={2} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

function fmt(s?: string) {
  if (!s) return '—'
  try { return JSON.stringify(JSON.parse(s), null, 1).replace(/[{}"[\],]/g, '').replace(/\n\s*\n/g, '\n').trim() } catch { return s }
}

function Related({ orderId, codes }: { orderId: number; codes: string[] }) {
  const q = useQuery({ queryKey: ['exceptions', 'order-related'], queryFn: () => api<{ id: number; orderId: number; orderCode: string; code: string; detail: string }[]>('/api/admin/exceptions?status=open'), enabled: codes.length > 0 })
  const items = (q.data ?? []).filter((e) => e.orderId !== orderId && codes.includes(e.code))
  const orders = Array.from(new Map(items.map((e) => [e.orderId, e])).values())
  return <div className="od-section">{codes.length === 0 ? <p className="muted">Đơn này không có vấn đề đang mở.</p> : q.isPending ? <Skeleton rows={3} /> : q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : orders.length === 0 ? <p className="muted">Không có đơn cùng vấn đề trong danh sách đang mở.</p> : <><p className="muted" style={{ marginBottom: 12 }}>Các đơn có cùng loại vấn đề trong danh sách đang mở (tối đa 300 vấn đề gần hạn nhất).</p>{orders.map((e) => <div key={e.orderId} className="between flex-wrap" style={{ gap: 12, minHeight: 52, borderBottom: '1px solid var(--ops-line)' }}><Link className="mono link" to={`/ops/orders/${e.orderId}`}>{e.orderCode}</Link><span className={`tag ${EXCEPTION_TONE[e.code] ?? 'warn'}`}>{EXCEPTION_VN[e.code] ?? 'Vấn đề cần kiểm tra'}</span><Link className="link" to={`/ops/exceptions?id=${e.id}`}>Xem phương án</Link></div>)}</>}</div>
}
