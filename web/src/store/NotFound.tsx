import { useEffect } from 'react'
import { Link } from 'react-router-dom'

export default function NotFound() {
  useEffect(() => {
    const existing = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    const robots = existing ?? document.createElement('meta')
    const previous = robots.getAttribute('content')
    robots.name = 'robots'
    robots.content = 'noindex, follow'
    if (!existing) document.head.append(robots)
    return () => {
      if (robots.content !== 'noindex, follow') return
      if (!existing) robots.remove()
      else if (previous === null) robots.removeAttribute('content')
      else robots.setAttribute('content', previous)
    }
  }, [])
  return (
    <main id="store-main" className="trk" style={{ maxWidth: 680 }}>
      <p className="tr-kicker shop-kicker"><span className="tr-live-dot" aria-hidden="true" /> 404</p>
      <h1 className="d2" style={{ marginTop: 12 }}>Nothing printed here.</h1>
      <p className="muted" style={{ marginTop: 16, fontSize: 17 }}>That page doesn’t exist or moved.</p>
      <div className="row" style={{ marginTop: 28, gap: 12 }}>
        <Link className="btn pri" to="/shop">Shop</Link>
        <Link className="btn ghost" to="/track">Track order</Link>
      </div>
    </main>
  )
}
