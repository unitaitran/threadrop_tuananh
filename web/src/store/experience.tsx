import { useEffect, useRef, type ReactNode } from 'react'
import './storefront.css'

export function RouteLoading() {
  return (
    <div className="store-route-loading" role="status" aria-label="Loading page">
      <div className="store-route-skel-bar" />
      <div className="store-route-skel-grid">
        <div className="skel r45" />
        <div className="skel r45" />
        <div className="skel r45" />
        <div className="skel r45" />
      </div>
    </div>
  )
}

export function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (reduced.matches || !('IntersectionObserver' in window)) return
    node.classList.add('store-reveal-pending')
    const show = () => node.classList.remove('store-reveal-pending')
    // Reveal is decorative: delayed observer delivery must not hide content indefinitely.
    const fallback = window.setTimeout(show, 800)
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { show(); observer.disconnect(); window.clearTimeout(fallback) }
    }, { threshold: 0, rootMargin: '0px 0px -24px 0px' })
    observer.observe(node)
    const reveal = () => { if (reduced.matches) show() }
    reduced.addEventListener('change', reveal)
    return () => { show(); window.clearTimeout(fallback); observer.disconnect(); reduced.removeEventListener('change', reveal) }
  }, [])
  return <div ref={ref} className={`store-reveal-item ${className}`} style={{ transitionDelay: `${delay}ms` }}>{children}</div>
}

/** Native details keeps keyboard/AT semantics and a visible no-JS fallback. */
export function Accordion({ title, children, group }: { title: string; children: ReactNode; group?: string }) {
  return <details className="store-accordion" name={group}><summary>{title}</summary><div>{children}</div></details>
}
