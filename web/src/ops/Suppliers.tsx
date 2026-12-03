import { useRef, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, download, qs } from '../lib/api'
import { usd } from '../lib/format'
import { Confirm, EmptyState as Empty, ErrorState, FieldError, Skeleton as Loading, Modal, PageHeader, ProductImg, SearchInput, errText, useToast } from './ui'
import { ListTable } from './ListTable'
import { useListUrl } from './list-state'
import { Field, Select, Toggle } from './common'
import { useAuth } from '../lib/auth'

interface ProductSummary {
  id: number
  slug: string
  name: string
  type: string
  collection: string
  isVisible: boolean
  image?: string | null
  variants: number
  priceFrom: number
}

interface ProductDetail {
  id: number
  slug: string
  name: string
  type: string
  collection: string
  description: string
  isVisible: boolean
  images: { url: string; color?: string | null; alt: string }[]
  variants: { id: number; blankId: number; supplierId?: number | null; color: string; colorHex: string; size: string; ageGroup: string; sku: string; price: number; printable: boolean }[]
}

interface Sup { id: number; code: string; name: string; integration: string; productionDays: number; isActive: boolean; mappings: number }

interface Map {
  id: number
  supplierId: number
  supplier: string
  blankId: number
  productId?: number | null
  productName: string
  productSlug?: string | null
  productType?: string | null
  productCollection?: string | null
  productImage?: string | null
  productPrice?: number | null
  productSku?: string | null
  variantMatched: boolean
  color: string
  size: string
  supplierVariantId: string
  supplierColor: string
  cost: number
  inStock: boolean
}

const TYPE_VN: Record<string, string> = { Tee: 'Áo thun', Hoodie: 'Áo hoodie', Crew: 'Áo nỉ' }

export default function Suppliers() {
  const qc = useQueryClient()
  const toast = useToast()
  const { user } = useAuth()
  const canEdit = user?.role !== 'Support'
  const [selectedMaps, setSelectedMaps] = useState<number[]>([])
  const [bulkDelIds, setBulkDelIds] = useState<number[] | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const sups = useQuery({ queryKey: ['suppliers'], queryFn: () => api<Sup[]>('/api/admin/suppliers') })
  const products = useQuery({ queryKey: ['products-for-mappings'], queryFn: () => api<ProductSummary[]>('/api/admin/products') })
  const url = useListUrl()
  const f = { supplierId: url.params.get('supplierId') ?? '', productId: url.params.get('productId') ?? '', q: url.params.get('q') ?? '' }
  const setF = (value: typeof f) => url.update({ ...value, mappingsPage: '1' })
  const maps = useQuery({ queryKey: ['mappings', f], queryFn: () => api<Map[]>(`/api/admin/mappings${qs(f)}`), placeholderData: keepPreviousData })
  const [editSup, setEditSup] = useState<Partial<Sup> | null>(null)
  const [editMap, setEditMap] = useState<Partial<Map> | null>(null)
  const [importRes, setImportRes] = useState<{ created: number; updated: number; errors: string[] } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const filtered = Boolean(f.supplierId || f.productId || f.q)
  const clear = () => setF({ supplierId: '', productId: '', q: '' })
  const canAddMap = Boolean(sups.data?.length && products.data?.length && !sups.isError && !products.isError)
  const refresh = () => { qc.invalidateQueries({ queryKey: ['mappings'] }); qc.invalidateQueries({ queryKey: ['suppliers'] }); qc.invalidateQueries({ queryKey: ['meta'] }) }

  return (
    <>
      <PageHeader title="Xưởng" actions={canEdit && <>
        <button className="btn ghost sm" onClick={() => download(`/api/admin/mappings/export.csv${qs({ supplierId: f.supplierId })}`, 'supplier-mappings.csv').catch((e) => toast(errText(e), 'warn'))} title="Xuất mọi liên kết của xưởng đang chọn">Xuất CSV theo xưởng</button>
        <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={(e) => { setImportFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
        <button className="btn ghost sm" onClick={() => file.current?.click()}>Nhập CSV</button>
        <button className="btn pri sm" onClick={() => setEditSup({ integration: 'Api', productionDays: 4, isActive: true })}>Thêm xưởng</button>
      </>} />
      <div className="page">
        {sups.isPending ? <Loading rows={2} /> : sups.isError ? <ErrorState error={sups.error} retry={() => sups.refetch()} /> : sups.data.length === 0 ? <Empty title="Chưa có xưởng">Thêm xưởng để thiết lập liên kết sản phẩm.</Empty> : (
          <div className="panel">
            <ListTable listKey="suppliers" aria-label="Danh sách xưởng" style={{ minWidth: 680 }}>
              <thead><tr><th>Xưởng</th><th>Kết nối</th><th>Sản xuất</th><th className="num">Liên kết sản phẩm</th><th>Trạng thái</th><th aria-label="Thao tác" /></tr></thead>
              <tbody>{sups.data.map((s) => <tr key={s.id}>
                <td style={{ whiteSpace: 'normal' }}><span style={{ fontWeight: 500 }}>{s.name}</span><span className="faint" style={{ marginLeft: 10, fontSize: 12 }}>{s.code}</span></td>
                <td className="muted">{s.integration === 'Api' ? 'Tự động' : 'Qua tệp'}</td><td>{s.productionDays} ngày</td>
                <td className="num"><button className="link" aria-label={`Xem liên kết của ${s.name}`} onClick={() => setF({ supplierId: String(s.id), productId: '', q: '' })}>{s.mappings}</button></td>
                <td><span className={`st-pill ${s.isActive ? 'ok' : 'off'}`}>{s.isActive ? 'Đang dùng' : 'Tạm dừng'}</span></td>
                <td className="num">{canEdit && <button className="link" aria-label={`Sửa xưởng ${s.name}`} onClick={() => setEditSup(s)}>Sửa</button>}</td>
              </tr>)}</tbody>
            </ListTable>
          </div>
        )}

        <div className="between flex-wrap" style={{ marginTop: 28, rowGap: 8 }}>
          <h2 style={{ fontSize: 16, fontWeight: 600 }}>Liên kết sản phẩm với xưởng</h2>
          {canEdit && (
            <div className="row flex-wrap" style={{ gap: 8 }}>
              {(() => {
                const unmatchedIds = (maps.data ?? []).filter((m) => !m.variantMatched || !m.productImage).map((m) => m.id)
                return unmatchedIds.length > 0 ? (
                  <button className="btn ghost sm" disabled={bulkBusy} onClick={() => setBulkDelIds(unmatchedIds)}>
                    Xoá dòng thừa / thiếu mockup ({unmatchedIds.length})
                  </button>
                ) : null
              })()}
              <button className="btn sm" disabled={!canAddMap} onClick={() => setEditMap({ supplierId: sups.data?.[0]?.id, productId: products.data?.[0]?.id, cost: 0, inStock: true })}>Thêm liên kết</button>
            </div>
          )}
        </div>
        {products.isError && <ErrorState error={products.error} retry={() => products.refetch()} title="Không thể tải danh sách sản phẩm" />}
        <div style={{ marginTop: 16 }}>
          <div className="ops-filter-bar" style={{ marginBottom: 0 }}>
            <SearchInput aria-label="Tìm liên kết" placeholder="Tìm sản phẩm, mã biến thể hoặc màu…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
            <Select aria-label="Lọc xưởng" style={{ minWidth: 138 }} value={f.supplierId} onChange={(v) => setF({ ...f, supplierId: v })}
              options={[{ value: '', label: 'Mọi xưởng' }, ...(sups.data?.map((s) => ({ value: String(s.id), label: s.name, tone: (s.isActive ? 'ok' : 'off') as 'ok' | 'off' })) ?? [])]} />
            <Select aria-label="Lọc sản phẩm" style={{ minWidth: 200 }} value={f.productId} onChange={(v) => setF({ ...f, productId: v })}
              options={[{ value: '', label: 'Mọi sản phẩm' }, ...(products.data?.map((p) => ({ value: String(p.id), label: p.name, hint: TYPE_VN[p.type] ?? p.type })) ?? [])]} />
            {filtered && <button className="link muted" style={{ whiteSpace: 'nowrap' }} onClick={clear}>Xoá bộ lọc</button>}
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          {maps.isPending ? <Loading rows={6} /> : maps.isError ? <ErrorState error={maps.error} retry={() => maps.refetch()} /> : maps.data.length === 0 ? <Empty title={filtered ? 'Không tìm thấy liên kết phù hợp' : 'Chưa có liên kết sản phẩm'} action={filtered && <button className="btn ghost sm" onClick={clear}>Xoá bộ lọc</button>}>{filtered ? 'Thử từ khoá khác hoặc bỏ bớt bộ lọc.' : 'Thêm liên kết để xác định sản phẩm và biến thể mà xưởng sản xuất.'}</Empty> : (
            <div className="panel">
              {canEdit && selectedMaps.length > 0 && (
                <div className="between flex-wrap" style={{ padding: '10px 16px', borderBottom: '1px solid var(--color-line)', background: 'var(--color-soft)', gap: 10 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 600 }}>Đã chọn {selectedMaps.length} liên kết</span>
                  <div className="row" style={{ gap: 8 }}>
                    <button className="btn danger sm" disabled={bulkBusy} onClick={() => setBulkDelIds(selectedMaps)}>Xoá đã chọn ({selectedMaps.length})</button>
                    <button className="btn ghost sm" disabled={bulkBusy} onClick={() => setSelectedMaps([])}>Bỏ chọn</button>
                  </div>
                </div>
              )}
              <ListTable listKey="mappings" disabled={maps.isPlaceholderData} aria-label="Liên kết sản phẩm với xưởng" style={{ minWidth: 860 }}>
                <thead><tr>
                  {canEdit && (
                    <th style={{ width: 38 }}>
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả liên kết"
                        checked={maps.data.length > 0 && maps.data.every((m) => selectedMaps.includes(m.id))}
                        onChange={() => {
                          const all = maps.data.every((m) => selectedMaps.includes(m.id))
                          setSelectedMaps(all ? [] : maps.data.map((m) => m.id))
                        }}
                      />
                    </th>
                  )}
                  <th>Xưởng</th><th>Sản phẩm</th><th>Màu</th><th>Kích cỡ</th><th>Mã tại xưởng</th><th>Tên màu xưởng</th><th className="num">Giá vốn</th><th />
                </tr></thead>
                <tbody>{maps.data.map((m) => (
                  <tr key={m.id}>
                    {canEdit && (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Chọn liên kết ${m.id}`}
                          checked={selectedMaps.includes(m.id)}
                          onChange={() => setSelectedMaps((prev) => prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id])}
                        />
                      </td>
                    )}
                    <td>{m.supplier}</td>
                    <td className="ops-cell-wrap" style={{ whiteSpace: 'normal', minWidth: 230, maxWidth: 420 }}>
                      <div className="row" style={{ gap: 10 }}>
                        <div style={{ width: 40, height: 50, borderRadius: 8, overflow: 'hidden', background: 'var(--product-photo-bg)', flex: 'none' }}>
                          <ProductImg src={m.productImage} type={m.productType ?? 'Tee'} alt={m.productName} className="r11" fit="contain" />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 500, color: 'var(--color-ink)' }}>{m.productName || 'Sản phẩm chưa gán'}</div>
                          <div className="muted" style={{ fontSize: 12 }}>
                            {m.variantMatched ? <>{TYPE_VN[m.productType ?? ''] ?? m.productType}{m.productSku ? <> · <span className="mono">{m.productSku}</span></> : ''}</> : <span className="tag warn">Chưa khớp variant</span>}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>{m.color}</td>
                    <td className="tabular-nums">{m.size}</td>
                    <td className="tabular-nums mono" style={{ fontSize: 12.5 }}>{m.supplierVariantId}</td>
                    <td>{m.supplierColor || <span className="tag danger">Chưa liên kết</span>}</td>
                    <td className="num mono">{usd(m.cost)}</td>
                    <td>{canEdit && <button className="link" style={{ fontSize: 13 }} aria-label={`Sửa liên kết ${m.id}`} onClick={() => setEditMap(m)}>Sửa</button>}</td>
                  </tr>
                ))}</tbody>
              </ListTable>
              {maps.data.length === 1000 && <p className="muted">API trả tối đa 1.000 liên kết; lọc theo xưởng hoặc sản phẩm để thu hẹp.</p>}
            </div>
          )}
        </div>
      </div>

      {editSup && <SupModal s={editSup} onClose={() => setEditSup(null)} onSaved={() => { toast('Đã lưu xưởng'); refresh() }} />}
      {editMap && <MapModal m={editMap} sups={sups.data ?? []} products={products.data ?? []} onClose={() => setEditMap(null)} onSaved={() => { toast('Đã lưu liên kết sản phẩm'); refresh() }} />}
      {bulkDelIds && (
        <Confirm
          title={`Xoá ${bulkDelIds.length} liên kết sản phẩm?`}
          danger
          confirmLabel={bulkBusy ? 'Đang xoá…' : `Xoá ${bulkDelIds.length} dòng`}
          body="Các liên kết đã chọn sẽ bị xoá vĩnh viễn khỏi bảng liên kết xưởng."
          onClose={() => !bulkBusy && setBulkDelIds(null)}
          onConfirm={async () => {
            setBulkBusy(true)
            let ok = 0
            try {
              for (const id of bulkDelIds) {
                try { await api(`/api/admin/mappings/${id}`, { method: 'DELETE' }); ok++ } catch { /* skip */ }
              }
              toast(`Đã xoá ${ok} liên kết`)
              setSelectedMaps([])
              setBulkDelIds(null)
              refresh()
            } finally {
              setBulkBusy(false)
            }
          }}
        />
      )}
      {importFile && <Confirm title="Nhập liên kết từ CSV?" confirmLabel="Nhập dữ liệu" onClose={() => setImportFile(null)} body={`Nhập dữ liệu từ “${importFile.name}”.`} onConfirm={async () => { const form = new FormData(); form.append('file', importFile); const r = await api<{ created: number; updated: number; errors: string[] }>('/api/admin/mappings/import', { form }); setImportRes(r); toast(`Đã nhập ${r.created + r.updated} liên kết`, r.errors.length ? 'warn' : 'ok'); refresh() }} />}
      {importRes && <Modal title="Kết quả nhập CSV" onClose={() => setImportRes(null)} footer={<button className="btn pri" onClick={() => setImportRes(null)}>Đóng</button>}>
        <p>Tạo mới <b className="tabular-nums">{importRes.created}</b> · cập nhật <b className="tabular-nums">{importRes.updated}</b> · lỗi <b className="tabular-nums">{importRes.errors.length}</b></p>
        {importRes.errors.length > 0 && <ul className="danger" style={{ fontSize: 13, marginTop: 8, maxHeight: 200, overflow: 'auto' }}>{importRes.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        <details style={{ marginTop: 16 }}><summary className="muted" style={{ cursor: 'pointer' }}>Định dạng tệp CSV</summary><p className="faint" style={{ fontSize: 12, marginTop: 8, overflowWrap: 'anywhere' }}>supplier_code, product_slug, color, size, supplier_variant_id, supplier_color, cost, in_stock</p></details>
      </Modal>}
    </>
  )
}

function SupModal({ s, onClose, onSaved }: { s: Partial<Sup>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ code: s.code ?? '', name: s.name ?? '', integration: s.integration ?? 'Api', productionDays: s.productionDays ?? 4, isActive: s.isActive ?? true })
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [pause, setPause] = useState(false)
  const save = async () => {
    if (busy) return
    setBusy(true); setErr(null)
    try { await api(s.id ? `/api/admin/suppliers/${s.id}` : '/api/admin/suppliers', { method: s.id ? 'PUT' : 'POST', body: f }); onSaved(); onClose() }
    catch (e) { setErr(e); throw e }
    finally { setBusy(false) }
  }
  if (pause) return <Confirm title="Lưu và tạm dừng xưởng?" confirmLabel="Lưu thay đổi" onClose={() => setPause(false)} body="Các đơn đã gửi vẫn giữ nguyên." onConfirm={save} />
  return (
    <Modal title={s.id ? `Sửa ${s.name}` : 'Thêm xưởng'} onClose={() => !busy && onClose()} footer={<><button className="btn ghost" disabled={busy} onClick={onClose}>Huỷ</button><button className="btn pri" disabled={busy} onClick={() => { if (s.isActive && !f.isActive) setPause(true); else void save().catch(() => {}) }}>{busy ? 'Đang lưu…' : 'Lưu'}</button></>}>
      <fieldset disabled={busy} className="grid gap-3" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Mã"><input className="inp" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /><FieldError error={err} name="code" /></Field>
          <Field label="Tên"><input className="inp" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><FieldError error={err} name="name" /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kết nối"><Select value={f.integration} onChange={(v) => setF({ ...f, integration: v })} options={[{ value: 'Api', label: 'Tự động', tone: 'ok' }, { value: 'File', label: 'Qua tệp', tone: 'info' }]} /></Field>
          <Field label="Số ngày sản xuất (tính đơn trễ)"><input className="inp" type="number" min={1} max={30} value={f.productionDays} onChange={(e) => setF({ ...f, productionDays: Number(e.target.value) })} /><FieldError error={err} name="productionDays" /></Field>
        </div>
        <Toggle on={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} label="Đang dùng" />
        {err != null && <div className="err-msg">{errText(err)}</div>}
      </fieldset>
    </Modal>
  )
}

function MapModal({ m, sups, products, onClose, onSaved }: { m: Partial<Map>; sups: Sup[]; products: ProductSummary[]; onClose: () => void; onSaved: () => void }) {
  const initialProductId = m.productId ?? products[0]?.id ?? 0
  const [f, setF] = useState({
    supplierId: m.supplierId ?? 0,
    productId: initialProductId,
    blankId: m.blankId ?? 0,
    color: m.color ?? '',
    size: m.size ?? '',
    supplierVariantId: m.supplierVariantId ?? '',
    supplierColor: m.supplierColor ?? '',
    cost: m.cost ?? 0,
    inStock: m.inStock ?? true,
  })
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [del, setDel] = useState(false)

  const summary = products.find((p) => p.id === f.productId)
  const detailQ = useQuery({
    queryKey: ['product-detail-for-map', f.productId],
    queryFn: () => api<ProductDetail>(`/api/admin/products/${f.productId}`),
    enabled: f.productId > 0,
  })
  const detail = detailQ.data
  const colorKey = f.color.trim().toLowerCase()
  const sizeKey = f.size.trim().toLowerCase()
  // Create starts without a blank; resolve only an unambiguous color/size pair.
  const matchingBlanks = detail?.variants
    .filter((v) => v.color.toLowerCase() === colorKey && v.size.toLowerCase() === sizeKey)
    .map((v) => v.blankId)
    .filter((id, index, ids) => ids.indexOf(id) === index) ?? []
  const effectiveBlankId = f.blankId > 0 ? f.blankId : matchingBlanks.length === 1 ? matchingBlanks[0] : 0
  const matchedVariant = detail?.variants.find(
    (v) => v.blankId === effectiveBlankId && v.color.toLowerCase() === colorKey && v.size.toLowerCase() === sizeKey,
  )
  const variantMatched = detail ? Boolean(matchedVariant) : m.variantMatched
  const colorImg = variantMatched ? detail?.images.find((i) => i.color && i.color.toLowerCase() === f.color.trim().toLowerCase())?.url ?? m.productImage : null
  const availColors = Array.from(new Set(detail?.variants.map((v) => v.color) ?? []))
  const availSizes = Array.from(new Set(
    detail?.variants
      .filter((v) => !f.color.trim() || v.color.toLowerCase() === f.color.trim().toLowerCase())
      .map((v) => v.size) ?? [],
  ))
  const sellPrice = matchedVariant?.price ?? (detail ? null : m.variantMatched ? m.productPrice : null)
  const estMargin = sellPrice != null && sellPrice > 0 ? sellPrice - f.cost : null

  const selectProduct = (pid: number) => {
    setF((cur) => ({ ...cur, productId: pid, blankId: 0 }))
  }

  const save = async () => {
    if (busy) return
    setBusy(true); setErr(null)
    try {
      await api(m.id ? `/api/admin/mappings/${m.id}` : '/api/admin/mappings', {
        method: m.id ? 'PUT' : 'POST',
        body: {
          supplierId: f.supplierId,
          blankId: effectiveBlankId,
          productId: f.productId || null,
          color: f.color,
          size: f.size,
          supplierVariantId: f.supplierVariantId,
          supplierColor: f.supplierColor,
          cost: f.cost,
          inStock: f.inStock,
          restockAt: null,
        },
      })
      onSaved(); onClose()
    }
    catch (e) { setErr(e); throw e }
    finally { setBusy(false) }
  }
  if (del) return <Confirm title="Xoá liên kết này?" danger confirmLabel="Xoá" onClose={() => setDel(false)} body="Đơn dùng sản phẩm này sẽ cần kiểm tra lại." onConfirm={async () => { await api(`/api/admin/mappings/${m.id}`, { method: 'DELETE' }); onSaved(); onClose() }} />
  return (
    <Modal title={m.id ? 'Sửa liên kết sản phẩm' : 'Thêm liên kết sản phẩm'} wide onClose={() => !busy && onClose()} footer={<>
      {m.id && <button className="btn ghost" style={{ marginRight: 'auto' }} onClick={() => setDel(true)}>Xoá</button>}
      <button className="btn ghost" disabled={busy} onClick={onClose}>Huỷ</button><button className="btn pri" disabled={busy} onClick={() => void save().catch(() => {})}>{busy ? 'Đang lưu…' : 'Lưu'}</button></>}>
      <fieldset disabled={busy} className="grid gap-3" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {(summary || detail || m.productName) && (
          <div style={{ display: 'flex', gap: 14, padding: 12, borderRadius: 10, border: '1px solid var(--color-line)', background: '#f8faf9', alignItems: 'center' }}>
            <div style={{ width: 72, height: 90, borderRadius: 10, overflow: 'hidden', background: 'var(--product-photo-bg)', flex: 'none' }}>
              <ProductImg src={colorImg} type={detail?.type ?? summary?.type ?? m.productType ?? 'Tee'} color={matchedVariant?.colorHex ?? '#0A0A0A'} alt={detail?.name ?? summary?.name ?? m.productName ?? ''} className="r11" fit="contain" />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="between flex-wrap" style={{ gap: 8 }}>
                <strong style={{ fontSize: 14.5, color: 'var(--color-ink)' }}>{detail?.name ?? summary?.name ?? m.productName}</strong>
                {(detail?.slug ?? summary?.slug ?? m.productSlug) && (
                  <a className="link" style={{ fontSize: 12 }} href={`/p/${detail?.slug ?? summary?.slug ?? m.productSlug}`} target="_blank" rel="noreferrer">Xem trang SP ↗</a>
                )}
              </div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>
                {TYPE_VN[detail?.type ?? summary?.type ?? m.productType ?? ''] ?? detail?.type ?? summary?.type ?? m.productType}
                {(detail?.collection || summary?.collection || m.productCollection) ? ` · ${detail?.collection || summary?.collection || m.productCollection}` : ''}
                {variantMatched && (matchedVariant?.sku ?? m.productSku) && <> · SKU <span className="mono">{matchedVariant?.sku ?? m.productSku}</span></>}
              </div>
              {!variantMatched && <div style={{ marginTop: 6 }}><span className="tag warn">Chưa khớp variant · không tính lãi gộp</span></div>}
              <div className="row flex-wrap" style={{ gap: 8, marginTop: 6, fontSize: 12.5 }}>
                {sellPrice != null && sellPrice > 0 && <span className="tag off">Giá bán: <strong className="mono">{usd(sellPrice)}</strong></span>}
                {estMargin != null && (
                  <span className={`tag ${estMargin >= 0 ? 'ok' : 'danger'}`}>
                    Lãi gộp ước tính: <strong className="mono">{usd(estMargin)}</strong>
                  </span>
                )}
                <span className={`tag ${f.inStock ? 'ok' : 'danger'}`}>{f.inStock ? 'Còn hàng' : 'Hết hàng'}</span>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Xưởng"><Select value={String(f.supplierId)} disabled={!!m.id} onChange={(v) => setF({ ...f, supplierId: Number(v) })} options={sups.map((s) => ({ value: String(s.id), label: s.name }))} /></Field>
          <Field label="Sản phẩm"><Select value={String(f.productId)} disabled={!!m.id} onChange={(v) => selectProduct(Number(v))} options={products.map((p) => ({ value: String(p.id), label: p.name, hint: TYPE_VN[p.type] ?? p.type }))} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Màu (theo Threadrop)">
            <input className="inp" value={f.color} disabled={!!m.id} onChange={(e) => setF({ ...f, color: e.target.value })} />
            {!m.id && availColors.length > 0 && (
              <div className="row flex-wrap" style={{ gap: 4, marginTop: 6 }}>
                {availColors.slice(0, 6).map((c) => (
                  <button key={c} type="button" className="btn ghost sm" style={{ height: 24, fontSize: 11.5, padding: '0 8px' }} onClick={() => setF({ ...f, color: c })}>{c}</button>
                ))}
              </div>
            )}
            <FieldError error={err} name="color" />
          </Field>
          <Field label="Kích cỡ">
            <input className="inp" value={f.size} disabled={!!m.id} onChange={(e) => setF({ ...f, size: e.target.value })} />
            {!m.id && availSizes.length > 0 && (
              <div className="row flex-wrap" style={{ gap: 4, marginTop: 6 }}>
                {availSizes.slice(0, 8).map((sz) => (
                  <button key={sz} type="button" className="btn ghost sm" style={{ height: 24, fontSize: 11.5, padding: '0 8px' }} onClick={() => setF({ ...f, size: sz })}>{sz}</button>
                ))}
              </div>
            )}
            <FieldError error={err} name="size" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Mã biến thể tại xưởng"><input className="inp" value={f.supplierVariantId} onChange={(e) => setF({ ...f, supplierVariantId: e.target.value })} /><FieldError error={err} name="supplierVariantId" /></Field>
          <Field label="Tên màu tại xưởng"><input className="inp" value={f.supplierColor} onChange={(e) => setF({ ...f, supplierColor: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3" style={{ alignItems: 'end' }}>
          <Field label="Giá vốn (USD)"><input className="inp" type="number" min={0} max={10000} step="0.01" value={f.cost} onChange={(e) => setF({ ...f, cost: Number(e.target.value) })} /><FieldError error={err} name="cost" /></Field>
          <div style={{ paddingBottom: 6 }}>
            <Toggle on={f.inStock} onChange={(v) => setF({ ...f, inStock: v })} label="Còn hàng tại xưởng" />
          </div>
        </div>
        {err != null && <div className="err-msg">{errText(err)}</div>}
      </fieldset>
    </Modal>
  )
}
