import { useEffect } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { isStaff, useAuth } from '../lib/auth'
import { num } from '../lib/format'
import { ROLE_VN, canAccessOpsPath, homeForRole, useMeta } from './common'
import { OpsRouteBoundary, OpsRouteLoading } from './RouteBoundary'
import { OpsNotifications } from './notifications'
import { Badge, Button } from './ui'
import './shell.css'

export default function OpsLayout() {
  const { user, loading, logout } = useAuth()
  const loc = useLocation()
  useEffect(() => { document.title = 'Threadrop Ops' }, [loc.pathname])
  if (loading) return <div className="app ops-app"><div /><main className="main" aria-label="Nội dung vận hành"><OpsRouteLoading /></main></div>
  if (!isStaff(user)) return <Navigate to={`/threadropadmin?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  if (loc.pathname === '/ops' || loc.pathname === '/ops/' || !canAccessOpsPath(user!.role, loc.pathname)) {
    return <Navigate to={homeForRole(user!.role)} replace />
  }
  return <OpsNotifications><Shell name={user!.name} role={user!.role} logout={logout} /></OpsNotifications>
}

const OPS_PRELOADERS: Record<string, () => Promise<unknown>> = {
  '/ops/orders': () => import('./Orders'),
  '/ops/shipments': () => import('./Shipments'),
  '/ops/exceptions': () => import('./Exceptions'),
  '/ops/products': () => import('./Products'),
  '/ops/suppliers': () => import('./Suppliers'),
  '/ops/storefront': () => import('./Storefront'),
  '/ops/reports': () => import('./Reports'),
  '/ops/settings': () => import('./Settings'),
}

function preloadRoute(path: string) {
  void OPS_PRELOADERS[path]?.().catch(() => {})
}

function Shell({ name, role, logout }: { name: string; role: string; logout: () => void }) {
  const location = useLocation()
  const meta = useMeta()
  const m = meta.data

  useEffect(() => {
    const timer = window.setTimeout(() => {
      Object.keys(OPS_PRELOADERS).forEach((path) => {
        if (canAccessOpsPath(role, path)) preloadRoute(path)
      })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [role])
  const groups: { label: string; items: { to: string; label: string; icon: IconName; badge?: React.ReactNode; key: string }[] }[] = [
    { label: 'Vận hành', items: [
      { to: '/ops/orders', label: 'Đơn hàng', icon: 'orders', key: 'orders', badge: m && <Badge plain className="ops-nav-count" title="Tổng số đơn hàng">{num(m.orders)}</Badge> },
      { to: '/ops/shipments', label: 'Vận đơn', icon: 'truck', key: 'shipments' },
      { to: '/ops/exceptions', label: 'Vấn đề mở', icon: 'alert', key: 'exceptions', badge: m && <Badge plain className="ops-nav-count" tone={m.exceptions > 0 ? 'danger' : 'ok'} title="Số vấn đề đang mở">{m.exceptions}</Badge> },
    ] },
    { label: 'Danh mục', items: [
      { to: '/ops/products', label: 'Sản phẩm', icon: 'box', key: 'products' },
      { to: '/ops/suppliers', label: 'Xưởng', icon: 'factory', key: 'suppliers' },
    ] },
    { label: 'Cửa hàng', items: [
      { to: '/ops/storefront', label: 'Giao diện cửa hàng', icon: 'store', key: 'storefront' },
      { to: '/ops/reports', label: 'Báo cáo', icon: 'chart', key: 'reports' },
      { to: '/ops/settings', label: 'Cài đặt', icon: 'settings', key: 'settings' },
    ] },
  ]
  return (
    <div className="app ops-app">
      <aside className="side" aria-label="Điều hướng vận hành">
        <div className="brand">
          <img src="/threadrop_logo.png" alt="Threadrop" className="brand-mark" />
          <span className="brand-copy">threadrop <span className="brand-pill">ops</span></span>
        </div>
        <nav className="side-nav">
          {groups
            .map((g) => ({ ...g, items: g.items.filter((item) => canAccessOpsPath(role, item.to)) }))
            .filter((g) => g.items.length > 0)
            .map((group, index) => <div className="nav-group" key={group.label} role="group" aria-labelledby={`ops-nav-${index}`}>
            <div className="nav-group-label" id={`ops-nav-${index}`}>{group.label}</div>
            {group.items.map((item) => <NavLink key={item.key} to={item.to} aria-label={item.label} title={item.label} onMouseEnter={() => preloadRoute(item.to)} onFocus={() => preloadRoute(item.to)} className={({ isActive }) => (isActive ? 'on' : '')}><Icon name={item.icon} /><span className="nav-label">{item.label}</span>{item.badge}</NavLink>)}
          </div>)}
        </nav>
        <div className="who">
          <div className="who-head">
            <div className="who-avatar">
              {name.trim().slice(0, 1).toUpperCase()}
              <span className="who-dot" aria-hidden="true" />
            </div>
            <div className="who-copy">
              <div className="who-name">{name}</div>
              <span className="who-role">{ROLE_VN[role] ?? role}</span>
            </div>
          </div>
          <div className="who-actions">
            <Link to="/" className="who-btn">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
              <span>Cửa hàng</span>
            </Link>
            <Button variant="ghost" size="sm" onClick={logout}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
              <span>Đăng xuất</span>
            </Button>
          </div>
        </div>
      </aside>
      <main className="main" aria-label="Nội dung vận hành">
        <OpsRouteBoundary key={location.pathname}><div className="page-appear"><Outlet /></div></OpsRouteBoundary>
      </main>
    </div>
  )
}

type IconName = 'orders' | 'truck' | 'alert' | 'inbox' | 'box' | 'factory' | 'store' | 'chart' | 'settings'
function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    orders: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 7h8M8 11h8M8 15h5" /></>,
    truck: <><path d="M1 3h15v13H1zM16 8h4l3 3v5h-7V8Z" /><circle cx="5.5" cy="18.5" r="2.5" /><circle cx="18.5" cy="18.5" r="2.5" /></>,
    alert: <><path d="m12 3 9 17H3L12 3Z" /><path d="M12 9v4M12 16h.01" /></>,
    inbox: <><path d="M4 5h16v14H4z" /><path d="M4 14h4l1.5 2h5L16 14h4" /></>,
    box: <><path d="m4 7 8-4 8 4-8 4-8-4Z" /><path d="M4 7v10l8 4 8-4V7M12 11v10" /></>,
    factory: <><path d="M3 21V9l6 3V8l6 4V6l6 3v12H3Z" /><path d="M7 17h.01M11 17h.01M15 17h.01M19 17h.01" /></>,
    store: <><path d="M4 10v10h16V10M3 10l2-6h14l2 6" /><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M9 20v-5h6v5" /></>,
    chart: <><path d="M4 19V5M4 19h16" /><path d="m7 15 3-4 3 2 5-6" /></>,
    settings: <><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" /><path d="m19.4 15 .1.1a2 2 0 1 1-2.8 2.8l-.1-.1a2 2 0 0 0-3.4 1.4v.3a2 2 0 1 1-4 0v-.2A2 2 0 0 0 5.8 18l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a2 2 0 0 0-1.4-3.4h-.2a2 2 0 1 1 0-4h.2A2 2 0 0 0 3 4.4l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a2 2 0 0 0 3.4-1.4V0a2 2 0 1 1 4 0v.2A2 2 0 0 0 16.6 3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a2 2 0 0 0 1.4 3.4h.2a2 2 0 1 1 0 4h-.2a2 2 0 0 0-1.4 3.4Z" transform="translate(1 1) scale(.88)" /></>,
  }
  return <svg className="nav-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}
