import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../lib/api'
import { dateVN, useNow } from '../lib/format'
import { Confirm, EmptyState as Empty, ErrorState, FieldError, ImageField, Skeleton as Loading, Modal, PageHeader, ProductImg, Tabs, errCls, errText, useToast } from './ui'
import { ListTable } from './ListTable'
import { Field, Toggle } from './common'
import { useAuth } from '../lib/auth'

interface Banner { id: number; title: string; text: string; tag: string; kicker: string; imageUrl?: string | null; mobileImageUrl?: string | null; ctaText: string; ctaLink: string; isActive: boolean; sort: number; startsAt?: string | null; endsAt?: string | null }
interface Col { id: number; name: string; slug: string; description: string; story: string; accentColor: string | null; dropDate: string | null; imageUrl?: string | null; isVisible: boolean; showOnHome: boolean; sort: number; productIds: number[] }
interface Prod { id: number; name: string; type: string; image?: string; mockColor?: string; isVisible: boolean; collection: string }

export default function Storefront() {
  const [sp, setSp] = useSearchParams()
  const rawTab = sp.get('tab')
  const tab = rawTab === 'collections' ? 'collections' : rawTab === 'home' ? 'home' : 'banners'
  return (
    <>
      <PageHeader title="Giao diện cửa hàng" actions={<a className="ops-btn" href="/" target="_blank" rel="noreferrer">Xem cửa hàng ↗</a>} />
      <div className="page">
        <Tabs label="Nội dung cửa hàng" value={tab} onChange={value => setSp({ tab: value })} items={[{ value: 'banners', label: 'Banner trang chủ' }, { value: 'home', label: 'Nội dung trang chủ' }, { value: 'collections', label: 'Bộ sưu tập' }]} />
        <div style={{ marginTop: 20 }}>
          {tab === 'banners' ? <Banners /> : tab === 'home' ? <HomeConfig /> : <Collections />}
        </div>
      </div>
    </>
  )
}

function HomeConfig() {
  const qc = useQueryClient()
  const toast = useToast()
  const { user } = useAuth()
  const canEdit = user?.role !== 'Support'
  const q = useQuery({ queryKey: ['admin-settings'], queryFn: () => api<Record<string, unknown>>('/api/admin/settings') })
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  if (q.isPending) return <Loading />
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />
  const val = (k: string) => draft[k] ?? String(q.data?.[k] ?? '')
  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }))
  const save = async () => {
    setBusy(true)
    try {
      await api('/api/admin/settings', { method: 'PUT', body: { ...q.data, ...draft } })
      toast('Đã lưu nội dung trang chủ')
      setDraft({})
      qc.invalidateQueries({ queryKey: ['admin-settings'] })
      qc.invalidateQueries({ queryKey: ['settings'] })
      qc.invalidateQueries({ queryKey: ['home'] })
    } catch (e) { toast(errText(e), 'warn') } finally { setBusy(false) }
  }
  return (
    <div className="pe-card" style={{ padding: 24, display: 'grid', gap: 18 }}>
      <div>
        <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Cấu hình nội dung trang chủ</h2>
        <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>Chỉnh thanh thông báo trên cùng, tiêu đề và mô tả hiển thị trực tiếp trên trang chủ.</p>
      </div>
      <Field label="Thanh thông báo trên cùng (Announcement bar)">
        <input className="inp" disabled={!canEdit} value={val('announcement')} onChange={(e) => set('announcement', e.target.value)} placeholder="Free US shipping over $75 · Printed to order in 3–5 days" />
      </Field>
      <Field label="Tiêu đề chính trang chủ">
        <input className="inp" disabled={!canEdit} value={val('heroTitle')} onChange={(e) => set('heroTitle', e.target.value)} placeholder="Wear your aesthetic." />
      </Field>
      <Field label="Mô tả phụ trang chủ">
        <textarea className="inp" rows={3} disabled={!canEdit} value={val('heroText')} onChange={(e) => set('heroText', e.target.value)} placeholder="Graphic tees, hoodies and layers..." />
      </Field>
      <Field label="Email hỗ trợ hiển thị ở chân trang">
        <input className="inp" disabled={!canEdit} value={val('supportEmail')} onChange={(e) => set('supportEmail', e.target.value)} placeholder="hello@threadrop.com" />
      </Field>
      {canEdit && (
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn pri" disabled={busy || Object.keys(draft).length === 0} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
        </div>
      )}
    </div>
  )
}

// ---------------- Banner ----------------
const emptyBanner = { title: '', text: '', tag: '', kicker: '', imageUrl: null, mobileImageUrl: null, ctaText: 'Shop now', ctaLink: '/shop', isActive: true, startsAt: null, endsAt: null }

function Banners() {
  const qc = useQueryClient()
  const toast = useToast()
  const { user } = useAuth()
  const canEdit = user?.role !== 'Support'
  const q = useQuery({ queryKey: ['banners'], queryFn: () => api<Banner[]>('/api/admin/banners') })
  const [edit, setEdit] = useState<Partial<Banner> | null>(null)
  const [del, setDel] = useState<Banner | null>(null)
  const refresh = () => { qc.invalidateQueries({ queryKey: ['banners'] }); qc.invalidateQueries({ queryKey: ['home'] }) }
  const now = useNow()
  const [saving, setSaving] = useState(false)
  const live = (b: Banner) => b.isActive && (!b.startsAt || new Date(b.startsAt).getTime() <= now) && (!b.endsAt || new Date(b.endsAt).getTime() > now)
  const reorder = async (list: Banner[], from: number, to: number) => {
    if (saving) return
    setSaving(true)
    const a = [...list]; const [x] = a.splice(from, 1); a.splice(to, 0, x)
    qc.setQueryData(['banners'], a)
    try { await api('/api/admin/banners/reorder', { body: { ids: a.map((b) => b.id) } }); toast('Đã đổi thứ tự'); refresh() } catch (e) { toast(errText(e), 'warn'); refresh() } finally { setSaving(false) }
  }
  const toggle = async (b: Banner) => {
    if (saving) return
    setSaving(true)
    try { await api(`/api/admin/banners/${b.id}`, { method: 'PUT', body: { ...b, isActive: !b.isActive } }); toast(b.isActive ? 'Đã ẩn ảnh bìa' : 'Đã bật ảnh bìa'); refresh() } catch (e) { toast(errText(e), 'warn') } finally { setSaving(false) }
  }
  return (
    <>
      <div className="between flex-wrap" style={{ marginBottom: 20, gap: 16 }}>
        <p className="muted" style={{ fontSize: 13 }}>Ảnh bìa hiển thị theo thứ tự dưới đây. Nếu không có ảnh bìa đang bật, cửa hàng dùng nội dung mặc định trong Cài đặt.</p>
        {canEdit && <button className="btn pri sm" onClick={() => setEdit({ ...emptyBanner })}>Thêm ảnh bìa</button>}
      </div>
      {q.isPending ? <Loading /> : q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.data.length === 0 ? <Empty title="Chưa có ảnh bìa" action={canEdit && <button className="btn pri sm" onClick={() => setEdit({ ...emptyBanner })}>Thêm ảnh bìa</button>} /> : (
        <div className="grid gap-3">
          {q.data.map((b, i) => (
            <div key={b.id} className="pe-card ops-banner-card" style={{ display: 'grid', gridTemplateColumns: '28px 160px minmax(0,480px) max-content', justifyContent: 'start', gap: 16, alignItems: 'center', padding: 20 }}>
              <div className="grid gap-1">
                <button className="x-btn" disabled={saving || !canEdit || i === 0} onClick={() => reorder(q.data, i, i - 1)} aria-label="Lên">↑</button>
                <button className="x-btn" disabled={saving || !canEdit || i === q.data.length - 1} onClick={() => reorder(q.data, i, i + 1)} aria-label="Xuống">↓</button>
              </div>
              <div style={{ position: 'relative', aspectRatio: '16/8', borderRadius: 8, overflow: 'hidden', background: '#141414' }}>
                {b.imageUrl && <img src={b.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />}
                {b.title.trim() && <div style={{ position: 'absolute', left: 10, bottom: 8, right: 10, color: '#fff', font: '600 16px/1.3 var(--font-sans)', whiteSpace: 'pre-line' }}>{b.title}</div>}
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600 }}>{b.title.trim() ? b.title.replace(/\n/g, ' ') : `Ảnh bìa #${i + 1}`}</span>
                  <span className={`status ${live(b) ? 'ok' : !b.isActive ? 'off' : 'warn'}`}><i />{live(b) ? 'Đang hiển thị' : !b.isActive ? 'Đã ẩn' : 'Ngoài lịch'}</span>
                </div>
                <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                  {b.tag && `${b.tag} · `}
                  {b.ctaText ? <>{b.ctaText} → <span style={{ fontSize: 12 }}>{b.ctaLink}</span></> : (b.kicker || <span style={{ fontSize: 12 }}>{b.ctaLink}</span>)}
                </div>
                {(b.startsAt || b.endsAt) && <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>Lịch: {b.startsAt ? dateVN(b.startsAt) : '…'} → {b.endsAt ? dateVN(b.endsAt) : '…'}</div>}
                {!b.imageUrl && <div className="warn" style={{ fontSize: 12, marginTop: 2 }}>Chưa có ảnh — hiện nền đen</div>}
              </div>
              {canEdit && <div className="row" style={{ gap: 8 }}>
                <button className="btn ghost sm" disabled={saving} onClick={() => toggle(b)}>{b.isActive ? 'Ẩn' : 'Hiện'}</button>
                <button className="btn ghost sm" onClick={() => setEdit(b)}>Sửa</button>
                <button className="x-btn" onClick={() => setDel(b)} aria-label="Xoá">×</button>
              </div>}
            </div>
          ))}
        </div>
      )}
      {edit && <BannerModal b={edit} onClose={() => setEdit(null)} onSaved={() => { toast('Đã lưu ảnh bìa'); refresh() }} />}
      {del && <Confirm title={`Xoá ảnh bìa “${del.title.trim() ? del.title.replace(/\n/g, ' ') : `#${del.id}`}”?`} danger confirmLabel="Xoá" onClose={() => setDel(null)}
        onConfirm={async () => { await api(`/api/admin/banners/${del.id}`, { method: 'DELETE' }); toast('Đã xoá'); refresh() }} />}
    </>
  )
}

function BannerModal({ b, onClose, onSaved }: { b: Partial<Banner>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ ...emptyBanner, ...b, startsAt: b.startsAt?.slice(0, 10) ?? '', endsAt: b.endsAt?.slice(0, 10) ?? '' })
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const inp = (k: keyof typeof f, label: string, ph?: string) => (
    <Field label={label}><input className={`inp${errCls(err, String(k))}`} value={String(f[k] ?? '')} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} /><FieldError error={err} name={String(k)} /></Field>
  )
  return (
    <Modal wide title={b.id ? 'Sửa ảnh bìa' : 'Thêm ảnh bìa'} onClose={() => { if (!busy) onClose() }} footer={<><button className="btn ghost" disabled={busy} onClick={onClose}>Huỷ</button>
      <button className="btn pri" disabled={busy} onClick={async () => {
        setBusy(true); setErr(null)
        try {
          await api(b.id ? `/api/admin/banners/${b.id}` : '/api/admin/banners', { method: b.id ? 'PUT' : 'POST', body: { ...f, startsAt: f.startsAt || null, endsAt: f.endsAt || null } })
          onSaved(); onClose()
        } catch (e) { setErr(e) } finally { setBusy(false) }
      }}>Lưu</button></>}>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'minmax(0,1fr) 300px' }}>
        <div className="grid gap-3 content-start">
          <Field label="Tiêu đề (tuỳ chọn, Enter để xuống dòng)"><textarea className={`inp${errCls(err, 'title')}`} rows={2} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="concrete season,&#10;printed on demand." /><FieldError error={err} name="title" /></Field>
          <Field label="Mô tả"><textarea className="inp" rows={2} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">{inp('tag', 'Nhãn nổi bật', 'New drop')}{inp('kicker', 'Dòng nhỏ', 'DROP 014 · NOV 14')}</div>
          <div className="grid grid-cols-2 gap-3">{inp('ctaText', 'Chữ nút', 'Shop the drop')}{inp('ctaLink', 'Đường dẫn nút', '/shop?collection=drop-014')}</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bắt đầu hiện (tuỳ chọn)"><input type="date" className="inp" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></Field>
            <Field label="Kết thúc (tuỳ chọn)"><input type="date" className={`inp${errCls(err, 'endsAt')}`} value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /><FieldError error={err} name="endsAt" /></Field>
          </div>
          <Toggle on={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} label="Bật" />
          {err != null && (!(err instanceof ApiError) || Object.keys(err.errors).length === 0) && <div className="err-msg">{errText(err)}</div>}
        </div>
        <div className="grid gap-3 content-start">
          <ImageField label="Ảnh máy tính (~2400×1400)" value={f.imageUrl} folder="banners" onChange={(u) => setF({ ...f, imageUrl: u })} />
          <ImageField label="Ảnh điện thoại (tuỳ chọn, ~1080×1500)" value={f.mobileImageUrl} folder="banners" ratio="4/5" onChange={(u) => setF({ ...f, mobileImageUrl: u })} />
          <div style={{ position: 'relative', aspectRatio: '16/9', borderRadius: 8, overflow: 'hidden', background: '#141414', color: '#fff', padding: 12, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
            {f.imageUrl && <img src={f.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ opacity: f.tag.trim() || f.title.trim() || f.ctaText.trim() ? 0.85 : 1 }} />}
            {(f.tag.trim() || f.title.trim() || f.ctaText.trim()) && (
              <div style={{ position: 'relative' }}>
                {f.tag.trim() && <span className="tag mint" style={{ height: 16, fontSize: 9 }}>{f.tag}</span>}
                {f.title.trim() && <div style={{ font: '600 20px/1.3 var(--font-sans)', whiteSpace: 'pre-line', marginTop: f.tag.trim() ? 6 : 0 }}>{f.title}</div>}
                {f.ctaText.trim() && <div style={{ marginTop: 6 }}><span className="tag mint" style={{ height: 18, fontSize: 9 }}>{f.ctaText}</span></div>}
              </div>
            )}
          </div>
          <span className="faint" style={{ fontSize: 11.5 }}>Xem trước</span>
        </div>
      </div>
    </Modal>
  )
}

// ---------------- Collection ----------------
const emptyCol = { name: '', slug: '', description: '', story: '', accentColor: null as string | null, dropDate: null as string | null, imageUrl: null as string | null, isVisible: true, showOnHome: false, productIds: [] as number[] }

function Collections() {
  const qc = useQueryClient()
  const toast = useToast()
  const { user } = useAuth()
  const canEdit = user?.role !== 'Support'
  const q = useQuery({ queryKey: ['admin-collections'], queryFn: () => api<Col[]>('/api/admin/collections') })
  const prods = useQuery({ queryKey: ['admin-products', {}], queryFn: () => api<Prod[]>('/api/admin/products') })
  const [edit, setEdit] = useState<(Partial<Col> & typeof emptyCol) | null>(null)
  const [del, setDel] = useState<Col | null>(null)
  const [saving, setSaving] = useState(false)
  const refresh = () => { ['admin-collections', 'home', 'products', 'admin-product'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })) }
  const reorder = async (list: Col[], from: number, to: number) => {
    if (saving) return
    setSaving(true)
    const a = [...list]; const [x] = a.splice(from, 1); a.splice(to, 0, x)
    qc.setQueryData(['admin-collections'], a)
    try { await api('/api/admin/collections/reorder', { body: { ids: a.map((c) => c.id) } }); toast('Đã đổi thứ tự'); refresh() } catch (e) { toast(errText(e), 'warn'); refresh() } finally { setSaving(false) }
  }
  const pmap = new Map((prods.data ?? []).map((p) => [p.id, p]))
  return (
    <>
      <div className="between flex-wrap" style={{ marginBottom: 20, gap: 16 }}>
        <p className="muted" style={{ fontSize: 13 }}>Bộ sưu tập xuất hiện trong danh mục cửa hàng. Bật “Trang chủ” để giới thiệu nhóm sản phẩm ngay dưới ảnh bìa.</p>
        {canEdit && <button className="btn pri sm" onClick={() => setEdit({ ...emptyCol })}>Thêm bộ sưu tập</button>}
      </div>
      {q.isPending ? <Loading /> : q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.data.length === 0 ? <Empty title="Chưa có bộ sưu tập" /> : (
        <div className="panel">
          <ListTable listKey="collections" disabled={saving} style={{ minWidth: 700 }} aria-label="Danh sách bộ sưu tập">
            <thead><tr><th style={{ width: 40 }} /><th>Bộ sưu tập</th><th>Sản phẩm</th><th>Hiển thị</th><th>Trang chủ</th><th /></tr></thead>
            <tbody>{q.data.map((c, i) => (
              <tr key={c.id}>
                <td><div className="grid">
                  <button className="x-btn" style={{ height: 18 }} disabled={saving || !canEdit || i === 0} onClick={() => reorder(q.data, i, i - 1)} aria-label="Lên">↑</button>
                  <button className="x-btn" style={{ height: 18 }} disabled={saving || !canEdit || i === q.data.length - 1} onClick={() => reorder(q.data, i, i + 1)} aria-label="Xuống">↓</button></div></td>
                <td><div className="row" style={{ gap: 10 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 6, overflow: 'hidden', background: 'var(--color-sunk)', flex: 'none' }}>{c.imageUrl && <img src={c.imageUrl} alt="" className="w-full h-full object-cover" />}</div>
                  <div><div style={{ fontWeight: 500 }}>{c.name}</div><div className="faint" style={{ fontSize: 11 }}>/shop?collection={c.slug}</div></div></div></td>
                <td><div className="row" style={{ gap: 4 }}>
                  {c.productIds.slice(0, 5).map((id) => { const p = pmap.get(id); return p && <div key={id} style={{ width: 28 }} title={p.name}><ProductImg src={p.image} type={p.type} color={p.mockColor} alt={p.name} className="r11" style={{ borderRadius: 4 }} /></div> })}
                  <span className="muted" style={{ fontSize: 13, marginLeft: 4 }}>{c.productIds.length}</span></div></td>
                <td><span className={`status ${c.isVisible ? 'ok' : 'off'}`}><i />{c.isVisible ? 'Đang hiển thị' : 'Đã ẩn'}</span></td>
                <td>{c.showOnHome ? <span className="pe-badge on">Trang chủ</span> : <span className="faint">—</span>}</td>
                <td className="num">{canEdit && <><button className="btn ghost sm" onClick={() => setEdit({ ...emptyCol, ...c })}>Sửa</button><button className="x-btn" style={{ display: 'inline-flex', marginLeft: 4 }} onClick={() => setDel(c)} aria-label="Xoá">×</button></>}</td>
              </tr>))}</tbody>
          </ListTable>
        </div>
      )}
      {edit && (prods.isPending ? <Modal title="Chọn sản phẩm" onClose={() => setEdit(null)}><Loading /></Modal> : prods.isError ? <Modal title="Không thể tải sản phẩm" onClose={() => setEdit(null)}><ErrorState error={prods.error} retry={() => prods.refetch()} /></Modal> : <ColModal c={edit} prods={prods.data ?? []} onClose={() => setEdit(null)} onSaved={() => { toast('Đã lưu bộ sưu tập'); refresh() }} />)}
      {del && <Confirm title={`Xoá bộ sưu tập “${del.name}”?`} danger confirmLabel="Xoá" onClose={() => setDel(null)} body="Sản phẩm không bị xoá, chỉ bỏ khỏi bộ sưu tập."
        onConfirm={async () => { await api(`/api/admin/collections/${del.id}`, { method: 'DELETE' }); toast('Đã xoá'); refresh() }} />}
    </>
  )
}

function ColModal({ c, prods, onClose, onSaved }: { c: Partial<Col> & typeof emptyCol; prods: Prod[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState(c)
  const [err, setErr] = useState<unknown>(null)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const sel = f.productIds
  const toggle = (id: number) => setF({ ...f, productIds: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id] })
  const list = prods.filter((p) => !search || p.name.toLowerCase().includes(search.toLowerCase()))
  return (
    <Modal wide title={c.id ? `Sửa “${c.name}”` : 'Thêm bộ sưu tập'} onClose={() => { if (!busy) onClose() }} footer={<><button className="btn ghost" disabled={busy} onClick={onClose}>Huỷ</button>
      <button className="btn pri" disabled={busy} onClick={async () => {
        setBusy(true); setErr(null)
        try { await api(c.id ? `/api/admin/collections/${c.id}` : '/api/admin/collections', { method: c.id ? 'PUT' : 'POST', body: f }); onSaved(); onClose() } catch (e) { setErr(e) } finally { setBusy(false) }
      }}>Lưu</button></>}>
      {err != null && <div role="alert" className="err-msg" style={{ marginBottom: 16 }}>{errText(err)}</div>}
      <div className="grid gap-4" style={{ gridTemplateColumns: '300px minmax(0,1fr)' }}>
        <div className="grid gap-3 content-start">
          <Field label="Tên"><input className={`inp${errCls(err, 'name')}`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><FieldError error={err} name="name" /></Field>
          <Field label="Đường dẫn (để trống để tạo từ tên)"><input className={`inp${errCls(err, 'slug')}`} value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /><FieldError error={err} name="slug" /></Field>
          <Field label="Mô tả (tiếng Anh)"><textarea className="inp" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="Câu chuyện bộ sưu tập (tiếng Anh)"><textarea className="inp" rows={3} maxLength={4000} value={f.story} onChange={(e) => setF({ ...f, story: e.target.value })} /></Field>
          <Field label="Màu chủ đạo" hint="Mã màu #RRGGBB, có thể để trống"><input className="inp" value={f.accentColor ?? ''} onChange={(e) => setF({ ...f, accentColor: e.target.value || null })} /></Field>
          <Field label="Ngày ra mắt"><input type="date" className="inp" value={f.dropDate?.slice(0, 10) ?? ''} onChange={(e) => setF({ ...f, dropDate: e.target.value ? `${e.target.value}T00:00:00Z` : null })} /></Field>
          <ImageField label="Ảnh bộ sưu tập" value={f.imageUrl} folder="collections" ratio="4/3" onChange={(u) => setF({ ...f, imageUrl: u })} />
          <Toggle on={f.isVisible} onChange={(v) => setF({ ...f, isVisible: v })} label="Hiện trong cửa hàng" />
          <Toggle on={f.showOnHome} onChange={(v) => setF({ ...f, showOnHome: v })} label="Hiện thành hàng trên trang chủ" />
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="between" style={{ marginBottom: 8 }}><span className="lbl">Sản phẩm · {sel.length} đã chọn</span>
            <label className="search" style={{ width: 200, height: 30 }}>⌕<input placeholder="Tìm" value={search} onChange={(e) => setSearch(e.target.value)} /></label></div>
          <div style={{ maxHeight: 380, overflow: 'auto', border: '1px solid var(--color-line)', borderRadius: 8 }}>
            {list.length === 0 && <Empty title="Không tìm thấy sản phẩm">Thử từ khoá khác hoặc thêm sản phẩm trước.</Empty>}
            {list.map((p) => (
              <label key={p.id} className="row" style={{ gap: 10, padding: '8px 10px', borderBottom: '1px solid var(--color-line)', cursor: 'pointer', background: sel.includes(p.id) ? 'var(--color-ox-bg)' : undefined }}>
                <input type="checkbox" checked={sel.includes(p.id)} onChange={() => toggle(p.id)} />
                <div style={{ width: 32 }}><ProductImg src={p.image} type={p.type} color={p.mockColor} alt={p.name} className="r11" style={{ borderRadius: 4 }} /></div>
                <span style={{ fontSize: 13.5 }}>{p.name}</span>
                {sel.includes(p.id) && <span className="faint" style={{ fontSize: 11, marginLeft: 'auto' }}>#{sel.indexOf(p.id) + 1}</span>}
                {!p.isVisible && <span className="faint" style={{ fontSize: 11, marginLeft: sel.includes(p.id) ? 8 : 'auto' }}>Bản nháp</span>}
              </label>
            ))}
          </div>
          <p className="faint" style={{ fontSize: 12, marginTop: 6 }}>Thứ tự hiển thị theo thứ tự chọn. Sản phẩm ở dạng bản nháp không hiện cho khách.</p>
        </div>
      </div>
    </Modal>
  )
}
