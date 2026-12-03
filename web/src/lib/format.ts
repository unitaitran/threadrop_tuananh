import { useEffect, useState } from 'react'

export const usd = (n: number | null | undefined) => (n == null ? '—' : `$${Number(n).toFixed(2)}`)
export const usd0 = (n: number) => (Number.isInteger(n) ? `$${n}` : usd(n))
export const num = (n: number) => n.toLocaleString('vi-VN')

/** "1h 42m" còn lại tới thời điểm t; null nếu đã qua */
export function left(t: string | Date, now = Date.now()) {
  const ms = new Date(t).getTime() - now
  if (ms <= 0) return null
  const m = Math.floor(ms / 60000)
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}
/** "38m" gọn cho danh sách exception */
export function leftShort(t: string, now = Date.now()) {
  const ms = new Date(t).getTime() - now
  if (ms <= 0) return 'Quá hạn'
  const m = Math.floor(ms / 60000)
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
}
export function countdown(t: string, now = Date.now()) {
  const s = Math.max(0, Math.floor((new Date(t).getTime() - now) / 1000))
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`
}
export const timeEN = (t: string) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
export const dateEN = (t: string) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const dateTimeEN = (t: string) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
export const timeVN = (t: string) => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
export const dateVN = (t: string) => new Date(t).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
export const dateTimeVN = (t: string) => new Date(t).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** "2m", "1h", "Hôm qua" */
export function ago(t: string, now = Date.now()) {
  const m = Math.floor((now - new Date(t).getTime()) / 60000)
  if (m < 1) return 'vừa xong'
  if (m < 60) return `${m}m`
  if (m < 60 * 24) return `${Math.floor(m / 60)}h`
  if (m < 60 * 48) return 'Hôm qua'
  return dateVN(t)
}
export function placedAt(t: string) {
  const d = new Date(t)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return timeVN(t)
  const y = new Date(today)
  y.setDate(today.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'Hôm qua'
  return dateVN(t)
}

/** Re-render định kỳ để cập nhật đồng hồ đếm ngược */
export function useNow(ms = 30000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

export const SIZE_ORDER = ['YXS', 'YS', 'YM', 'YL', 'YXL', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL']
export const sizeKey = (s: string) => {
  const i = SIZE_ORDER.indexOf(s.toUpperCase())
  return i >= 0 ? i : 100 + (parseFloat(s) || 0)
}
