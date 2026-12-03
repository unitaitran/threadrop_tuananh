import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../lib/api'
import { sizeKey, usd } from '../lib/format'
import { Badge, Confirm, ErrorState, IMAGE_ACCEPT, Skeleton as Loading, Modal, Mock, PageHeader, errText, uploadFiles, useToast } from './ui'
import { ListTable } from './ListTable'
import { AESTHETICS, Field, PRODUCT_TYPES, Select, Toggle, TYPE_LABEL, canEditCatalog } from './common'
import { useAuth } from '../lib/auth'
import { ImageLightbox } from './LineItem'
import { newVariantPrice } from '../lib/catalogPolicy'
import { isDrop01Combination } from '../lib/drop01Variants'

type Blank = { id: number }

export interface OptionGroup {
  name: string
  values: string[]
  hasImages?: boolean
  hexes?: Record<string, string>
}

interface Sup {
  id: number
  code: string
  name: string
  isActive: boolean
}

interface V {
  id?: number
  blankId?: number | null
  supplierId?: number | null
  color: string
  colorHex: string
  size: string
  ageGroup: string
  optionValuesJson?: string
  artworkUrl?: string | null
  sku: string
  price: number
  printable: boolean
  unavailableReason?: string | null
  inOrders?: boolean
}

interface Img { url: string; color?: string | null; alt?: string }
interface Art { id?: number; fileUrl: string; printArea: string; dpi: number; version: number; isActive: boolean }
interface P {
  id?: number
  isPreview?: boolean
  name: string
  slug: string
  type: string
  collection: string
  description: string
  story: string
  aesthetic: string | null
  tags: string[]
  isNew: boolean
  isVisible: boolean
  optionsJson: string
  images: Img[]
  variants: V[]
  artworks: Art[]
  collectionIds: number[]
}
interface Col { id: number; name: string; slug: string; isVisible: boolean }

const EMPTY: P = {
  name: '', slug: '', type: 'Tee', collection: '', description: '', story: '', aesthetic: null, tags: [],
  isNew: true, isVisible: false, optionsJson: '[]', images: [], variants: [], artworks: [], collectionIds: [],
}

const PRESET_COLORS: [string, string][] = [
  ['White', '#FFFFFF'], ['Black', '#0A0A0A'], ['Navy', '#2B3A55'], ['Sport Grey', '#9AA7B8'],
  ['Forest', '#3E4A3A'], ['Sand', '#C9B48A'], ['Cardinal', '#7A1E2B'], ['Light Blue', '#9AB8D8'],
]

const COLOR_NAME_RE = /(màu|mau|color|colour)/i
const SIZE_NAME_RE = /(size|kích cỡ|kich co|cỡ|co)/i
const AGE_NAME_RE = /(độ tuổi|do tuoi|tuổi|age|^style$)/i
const isYouthVal = (s: string) => /^Y/i.test(s) || /trẻ em|youth/i.test(s)

function parseOptionsJson(raw?: string | null): OptionGroup[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((g) => g && typeof g.name === 'string' && g.name.trim() && Array.isArray(g.values))
      .map((g) => ({
        name: g.name.trim(),
        values: g.values.map((v: unknown) => String(v).trim()).filter(Boolean),
        hasImages: Boolean(g.hasImages),
        hexes: g.hexes && typeof g.hexes === 'object' ? g.hexes : undefined,
      }))
  } catch {
    return []
  }
}

function deriveInitialOptions(p: P): OptionGroup[] {
  const fromJson = parseOptionsJson(p.optionsJson)
  if (fromJson.length > 0) return fromJson
  if (p.variants.length === 0) return []

  const groups: OptionGroup[] = []
  const hexes: Record<string, string> = {}
  const colors: string[] = []
  for (const v of p.variants) {
    if (v.color && !colors.includes(v.color)) {
      colors.push(v.color)
      hexes[v.color] = v.colorHex || '#0A0A0A'
    }
  }
  if (colors.length > 0) {
    groups.push({ name: 'Màu', values: colors, hasImages: true, hexes })
  }

  const ages = [...new Set(p.variants.map((v) => v.ageGroup).filter(Boolean))]
  if (ages.length > 1) {
    groups.push({ name: 'Độ tuổi', values: ages.map((a) => (a === 'Youth' ? 'Trẻ em' : 'Người lớn')), hasImages: false })
  }

  const sizes = [...new Set(p.variants.map((v) => v.size).filter(Boolean))].sort((a, b) => sizeKey(a) - sizeKey(b))
  if (sizes.length > 0) {
    groups.push({ name: 'Kích cỡ', values: sizes, hasImages: false })
  }
  return groups
}

function parseVariantOptionMap(v: V, groups: OptionGroup[]): Record<string, string> {
  if (v.optionValuesJson) {
    try {
      const m = JSON.parse(v.optionValuesJson)
      if (m && typeof m === 'object' && Object.keys(m).length > 0) return m as Record<string, string>
    } catch { /* fallback below */ }
  }
  const map: Record<string, string> = {}
  for (const g of groups) {
    if (COLOR_NAME_RE.test(g.name) || g.hasImages) {
      if (v.color) map[g.name] = v.color
    } else if (AGE_NAME_RE.test(g.name)) {
      map[g.name] = v.ageGroup === 'Youth' ? 'Trẻ em' : 'Người lớn'
    } else if (SIZE_NAME_RE.test(g.name)) {
      if (v.size) map[g.name] = v.size
    }
  }
  return map
}

function comboKey(map: Record<string, string>, names: string[]): string {
  return names.map((n) => `${n}=${(map[n] ?? '').toLowerCase()}`).join('|')
}

function syncVariantsWithOptions(
  groups: OptionGroup[],
  prevVariants: V[],
  prevGroups: OptionGroup[],
  defaultBlankId?: number | null,
  defaultSupplierId?: number | null,
  productType = 'Tee',
): V[] {
  const activeGroups = groups.filter((g) => g.values.length > 0)
  if (activeGroups.length === 0) {
    return prevVariants.filter((v) => v.inOrders).map((v) => ({ ...v, printable: false, unavailableReason: 'Ngừng bán' }))
  }

  const prevMaps = prevVariants.map((v) => ({ v, map: parseVariantOptionMap(v, prevGroups) }))
  const imageGroup = activeGroups.find((g) => g.hasImages) ?? activeGroups.find((g) => COLOR_NAME_RE.test(g.name)) ?? activeGroups[0]
  const sizeGroup = activeGroups.find((g) => g !== imageGroup && SIZE_NAME_RE.test(g.name)) ?? activeGroups.find((g) => g !== imageGroup)
  const ageGroupDef = activeGroups.find((g) => AGE_NAME_RE.test(g.name))
  const defaultPrice = newVariantPrice(productType, prevVariants[0]?.price)

  let combos: Record<string, string>[] = [{}]
  for (const g of activeGroups) {
    const next: Record<string, string>[] = []
    for (const c of combos) {
      for (const val of g.values) {
        next.push({ ...c, [g.name]: val })
      }
    }
    combos = next
  }

  const names = activeGroups.map((g) => g.name)
  const usedPrevIds = new Set<number>()
  const result: V[] = []

  for (const combo of combos) {
    if (prevVariants.some(v => v.sku.startsWith('D01-')) && !isDrop01Combination(combo)) continue
    let matched = prevMaps.find((pm, idx) => !usedPrevIds.has(idx) && comboKey(pm.map, names) === comboKey(combo, names))
    if (!matched && prevGroups.length > 0) {
      const sharedNames = prevGroups.map((g) => g.name).filter((n) => n in combo)
      if (sharedNames.length > 0) {
        matched = prevMaps.find((pm) => comboKey(pm.map, sharedNames) === comboKey(combo, sharedNames))
      }
    }
    const matchedIdx = matched ? prevMaps.indexOf(matched) : -1
    const isExact = matchedIdx >= 0 && comboKey(prevMaps[matchedIdx].map, names) === comboKey(combo, names)
    if (isExact) usedPrevIds.add(matchedIdx)

    const base = matched?.v
    const colorVal = combo[imageGroup.name] ?? Object.values(combo)[0] ?? 'Mặc định'
    const sizeVal = sizeGroup ? (combo[sizeGroup.name] ?? 'Standard') : 'Standard'
    const rawAge = ageGroupDef ? combo[ageGroupDef.name] : Object.values(combo).find((v) => /^(adult|youth|người lớn|trẻ em)$/i.test(v))
    const ageVal = rawAge ? (isYouthVal(rawAge) ? 'Youth' : 'Adult') : (isYouthVal(sizeVal) ? 'Youth' : 'Adult')
    const hex = imageGroup.hexes?.[colorVal] ?? base?.colorHex ?? '#0A0A0A'
    // Inherit artwork from exact match or any existing variant of the same color
    const colorArtwork = base?.artworkUrl ?? prevVariants.find((pv) => pv.color.toLowerCase() === colorVal.toLowerCase() && pv.artworkUrl)?.artworkUrl ?? null

    result.push({
      id: isExact ? base?.id : undefined,
      blankId: base?.blankId ?? defaultBlankId ?? null,
      supplierId: base?.supplierId ?? defaultSupplierId ?? null,
      color: colorVal,
      colorHex: hex,
      size: sizeVal,
      ageGroup: ageVal,
      optionValuesJson: JSON.stringify(combo),
      artworkUrl: colorArtwork,
      sku: isExact ? (base?.sku ?? '') : '',
      price: base?.price ?? defaultPrice,
      printable: base?.printable ?? true,
      unavailableReason: isExact ? base?.unavailableReason : null,
      inOrders: isExact ? base?.inOrders : false,
    })
  }

  prevVariants.forEach((v, idx) => {
    if (v.inOrders && !usedPrevIds.has(idx)) {
      result.push({ ...v, printable: false, unavailableReason: v.unavailableReason || 'Ngừng bán' })
    }
  })

  return result
}

export default function ProductEdit() {
  const { id } = useParams()
  const isNew = id === 'new'
  const q = useQuery({ queryKey: ['admin-product', id], queryFn: () => api<P>(`/api/admin/products/${id}`), enabled: !isNew })
  const blanks = useQuery({ queryKey: ['blanks'], queryFn: () => api<Blank[]>('/api/admin/blanks') })
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => api<Sup[]>('/api/admin/suppliers') })
  const cols = useQuery({ queryKey: ['admin-collections'], queryFn: () => api<Col[]>('/api/admin/collections') })

  if ((!isNew && q.isPending) || blanks.isPending || suppliers.isPending || cols.isPending) return <div className="pe-wrap"><Loading rows={8} /></div>
  if (q.isError) return <div className="pe-wrap"><ErrorState error={q.error} retry={() => q.refetch()} /></div>
  if (blanks.isError || suppliers.isError || cols.isError) {
    return <div className="pe-wrap"><ErrorState error={blanks.error ?? suppliers.error ?? cols.error} retry={() => { blanks.refetch(); suppliers.refetch(); cols.refetch() }} /></div>
  }

  const fallbackArt = q.data?.artworks?.find((a) => a.printArea === 'Front' && a.isActive)?.fileUrl ?? q.data?.artworks?.find((a) => a.printArea === 'Front')?.fileUrl ?? null
  const initial: P = isNew
    ? EMPTY
    : {
        ...EMPTY,
        ...q.data!,
        optionsJson: q.data!.optionsJson || '[]',
        collectionIds: q.data!.collectionIds ?? [],
        variants: (q.data!.variants ?? []).map((v) => ({ ...v, artworkUrl: v.artworkUrl ?? fallbackArt })),
      }

  return <Editor key={id} initial={initial} blanks={blanks.data!} suppliers={suppliers.data!} cols={cols.data!} />
}

function Editor({ initial, blanks, suppliers, cols }: { initial: P; blanks: Blank[]; suppliers: Sup[]; cols: Col[] }) {
  const [p, setP] = useState<P>(initial)
  const [saved, setSaved] = useState<P>(initial)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const [err, setErr] = useState<unknown>(null)
  const [confirm, setConfirm] = useState(false)
  const [del, setDel] = useState(false)
  const [publish, setPublish] = useState(false)

  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const { user } = useAuth()
  const canEdit = canEditCatalog(user?.role)

  const dirty = JSON.stringify(p) !== JSON.stringify(saved)


  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const set = <K extends keyof P>(k: K, v: P[K]) => setP((x) => ({ ...x, [k]: v }))

  const save = async () => {
    if (saving.current || !canEdit) return
    saving.current = true
    setBusy(true); setErr(null)
    try {
      const firstArtwork = p.variants.find((v) => v.artworkUrl)?.artworkUrl
      const front = p.artworks.find((a) => a.printArea === 'Front')
      const syncedArtworks: Art[] = [
        ...p.artworks.filter((a) => a.printArea !== 'Front'),
        ...(firstArtwork ? [{ id: front?.id, fileUrl: firstArtwork, printArea: 'Front', dpi: front?.dpi ?? 300, version: front?.version ?? 1, isActive: true }] : p.artworks.filter((a) => a.printArea === 'Front')),
      ]
      const primaryCollectionName = p.collectionIds.map((cid) => cols.find((c) => c.id === cid)?.name).find(Boolean) ?? p.collection
      const body = {
        ...p,
        collection: primaryCollectionName,
        story: p.story,
        artworks: syncedArtworks.map((a) => ({ ...a, id: a.id ?? null })),
        variants: p.variants.map((v) => ({
          ...v,
          id: v.id ?? null,
          blankId: v.blankId || null,
          supplierId: v.supplierId || null,
          sku: v.sku || null,
          optionValuesJson: v.optionValuesJson || '{}',
          artworkUrl: v.artworkUrl || null,
        })),
      }
      const r = await api<{ id: number }>(p.id ? `/api/admin/products/${p.id}` : '/api/admin/products', { method: p.id ? 'PUT' : 'POST', body })
      const fresh = await api<P>(`/api/admin/products/${r.id}`)
      const nextFallbackArt = fresh.artworks?.find((a) => a.printArea === 'Front' && a.isActive)?.fileUrl ?? fresh.artworks?.find((a) => a.printArea === 'Front')?.fileUrl ?? null
      const next: P = {
        ...EMPTY,
        ...fresh,
        optionsJson: fresh.optionsJson || '[]',
        collectionIds: fresh.collectionIds ?? [],
        variants: (fresh.variants ?? []).map((v) => ({ ...v, artworkUrl: v.artworkUrl ?? nextFallbackArt })),
      }
      setP(next); setSaved(next)
      toast('Đã lưu sản phẩm')
      ;['admin-products', 'products', 'product', 'aesthetic-catalog', 'admin-product', 'admin-collections'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
      if (!p.id) nav(`/ops/products/${r.id}`, { replace: true })
    } catch (e) { setErr(e); throw e }
    finally { saving.current = false; setBusy(false) }
  }

  return (
    <div className="pe-wrap ops-product-editor">
      <style>{`
        .ops-product-editor .pe-vt { max-width: 100%; }
        .ops-product-editor .pe-media { grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); }
        .ops-product-editor .pe-m.first { grid-column: auto; grid-row: auto; }
        .ops-product-editor .pe-opt-card { border: 1px solid var(--color-line); border-radius: 10px; padding: 14px 16px; background: #fbfdfc; transition: border-color 180ms ease, box-shadow 180ms ease, opacity 160ms ease, transform 180ms ease; }
        .ops-product-editor .pe-opt-card.is-dragging { opacity: .5; }
        .ops-product-editor .pe-opt-card.is-drop { border-color: var(--color-ox); box-shadow: 0 0 0 2px rgba(15, 122, 94, .18); background: #f2fbf7; }
        .ops-product-editor .pe-val.is-draggable { cursor: grab; transition: border-color 140ms, box-shadow 140ms, opacity 140ms, transform 140ms; }
        .ops-product-editor .pe-val.is-draggable:active { cursor: grabbing; }
        .ops-product-editor .pe-val.is-dragging { opacity: .4; }
        .ops-product-editor .pe-val.is-drop { border-color: var(--color-ox); box-shadow: 0 0 0 2px rgba(15, 122, 94, .22); transform: scale(1.04); }
        .ops-product-editor .pe-grip { display: inline-flex; align-items: center; color: var(--color-ink3); cursor: grab; font-size: 12px; letter-spacing: -1px; user-select: none; }
        .ops-product-editor .pe-opt-card + .pe-opt-card { margin-top: 10px; }
        .ops-product-editor .pe-opt-empty { margin: 14px 16px 16px; padding: 24px 20px; border: 1.5px dashed var(--color-line2); border-radius: 12px; text-align: center; background: #fafcfb; }
        .ops-product-editor .pe-mockup-slot { width: 84px; height: 84px; border-radius: 10px; border: 1px solid var(--color-line); background: #f8faf9; flex: none; padding: 4px; }
        .ops-product-editor .pe-mockup-slot.sm { width: 64px; height: 64px; border-radius: 8px; padding: 3px; }
        .ops-product-editor .pe-mockup-slot img { width: 100%; height: 100%; object-fit: contain; display: block; border-radius: 6px; }
        .ops-product-editor .pe-art-slot { width: 84px; height: 84px; border-radius: 10px; flex: none; }
        .ops-product-editor .pe-art-slot.sm { width: 64px; height: 64px; border-radius: 8px; }
        .ops-product-editor .pe-art-slot .slot-empty { font-size: 11px; gap: 3px; padding: 4px; }
        .ops-product-editor .pe-art-slot .slot-empty svg { width: 20px; height: 20px; }
        .ops-product-editor .pe-art-slot .slot-overlay-link { font-size: 11.5px; }
        .ops-product-editor .pe-art-slot .slot-del { width: 22px; height: 22px; border-bottom-left-radius: 7px; }
        .ops-product-editor .pe-art-slot .slot-del svg { width: 11px; height: 11px; }
        .ops-product-editor .pe-chev { display: inline-flex; transition: transform 220ms cubic-bezier(.22, 1, .36, 1); color: var(--color-ink3); }
        .ops-product-editor .pe-chev.is-open { transform: rotate(180deg); color: var(--color-ox); }
        .ops-product-editor .pe-sub > td { transition: opacity 180ms ease; }
        .ops-product-editor .pe-sub.is-off { background: #f6f8f9; }
        .ops-product-editor .pe-sub.is-off > td:not(:last-child) { opacity: .45; }
        .ops-product-editor .pe-restore-btn { width: 28px; height: 28px; border-radius: 7px; border: 1px solid var(--color-ox-border); background: var(--color-ox-bg); color: var(--color-ox); font-size: 14px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; transition: background-color 140ms, transform 140ms; }
        .ops-product-editor .pe-restore-btn:hover { background: var(--color-ox); color: #ffffff; transform: scale(1.06); }
        @media (max-width: 600px) {
          .ops-product-editor .pe-vt tr { display: flex; }
          .ops-product-editor .pe-vt tr > :is(td, th) { flex: 0 0 108px; height: auto; white-space: normal; overflow-wrap: anywhere; }
          .ops-product-editor .pe-vt tr > :is(td, th):nth-child(3) { order: -1; flex-basis: 210px; }
          .ops-product-editor .pe-vt tr > :is(td, th):nth-child(4) { flex-basis: 175px; }
        }
      `}</style>

      <PageHeader title={p.name || 'Sản phẩm mới'} actions={<>
          <Link to="/ops/products" className="ops-btn" aria-label="Quay lại">Quay lại sản phẩm</Link>
          {p.id && <a className="btn ghost sm" href={`/p/${p.slug}`} target="_blank" rel="noreferrer">Xem trên web ↗</a>}
          {canEdit && p.id && !p.isPreview && <button className="btn ghost sm" onClick={() => setDel(true)}>Xoá</button>}
          {canEdit && <button className="btn pri sm" disabled={!dirty || busy} onClick={() => { if (p.isVisible || saved.isVisible) setConfirm(true); else void save().catch(() => {}) }}>{busy ? 'Đang lưu…' : 'Lưu'}</button>}
          {canEdit && p.id && p.isPreview && <button className="btn pri sm" disabled={dirty || busy} title={dirty ? 'Lưu thay đổi trước khi phát hành' : undefined} onClick={() => setPublish(true)}>Phát hành</button>}
        </>}>
          <Badge tone={p.isVisible ? 'ok' : 'off'}>{p.isPreview ? 'Preview' : p.isVisible ? 'Đang bán' : 'Bản nháp'}</Badge>
      </PageHeader>

      {err != null && <div className="pe-err" role="alert">{errText(err)}{err instanceof ApiError && Object.keys(err.errors).length > 0 && <ul>{Object.values(err.errors).flat().map((message, i) => <li key={i}>{message}</li>)}</ul>}</div>}

      <fieldset disabled={!canEdit || busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="pe-grid">
          <div className="editor-content grid grid-cols-1 gap-4 min-w-0">
            <section className="pe-card">
              <h2 className="pe-h">Thông tin sản phẩm</h2>
              <Field label="Tên sản phẩm"><input className="inp" value={p.name} onChange={(e) => set('name', e.target.value)} placeholder="VD: Threadrop Graphic Tee" /></Field>
              <Field label="Mô tả ngắn" className="mt-3" hint={`${p.description.length}/600 · hiện dưới tên sản phẩm trên web`}>
                <textarea className="inp" style={{ height: 'auto', minHeight: 100 }} rows={3} maxLength={600} value={p.description} onChange={(e) => set('description', e.target.value)} placeholder="1–3 câu tiếng Anh: hình in, chất liệu và dáng áo." />
              </Field>
            </section>

            <Media p={p} set={set} canEdit={canEdit} />

            <Variants
              p={p}
              setP={setP}
              blanks={blanks}
              suppliers={suppliers}
              canEdit={canEdit}
            />
            <PrintFiles p={p} set={set} canEdit={canEdit} />
          </div>

          <aside className="grid grid-cols-1 gap-4 content-start">
            <section className="pe-card">
              <div className="pe-h">Trạng thái</div>
              {p.isPreview ? <p className="muted" style={{ fontSize: 13 }}>Preview · Chưa phát hành</p> : <Select value={p.isVisible ? 'active' : 'draft'} disabled={!canEdit} onChange={(v) => set('isVisible', v === 'active')}
                options={[{ value: 'active', label: 'Đang bán', tone: 'ok' }, { value: 'draft', label: 'Bản nháp', tone: 'off' }]} />}
              <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>{p.isPreview ? 'Chỉnh sửa và lưu trước khi phát hành. Khách chưa thể đặt hàng.' : p.isVisible ? 'Đang hiển thị trên cửa hàng.' : 'Ẩn — khách không thấy, không mua được.'}</p>
              <div style={{ marginTop: 12 }}><Toggle on={p.isNew} onChange={(v) => canEdit && set('isNew', v)} label="Nhãn sản phẩm mới" /></div>
            </section>

            <section className="pe-card">
              <div className="between"><span className="pe-h" style={{ margin: 0 }}>Bộ sưu tập</span><Link className="link" style={{ fontSize: 12 }} to="/ops/storefront?tab=collections">Quản lý</Link></div>
              <div className="flex flex-wrap gap-1.5" style={{ marginTop: 10 }}>
                {p.collectionIds.length === 0 && <span className="faint" style={{ fontSize: 13 }}>Chưa thuộc bộ sưu tập nào</span>}
                {p.collectionIds.map((cid) => {
                  const c = cols.find((x) => x.id === cid)
                  return c && (
                    <span key={cid} className="pe-chip">{c.name}{canEdit && <button onClick={() => set('collectionIds', p.collectionIds.filter((x) => x !== cid))} aria-label={`Bỏ ${c.name}`}>×</button>}</span>
                  )
                })}
              </div>
              {canEdit && cols.some((c) => !p.collectionIds.includes(c.id)) && (
                <Select style={{ marginTop: 10 }} value="" placeholder="+ Thêm vào bộ sưu tập" onChange={(v) => v && set('collectionIds', [...p.collectionIds, Number(v)])}
                  options={cols.filter((c) => !p.collectionIds.includes(c.id)).map((c) => ({ value: String(c.id), label: c.name }))} />
              )}
            </section>

            <section className="pe-card">
              <Field label="Gu thẩm mỹ" hint={!p.id ? 'Bắt buộc cho sản phẩm mới' : undefined}>
                <Select value={p.aesthetic ?? ''} placeholder="Chọn gu" onChange={(v) => set('aesthetic', v || null)} options={AESTHETICS.map((v) => ({ value: v, label: v }))} />
              </Field>
              <Field label="Nhãn tìm kiếm" className="mt-3" hint="Phân cách bằng dấu phẩy, tối đa 20 nhãn">
                <input className="inp" value={p.tags.join(', ')} onChange={(e) => set('tags', e.target.value.split(',').map((t) => t.trimStart()))} onBlur={() => set('tags', p.tags.map((t) => t.trim()).filter(Boolean))} />
              </Field>
            </section>

            <details className="pe-card">
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Loại sản phẩm & đường dẫn</summary>
              <div style={{ marginTop: 16 }}>
                <Field label="Loại sản phẩm"><Select value={p.type} onChange={(v) => set('type', v)} options={PRODUCT_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} /></Field>
                <Field label="Đường dẫn" className="mt-3" hint="Phần sau /p/ trên cửa hàng; để trống để tự tạo."><input className="inp" value={p.slug} onChange={(e) => set('slug', e.target.value)} /></Field>
              </div>
            </details>
          </aside>
        </div>
      </fieldset>



      {confirm && <Confirm title={p.isVisible ? 'Lưu và cập nhật cửa hàng?' : 'Lưu và ẩn sản phẩm?'} confirmLabel="Lưu" onClose={() => setConfirm(false)}
        body={p.isVisible ? 'Cập nhật ngay trên cửa hàng.' : 'Ẩn sản phẩm khỏi cửa hàng.'} onConfirm={save} />}
      {publish && <Confirm title={`Phát hành “${p.name}”?`} confirmLabel="Phát hành" onClose={() => setPublish(false)}
        body="Chuyển Preview thành sản phẩm thật và hiển thị trên cửa hàng. Chỉ sản phẩm này được phát hành. Khách chỉ đặt được biến thể đã cấu hình xưởng in hợp lệ."
        onConfirm={async () => {
          await api(`/api/admin/products/${p.id}/publish`, { method: 'POST', body: {} })
          const fresh = await api<P>(`/api/admin/products/${p.id}`)
          setP(fresh); setSaved(fresh)
          ;['admin-products', 'admin-product', 'products', 'product', 'aesthetic-catalog'].forEach(k => qc.invalidateQueries({ queryKey: [k] }))
          toast('Đã phát hành sản phẩm')
        }} />}
      {del && <Confirm title={`Xoá “${p.name}”?`} danger confirmLabel="Xoá" onClose={() => setDel(false)} body="Chỉ xoá được sản phẩm chưa có trong đơn."
        onConfirm={async () => { await api(`/api/admin/products/${p.id}`, { method: 'DELETE' }); toast('Đã xoá'); qc.invalidateQueries({ queryKey: ['admin-products'] }); nav('/ops/products') }} />}
    </div>
  )
}

function PrintFiles({ p, set, canEdit }: { p: P; set: <K extends keyof P>(k: K, v: P[K]) => void; canEdit: boolean }) {
  const [uploading, setUploading] = useState<string | null>(null)
  const toast = useToast()
  return <section className="pe-card">
    <h2 className="pe-h">File in bổ sung</h2>
    <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>File mặt trước được chọn theo màu áo ở trên. File dưới đây áp dụng cho mọi biến thể.</p>
    {(['Back', 'Label'] as const).map((area) => {
      const art = p.artworks.filter((a) => a.printArea === area && a.isActive).sort((a, b) => b.version - a.version)[0]
      const label = area === 'Back' ? 'Mặt sau' : 'Nhãn áo'
      return <div key={area} className="row flex-wrap" style={{ gap: 12, marginTop: 12 }}>
        <span style={{ minWidth: 70 }}>{label}</span>
        {art && <a className="link" href={art.fileUrl} target="_blank" rel="noreferrer">Xem file</a>}
        {canEdit && <label className="btn ghost sm" style={{ cursor: uploading ? 'wait' : 'pointer' }}>
          {uploading === area ? 'Đang tải…' : art ? 'Thay file' : 'Tải file'}
          <input type="file" accept={IMAGE_ACCEPT} hidden disabled={uploading !== null} onChange={async (e) => {
            const file = e.target.files?.[0]; if (!file) return
            setUploading(area)
            try {
              const uploaded = (await uploadFiles([file], 'artwork'))[0]
              if (uploaded) set('artworks', [...p.artworks.filter((a) => a.printArea !== area), { id: art?.id, fileUrl: uploaded.url, printArea: area, dpi: 300, version: (art?.version ?? 0) + 1, isActive: true }])
            } catch (err) { toast(errText(err), 'warn') }
            finally { setUploading(null); e.target.value = '' }
          }} />
        </label>}
        {canEdit && art && <button type="button" className="link muted" onClick={() => set('artworks', p.artworks.filter((a) => a.printArea !== area))}>Bỏ file</button>}
      </div>
    })}
  </section>
}

// ---------------- Media ----------------
function Media({ p, set, canEdit }: { p: P; set: <K extends keyof P>(k: K, v: P[K]) => void; canEdit: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState(false)
  const [edit, setEdit] = useState<number | null>(null)
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(null)
  const toast = useToast()

  const imageGroupValues = useMemo(() => {
    const opts = deriveInitialOptions(p)
    const imgGrp = opts.find((g) => g.hasImages) ?? opts.find((g) => COLOR_NAME_RE.test(g.name))
    if (imgGrp?.values.length) return imgGrp.values
    return [...new Set(p.variants.map((v) => v.color).filter(Boolean))]
  }, [p])

  const upload = async (files?: FileList | File[] | null) => {
    if (!canEdit || !files || !files.length || busy) return
    setBusy(true)
    try {
      const r = await uploadFiles(files, 'products')
      set('images', [...p.images, ...r.map((x) => ({ url: x.url, color: null, alt: p.name }))])
      toast(`Đã tải ${r.length} ảnh`)
    } catch (e) { toast(errText(e), 'warn') }
    finally { setBusy(false); if (ref.current) ref.current.value = '' }
  }
  const move = (from: number, to: number) => { const a = [...p.images]; const [x] = a.splice(from, 1); a.splice(to, 0, x); set('images', a) }
  const im = edit != null ? p.images[edit] : null

  return (
    <section className={`pe-card ${over ? 'pe-drop' : ''}`} onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); upload(e.dataTransfer.files) } }}>
      <div className="pe-h">Ảnh sản phẩm <span className="faint" style={{ fontWeight: 400 }}>· {p.images.length}</span></div>
      <input ref={ref} type="file" hidden multiple accept={IMAGE_ACCEPT} onChange={(e) => upload(e.target.files)} />
      {p.images.length === 0 ? (
        <button type="button" className="pe-empty" disabled={!canEdit || busy} onClick={() => ref.current?.click()}>
          {busy ? <span className="spin" /> : <><span style={{ fontSize: 22 }}>＋</span><span>Tải ảnh hoặc kéo thả vào đây</span><span className="faint" style={{ fontSize: 12 }}>Ảnh đầu tiên là ảnh chính · tỉ lệ 4:5</span></>}
        </button>
      ) : (
        <div className="pe-media">
          {p.images.map((x, i) => (
            <div key={x.url + i} className={`pe-m ${i === 0 ? 'first' : ''} ${drag === i ? 'dragging' : ''}`} draggable={canEdit}
              onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)} onDragOver={(e) => { if (drag != null) e.preventDefault() }}
              onDrop={(e) => { if (drag != null) { e.preventDefault(); e.stopPropagation(); move(drag, i); setDrag(null) } }}
              onClick={() => canEdit && setEdit(i)} title="Bấm để sửa · kéo để sắp xếp">
              <img src={x.url} alt={x.alt ?? ''} />
              <span className={`pe-m-tag ${x.color ? 'is-color' : ''}`}>{x.color || 'Ảnh chung'}</span>
            </div>
          ))}
          {canEdit && <button type="button" className="pe-m add" onClick={() => ref.current?.click()} disabled={busy}>{busy ? <span className="spin" /> : '＋'}</button>}
        </div>
      )}
      {im && edit != null && (
        <Modal title={`Ảnh #${edit + 1}`} onClose={() => setEdit(null)} footer={<>
          <button className="btn ghost" style={{ marginRight: 'auto' }} onClick={() => { set('images', p.images.filter((_, j) => j !== edit)); setEdit(null) }}>Xoá ảnh</button>
          {edit > 0 && <button className="btn ghost" onClick={() => { move(edit, 0); setEdit(null) }}>Đặt làm ảnh chính</button>}
          <button className="btn pri" onClick={() => setEdit(null)}>Xong</button></>}>
          <div className="grid gap-4" style={{ gridTemplateColumns: '196px minmax(0, 1fr)' }}>
            <button
              type="button"
              title="Bấm để xem ảnh phóng to"
              onClick={() => { setEdit(null); setPreview({ src: im.url, alt: im.alt || p.name }) }}
              style={{ width: 196, aspectRatio: '1/1', padding: 6, background: '#f8faf9', borderRadius: 10, border: '1px solid var(--color-line)', cursor: 'zoom-in', overflow: 'hidden', display: 'grid', placeItems: 'center' }}
            >
              <img src={im.url} alt={im.alt || p.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            </button>
            <div className="grid gap-3 content-start">
              <Field label="Gắn với phân loại"><Select value={im.color ?? ''} onChange={(v) => set('images', p.images.map((y, j) => (j === edit ? { ...y, color: v || null } : y)))}
                options={[{ value: '', label: 'Ảnh chung (mọi biến thể)' }, ...imageGroupValues.map((c) => ({ value: c, label: c }))]} /></Field>
              <Field label="Mô tả ảnh"><input className="inp" value={im.alt ?? ''} onChange={(e) => set('images', p.images.map((y, j) => (j === edit ? { ...y, alt: e.target.value } : y)))} /></Field>
            </div>
          </div>
        </Modal>
      )}
      {preview && <ImageLightbox src={preview.src} alt={preview.alt} onClose={() => setPreview(null)} />}
    </section>
  )
}

// ---------------- Artwork Slot (Front only, same UX as Orders LineItem) ----------------
function ArtworkSlot({ url, labelText, small, canEdit, onChange, onPreview }: {
  url?: string | null
  labelText: string
  small?: boolean
  canEdit: boolean
  onChange: (nextUrl: string | null) => void
  onPreview: (src: string, alt: string) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [broken, setBroken] = useState(false)
  const toast = useToast()

  const handleFile = async (file?: File | null) => {
    if (!file || !canEdit || busy) return
    setBusy(true)
    try {
      const r = await uploadFiles([file], 'artwork')
      if (r[0]?.url) {
        setBroken(false)
        onChange(r[0].url)
        toast(`Đã gắn tệp in cho ${labelText}`)
      }
    } catch (e) {
      toast(errText(e), 'warn')
    } finally {
      setBusy(false)
      if (ref.current) ref.current.value = ''
    }
  }

  return (
    <div
      className={`slot pe-art-slot ${small ? 'sm' : ''} ${url ? 'has' : ''} ${over ? 'over' : ''} ${!canEdit && !url ? 'ro' : ''}`}
      onClick={(e) => e.stopPropagation()}
      onDragOver={(e) => { if (canEdit) { e.preventDefault(); e.stopPropagation(); setOver(true) } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); void handleFile(e.dataTransfer.files?.[0]) }}
      title={url ? `Mặt trước · ${labelText}` : `Tải tệp in Mặt trước cho ${labelText}`}
    >
      <input ref={ref} type="file" hidden accept={IMAGE_ACCEPT} onChange={(e) => void handleFile(e.target.files?.[0])} />
      {busy ? <span className="spin" /> : url ? (
        <>
          {!broken ? (
            <img src={url} alt={`Mặt trước · ${labelText}`} onError={() => setBroken(true)} className="slot-img" />
          ) : (
            <span className="faint" style={{ fontSize: 10 }}>Tệp in</span>
          )}
          <div className="slot-overlay">
            <button type="button" className="slot-overlay-link" onClick={(e) => { e.stopPropagation(); onPreview(url, `Mặt trước · ${labelText}`) }} title="Xem tệp in mặt trước">
              <span>Mặt trước</span>
            </button>
            {canEdit && (
              <button
                type="button"
                className="slot-del"
                aria-label={`Xoá tệp in của ${labelText}`}
                title="Xoá tệp in để tải lại"
                onClick={(e) => { e.stopPropagation(); onChange(null); toast(`Đã gỡ tệp in của ${labelText}`) }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
              </button>
            )}
          </div>
        </>
      ) : (
        <button type="button" className="slot-empty" disabled={!canEdit} onClick={(e) => { e.stopPropagation(); ref.current?.click() }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M7 18a4.5 4.5 0 0 1-.5-8.97A6 6 0 0 1 18 8a4 4 0 0 1 .5 7.97" /><path d="M12 12v8M9 15l3-3 3 3" /></svg>
          <span>+ Mặt trước</span>
        </button>
      )}
    </div>
  )
}

// ---------------- Flexible Variants ----------------
function Variants({ p, setP, blanks, suppliers, canEdit }: {
  p: P
  setP: React.Dispatch<React.SetStateAction<P>>
  blanks: Blank[]
  suppliers: Sup[]
  canEdit: boolean
}) {
  const toast = useToast()
  const allArtRef = useRef<HTMLInputElement>(null)
  const [busyAllArt, setBusyAllArt] = useState(false)
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(null)
  const activeSuppliers = useMemo(() => suppliers.filter((s) => s.isActive), [suppliers])
  const supplierOptions = useMemo(
    () => [{ value: '', label: 'Chưa chọn xưởng', tone: 'warn' as const }, ...activeSuppliers.map((s) => ({ value: String(s.id), label: s.name, tone: 'ok' as const }))],
    [activeSuppliers],
  )

  const [options, setOptions] = useState<OptionGroup[]>(() => deriveInitialOptions(p))
  const [groupBy, setGroupBy] = useState<string>('')
  const [openG, setOpenG] = useState<Record<string, boolean>>({})
  const [imgPickerVal, setImgPickerVal] = useState<string | null>(null)
  const [addingGroup, setAddingGroup] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupHasImages, setNewGroupHasImages] = useState(false)
  const [draftVal, setDraftVal] = useState<Record<number, string>>({})
  const [draftHex, setDraftHex] = useState<Record<number, string>>({})
  const [dragGroup, setDragGroup] = useState<number | null>(null)
  const [overGroup, setOverGroup] = useState<number | null>(null)
  const [dragVal, setDragVal] = useState<{ gIdx: number; vIdx: number } | null>(null)
  const [overVal, setOverVal] = useState<{ gIdx: number; vIdx: number } | null>(null)

  const vs = p.variants
  const images = p.images
  const defaultBlankId = blanks[0]?.id ?? null
  const defaultSupplierId = activeSuppliers.length === 1 ? activeSuppliers[0].id : null

  const imageGroup = useMemo(
    () => options.find((g) => g.hasImages) ?? options.find((g) => COLOR_NAME_RE.test(g.name)) ?? null,
    [options],
  )

  const activeGroupBy = useMemo(() => {
    if (groupBy && options.some((g) => g.name === groupBy)) return groupBy
    return imageGroup?.name ?? options[0]?.name ?? ''
  }, [groupBy, options, imageGroup])

  const commitOptions = (nextOpts: OptionGroup[]) => {
    const prevOpts = options
    setOptions(nextOpts)
    setP((cur) => {
      const nextVariants = syncVariantsWithOptions(nextOpts, cur.variants, prevOpts, defaultBlankId, defaultSupplierId, cur.type)
      return { ...cur, optionsJson: JSON.stringify(nextOpts), variants: nextVariants }
    })
  }

  const addOptionGroup = (presetName?: string, presetHasImages?: boolean) => {
    const name = (presetName ?? newGroupName).trim()
    if (!name) return
    if (options.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
      toast(`Nhóm "${name}" đã tồn tại`, 'warn')
      return
    }
    const autoImg = presetHasImages ?? (newGroupHasImages || (COLOR_NAME_RE.test(name) && !options.some((g) => g.hasImages)))
    const next: OptionGroup[] = [
      ...options.map((g) => (autoImg ? { ...g, hasImages: false } : g)),
      { name, values: [], hasImages: autoImg, hexes: COLOR_NAME_RE.test(name) ? {} : undefined },
    ]
    commitOptions(next)
    setNewGroupName('')
    setNewGroupHasImages(false)
    setAddingGroup(false)
  }

  const removeOptionGroup = (idx: number) => {
    const next = options.filter((_, i) => i !== idx)
    commitOptions(next)
  }

  const toggleHasImages = (idx: number) => {
    const willEnable = !options[idx].hasImages
    const next = options.map((g, i) => ({
      ...g,
      hasImages: i === idx ? willEnable : (willEnable ? false : g.hasImages),
    }))
    commitOptions(next)
  }

  const addValueToGroup = (idx: number, rawValue?: string, rawHex?: string) => {
    const raw = (rawValue ?? draftVal[idx] ?? '').trim()
    if (!raw) return
    const parts = raw.split(',').map((s) => s.trim()).filter(Boolean)
    const grp = options[idx]
    const existingLower = new Set(grp.values.map((v) => v.toLowerCase()))
    const added: string[] = []
    const nextHexes = grp.hexes ? { ...grp.hexes } : (COLOR_NAME_RE.test(grp.name) ? {} : undefined)
    for (const part of parts) {
      if (existingLower.has(part.toLowerCase())) continue
      existingLower.add(part.toLowerCase())
      added.push(part)
      if (nextHexes) {
        const preset = PRESET_COLORS.find(([n]) => n.toLowerCase() === part.toLowerCase())
        nextHexes[part] = rawHex ?? preset?.[1] ?? draftHex[idx] ?? '#0A0A0A'
      }
    }
    if (!added.length) return
    const next = options.map((g, i) => (i === idx ? { ...g, values: [...g.values, ...added], hexes: nextHexes } : g))
    commitOptions(next)
    setDraftVal((d) => ({ ...d, [idx]: '' }))
  }

  const removeValueFromGroup = (gIdx: number, val: string) => {
    const next = options.map((g, i) => {
      if (i !== gIdx) return g
      const nextHexes = g.hexes ? { ...g.hexes } : undefined
      if (nextHexes) delete nextHexes[val]
      return { ...g, values: g.values.filter((v) => v !== val), hexes: nextHexes }
    })
    commitOptions(next)
  }

  const reorderOptionGroup = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= options.length || to >= options.length) return
    const next = [...options]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    commitOptions(next)
  }

  const reorderValueInGroup = (gIdx: number, from: number, to: number) => {
    const grp = options[gIdx]
    if (!grp || from === to || from < 0 || to < 0 || from >= grp.values.length || to >= grp.values.length) return
    const vals = [...grp.values]
    const [moved] = vals.splice(from, 1)
    vals.splice(to, 0, moved)
    commitOptions(options.map((g, i) => (i === gIdx ? { ...g, values: vals } : g)))
  }

  const up = (indices: number[], patch: Partial<V>) => {
    setP((cur) => ({
      ...cur,
      variants: cur.variants.map((v, j) => (indices.includes(j) ? { ...v, ...patch } : v)),
    }))
  }

  const uploadArtworkForAll = async (file?: File | null) => {
    if (!file || !canEdit || busyAllArt) return
    setBusyAllArt(true)
    try {
      const r = await uploadFiles([file], 'artwork')
      if (r[0]?.url) {
        setP((cur) => ({ ...cur, variants: cur.variants.map((v) => ({ ...v, artworkUrl: r[0].url })) }))
        toast(`Đã gắn tệp in Mặt trước cho toàn bộ ${vs.length} biến thể`)
      }
    } catch (e) {
      toast(errText(e), 'warn')
    } finally {
      setBusyAllArt(false)
      if (allArtRef.current) allArtRef.current.value = ''
    }
  }

  const imgsForValue = (val: string) => images.filter((x) => x.color === val)

  const grouped = useMemo(() => {
    const m = new Map<string, { v: V; i: number; map: Record<string, string> }[]>()
    vs.forEach((v, i) => {
      const map = parseVariantOptionMap(v, options)
      const k = (activeGroupBy && map[activeGroupBy]) || v.color || 'Mặc định'
      m.set(k, [...(m.get(k) ?? []), { v, i, map }])
    })
    return [...m]
  }, [vs, options, activeGroupBy])

  const isGroupingImageGroup = Boolean(imageGroup && activeGroupBy === imageGroup.name)
  const unmappedSupplierCount = vs.filter((v) => v.printable && !v.supplierId).length
  const missingArtworkCount = vs.filter((v) => v.printable && !v.artworkUrl).length

  return (
    <section className="pe-card" style={{ padding: 0 }}>
      <div className="between flex-wrap" style={{ padding: '14px 16px', gap: 10, borderBottom: '1px solid var(--color-line)' }}>
        <div className="row flex-wrap" style={{ gap: 10 }}>
          <span className="pe-h" style={{ margin: 0 }}>Biến thể, Tệp in & Xưởng</span>
          <span className={`tag ${vs.length > 0 ? 'ok' : ''}`}>{vs.filter((v) => v.printable).length}/{vs.length} in được</span>
          {unmappedSupplierCount > 0 && (
            <span className="tag warn">{unmappedSupplierCount} chưa chọn xưởng</span>
          )}
          {missingArtworkCount > 0 && (
            <span className="tag warn">{missingArtworkCount} thiếu tệp in</span>
          )}
        </div>
        {canEdit && (
          <button type="button" className="btn pri sm" onClick={() => setAddingGroup(true)}>+ Thêm nhóm biến thể</button>
        )}
      </div>

      {options.length === 0 && vs.length === 0 && !addingGroup && (
        <div className="pe-opt-empty">
          <div style={{ fontWeight: 600, fontSize: 14.5 }}>Chưa có biến thể nào</div>
          <p className="muted" style={{ fontSize: 13, marginTop: 6, maxWidth: 520, marginInline: 'auto' }}>
            Tự do đặt tên nhóm biến thể (VD: <strong>Màu</strong>, <strong>Size</strong>, <strong>Style</strong>...).
            Mỗi màu gắn được ảnh mockup, tệp in <strong>Mặt trước</strong> (áp cho mọi biến thể của màu đó hoặc thay riêng từng biến thể) và chọn <strong>xưởng in</strong>.
          </p>
          {canEdit && (
            <div className="row flex-wrap" style={{ justifyContent: 'center', gap: 8, marginTop: 14 }}>
              <button type="button" className="btn pri sm" onClick={() => setAddingGroup(true)}>+ Thêm nhóm biến thể</button>
              <button type="button" className="btn ghost sm" onClick={() => addOptionGroup('Màu', true)}>+ Nhanh: Màu (có ảnh)</button>
              <button type="button" className="btn ghost sm" onClick={() => addOptionGroup('Size', false)}>+ Nhanh: Size</button>
            </div>
          )}
        </div>
      )}

      {(options.length > 0 || addingGroup) && (
        <div style={{ padding: 16 }}>
          {options.map((grp, gIdx) => {
            const isColorLike = COLOR_NAME_RE.test(grp.name) || Boolean(grp.hexes)
            return (
              <div
                key={grp.name}
                className={`pe-opt-card${dragGroup === gIdx ? ' is-dragging' : ''}${overGroup === gIdx && dragGroup !== gIdx ? ' is-drop' : ''}`}
                onDragOver={(e) => { if (dragGroup != null && dragGroup !== gIdx) { e.preventDefault(); setOverGroup(gIdx) } }}
                onDrop={(e) => { if (dragGroup != null) { e.preventDefault(); reorderOptionGroup(dragGroup, gIdx); setDragGroup(null); setOverGroup(null) } }}
              >
                <div className="between flex-wrap" style={{ gap: 8 }}>
                  <div
                    className="row"
                    style={{ gap: 10 }}
                    draggable={canEdit}
                    onDragStart={() => setDragGroup(gIdx)}
                    onDragEnd={() => { setDragGroup(null); setOverGroup(null) }}
                    title={canEdit ? 'Kéo thả để đổi thứ tự nhóm' : undefined}
                  >
                    {canEdit && <span className="pe-grip" aria-hidden="true">⋮⋮</span>}
                    <span style={{ fontWeight: 600, fontSize: 14 }}>{grp.name}</span>
                    <span className="faint" style={{ fontSize: 12 }}>{grp.values.length} giá trị</span>
                  </div>
                  {canEdit && (
                    <div className="row" style={{ gap: 10 }}>
                      <label className="row" style={{ gap: 6, fontSize: 12.5, cursor: 'pointer', color: grp.hasImages ? 'var(--color-ox)' : 'var(--color-ink2)' }} title="Cho phép gắn ảnh riêng cho từng giá trị trong nhóm này">
                        <input type="checkbox" checked={Boolean(grp.hasImages)} onChange={() => toggleHasImages(gIdx)} />
                        Gắn ảnh riêng
                      </label>
                      <button type="button" className="x-btn" title={`Xoá nhóm ${grp.name}`} onClick={() => removeOptionGroup(gIdx)}>×</button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 items-center" style={{ marginTop: 10 }}>
                  {grp.values.map((val, vIdx) => {
                    const cImgs = grp.hasImages ? imgsForValue(val) : []
                    const hex = grp.hexes?.[val]
                    const isDraggingThisVal = dragVal?.gIdx === gIdx && dragVal.vIdx === vIdx
                    const isDropThisVal = overVal?.gIdx === gIdx && overVal.vIdx === vIdx && !isDraggingThisVal
                    return (
                      <span
                        key={val}
                        className={`pe-val${canEdit ? ' is-draggable' : ''}${isDraggingThisVal ? ' is-dragging' : ''}${isDropThisVal ? ' is-drop' : ''}`}
                        style={{ gap: 6 }}
                        draggable={canEdit}
                        title={canEdit ? 'Kéo thả để đổi thứ tự' : undefined}
                        onDragStart={(e) => { e.stopPropagation(); setDragVal({ gIdx, vIdx }) }}
                        onDragEnd={() => { setDragVal(null); setOverVal(null) }}
                        onDragOver={(e) => {
                          if (dragVal && dragVal.gIdx === gIdx && dragVal.vIdx !== vIdx) {
                            e.preventDefault(); e.stopPropagation(); setOverVal({ gIdx, vIdx })
                          }
                        }}
                        onDrop={(e) => {
                          if (dragVal && dragVal.gIdx === gIdx) {
                            e.preventDefault(); e.stopPropagation(); reorderValueInGroup(gIdx, dragVal.vIdx, vIdx); setDragVal(null); setOverVal(null)
                          }
                        }}
                      >
                        {canEdit && <span className="pe-grip" aria-hidden="true">⋮⋮</span>}
                        {hex && <i style={{ background: hex }} />}
                        <span>{val}</span>
                        {grp.hasImages && (
                          <button
                            type="button"
                            className="link"
                            style={{ fontSize: 11, fontWeight: 600, color: cImgs.length ? 'var(--color-ox)' : 'var(--color-warn)', marginLeft: 2 }}
                            disabled={!canEdit}
                            onClick={() => setImgPickerVal(val)}
                            title={`Gắn ảnh cho ${val}`}
                          >
                            {cImgs.length > 0 ? `${cImgs.length} ảnh` : '+ ảnh'}
                          </button>
                        )}
                        {canEdit && <button type="button" onClick={() => removeValueFromGroup(gIdx, val)} aria-label={`Bỏ ${val}`}>×</button>}
                      </span>
                    )
                  })}
                </div>

                {canEdit && (
                  <div className="row flex-wrap" style={{ gap: 8, marginTop: 10 }}>
                    {isColorLike && (
                      <input
                        type="color"
                        className="inp"
                        style={{ width: 36, height: 32, padding: 2 }}
                        value={draftHex[gIdx] ?? '#0A0A0A'}
                        onChange={(e) => setDraftHex((d) => ({ ...d, [gIdx]: e.target.value }))}
                        title="Chọn mã màu"
                      />
                    )}
                    <input
                      className="inp"
                      style={{ height: 32, flex: '1 1 200px', maxWidth: 320, fontSize: 13 }}
                      placeholder={isColorLike ? 'Nhập tên màu (VD: Black, White) rồi Enter' : `Nhập giá trị cho ${grp.name} (cách nhau dấu phẩy) rồi Enter`}
                      value={draftVal[gIdx] ?? ''}
                      onChange={(e) => setDraftVal((d) => ({ ...d, [gIdx]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); addValueToGroup(gIdx) }
                      }}
                    />
                    <button type="button" className="btn ghost sm" style={{ height: 32 }} onClick={() => addValueToGroup(gIdx)}>+ Thêm</button>
                    {isColorLike && (
                      <div className="flex flex-wrap gap-1" style={{ marginLeft: 4 }}>
                        {PRESET_COLORS.filter(([name]) => !grp.values.some((v) => v.toLowerCase() === name.toLowerCase())).slice(0, 4).map(([name, hex]) => (
                          <button key={name} type="button" className="pe-val off" style={{ cursor: 'pointer', fontSize: 11.5 }} onClick={() => addValueToGroup(gIdx, name, hex)}>
                            <i style={{ background: hex }} />{name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          {addingGroup && canEdit && (
            <div className="pe-opt-card" style={{ borderColor: 'var(--color-ox)', background: '#f5fbf8', marginTop: options.length > 0 ? 10 : 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 10 }}>Thêm nhóm biến thể mới</div>
              <div className="row flex-wrap" style={{ gap: 10 }}>
                <input
                  className="inp"
                  autoFocus
                  style={{ height: 34, flex: '1 1 220px', maxWidth: 320 }}
                  placeholder="Tên nhóm (VD: Màu, Size, Style, Chất liệu...)"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); addOptionGroup() }
                    if (e.key === 'Escape') { setAddingGroup(false); setNewGroupName('') }
                  }}
                />
                <label className="row" style={{ gap: 6, fontSize: 13, cursor: 'pointer' }}>
                  <input type="checkbox" checked={newGroupHasImages} onChange={(e) => setNewGroupHasImages(e.target.checked)} />
                  Gắn ảnh riêng cho nhóm này
                </label>
                <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
                  <button type="button" className="btn ghost sm" onClick={() => { setAddingGroup(false); setNewGroupName('') }}>Huỷ</button>
                  <button type="button" className="btn pri sm" disabled={!newGroupName.trim()} onClick={() => addOptionGroup()}>Tạo nhóm</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {vs.length > 0 && (
        <>
          <div className="between flex-wrap" style={{ padding: '12px 16px', gap: 12, borderTop: '1px solid var(--color-line)', background: '#f9fcfb' }}>
            <div className="row flex-wrap" style={{ gap: 12 }}>
              {options.length > 1 && (
                <span className="row" style={{ gap: 8, fontSize: 13 }}>
                  <span className="muted">Nhóm theo</span>
                  <Select compact style={{ minWidth: 120 }} value={activeGroupBy} onChange={setGroupBy}
                    options={options.map((g) => ({ value: g.name, label: g.name }))} />
                </span>
              )}
              {canEdit && (
                <>
                  <input ref={allArtRef} type="file" hidden accept={IMAGE_ACCEPT} onChange={(e) => void uploadArtworkForAll(e.target.files?.[0])} />
                  <button type="button" className="btn ghost sm" style={{ height: 32 }} disabled={busyAllArt} onClick={() => allArtRef.current?.click()}>
                    {busyAllArt ? 'Đang tải…' : '+ Tệp in cho tất cả'}
                  </button>
                </>
              )}
            </div>
            <span className="faint" style={{ fontSize: 12 }}>
              Gắn tệp in ở dòng màu để áp cho mọi biến thể màu đó, hoặc mở dòng để thay/xoá riêng từng biến thể
            </span>
          </div>

          <p className="muted" style={{ padding: '8px 16px', fontSize: 12 }}>Cuộn ngang để xem ảnh, xưởng in và giá.</p>
          <div style={{ overflow: 'auto' }} tabIndex={0} aria-label="Biến thể, cuộn ngang để xem ảnh, xưởng in và giá">
            <ListTable listKey="variants" className="pe-vt" aria-label="Biến thể sản phẩm" style={{ minWidth: 740 }}>
              <thead>
                <tr>
                  <th style={{ width: 108 }}>Mockup</th>
                  <th style={{ width: 108 }}>Artwork</th>
                  <th>Thông tin biến thể</th>
                  <th style={{ width: 175 }}>Xưởng in</th>
                  <th style={{ width: 112 }}>Giá</th>
                  <th style={{ width: 46 }} />
                </tr>
              </thead>
              <tbody>
                {grouped.map(([k, items]) => {
                  const prices = items.map((x) => x.v.price)
                  const mn = Math.min(...prices), mx = Math.max(...prices)
                  const hex = items[0].v.colorHex
                  const isOpen = Boolean(openG[k])
                  const idx = items.map((x) => x.i)
                  const valImgs = isGroupingImageGroup ? imgsForValue(k) : []
                  const groupSupplierIds = [...new Set(items.map((x) => x.v.supplierId ?? 0))]
                  const uniformSupplier = groupSupplierIds.length === 1 ? (groupSupplierIds[0] ? String(groupSupplierIds[0]) : '') : '__mixed__'

                  const artUrls = [...new Set(items.map((x) => x.v.artworkUrl || ''))]
                  const groupArtworkUrl = artUrls.find(Boolean) || null
                  const artDoneCount = items.filter((x) => Boolean(x.v.artworkUrl)).length

                  return (
                    <Fragment key={k}>
                      <tr className="pe-g" onClick={() => setOpenG((o) => ({ ...o, [k]: !o[k] }))}>
                        <td onClick={(e) => e.stopPropagation()}>
                          {isGroupingImageGroup ? (
                            <div className={`li-thumb pe-mockup-slot ${valImgs[0]?.url ? 'has-preview' : ''}`}>
                              {valImgs[0]?.url ? <img src={valImgs[0].url} alt={k} /> : <Mock type={p.type} color={hex} />}
                              <div className="slot-overlay">
                                {valImgs[0]?.url ? (
                                  <button type="button" className="slot-overlay-link" onClick={() => setPreview({ src: valImgs[0].url, alt: `${p.name} · ${k}` })} title="Xem ảnh mockup">
                                    <span>Xem mockup</span>
                                  </button>
                                ) : (
                                  <button type="button" className="slot-overlay-link" disabled={!canEdit} onClick={() => setImgPickerVal(k)}>
                                    <span>+ Ảnh</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="li-thumb pe-mockup-slot"><Mock type={p.type} color={hex} /></div>
                          )}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <ArtworkSlot
                            url={groupArtworkUrl}
                            labelText={`màu ${k} (${items.length} biến thể)`}
                            canEdit={canEdit}
                            onChange={(nextUrl) => up(idx, { artworkUrl: nextUrl })}
                            onPreview={(src, alt) => setPreview({ src, alt })}
                          />
                        </td>
                        <td>
                          <div>
                            <div className="row flex-wrap" style={{ gap: 8 }}>
                              <button type="button" aria-expanded={isOpen} onClick={(e) => { e.stopPropagation(); setOpenG((o) => ({ ...o, [k]: !o[k] })) }} style={{ fontWeight: 600, fontSize: 15 }}>{k}</button>
                              {isGroupingImageGroup && (
                                <button type="button" className={`tag ${valImgs.length > 0 ? 'ok' : 'warn'}`} style={{ cursor: canEdit ? 'pointer' : 'default' }}
                                  disabled={!canEdit} onClick={(e) => { e.stopPropagation(); setImgPickerVal(k) }}>
                                  {valImgs.length > 0 ? `${valImgs.length} ảnh riêng` : '+ Gán ảnh'}
                                </button>
                              )}
                              <span className={`tag ${artDoneCount === items.length ? 'ok' : 'warn'}`} style={{ fontSize: 11.5 }}>
                                {artDoneCount}/{items.length} artwork
                              </span>
                            </div>
                            <div className="faint" style={{ fontSize: 13, marginTop: 4 }}>
                              {items.length} biến thể
                            </div>
                          </div>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <Select
                            compact
                            style={{ width: '100%' }}
                            disabled={!canEdit}
                            value={uniformSupplier === '__mixed__' ? '' : uniformSupplier}
                            placeholder={uniformSupplier === '__mixed__' ? 'Nhiều xưởng…' : 'Chưa chọn xưởng'}
                            onChange={(val) => up(idx, { supplierId: val ? Number(val) : null })}
                            options={supplierOptions}
                          />
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div className="pe-price">
                            <span>$</span>
                            <PriceInput
                              value={mn === mx ? mn : null}
                              placeholder={mn === mx ? '' : `${mn.toFixed(2)} – ${mx.toFixed(2)}`}
                              disabled={!canEdit}
                              title="Đặt giá cho cả nhóm"
                              onCommit={(n) => up(idx, { price: n })}
                            />
                          </div>
                          {mn !== mx && <div className="faint" style={{ fontSize: 11 }}>{usd(mn)} – {usd(mx)}</div>}
                        </td>
                        <td>
                          <span className={`pe-chev ${isOpen ? 'is-open' : ''}`}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
                          </span>
                        </td>
                      </tr>

                      {isOpen && items.map(({ v, i, map }) => {
                        const subLabel = options
                          .filter((g) => g.name !== activeGroupBy)
                          .map((g) => `${g.name}: ${map[g.name] ?? ''}`)
                          .filter((s) => !s.endsWith(': '))
                          .join(' · ') || k
                        const imgVal = imageGroup ? map[imageGroup.name] : v.color
                        const subMockupUrl = (imgVal ? imgsForValue(imgVal)[0]?.url : undefined) ?? valImgs[0]?.url
                        return (
                          <tr key={v.id ?? `n${i}`} className={`pe-sub${v.printable ? '' : ' is-off'}`}>
                            <td>
                              <div className={`li-thumb pe-mockup-slot sm ${subMockupUrl ? 'has-preview' : ''}`} style={{ marginLeft: 10 }}>
                                {subMockupUrl ? <img src={subMockupUrl} alt={imgVal ?? k} /> : <Mock type={p.type} color={v.colorHex} />}
                                {subMockupUrl ? (
                                  <div className="slot-overlay">
                                    <button type="button" className="slot-overlay-link" onClick={() => setPreview({ src: subMockupUrl, alt: `${p.name} · ${k}` })}><span>Xem</span></button>
                                  </div>
                                ) : (!isGroupingImageGroup && imageGroup && imgVal && canEdit) ? (
                                  <div className="slot-overlay">
                                    <button type="button" className="slot-overlay-link" onClick={() => setImgPickerVal(imgVal)}><span>+ Ảnh</span></button>
                                  </div>
                                ) : null}
                              </div>
                            </td>
                            <td>
                              <ArtworkSlot
                                small
                                url={v.artworkUrl}
                                labelText={`${k} · ${subLabel}`}
                                canEdit={canEdit}
                                onChange={(nextUrl) => up([i], { artworkUrl: nextUrl })}
                                onPreview={(src, alt) => setPreview({ src, alt })}
                              />
                            </td>
                            <td>
                              <div className="pe-sub-inner" style={{ minWidth: 0 }}>
                                <div className="row flex-wrap" style={{ gap: 8 }}>
                                  <span style={{ fontWeight: 500, textDecoration: v.printable ? undefined : 'line-through' }}>{subLabel}</span>
                                  {!v.printable && <span className="tag" style={{ fontSize: 11 }}>Đã tắt</span>}
                                  <label className="row" style={{ gap: 4, fontSize: 12 }} title="Biến thể này có thể in và bán">
                                    <input type="checkbox" checked={v.printable} disabled={!canEdit} onChange={(e) => up([i], { printable: e.target.checked, ...(e.target.checked ? { unavailableReason: null } : {}) })} />
                                    In được
                                  </label>
                                </div>
                                <div className="row flex-wrap" style={{ gap: 6, marginTop: 4 }}>
                                  <input className="inp" style={{ height: 28, fontSize: 12, width: 170, maxWidth: '100%' }} placeholder="Mã SKU tự tạo" value={v.sku} disabled={!canEdit} onChange={(e) => up([i], { sku: e.target.value })} />
                                  {!v.printable && (
                                    <input className="inp" style={{ height: 28, fontSize: 12, flex: '1 1 160px', minWidth: 0 }} placeholder="Lý do (hiện cho khách)" value={v.unavailableReason ?? ''} disabled={!canEdit} onChange={(e) => up([i], { unavailableReason: e.target.value })} />
                                  )}
                                </div>
                              </div>
                            </td>
                            <td>
                              <Select
                                compact
                                style={{ width: '100%' }}
                                disabled={!canEdit}
                                value={v.supplierId ? String(v.supplierId) : ''}
                                onChange={(val) => up([i], { supplierId: val ? Number(val) : null })}
                                options={supplierOptions}
                              />
                            </td>
                            <td>
                              <div className="pe-price">
                                <span>$</span>
                                <PriceInput
                                  value={v.price}
                                  disabled={!canEdit}
                                  onCommit={(n) => up([i], { price: n })}
                                />
                              </div>
                            </td>
                            <td>
                              {canEdit && (v.printable ? (
                                <button type="button" className="x-btn" title="Tạm tắt biến thể (có thể mở lại)" aria-label="Tạm tắt biến thể" onClick={() => up([i], { printable: false })}>×</button>
                              ) : (
                                <button type="button" className="pe-restore-btn" title="Mở lại biến thể" aria-label="Mở lại biến thể" onClick={() => up([i], { printable: true, unavailableReason: null })}>↺</button>
                              ))}
                            </td>
                          </tr>
                        )
                      })}
                    </Fragment>
                  )
                })}
              </tbody>
            </ListTable>
          </div>
          <div className="faint" style={{ fontSize: 12, padding: '10px 16px 14px' }}>
            Sản xuất theo đơn (không giới hạn tồn kho). Khi khách mua 2 sản phẩm từ 2 xưởng khác nhau, hệ thống tự tách thành 2 đơn riêng.
          </div>
        </>
      )}

      {imgPickerVal && (
        <ColorImagesModal
          color={imgPickerVal}
          images={images}
          productName={p.name}
          onChange={(imgs) => setP((cur) => ({ ...cur, images: imgs }))}
          onClose={() => setImgPickerVal(null)}
        />
      )}

      {preview && <ImageLightbox src={preview.src} alt={preview.alt} onClose={() => setPreview(null)} />}
    </section>
  )
}

function PriceInput({
  value,
  placeholder,
  disabled,
  title,
  onCommit,
}: {
  value: number | null
  placeholder?: string
  disabled?: boolean
  title?: string
  onCommit: (next: number) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const formatted = value == null ? '' : Number.isFinite(value) ? value.toFixed(2) : ''

  return (
    <input
      inputMode="decimal"
      disabled={disabled}
      placeholder={placeholder}
      title={title}
      value={editing ? draft : formatted}
      onFocus={(e) => {
        setEditing(true)
        setDraft(formatted)
        e.currentTarget.select()
      }}
      onChange={(e) => {
        const raw = e.target.value
        setDraft(raw)
        if (raw.trim() === '') return
        const n = Number(raw)
        if (Number.isFinite(n) && n >= 0) onCommit(Math.round(n * 100) / 100)
      }}
      onBlur={() => {
        setEditing(false)
        if (draft.trim() === '') return
        const n = Number(draft)
        if (Number.isFinite(n) && n >= 0) onCommit(Math.round(n * 100) / 100)
      }}
    />
  )
}

function ColorImagesModal({ color, images, productName, onChange, onClose }: {
  color: string; images: Img[]; productName: string; onChange: (imgs: Img[]) => void; onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const toast = useToast()

  const toggle = (index: number) => {
    onChange(images.map((img, i) => (i === index ? { ...img, color: img.color === color ? null : color } : img)))
  }
  const upload = async (files?: FileList | null) => {
    if (!files?.length || busy) return
    setBusy(true)
    try {
      const r = await uploadFiles(files, 'products')
      onChange([...images, ...r.map((x) => ({ url: x.url, color, alt: `${productName} - ${color}` }))])
      toast(`Đã tải ${r.length} ảnh cho “${color}”`)
    } catch (e) { toast(errText(e), 'warn') }
    finally { setBusy(false); if (ref.current) ref.current.value = '' }
  }

  return (
    <Modal wide title={`Ảnh cho “${color}”`} onClose={onClose} footer={<button className="btn pri" onClick={onClose}>Xong</button>}>
      <p className="muted" style={{ fontSize: 13, marginBottom: 14 }}>Chọn ảnh hiển thị khi khách chọn <strong>{color}</strong> trên trang sản phẩm, hoặc tải ảnh mới lên.</p>
      <input ref={ref} type="file" hidden multiple accept={IMAGE_ACCEPT} onChange={(e) => upload(e.target.files)} />
      <div className="pe-img-pick">
        {images.map((img, i) => {
          const on = img.color === color
          return (
            <button key={img.url + i} type="button" className={`pe-pick-item ${on ? 'is-picked' : ''}`} onClick={() => toggle(i)}>
              <img src={img.url} alt={img.alt ?? ''} />
              {on && <span className="pe-pick-check" aria-hidden="true">✓</span>}
              {img.color && !on && <span className="pe-m-tag">{img.color}</span>}
            </button>
          )
        })}
        <button type="button" className="pe-pick-item add" disabled={busy} onClick={() => ref.current?.click()}>
          {busy ? <span className="spin" /> : <><span>＋</span><span>Tải ảnh</span></>}
        </button>
      </div>
    </Modal>
  )
}
