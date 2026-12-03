import { useEffect, useState } from 'react'

const R2_ORIGIN = (import.meta.env.VITE_R2_PUBLIC_BASE_URL || 'https://pub-d942661f61d5453db47c9eac8ae33117.r2.dev').replace(/\/+$/, '')
const R2_PUBLIC_BASE = import.meta.env.DEV ? '/r2' : R2_ORIGIN
const r2AssetUrl = (key: string) => `${R2_PUBLIC_BASE}/${key.replace(/^\/+/, '')}`
const proxifyR2 = (url: string) => (import.meta.env.DEV && url.startsWith(R2_ORIGIN) ? `/r2${url.slice(R2_ORIGIN.length)}` : url)

export interface RackColor {
  id: string
  name: string
  hex: string
  /** Ảnh tách nền .webp trên Cloudflare R2 cho giá treo 3D */
  front: string
  /** Ảnh mockup nền xám từ DB (/api/catalog) cho thẻ sản phẩm */
  card?: string
  back: string | null
  w: number
  h: number
}

export type GarmentKind = 'tee' | 'hoodie' | 'longsleeve'
export type RackStyle = 'dark' | 'cute' | 'grunge' | 'y2k' | 'anime'

export interface RackProduct {
  slug: string
  name: string
  type: string
  price: number
  currency: 'VND'
  description: string
  sizes: string[]
  stock: Record<string, number>
  kind: GarmentKind
  gu: RackStyle
  /** Màu treo trên giá */
  rackColor: string
  colors: RackColor[]
  /** .glb cho chế độ xem 360° (Phần 5); null → ẩn nút */
  model: string | null
}

export interface RackLook {
  id: string
  name: string
  gu: RackStyle
  products: [string, string]
}

export interface RackCatalog {
  drop: { id: string; name: string; subtitle: string }
  products: RackProduct[]
  looks: RackLook[]
}

interface LiveCatalogProduct {
  slug: string
  name: string
  type: string
  aesthetic?: string
  description?: string
  priceFrom: number
  sizes?: string[]
  image: string
  imagesByColor?: Record<string, string>
  colors?: { name: string; hex: string }[]
}

const RACK_SLUGS = [
  'rootbound-lantern',
  'rainroot-shelter',
  'cloud-in-a-cup',
  'moonnap-balloon',
  'dandelion-feedback',
  'fenceline-seeds',
  'bubble-orbit-receiver',
  'satellite-soda-float',
  'waystation-light-courier',
  'wind-map-companion',
]

const BACK_PRINT_BLACK = new Set(['rainroot-shelter', 'fenceline-seeds'])

function slugifyColor(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function toKind(type: string): GarmentKind {
  const t = type.toLowerCase()
  if (t.includes('hoodie')) return 'hoodie'
  if (t.includes('long')) return 'longsleeve'
  return 'tee'
}

function toStyle(aesthetic?: string): RackStyle {
  const a = (aesthetic ?? '').toLowerCase()
  if (a.includes('cute')) return 'cute'
  if (a.includes('grunge')) return 'grunge'
  if (a.includes('y2k')) return 'y2k'
  if (a.includes('anime')) return 'anime'
  return 'dark'
}

function r2CutoutUrl(slug: string, colorId: string, fallback: string): string {
  if (!RACK_SLUGS.includes(slug)) return fallback
  if (colorId === 'black') {
    const file = BACK_PRINT_BLACK.has(slug) ? 'black-back.webp' : 'black-front.webp'
    return r2AssetUrl(`rack/${slug}/${file}`)
  }
  if (colorId === 'white') {
    return r2AssetUrl(`rack/${slug}/white-front.webp`)
  }
  return fallback
}

function buildFromDbCatalog(liveProducts: LiveCatalogProduct[]): RackCatalog {
  const bySlug = new Map(liveProducts.map((p) => [p.slug, p]))
  const ordered = RACK_SLUGS.map((s) => bySlug.get(s)).filter((p): p is LiveCatalogProduct => !!p)
  const list = ordered.length > 0 ? ordered : liveProducts.slice(0, 10)

  const products: RackProduct[] = list.map((live, index) => {
    const rawColors = live.colors && live.colors.length > 0 ? live.colors : [{ name: 'Black', hex: '#161616' }]
    const colors: RackColor[] = rawColors.map((lc) => {
      const id = slugifyColor(lc.name)
      const studioUrl = live.imagesByColor?.[lc.name] ?? live.image
      return {
        id,
        name: lc.name,
        hex: lc.hex || (id === 'white' ? '#f4f4f2' : '#161616'),
        front: r2CutoutUrl(live.slug, id, proxifyR2(studioUrl)),
        card: studioUrl,
        back: null,
        w: 1024,
        h: 1024,
      }
    })
    const preferred = index % 2 === 0 ? 'black' : 'white'
    const alt = colors.find((c) => c.id === preferred)
    const sizes = live.sizes && live.sizes.length > 0 ? live.sizes : ['S', 'M', 'L', 'XL']
    const stock: Record<string, number> = {}
    for (const s of sizes) stock[s] = 10
    return {
      slug: live.slug,
      name: live.name,
      type: live.type === 'Tee' ? 'Graphic tee' : live.type,
      price: live.priceFrom,
      currency: 'VND',
      description: live.description ?? '',
      sizes,
      stock,
      kind: toKind(live.type),
      gu: toStyle(live.aesthetic),
      rackColor: alt?.id ?? colors[0].id,
      colors,
      model: null,
    }
  })

  return {
    drop: { id: 'drop-01', name: 'Drop 01', subtitle: 'Limited run' },
    products,
    looks: [],
  }
}

let cache: Promise<RackCatalog> | null = null
export function loadCatalog() {
  cache ??= fetch('/api/catalog')
    .then((r) => {
      if (!r.ok) throw new Error(`catalog ${r.status}`)
      return r.json() as Promise<{ products?: LiveCatalogProduct[] }>
    })
    .then((data) => buildFromDbCatalog(data.products ?? []))
  cache.catch(() => { cache = null })
  return cache
}

export function useRackCatalog() {
  const [state, setState] = useState<{ data?: RackCatalog; error?: Error }>({})
  useEffect(() => {
    let live = true
    loadCatalog().then((data) => live && setState({ data }), (error: Error) => live && setState({ error }))
    return () => { live = false }
  }, [])
  return state
}

export const colorOf = (p: RackProduct, id?: string) => p.colors.find((c) => c.id === id) ?? p.colors.find((c) => c.id === p.rackColor) ?? p.colors[0]
export const stockOf = (p: RackProduct, size: string) => p.sizes.includes(size) ? (p.stock[size] ?? 0) : 0

export function productsForLook(look: RackLook, products: RackProduct[]) {
  return look.products.flatMap((slug) => {
    const product = products.find((item) => item.slug === slug)
    return product ? [product] : []
  })
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export const formatVnd = (n: number) => usd.format(n)
