import { createContext, useContext } from 'react'
import { stockOf, type RackCatalog } from './catalog'

export interface RackLine {
  slug: string
  color: string
  size: string
  qty: number
}

export interface RackFlight {
  line: RackLine
  image?: HTMLImageElement | null
  origin?: HTMLElement | null
}

interface RackState {
  catalog: RackCatalog
  colors: Record<string, string>
  selectColor: (slug: string, color: string) => void
  cart: {
    items: RackLine[]
    add: (items: RackFlight[]) => Promise<boolean>
    setQty: (item: RackLine, qty: number) => void
    remove: (item: RackLine) => void
    count: number
    subtotal: number
  }
}

export const RackContext = createContext<RackState | null>(null)

export function useRack() {
  const state = useContext(RackContext)
  if (!state) throw new Error('RackProvider is required')
  return state
}

const CART_KEY = 'threadrop:rack:cart'
export const lineKey = ({ slug, color, size }: RackLine) => JSON.stringify([slug, color, size])

export function available(catalog: RackCatalog, line: RackLine) {
  const product = catalog.products.find(({ slug }) => slug === line.slug)
  return product?.colors.some(({ id }) => id === line.color) ? stockOf(product, line.size) : 0
}

export function changeQuantity(catalog: RackCatalog, lines: RackLine[], line: RackLine, quantity: number) {
  const key = lineKey(line)
  const otherColors = lines.reduce((total, item) => item.slug === line.slug && item.size === line.size && item.color !== line.color
    ? total + item.qty : total, 0)
  const qty = Math.min(Math.max(0, available(catalog, line) - otherColors), Math.max(0, Math.floor(quantity)))
  if (!qty) return lines.filter((item) => lineKey(item) !== key)
  const updated = { slug: line.slug, color: line.color, size: line.size, qty }
  return lines.some((item) => lineKey(item) === key)
    ? lines.map((item) => lineKey(item) === key ? updated : item)
    : [...lines, updated]
}

export function addLines(catalog: RackCatalog, lines: RackLine[], items: RackFlight[]) {
  return items.reduce((next, { line }) => {
    const qty = next.find((item) => lineKey(item) === lineKey(line))?.qty ?? 0
    return changeQuantity(catalog, next, line, qty + line.qty)
  }, lines)
}

export function readCart(catalog: RackCatalog) {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CART_KEY) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.reduce<RackLine[]>((lines, item: Partial<RackLine> | null) => {
      if (!item || typeof item.slug !== 'string' || typeof item.color !== 'string' ||
        typeof item.size !== 'string' || typeof item.qty !== 'number' || !Number.isSafeInteger(item.qty) || item.qty <= 0) return lines
      const line = { slug: item.slug, size: item.size, color: item.color, qty: item.qty }
      return changeQuantity(catalog, lines, line, line.qty)
    }, [])
  } catch {
    return []
  }
}

export function writeCart(lines: RackLine[]) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(lines))
    return true
  } catch {
    return false
  }
}
