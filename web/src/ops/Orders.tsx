import { Fragment, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, download, qs, saveBlob } from '../lib/api'
import { left, num, placedAt, timeVN, usd, useNow } from '../lib/format'
import { EXCEPTION_CODES } from '../lib/types'
import { Badge, Button, Checkbox, Confirm, EmptyState, ErrorState, Input, Modal, PageHeader, Pagination, Skeleton, Table, Tabs, errText, useToast } from './ui'
import { EXCEPTION_TONE, EXCEPTION_VN, Field, STATUS_TONE, STATUS_VN, useMeta } from './common'
import { Select } from './ui'
import './orders.css'
import { exportSelectedOrders } from './orders-csv'
import { useAuth } from '../lib/auth'
import LineItem, { CopyBtn, type Line } from './LineItem'

interface Row {
  id: number; code: string; name: string; email: string; status: string; total: number; placedAt: string; editableUntil: string; channel: string
  supplier?: string; carrier?: string | null; trackingNumber?: string | null; trackingUrl?: string | null; shippingMethod: string; discountCode?: string; staffNote?: string; note?: string; isStripeOrder?: boolean; allowed: string[]; checks: string[]; hasChat: boolean; lines: Line[]
}
interface Page { items: Row[]; total: number; page: number; pageSize: number; counts: Record<string, number>; updatedAt: string; approvable: number }

const TABS: [string, string, string][] = [
  ['all', 'Tất cả', 'ink'], ['NeedReview', 'Chờ duyệt', 'warn'], ['Exception', 'Cần xử lý', 'danger'], ['Pending', 'Chờ gửi xưởng', 'warn'],
  ['SentToSupplier', 'Đang sản xuất', 'info'], ['Shipped', 'Đang giao', 'ok'], ['Delivered', 'Đã giao', 'ok'], ['CancelledRefunded', 'Huỷ / Hoàn', 'off'],
]
const RANGES: [string, string][] = [['', 'Mọi ngày'], ['today', 'Hôm nay'], ['yesterday', 'Hôm qua'], ['7', '7 ngày qua'], ['30', '30 ngày qua']]
const PILL: Record<string, string> = { Exception: 'danger', NeedReview: 'warn', Paid: 'ok', Pending: 'warn', SentToSupplier: 'sup', Shipped: 'ok', Delivered: 'ok', Cancelled: 'off', Refunded: 'off' }
const LOCKED = ['SentToSupplier', 'Shipped', 'Delivered', 'Cancelled', 'Refunded']
const isApprovable = (order: Row) => order.status === 'NeedReview' && order.checks.length === 0 && !order.lines.some((line) => line.missingDesign)

function range(v?: string): { from?: string; to?: string } {
  const d = (n: number) => { const x = new Date(); x.setDate(x.getDate() - n); return x.toISOString().slice(0, 10) }
  if (v === 'today') return { from: d(0) }
  if (v === 'yesterday') return { from: d(1), to: d(1) }
  if (v === '7' || v === '30') return { from: d(Number(v) - 1) }
  return {}
}

export default function Orders() {
  const [sp, setSp] = useSearchParams()
  const nav = useNavigate()
  const location = useLocation()
  const detail = (id: number) => nav(`/ops/orders/${id}`, { state: { from: location.pathname + location.search } })
  const qc = useQueryClient()
  const toast = useToast()
  const { user } = useAuth()
  const meta = useMeta()
  const now = useNow()
  const p = Object.fromEntries(sp.entries()) as Record<string, string>
  const status = p.status ?? 'all'
  const page = /^\d+$/.test(p.page ?? '') && Number.isSafeInteger(Number(p.page)) ? Math.max(1, Number(p.page)) : 1
  const pageSize = [20, 50, 100].includes(Number(p.pageSize)) ? Number(p.pageSize) : 20
  const sort = p.sort ?? 'date_desc'
  // A draft belongs to one history entry, not to an in-flight render. Discard it
  // synchronously on submit: a fast POP may cancel the intermediate URL render.
  const [searchDraft, setSearchDraft] = useState<{ key: string; value: string } | null>(null)
  const search = searchDraft?.key === location.key ? searchDraft.value : (p.q ?? '')
  const setSearch = (value: string) => setSearchDraft({ key: location.key, value })
  const [sel, setSel] = useState<number[]>([])
  const [menu, setMenu] = useState<{ id: number; x: number; y: number; above: boolean } | null>(null)
  const [lastLocationKey, setLastLocationKey] = useState(location.key)
  if (lastLocationKey !== location.key) {
    setLastLocationKey(location.key)
    setSel([])
    setMenu(null)
  }
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null)
  const exportBusy = useRef(false)
  const [open, setOpen] = useState<Record<number, boolean>>({})
  const [expandAll, setExpandAll] = useState(() => { try { return localStorage.getItem('tr_expand') === '1' } catch { return false } })
  const [showFilter, setShowFilter] = useState(!!(p.supplier || p.ex))
  const [modal, setModal] = useState<null | { kind: 'send' } | { kind: 'approve'; scope: 'selected'; ids: number[]; skipped: number; label: string } | { kind: 'approve'; scope: 'all'; count: number; label: string } | { kind: 'status'; row: Row; to: string }>(null)
  const [track, setTrack] = useState({ carrier: 'USPS', trackingNumber: '' })
  const menuRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const canAct = user?.role === 'Admin' || user?.role === 'Fulfill' || user?.role === 'Ops'

  const set = (k: string, v?: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); if (k !== 'page') n.delete('page'); setSearchDraft(null); setSp(n); setSel([]); setMenu(null) }
  const params = { status, supplierId: p.supplier, exceptionCode: p.ex, ...range(p.date), q: p.q, sort }
  const q = useQuery({ queryKey: ['orders', params, page, pageSize], queryFn: () => api<Page>(`/api/admin/orders${qs({ ...params, page, pageSize })}`), placeholderData: keepPreviousData, refetchInterval: 30_000 })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['orders'] }); qc.invalidateQueries({ queryKey: ['meta'] }); qc.invalidateQueries({ queryKey: ['exceptions'] }) }

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? '')) { e.preventDefault(); searchRef.current?.focus() } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  useEffect(() => { try { localStorage.setItem('tr_expand', expandAll ? '1' : '0') } catch { /* ignore */ } }, [expandAll])
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return
      setMenu(null)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null) }
    window.addEventListener('click', close)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  const d = q.data
  const all = d?.counts ? Object.values(d.counts).reduce((a, b) => a + b, 0) : 0
  const countOf = (k: string) => (k === 'all' ? all : k === 'CancelledRefunded' ? (d?.counts.Cancelled ?? 0) + (d?.counts.Refunded ?? 0) : d?.counts[k] ?? 0)
  const selected = q.isPlaceholderData || q.isError ? [] : d?.items.filter((o) => sel.includes(o.id)) ?? []
  useEffect(() => {
    if (!d || q.isPlaceholderData || q.isError) return
    const lastPage = Math.max(1, Math.ceil(d.total / pageSize))
    if (page > lastPage) {
      const next = new URLSearchParams(sp)
      next.set('page', String(lastPage))
      setSp(next, { replace: true })
    }
  }, [d, page, pageSize, q.isPlaceholderData, q.isError, sp, setSp])
  const sendable = selected.filter((o) => ['Pending', 'NeedReview'].includes(o.status) && o.checks.length === 0)
  const approvableSelected = selected.filter(isApprovable)
  const exportSelected = async () => {
    if (exportBusy.current || selected.length === 0) return
    exportBusy.current = true
    setExportProgress({ done: 0, total: selected.length })
    try {
      // API has no IDs filter: export each exact code using the existing endpoint.
      const result = await exportSelectedOrders(selected.map(o => o.code),
        code => api<string>(`/api/admin/orders/export.csv${qs({ q: code })}`),
        (done, total) => setExportProgress({ done, total }))
      if (result.csv) saveBlob(new Blob([result.csv], { type: 'text/csv;charset=utf-8' }), 'orders-selected.csv')
      toast(`Đã xuất ${result.exported}/${selected.length} đơn${result.failed.length ? ` · ${result.failed.map(x => `${x.code}: ${errText(x.error)}`).join('; ')}` : ''}`, result.failed.length ? 'warn' : 'ok')
    } finally { exportBusy.current = false; setExportProgress(null) }
  }
  const isOpen = (id: number) => open[id] ?? expandAll
  const sortBtn = (key: string, label: string) => {
    const on = sort.startsWith(key)
    const dir = sort.endsWith('asc') ? 'asc' : 'desc'
    return <button className="row" style={{ gap: 4, color: on ? 'var(--ops-ink)' : undefined }} onClick={() => set('sort', on && dir === 'desc' ? `${key}_asc` : `${key}_desc`)}>{label}<span className="faint" style={{ fontSize: 11 }}>{on ? (dir === 'asc' ? '↑' : '↓') : '⇅'}</span></button>
  }

  return (
    <>
      <div className="page orders-page">

        <PageHeader title="Đơn hàng" description={d ? `Cập nhật ${timeVN(d.updatedAt)}` : 'Quản lý và xử lý đơn hàng'} actions={<>
          <Button onClick={() => download(`/api/admin/orders/export.csv${qs(params)}`, 'orders.csv').catch((e) => toast(errText(e), 'warn'))}>Xuất CSV</Button>
          {canAct && d && d.approvable > 0 && <Button variant="primary" disabled={q.isPlaceholderData} onClick={() => setModal({ kind: 'approve', scope: 'all', count: d.approvable, label: `Duyệt nhanh tối đa ${d.approvable} đơn đủ điều kiện?` })}>Duyệt nhanh ({d.approvable})</Button>}
        </>} />
        <Tabs label="Trạng thái đơn hàng" value={status} onChange={(k) => set('status', k === 'all' ? undefined : k)} items={TABS.map(([value, label]) => ({ value, label, count: num(countOf(value)) }))} />

        <div className="between flex-wrap" style={{ margin: '16px 0', rowGap: 10 }}>
          <form className="row orders-search" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); set('q', search.trim() || undefined) }}>
            <Input ref={searchRef} type="search" kbd="/" placeholder="Tìm mã đơn, email, SKU…" aria-label="Tìm đơn hàng" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Button type="submit" size="icon" aria-label="Tìm">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            </Button>
            <Button aria-label="Bộ lọc" aria-expanded={showFilter || !!(p.supplier || p.ex)} onClick={() => setShowFilter((x) => !x)}>Bộ lọc</Button>
            {p.q && <button type="button" className="link muted" style={{ fontSize: 12.5 }} onClick={() => { setSearch(''); set('q') }}>Xoá “{p.q}”</button>}
          </form>
          <div className="row flex-wrap" style={{ gap: 8 }}>
            <Select style={{ minWidth: 150 }} value={p.date ?? ''} onChange={(v) => set('date', v)} aria-label="Khoảng ngày" options={RANGES.map(([v, l]) => ({ value: v, label: l }))} />
            <Select style={{ minWidth: 152 }} aria-label="Sắp xếp đơn hàng" value={sort} onChange={(v) => set('sort', v)}
              options={[
                { value: 'date_desc', label: 'Mới nhất' },
                { value: 'date_asc', label: 'Cũ nhất' },
                { value: 'code_desc', label: 'Mã giảm dần' },
                { value: 'code_asc', label: 'Mã tăng dần' },
                { value: 'items_desc', label: 'Nhiều SP nhất' },
              ]} />

          </div>
        </div>

        {(showFilter || p.supplier || p.ex) && (
          <div className="orders-filters">
            <Field label="Xưởng"><Select style={{ width: 200 }} value={p.supplier ?? ''} onChange={(v) => set('supplier', v)}
              options={[{ value: '', label: 'Tất cả' }, ...(meta.data?.suppliers.map((s) => ({ value: String(s.id), label: s.name, tone: (s.isActive ? 'ok' : 'off') as 'ok' | 'off' })) ?? [])]} /></Field>
            <Field label="Loại vấn đề"><Select style={{ width: 230 }} value={p.ex ?? ''} onChange={(v) => set('ex', v)}
              options={[{ value: '', label: 'Tất cả' }, ...EXCEPTION_CODES.map((c) => ({ value: c, label: EXCEPTION_VN[c] ?? c, tone: EXCEPTION_TONE[c] ?? 'warn' }))]} /></Field>
            {(p.supplier || p.ex) && <Button variant="ghost" size="sm" onClick={() => { const n = new URLSearchParams(sp); n.delete('supplier'); n.delete('ex'); n.delete('page'); setSp(n); setSel([]) }}>Xoá bộ lọc</Button>}
          </div>
        )}

        {exportProgress && <div role="status" aria-live="polite">Đang xuất CSV {exportProgress.done}/{exportProgress.total}…</div>}
        {selected.length > 0 && <div className="ops-selection-bar" role="region" aria-label="Thao tác hàng loạt"><strong>{selected.length} đơn đã chọn</strong><Button variant="ghost" size="sm" onClick={() => setSel([])}>Bỏ chọn</Button><Button size="sm" loading={!!exportProgress} onClick={exportSelected}>Xuất CSV đã chọn ({selected.length})</Button>{canAct && sendable.length > 0 && <Button size="sm" onClick={() => setModal({ kind: 'send' })}>Gửi xưởng ({sendable.length})</Button>}{canAct && <>
          <Button size="sm" disabled={q.isPlaceholderData || approvableSelected.length === 0} onClick={() => setModal({ kind: 'approve', scope: 'selected', ids: approvableSelected.map((o) => o.id), skipped: selected.length - approvableSelected.length, label: `Duyệt ${approvableSelected.length} đơn đủ điều kiện?` })}>Duyệt {approvableSelected.length} đơn đủ điều kiện</Button>
          {approvableSelected.length === 0 && <span>Không có đơn đủ điều kiện duyệt</span>}
        </>}</div>}
        <div className="between orders-table-tools"><span className="muted">{d ? `${num(d.total)} đơn hàng` : 'Danh sách đơn hàng'}</span><label className="row ord-expand-toggle"><Checkbox label="Hiện sản phẩm" checked={expandAll} onCheckedChange={(v) => { setExpandAll(v); setOpen({}) }} />Hiện sản phẩm</label></div>
        {q.isPending ? <Skeleton rows={8} /> : q.isError ? <ErrorState title="Không tải được đơn hàng" error={q.error} retry={() => q.refetch()} /> : d!.items.length === 0 ? (
          <EmptyState title="Không có đơn nào" action={<Button onClick={() => { setSearch(''); setSel([]); setSp(new URLSearchParams()) }}>Xoá bộ lọc</Button>}>Thử đổi tab trạng thái, khoảng ngày hoặc bộ lọc.</EmptyState>
        ) : (
          <div style={{ opacity: q.isFetching ? 0.75 : 1 }} aria-busy={q.isFetching}>
              <Table className="orders-table" aria-label="Danh sách đơn hàng">
                <thead><tr>
                  <th style={{ width: 36 }}><Checkbox disabled={q.isPlaceholderData} checked={selected.length > 0 && selected.length === d!.items.length} mixed={selected.length > 0 && selected.length < d!.items.length} onCheckedChange={(v) => setSel(v ? d!.items.map((o) => o.id) : [])} label="Chọn tất cả trên trang" /></th>
                  <th>{sortBtn('code', 'Đơn')}</th><th>{sortBtn('date', 'Ngày')}</th><th>Kênh</th><th>{sortBtn('items', 'Sản phẩm')}</th><th>Giao hàng</th>
                  <th>Trạng thái</th><th className="num ops-num">Tổng</th><th>Ghi chú</th>
                </tr></thead>
                <tbody>
                  {d!.items.map((o) => {
                    const items = o.lines.reduce((a, l) => a + l.qty, 0)
                    const missing = o.lines.filter((l) => l.missingDesign).length
                    const lft = Number.isFinite(Date.parse(o.editableUntil)) ? left(o.editableUntil, now) : null
                    const locked = LOCKED.includes(o.status)
                    const expanded = isOpen(o.id)
                    return (
                      <Fragment key={o.id}>
                        <tr className={`ord-row ${expanded ? 'is-expanded' : ''}`} aria-selected={sel.includes(o.id)}>
                          <td><Checkbox disabled={q.isPlaceholderData} label={`Chọn đơn ${o.code}`} checked={sel.includes(o.id)} onCheckedChange={(v) => setSel((s) => (v ? [...new Set([...s, o.id])] : s.filter((x) => x !== o.id)))} /></td>
                          <td>
                            <div className="row" style={{ gap: 5 }}><button className="mono ops-code-link" onClick={() => detail(o.id)}>{o.code}</button><CopyBtn text={o.code} /></div>
                            <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>{o.name}</div>
                          </td>
                          <td className="wrap" style={{ fontSize: 13 }}>
                            <div className="mono">{placedAt(o.placedAt)}</div>
                            {!locked && lft && <div className="ok" style={{ fontSize: 11.5, marginTop: 2 }}>còn {lft}</div>}
                          </td>
                          <td><Badge plain>{o.channel === 'web' ? 'Web' : o.channel}</Badge></td>
                          <td className="wrap">
                            <button className={`ord-items-btn ${expanded ? 'is-open' : ''}`} onClick={() => setOpen((x) => ({ ...x, [o.id]: !expanded }))} aria-expanded={expanded}>
                              <span>{items} sản phẩm</span>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                            </button>
                            {missing > 0 && <div className="danger" style={{ fontSize: 11.5, fontWeight: 500, marginTop: 2 }}>{missing} thiếu file</div>}
                          </td>
                          <td className="wrap" style={{ fontSize: 13 }}>
                            <div>{o.shippingMethod === 'Express' ? 'Giao nhanh' : 'Tiêu chuẩn'}</div>
                            {o.supplier && <div style={{ marginTop: 3 }}><Badge plain tone="off">{o.supplier}</Badge></div>}
                          </td>
                          <td style={{ position: 'relative' }}>
                            <button className={`st-pill ${PILL[o.status] ?? 'off'}`} disabled={q.isPlaceholderData || !canAct || o.allowed.length === 0} onClick={(e) => {
                              e.stopPropagation()
                              const r = e.currentTarget.getBoundingClientRect()
                              const menuH = o.allowed.length * 38 + 44
                              const above = window.innerHeight - r.bottom < menuH + 16 && r.top > menuH + 16
                              const x = Math.max(12, Math.min(r.left, window.innerWidth - 224))
                              const y = above ? r.top - 6 : r.bottom + 6
                              setMenu(menu?.id === o.id ? null : { id: o.id, x, y, above })
                            }}>
                              {STATUS_VN[o.status] ?? o.status}{canAct && o.allowed.length > 0 && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>}</button>
                            {menu?.id === o.id && createPortal(
                              <div ref={menuRef} className={`ops-pop-menu ${menu.above ? 'is-above' : ''}`} role="menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
                                <div className="ops-pop-menu-hd">Chuyển trạng thái</div>
                                {o.allowed.filter((s) => !(o.isStripeOrder && s === 'Refunded')).map((s) => (
                                  <button key={s} role="menuitem" className={`ops-pop-menu-item ${s === 'Cancelled' || s === 'Refunded' ? 'is-danger-item' : ''}`} onClick={() => { setMenu(null); setTrack({ carrier: 'USPS', trackingNumber: '' }); setModal({ kind: 'status', row: o, to: s }) }}>
                                    <span className={`ui-select-dot ${STATUS_TONE[s] ?? 'off'}`} aria-hidden="true" />
                                    <span>{STATUS_VN[s] ?? s}</span>
                                  </button>
                                ))}
                                {o.isStripeOrder && o.allowed.includes('Refunded') && (
                                  <button role="menuitem" className="ops-pop-menu-item is-danger-item" onClick={() => { setMenu(null); detail(o.id) }}>
                                    <span className="ui-select-dot off" aria-hidden="true" />
                                    <span>Hoàn tiền Stripe…</span>
                                  </button>
                                )}
                              </div>,
                              document.body,
                            )}
                            <div className="orders-row-action">
                            {canAct && isApprovable(o)
                              ? <Button size="sm" disabled={q.isPlaceholderData} onClick={() => setModal({ kind: 'approve', scope: 'selected', ids: [o.id], skipped: 0, label: `Duyệt đơn ${o.code}?` })}>Duyệt</Button>
                              : o.status === 'Pending' && canAct
                                ? <Button size="sm" disabled={q.isPlaceholderData} onClick={() => { setSel([o.id]); setModal({ kind: 'send' }) }}>Gửi xưởng</Button>
                                : o.checks.length > 0
                                  ? <Button variant="ghost" size="sm" onClick={() => nav(`/ops/exceptions`)}>Xử lý</Button>
                                  : o.status === 'SentToSupplier'
                                    ? <Button variant="ghost" size="sm" onClick={() => nav(`/ops/shipments?q=${encodeURIComponent(o.code)}`)}>Vận đơn</Button>
                                    : null}
                            </div>
                          </td>
                          <td className="num ops-num" style={{ fontWeight: 600 }}>{usd(o.total)}</td>
                          <td><NoteCell id={o.id} value={o.staffNote} onSaved={refresh} /></td>
                        </tr>
                        {expanded && (
                          <tr className="ord-exp"><td colSpan={9}>
                            <div className="ord-exp-inner">
                              {o.lines.map((l) => <LineItem key={l.id} orderId={o.id} line={l} supplier={l.supplierName ?? o.supplier} canEdit={canAct && !locked} onChanged={refresh} />)}
                            </div>
                          </td></tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </Table>
          </div>
        )}
        {d && <Pagination page={page} pageSize={pageSize} total={d.total} disabled={q.isPlaceholderData}
          onPageChange={(v) => set('page', String(v))} onPageSizeChange={(v) => set('pageSize', String(v))} />}
      </div>

      {modal?.kind === 'approve' && <Confirm title={modal.label} confirmLabel="Duyệt" onClose={() => setModal(null)}
        body={modal.scope === 'selected' ? <>Duyệt {modal.ids.length} đơn đủ điều kiện và chuyển sang chờ gửi xưởng.{modal.skipped > 0 && <p style={{ marginTop: 10 }}>{modal.skipped} đơn không đủ điều kiện sẽ bị bỏ qua: không còn chờ duyệt, có vấn đề mở, thiếu file in hoặc không còn trong trang hiện tại. Chỉ các đơn đủ điều kiện được gửi để duyệt.</p>}</> : `Kiểm tra tối đa ${modal.count} đơn đang chờ duyệt, chưa có vấn đề mở trên toàn bộ danh sách; không phụ thuộc tab, tìm kiếm hay trang hiện tại. Đơn thiếu file in sẽ bị bỏ qua. Kết quả sẽ hiển thị số đơn thực sự được duyệt.`}
        onConfirm={async () => {
          // Empty IDs mean "all" to this API, never an empty selection.
          if (modal.scope === 'selected' && modal.ids.length === 0) return
          const r = await api<{ code: string; ok: boolean; error?: string }[]>('/api/admin/orders/approve', { body: { ids: modal.scope === 'all' ? [] : modal.ids } })
          const ok = r.filter((x) => x.ok).length
          toast(`Đã duyệt ${ok}/${r.length} đơn${ok < r.length ? ` · ${r.filter((x) => !x.ok).map((x) => `${x.code}: ${x.error}`).join(', ')}` : ''}`, ok === r.length ? 'ok' : 'warn')
          setSel([])
          refresh()
        }} />}
      {modal?.kind === 'status' && <Confirm danger={modal.to === 'Cancelled' || modal.to === 'Refunded'} title={`${modal.row.code}: ${STATUS_VN[modal.row.status] ?? modal.row.status} → ${STATUS_VN[modal.to] ?? modal.to}`} confirmLabel="Đổi trạng thái" onClose={() => setModal(null)}
        body={modal.to === 'Cancelled' || modal.to === 'Refunded' ? 'Khách sẽ nhận email thông báo. Thao tác được ghi log.' : 'Thao tác được ghi log.'}
        onConfirm={async () => { await api(`/api/admin/orders/${modal.row.id}/status`, { body: { status: modal.to, ...(modal.to === 'Shipped' ? track : {}) } }); toast(`${modal.row.code} → ${STATUS_VN[modal.to] ?? modal.to}`); refresh() }}>
        {modal.to === 'Shipped' && <div className="grid grid-cols-2 gap-3" style={{ marginTop: 12 }}>
          <Field label="Hãng vận chuyển"><Input value={track.carrier} onChange={(e) => setTrack({ ...track, carrier: e.target.value })} /></Field>
          <Field label="Mã vận đơn"><Input value={track.trackingNumber} onChange={(e) => setTrack({ ...track, trackingNumber: e.target.value })} /></Field></div>}
      </Confirm>}
      {modal?.kind === 'send' && <Confirm title={`Gửi ${sendable.length} đơn sang xưởng?`} confirmLabel="Gửi xưởng" onClose={() => setModal(null)}
        body={<>Sau khi gửi, đơn bị khoá. Hệ thống tải về file theo định dạng xưởng (kèm link file in Front/Back/Label).<div className="mono" style={{ marginTop: 10, fontSize: 12 }}>{sendable.map((o) => o.code).join(', ')}</div></>}
        onConfirm={async () => {
          const r = await api<{ results: { code: string; ok: boolean; error?: string }[]; file: string }>('/api/admin/orders/bulk-send', { body: { ids: sendable.map((o) => o.id) } })
          const ok = r.results.filter((x) => x.ok).length
          if (r.file) saveBlob(new Blob([r.file], { type: 'text/csv' }), `supplier-batch-${Date.now()}.csv`)
          toast(`Đã gửi ${ok}/${r.results.length} đơn${r.results.some((x) => !x.ok) ? ` · lỗi: ${r.results.filter((x) => !x.ok).map((x) => `${x.code} (${x.error})`).join(', ')}` : ''}`, ok === r.results.length ? 'ok' : 'warn')
          setSel([]); refresh()
        }} />}
    </>
  )
}

/** Đọc tối đa ba dòng; sửa toàn bộ nội dung trong modal dùng chung. */
function NoteCell({ id, value, onSaved }: { id: number; value?: string; onSaved: () => void }) {
  const [v, setV] = useState(value ?? '')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [overflow, setOverflow] = useState(false)
  const textRef = useRef<HTMLDivElement>(null)
  const toast = useToast()
  useEffect(() => {
    const text = textRef.current
    if (!text) return
    const measure = () => setOverflow(text.scrollHeight > parseFloat(getComputedStyle(text).lineHeight) * 3 + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(text)
    return () => observer.disconnect()
  }, [value])
  const close = () => { if (!saving) setEditing(false) }
  const save = async () => {
    if ((value ?? '') === v.trim()) { setEditing(false); return }
    setSaving(true)
    try {
      await api(`/api/admin/orders/${id}/note`, { method: 'PATCH', body: { staffNote: v } })
      onSaved()
      setEditing(false)
    } catch (e) { toast(errText(e), 'warn') }
    finally { setSaving(false) }
  }
  return <div className="orders-note">
    {value && <div ref={textRef} className={`orders-note-text ${expanded ? 'is-expanded' : ''}`}>{value}</div>}
    <div className="row orders-note-actions">
      {overflow && <button type="button" className="link" aria-expanded={expanded} onClick={() => setExpanded(x => !x)}>{expanded ? 'Thu gọn' : 'Xem thêm'}</button>}
      <button type="button" className="link muted" onClick={() => { setV(value ?? ''); setEditing(true) }}>{value ? 'Sửa ghi chú' : 'Thêm ghi chú'}</button>
    </div>
    {editing && <Modal title="Ghi chú nội bộ" onClose={close} footer={<>
      <Button disabled={saving} onClick={close}>Huỷ</Button>
      <Button variant="primary" loading={saving} onClick={save}>Lưu</Button>
    </>}>
      <textarea className="orders-note-editor" aria-label="Ghi chú nội bộ" value={v} maxLength={500} rows={8} disabled={saving} onChange={e => setV(e.target.value)} />
    </Modal>}
  </div>
}
