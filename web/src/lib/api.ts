// Client gọi .NET API. Lỗi trả về dạng ProblemDetails → ApiError.
import { RATE_LIMIT_MESSAGE, retryAfterSeconds } from './rate-limit'

const BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') ?? ''

export { RATE_LIMIT_MESSAGE, retryAfterSeconds }

export class ApiError extends Error {
  status: number
  detail?: string
  errors: Record<string, string[]>
  /** Số giây server yêu cầu chờ trước khi thử lại (chỉ có ở 429). */
  retryAfterSeconds?: number
  constructor(status: number, title: string, detail?: string, errors?: Record<string, string[]>) {
    super(title)
    this.status = status
    this.detail = detail
    this.errors = errors ?? {}
  }
  /** Lỗi của 1 field (key không phân biệt hoa thường) */
  field(name: string): string | undefined {
    const k = Object.keys(this.errors).find((x) => x.toLowerCase() === name.toLowerCase())
    return k ? this.errors[k][0] : undefined
  }
  get text() {
    const first = Object.values(this.errors)[0]?.[0]
    return this.detail ?? first ?? this.message
  }
}

let activeCartToken: string | null = null
export const cartTokenStore = { get: () => activeCartToken, set: (value: string | null) => { activeCartToken = value } }
function createTokenStore(key: string) {
  return {
    get: () => { try { return localStorage.getItem(key) } catch { return null } },
    set: (t: string | null) => { try { if (t) localStorage.setItem(key, t); else localStorage.removeItem(key) } catch { /* ignore */ } },
  }
}
export type AuthScope = 'staff' | 'customer'
export const tokenStores = {
  staff: createTokenStore('tr_token'), // Preserve existing staff logins.
  customer: createTokenStore('tr_customer_token'),
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; form?: FormData; raw?: boolean; auth?: AuthScope } = {}): Promise<T> {
  const headers: Record<string, string> = {}
  const pathname = path.split('?')[0]
  const staffEndpoint = pathname === '/api/admin' || pathname.startsWith('/api/admin/')
    || pathname === '/api/uploads' || pathname.startsWith('/api/uploads/')
  let scope: AuthScope | undefined = 'customer'
  if (staffEndpoint) scope = 'staff'
  else if (pathname.startsWith('/api/auth/')) scope = pathname === '/api/auth/me' ? opts.auth : undefined
  const token = scope && tokenStores[scope].get()
  if (token) headers.Authorization = `Bearer ${token}`
  if (activeCartToken && (path.startsWith('/api/cart') || path.startsWith('/api/checkout') || path.startsWith('/api/payments/') || path.startsWith('/api/sales-chat') || path.startsWith('/api/chat')))
    headers['X-Cart-Token'] = activeCartToken
  let body: BodyInit | undefined
  if (opts.form) body = opts.form
  else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body) }
  let res: Response
  try {
    res = await fetch(BASE + path, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body })
  } catch {
    throw new ApiError(0, 'Network error', 'Can’t reach the server. Check your connection and try again.')
  }
  if (res.status === 401 && staffEndpoint && token && tokenStores.staff.get() === token) {
    tokenStores.staff.set(null)
    window.dispatchEvent(new Event('tr:staff-logout'))
  }
  if (!res.ok) {
    let pd: { title?: string; detail?: string; errors?: Record<string, string[]> } = {}
    try { pd = await res.json() } catch { /* not json */ }
    if (res.status === 429) {
      // 429 luôn hiện câu hướng dẫn thống nhất, kèm Retry-After để UI đếm ngược.
      const msg = RATE_LIMIT_MESSAGE
      const wait = retryAfterSeconds(res.headers.get('Retry-After')) ?? undefined
      // /track tự hiện thông báo kèm đếm ngược, khỏi toast trùng câu.
      if (typeof window !== 'undefined' && !path.includes('?after=') && path !== '/api/track') {
        window.dispatchEvent(new CustomEvent('tr:toast', { detail: { msg, kind: 'warn' } }))
      }
      const error = new ApiError(429, msg, undefined, pd.errors)
      error.retryAfterSeconds = wait
      throw error
    }
    throw new ApiError(res.status, pd.title ?? (res.statusText || 'Request failed'), pd.detail, pd.errors)
  }
  if (opts.raw) return res as unknown as T
  if (res.status === 204) return undefined as T
  const ct = res.headers.get('content-type') ?? ''
  return (ct.includes('json') ? res.json() : res.text()) as Promise<T>
}

export async function download(path: string, filename: string) {
  const res = await api<Response>(path, { raw: true })
  saveBlob(await res.blob(), filename)
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v))
  const str = s.toString()
  return str ? `?${str}` : ''
}
