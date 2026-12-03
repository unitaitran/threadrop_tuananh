import './rack.css'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { colorOf, formatVnd, type RackCatalog } from './catalog'
import { addLines, available, changeQuantity, lineKey, RackContext, readCart, useRack, writeCart, type RackFlight, type RackLine } from './rackState'
import { cubicBezier, EASE_COPY } from './layout'
import { RackCutout } from './RackCutout'

const easeFlight = cubicBezier(...EASE_COPY)

function fly(host: HTMLElement, image: HTMLImageElement, target: HTMLElement, origin?: HTMLElement | null) {
  const photo = image.getBoundingClientRect()
  const visible = photo.top >= 0 && photo.bottom <= window.innerHeight && photo.width > 0
  const source = visible ? photo : origin?.getBoundingClientRect()
  if (!source || !image.naturalWidth) return Promise.resolve()

  const clone = image.cloneNode() as HTMLImageElement
  clone.removeAttribute('class')
  clone.removeAttribute('style')
  clone.removeAttribute('id')
  clone.className = 'rk-flight'
  clone.setAttribute('aria-hidden', 'true')
  clone.alt = ''
  const aspect = image.naturalWidth / image.naturalHeight
  const w = visible ? photo.width : Math.min(90, source.width)
  const h = visible ? photo.height : w / aspect
  const x0 = source.left + source.width / 2
  const y0 = source.top + source.height / 2
  Object.assign(clone.style, { width: `${w}px`, height: `${h}px`, left: `${x0 - w / 2}px`, top: `${y0 - h / 2}px` })
  host.append(clone)

  return new Promise<void>((resolve) => {
    const start = performance.now()
    const frame = (now: number) => {
      const elapsed = Math.min(1, (now - start) / 750)
      const t = easeFlight(elapsed)
      const u = 1 - t
      const end = target.getBoundingClientRect()
      const dx = end.left + end.width / 2 - x0
      const dy = end.top + end.height / 2 - y0
      const endScale = Math.min(0.25, 15 / Math.max(w, h))
      const startTop = y0 - h / 2
      const endTop = y0 + dy - h * endScale / 2
      const maxRise = Math.max(0, (startTop + endTop) / 2 - 4)
      const rise = Math.min(175, 48 + Math.abs(dx) * 0.25, maxRise)
      const x = t * dx
      const y = t * dy - 2 * t * u * rise
      const scale = u + t * endScale
      clone.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`
      clone.style.opacity = String(Math.min(1, u * 9))
      if (elapsed < 1 && host.isConnected) requestAnimationFrame(frame)
      else { clone.remove(); resolve() }
    }
    requestAnimationFrame(frame)
  })
}

export default function RackProvider({ catalog, children }: { catalog: RackCatalog; children: ReactNode }) {
  const [colors, setColors] = useState<Record<string, string>>({})
  const [lines, setLines] = useState(() => readCart(catalog))
  const [storageError, setStorageError] = useState(false)
  const cart = useRef(lines)
  const pending = useRef(new Set<RackFlight[]>())
  const host = useRef<HTMLDivElement>(null)
  const bagIcon = useRef<HTMLSpanElement>(null)
  const drawer = useRef<HTMLDialogElement>(null)

  function persist(next: RackLine[]) {
    setStorageError(!writeCart(addLines(catalog, next, [...pending.current].flat())))
  }

  function update(next: RackLine[]) {
    cart.current = next
    setLines(next)
    persist(next)
  }

  useEffect(() => {
    const remaining = pending.current
    return () => remaining.clear()
  }, [])

  async function add(items: RackFlight[]) {
    if (!items.length) return false
    const reserved = [...pending.current].flat().map(({ line }) => line)
    for (const { line } of items) {
      const used = [...cart.current, ...reserved].filter((item) => item.slug === line.slug && item.size === line.size)
        .reduce((total, item) => total + item.qty, 0)
      if (used + line.qty > available(catalog, line)) return false
      reserved.push(line)
    }
    pending.current.add(items)
    persist(cart.current)
    const root = host.current
    const icon = bagIcon.current
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (root && icon && animate) {
      await Promise.all(items.map(({ image, origin }) => image && fly(root, image, icon, origin)))
    }
    if (pending.current.delete(items)) {
      update(addLines(catalog, cart.current, items))
      if (animate) icon?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14)', offset: 0.42 }, { transform: 'scale(1)' }], { duration: 280, easing: 'ease-out' })
    }
    return true
  }

  function setQty(line: RackLine, qty: number) {
    const reserved = [...pending.current].flat().filter(({ line: item }) => item.slug === line.slug && item.size === line.size)
      .reduce((total, { line: item }) => total + item.qty, 0)
    update(changeQuantity(catalog, cart.current, line, Math.min(qty, Math.max(0, available(catalog, line) - reserved))))
  }

  const count = lines.reduce((total, line) => total + line.qty, 0)
  const subtotal = lines.reduce((total, line) => total + line.qty * (catalog.products.find((p) => p.slug === line.slug)?.price ?? 0), 0)
  return (
    <RackContext.Provider value={{
      catalog, colors, selectColor: (slug, color) => setColors((current) => ({ ...current, [slug]: color })),
      cart: { items: lines, add, setQty, remove: (line) => setQty(line, 0), count, subtotal },
    }}>
      <div className="rk rk-collection">{children}</div>
      {createPortal(<div className="rk rk-tools-host" ref={host}>
        <span className="rk-sr" role="status">Collection bag has {count} items</span>
        <CartDrawer drawer={drawer} storageError={storageError} />
      </div>, document.body)}
    </RackContext.Provider>
  )
}

function CartDrawer({ drawer, storageError }: { drawer: RefObject<HTMLDialogElement | null>; storageError: boolean }) {
  const { catalog, cart: { items, setQty, remove, subtotal, count } } = useRack()
  return (
    <dialog ref={drawer} className="rk-cart" aria-labelledby="rk-cart-title"
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
      <div className="rk-cart-inner">
        <div className="rk-panel-heading">
          <h2 id="rk-cart-title">Drop bag <span>({count})</span></h2>
          <button type="button" className="rk-close" aria-label="Close bag" onClick={() => drawer.current?.close()}>×</button>
        </div>
        <div className="rk-cart-lines">
          {!items.length && <p>Your bag is empty.</p>}
          {items.map((line) => {
            const product = catalog.products.find((p) => p.slug === line.slug)
            if (!product) return null
            const color = colorOf(product, line.color)
            const siblings = items.filter((item) => item.slug === line.slug && item.size === line.size && item.color !== line.color)
              .reduce((total, item) => total + item.qty, 0)
            return <article key={lineKey(line)} className="rk-cart-line">
              <RackCutout color={color} alt="" />
              <div>
                <h3>{product.name}</h3>
                <p>{color.name} · {line.size} · {formatVnd(product.price)}</p>
                <div className="rk-quantity">
                  <button type="button" aria-label={`Decrease quantity for ${product.name}`} disabled={line.qty <= 1} onClick={() => setQty(line, line.qty - 1)}>−</button>
                  <span>{line.qty}</span>
                  <button type="button" aria-label={`Increase quantity for ${product.name}`} disabled={line.qty + siblings >= available(catalog, line)} onClick={() => setQty(line, line.qty + 1)}>+</button>
                  <button type="button" className="rk-text-button" aria-label={`Remove ${product.name}`} onClick={() => remove(line)}>Remove</button>
                </div>
              </div>
            </article>
          })}
        </div>
        <footer className="rk-cart-footer">
          <p><span>Subtotal</span><strong>{formatVnd(subtotal)}</strong></p>
          <button type="button" className="rk-cta" disabled aria-describedby="rk-checkout-note">Checkout</button>
          <p id="rk-checkout-note" className="rk-note">Checkout is not connected for preview drops yet.</p>
          {storageError && <p className="rk-note" role="status">Browser storage is unavailable.</p>}
        </footer>
      </div>
    </dialog>
  )
}
