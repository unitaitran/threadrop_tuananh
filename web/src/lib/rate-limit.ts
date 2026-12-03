// Câu chữ + helper dùng chung cho phản hồi 429, tách khỏi api.ts để unit-test được
// (api.ts đọc import.meta.env nên chỉ chạy trong Vite).

/** Câu hiển thị cho người dùng thay cho detail thô của server. */
export const RATE_LIMIT_MESSAGE = 'Too many attempts. Please wait a few seconds and try again.'

/** Retry-After: giây hoặc HTTP date → số giây chờ (null nếu không đọc được). Làm tròn lên để không mở khoá sớm. */
export function retryAfterSeconds(value: unknown, now = Date.now()): number | null {
  if (value === undefined || value === null) return null
  const raw = String(value).trim()
  if (!raw) return null
  const seconds = Number(raw)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds)
  const at = Date.parse(raw)
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - now) / 1000)) : null
}
