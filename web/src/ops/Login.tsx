import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { api, tokenStores } from '../lib/api'
import { isStaff, useAuth } from '../lib/auth'
import type { User } from '../lib/types'
import { ROLE_VN, canAccessOpsPath, homeForRole } from './common'
import { Badge, Button, Input, errText } from './ui'
import './shell.css'

interface InviteInfo {
  email: string
  username: string
  role: string
}

export default function OpsLogin() {
  const { user, login, logout } = useAuth()
  const nav = useNavigate()
  const [sp] = useSearchParams()
  const inviteToken = sp.get('invite')
  const requested = sp.get('next')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [inviteInfo, setInviteInfo] = useState<InviteInfo | null>(null)
  const [inviteErr, setInviteErr] = useState<string | null>(null)
  const [inviteLoading, setInviteLoading] = useState(!!inviteToken)

  useEffect(() => {
    document.title = inviteToken ? 'Kích hoạt tài khoản — Threadrop Admin' : 'Đăng nhập nhân sự — Threadrop Admin'
  }, [inviteToken])

  useEffect(() => {
    if (!inviteToken) return
    let alive = true
    setInviteLoading(true)
    setInviteErr(null)
    api<InviteInfo>(`/api/auth/invite?token=${encodeURIComponent(inviteToken)}`)
      .then((res) => { if (alive) setInviteInfo(res) })
      .catch((e) => { if (alive) setInviteErr(errText(e)) })
      .finally(() => { if (alive) setInviteLoading(false) })
    return () => { alive = false }
  }, [inviteToken])

  if (!inviteToken && user && isStaff(user)) {
    const dest = requested && canAccessOpsPath(user.role, requested) ? requested : homeForRole(user.role)
    return <Navigate to={dest} replace />
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    setBusy(true)
    try {
      const loggedIn = await login(email, password)
      if (!isStaff(loggedIn)) {
        logout()
        setErr('Chỉ tài khoản nhân sự cửa hàng mới được phép đăng nhập.')
        return
      }
      const dest = requested && canAccessOpsPath(loggedIn.role, requested) ? requested : homeForRole(loggedIn.role)
      nav(dest, { replace: true })
    } catch (ex) {
      setErr(errText(ex))
    } finally {
      setBusy(false)
    }
  }

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!inviteToken) return
    if (password.length < 8) {
      setErr('Mật khẩu cần tối thiểu 8 ký tự.')
      return
    }
    if (password !== confirmPw) {
      setErr('Mật khẩu xác nhận chưa khớp.')
      return
    }
    setErr(null)
    setBusy(true)
    try {
      const res = await api<{ token: string; user: User }>('/api/auth/accept-invite', {
        method: 'POST',
        body: { token: inviteToken, password },
      })
      tokenStores.staff.set(res.token)
      window.location.replace(homeForRole(res.user.role))
    } catch (ex) {
      setErr(errText(ex))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="ops-auth-wrap" aria-labelledby="ops-auth-heading">
      <section className="ops-auth-card">
        <div className="ops-auth-brand">
          <img className="ops-auth-mark" src="/threadrop_logo.png" alt="" />
          <div>
            <h1 id="ops-auth-heading" className="ops-auth-title">Threadrop Admin</h1>
            <p className="ops-auth-sub">{inviteToken ? 'Thiết lập mật khẩu tài khoản được mời' : 'Cổng nội bộ · Chỉ dành cho nhân sự'}</p>
          </div>
        </div>

        {inviteToken ? (
          inviteLoading ? (
            <p className="muted" role="status">Đang kiểm tra lời mời…</p>
          ) : inviteErr || !inviteInfo ? (
            <div className="grid gap-4">
              <div className="err-msg" role="alert">{inviteErr ?? 'Lời mời không hợp lệ hoặc đã hết hạn.'}</div>
              <Link className="ops-auth-back" to="/threadropadmin">Quay lại trang đăng nhập</Link>
            </div>
          ) : (
            <form onSubmit={handleAcceptInvite} className="grid gap-4" aria-busy={busy}>
              <dl className="ops-auth-invite">
                <div><dt>Tên đăng nhập</dt><dd>{inviteInfo.username}</dd></div>
                <div><dt>Email</dt><dd>{inviteInfo.email}</dd></div>
                <div><dt>Vai trò</dt><dd><Badge tone="ok" plain>{ROLE_VN[inviteInfo.role] ?? inviteInfo.role}</Badge></dd></div>
              </dl>
              {err && <div id="ops-auth-error" className="err-msg" role="alert">{err}</div>}
              <div>
                <label className="ops-label" htmlFor="invite-password">Mật khẩu mới (≥ 8 ký tự)</label>
                <Input
                  id="invite-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby={err ? 'ops-auth-error' : undefined}
                  required
                />
              </div>
              <div>
                <label className="ops-label" htmlFor="invite-confirm">Nhập lại mật khẩu</label>
                <Input
                  id="invite-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  aria-describedby={err ? 'ops-auth-error' : undefined}
                  required
                />
              </div>
              <Button type="submit" variant="primary" loading={busy}>
                {busy ? 'Đang kích hoạt…' : 'Đặt mật khẩu & vào hệ thống'}
              </Button>
            </form>
          )
        ) : (
          <form onSubmit={handleLogin} className="grid gap-4" aria-busy={busy}>
            {err && <div id="ops-auth-error" className="err-msg" role="alert">{err}</div>}
            <div>
              <label className="ops-label" htmlFor="ops-email">Email nhân viên</label>
              <Input
                id="ops-email"
                type="email"
                autoComplete="email"
                placeholder="ten@threadrop.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-describedby={err ? 'ops-auth-error' : undefined}
                required
              />
            </div>
            <div>
              <label className="ops-label" htmlFor="ops-password">Mật khẩu</label>
              <Input
                id="ops-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={err ? 'ops-auth-error' : undefined}
                required
              />
            </div>
            <Button type="submit" variant="primary" loading={busy}>
              {busy ? 'Đang kiểm tra…' : 'Đăng nhập quản trị'}
            </Button>
          </form>
        )}
      </section>
    </main>
  )
}
