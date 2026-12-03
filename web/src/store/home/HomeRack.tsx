import './homeRack.css'
import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { RackCatalog } from '../../rack/catalog'
import RackPreview from '../../rack/RackPreview'

export default function HomeRack({
  catalog,
  unavailable,
  colors,
  footer,
}: {
  catalog?: RackCatalog
  unavailable: boolean
  colors?: Record<string, string>
  onScrollDown?: () => void
  footer?: ReactNode
}) {
  const [params] = useSearchParams()
  return <section id="drop-rack" className="tr-home-rack" aria-labelledby="home-rack-title">
    <div className="tr-home-rack-heading">
      <div>
        {catalog && <p className="tr-home-rack-drop">{catalog.drop.name}</p>}
        <h1 id="home-rack-title">The clothing rack</h1>
      </div>
    </div>
    <div className="tr-home-rack-stage" aria-busy={!catalog && !unavailable}>
      {catalog ? <RackPreview products={catalog.products} colors={colors} active={!params.has('piece')} /> : <div className="tr-home-rack-state" role="status">
        {unavailable ? 'The rack is temporarily unavailable.' : 'Loading the rack…'}
      </div>}
    </div>
    {footer}
  </section>
}
