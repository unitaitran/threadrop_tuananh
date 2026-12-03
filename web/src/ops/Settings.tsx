import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../lib/api'
import { dateVN } from '../lib/format'
import { ORDER_STATUSES } from '../lib/types'
import { Confirm, EmptyState as Empty, ErrorState, FieldError, ImageField, Skeleton as Loading, Modal, PageHeader, Tabs, errCls, errText, useToast } from './ui'
import { ListTable } from './ListTable'
import { Field, ROLE_VN, STATUS_VN, Select, Toggle } from './common'
import { useAuth } from '../lib/auth'

type S = Record<string, unknown> & {
  shopName: string; logoUrl?: string | null; contactEmail: string; contactPhone: string; address: string; instagram: string; tikTok: string; announcementText: string
  heroTag: string; heroKicker: string; heroTitle: string; heroText: string; heroImageUrl?: string | null; heroCta: string; editorialImageUrl?: string | null; editorialLabel: string; editorialTitle: string
  freeShippingThreshold: number; standardShippingFee: number; expressShippingFee: number; standardDaysMin: number; standardDaysMax: number; expressDaysMin: number; expressDaysMax: number
  taxRate: number; stateTaxJson: string; editWindowMinutes: number; lateAfterDays: number; chatEnabled: boolean; statusLabelsJson: string; updatedAt: string
}

const TABS: [string, string][] = [
  ['shop', 'Cửa hàng'],
  ['home', 'Nội dung trang chủ'],
  ['ship', 'Vận chuyển & thuế'],
  ['orders', 'Đơn hàng & trợ lý'],
  ['users', 'Tài khoản'],
]

export default function Settings() {
  const [sp, setSp] = useSearchParams()
  const tab = TABS.some(([key]) => key === sp.get('tab')) ? sp.get('tab')! : 'shop'
  const { user } = useAuth()
  const isAdmin = user?.role === 'Admin'
  return (
    <>
      <PageHeader title="Cài đặt hệ thống" description={!isAdmin ? 'Chỉ quản trị viên được chỉnh sửa' : undefined} />
      <div className="page ops-settings-page">
        <Tabs label="Nhóm cài đặt" value={tab} onChange={value => setSp({ tab: value })} items={TABS.map(([value, label]) => ({ value, label }))} />
        <div className="ops-settings-content" style={{ marginTop: 24 }}>
          {['shop', 'home', 'ship', 'orders'].includes(tab) && <SettingsForm tab={tab} readOnly={!isAdmin} />}
          {tab === 'users' && (isAdmin ? <Users /> : <Empty title="Chỉ quản trị viên quản lý tài khoản" />)}
        </div>
      </div>
    </>
  )
}

function SettingsSection({ title, desc, right, children }: { title: string; desc?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="panel ops-set-card">
      <div className="ops-set-head">
        <div>
          <h2 className="sub-h">{title}</h2>
          {desc && <p className="muted" style={{ fontSize: 13, marginTop: 3 }}>{desc}</p>}
        </div>
        {right}
      </div>
      <div className="ops-set-body">{children}</div>
    </section>
  )
}

function SettingsForm({ tab, readOnly }: { tab: string; readOnly: boolean }) {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<S>('/api/admin/settings') })
  const [draft, setS] = useState<S | null>(null)
  const s = draft ?? q.data
  const [err, setErr] = useState<unknown>(null)
  const [confirm, setConfirm] = useState(false)
  const [newState, setNewState] = useState<string | null>(null)
  if (q.isPending || !s) return q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : <Loading rows={6} />
  const set = (k: keyof S, v: unknown) => setS((prev) => ({ ...(prev ?? s), [k]: v }))
  const inp = (k: keyof S, label: string, o: { type?: string; hint?: string; step?: string; placeholder?: string } = {}) => (
    <Field label={label} hint={o.hint}>
      <input
        className={`inp${errCls(err, String(k))}`}
        type={o.type ?? 'text'}
        step={o.step}
        placeholder={o.placeholder}
        disabled={readOnly}
        value={String(s[k] ?? '')}
        onChange={(e) => set(k, o.type === 'number' ? Number(e.target.value) : e.target.value)}
      />
      <FieldError error={err} name={String(k)} />
    </Field>
  )
  const labels: Record<string, string> = JSON.parse(s.statusLabelsJson || '{}')
  const taxes: Record<string, number> = JSON.parse(s.stateTaxJson || '{}')
  const dirty = JSON.stringify(s) !== JSON.stringify(q.data)

  return (
    <div className="grid gap-5">
      {newState !== null && (
        <Modal
          title="Thêm thuế theo bang"
          onClose={() => setNewState(null)}
          footer={(
            <>
              <button className="btn ghost" onClick={() => setNewState(null)}>Huỷ</button>
              <button
                className="btn pri"
                disabled={!/^[A-Z]{2}$/.test(newState)}
                onClick={() => {
                  if (!/^[A-Z]{2}$/.test(newState)) return
                  const stateCode = newState
                  setS((prev) => {
                    const current = prev ?? s
                    const currentTaxes: Record<string, number> = JSON.parse(current.stateTaxJson || '{}')
                    return { ...current, stateTaxJson: JSON.stringify({ ...currentTaxes, [stateCode]: current.taxRate }) }
                  })
                  setNewState(null)
                }}
              >
                Thêm bang
              </button>
            </>
          )}
        >
          <Field label="Mã bang (2 chữ in hoa)" hint="Ví dụ: CA, NY, TX">
            <input className="inp" maxLength={2} value={newState} onChange={(e) => setNewState(e.target.value.trim().toUpperCase())} />
          </Field>
        </Modal>
      )}

      {tab === 'shop' && (
        <div className="ops-set-stack">
          <SettingsSection title="Thông tin thương hiệu & liên hệ" desc="Hiển thị trên header, chân trang và email gửi khách hàng.">
            <div className="ops-set-cols-2">
              {inp('shopName', 'Tên cửa hàng')}
              {inp('contactEmail', 'Email liên hệ', { type: 'email' })}
              {inp('contactPhone', 'Số điện thoại')}
              {inp('address', 'Địa chỉ hiển thị ở chân trang')}
            </div>
          </SettingsSection>

          <SettingsSection title="Mạng xã hội" desc="Liên kết kênh chính thức hiển thị ở phần footer cửa hàng.">
            <div className="ops-set-cols-2">
              {inp('instagram', 'Đường dẫn Instagram', { placeholder: 'https://instagram.com/...' })}
              {inp('tikTok', 'Đường dẫn TikTok', { placeholder: 'https://tiktok.com/@...' })}
            </div>
          </SettingsSection>
        </div>
      )}

      {tab === 'home' && (
        <div className="ops-set-stack">
          <SettingsSection
            title="Hero & thanh thông báo"
            desc="Nội dung mặc định hiển thị trên trang chủ khi chưa có ảnh bìa riêng đang bật."
            right={<Link className="link" style={{ fontSize: 13 }} to="/ops/storefront">Quản lý ảnh bìa & bộ sưu tập →</Link>}
          >
            <div className="grid gap-4">
              {inp('announcementText', 'Thanh thông báo trên cùng')}
              <div className="ops-set-cols-3">
                {inp('heroTag', 'Nhãn nổi bật')}
                {inp('heroKicker', 'Dòng giới thiệu ngắn')}
                {inp('heroCta', 'Chữ trên nút hành động')}
              </div>
              <div className="ops-set-cols-2">
                <Field label="Tiêu đề chính (Enter để xuống dòng)">
                  <textarea className="inp" style={{ minHeight: 76, padding: '10px 12px', height: 'auto' }} rows={3} disabled={readOnly} value={s.heroTitle} onChange={(e) => set('heroTitle', e.target.value)} />
                </Field>
                <Field label="Mô tả chính">
                  <textarea className="inp" style={{ minHeight: 76, padding: '10px 12px', height: 'auto' }} rows={3} disabled={readOnly} value={s.heroText} onChange={(e) => set('heroText', e.target.value)} />
                </Field>
              </div>
              {!readOnly && <ImageField label="Ảnh bìa chính (khuyến nghị 2400×1400)" value={s.heroImageUrl} folder="banners" onChange={(u) => set('heroImageUrl', u)} />}
            </div>
          </SettingsSection>

          <SettingsSection title="Khối bài giới thiệu (Editorial)" desc="Phần giới thiệu câu chuyện thương hiệu và bộ sưu tập.">
            <div className="grid gap-4">
              <div className="ops-set-cols-2">
                {inp('editorialLabel', 'Nhãn mục')}
                {inp('editorialTitle', 'Tiêu đề bài giới thiệu')}
              </div>
              {!readOnly && <ImageField label="Ảnh bài giới thiệu (tỉ lệ 4:3)" value={s.editorialImageUrl} folder="banners" ratio="4/3" onChange={(u) => set('editorialImageUrl', u)} />}
            </div>
          </SettingsSection>
        </div>
      )}

      {tab === 'ship' && (
        <div className="ops-set-stack">
          <SettingsSection title="Phí giao hàng & ngưỡng miễn phí (USD)" desc="Áp dụng cho giỏ hàng và tính toán lúc checkout.">
            <div className="grid gap-4">
              <div className="ops-set-cols-3">
                {inp('freeShippingThreshold', 'Miễn phí tiêu chuẩn từ ($)', { type: 'number' })}
                {inp('standardShippingFee', 'Phí giao tiêu chuẩn ($)', { type: 'number' })}
                {inp('expressShippingFee', 'Phí giao nhanh ($)', { type: 'number' })}
              </div>
              <div className="ops-set-cols-4">
                {inp('standardDaysMin', 'Tiêu chuẩn · từ (ngày)', { type: 'number' })}
                {inp('standardDaysMax', 'Tiêu chuẩn · đến (ngày)', { type: 'number' })}
                {inp('expressDaysMin', 'Giao nhanh · từ (ngày)', { type: 'number' })}
                {inp('expressDaysMax', 'Giao nhanh · đến (ngày)', { type: 'number' })}
              </div>
            </div>
          </SettingsSection>

          <SettingsSection
            title="Thuế bán hàng (Sales Tax)"
            desc="Dùng thuế mặc định hoặc ghi đè theo từng mã bang US (2 ký tự)."
            right={!readOnly && <button type="button" className="btn ghost sm" onClick={() => setNewState('')}>+ Thêm bang</button>}
          >
            <div className="grid gap-4">
              <div style={{ maxWidth: 320 }}>
                {inp('taxRate', 'Thuế mặc định (0.075 = 7.5%)', { type: 'number', step: '0.0001' })}
              </div>
              <div>
                <div className="lbl" style={{ marginBottom: 8 }}>Thuế ghi đè theo bang</div>
                {Object.keys(taxes).length === 0 ? (
                  <p className="muted" style={{ fontSize: 13 }}>Chưa có bang ghi đè — mọi đơn dùng thuế mặc định.</p>
                ) : (
                  <div className="ops-tax-grid">
                    {Object.entries(taxes).map(([st, r]) => (
                      <div key={st} className="ops-tax-item">
                        <span className="ops-tax-code">{st}</span>
                        <input
                          className="inp"
                          style={{ height: 32, flex: 1, minWidth: 0 }}
                          type="number"
                          aria-label={`Thuế bang ${st}`}
                          step="0.0001"
                          disabled={readOnly}
                          value={r}
                          onChange={(e) => set('stateTaxJson', JSON.stringify({ ...taxes, [st]: Number(e.target.value) }))}
                        />
                        {!readOnly && (
                          <button
                            type="button"
                            className="x-btn"
                            aria-label={`Xoá thuế bang ${st}`}
                            onClick={() => {
                              const t = { ...taxes }
                              delete t[st]
                              set('stateTaxJson', JSON.stringify(t))
                            }}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <FieldError error={err} name="stateTaxJson" />
              </div>
            </div>
          </SettingsSection>
        </div>
      )}

      {tab === 'orders' && (
        <div className="ops-set-stack">
          <SettingsSection title="Quy tắc vòng đời đơn hàng" desc="Thiết lập thời gian cho phép khách sửa đơn, cảnh báo trễ hạn.">
            <div className="grid gap-4">
              <div className="ops-set-cols-2">
                {inp('editWindowMinutes', 'Cửa sổ khách sửa đơn (phút)', {
                  type: 'number',
                  hint: 'Sau thời gian này nếu không có ngoại lệ mở, đơn sẵn sàng gửi xưởng.',
                })}
                {inp('lateAfterDays', 'Mặc định tính trễ sau (ngày)', {
                  type: 'number',
                  hint: 'Áp dụng khi xưởng chưa khai báo thời gian sản xuất riêng.',
                })}
              </div>
            </div>
          </SettingsSection>

          <SettingsSection title="Nhãn trạng thái hiển thị cho khách (tiếng Anh)" desc="Tên trạng thái khách hàng thấy trên trang theo dõi đơn hàng (/track).">
            <div className="ops-set-cols-3">
              {ORDER_STATUSES.map((st) => (
                <Field key={st} label={STATUS_VN[st] ?? st}>
                  <input
                    className="inp"
                    disabled={readOnly}
                    value={labels[st] ?? ''}
                    placeholder={st}
                    onChange={(e) => set('statusLabelsJson', JSON.stringify({ ...labels, [st]: e.target.value }))}
                  />
                </Field>
              ))}
            </div>
          </SettingsSection>
        </div>
      )}

      {err != null && <div className="err-msg" role="alert">{errText(err)}</div>}

      {!readOnly && (
        <div className="ops-set-savebar">
          <button className="btn pri" disabled={!dirty} onClick={() => setConfirm(true)}>Lưu thay đổi</button>
          {dirty && <button className="btn ghost" onClick={() => { setS(null); setErr(null) }}>Huỷ thay đổi</button>}
          <span className="faint" style={{ fontSize: 12.5, marginLeft: 'auto' }}>Cập nhật lần cuối: {dateVN(q.data!.updatedAt)}</span>
        </div>
      )}

      {confirm && (
        <Confirm
          title="Lưu cài đặt?"
          confirmLabel="Lưu"
          onClose={() => setConfirm(false)}
          body="Thay đổi áp dụng ngay cho cửa hàng và các đơn hàng mới."
          onConfirm={async () => {
            setErr(null)
            try {
              await api('/api/admin/settings', { method: 'PUT', body: s })
              toast('Đã lưu cài đặt')
              setS(null)
              qc.invalidateQueries({ queryKey: ['settings'] })
              qc.invalidateQueries({ queryKey: ['settings-public'] })
            } catch (e) {
              setErr(e)
              throw e
            }
          }}
        />
      )}
    </div>
  )
}

interface U {
  id: number
  email: string
  name: string
  role: string
  isActive: boolean
  pendingInvite?: boolean
  inviteAcceptedAt?: string | null
  createdAt: string
}

const ASSIGNABLE_ROLES: { value: string; label: string; hint: string }[] = [
  { value: 'Listing', label: 'Listing · Sản phẩm', hint: 'Chỉ được thêm, sửa và bật/tắt sản phẩm.' },
  { value: 'Fulfill', label: 'Fulfill · Đơn & ngoại lệ', hint: 'Xử lý đơn hàng, vận đơn và các vấn đề ngoại lệ.' },
  { value: 'Admin', label: 'Admin · Toàn quyền', hint: 'Toàn quyền hệ thống, cài đặt và phân quyền tài khoản.' },
]

function Users() {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({ queryKey: ['users'], queryFn: () => api<U[]>('/api/admin/users') })
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('Listing')
  const [inviteResult, setInviteResult] = useState<{ email: string; username: string; inviteUrl: string } | null>(null)

  const [editUser, setEditUser] = useState<(Partial<U> & { password?: string }) | null>(null)
  const [confirmUser, setConfirmUser] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const previewUsername = inviteEmail.trim().includes('@')
    ? inviteEmail.trim().slice(0, inviteEmail.trim().indexOf('@')).toLowerCase()
    : inviteEmail.trim().toLowerCase()

  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] })

  const submitInvite = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (busy) return
    setBusy(true)
    setErr(null)
    try {
      const res = await api<{ id: number; username: string; inviteUrl: string }>('/api/admin/users', {
        method: 'POST',
        body: { email: inviteEmail.trim(), role: inviteRole, isActive: true },
      })
      toast('Đã gửi email mời tài khoản')
      await refresh()
      setInviteOpen(false)
      setInviteResult({ email: inviteEmail.trim().toLowerCase(), username: res.username, inviteUrl: res.inviteUrl })
      setInviteEmail('')
    } catch (error) {
      setErr(error)
    } finally {
      setBusy(false)
    }
  }

  const resendInvite = async (u: U) => {
    try {
      const res = await api<{ inviteUrl: string }>(`/api/admin/users/${u.id}/resend-invite`, { method: 'POST' })
      toast('Đã gửi lại lời mời')
      await refresh()
      setInviteResult({ email: u.email, username: u.name, inviteUrl: res.inviteUrl })
    } catch (error) {
      toast(errText(error), 'warn')
    }
  }

  const saveEditUser = async () => {
    if (!editUser || busy) return
    setBusy(true)
    setErr(null)
    try {
      await api(`/api/admin/users/${editUser.id}`, {
        method: 'PUT',
        body: {
          email: editUser.email,
          name: editUser.name,
          role: editUser.role,
          password: editUser.password || null,
          isActive: !!editUser.isActive,
        },
      })
      toast('Đã cập nhật tài khoản')
      await refresh()
      setEditUser(null)
    } catch (error) {
      setErr(error)
      throw error
    } finally {
      setBusy(false)
    }
  }

  const roleSelectOpts = (current?: string) => {
    const list = [...ASSIGNABLE_ROLES.map((r) => ({ value: r.value, label: r.label }))]
    if (current && !list.some((x) => x.value === current)) {
      list.push({ value: current, label: ROLE_VN[current] ?? current })
    }
    return list
  }

  return (
    <div className="ops-set-stack">
      <div className="ops-role-legend">
        {ASSIGNABLE_ROLES.map((r) => (
          <div key={r.value} className="ops-role-chip-card">
            <div className="row" style={{ gap: 8 }}>
              <span className={`tag ${r.value === 'Admin' ? 'ok' : r.value === 'Listing' ? 'info' : 'warn'}`}>{r.value}</span>
              <strong style={{ fontSize: 13.5 }}>{r.label}</strong>
            </div>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>{r.hint}</p>
          </div>
        ))}
      </div>

      <section className="panel" style={{ overflowX: 'auto' }}>
        <div className="hd">
          <div>
            <span className="sub-h">Tài khoản nhân sự</span>
            <span className="muted" style={{ fontSize: 12.5, marginLeft: 10 }}>Username được tạo tự động từ phần trước dấu @</span>
          </div>
          <button
            className="btn pri sm"
            onClick={() => {
              setErr(null)
              setInviteEmail('')
              setInviteRole('Listing')
              setInviteOpen(true)
            }}
          >
            + Mời bằng email
          </button>
        </div>

        {q.isPending ? <Loading /> : q.isError ? <ErrorState error={q.error} retry={() => q.refetch()} /> : q.data.length === 0 ? <Empty title="Chưa có tài khoản nhân sự" /> : (
          <ListTable listKey="users" style={{ minWidth: 700 }} aria-label="Tài khoản nhân sự">
            <thead>
              <tr>
                <th>Username</th>
                <th>Email</th>
                <th>Vai trò</th>
                <th>Trạng thái</th>
                <th>Ngày tạo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {q.data.map((u) => (
                <tr key={u.id}>
                  <td style={{ fontWeight: 600 }} className="mono">{u.name}</td>
                  <td>{u.email}</td>
                  <td>
                    <span className={`tag ${u.role === 'Admin' ? 'ok' : u.role === 'Listing' ? 'info' : u.role === 'Fulfill' ? 'warn' : 'ui'}`}>
                      {ROLE_VN[u.role] ?? u.role}
                    </span>
                  </td>
                  <td>
                    {!u.isActive ? (
                      <span className="status danger"><i />Đã khoá</span>
                    ) : u.pendingInvite ? (
                      <span className="status warn"><i />Chờ đặt mật khẩu</span>
                    ) : (
                      <span className="status ok"><i />Hoạt động</span>
                    )}
                  </td>
                  <td className="faint">{dateVN(u.createdAt)}</td>
                  <td className="num">
                    {u.pendingInvite && (
                      <button className="link" style={{ fontSize: 13, marginRight: 12 }} onClick={() => void resendInvite(u)}>
                        Gửi lại mời
                      </button>
                    )}
                    <button className="link muted" style={{ fontSize: 13 }} onClick={() => { setErr(null); setEditUser({ ...u, password: '' }) }}>
                      Phân quyền / Sửa
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </ListTable>
        )}
      </section>

      {inviteOpen && (
        <Modal
          title="Mời nhân sự mới qua email"
          onClose={() => setInviteOpen(false)}
          footer={(
            <>
              <button className="btn ghost" onClick={() => setInviteOpen(false)}>Huỷ</button>
              <button className="btn pri" type="submit" form="ops-invite-form" disabled={busy}>
                {busy ? 'Đang gửi…' : 'Gửi email mời'}
              </button>
            </>
          )}
        >
          <form id="ops-invite-form" onSubmit={submitInvite} className="grid gap-4">
            <Field label="Email nhân viên" hint="Hệ thống sẽ gửi liên kết để nhân viên tự đặt mật khẩu.">
              <input
                className={`inp${errCls(err, 'email')}`}
                type="email"
                placeholder="nhanvien@company.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                required
              />
              <FieldError error={err} name="email" />
            </Field>
            <div className="ops-invite-preview">
              <span className="muted" style={{ fontSize: 12.5 }}>Username tự động (trước @)</span>
              <strong className="mono">{previewUsername || '—'}</strong>
            </div>
            <Field label="Phân quyền">
              <Select value={inviteRole} onChange={setInviteRole} options={ASSIGNABLE_ROLES.map((r) => ({ value: r.value, label: r.label }))} />
            </Field>
            {err != null && (!(err instanceof ApiError) || Object.keys(err.errors).length === 0) && <div className="err-msg">{errText(err)}</div>}
          </form>
        </Modal>
      )}

      {inviteResult && (
        <Modal
          title="Đã tạo lời mời nhân sự"
          tone="ok"
          onClose={() => setInviteResult(null)}
          footer={(
            <>
              <button
                className="btn ghost"
                onClick={() => {
                  navigator.clipboard?.writeText(inviteResult.inviteUrl)
                  toast('Đã sao chép link mời')
                }}
              >
                Sao chép link
              </button>
              <button className="btn pri" onClick={() => setInviteResult(null)}>Đóng</button>
            </>
          )}
        >
          <div className="grid gap-3">
            <p>
              Email mời đã được ghi nhận gửi tới <strong>{inviteResult.email}</strong> (username: <strong className="mono">{inviteResult.username}</strong>).
            </p>
            <div>
              <div className="lbl" style={{ marginBottom: 4 }}>Liên kết kích hoạt & đặt mật khẩu</div>
              <input
                className="inp mono"
                readOnly
                value={inviteResult.inviteUrl}
                onFocus={(e) => e.currentTarget.select()}
              />
            </div>
          </div>
        </Modal>
      )}

      {editUser && !confirmUser && (
        <Modal
          title={`Phân quyền · ${editUser.email}`}
          onClose={() => setEditUser(null)}
          footer={(
            <>
              <button className="btn ghost" onClick={() => setEditUser(null)}>Huỷ</button>
              <button
                className="btn pri"
                disabled={busy}
                onClick={() => {
                  const original = q.data?.find((u) => u.id === editUser.id)
                  if (original && (original.isActive !== editUser.isActive || original.role !== editUser.role)) setConfirmUser(true)
                  else void saveEditUser().catch(() => {})
                }}
              >
                {busy ? 'Đang lưu…' : 'Lưu'}
              </button>
            </>
          )}
        >
          <div className="grid gap-3">
            <Field label="Username">
              <input className="inp mono" value={editUser.name ?? ''} onChange={(x) => setEditUser({ ...editUser, name: x.target.value })} />
            </Field>
            <Field label="Vai trò">
              <Select value={editUser.role ?? 'Listing'} onChange={(v) => setEditUser({ ...editUser, role: v })} options={roleSelectOpts(editUser.role)} />
            </Field>
            <Field label="Đặt lại mật khẩu mới (để trống = giữ nguyên)">
              <input
                className={`inp${errCls(err, 'password')}`}
                type="password"
                autoComplete="new-password"
                value={editUser.password ?? ''}
                onChange={(x) => setEditUser({ ...editUser, password: x.target.value })}
              />
              <FieldError error={err} name="password" />
            </Field>
            <Toggle on={!!editUser.isActive} onChange={(v) => setEditUser({ ...editUser, isActive: v })} label="Hoạt động" />
            {err != null && (!(err instanceof ApiError) || Object.keys(err.errors).length === 0) && <div className="err-msg">{errText(err)}</div>}
          </div>
        </Modal>
      )}

      {confirmUser && editUser && (
        <Confirm
          title="Thay đổi quyền truy cập?"
          confirmLabel="Lưu phân quyền"
          onClose={() => setConfirmUser(false)}
          body={`Thay đổi áp dụng ngay cho ${editUser.email}. ${editUser.isActive ? 'Vai trò mới quyết định các màn hình và thao tác được phép thực hiện.' : 'Tài khoản sẽ bị khoá và không thể đăng nhập.'}`}
          onConfirm={async () => {
            await saveEditUser()
            setConfirmUser(false)
          }}
        />
      )}
    </div>
  )
}
