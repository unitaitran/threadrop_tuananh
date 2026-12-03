import { useEffect, useRef, useState } from 'react'

import { api } from '../lib/api'
import { usd } from '../lib/format'
import { Badge, Confirm, IMAGE_ACCEPT, Modal, ProductImg, errText, useToast } from './ui'
import './LineItem.css'

export interface Design { id: number; placement: string; fileUrl: string; fileName: string; contentType?: string; size?: number; dpi?: number | null; source: string; uploadedBy?: string; uploadedAt?: string }
export interface Line {
  id: number; productName: string; sku: string; color: string; size: string; qty: number; unitPrice?: number; blankName: string; supplierName?: string | null
  slug?: string | null; productType?: string | null; colorHex?: string | null; ageGroup?: string | null; blankKind?: string | null; image?: string | null
  designs: Design[]; missingDesign?: boolean
}

const PLACEMENTS = ['Front', 'Back', 'Label'] as const
const LABELS: Record<string, string> = { Front: 'Mặt trước', Back: 'Mặt sau', Label: 'Nhãn áo' }
const AGE_GROUPS: Record<string, string> = { Adult: 'Người lớn', Youth: 'Trẻ em', Kids: 'Trẻ nhỏ', Infant: 'Em bé' }
const PRODUCT_TYPES: Record<string, string> = { Tee: 'Áo thun', Hoodie: 'Áo hoodie', Crew: 'Áo nỉ', Mug: 'Cốc', Poster: 'Áp phích' }
const IMG_RE = /\.(png|jpe?g|webp|gif|svg|avif)(\?|$)/i

export async function copy(text: string, toast: (m: string) => void) {
  try { await navigator.clipboard.writeText(text); toast(`Đã sao chép ${text}`) } catch { toast('Không thể sao chép') }
}

export function CopyBtn({ text }: { text: string }) {
  const toast = useToast()
  return (
    <button type="button" className="copy-btn" title={`Sao chép ${text}`} aria-label={`Sao chép ${text}`} onClick={(e) => { e.stopPropagation(); copy(text, toast) }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
    </button>
  )
}

/** 1 dòng sản phẩm của đơn: mockup + 3 ô upload Mặt trước / Mặt sau / Nhãn áo + thông tin gọn bên phải */
export default function LineItem({ orderId, line, supplier, canEdit, onChanged }: { orderId: number; line: Line; supplier?: string | null; canEdit: boolean; onChanged: () => void }) {
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(null)
  const missing = line.missingDesign ?? !line.designs.some((d) => d.placement === 'Front')
  const kind = line.productType ?? 'Tee'
  const ageLabel = line.ageGroup ? (AGE_GROUPS[line.ageGroup] ?? line.ageGroup) : null
  const typeLabel = PRODUCT_TYPES[line.productType ?? ''] ?? PRODUCT_TYPES[line.blankKind ?? ''] ?? line.productType ?? null
  const frontDesign = line.designs.find((d) => d.placement === 'Front')
  const lowDpi = line.designs.some((d) => d.dpi != null && d.dpi < 300)
  return (
    <div className="li-row">
      <div className={`li-thumb${line.image ? ' has-preview' : ''}`}>
        <ProductImg src={line.image} type={kind} color={line.colorHex ?? '#0A0A0A'} alt={line.productName} className="r11" fit="contain" />
        {line.image && (
          <div className="slot-overlay">
            <button type="button" className="slot-overlay-link" onClick={() => setPreview({ src: line.image!, alt: `${line.productName} · ${line.color}` })} title="Xem mockup">
              <span>Mockup</span>
            </button>
          </div>
        )}
      </div>
      <div className="li-files">{PLACEMENTS.map((p) => (
        <Slot key={`${p}-${line.designs.find((d) => d.placement === p)?.id ?? 'empty'}`} orderId={orderId} lineId={line.id} placement={p}
          design={line.designs.find((d) => d.placement === p)} canEdit={canEdit} onChanged={onChanged}
          onPreview={(src, alt) => setPreview({ src, alt })} />
      ))}</div>
      <div className="li-info">
        <div className="li-heading">
          <div className="row" style={{ gap: 6, minWidth: 0 }}>
            {line.slug ? <a className="li-title" href={`/p/${line.slug}`} target="_blank" rel="noreferrer">{line.productName}</a> : <span className="li-title">{line.productName}</span>}
            <CopyBtn text={line.sku} />
          </div>
          {line.unitPrice != null && (
            <div style={{ textAlign: 'right', flex: 'none' }}>
              <div className="mono" style={{ fontWeight: 600, fontSize: 13.5 }}>{usd(line.unitPrice * line.qty)}</div>
              {line.qty > 1 && <div className="muted mono" style={{ fontSize: 11.5 }}>{usd(line.unitPrice)} × {line.qty}</div>}
            </div>
          )}
        </div>
        <div className="li-sub">
          <span className="li-variant-pill">
            {line.colorHex && <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 99, background: line.colorHex, border: '1px solid rgba(0,0,0,.2)', display: 'inline-block' }} />}
            {[line.color, ageLabel, line.size].filter(Boolean).join(' / ')}
          </span>
          {line.sku && <span className="li-sku">{line.sku}</span>}
        </div>
        <div className="li-chips">
          {supplier && <span className="chip-sup">{supplier}</span>}
          {line.color && <span className="chip-v">Màu: {line.color}</span>}
          {ageLabel && <span className="chip-v">Kiểu: {ageLabel}</span>}
          {line.size && <span className="chip-v">Size: {line.size}</span>}
          <span className="chip-v">SL: {line.qty}</span>
          {typeLabel && <span className="chip-v">{typeLabel}</span>}
          {missing ? (
            <Badge tone="danger" plain>Thiếu file in</Badge>
          ) : lowDpi ? (
            <Badge tone="warn" plain>File in &lt; 300 dpi</Badge>
          ) : (
            <Badge tone="ok" plain>{frontDesign?.dpi ? `Đủ file in · ${frontDesign.dpi} dpi` : 'Đủ file in'}</Badge>
          )}
        </div>
      </div>
      {preview && <ImageLightbox src={preview.src} alt={preview.alt} onClose={() => setPreview(null)} />}
    </div>
  )
}

function Slot({ orderId, lineId, placement, design, canEdit, onChanged, onPreview }: {
  orderId: number; lineId: number; placement: string; design?: Design; canEdit: boolean; onChanged: () => void; onPreview: (src: string, alt: string) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [broken, setBroken] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [replacement, setReplacement] = useState<File | null>(null)
  const toast = useToast()
  const label = LABELS[placement] ?? placement

  async function upload(file?: File | null) {
    if (!file || !canEdit || busy) return
    setBusy(true)
    const form = new FormData()
    form.append('file', file)
    form.append('placement', placement)
    try { await api(`/api/admin/orders/${orderId}/lines/${lineId}/designs`, { form }); toast(`Đã tải tệp ${label.toLowerCase()}`); setBroken(false); onChanged() }
    catch (e) { toast(errText(e), 'warn'); throw e }
    finally { setBusy(false); if (ref.current) ref.current.value = '' }
  }
  function choose(file?: File | null) {
    if (!file || !canEdit || busy) return
    if (design) setReplacement(file)
    else void upload(file).catch(() => {})
  }
  async function remove() {
    if (!design) return
    setBusy(true)
    try { await api(`/api/admin/orders/${orderId}/lines/${lineId}/designs/${design.id}`, { method: 'DELETE' }); toast('Đã xoá tệp in'); onChanged() }
    catch (e) { toast(errText(e), 'warn'); throw e } finally { setBusy(false) }
  }

  const isImg = design && !broken && (design.contentType?.startsWith('image/') || IMG_RE.test(design.fileUrl)) && /^https?:|^\//.test(design.fileUrl)
  const canOpen = Boolean(design && /^(https?:\/\/|\/(?!\/))/.test(design.fileUrl))
  return (
    <div className={`slot ${design ? 'has' : ''} ${over ? 'over' : ''} ${!canEdit && !design ? 'ro' : ''}`}
      onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); choose(e.dataTransfer.files?.[0]) }}
      title={design ? `${label}: ${design.fileName}${design.dpi ? ` · ${design.dpi} dpi` : ''}` : label}>
      <input ref={ref} type="file" hidden aria-label={`Tải tệp ${label.toLowerCase()}`} accept={IMAGE_ACCEPT} onChange={(e) => choose(e.target.files?.[0])} />
      {busy ? <span className="spin" /> : design ? (
        <>
          {isImg ? <img src={design.fileUrl} alt={design.fileName} onError={() => setBroken(true)} className="slot-img" />
            : <div className="flex flex-col items-center gap-1" style={{ padding: 6 }}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
              <span style={{ fontSize: 11, maxWidth: 72, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{design.fileName}</span></div>}
          <div className="slot-overlay">
            {isImg ? (
              <button type="button" className="slot-overlay-link" onClick={(e) => { e.stopPropagation(); onPreview(design.fileUrl, `${label} · ${design.fileName}`) }} title={`Xem tệp ${label.toLowerCase()}`}>
                <span>{label}</span>
              </button>
            ) : canOpen ? (
              <a href={design.fileUrl} target="_blank" rel="noreferrer" className="slot-overlay-link" onClick={(e) => e.stopPropagation()} title={`Xem tệp ${label.toLowerCase()}`}>
                <span>{label}</span>
              </a>
            ) : (
              <span className="slot-overlay-label">{label}</span>
            )}
            {canEdit && (
              <button type="button" className="slot-del" aria-label={`Xoá tệp ${label.toLowerCase()}`} title={`Xoá tệp ${label.toLowerCase()}`}
                onClick={(e) => { e.stopPropagation(); setRemoveOpen(true) }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
              </button>
            )}
          </div>
        </>
      ) : (
        <button type="button" className="slot-empty" disabled={!canEdit} onClick={() => ref.current?.click()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M7 18a4.5 4.5 0 0 1-.5-8.97A6 6 0 0 1 18 8a4 4 0 0 1 .5 7.97" /><path d="M12 12v8M9 15l3-3 3 3" /></svg>
          <span>{canEdit ? '+ ' : ''}{label}</span>
        </button>
      )}
      {removeOpen && design && <Confirm title={`Xoá tệp ${label.toLowerCase()}?`} body={`Tệp “${design.fileName}” sẽ được gỡ khỏi sản phẩm này. Đơn sẽ được kiểm tra lại.`} confirmLabel="Xoá tệp" danger onClose={() => setRemoveOpen(false)} onConfirm={remove} />}
      {replacement && <Confirm title={`Thay tệp ${label.toLowerCase()}?`} body={`Tệp “${replacement.name}” sẽ thay thế “${design?.fileName}”. Đơn sẽ được kiểm tra lại.`} confirmLabel="Thay tệp" onClose={() => { setReplacement(null); if (ref.current) ref.current.value = '' }} onConfirm={() => upload(replacement)} />}
    </div>
  )
}

export function ImageLightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const [scale, setScale] = useState(1)
  const [rot, setRot] = useState(0)
  const [flipX, setFlipX] = useState(1)
  const [flipY, setFlipY] = useState(1)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '+' || e.key === '=') setScale((s) => Math.min(4, +(s + 0.25).toFixed(2)))
      else if (e.key === '-') setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <Modal title={alt} onClose={onClose} wide className="li-lightbox">
    <div className="li-image-stage"
      onWheel={(e) => { e.preventDefault(); setScale((s) => Math.min(4, Math.max(0.5, +(s + (e.deltaY < 0 ? 0.15 : -0.15)).toFixed(2)))) }}>

      <img src={src} alt={alt} className="li-preview-img"
        style={{ transform: `scale(${scale * flipX}, ${scale * flipY}) rotate(${rot}deg)` }} />
    </div>
      <div className="li-preview-tools">
        <button type="button" title="Lật dọc" aria-label="Lật dọc" onClick={() => setFlipY((v) => -v)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4" /></svg>
        </button>
        <button type="button" title="Lật ngang" aria-label="Lật ngang" onClick={() => setFlipX((v) => -v)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v18M7 8l-4 4 4 4M17 8l4 4-4 4" /></svg>
        </button>
        <button type="button" title="Xoay trái" aria-label="Xoay trái" onClick={() => setRot((r) => r - 90)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
        </button>
        <button type="button" title="Xoay phải" aria-label="Xoay phải" onClick={() => setRot((r) => r + 90)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
        </button>
        <button type="button" title="Thu nhỏ" aria-label="Thu nhỏ" disabled={scale <= 0.5} onClick={() => setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)))}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.35-4.35M8 11h6" /></svg>
        </button>
        <button type="button" title="Phóng to" aria-label="Phóng to" disabled={scale >= 4} onClick={() => setScale((s) => Math.min(4, +(s + 0.25).toFixed(2)))}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.35-4.35M11 8v6M8 11h6" /></svg>
        </button>
        <a href={src} target="_blank" rel="noreferrer" title="Mở ảnh gốc" aria-label="Mở ảnh gốc">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></svg>
        </a>
      </div>
    </Modal>
  )
}
