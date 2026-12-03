/* oxlint-disable react/only-export-components -- Context provider and its consumer hook are colocated. */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './design-system.css'

export type ToastTone = 'ok' | 'warn' | 'danger'

const Context = createContext<(message: string, kind?: ToastTone) => void>(() => {})

/**
 * Toast của Ops: một thông báo tại một thời điểm, tự ẩn sau ~4,5s và đóng được
 * bằng tay. API giữ nguyên `(message, 'ok' | 'warn')` như bản cũ nên mọi lời gọi
 * `toast(...)` trong các trang chưa refactor vẫn chạy.
 */
export function OpsNotifications({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; kind: ToastTone; id: number } | null>(null)
  const show = useCallback((message: string, kind: ToastTone = 'ok') => {
    setToast({ message, kind, id: performance.now() })
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 4500)
    return () => clearTimeout(timer)
  }, [toast])
  return (
    <Context.Provider value={show}>
      {children}
      {toast && <Toast message={toast.message} kind={toast.kind} onClose={() => setToast(null)} />}
    </Context.Provider>
  )
}

/** Một toast đơn lẻ. Portal ra body để nằm trên mọi modal của trang. */
export function Toast({ message, kind = 'ok', onClose }: {
  message: string
  kind?: ToastTone
  onClose: () => void
}) {
  return createPortal(
    <div className="ops-toast-stack">
      <div className={`ops-toast ${kind}`} data-tone={kind} role="status">
        <span className="ops-toast-mark" aria-hidden="true">
          {kind === 'ok'
            ? <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
            : <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 8v5" /><path d="M12 16.5h.01" /></svg>}
        </span>
        <span className="ops-toast-body">{message}</span>
        <button type="button" className="ops-toast-close" aria-label="Đóng thông báo" onClick={onClose}>×</button>
      </div>
    </div>,
    document.body,
  )
}

export const useToast = () => useContext(Context)
