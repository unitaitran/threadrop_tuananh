import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, qs } from '../lib/api'
import { dateVN } from '../lib/format'
import { Button, Confirm, EmptyState as Empty, ErrorState, Skeleton as Loading, Modal, PageHeader, SearchInput, Tabs, errText, useToast } from './ui'
import { ListTable } from './ListTable'
import { Field, Select, useMeta } from './common'
import { CopyBtn } from './LineItem'
import { useAuth } from '../lib/auth'

interface ShipmentRow {
  id: number
  code: string
  customerName: string
  email: string
  channel: string
  supplierId?: number | null
  supplierName?: string | null
  orderStatus: string
  shipmentStatus: 'Processing' | 'Shipped' | 'Delivered'
  trackingNumber?: string | null
  carrier?: string | null
  trackingUrl?: string | null
  shippedAt?: string | null
  addedAt: string
  deliveredAt?: string | null
  total: number
  itemCount: number
}

interface ShipmentResp {
  items: ShipmentRow[]
  counts: { all: number; processing: number; shipped: number; delivered: number }
}

const TABS: [string, string, string][] = [
  ['all', 'Tất cả', 'ink'],
  ['Processing', 'Đang xử lý', 'warn'],
  ['Shipped', 'Đang giao', 'ok'],
  ['Delivered', 'Đã giao', 'ok'],
]

const STATUS_LABEL: Record<string, string> = { Processing: 'Đang xử lý', Shipped: 'Đang giao', Delivered: 'Đã giao' }
const STATUS_CLASS: Record<string, string> = { Processing: 'info', Shipped: 'ok', Delivered: 'ok' }
const CARRIERS = ['USPS', 'GOFO', 'UPS', 'FedEx', 'DHL', '17Track']

export default function Shipments() {
  const [sp, setSp] = useSearchParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const meta = useMeta()
  const { user } = useAuth()
  const canAct = user?.role === 'Admin' || user?.role === 'Fulfill' || user?.role === 'Ops'

  const status = sp.get('status') ?? 'all'
  const supplierId = sp.get('supplier') ?? ''
  const date = sp.get('date') ?? ''
  const sort = sp.get('sort') ?? 'added_desc'
  const qParam = sp.get('q') ?? ''
  const location = useLocation()
  const [draft, setDraft] = useState<{ key: string; value: string } | null>(null)
  const search = draft?.key === location.key ? draft.value : qParam
  const setSearch = (value: string) => setDraft({ key: location.key, value })
  const [simRow, setSimRow] = useState<ShipmentRow | null>(null)
  const [busyAll, setBusyAll] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [delivery, setDelivery] = useState<{ ids: number[]; selectedCount: number; clear: () => void } | null>(null)

  const set = (k: string, v?: string) => {
    const n = new URLSearchParams(sp)
    if (v) n.set(k, v)
    else n.delete(k)
    n.delete('shipmentsPage')
    setDraft(null)
    setSp(n)
  }

  const query = useQuery({
    queryKey: ['shipments', { q: qParam, supplierId, status, date, sort }],
    queryFn: () => api<ShipmentResp>(`/api/admin/shipments${qs({ q: qParam, supplierId, status: status === 'all' ? '' : status, date, sort })}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['shipments'] })
    qc.invalidateQueries({ queryKey: ['orders'] })
    qc.invalidateQueries({ queryKey: ['meta'] })
  }

  const d = query.data
  const countOf = (k: string) =>
    k === 'all' ? d?.counts.all ?? 0
      : k === 'Processing' ? d?.counts.processing ?? 0
        : k === 'Shipped' ? d?.counts.shipped ?? 0
          : d?.counts.delivered ?? 0

  const sortBtn = (key: 'shipped' | 'added', label: string) => {
    const on = sort.startsWith(key)
    const dir = sort.endsWith('asc') ? 'asc' : 'desc'
    return (
      <button className="row" style={{ gap: 4, color: on ? 'var(--color-ink)' : undefined }}
        onClick={() => set('sort', on && dir === 'desc' ? `${key}_asc` : `${key}_desc`)}>
        {label}
        <span className="faint" style={{ fontSize: 11 }}>{on ? (dir === 'asc' ? '↑' : '↓') : '⇅'}</span>
      </button>
    )
  }

  async function simulateAll() {
    if (busyAll) return
    setBusyAll(true)
    try {
      const r = await api<{ count: number }>('/api/admin/shipments/simulate-all', { method: 'POST' })
      toast(r.count > 0 ? `Đã giả lập xưởng trả mã vận đơn cho ${r.count} đơn` : 'Không có đơn đang xử lý')
      refresh()
    } catch (e) { toast(errText(e), 'warn') } finally { setBusyAll(false) }
  }

  async function deliverSelected() {
    if (!delivery || !canAct || bulkBusy) return
    setBulkBusy(true)
    const ids = delivery.ids.filter(id => query.data?.items.some(row => row.id === id && row.shipmentStatus === 'Shipped'))
    let ok = 0
    try {
      for (const id of ids) {
        try { await api(`/api/admin/shipments/${id}/deliver`, { method: 'POST' }); ok++ } catch { /* Report partial failures after attempting each eligible ID once. */ }
      }
      delivery.clear()
      refresh()
      toast(ok === ids.length ? `Đã giao ${ok} vận đơn` : `Đã giao ${ok}/${ids.length} vận đơn; ${ids.length - ok} lỗi`, ok === ids.length ? 'ok' : 'warn')
    } finally { setBulkBusy(false) }
  }

  async function markDelivered(row: ShipmentRow) {
    try {
      await api(`/api/admin/shipments/${row.id}/deliver`, { method: 'POST' })
      toast(`Đã cập nhật ${row.code} thành Đã giao`)
      refresh()
    } catch (e) { toast(errText(e), 'warn') }
  }

  return (
    <>
      <PageHeader title="Vận đơn" actions={canAct && (d?.counts.processing ?? 0) > 0 && (
        <button className="btn pri sm" disabled={busyAll} onClick={simulateAll}>
          {busyAll ? 'Đang giả lập…' : `Giả lập xưởng trả mã (${d?.counts.processing})`}
        </button>
      )} />

      <div className="page">
        <Tabs label="Trạng thái vận đơn" value={status} onChange={value => set('status', value === 'all' ? undefined : value)} items={TABS.map(([value, label]) => ({ value, label, count: countOf(value) }))} />

        <div className="ops-filter-bar" style={{ marginTop: 16 }}>
          <form className="row" style={{ gap: 6, flex: '1 1 260px', maxWidth: 340 }} onSubmit={(e) => { e.preventDefault(); set('q', search.trim() || undefined) }}>
            <SearchInput aria-label="Tìm vận đơn" placeholder="Tìm mã đơn, khách, mã vận đơn…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Button type="submit" size="sm">Tìm</Button>
          </form>
          <input type="date" className="inp" style={{ width: 162, height: 38 }} aria-label="Chọn ngày gửi" value={date} onChange={(e) => set('date', e.target.value || undefined)} />
          <Select style={{ minWidth: 160 }} value={supplierId} onChange={(v) => set('supplier', v || undefined)} aria-label="Lọc theo xưởng in"
            options={[{ value: '', label: 'Mọi xưởng in' }, ...(meta.data?.suppliers.map((s) => ({ value: String(s.id), label: s.name })) ?? [])]} />
          {(qParam || supplierId || date) && (
            <button type="button" className="link muted" style={{ fontSize: 12.5 }} onClick={() => { setSearch(''); setSp(new URLSearchParams()) }}>Xoá lọc</button>
          )}
        </div>

        {query.isPending ? <Loading rows={6} /> : query.isError ? <ErrorState error={query.error} retry={() => query.refetch()} /> : !d || d.items.length === 0 ? (
          <Empty title="Chưa có vận đơn nào">Khi đơn hàng được gửi sang xưởng in, vận đơn sẽ xuất hiện tại đây để nhận mã tracking và link theo dõi.</Empty>
        ) : (
          <div className="panel" style={{ overflow: 'hidden' }}>
            <div className="ops-table-scroll" style={{ overflowX: 'auto', opacity: query.isPlaceholderData ? 0.65 : 1 }}>
              <ListTable listKey="shipments" rowIds={d.items.map(row => row.id)} disabled={query.isPlaceholderData || bulkBusy} aria-label="Danh sách vận đơn" style={{ minWidth: 1400 }} selectionActions={(selectedIds, clear) => {
                const ids = selectedIds.filter(id => d.items.some(row => row.id === id && row.shipmentStatus === 'Shipped'))
                return canAct && <Button size="sm" disabled={bulkBusy || !ids.length} onClick={() => setDelivery({ ids, selectedCount: selectedIds.length, clear })}>Đã giao đã chọn ({ids.length})</Button>
              }}>
                <thead>
                  <tr>
                    <th>Đơn hàng</th>
                    <th>Khách hàng</th>
                    <th>Xưởng in</th>
                    <th>Trạng thái</th>
                    <th>Mã vận đơn</th>
                    <th>Đơn vị VC</th>
                    <th>Link theo dõi</th>
                    <th>{sortBtn('shipped', 'Ngày gửi')}</th>
                    <th>{sortBtn('added', 'Ngày tạo')}</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div className="row" style={{ gap: 5 }}>
                          <button className="mono ops-code-link" onClick={() => nav(`/ops/orders/${r.id}`)}>{r.code}</button>
                          <CopyBtn text={r.code} />
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{r.customerName}</div>
                        <div className="faint" style={{ fontSize: 12 }}>{r.email}</div>
                      </td>
                      <td>
                        {r.supplierName ? <span className="chip-sup">{r.supplierName}</span> : <span className="faint">—</span>}
                      </td>
                      <td>
                        <span className={`tag ${STATUS_CLASS[r.shipmentStatus] ?? 'info'}`}>{STATUS_LABEL[r.shipmentStatus] ?? r.shipmentStatus}</span>
                      </td>
                      <td>
                        {r.trackingNumber ? (
                          <div className="row" style={{ gap: 6 }}>
                            <span className="mono" style={{ fontSize: 12.5, fontWeight: 600 }}>{r.trackingNumber}</span>
                            <CopyBtn text={r.trackingNumber} />
                          </div>
                        ) : <span className="faint">—</span>}
                      </td>
                      <td style={{ fontSize: 13 }}>{r.carrier || <span className="faint">—</span>}</td>
                      <td style={{ maxWidth: 230 }}>
                        {r.trackingUrl ? (
                          <div className="row" style={{ gap: 6 }}>
                            <a href={r.trackingUrl} target="_blank" rel="noreferrer" className="link mono"
                              style={{ fontSize: 12, overflowWrap: 'anywhere', whiteSpace: 'normal', maxWidth: 190, display: 'inline-block' }}
                              title={r.trackingUrl}>
                              {r.trackingUrl}
                            </a>
                            <CopyBtn text={r.trackingUrl} />
                          </div>
                        ) : <span className="faint">—</span>}
                      </td>
                      <td className="mono" style={{ fontSize: 12.5 }}>{r.shippedAt ? dateVN(r.shippedAt) : <span className="faint">—</span>}</td>
                      <td className="mono" style={{ fontSize: 12.5 }}>{dateVN(r.addedAt)}</td>
                      <td>
                        <div className="row" style={{ gap: 6 }}>
                          {canAct && r.shipmentStatus !== 'Delivered' && (
                            <button className={`btn sm ${r.shipmentStatus === 'Processing' ? 'pri' : 'ghost'}`} onClick={() => setSimRow(r)}>
                              {r.trackingNumber ? 'Sửa mã' : 'Trả mã'}
                            </button>
                          )}
                          {canAct && r.shipmentStatus === 'Shipped' && (
                            <button className="btn ghost sm" onClick={() => markDelivered(r)}>Đã giao</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ListTable>
            </div>
          </div>
        )}
      </div>

      {simRow && <SimulateShipmentModal row={simRow} onClose={() => setSimRow(null)} onSaved={() => { setSimRow(null); refresh() }} />}
      {delivery && <Confirm title={`Đánh dấu đã giao ${delivery.ids.length} vận đơn?`} body={`Cập nhật ${delivery.ids.length} vận đơn đang giao trong ${delivery.selectedCount} dòng đã chọn trên trang này. Các trạng thái khác được bỏ qua.`} confirmLabel="Xác nhận đã giao" onConfirm={deliverSelected} onClose={() => !bulkBusy && setDelivery(null)} />}
    </>
  )
}

function SimulateShipmentModal({ row, onClose, onSaved }: { row: ShipmentRow; onClose: () => void; onSaved: () => void }) {
  const [carrier, setCarrier] = useState(row.carrier ?? 'USPS')
  const [trackingNumber, setTrackingNumber] = useState(row.trackingNumber ?? '')
  const [trackingUrl, setTrackingUrl] = useState(row.trackingUrl ?? '')
  const [markShipped, setMarkShipped] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const toast = useToast()

  const submit = async () => {
    if (busy) return
    setBusy(true); setErr(null)
    try {
      const r = await api<{ trackingNumber: string; carrier: string }>(`/api/admin/shipments/${row.id}/simulate`, {
        method: 'POST',
        body: {
          carrier: carrier.trim() || null,
          trackingNumber: trackingNumber.trim() || null,
          trackingUrl: trackingUrl.trim() || null,
          markShipped,
        },
      })
      toast(`Đã cập nhật vận đơn ${row.code}: ${r.carrier} · ${r.trackingNumber}`)
      onSaved()
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }

  return (
    <Modal title={`Giả lập nhà in trả vận đơn · ${row.code}`} onClose={() => !busy && onClose()} footer={<>
      <button className="btn ghost" disabled={busy} onClick={onClose}>Huỷ</button>
      <button className="btn pri" disabled={busy} onClick={submit}>{busy ? 'Đang lưu…' : 'Xác nhận trả mã'}</button>
    </>}>
      <div className="grid gap-3">
        <p className="muted" style={{ fontSize: 13 }}>
          Xưởng in: <strong>{row.supplierName ?? 'Chưa gắn xưởng'}</strong> · Để trống mã vận đơn hoặc link để hệ thống tự sinh mẫu theo hãng vận chuyển.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Đơn vị vận chuyển">
            <Select value={carrier} onChange={setCarrier} options={CARRIERS.map((c) => ({ value: c, label: c }))} />
          </Field>
          <Field label="Mã vận đơn (để trống = tự sinh)">
            <input className="inp mono" value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} placeholder="VD: 940011189922..." />
          </Field>
        </div>
        <Field label="Link theo dõi (để trống = tự tạo từ mã)">
          <input className="inp mono" value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} placeholder="https://tools.usps.com/..." />
        </Field>
        <label className="row" style={{ gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
          <input type="checkbox" checked={markShipped} onChange={(e) => setMarkShipped(e.target.checked)} />
          <span>Chuyển trạng thái đơn sang <strong>Đang giao</strong></span>
        </label>
        {err != null && <div className="ops-dialog-error" role="alert">{errText(err)}</div>}
      </div>
    </Modal>
  )
}
