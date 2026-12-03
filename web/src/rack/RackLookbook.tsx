import './lookbook.css'
import '../store/home/banner.css'
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { Link, useSearchParams } from 'react-router-dom'
import { colorOf, formatVnd, productsForLook, type RackLook } from './catalog'
import { EASE_SLIDE } from './layout'
import { RackCutout } from './RackCutout'
import { useMedia } from './rackSceneMode'
import { useRack } from './rackState'
import { Arrow } from '../store/home/HomeChrome'
import { useHomeBanners, type HomeBanner } from '../store/home/useStoreContent'

const fullPage = 'polygon(0 0, 100% 0, 100% 100%, 0 100%)'
const forwardPage = 'polygon(100% 0, 100% 0, 100% 100%, 100% 100%)'
const backPage = 'polygon(0 0, 0 0, 0 100%, 0 100%)'

type SlideItem =
  | { kind: 'banner'; id: string; label: string; banner: HomeBanner }
  | { kind: 'look'; id: string; label: string; look: RackLook }

export default function RackLookbook() {
  const bannersQuery = useHomeBanners()
  const [params] = useSearchParams()
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  const [direction, setDirection] = useState(1)
  const [activeIndex, setActiveIndex] = useState(0)
  const touch = useRef<{ x: number; y: number } | null>(null)

  const bannerSlides: SlideItem[] = (bannersQuery.data?.banners ?? [])
    .filter((b) => b.title || b.text || b.imageUrl || b.mobileImageUrl || b.ctaText)
    .map((b, i) => ({ kind: 'banner', id: `banner-${b.id}`, label: b.tag || b.title || `Banner ${i + 1}`, banner: b }))
  const slides: SlideItem[] = bannerSlides
  const slideCount = slides.length

  useEffect(() => {
    if (slideCount <= 1) return
    const timer = window.setInterval(() => {
      setDirection(1)
      setActiveIndex((cur) => (cur + 1) % slideCount)
    }, 3000)
    return () => window.clearInterval(timer)
  }, [slideCount])

  if (slideCount === 0) return null
  const index = activeIndex % slideCount
  const current = slides[index]
  if (!current) return null

  function show(next: number) {
    if (next < 0 || next >= slideCount || next === index) return
    setDirection(next > index ? 1 : -1)
    setActiveIndex(next)
  }

  const shop = new URLSearchParams(params)
  for (const key of ['piece', 'size', 'color', 'price']) shop.delete(key)
  if (current.kind === 'look') shop.set('look', current.look.id)

  return <section id="drop-looks" className="rk-lookbook" aria-label="Featured banners" onKeyDown={(event) => {
    const keys = { ArrowLeft: (index - 1 + slideCount) % slideCount, ArrowRight: (index + 1) % slideCount, Home: 0, End: slideCount - 1 }
    const next = keys[event.key as keyof typeof keys]
    if (typeof next !== 'number') return
    event.preventDefault()
    show(next)
  }}>
    <div className="rk-lookbook-wrap">
      <div className="rk-look-stage" onTouchStart={(event) => {
        const finger = event.touches[0]
        touch.current = event.touches.length === 1 && finger ? { x: finger.clientX, y: finger.clientY } : null
      }} onTouchCancel={() => { touch.current = null }} onTouchEnd={(event) => {
        const start = touch.current
        touch.current = null
        const finger = event.changedTouches[0]
        if (!start || !finger) return
        const dx = start.x - finger.clientX
        const dy = start.y - finger.clientY
        if (Math.abs(dx) > Math.max(44, Math.abs(dy))) show(index + Math.sign(dx))
      }}>
        <AnimatePresence initial={false}>
          {current.kind === 'banner' ? (
            <BannerSlide key={current.id} banner={current.banner} direction={direction} reduced={reduced} />
          ) : (
            <LookOutfit key={current.id} look={current.look} direction={direction} reduced={reduced} to={`/?${shop}#drop-shop`} />
          )}
        </AnimatePresence>
      </div>
      <nav className="rk-look-index" aria-label="Lookbook looks">
        {slides.map((item, i) => <button type="button" key={item.id} aria-current={i === index ? 'true' : undefined}
          onClick={() => show(i)}>{item.label}</button>)}
      </nav>
    </div>
  </section>
}

function BannerSlide({ banner, direction, reduced }: { banner: HomeBanner; direction: number; reduced: boolean }) {
  const present = useIsPresent()
  const enterX = direction >= 0 ? '-100%' : '100%'
  const exitX = direction >= 0 ? '100%' : '-100%'
  return (
    <motion.article className="rk-deck-page rk-banner-slide"
      aria-hidden={!present || undefined} inert={!present} style={{ zIndex: present ? 2 : 1 }}
      initial={reduced ? { opacity: 0 } : { x: enterX }}
      animate={reduced ? { opacity: 1 } : { x: '0%' }}
      exit={reduced ? { opacity: 0 } : { x: exitX }}
      transition={reduced ? { duration: .14 } : { duration: .65, ease: EASE_SLIDE }}>
      {(banner.imageUrl || banner.mobileImageUrl) && (
        <picture className="rk-banner-media">
          {banner.mobileImageUrl && <source media="(max-width: 600px)" srcSet={banner.mobileImageUrl} />}
          <img className="tr-hero-photo" src={banner.imageUrl || banner.mobileImageUrl || undefined} alt={banner.title || banner.kicker || 'Store highlight'} loading="lazy" decoding="async" />
        </picture>
      )}
      <div className="tr-hero-shade" />
      <div className="rk-banner-copy">
        {banner.tag && <p className="tr-kicker">{banner.tag}</p>}
        {banner.title && <h3>{banner.title}</h3>}
        {banner.text && <p className="tr-hero-note">{banner.text}</p>}
        {banner.kicker && <p className="tr-kicker rk-banner-kicker">{banner.kicker}</p>}
        {banner.ctaText && banner.ctaLink && (
          <Link className="tr-button" to={banner.ctaLink}>{banner.ctaText} <Arrow /></Link>
        )}
      </div>
    </motion.article>
  )
}

function LookOutfit({ look, direction, reduced, to }: { look: RackLook; direction: number; reduced: boolean; to: string }) {
  const { catalog, colors } = useRack()
  const present = useIsPresent()
  const products = productsForLook(look, catalog.products)
  const total = products.reduce((sum, product) => sum + product.price, 0)
  return <motion.article className={`rk-deck-page rk-look-${look.gu}`} data-look={look.id}
    aria-hidden={!present || undefined} inert={!present} style={{ zIndex: present ? 2 : 1 }}
    initial={reduced ? { opacity: 0 } : { clipPath: direction > 0 ? forwardPage : backPage }}
    animate={reduced ? { opacity: 1 } : { clipPath: fullPage }}
    exit={{ opacity: 0, transition: reduced ? { duration: .14 } : { delay: .6, duration: 0 } }}
    transition={reduced ? { duration: .14 } : { duration: .6, ease: EASE_SLIDE }}>
    <div className="rk-look-pair">
      {products.map((product) => <RackCutout key={product.slug} color={colorOf(product, colors[product.slug])} alt={product.name} />)}
    </div>
    <div className="rk-look-outfit-copy">
      <h3>{look.name}</h3>
      <ul>{products.map((product) => <li key={product.slug}>{product.name}</li>)}</ul>
      <p>{formatVnd(total)}</p>
      <Link className="rk-look-link" to={to} state={{ jumpToSection: true }}>Shop this look <span aria-hidden="true">↓</span></Link>
    </div>
  </motion.article>
}
