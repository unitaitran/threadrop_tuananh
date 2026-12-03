/* oxlint-disable react/only-export-components -- Admin compatibility facade also exports form helpers. */
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { IMAGE_ACCEPT, deleteUnusedUpload, errText, uploadFiles, type UploadFolder } from '../components/ui'
import { useToast } from './notifications'
import './design-system.css'

export { Empty, FieldError, IMAGE_ACCEPT, Loading, Mock, ProductImg, Spinner, deleteUnusedUpload, errCls, errText, uploadFiles } from '../components/ui'
export { Toast, useToast } from './notifications'
export { Select, type SelectOption, type SelectTone } from '../components/Select'

/* ---------------------------------------------------------------------------
   Icon nhỏ dùng trong primitive (không phải bộ icon đầy đủ).
   ------------------------------------------------------------------------- */
export function SearchIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
}

export function CheckIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
}

export function AlertIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 8v5" /><path d="M12 16.5h.01" /></svg>
}

export function ChevronIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
}

/* ---------------------------------------------------------------------------
   Button
   primary   nền đặc teal — một hành động chính mỗi màn
   secondary viền mảnh, nền trắng (mặc định)
   ghost     không viền, chỉ hover mới có nền
   danger    viền + chữ đỏ (hành động phá huỷ)
   size      sm 30px · md 34px (mặc định) · icon vuông 34px
   ------------------------------------------------------------------------- */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'icon'

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  className = '',
  type = 'button',
  children,
  disabled,
  ...props
}: ComponentProps<'button'> & {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
}) {
  return (
    <button
      {...props}
      type={type}
      className={`ops-btn ${className}`}
      data-variant={variant}
      data-size={size}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <span className="ops-btn-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

/* ---------------------------------------------------------------------------
   Input — bọc <input> trong khung có icon / phím tắt hai đầu.
   API props: icon (đầu ô), kbd (cuối ô), invalid (viền đỏ), còn lại như <input>.

   Trạng thái invalid/disabled được mirror lên **wrapper** qua `data-state` để CSS
   vẽ khung đúng ô: `aria-invalid`/`disabled` vẫn nằm trên <input> con (giữ ARIA và
   hành vi native), nhưng selector `:has()` một mình không đủ khi <input> bị thay
   bằng control khác — nên wrapper mang cả hai nguồn tin.
   ------------------------------------------------------------------------- */
export function Input({
  className = '',
  icon,
  kbd,
  invalid,
  disabled,
  ...props
}: ComponentProps<'input'> & { icon?: ReactNode; kbd?: ReactNode; invalid?: boolean }) {
  const state = invalid ? 'invalid' : disabled ? 'disabled' : undefined
  return (
    <label className={`ops-input ${className}`} data-state={state}>
      {icon && <span className="ops-input-icon" aria-hidden="true">{icon}</span>}
      <input {...props} disabled={disabled} aria-invalid={invalid || undefined} />
      {kbd && <span className="ops-kbd" aria-hidden="true">{kbd}</span>}
    </label>
  )
}

/** Ô tìm kiếm: Input + icon kính lúp + gợi ý phím tắt. */
export function SearchInput({ className = '', kbd = '/', ...props }: ComponentProps<'input'> & { kbd?: ReactNode }) {
  return <Input {...props} type="search" icon={<SearchIcon />} kbd={kbd} className={className} />
}

export function Textarea({ className = '', ...props }: ComponentProps<'textarea'>) {
  return (
    <label className={`ops-input ops-input--area ${className}`}>
      <textarea {...props} />
    </label>
  )
}

/** <select> native trong khung control — dùng cho form đơn giản. */
export function SelectInput({ className = '', children, ...props }: ComponentProps<'select'>) {
  return <select {...props} className={`ops-input ops-select ${className}`}>{children}</select>
}

/* ---------------------------------------------------------------------------
   Badge — tone theo trạng thái; `plain` bỏ chấm tròn đầu nhãn.
   ------------------------------------------------------------------------- */
export type BadgeTone = 'ok' | 'warn' | 'danger' | 'info' | 'off' | 'accent'

export function Badge({
  tone = 'off',
  plain = false,
  className = '',
  ...props
}: ComponentProps<'span'> & { tone?: BadgeTone; plain?: boolean }) {
  return <span {...props} className={`ops-badge ${className}`} data-tone={tone} data-plain={plain || undefined} />
}

/* ---------------------------------------------------------------------------
   Checkbox — <input type=checkbox> native để trình duyệt lo indeterminate + a11y.
   `mixed` đặt indeterminate; bấm vào thì chuyển sang checked = true.
   ------------------------------------------------------------------------- */
export function Checkbox({
  checked,
  mixed = false,
  onCheckedChange,
  label,
  className = '',
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'onChange' | 'checked'> & {
  checked: boolean
  mixed?: boolean
  label: string
  onCheckedChange: (checked: boolean) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed && !checked
  }, [mixed, checked])
  return (
    <input
      {...props}
      ref={ref}
      type="checkbox"
      className={`ops-checkbox ${className}`}
      checked={checked}
      aria-label={label}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => onCheckedChange(event.target.checked)}
    />
  )
}

/* ---------------------------------------------------------------------------
   Tabs — cuộn ngang, mỗi tab có nhãn + bộ đếm tuỳ chọn, hỗ trợ phím mũi tên.
   ------------------------------------------------------------------------- */
export interface TabItem {
  value: string
  label: ReactNode
  count?: ReactNode
  tone?: 'danger' | 'warn' | 'ok'
}

export function Tabs({ label, value, onChange, items, className = '' }: {
  label: string
  value: string
  onChange: (value: string) => void
  items: TabItem[]
  className?: string
}) {
  const activeValue = items.some(item => item.value === value) ? value : items[0]?.value
  // Keep the controlled panel and the roving tabstop on the same valid item
  // before paint when a dynamic item (for example the last exception) disappears.
  useLayoutEffect(() => {
    if (activeValue !== undefined && activeValue !== value) onChange(activeValue)
  }, [activeValue, value, onChange])
  return (
    <div className={`ops-tabs ${className}`} role="tablist" aria-label={label}>
      {items.map((item, index) => {
        const selected = activeValue === item.value
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className="ops-tab"
            onClick={() => onChange(item.value)}
            onKeyDown={(event) => {
              const last = items.length - 1
              const next = event.key === 'ArrowRight'
                ? (index + 1) % items.length
                : event.key === 'ArrowLeft'
                  ? (index + last) % items.length
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? last
                      : -1
              if (next < 0) return
              event.preventDefault()
              onChange(items[next].value)
              const siblings = event.currentTarget.parentElement?.children
              ;(siblings?.[next] as HTMLElement | undefined)?.focus()
            }}
          >
            {item.label}
            {item.count !== undefined && item.count !== null && (
              <span className="ops-count" data-tone={item.tone}>{item.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/* ---------------------------------------------------------------------------
   Table — header sticky, chọn dòng.

   Hợp đồng cuộn: wrapper **luôn** là vùng cuộn có chiều cao giới hạn
   (`--ops-table-max`, mặc định `calc(100vh - 300px)`), nên `thead th { position:
   sticky }` dính đúng trong lúc cuộn và bảng dài không đẩy cả trang. Wrapper cũng
   là nơi cuộn ngang, nên bảng rộng không làm tràn trang.

   API:
   - `maxHeight`  — number (px) hoặc chuỗi CSS, ghi đè `--ops-table-max`.
   - `maxHeight="none"` — tắt vùng cuộn của wrapper (overflow visible). Chỉ dùng khi
     bảng nằm gọn trong một khung cuộn do trang tự quản; khi đó chính trang phải lo
     cuộn ngang cho bảng rộng.
   ------------------------------------------------------------------------- */
export function Table({ className = '', wrapClassName = '', maxHeight, ...props }: ComponentProps<'table'> & {
  wrapClassName?: string
  maxHeight?: number | string
}) {
  const bound = maxHeight === undefined
    ? undefined
    : typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight
  const unbounded = bound === 'none'
  return (
    <div
      className={`ops-table-wrap ${wrapClassName}`}
      data-scroll={unbounded ? 'none' : 'container'}
      style={bound && !unbounded ? { maxHeight: bound } : undefined}
    >
      <table {...props} className={`ops-table ${className}`} />
    </div>
  )
}

export function TableRow({ selected, clickable, className = '', ...props }: ComponentProps<'tr'> & {
  selected?: boolean
  clickable?: boolean
}) {
  return (
    <tr
      {...props}
      className={className}
      aria-selected={selected || undefined}
      data-clickable={clickable || undefined}
    />
  )
}

/** Ô chọn dòng: checkbox mỗi dòng; `mixed` cho checkbox tiêu đề (chọn một phần). */
export function TablePick({ checked, mixed, onCheckedChange, label, header }: {
  checked: boolean
  mixed?: boolean
  onCheckedChange: (checked: boolean) => void
  label: string
  header?: boolean
}) {
  const box = <Checkbox checked={checked} mixed={mixed} label={label} onCheckedChange={onCheckedChange} />
  return header ? <th className="ops-table-pick">{box}</th> : <td className="ops-table-pick">{box}</td>
}

/* ---------------------------------------------------------------------------
   Pagination — chọn số dòng 20/50/100, hiển thị "1–20 / N", nút trước/sau.
   `page` tính từ 1. `total` là tổng số dòng sau khi lọc (không phải số trang).
   ------------------------------------------------------------------------- */
export const PAGE_SIZES = [20, 50, 100] as const

export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, disabled, className = '' }: {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange: (size: number) => void
  disabled?: boolean
  className?: string
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const current = Math.min(Math.max(1, page), pages)
  const from = total === 0 ? 0 : (current - 1) * pageSize + 1
  const to = Math.min(current * pageSize, total)

  return (
    <nav className={`ops-pagination ${className}`} aria-label="Phân trang">
      <div className="ops-pagination-size">
        <span>Số dòng</span>
        <select
          className="ops-select"
          aria-label="Số dòng mỗi trang"
          value={pageSize}
          disabled={disabled}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
        >
          {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
        <span className="ops-pagination-range" aria-live="polite">
          {from}–{to} / {total.toLocaleString('vi-VN')}
        </span>
      </div>
      <div className="ops-pagination-group">
        <span className="ops-pagination-range">Trang {current} / {pages}</span>
        <Button size="sm" disabled={disabled || current <= 1} onClick={() => onPageChange(current - 1)}>
          Trước
        </Button>
        <Button size="sm" disabled={disabled || current >= pages} onClick={() => onPageChange(current + 1)}>
          Sau
        </Button>
      </div>
    </nav>
  )
}

/* ---------------------------------------------------------------------------
   EmptyState + Skeleton
   ------------------------------------------------------------------------- */
export function EmptyState({ title, children, action, icon, className = '' }: {
  title: string
  children?: ReactNode
  action?: ReactNode
  icon?: ReactNode
  className?: string
}) {
  return (
    <div className={`ops-empty ${className}`} role="status">
      {icon && <span className="ops-empty-icon" aria-hidden="true">{icon}</span>}
      <div className="ops-empty-title">{title}</div>
      {children && <p className="ops-empty-desc">{children}</p>}
      {action && <div className="ops-empty-actions">{action}</div>}
    </div>
  )
}

/** Khung xương dạng bảng: `rows` dòng giả lập lưới 3 cột. */
export function Skeleton({ rows = 6, label = 'Đang tải dữ liệu' }: { rows?: number; label?: string }) {
  return (
    <div className="ops-skeleton ops-skeleton--table" role="status" aria-label={label} aria-busy="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index}>
          <span className="skel" />
          <span className="skel" />
          <span className="skel" />
        </div>
      ))}
    </div>
  )
}

/** Một thanh xương rời cho tiêu đề / khối phụ. */
export function SkeletonBar({ shape = 'text', width }: {
  shape?: 'text' | 'title' | 'control' | 'card'
  width?: number | string
}) {
  return <span className="ops-skeleton" data-shape={shape} style={width ? { width } : undefined} aria-hidden="true" />
}

export function ErrorState({ error, retry, title }: { error: unknown; retry?: () => void; title?: string }) {
  return (
    <div className="ops-empty" role="alert">
      <div className="ops-empty-title">{title ?? 'Không thể tải dữ liệu'}</div>
      <p className="ops-empty-desc">{errText(error)}</p>
      {retry && <div className="ops-empty-actions"><Button variant="ghost" size="sm" onClick={retry}>Thử lại</Button></div>}
    </div>
  )
}

/* ---------------------------------------------------------------------------
   Modal — backdrop mờ phủ TOÀN viewport qua portal (thoát mọi transform của
   khung trang nên luôn phủ cả sidebar). Esc + bấm ra ngoài để đóng, focus trap
   cơ bản, khoá cuộn nền, trả focus về phần tử đã mở hộp thoại.
   ------------------------------------------------------------------------- */
export function Modal({ title, onClose, children, footer, wide, tone, description, size, className = '' }: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  tone?: 'default' | 'danger' | 'ok'
  description?: ReactNode
  size?: 'sm' | 'md' | 'wide'
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descId = useId()
  const close = useEffectEvent(onClose)

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const root = document.querySelector<HTMLElement>('.ops-app')
    const previousInert = root?.inert ?? false
    const overflow = document.body.style.overflow
    const prevPaddingRight = document.body.style.paddingRight
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth
    if (root) root.inert = true
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`
    document.body.style.overflow = 'hidden'

    const focusable = () => Array.from(
      ref.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
      ) ?? [],
    ).filter((node) => node.getClientRects().length > 0)

    ;(focusable()[0] ?? ref.current)?.focus()

    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        return
      }
      if (event.key !== 'Tab') return
      const nodes = focusable()
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (!first) {
        event.preventDefault()
        ref.current?.focus()
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      document.body.style.overflow = overflow
      document.body.style.paddingRight = prevPaddingRight
      if (root) root.inert = previousInert
      if (previous?.isConnected) previous.focus()
    }
  }, [])

  const resolvedSize = size ?? (wide ? 'wide' : undefined)
  const accent = tone === 'danger' ? 'var(--ops-danger)' : tone === 'ok' ? 'var(--ops-accent)' : undefined

  return createPortal(
    <div className="ops-modal-bg" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={ref}
        className={`ops-dialog ${className}`}
        data-size={resolvedSize}
        data-tone={tone ?? undefined}
        style={accent ? { borderTop: `3px solid ${accent}` } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
      >
        <div className="ops-dialog-head">
          <div>
            <h2 id={titleId} className="ops-dialog-title">{title}</h2>
            {description && <p id={descId} className="ops-dialog-desc">{description}</p>}
          </div>
          <button type="button" className="ops-dialog-close" onClick={onClose} aria-label="Đóng">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="ops-dialog-body">{children}</div>
        {footer && <div className="ops-dialog-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/** Hộp xác nhận cho hành động thay đổi dữ liệu: tự xử lý busy + lỗi. */
export function Confirm({ title, body, confirmLabel = 'Xác nhận', onConfirm, onClose, danger, children }: {
  title: string
  body?: ReactNode
  confirmLabel?: string
  onConfirm: () => Promise<unknown> | void
  onClose: () => void
  danger?: boolean
  children?: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  return (
    <Modal
      title={title}
      tone={danger ? 'danger' : 'ok'}
      onClose={() => { if (!busy) onClose() }}
      footer={<>
        <Button variant="ghost" disabled={busy} onClick={onClose}>Huỷ</Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          loading={busy}
          onClick={async () => {
            setBusy(true)
            setError(null)
            try {
              await onConfirm()
              onClose()
            } catch (err) {
              setError(err)
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Đang xử lý…' : confirmLabel}
        </Button>
      </>}
    >
      {body && <div style={{ color: 'var(--ops-muted)', lineHeight: 1.6, marginBottom: children ? 16 : 0 }}>{body}</div>}
      {children}
      {error != null && <div className="ops-dialog-error" role="alert">{errText(error)}</div>}
    </Modal>
  )
}

/* ---------------------------------------------------------------------------
   Page header — tiêu đề + mô tả bên trái, action bên phải.
   Trang con dùng component này để mọi trang có cùng nhịp khoảng cách.
   ------------------------------------------------------------------------- */
export function PageHeader({ title, description, actions, children }: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="ops-page-head">
      <div className="ops-page-head-copy">
        <h1 className="ops-page-title">{title}</h1>
        {description && <p className="ops-page-desc">{description}</p>}
        {children}
      </div>
      {actions && <div className="ops-page-actions">{actions}</div>}
    </header>
  )
}

/** Khung trang: max-width + padding dọc, dùng chung mọi trang Ops. */
export function Page({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`ops-page ${className}`}>{children}</div>
}

/* ---------------------------------------------------------------------------
   Upload + ảnh: giữ nguyên API cũ (ProductEdit / Settings / Storefront dùng).
   ------------------------------------------------------------------------- */
export function UploadButton({ folder, multiple, onUploaded, label = 'Tải ảnh lên' }: { folder: UploadFolder; multiple?: boolean; onUploaded: (files: Awaited<ReturnType<typeof uploadFiles>>) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  return <><input ref={input} type="file" accept={IMAGE_ACCEPT} multiple={multiple} hidden onChange={async (event) => {
    const files = Array.from(event.target.files ?? [])
    if (!files.length) return
    setBusy(true)
    try { onUploaded(await uploadFiles(files, folder)); toast(`Đã tải ${files.length} ảnh`) }
    catch (error) { toast(errText(error), 'warn') }
    finally { setBusy(false); if (input.current) input.current.value = '' }
  }} /><Button variant="ghost" size="sm" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Đang tải…' : label}</Button></>
}

export function ImageField({ label, value, onChange, folder, ratio = '16/9' }: { label: string; value?: string | null; onChange: (url: string | null) => void; folder: 'banners' | 'collections' | 'brand' | 'products'; ratio?: string }) {
  const unsaved = useRef<Set<string>>(new Set())
  const handleUploaded = (files: Awaited<ReturnType<typeof uploadFiles>>) => {
    const next = files[0]?.url ?? null
    if (value && unsaved.current.has(value)) { unsaved.current.delete(value); void deleteUnusedUpload(value) }
    if (next) unsaved.current.add(next)
    onChange(next)
  }
  const handleClear = () => {
    if (value && unsaved.current.has(value)) { unsaved.current.delete(value); void deleteUnusedUpload(value) }
    onChange(null)
  }
  return <div><div className="ops-label">{label}</div><div className="row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}><div className="ph" style={{ width: 180, maxWidth: '100%', aspectRatio: ratio, borderRadius: 'var(--ops-radius-sm)', border: '1px solid var(--ops-line)', background: 'var(--ops-subtle)' }}>{value ? <img src={value} alt={label} className="absolute inset-0 w-full h-full object-contain" style={{ padding: 4 }} /> : <span className="faint absolute inset-0 flex items-center justify-center" style={{ fontSize: 12 }}>Chưa có ảnh</span>}</div><div className="flex flex-col gap-2"><UploadButton folder={folder} onUploaded={handleUploaded} label={value ? 'Đổi ảnh' : 'Tải ảnh lên'} />{value && <Button variant="ghost" size="sm" onClick={handleClear}>Gỡ ảnh</Button>}</div></div></div>
}

/* ---------------------------------------------------------------------------
   Toast dạng xếp chồng: dùng khi một thao tác cần báo nhiều dòng (bulk action
   từng đơn một). Provider mặc định (một toast) nằm ở ./notifications.tsx.
   ------------------------------------------------------------------------- */
interface ToastItem { id: number; message: string; tone: 'ok' | 'warn' | 'danger' }

export function useToastStack() {
  const [items, setItems] = useState<ToastItem[]>([])
  const dismiss = useCallback((id: number) => setItems((list) => list.filter((item) => item.id !== id)), [])
  const push = useCallback((message: string, tone: ToastItem['tone'] = 'ok') => {
    const id = Date.now() + Math.random()
    setItems((list) => [...list, { id, message, tone }])
    window.setTimeout(() => dismiss(id), 5000)
  }, [dismiss])
  const view = createPortal(
    <div className="ops-toast-stack">
      {items.map((item) => (
        <div key={item.id} className={`ops-toast ${item.tone}`} data-tone={item.tone} role="status">
          <span className="ops-toast-mark" aria-hidden="true">
            {item.tone === 'ok' ? <CheckIcon /> : <AlertIcon />}
          </span>
          <span className="ops-toast-body">{item.message}</span>
          <button type="button" className="ops-toast-close" aria-label="Đóng thông báo" onClick={() => dismiss(item.id)}>×</button>
        </div>
      ))}
    </div>,
    document.body,
  )
  return { push, dismiss, items, view }
}
