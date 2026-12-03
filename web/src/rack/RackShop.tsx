import { useCallback, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, LayoutGroup, motion, useIsPresent, useReducedMotion } from 'motion/react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { colorOf, stockOf, type RackProduct } from './catalog'
import { Select } from '../components/Select'
import type { Rect } from './layout'
import { ProductInfo, ProductPhoto, RackCard } from './RackProduct'
import { usePieceLink, type PieceSource } from './rackLinks'
import { useRack } from './rackState'

const prices = [
  { id: 'under-400', label: 'Under $35', min: 0, max: 35 },
  { id: '400-600', label: '$35–$50', min: 35, max: 50 },
  { id: 'over-600', label: 'Over $50', min: 50.01, max: Infinity },
]
const photoId = (slug: string) => `shop-photo-${slug}`
const filterKeys = ['size', 'color', 'price', 'look']

export default function RackShop() {
  const { catalog, colors, selectColor } = useRack()
  const [params] = useSearchParams()
  const slug = params.get('piece')
  const pieceLink = usePieceLink()
  const location = useLocation()
  const navigate = useNavigate()
  const grid = useRef<HTMLElement>(null)
  const previous = useRef<{ slug: string; source?: PieceSource } | null>(null)
  const source: PieceSource | undefined = location.state?.pieceFrom
  const product = slug ? catalog.products.find((item) => item.slug === slug) : undefined
  const look = catalog.looks.find(({ id }) => id === params.get('look'))
  const sizes = [...new Set(catalog.products.flatMap((item) => item.sizes))]
  const swatches = [...new Map(catalog.products.flatMap((item) => item.colors.map((color) => [color.id, color] as const))).values()]
  const size = params.get('size') ?? ''
  const color = params.get('color') ?? ''
  const price = prices.find(({ id }) => id === params.get('price'))
  const results = catalog.products.filter((item) =>
    (!look || look.products.includes(item.slug)) && (!size || stockOf(item, size) > 0) &&
    (!color || item.colors.some(({ id }) => id === color)) && (!price || (item.price >= price.min && item.price <= price.max)))
  const activePhoto = product && colorOf(product, colors[product.slug] ?? color)

  const setFilters = (next: URLSearchParams) => navigate({
    pathname: '/', hash: location.hash, search: next.size ? `?${next}` : '',
  }, { replace: true, preventScrollReset: true })

  function filter(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setFilters(next)
  }

  function clearFilters() {
    const next = new URLSearchParams(params)
    filterKeys.forEach((key) => next.delete(key))
    setFilters(next)
  }

  const close = useCallback(() => {
    if (source) navigate(-1)
    else {
      const next = new URLSearchParams(location.search)
      next.delete('piece')
      navigate({ pathname: '/', hash: location.hash, search: next.size ? `?${next}` : '' }, { replace: true, preventScrollReset: true })
    }
  }, [source, navigate, location.search, location.hash])

  useEffect(() => {
    if (slug) {
      previous.current = { slug, source }
      return
    }
    if (!previous.current) return
    const product = CSS.escape(previous.current.slug)
    const from = previous.current.source
    previous.current = null
    const selector = from === 'rack' ? '.rk-preview-canvas:not([inert])' :
      from === 'stylist' ? '.rk-stylist-launcher' : `[data-rk-card="${product}"]`
    const frame = requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(selector) ??
        (from === 'rack' ? document.querySelector<HTMLElement>(`[data-rk-poster="${product}"]`) : null) ??
        grid.current?.querySelector('h2')
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [slug, source])

  useEffect(() => {
    if (!slug) return
    const storefront = document.querySelector<HTMLElement>('.storefront-root')
    const wasInert = storefront?.inert
    const overflow = document.body.style.overflow
    if (storefront) storefront.inert = true
    document.body.style.overflow = 'hidden'
    const on = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog:modal')) return
      close()
    }
    window.addEventListener('keydown', on)
    return () => {
      if (storefront) storefront.inert = !!wasInert
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', on)
    }
  }, [slug, close])

  return (
    <LayoutGroup id="rack-shop">
      <section id="drop-shop" ref={grid} className="rk-shop" aria-labelledby="drop-shop-title">
        <div className="rk-shop-head">
          <h2 id="drop-shop-title" tabIndex={-1}>{look?.name ?? 'Shop the drop'}</h2>
          {look && <button type="button" className="rk-text-button" onClick={() => filter('look', '')}>View all pieces</button>}
        </div>
        <div className="rk-filters">
          <div className="rk-filter-fields">
            <div className="rk-filter-field">
              <span>Size</span>
              <Select
                variant="store"
                aria-label="Size"
                value={size}
                onChange={(v) => filter('size', v)}
                options={[
                  { value: '', label: 'All sizes' },
                  ...sizes.map((option) => ({ value: option, label: option })),
                ]}
              />
            </div>
            <div className="rk-filter-field">
              <span>Color</span>
              <Select
                variant="store"
                aria-label="Color"
                value={color}
                onChange={(v) => filter('color', v)}
                options={[
                  { value: '', label: 'All colors' },
                  ...swatches.map((option) => ({ value: option.id, label: option.name })),
                ]}
              />
            </div>
            <div className="rk-filter-field">
              <span>Price</span>
              <Select
                variant="store"
                aria-label="Price"
                value={price?.id ?? ''}
                onChange={(v) => filter('price', v)}
                options={[
                  { value: '', label: 'All prices' },
                  ...prices.map((option) => ({ value: option.id, label: option.label })),
                ]}
              />
            </div>
          </div>
          <div className="rk-filter-meta">
            <span role="status">{results.length} {results.length === 1 ? 'piece' : 'pieces'}</span>
            <button type="button" className="rk-text-button" disabled={!filterKeys.some((key) => params.has(key))}
              onClick={clearFilters}>Clear filters</button>
          </div>
        </div>
        {results.length === 0 ? <p className="rk-shop-empty">No pieces match your filters.</p> :
          <ul className="rk-grid rk-shop-grid">
            {results.map((item) => {
              const variant = colorOf(item, color || colors[item.slug])
              return <li key={item.slug}>
                <RackCard product={item} color={variant} to={pieceLink(item.slug)} sharedId={photoId(item.slug)}
                  onOpen={() => selectColor(item.slug, variant.id)} />
              </li>
            })}
          </ul>}
      </section>

      {createPortal(<AnimatePresence>
        {product && activePhoto && <ShopDetail key={product.slug} product={product} color={activePhoto} close={close} origin={location.state?.rackOrigin}
          sharedId={source === 'shop' ? photoId(product.slug) : undefined} />}
        {slug && !product && <div key="missing" className="rk rk-shop-missing" role="dialog" aria-label="Piece not found">
          <h2>Piece not found</h2><button type="button" className="rk-text-button" autoFocus onClick={close}>Close</button>
        </div>}
      </AnimatePresence>, document.body)}
    </LayoutGroup>
  )
}

function ShopDetail({ product, color, close, sharedId, origin }: {
  product: RackProduct; color: ReturnType<typeof colorOf>; close: () => void; sharedId?: string; origin?: Rect
}) {
  const photo = useRef<HTMLImageElement>(null)
  const present = useIsPresent()
  const reduced = useReducedMotion()
  return (
    <div className="rk rk-shop-overlay" inert={!present}>
      <motion.div className="rk-shop-backdrop" aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={{ duration: reduced ? 0 : present ? 0.28 : 0.48 }} />
      <section className="rk-shop-detail" role="dialog" aria-label={product.name}>
        <div className="rk-shop-detail-body">
          <motion.div className="rk-shop-image-cell" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : 0.2 }}>
            <ProductPhoto product={product} color={color} photo={photo} sharedId={sharedId} origin={origin} />
          </motion.div>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : 0.2 }}>
            <ProductInfo product={product} color={color} photo={photo} onBack={close} />
          </motion.div>
        </div>
      </section>
    </div>
  )
}
