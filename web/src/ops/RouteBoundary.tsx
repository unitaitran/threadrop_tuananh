import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react'

const OpsLayout = lazy(() => import('./Layout'))
const OpsLogin = lazy(() => import('./Login'))

class RouteErrorBoundary extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false }

  static getDerivedStateFromError() {
    return { error: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Ops route failed to render', error, info.componentStack)
  }

  render() {
    if (this.state.error) return <RouteFailure />
    return this.props.children
  }
}

function RouteFailure() {
  return <div className="page ops-load-page" role="alert">
    <h1 className="ptitle">Không thể mở trang</h1>
    <p className="muted">Đã xảy ra lỗi khi tải nội dung. Tải lại để thử lại.</p>
    <button className="btn ghost sm" onClick={() => window.location.reload()}>Tải lại trang</button>
  </div>
}

export function OpsRouteBoundary({ children }: { children: ReactNode }) {
  return <RouteErrorBoundary><Suspense fallback={<OpsRouteLoading />}>{children}</Suspense></RouteErrorBoundary>
}

export function OpsLayoutRoute() {
  return <RouteErrorBoundary><Suspense fallback={<OpsShellLoading />}><OpsLayout /></Suspense></RouteErrorBoundary>
}

export function OpsLoginRoute() {
  return <RouteErrorBoundary><Suspense fallback={<OpsRouteLoading />}><OpsLogin /></Suspense></RouteErrorBoundary>
}

function OpsShellLoading() {
  return <div className="app ops-app ops-load-shell" aria-label="Đang tải khu vực vận hành" aria-busy="true">
    <aside className="side"><div className="brand"><img src="/threadrop_logo.png" alt="Threadrop" className="brand-mark" /><span className="brand-copy">threadrop ops</span></div>
      <div className="side-nav">{Array.from({ length: 7 }, (_, index) => <div className="ops-load-nav" key={index}><span className="skel" /><span className="skel" /></div>)}</div>
    </aside>
    <main className="main"><OpsRouteLoading /></main>
  </div>
}

export function OpsRouteLoading() {
  return <div className="page ops-load-page" aria-label="Đang tải trang" aria-busy="true">
    <div className="ops-load-heading"><span className="skel" /><span className="skel" /></div>
    <div className="ops-load-toolbar"><span className="skel" /><span className="skel" /><span className="skel" /></div>
    <div className="ops-load-table">
      <div className="ops-load-table-head"><span className="skel" /><span className="skel" /><span className="skel" /></div>
      {Array.from({ length: 7 }, (_, index) => <div className="ops-load-row" key={index}><span className="skel" /><span className="skel" /><span className="skel" /><span className="skel" /></div>)}
    </div>
  </div>
}
