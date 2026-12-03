import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, qs } from '../lib/api'
import { usd } from '../lib/format'
import { Button, Checkbox, Confirm, EmptyState as Empty, ErrorState, Skeleton as Loading, PageHeader, Pagination, ProductImg, SearchInput, Table, errText, useToast } from './ui'
import { useListUrl, usePageSelection } from './list-state'
import { Select, TYPE_LABEL, canEditCatalog } from './common'
import { useAuth } from '../lib/auth'

interface Row {
  id: number
  slug: string
  name: string
  type: string
  collection: string
  aesthetic: string | null
  collections?: string[]
  isNew: boolean
  isVisible: boolean
  isArchived?: boolean
  isPreview?: boolean
  image?: string
  variants: number
  printable: number
  priceFrom: number
  mockColor?: string
}

interface RagSyncRes {
  productsIndexed?: number
  productsRemoved?: number
  policiesIndexed?: number
  policiesRemoved?: number
}

export default function Products() {
  const { user } = useAuth()
  const toast = useToast()
  const qc = useQueryClient()
  const [syncing, setSyncing] = useState(false)
  const isAdmin = user?.role === 'Admin'

  const syncRag = async () => {
    setSyncing(true)
    try {
      const r = await api<RagSyncRes>('/api/admin/sales-rag/sync', { method: 'POST' })
      toast(`Đã cập nhật trợ lý bán hàng: ${r.productsIndexed ?? 0} sản phẩm, ${r.policiesIndexed ?? 0} chính sách`)
      qc.invalidateQueries({ queryKey: ['sales-rag-stats'] })
    } catch (e) {
      toast(errText(e), 'warn')
    } finally {
      setSyncing(false)
    }
  }

  return (
    <>
      <PageHeader title="Sản phẩm" actions={(isAdmin || canEditCatalog(user?.role)) ? (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' }}>
          {isAdmin && (
            <button
              type="button"
              className="btn ghost sm"
              disabled={syncing}
              onClick={syncRag}
              title="Cập nhật sản phẩm và chính sách mới nhất cho trợ lý bán hàng"
            >
              {syncing ? 'Đang cập nhật…' : 'Cập nhật trợ lý bán hàng'}
            </button>
          )}
          {canEditCatalog(user?.role) && <Link to="/ops/products/new" className="btn pri sm">Thêm sản phẩm</Link>}
        </div>
      ) : undefined} />
      <div className="page">
        <ProductList />
      </div>
    </>
  )
}

function rowCollections(p: Row): string[] {
  if (p.collections && p.collections.length > 0) return p.collections
  return p.collection?.trim() ? [p.collection.trim()] : []
}

function CollectionsCell({ collections }: { collections: string[] }) {
  const textRef = useRef<HTMLSpanElement>(null)
  const [pop, setPop] = useState<{ x: number; y: number; above: boolean } | null>(null)

  useEffect(() => {
    if (!pop) return
    const close = () => setPop(null)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [pop])

  if (collections.length === 0) return <span className="faint">Chưa có nhãn</span>

  const showPopup = () => {
    const el = textRef.current
    if (!el) return
    const truncated = el.scrollWidth > el.clientWidth + 1
    if (!truncated && collections.length <= 1) return
    const r = el.getBoundingClientRect()
    const above = window.innerHeight - r.bottom < 150 && r.top > 150
    const x = Math.max(12, Math.min(r.left, window.innerWidth - 332))
    const y = above ? r.top - 8 : r.bottom + 8
    setPop({ x, y, above })
  }

  return (
    <div className="ops-col-wrap" onMouseEnter={showPopup} onMouseLeave={() => setPop(null)}>
      <span
        ref={textRef}
        className="ops-col-text"
        tabIndex={collections.length > 1 ? 0 : undefined}
        onFocus={showPopup}
        onBlur={() => setPop(null)}
      >
        {collections.join(', ')}
      </span>
      {pop && createPortal(
        <div
          className={`ops-col-pop ${pop.above ? 'is-above' : ''}`}
          role="tooltip"
          style={{ left: pop.x, top: pop.y }}
        >
          <div className="ops-col-pop-hd">Bộ sưu tập ({collections.length})</div>
          <div className="ops-col-pop-list">
            {collections.map((name) => (
              <span key={name} className="ops-col-chip">{name}</span>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

function ProductList() {
  const qc = useQueryClient()
  const toast = useToast()
  const { user } = useAuth()
  const url = useListUrl()
  const f = { q: url.params.get('q') ?? '', type: url.params.get('type') ?? '', visible: url.params.get('visible') ?? '' }
  const setF = (next: typeof f) => url.update(next)
  const q = useQuery({ queryKey: ['admin-products', f], queryFn: () => api<Row[]>(`/api/admin/products${qs(f)}`), placeholderData: keepPreviousData })
  const [vis, setVis] = useState<Row | null>(null)
  const canEdit = canEditCatalog(user?.role)
  const sort = url.params.get('sort') ?? 'recent'
  const setSort = (value: string) => url.update({ sort: value })
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [publishAction, setPublishAction] = useState<boolean | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)

  const filtered = Boolean(f.q || f.type || f.visible)
  const rows = [...(q.data ?? [])].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'vi') : sort === 'price' ? a.priceFrom - b.priceFrom : 0)
  const page = Math.min(url.page, Math.max(1, Math.ceil(rows.length / url.pageSize)))
  const visibleRows = rows.slice((page - 1) * url.pageSize, page * url.pageSize)
  const pick = usePageSelection(url.params.toString(), q.isPlaceholderData ? [] : visibleRows.map(r => r.id))
  const selectedSet = pick.selected

  const bulkPublish = async (publish: boolean) => {
    const targets = rows.filter((r) => selectedSet.has(r.id))
    if (targets.length === 0) return
    setBulkBusy(true)
    let ok = 0
    let failed = 0
    for (const p of targets) {
      try {
        if (publish) {
          if (p.isPreview) {
            await api(`/api/admin/products/${p.id}/publish`, { method: 'POST', body: {} })
          } else if (!p.isVisible) {
            await api(`/api/admin/products/${p.id}/visibility`, { method: 'PATCH', body: { isVisible: true } })
          }
        } else if (!p.isPreview && p.isVisible) {
          await api(`/api/admin/products/${p.id}/visibility`, { method: 'PATCH', body: { isVisible: false } })
        }
        ok++
      } catch {
        failed++
      }
    }
    setBulkBusy(false)
    pick.clear()
    qc.invalidateQueries({ queryKey: ['admin-products'] })
    qc.invalidateQueries({ queryKey: ['products'] })
    qc.invalidateQueries({ queryKey: ['catalog'] })
    if (failed === 0) toast(publish ? `Đã đăng bán ${ok} sản phẩm` : `Đã chuyển ${ok} sản phẩm sang bản nháp`)
    else toast(`Thành công ${ok}, lỗi ${failed} sản phẩm`, 'warn')
  }

  return (
    <>
      <div className="ops-filter-bar">
        <SearchInput aria-label="Tìm sản phẩm" placeholder="Tìm tên hoặc mã sản phẩm…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <Select aria-label="Loại sản phẩm" style={{ minWidth: 126 }} value={f.type} onChange={(v) => setF({ ...f, type: v })}
          options={[{ value: '', label: 'Mọi loại' }, ...['Tee', 'Longsleeve', 'Hoodie', 'Crew'].map((t) => ({ value: t, label: TYPE_LABEL[t] }))]} />
        <Select aria-label="Trạng thái sản phẩm" style={{ minWidth: 142 }} value={f.visible} onChange={(v) => setF({ ...f, visible: v })}
          options={[{ value: '', label: 'Mọi trạng thái' }, { value: 'true', label: 'Đang bán', tone: 'ok' }, { value: 'false', label: 'Bản nháp', tone: 'off' }]} />
        {filtered && <button className="link muted" style={{ whiteSpace: 'nowrap' }} onClick={() => setF({ q: '', type: '', visible: '' })}>Xoá bộ lọc</button>}
        <Select aria-label="Sắp xếp sản phẩm" className="ops-filter-end" style={{ minWidth: 134 }} value={sort} onChange={setSort}
          options={[{ value: 'recent', label: 'Mới nhất' }, { value: 'name', label: 'Tên A–Z' }, { value: 'price', label: 'Giá tăng dần' }]} />
      </div>
      {canEdit && selectedSet.size > 0 && (
        <div className="panel row" style={{ padding: '10px 14px', marginBottom: 12, gap: 10, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>Đã chọn {selectedSet.size} sản phẩm</span>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn pri sm" disabled={bulkBusy} onClick={() => setPublishAction(true)}>
              {bulkBusy ? 'Đang xử lý…' : `Đăng bán (${selectedSet.size})`}
            </button>
            <button type="button" className="btn ghost sm" disabled={bulkBusy} onClick={() => setPublishAction(false)}>
              Chuyển nháp
            </button>
            <Button variant="danger" size="sm" disabled={bulkBusy} onClick={() => setDeleteOpen(true)}>Xoá đã chọn</Button>
            <Button variant="ghost" size="sm" disabled={bulkBusy} onClick={pick.clear}>Bỏ chọn</Button>
          </div>
        </div>
      )}
      {q.isPending ? <Loading rows={6} /> : q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : rows.length === 0 ? (
        <Empty title={filtered ? 'Không tìm thấy sản phẩm' : 'Chưa có sản phẩm'} action={filtered ? <button className="btn ghost sm" onClick={() => setF({ q: '', type: '', visible: '' })}>Xoá bộ lọc</button> : canEdit && <Link className="btn pri sm" to="/ops/products/new">Thêm sản phẩm</Link>}>{filtered ? 'Thử từ khoá khác hoặc bỏ bớt bộ lọc.' : 'Thêm sản phẩm đầu tiên, tải ảnh và thiết lập biến thể.'}</Empty>
      ) : (
        <div className="panel" style={{ overflow: 'hidden' }}>
          <div className="ops-table-scroll" tabIndex={0} aria-label="Danh sách sản phẩm, cuộn ngang để xem các cột còn lại" style={{ overflowX: 'auto', opacity: q.isPlaceholderData ? 0.65 : 1 }}>
            <Table aria-label="Danh sách sản phẩm" style={{ minWidth: 820 }}>
              <thead><tr>
                {canEdit && <th style={{ width: 40 }}><Checkbox label="Chọn tất cả sản phẩm" checked={pick.all} mixed={pick.mixed} disabled={bulkBusy || q.isPlaceholderData} onCheckedChange={pick.toggleAll} /></th>}
                <th>Sản phẩm</th><th>Gu thẩm mỹ</th><th>Bộ sưu tập</th><th className="num">Giá từ</th><th className="num">Biến thể in được</th><th>Trạng thái</th>
              </tr></thead>
              <tbody>{visibleRows.map((p) => (
                <tr key={p.id}>
                  {canEdit && <td><Checkbox label={`Chọn ${p.name}`} checked={selectedSet.has(p.id)} disabled={bulkBusy || q.isPlaceholderData} onCheckedChange={checked => pick.toggle(p.id, checked)} /></td>}
                  <td style={{ whiteSpace: 'normal', width: 240, minWidth: 240, maxWidth: 240 }}>
                    <Link to={`/ops/products/${p.id}`} className="row" style={{ gap: 14, fontWeight: 500 }}>
                      <span style={{ width: 72, height: 90, flex: 'none', borderRadius: 10, overflow: 'hidden', background: 'var(--product-photo-bg)', display: 'block' }}>
                        <ProductImg src={p.image} type={p.type} color={p.mockColor ?? '#0A0A0A'} alt="" className="r11" fit="contain" style={{ width: '100%', height: '100%' }} />
                      </span>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                        <span style={{ display: 'block' }}>{p.name}</span>
                        {p.isNew && <span className="tag ok" style={{ marginTop: 4 }}>Mới</span>}
                      </span>
                    </Link>
                  </td>
                  <td>{p.aesthetic ?? <Link className="link muted" to={`/ops/products/${p.id}`}>Chọn gu</Link>}</td>
                  <td className="muted"><CollectionsCell collections={rowCollections(p)} /></td>
                  <td className="num" style={{ fontWeight: 500 }}>{usd(p.priceFrom)}</td>
                  <td className={`num ${p.variants > 0 && p.printable === 0 ? 'danger' : ''}`} title={`${p.printable} biến thể in được trên ${p.variants} biến thể`}>{p.printable} <span className="faint">/ {p.variants}</span></td>
                  <td>{p.isPreview ? <span className="st-pill off" title="Chưa phát hành; mở sản phẩm để chỉnh sửa và phát hành">Preview</span> : p.isArchived ? <span className="st-pill off" title="Sản phẩm cũ; vẫn giữ cho ops và đơn hàng lịch sử">Lưu trữ</span> : canEdit ? <button className={`st-pill ${p.isVisible ? 'ok' : 'off'}`} onClick={() => setVis(p)} aria-label={`${p.isVisible ? 'Ẩn' : 'Hiện'} sản phẩm ${p.name}`}>{p.isVisible ? 'Đang bán' : 'Bản nháp'}</button> : <span className={`st-pill ${p.isVisible ? 'ok' : 'off'}`}>{p.isVisible ? 'Đang bán' : 'Bản nháp'}</span>}</td>
                </tr>
              ))}</tbody>
            </Table>
          </div>
          <Pagination page={page} pageSize={url.pageSize} total={rows.length} disabled={bulkBusy || q.isPlaceholderData} onPageChange={p => url.update({ page: String(p) }, false)} onPageSizeChange={size => url.update({ pageSize: String(size) })} />
        </div>
      )}
      {publishAction !== null && <Confirm title={`${publishAction ? 'Đăng bán' : 'Chuyển nháp'} ${selectedSet.size} sản phẩm?`} body={publishAction ? 'Sản phẩm sẽ hiển thị trên cửa hàng theo kiểm tra phát hành hiện có.' : 'Khách sẽ không thấy và không mua được các sản phẩm đã chọn. Đơn cũ không bị ảnh hưởng.'} confirmLabel={publishAction ? 'Đăng bán' : 'Chuyển nháp'} onClose={() => setPublishAction(null)} onConfirm={() => bulkPublish(publishAction)} />}
      {deleteOpen && <Confirm title={`Xoá ${selectedSet.size} sản phẩm?`} danger confirmLabel="Xoá sản phẩm" body="Sản phẩm sẽ bị xoá hoặc lưu trữ theo quy tắc hiện có. Đơn hàng cũ không bị xoá." onClose={() => setDeleteOpen(false)} onConfirm={async () => {
        setBulkBusy(true)
        const targets = [...selectedSet]
        let ok = 0
        try {
          for (const id of targets) {
            try { await api(`/api/admin/products/${id}`, { method: 'DELETE' }); ok++ }
            catch { /* Continue independent items; report partial failures below. */ }
          }
          pick.clear()
          for (const key of ['admin-products', 'products', 'catalog']) await qc.invalidateQueries({ queryKey: [key] })
          toast(ok === targets.length ? `Đã xoá ${ok} sản phẩm` : `Đã xoá ${ok}/${targets.length} sản phẩm; ${targets.length - ok} lỗi`, ok === targets.length ? 'ok' : 'warn')
        } finally { setBulkBusy(false) }
      }} />}
      {vis && <Confirm title={`${vis.isVisible ? 'Ẩn' : 'Hiện'} “${vis.name}” trên cửa hàng?`} confirmLabel={vis.isVisible ? 'Ẩn sản phẩm' : 'Hiện sản phẩm'} onClose={() => setVis(null)}
        body={vis.isVisible ? 'Khách sẽ không thấy và không mua được sản phẩm này. Đơn cũ không bị ảnh hưởng.' : 'Sản phẩm sẽ hiện trên cửa hàng ngay.'}
        onConfirm={async () => { await api(`/api/admin/products/${vis.id}/visibility`, { method: 'PATCH', body: { isVisible: !vis.isVisible } }); toast('Đã cập nhật'); qc.invalidateQueries({ queryKey: ['admin-products'] }); qc.invalidateQueries({ queryKey: ['products'] }) }} />}
    </>
  )
}
