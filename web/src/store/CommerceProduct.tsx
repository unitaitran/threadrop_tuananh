import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '../lib/api'
import NotFound from './NotFound'
import { useCart } from '../lib/cart'
import { sizeKey, usd, usd0 } from '../lib/format'
import type { ProductDetail, VariantInfo } from '../lib/types'
import { ErrorState, ProductImg } from '../components/ui'
import { useSettings } from './Layout'
import { productPageTitle } from '../lib/seoTitle'
import { Reveal } from './experience'
import ProductDetailsTabs from './ProductDetailsTabs'
import './Product.css'

const SizeGuideModal = lazy(() => import('./SizeGuideModal'))

const available = (v: VariantInfo) => v.printable

function flyToBag(sourceEl: HTMLElement | null, imageUrl?: string) {
  if (!sourceEl || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const bagEl = document.querySelector<HTMLElement>('.tr-bag-link')
  if (!bagEl) return
  const from = sourceEl.getBoundingClientRect()
  const to = bagEl.getBoundingClientRect()
  if (!from.width || !to.width) return

  const size = 64
  const startX = from.left + from.width / 2 - size / 2
  const startY = from.top + from.height / 2 - size / 2
  const dx = to.left + to.width / 2 - (startX + size / 2)
  const dy = to.top + to.height / 2 - (startY + size / 2)

  const ghost = document.createElement(imageUrl ? 'img' : 'div')
  if (ghost instanceof HTMLImageElement && imageUrl) {
    ghost.src = imageUrl
    ghost.alt = ''
  }
  ghost.className = 'store-fly-bag'
  ghost.style.left = `${startX}px`
  ghost.style.top = `${startY}px`
  document.body.appendChild(ghost)

  const anim = ghost.animate(
    [
      { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 0.96 },
      { transform: `translate3d(${dx * 0.55}px, ${Math.min(dy * 0.4, -40)}px, 0) scale(0.72)`, opacity: 0.9, offset: 0.45 },
      { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.22)`, opacity: 0.15 },
    ],
    { duration: 540, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' },
  )
  anim.onfinish = () => ghost.remove()
  anim.oncancel = () => ghost.remove()
}

export default function CommerceProduct({ productSlug, related }: { productSlug?: string; related?: ReactNode }) {
  const { slug: routeSlug } = useParams()
  const slug = productSlug ?? routeSlug
  const [searchParams] = useSearchParams()
  const variantId = Number(searchParams.get('variant'))
  const q = useQuery({ queryKey: ['product', slug], queryFn: () => api<ProductDetail>(`/api/products/${slug}`) })
  const missing = q.isError && q.error instanceof ApiError && q.error.status === 404
  const title = missing ? 'Page not found — Threadrop'
    : q.isPending || q.isError ? 'Design — Threadrop' : productPageTitle(q.data.name)
  useEffect(() => { document.title = title }, [title])
  useEffect(() => {
    if (!q.data) return
    api('/api/events', { body: { type: 'view_item', productSlug: slug } }).catch(() => {})
  }, [q.data, slug])

  if (q.isPending) return (
    <main className="wrap store-product" aria-busy="true" aria-label="Loading product">
      <div className="crumb">&nbsp;</div>
      <div className="store-product-layout">
        <div className="store-product-gallery"><div className="skel r45" /><div className="skel r45" /></div>
        <div><div className="skel h-12 w-3/4" /><div className="skel h-6 w-1/3 mt-4" /><div className="skel h-40 mt-8" /></div>
      </div>
    </main>
  )
  if (missing) return <NotFound />
  if (q.isError) return <main className="wrap store-product"><ErrorState error={q.error} retry={() => q.refetch()} title="We couldn’t load this product" /><Link className="link" to="/shop">Back to shop</Link></main>
  if (!['tee', 'hoodie', 'crew', 'longsleeve', 'long sleeve', 'sweatshirt'].includes(q.data.type.toLowerCase())) return <main className="wrap store-product"><p>This piece is no longer available.</p><Link to="/shop" className="link">Explore the collections</Link></main>
  return <Pdp key={`${q.data.slug}:${variantId}`} p={q.data} initialVariantId={variantId} related={related} />
}

function Pdp({ p, initialVariantId, related }: { p: ProductDetail; initialVariantId: number; related?: ReactNode }) {
  const { add } = useCart()
  const { data: settings } = useSettings()
  const initialVariant = p.variants.find((v) => v.id === initialVariantId)
  const dynOptions = (p.options ?? []).filter((g) => Array.isArray(g.values) && g.values.length > 0)
  const isDynamic = dynOptions.length > 0
  const imgOpt = dynOptions.find((g) => g.hasImages) ?? dynOptions.find((g) => /(màu|mau|color|colour)/i.test(g.name))

  const [dynSel, setDynSel] = useState<Record<string, string>>(() => {
    if (!isDynamic) return {}
    if (initialVariant?.optionValues) return { ...initialVariant.optionValues }
    const first = p.variants[0]
    if (!first?.optionValues) return {}
    const init: Record<string, string> = {}
    for (const g of dynOptions) {
      if (g === imgOpt || g.values.length === 1) {
        const val = first.optionValues[g.name]
        if (val) init[g.name] = val
      }
    }
    return init
  })

  const [blankId, setBlankId] = useState(initialVariant?.blankId ?? p.blanks[0]?.id)
  const blank = p.blanks.find((b) => b.id === blankId) ?? p.blanks[0]
  const variants = p.variants.filter((v) => v.blankId === blank?.id)
  const allAges = [...new Set(variants.map((v) => v.ageGroup))].sort()
  const [chosenAge, setAge] = useState<string | undefined>(() => initialVariant?.ageGroup ?? (allAges.length === 1 ? allAges[0] : undefined))
  const [chosenColor, setColor] = useState<string | undefined>(initialVariant?.color)
  const [size, setSize] = useState<string | undefined>(initialVariant?.size)
  const allColors = [...new Map(variants.map((v) => [v.color, { name: v.color, hex: v.colorHex }])).values()]
  const colorAvailable = (name: string) => variants.some((v) => v.color === name)
  const legacyColor = chosenColor && colorAvailable(chosenColor) ? chosenColor : allColors.find((c) => colorAvailable(c.name))?.name
  const ages = allAges.filter((a) => variants.some((v) => v.ageGroup === a && (!legacyColor || v.color === legacyColor)))
  const age = chosenAge && ages.includes(chosenAge) ? chosenAge : (ages.length === 1 ? ages[0] : undefined)
  const ageVariants = variants.filter((v) => (!age || v.ageGroup === age) && (!legacyColor || v.color === legacyColor))
  const colors = allColors
  const sizes = [...new Set(ageVariants.map((v) => v.size))].sort((a, b) => sizeKey(a) - sizeKey(b))
  const variantFor = (sz: string) => variants.find((v) => v.color === legacyColor && v.size === sz && (!age || v.ageGroup === age))
  const [guide, setGuide] = useState(false)
  useEffect(() => {
    const openGuide = () => setGuide(true)
    window.addEventListener('tr:open-size-guide', openGuide)
    return () => window.removeEventListener('tr:open-size-guide', openGuide)
  }, [])
  const [activeImgId, setActiveImgId] = useState<number | null>(null)
  const [loupe, setLoupe] = useState<{ x: number; y: number; bgW: number; bgH: number; bgX: number; bgY: number } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [needsSize, setNeedsSize] = useState(false)
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState(false)
  const addedTimer = useRef<number | undefined>(undefined)
  const sizesRef = useRef<HTMLDivElement>(null)
  useEffect(() => () => window.clearTimeout(addedTimer.current), [])

  const dynSelectedVariant = isDynamic && dynOptions.every((g) => Boolean(dynSel[g.name]))
    ? p.variants.find((v) => dynOptions.every((g) => v.optionValues?.[g.name] === dynSel[g.name]))
    : undefined

  const legacySelected = size && (allAges.length <= 1 || age) ? variantFor(size) : undefined
  // Display configured variants even before supplier setup; only eligible ones can enter the bag/chat.
  const displaySelected = isDynamic ? dynSelectedVariant : legacySelected
  const sel = displaySelected && available(displaySelected) ? displaySelected : undefined

  const color = isDynamic ? (imgOpt ? dynSel[imgOpt.name] : undefined) : legacyColor
  const displayVariants = isDynamic
    ? p.variants.filter((v) => Object.entries(dynSel).every(([k, val]) => !val || v.optionValues?.[k] === val))
    : ageVariants
  const canBuy = displaySelected ? available(displaySelected) : displayVariants.some(available)
  const displayPrices = displayVariants.map((v) => v.price)
  const price = displaySelected?.price ?? (displayPrices.length ? Math.min(...displayPrices) : undefined)
  const missingDynGroup = isDynamic ? dynOptions.find((g) => !dynSel[g.name]) : undefined

  const colorOrder = isDynamic
    ? (imgOpt?.values ?? [])
    : colors.map((c) => c.name)
  const allImages = [...p.images].sort((a, b) => {
    const ia = a.color ? colorOrder.indexOf(a.color) : -1
    const ib = b.color ? colorOrder.indexOf(b.color) : -1
    if (ia === ib) return 0
    if (ia === -1) return 1
    if (ib === -1) return -1
    return ia - ib
  })
  const colorImages = [
    ...allImages.filter((image) => color && image.color === color),
    ...allImages.filter((image) => !image.color),
  ]
  const activeImage = allImages.find((img) => img.id === activeImgId) ?? colorImages[0] ?? allImages[0]
  const activeIdx = activeImage ? allImages.findIndex((img) => img.id === activeImage.id) : -1
  const hex = isDynamic
    ? (imgOpt && color ? imgOpt.hexes?.[color] : undefined) ?? sel?.colorHex ?? '#0A0A0A'
    : (colors.find((c) => c.name === color)?.hex ?? '#0A0A0A')
  const kind = blank?.kind ?? p.type

  function dynValueAvailable(groupName: string, val: string, isColor = false) {
    if (isColor) return p.variants.some((v) => v.optionValues?.[groupName] === val)
    // Earlier options constrain later ones, not vice versa (Adult XS must not hide Youth).
    const earlier = dynOptions.slice(0, dynOptions.findIndex((g) => g.name === groupName))
    return p.variants.some((v) => v.optionValues?.[groupName] === val && earlier.every((g) => !dynSel[g.name] || v.optionValues?.[g.name] === dynSel[g.name]))
  }

  function pickDynOpt(groupName: string, val: string) {
    setDynSel((cur) => {
      // Allow toggling off non-color options (e.g. Style / Size) so hidden compatible options reappear
      if (groupName !== imgOpt?.name && cur[groupName] === val) {
        const next = { ...cur }
        delete next[groupName]
        return next
      }
      const next = { ...cur, [groupName]: val }
      const matchesAll = (cand: Record<string, string>) =>
        p.variants.some((v) => Object.entries(cand).every(([k, ov]) => !ov || v.optionValues?.[k] === ov))
      if (matchesAll(next)) return next
      // Keep any compatible selections when switching a primary option like Color
      const pruned: Record<string, string> = { [groupName]: val }
      for (const g of dynOptions) {
        if (g.name === groupName || !cur[g.name]) continue
        const attempt = { ...pruned, [g.name]: cur[g.name] }
        if (matchesAll(attempt)) pruned[g.name] = cur[g.name]
      }
      return pruned
    })
    setNeedsSize(false)
    setAdded(false)
    if (imgOpt && groupName === imgOpt.name) {
      const match = allImages.find((img) => img.color === val)
      if (match) setActiveImgId(match.id)
    }
  }

  const LOUPE_SIZE = 196
  const LOUPE_ZOOM = 1.2
  function handleStageMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!activeImage) return
    if ((e.target as HTMLElement).closest('button')) { setLoupe(null); return }
    const stage = stageRef.current
    const img = stage?.querySelector<HTMLImageElement>('img')
    if (!stage || !img || !img.naturalWidth || !img.naturalHeight) return
    const rect = stage.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    const stageRatio = rect.width / rect.height
    const natRatio = img.naturalWidth / img.naturalHeight
    const drawW = natRatio > stageRatio ? rect.width : rect.height * natRatio
    const drawH = natRatio > stageRatio ? rect.width / natRatio : rect.height
    const offX = (rect.width - drawW) / 2
    const offY = (rect.height - drawH) / 2
    const ix = x - offX
    const iy = y - offY
    if (ix < 0 || ix > drawW || iy < 0 || iy > drawH) { setLoupe(null); return }
    const bgW = drawW * LOUPE_ZOOM
    const bgH = drawH * LOUPE_ZOOM
    setLoupe({
      x,
      y,
      bgW,
      bgH,
      bgX: -(ix * LOUPE_ZOOM - LOUPE_SIZE / 2),
      bgY: -(iy * LOUPE_ZOOM - LOUPE_SIZE / 2),
    })
  }

  function selectColor(nextColor: string) {
    setColor(nextColor)
    resetSize()
    const match = allImages.find((img) => img.color === nextColor)
    if (match) setActiveImgId(match.id)
  }
  function selectImage(img: (typeof allImages)[number]) {
    setActiveImgId(img.id)
    setLoupe(null)
    if (isDynamic) {
      if (imgOpt && img.color && img.color !== color && imgOpt.values.includes(img.color) && dynValueAvailable(imgOpt.name, img.color, true)) {
        pickDynOpt(imgOpt.name, img.color)
      }
      return
    }
    if (img.color && img.color !== color && colorAvailable(img.color)) {
      setColor(img.color)
      resetSize()
    }
  }
  function stepImage(dir: number) {
    if (allImages.length < 2 || activeIdx < 0) return
    const next = allImages[(activeIdx + dir + allImages.length) % allImages.length]
    selectImage(next)
  }

  function resetSize() { setSize(undefined); setNeedsSize(false); setAdded(false) }
  async function addToBag() {
    if (adding || !canBuy) return
    if (!sel) {
      setNeedsSize(true)
      sizesRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
      sizesRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
      return
    }
    setAdding(true)
    const ok = await add(sel.id, 1, { sku: sel.sku, slug: p.slug, price: sel.price })
    setAdding(false)
    if (ok) {
      flyToBag(stageRef.current, activeImage?.url)
      setAdded(true)
      window.clearTimeout(addedTimer.current)
      addedTimer.current = window.setTimeout(() => setAdded(false), 2600)
    }
  }

  return (
    <main className="wrap store-product">
      <nav className="crumb" aria-label="Breadcrumb"><Link to="/shop">Shop</Link><span aria-hidden="true"> / </span><span>{p.name}</span></nav>
      <div className="store-product-layout">
        <Reveal className="store-product-gallery">
          <div ref={stageRef} className={`store-product-stage${loupe ? ' is-zooming' : ''}`} onMouseMove={handleStageMove} onMouseLeave={() => setLoupe(null)}>
            {activeImage ? (
              <>
                <ProductImg src={activeImage.url} alt={activeImage.alt || p.name} type={kind} color={hex} className="r11" fit="contain" />
                {loupe && (
                  <div
                    className="store-product-loupe"
                    aria-hidden="true"
                    style={{
                      width: LOUPE_SIZE,
                      height: LOUPE_SIZE,
                      left: loupe.x,
                      top: loupe.y,
                      backgroundImage: `url("${activeImage.url}")`,
                      backgroundSize: `${loupe.bgW}px ${loupe.bgH}px`,
                      backgroundPosition: `${loupe.bgX}px ${loupe.bgY}px`,
                    }}
                  />
                )}
                {allImages.length > 1 && (
                  <>
                    <button type="button" className="store-product-nav prev" aria-label="Previous image" onClick={() => stepImage(-1)}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
                    </button>
                    <button type="button" className="store-product-nav next" aria-label="Next image" onClick={() => stepImage(1)}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>
                    </button>
                  </>
                )}
              </>
            ) : (
              <div><ProductImg alt={`${p.name} — ${color ?? kind} preview`} type={kind} color={hex} className="r11" fit="contain" /><p className="store-product-caption">Product preview · Photography coming soon</p></div>
            )}
          </div>
          {allImages.length > 1 && (
            <div className="store-product-thumbs" role="list" aria-label="Product gallery thumbnails">
              {allImages.map((image, index) => (
                <button key={image.id} type="button" className={`store-product-thumb${activeImage?.id === image.id ? ' is-active' : ''}`}
                  aria-label={`View image ${index + 1}${image.color ? ` (${image.color})` : ''}`} aria-pressed={activeImage?.id === image.id}
                  onClick={() => selectImage(image)}>
                  <img src={image.url} alt={image.alt || `${p.name} — view ${index + 1}`} loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          )}
        </Reveal>

        <aside className="store-product-buy" aria-label="Product options">
          <div className="store-product-eyebrow">{p.collection}{p.isNew && <span>New drop</span>}</div>
          <h1 className="d2">{p.name}</h1>
          <div className="store-product-price">{price == null ? 'Currently unavailable' : usd(price)}</div>
          {p.reviewCount > 0 && <p className="store-product-reviews">{p.rating.toFixed(1)} / 5 · {p.reviewCount} reviews</p>}

          {isDynamic ? (
            <>
              {dynOptions.map((g, gi) => {
                const chosen = dynSel[g.name]
                const hasHexes = Boolean(g.hexes && Object.keys(g.hexes).length > 0)
                const isSizeGroup = /^(size|kích cỡ|kich co|cỡ|co)$/i.test(g.name.trim())
                const isLast = gi === dynOptions.length - 1
                return (
                  <fieldset key={g.name} className="store-product-option">
                    <legend><strong>{g.name}:</strong> <span>{chosen ?? ''}</span></legend>
                    {hasHexes ? (
                      <div className="store-product-colors" ref={isLast ? sizesRef : undefined}>
                        {g.values.filter((val) => dynValueAvailable(g.name, val, true)).map((val) => {
                          const swatchHex = g.hexes?.[val] ?? '#0A0A0A'
                          return (
                            <button
                              key={val}
                              type="button"
                              className={`sw${chosen === val ? ' on' : ''}`}
                              style={{ background: swatchHex }}
                              title={val}
                              aria-label={val}
                              aria-pressed={chosen === val}
                              onClick={() => pickDynOpt(g.name, val)}
                            />
                          )
                        })}
                      </div>
                    ) : isSizeGroup ? (
                      <div className="store-product-sizes" ref={isLast ? sizesRef : undefined} role="group" aria-label={g.name}>
                        {g.values.filter((val) => dynValueAvailable(g.name, val)).map((val) => (
                          <button
                            key={val}
                            type="button"
                            className={`opt${chosen === val ? ' on' : ''}`}
                            aria-pressed={chosen === val}
                            onClick={() => pickDynOpt(g.name, val)}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="store-product-style-opts" ref={isLast ? sizesRef : undefined} role="group" aria-label={g.name}>
                        {g.values.filter((val) => dynValueAvailable(g.name, val)).map((val) => (
                          <button
                            key={val}
                            type="button"
                            className={`style-opt${chosen === val ? ' on' : ''}`}
                            aria-pressed={chosen === val}
                            onClick={() => pickDynOpt(g.name, val)}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    )}
                  </fieldset>
                )
              })}
              {needsSize && <p id="store-product-size-hint" role="status">Choose {missingDynGroup?.name ?? 'options'} to add this item to your bag.</p>}
            </>
          ) : (
            <>
              {p.blanks.length > 1 && <fieldset className="store-product-option"><legend><strong>Style:</strong></legend><div className="store-product-styles">
                {p.blanks.map((b) => <button key={b.id} className={`blank-opt${b.id === blank?.id ? ' on' : ''}`} aria-pressed={b.id === blank?.id} onClick={() => { setBlankId(b.id); resetSize() }}>{b.kind}<span>{usd(b.priceFrom)}</span></button>)}
              </div></fieldset>}

              {colors.length > 0 && <fieldset className="store-product-option"><legend><strong>Color:</strong> <span>{color ?? 'Unavailable'}</span></legend><div className="store-product-colors">
                {colors.map((c) => <button key={c.name} className={`sw${c.name === color ? ' on' : ''}${colorAvailable(c.name) ? '' : ' x'}`} style={{ background: c.hex }} title={colorAvailable(c.name) ? c.name : `${c.name} — unavailable`} aria-label={`${c.name}${colorAvailable(c.name) ? '' : ' — unavailable'}`} aria-pressed={c.name === color} disabled={!colorAvailable(c.name)} onClick={() => selectColor(c.name)} />)}
              </div></fieldset>}

              {ages.length > 0 && (
                <fieldset className="store-product-option">
                  <legend><strong>Style:</strong> <span>{age ?? ''}</span></legend>
                  <div className="store-product-style-opts" role="group" aria-label="Style">
                    {ages.map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={`style-opt${a === age ? ' on' : ''}`}
                        aria-pressed={a === age}
                        onClick={() => { setAge(a === age ? undefined : a); resetSize() }}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              <fieldset className="store-product-option">
                <legend><strong>Size:</strong> <span>{sel?.size ?? size ?? ''}</span></legend>
                <div ref={sizesRef} className="store-product-sizes" role="group" aria-label="Size" aria-describedby={needsSize ? 'store-product-size-hint' : undefined}>
                  {sizes.map((sz) => (
                    <button key={sz} className={`opt${size === sz ? ' on' : ''}`} aria-pressed={size === sz} onClick={() => { setSize(sz === size ? undefined : sz); setNeedsSize(false); setAdded(false) }}>{sz}</button>
                  ))}
                </div>
                {needsSize && <p id="store-product-size-hint" role="status">Choose {allAges.length > 1 && !age ? 'style and size' : 'a size'} to add this item to your bag.</p>}
              </fieldset>
            </>
          )}

          <button
            className={`btn pri store-product-cta${added ? ' is-added' : ''}`}
            disabled={!canBuy || adding}
            onClick={() => void addToBag()}
          >
            {!canBuy
              ? 'Currently unavailable'
              : adding
                ? 'Adding to bag…'
                : added
                  ? '✓ Added to bag'
                  : sel
                    ? `Add to bag · ${usd(sel.price)}`
                    : isDynamic
                      ? `Choose ${missingDynGroup?.name ?? 'options'}`
                      : 'Choose size'}
          </button>
          {added && (
            <div className="store-product-added-bar" role="status">
              <span>Added to your bag.</span>
              <Link to="/bag" className="link">View bag →</Link>
            </div>
          )}
          <div className="store-product-guide-row">
            <button type="button" className="link" onClick={() => setGuide(true)}>Size guide</button>
          </div>
          {!canBuy && <p className="store-product-unavailable" role="status">This style is currently unavailable. Try another style or <Link to="/shop" className="link">explore the shop</Link>.</p>}

          <ProductDetailsTabs
            tabs={[
              {
                id: 'description',
                label: 'Description',
                content: <p>{p.description || 'More details coming soon.'}</p>,
              },
              {
                id: 'story',
                label: 'Collection story',
                content: <p>{p.story || p.description}</p>,
              },
              {
                id: 'materials',
                label: 'Materials & care',
                content: (
                  <>
                    <p>{blank?.material ? blank.material : 'Material details coming soon.'}{blank?.weight && blank.weight !== '—' ? ` · ${blank.weight}` : ''}</p>
                    {blank?.fitNote && <p className="store-product-detail-note">{blank.fitNote}</p>}
                  </>
                ),
              },
              {
                id: 'fit',
                label: 'Size & fit',
                content: (
                  <>
                    <p>{blank?.fitNote || 'Check the measurements to find your fit.'}</p>
                    <button type="button" className="link store-product-detail-note" onClick={() => setGuide(true)}>Open size guide</button>
                  </>
                ),
              },
              {
                id: 'shipping',
                label: 'Shipping & returns',
                content: (
                  <>
                    <p>Standard and express shipping available. Free standard shipping over {usd0(settings?.freeShippingThreshold ?? 75)}.</p>
                    <p className="store-product-detail-note">Change size, color or address free within {Math.round((settings?.editWindowMinutes ?? 120) / 60)} hours from <Link className="link" to="/track">Track order</Link>. For return requests, <button type="button" className="link" onClick={() => window.dispatchEvent(new Event('tr:chat'))}>contact us</button>.</p>
                  </>
                ),
              },
            ]}
          />
        </aside>
      </div>

      {related}
      {guide && (
        <Suspense fallback={null}>
          <SizeGuideModal
            productName={p.name}
            productType={kind}
            selectedSize={sel?.size ?? (isDynamic ? (dynSel.Size ?? dynSel['Kích cỡ']) : undefined)}
            selectedAge={isDynamic ? (dynSel.Style ?? dynSel['Độ tuổi'] ?? age) : age}
            onClose={() => setGuide(false)}
          />
        </Suspense>
      )}
    </main>
  )
}
