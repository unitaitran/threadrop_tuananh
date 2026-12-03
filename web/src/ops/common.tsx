/* oxlint-disable react/only-export-components -- Shared ops labels and form helpers stay colocated. */
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { SelectTone } from '../components/Select'
export { Select, type SelectOption, type SelectTone } from '../components/Select'

export interface Meta { orders: number; exceptions: number; inbox: number; suppliers: { id: number; name: string; code: string; isActive: boolean }[] }
export const useMeta = () => useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('/api/admin/meta'), refetchInterval: 30_000 })

import catalogPolicy from '../../../data/catalog-policy.json'
/** Same policy embedded by the API, not a second editable whitelist. */
export const PRODUCT_TYPES = catalogPolicy.types
export const AESTHETICS = catalogPolicy.aesthetics
export const TYPE_LABEL: Record<string, string> = { Tee: 'Áo thun', Longsleeve: 'Áo dài tay', Hoodie: 'Áo có mũ', Crew: 'Áo nỉ' }

export const STATUS_TONE: Record<string, SelectTone> = {
  Exception: 'danger',
  NeedReview: 'warn',
  Pending: 'warn',
  Paid: 'ok',
  SentToSupplier: 'info',
  Shipped: 'ok',
  Delivered: 'ok',
  Cancelled: 'off',
  Refunded: 'off',
}
const STATUS_CLS: Record<string, string> = {
  Exception: 'danger',
  NeedReview: 'warn',
  Pending: 'warn',
  Paid: 'ok',
  SentToSupplier: 'sup',
  Shipped: 'ok',
  Delivered: 'ok',
  Cancelled: 'off',
  Refunded: 'off',
}
export const STATUS_VN: Record<string, string> = { Exception: 'Cần xử lý', NeedReview: 'Chờ duyệt', Paid: 'Chờ duyệt', Pending: 'Chờ gửi xưởng', SentToSupplier: 'Đang sản xuất', Shipped: 'Đang giao', Delivered: 'Đã giao', Cancelled: 'Đã huỷ', Refunded: 'Đã hoàn tiền' }
export const EXCEPTION_VN: Record<string, string> = { BLANK_OUT_OF_STOCK: 'Hết hàng xưởng', SIZE_NOT_SUPPORTED: 'Size chưa hỗ trợ', COLOR_MISMATCH: 'Màu chưa khớp', SKU_UNMAPPED: 'Chưa liên kết xưởng', ADDRESS_INVALID: 'Địa chỉ cần sửa', ARTWORK_ISSUE: 'File in cần kiểm tra', CUSTOMER_REQUEST: 'Khách muốn đổi', SUPPLIER_REJECTED: 'Xưởng từ chối' }
/** Cảnh báo chặn sản xuất (đỏ) vs nhắc nhở/điều chỉnh (vàng) */
export const EXCEPTION_TONE: Record<string, 'danger' | 'warn'> = {
  BLANK_OUT_OF_STOCK: 'danger',
  SUPPLIER_REJECTED: 'danger',
  SKU_UNMAPPED: 'danger',
  ARTWORK_ISSUE: 'danger',
  ADDRESS_INVALID: 'warn',
  COLOR_MISMATCH: 'warn',
  SIZE_NOT_SUPPORTED: 'warn',
  CUSTOMER_REQUEST: 'warn',
}
export function Status({ s }: { s: string }) {
  return <span className={`status ${STATUS_CLS[s] ?? 'off'}`}><i />{STATUS_VN[s] ?? s}</span>
}

export const SOURCE_VN: Record<string, string> = { AutoCheck: 'Kiểm tra tự động', Chatbot: 'Chatbot', Form: 'Form tra đơn', Supplier: 'Xưởng', Staff: 'Nhân viên' }
export const DECISION_VN: Record<string, string> = { Pending: 'Chờ duyệt', AwaitingCustomerConsent: 'Chờ khách đồng ý', Approved: 'Đã duyệt', EditedApproved: 'Sửa rồi duyệt', Rejected: 'Từ chối' }
export const CONSENT_VN: Record<string, string> = { NotRequired: 'Không cần', NotRequested: 'Chưa yêu cầu', Pending: 'Chờ khách', Approved: 'Khách đã duyệt', Declined: 'Khách từ chối', Expired: 'Hết hạn', Cancelled: 'Đã huỷ' }
export const AGENT_STATUS_VN: Record<string, string> = { Running: 'Đang phân tích', Succeeded: 'Sẵn sàng', Failed: 'Gặp lỗi', TimedOut: 'Hết thời gian', Idle: 'Chờ phân tích' }
export const ROLE_VN: Record<string, string> = { Admin: 'Admin', Listing: 'Listing', Fulfill: 'Fulfill', Ops: 'Vận hành', Support: 'CSKH', Customer: 'Khách' }

export function homeForRole(role?: string | null): string {
  if (role === 'Listing') return '/ops/products'
  return '/ops/orders'
}

export function canAccessOpsPath(role: string | undefined | null, pathname: string): boolean {
  if (!role || role === 'Customer') return false
  if (role === 'Admin' || role === 'Ops') return true
  if (role === 'Listing') return pathname.startsWith('/ops/products')
  if (role === 'Fulfill') {
    return pathname.startsWith('/ops/orders')
      || pathname.startsWith('/ops/shipments')
      || pathname.startsWith('/ops/exceptions')
  }
  return pathname.startsWith('/ops/orders')
    || pathname.startsWith('/ops/shipments')
    || pathname.startsWith('/ops/exceptions')
    || pathname.startsWith('/ops/products')
}

export const canEditCatalog = (role?: string | null) => role === 'Admin' || role === 'Listing' || role === 'Ops'
export const canHandleFulfillment = (role?: string | null) => role === 'Admin' || role === 'Fulfill' || role === 'Ops'
export const isOpsOrAdmin = (role?: string | null) => role === 'Admin' || role === 'Ops'

export function Top({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return <div className="top"><div className="row" style={{ minWidth: 0, flexWrap: 'wrap' }}>{children}</div>{right && <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{right}</div>}</div>
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return <label className={`field ${className ?? ''}`}><span className="lbl" style={{ display: 'block', marginBottom: 6 }}>{label}</span>{children}{hint && <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>{hint}</div>}</label>
}

export function Bar({ value, max, tone }: { value: number; max: number; tone?: 'danger' | 'warn' | 'ox' | 'ok' | 'info' | 'off' }) {
  return <span className={`bar-h ${tone ?? ''}`} style={{ borderRadius: 4 }}><i style={{ width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%`, borderRadius: 4 }} /></span>
}

export function Check({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button type="button" className={`cbx ${on ? 'on' : ''}`} role="checkbox" aria-checked={on} aria-label={label ?? 'Chọn'} onClick={(e) => { e.stopPropagation(); onChange(!on) }} />
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="row" style={{ gap: 8, fontSize: 13.5 }}>
      <span style={{ width: 34, height: 20, borderRadius: 10, background: on ? 'var(--ops-accent)' : 'var(--ops-line-strong)', position: 'relative', transition: '.15s', flex: 'none' }}>
        <span style={{ position: 'absolute', top: 2, left: on ? 16 : 2, width: 16, height: 16, borderRadius: 8, background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,.15)', transition: '.15s' }} />
      </span>{label}
    </button>
  )
}
