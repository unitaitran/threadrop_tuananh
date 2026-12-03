import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Link, type To } from 'react-router-dom'
import { colorOf, formatVnd, stockOf, type RackColor, type RackProduct } from './catalog'
import { EASE_COPY, type Rect } from './layout'
import { useRack } from './rackState'

const imageRatio = ({ w, h }: RackColor) => ({ '--rk-image-ratio': w / h, aspectRatio: `${w} / ${h}` }) as CSSProperties
const sharedTransition = { duration: 0.52, ease: EASE_COPY }

export function RackCard({ product, color, to, sharedId, onOpen }: {
  product: RackProduct; color: RackColor; to: To; sharedId?: string; onOpen?: () => void
}) {
  return (
    <Link to={to} className="rk-card" data-rk-card={product.slug} preventScrollReset state={{ pieceFrom: 'shop' }}
      onClick={(event) => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onOpen?.() }}>
      <span className="rk-card-media">
        <span className="rk-card-badge">{product.type}</span>
        <span className="rk-card-photo">
          <CardImage product={product} color={color} sharedId={sharedId} />
        </span>
        <span className="rk-card-discover rk-card-sizes" aria-hidden="true">
          {product.sizes.map((sz) => (
            <span key={sz} className="rk-card-size-pill">{sz}</span>
          ))}
        </span>
      </span>
      <span className="rk-card-row">
        <span className="rk-card-name">{product.name}</span>
        <span className="rk-card-price">{formatVnd(product.price)}</span>
      </span>
      <span className="rk-card-sub">
        <span className="rk-card-dots" aria-hidden="true">
          {product.colors.map((c) => (
            <span key={c.id} className={`rk-card-dot${c.id === color.id ? ' is-current' : ''}`} style={{ background: c.hex }} />
          ))}
        </span>
        <span>{product.colors.length} {product.colors.length === 1 ? 'color' : 'colors'}</span>
      </span>
    </Link>
  )
}

function CardImage({ product, color, sharedId }: { product: RackProduct; color: RackColor; sharedId?: string }) {
  const [frontState, setFront] = useState<Record<string, 'ready' | 'error'>>({})
  const [loadedBack, setLoadedBack] = useState<string>()
  const primarySrc = color.card ?? color.front
  const front = frontState[primarySrc]
  const altColor = product.colors.find((c) => c.id !== color.id)
  const altSrc = color.back ?? altColor?.card ?? altColor?.front
  const backReady = !!altSrc && loadedBack === altSrc
  const reduced = useReducedMotion()
  return (
    <span className={`rk-card-images${backReady ? ' has-back' : ''}`}>
      {front === 'error' ? <span className="rk-photo-missing">Image unavailable</span> :
        <motion.img layoutId={reduced ? undefined : sharedId} transition={{ layout: sharedTransition }}
          className={front === 'ready' ? 'is-ready' : ''} src={primarySrc} alt={product.name} width={color.w} height={color.h}
          loading="lazy" decoding="async"
          onLoad={() => setFront((state) => ({ ...state, [primarySrc]: 'ready' }))}
          onError={() => setFront((state) => ({ ...state, [primarySrc]: 'error' }))} />}
      {altSrc && <img className="rk-card-back" src={altSrc} alt="" width={color.w} height={color.h}
        loading="lazy" decoding="async" onLoad={() => setLoadedBack(altSrc)} onError={() => setLoadedBack(undefined)} />}
    </span>
  )
}

export function ProductPhoto({ product, color, photo, sharedId, origin }: {
  product: RackProduct
  color: RackColor
  photo: RefObject<HTMLImageElement | null>
  sharedId?: string
  origin?: Rect
}) {
  const reduced = useReducedMotion()
  const frame = useRef<HTMLDivElement>(null)
  const [loaded, setLoaded] = useState<Record<string, 'ready' | 'error'>>({})
  const [visible, setVisible] = useState(color.id)
  const [previous, setPrevious] = useState<string>()
  useLayoutEffect(() => {
    const el = frame.current
    if (!el || !origin || reduced) return
    const target = el.getBoundingClientRect()
    if (!target.width || !target.height || origin.w <= 0 || origin.h <= 0) return
    const x = origin.x + origin.w / 2 - target.left - target.width / 2
    const y = origin.y + origin.h / 2 - target.top - target.height / 2
    const animation = el.animate([
      { transform: `translate(${x}px, ${y}px) scale(${origin.w / target.width}, ${origin.h / target.height})` },
      { transform: 'none' },
    ], { duration: 560, easing: 'cubic-bezier(.22, 1, .36, 1)' })
    return () => animation.cancel()
  }, [origin, reduced])
  useEffect(() => {
    let live = true
    for (const variant of product.colors) {
      const image = new Image()
      image.src = variant.front
      const done = (result: 'ready' | 'error') => {
        if (live) setLoaded((current) => ({ ...current, [variant.id]: result }))
      }
      image.decode().then(() => done('ready'), () => done('error'))
    }
    return () => { live = false }
  }, [product])
  if (color.id !== visible && loaded[color.id]) {
    setPrevious(loaded[visible] === 'ready' ? visible : undefined)
    setVisible(color.id)
  }
  const selected = colorOf(product, visible)
  const old = previous && !reduced ? colorOf(product, previous) : null
  return (
    <div className="rk-photo rk-product-photo" ref={frame} style={imageRatio(selected)}>
      {loaded[visible] === 'error' ? <span className="rk-photo-missing">Image unavailable</span> :
        <motion.img ref={photo} src={selected.front} draggable={false} width={selected.w} height={selected.h}
          alt={`${product.name}, ${selected.name.toLowerCase()}`} style={{ opacity: loaded[visible] || sharedId ? 1 : 0 }}
          layoutId={reduced ? undefined : sharedId} transition={{ layout: sharedTransition }} />}
      {old && <img key={`${old.id}-${visible}`} className="rk-crossfade" src={old.front} alt="" aria-hidden="true" draggable={false}
        width={old.w} height={old.h} onAnimationEnd={() => setPrevious(undefined)} />}
    </div>
  )
}

export function ProductInfo({ product, color, photo, onBack }: {
  product: RackProduct
  color: RackColor
  photo: RefObject<HTMLImageElement | null>
  onBack: () => void
}) {
  const { selectColor, cart: { add } } = useRack()
  const reduce = useReducedMotion()
  const group = useId()
  const [size, setSize] = useState<string>()
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  return (
    <div className="rk-info">
      <button type="button" className="rk-back" onClick={onBack} autoFocus>← Back</button>
      <p className="rk-type">{product.type}</p>
      <h2 className="rk-name">{product.name}</h2>
      <p className="rk-price">{formatVnd(product.price)}</p>
      <p className="rk-desc">{product.description}</p>
      <fieldset className="rk-field" disabled={pending}>
        <legend className="rk-field-label">Color · {color.name}</legend>
        <div className="rk-swatches">
          {product.colors.map((variant) => <label key={variant.id} className="rk-option" title={variant.name}>
            <input className="rk-sr" type="radio" name={`${group}-color`} checked={color.id === variant.id}
              onChange={() => { selectColor(product.slug, variant.id); setStatus('') }} aria-label={variant.name} />
            <span className="rk-swatch" style={{ '--sw': variant.hex } as CSSProperties} />
          </label>)}
        </div>
      </fieldset>
      <fieldset className="rk-field" disabled={pending}>
        <legend className="rk-field-label">Size</legend>
        <div className="rk-sizes">
          {product.sizes.map((option) => {
            const soldOut = stockOf(product, option) === 0
            return <motion.label key={option} className="rk-option" data-sold-out={soldOut || undefined}
              whileTap={reduce || soldOut ? undefined : { scale: 0.97 }}>
              <input className="rk-sr" type="radio" name={`${group}-size`} checked={size === option} disabled={soldOut}
                aria-label={soldOut ? `${option} (sold out)` : option} onChange={() => { setSize(option); setStatus('') }} />
              <span className="rk-size">{option}</span>
            </motion.label>
          })}
        </div>
      </fieldset>
      <div>
        <button type="button" className="rk-cta" aria-disabled={pending} onClick={async (e) => {
          if (pending) return
          if (!size) { setStatus('Please select a size first.'); return }
          setPending(true)
          setStatus('')
          const image = photo.current?.getAttribute('src') === color.front ? photo.current : null
          const ok = await add([{ line: { slug: product.slug, color: color.id, size, qty: 1 }, image, origin: e.currentTarget }])
          setStatus(ok ? 'Added to bag.' : 'Maximum available stock for this size is already in your bag.')
          setPending(false)
        }}>Add to bag</button>
        <p className="rk-note rk-product-status" role="status">{status}</p>
      </div>
    </div>
  )
}
