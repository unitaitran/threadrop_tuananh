import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError } from '../lib/api'
import { createPortal } from 'react-dom'

// ---------- Trạng thái loading / rỗng / lỗi ----------
export function Spinner({ label }: { label?: string }) {
  return <span className="row" style={{ gap: 10 }} role="status"><span className="spin" />{label && <span className="muted" style={{ fontSize: 13 }}>{label}</span>}</span>
}

export function Loading({ rows = 4, label = 'Loading…' }: { rows?: number; label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-3 py-2">
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="skel h-10" style={{ opacity: 1 - i * 0.15 }} />)}
    </div>
  )
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-4 gap-2">
      <div style={{ fontWeight: 600 }}>{title}</div>
      {children && <div className="muted" style={{ fontSize: 13.5, maxWidth: 420 }}>{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function ErrorState({ error, retry, title }: { error: unknown; retry?: () => void; title?: string }) {
  const msg = error instanceof ApiError ? error.text : error instanceof Error ? error.message : 'Something went wrong'
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-4 gap-2" role="alert">
      <span className="tag warn">{error instanceof ApiError && error.status ? error.status : 'Error'}</span>
      <div style={{ fontWeight: 600 }}>{title ?? (error instanceof ApiError ? error.message : 'Something went wrong')}</div>
      <div className="muted" style={{ fontSize: 13.5, maxWidth: 460 }}>{msg}</div>
      {retry && <button className="btn ghost sm mt-3" onClick={retry}>Try again</button>}
    </div>
  )
}

/** Bọc kết quả useQuery: loading → error → empty → nội dung */
export function QueryState<T>({ q, empty, children, rows, isEmpty }: {
  q: { isPending: boolean; isError: boolean; error: unknown; data: T | undefined; refetch: () => unknown }
  empty?: ReactNode; rows?: number; isEmpty?: (d: T) => boolean; children: (d: T) => ReactNode
}) {
  if (q.isPending) return <Loading rows={rows} />
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />
  const d = q.data as T
  if (empty && (isEmpty ? isEmpty(d) : Array.isArray(d) && d.length === 0)) return <>{empty}</>
  return <>{children(d)}</>
}

export function FieldError({ error, name }: { error: unknown; name: string }) {
  if (!(error instanceof ApiError)) return null
  const m = error.field(name)
  return m ? <div className="err-msg">{m}</div> : null
}
export const errCls = (error: unknown, name: string) => (error instanceof ApiError && error.field(name) ? ' err' : '')

// ---------- Mock ảnh sản phẩm (khi chưa upload ảnh) ----------
const SHAPES: Record<string, string> = {
  Tee: 'M30 18 L44 12 Q50 17 56 12 L70 18 L80 34 L68 40 L66 36 L66 88 L34 88 L34 36 L32 40 L20 34 Z',
  Hoodie: 'M30 22 L42 14 Q50 4 58 14 L70 22 L82 64 L72 66 L66 40 L66 90 L34 90 L34 40 L28 66 L18 64 Z',
  Crew: 'M30 18 L44 13 Q50 18 56 13 L70 18 L82 64 L72 66 L66 38 L66 88 L34 88 L34 38 L28 66 L18 64 Z',
}
export function Mock({ type = 'Tee', color = '#0A0A0A', label }: { type?: string; color?: string; label?: string }) {
  const light = isLight(color)
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" className="absolute inset-0 w-full h-full" role="img" aria-label={label ?? `${type} mockup`}>
      <path d={SHAPES[type] ?? SHAPES.Tee} fill={color} stroke={light ? '#D0D0D0' : 'none'} strokeWidth="0.6" />
      <rect x="41" y="44" width="18" height="14" fill="none" stroke={light ? '#0A0A0A' : '#7FE0C4'} strokeWidth="0.8" opacity="0.7" />
    </svg>
  )
}
export function isLight(hex: string) {
  const h = hex.replace('#', '')
  if (h.length < 6) return false
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 186
}

export function ProductImg({ src, type, color, alt, className = 'r45', style, fit = 'cover' }: { src?: string | null; type?: string; color?: string; alt: string; className?: string; style?: React.CSSProperties; fit?: 'cover' | 'contain' }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const broken = !!src && failedSrc === src
  const pending = !!src && !broken && loadedSrc !== src
  const fitClass = fit === 'contain' ? 'object-contain is-contain' : 'object-cover'
  return (
    <div className={`ph product-image ${fit === 'contain' ? 'is-contain-frame' : ''} ${className}`} style={style} aria-busy={pending}>
      {pending && <span className="skel absolute inset-0" aria-hidden="true" />}
      {src && !broken ? <img key={src} src={src} alt={alt} loading="lazy" decoding="async" onLoad={() => setLoadedSrc(src)} onError={() => setFailedSrc(src)} style={{ opacity: pending ? 0 : 1 }} className={`absolute inset-0 w-full h-full ${fitClass}`} /> : <Mock type={type} color={color} label={alt} />}
    </div>
  )
}

// ---------- Modal (làm mờ toàn màn hình) ----------
export function Modal({ title, onClose, children, footer, wide, closeLabel = 'Đóng' }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; closeLabel?: string }) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current()
      if (e.key !== 'Tab') return
      const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]') ?? []).filter((el) => el.getClientRects().length > 0)
      if (!items?.length) { e.preventDefault(); return }
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', k)
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus() }
  }, [])
  return createPortal(
    <div className="modal-bg shared-modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} tabIndex={-1} className="modal shared-dialog" role="dialog" aria-modal="true" aria-label={title} style={wide ? { width: 'min(820px, 100%)' } : undefined}>
        <div className="between shared-dialog-head">
          <div className="sub-h" style={{ font: '600 16px/1.3 var(--font-sans)' }}>{title}</div>
          <button className="x-btn ops-dialog-close" onClick={onClose} aria-label={closeLabel}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="shared-dialog-body">{children}</div>
        {footer && <div className="row shared-dialog-footer">{footer}</div>}
      </div>
    </div>, document.body
  )
}

/** Hộp xác nhận cho hành động thay đổi dữ liệu */
export function Confirm({ title, body, confirmLabel = 'Xác nhận', onConfirm, onClose, danger, children }: {
  title: string; body?: ReactNode; confirmLabel?: string; onConfirm: () => Promise<unknown> | void; onClose: () => void; danger?: boolean; children?: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose} disabled={busy}>Huỷ</button>
      <button className={`btn ${danger ? 'danger' : 'pri'}`} disabled={busy}
        onClick={async () => { setBusy(true); setErr(null); try { await onConfirm(); onClose() } catch (e) { setErr(e) } finally { setBusy(false) } }}>
        {busy ? <span className="spin" style={{ width: 14, height: 14 }} /> : confirmLabel}
      </button>
    </>}>
      {body && <div className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>{body}</div>}
      {children}
      {err != null && <div className="ops-dialog-error" role="alert">{err instanceof ApiError ? `${err.message}${err.detail ? ` — ${err.detail}` : ''}${Object.keys(err.errors).length ? ` — ${Object.values(err.errors).flat().join('; ')}` : ''}` : String(err)}</div>}
    </Modal>
  )
}

// ---------- Toast ----------
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'warn') => void>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; kind: string; id: number } | null>(null)
  const [leaving, setLeaving] = useState(false)
  const show = useCallback((msg: string, kind: 'ok' | 'warn' = 'ok') => { setLeaving(false); setT({ msg, kind, id: Date.now() }) }, [])
  useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<{ msg: string; kind?: 'ok' | 'warn' }>).detail
      if (detail?.msg) show(detail.msg, detail.kind)
    }
    window.addEventListener('tr:toast', onToast)
    return () => window.removeEventListener('tr:toast', onToast)
  }, [show])
  useEffect(() => {
    if (!t) return
    const exit = setTimeout(() => setLeaving(true), 3300)
    const remove = setTimeout(() => setT(null), 3500)
    return () => { clearTimeout(exit); clearTimeout(remove) }
  }, [t])
  const dismiss = useCallback(() => {
    setLeaving(true)
    setTimeout(() => setT(null), 180)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && createPortal(
        <div key={t.id} className={`toast store-toast${leaving ? ' is-leaving' : ''} ${t.kind === 'warn' ? 'warn' : ''}`} role="status">
          <span className="store-toast-icon" aria-hidden="true">
            {t.kind === 'warn' ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16.5h.01"/></svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
            )}
          </span>
          <span className="store-toast-msg">{t.msg}</span>
          <button type="button" className="store-toast-close" aria-label="Close notification" onClick={dismiss}>×</button>
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)
export const errText = (e: unknown) => (e instanceof ApiError ? `${e.message}${e.detail ? ` — ${e.detail}` : Object.keys(e.errors).length ? ` — ${Object.values(e.errors).flat()[0]}` : ''}` : 'Có lỗi xảy ra')

// ---------- Upload ảnh (IFileStorage: Local hoặc R2) ----------
export const IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif'
export interface Uploaded { key: string; url: string; size: number; contentType: string }
/** Storage folders are validated by the upload API, not by the storefront. */
export type UploadFolder = string
export async function uploadFiles(files: FileList | File[], folder: UploadFolder) {
  const form = new FormData()
  for (const f of Array.from(files)) form.append('files', f)
  form.append('folder', folder)
  return api<Uploaded[]>('/api/uploads', { form })
}
export async function deleteUnusedUpload(url: string) {
  try { await api(`/api/uploads?url=${encodeURIComponent(url)}`, { method: 'DELETE' }) } catch { /* ignore cleanup errors */ }
}

export function UploadButton({ folder, multiple, onUploaded, label = 'Tải ảnh lên' }: { folder: UploadFolder; multiple?: boolean; onUploaded: (f: Uploaded[]) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  return (
    <>
      <input ref={ref} type="file" accept={IMAGE_ACCEPT} multiple={multiple} hidden onChange={async (e) => {
        if (!e.target.files?.length) return
        setBusy(true)
        try { onUploaded(await uploadFiles(e.target.files, folder)); toast(`Đã tải ${e.target.files.length} ảnh`) }
        catch (err) { toast(errText(err), 'warn') }
        finally { setBusy(false); e.target.value = '' }
      }} />
      <button type="button" className="btn ghost sm" onClick={() => ref.current?.click()} disabled={busy}>{busy ? <><span className="spin" style={{ width: 14, height: 14 }} /> Đang tải…</> : label}</button>
    </>
  )
}

/** Chọn 1 ảnh: xem trước + upload + xoá */
export function ImageField({ label, value, onChange, folder, ratio = '16/9' }: { label: string; value?: string | null; onChange: (url: string | null) => void; folder: UploadFolder; ratio?: string }) {
  const unsaved = useRef<Set<string>>(new Set())
  const handleUploaded = (f: Uploaded[]) => {
    const next = f[0]?.url ?? null
    if (value && unsaved.current.has(value)) { unsaved.current.delete(value); void deleteUnusedUpload(value) }
    if (next) unsaved.current.add(next)
    onChange(next)
  }
  const handleClear = () => {
    if (value && unsaved.current.has(value)) { unsaved.current.delete(value); void deleteUnusedUpload(value) }
    onChange(null)
  }
  return (
    <div>
      <div className="lbl" style={{ marginBottom: 6 }}>{label}</div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="ph" style={{ width: 180, aspectRatio: ratio, borderRadius: 6, border: '1px solid var(--color-line)' }}>
          {value ? <img src={value} alt="" className="absolute inset-0 w-full h-full object-contain" style={{ padding: 4 }} /> : <span className="faint absolute inset-0 flex items-center justify-center" style={{ fontSize: 12 }}>Chưa có ảnh</span>}
        </div>
        <div className="flex flex-col gap-2">
          <UploadButton folder={folder} onUploaded={handleUploaded} label={value ? 'Đổi ảnh' : 'Tải ảnh lên'} />
          {value && <button type="button" className="btn ghost sm" onClick={handleClear}>Xoá</button>}
        </div>
      </div>
    </div>
  )
}
