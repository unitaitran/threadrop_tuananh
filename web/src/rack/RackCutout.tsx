import { useState } from 'react'
import type { RackColor } from './catalog'

export function RackCutout({ color, alt, eager = false }: {
  color: RackColor
  alt: string
  eager?: boolean
}) {
  return <Cutout key={color.front} color={color} alt={alt} eager={eager} />
}

function Cutout({ color, alt, eager }: {
  color: RackColor
  alt: string
  eager: boolean
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  return <span className="rk-cutout">
    {status === 'error' ? <span className="rk-photo-missing">Không tải được ảnh</span> :
      <img className={status === 'ready' ? 'is-ready' : ''} src={color.front} width={color.w} height={color.h}
        alt={alt} draggable={false} loading={eager ? 'eager' : 'lazy'} decoding="async"
        onLoad={() => setStatus('ready')} onError={() => setStatus('error')} />}
  </span>
}
