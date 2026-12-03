import './rackPreview.css'
import './rack.css'
import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { colorOf, type RackProduct } from './catalog'
import type { Rect } from './layout'
import { RackCutout } from './RackCutout'
import { RackScene, SceneBoundary } from './RackSceneBoundary'
import { initialMode, useDocumentVisible, useMedia, type Mode } from './rackSceneMode'
import { usePieceLink } from './rackLinks'

const emptyColors: Record<string, string> = {}
const instruction = 'Clothing rack. Use the left and right arrow keys to select a piece, then Enter to open it.'
const posterPositions = [0, 1, 3, 7, 9]

interface PreviewProps {
  products: RackProduct[]
  colors?: Record<string, string>
  active?: boolean
}

export default function RackPreview(props: PreviewProps) {
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  return <PreviewStage key={String(reduced)} {...props} />
}

function PreviewStage({ products, colors = emptyColors, active = true }: PreviewProps) {
  const navigate = useNavigate()
  const pieceLink = usePieceLink()
  const [mode, setMode] = useState<Mode>(() => initialMode(true))
  const [viewport, setViewport] = useState({ entered: true, visible: true })
  const [loaded, setLoaded] = useState(false)
  const [posterFocused, setPosterFocused] = useState(false)
  const [rackFocused, setRackFocused] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLDivElement>(null)
  const touch = useMedia('(hover: none)')
  const compact = useMedia('(max-width: 700px)')
  const documentVisible = useDocumentVisible()
  const select = (index: number, rackOrigin?: Rect) => navigate(pieceLink(products[index].slug), { state: { pieceFrom: 'rack', rackOrigin } })
  const onReady = useCallback(() => setLoaded(true), [])
  const onSlow = useCallback(() => setMode({ kind: '2d', reason: 'slow' }), [])
  const onError = useCallback(() => setMode({ kind: '2d', reason: 'error' }), [])

  useEffect(() => {
    const element = wrapper.current
    if (!element) return
    const headerSpace = compact ? 74 : 130
    const observer = new IntersectionObserver(([entry]) => {
      const visible = entry.isIntersecting
      setViewport((previous) => ({ visible, entered: previous.entered || visible }))
    }, { rootMargin: `-${headerSpace}px 0px 0px 0px` })
    observer.observe(element)
    return () => observer.disconnect()
  }, [compact])

  const hasCanvas = products.length > 0 && mode.kind === '3d' && viewport.entered
  const rendering = hasCanvas && active && viewport.visible && documentVisible
  const live = hasCanvas && loaded && !posterFocused
  const selection = open == null ? undefined : products[open]
  const poster = products.length > 9 ? posterPositions.map((index) => products[index]) : products.slice(0, 5)

  return <div className="rk-preview" ref={wrapper} data-view={live ? '3d' : '2d'} data-rendering={rendering}>
    <ul className="rk-preview-poster" inert={live} aria-hidden={live || undefined}
      onFocus={() => setPosterFocused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPosterFocused(false) }}>
      {poster.map((product) => <li key={product.slug}><Link to={pieceLink(product.slug)}
        data-rk-poster={product.slug} state={{ pieceFrom: 'rack' }}>
        <RackCutout color={colorOf(product, colors[product.slug])} alt={product.name} eager />
      </Link></li>)}
    </ul>
    {hasCanvas && <>
      <div className="rk-surface rk-preview-canvas" ref={surface} tabIndex={live ? 0 : -1} inert={!live}
        aria-label={instruction} onFocus={() => setRackFocused(true)} onBlur={() => setRackFocused(false)}>
        <SceneBoundary onError={onError}>
          <Suspense fallback={null}>
            <RackScene products={products} colors={colors} surface={surface} label={label}
              touch={touch} active={rendering} checkFps={mode.checkFps} onOpen={setOpen} onSelect={select} onSlow={onSlow} onReady={onReady} />
          </Suspense>
        </SceneBoundary>
      </div>
      <div ref={label} className={`rk-label${live && selection ? ' is-on' : ''}`} aria-hidden="true">
        {selection && <span className="rk-label-name">{selection.name}</span>}
      </div>
      <span className="rk-sr" role="status">{live && rackFocused ? selection?.name : ''}</span>
    </>}
  </div>
}
