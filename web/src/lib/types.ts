export type Role = 'Customer' | 'Admin' | 'Listing' | 'Fulfill' | 'Ops' | 'Support'
export interface User { id: number; email: string; name: string; role: Role }

export interface PublicSettings {
  shopName: string; logoUrl?: string | null; contactEmail: string; contactPhone: string; address: string; instagram: string; tikTok: string
  announcementText: string; heroTag: string; heroKicker: string; heroTitle: string; heroText: string; heroImageUrl?: string | null; heroCta: string
  editorialImageUrl?: string | null; editorialLabel: string; editorialTitle: string; freeShippingThreshold: number; editWindowMinutes: number; chatEnabled: boolean
  stripePublishableKey?: string
  statusLabels: Record<string, string>
}

export interface ProductCard {
  id: number; slug: string; name: string; type: string; collection: string; aesthetic?: string | null; tags?: string[]; isNew: boolean; priceFrom: number; subtitle: string
  colors: { name: string; hex: string }[]; image?: string | null; image2?: string | null; mockColor: string
  quickAdd: { id: number; size: string; available: boolean }[]
}

export interface SizeChart { columns?: string[]; rows?: { size: string; ageGroup: string; values: string[] }[] }
export interface BlankInfo { id: number; code: string; name: string; kind: string; weight: string; material: string; fitNote: string; sizeChart: SizeChart; priceFrom: number }
export interface ProductOptionGroup { name: string; values: string[]; hasImages?: boolean; hexes?: Record<string, string> }
export interface VariantInfo { id: number; blankId: number; supplierId?: number | null; color: string; colorHex: string; size: string; ageGroup: string; optionValues?: Record<string, string>; sku: string; price: number; printable: boolean; unavailableReason?: string | null }
export interface ProductDetail {
  id: number; slug: string; name: string; type: string; collection: string; description: string; story: string; aesthetic: string | null; tags: string[]; isNew: boolean
  rating: number; reviewCount: number; options?: ProductOptionGroup[]; images: { id: number; url: string; color?: string | null; alt: string }[]; blanks: BlankInfo[]; variants: VariantInfo[]
}

export interface QuoteLine {
  variantId: number; slug: string; productName: string; blank: string; blankKind: string; color: string; colorHex: string; size: string; ageGroup: string
  sku: string; unitPrice: number; qty: number; lineTotal: number; image?: string | null; available: boolean; problem?: string | null; optionValues?: Record<string, string> | null
}
export interface Quote {
  lines: QuoteLine[]; subtotal: number; discount: number; discountCode?: string | null; discountError?: string | null; shippingMethod: string; shipping: number
  taxRate: number; tax: number; total: number; shippingOptions: { method: string; fee: number; arrives: string }[]; arrives: string
}

export type OrderStatus = 'Paid' | 'NeedReview' | 'Exception' | 'Pending' | 'SentToSupplier' | 'Shipped' | 'Delivered' | 'Cancelled' | 'Refunded'
export const ORDER_STATUSES: OrderStatus[] = ['Paid', 'NeedReview', 'Exception', 'Pending', 'SentToSupplier', 'Shipped', 'Delivered', 'Cancelled', 'Refunded']
export const EXCEPTION_CODES = ['BLANK_OUT_OF_STOCK', 'SIZE_NOT_SUPPORTED', 'COLOR_MISMATCH', 'SKU_UNMAPPED', 'ADDRESS_INVALID', 'ARTWORK_ISSUE', 'CUSTOMER_REQUEST', 'SUPPLIER_REJECTED'] as const

export interface ChangeCard { orderCode: string; lineId: number; field: string; label: string; from: string; to: string; priceDelta: number; product: string }
export interface ConsentCard {
  orderCode: string
  consentToken: string
  title: string
  changes: { field: string; label: string; from: string; to: string }[]
  priceDelta: number
  expiresAt: string
  status: string
}
export interface VerifyPromptCard {
  mode: string
  orderCode?: string | null
  prefillEmail?: string | null
  hasEmail: boolean
}
export interface ChatChoiceOption {
  label: string
  value: string
  badge?: string | null
  description?: string | null
}
export interface ExceptionCardItem {
  category: string
  severity: 'action' | 'review' | 'resolved' | string
  badge: string
  title: string
  summary: string
  itemLabel?: string | null
  availableSizes?: string[] | null
  needsAddressForm?: boolean
}
export interface ExceptionCareCard {
  orderCode: string
  orderStatus: string
  editableLeft?: string | null
  canRequestCancel: boolean
  items: ExceptionCardItem[]
}
export interface SupportFormLineOption {
  lineId: number
  label: string
  productName: string
  color: string
  size: string
  ageGroup: string
  qty: number
  productType: string
  image?: string | null
  availableSizes: string[]
}
export interface SupportFormCard {
  kind: 'size_exchange' | 'address_update' | string
  title: string
  subtitle?: string | null
  orderCode?: string | null
  email?: string | null
  productName?: string | null
  color?: string | null
  ageGroup?: string | null
  currentSize?: string | null
  targetSize?: string | null
  deliveredDate?: string | null
  address1?: string | null
  city?: string | null
  state?: string | null
  zip?: string | null
  orderLines?: SupportFormLineOption[] | null
  isVi?: boolean
  orderStatus?: string | null
  editable?: boolean
}
export interface DiscoveryCard { slug: string; name: string; type: string; image?: string | null; priceFrom: number; reason: string; variantId?: number | null; color?: string | null; size?: string | null; ageGroup?: string | null }
export interface ChatMsg {
  id: number
  sender: 'Customer' | 'Bot' | 'Staff' | 'System'
  senderName?: string | null
  body: string
  confidence?: number | null
  intent?: string | null
  createdAt: string
  card?: ChangeCard | null
  consentCard?: ConsentCard | null
  verifyPrompt?: VerifyPromptCard | null
  exceptionCard?: ExceptionCareCard | null
  supportForm?: SupportFormCard | null
  choices?: ChatChoiceOption[] | null
  products?: DiscoveryCard[] | null
  quickReplies?: string[] | null
}
export interface ChatView { token: string; status: 'Bot' | 'NeedsHuman' | 'Closed'; orderVerified: boolean; customerEmail?: string | null; orderCode?: string | null; emailNotifications?: boolean; messages: ChatMsg[]; sales?: { draftId: string | null; quote: Quote | null } | null }

export interface Change { field: string; label: string; lineId?: number | null; from: string; to: string; value?: string | null }
