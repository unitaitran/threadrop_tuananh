import { useId, useState, type ReactNode } from 'react'

export interface ProductDetailTab {
  id: string
  label: string
  content: ReactNode
}

/**
 * Horizontal tab panel for product details (Description, Collection story, Materials, Size & fit, Shipping).
 */
export default function ProductDetailsTabs({ tabs }: { tabs: ProductDetailTab[] }) {
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? '')
  const baseId = useId()
  if (tabs.length === 0) return null
  const current = tabs.find((t) => t.id === activeId) ?? tabs[0]

  return (
    <div className="store-product-details">
      <div className="store-product-tablist" role="tablist" aria-label="Product details">
        {tabs.map((tab) => {
          const selected = tab.id === current.id
          return (
            <button
              key={tab.id}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              className={`store-product-tab${selected ? ' is-active' : ''}`}
              onClick={() => setActiveId(tab.id)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      <div
        id={`${baseId}-panel-${current.id}`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${current.id}`}
        className="store-product-tabpanel"
      >
        {current.content}
      </div>
    </div>
  )
}
