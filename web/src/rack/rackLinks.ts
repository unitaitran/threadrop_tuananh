export type PieceSource = 'rack' | 'shop' | 'stylist'

export function usePieceLink() {
  return (slug: string) => `/p/${encodeURIComponent(slug)}`
}

export function legacyRackDestination(pathname: string, search: string, hash: string) {
  const [, , section, slug] = pathname.split('/')
  const params = new URLSearchParams(search)
  let anchor = 'drop-rack'
  switch (section?.toLowerCase()) {
    case 'lookbook': {
      const outfit = hash.slice(1)
      if (outfit && outfit !== 'gia-treo') params.set('outfit', outfit === 'mo-ban' ? 'wind-map' : outfit)
      anchor = 'drop-looks'
      break
    }
    case 'shop':
      if (slug) params.set('piece', slug)
      anchor = 'drop-shop'
      break
    default:
      if (section) params.set('piece', section)
  }
  return { pathname: '/', search: params.size ? `?${params}` : '', hash: `#${anchor}` }
}
