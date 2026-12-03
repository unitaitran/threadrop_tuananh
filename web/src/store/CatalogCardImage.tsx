import { useState } from 'react';
import { catalogAsset } from './useCatalog';

/** Failed alternate images must not cover the primary preview on hover. */
export default function CatalogCardImage({ src, alt, alternate = false }: { src: string; alt: string; alternate?: boolean }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (failedSrc === src) {
    return alternate ? null : <span className="tr-product-image-fallback" role="img" aria-label={`${alt} — preview unavailable`}>Preview unavailable</span>;
  }
  return <img
    className={alternate ? 'tr-product-alternate' : 'tr-product-primary'}
    src={catalogAsset(src)}
    alt={alt}
    loading="lazy"
    width="600"
    height="760"
    onError={() => setFailedSrc(src)}
  />;
}
