import { Link } from "react-router-dom";
import { usd } from "../lib/format";
import type { CatalogProduct } from "./useCatalog";
import CatalogCardImage from "./CatalogCardImage";

export default function ProductCard({ p }: { p: CatalogProduct }) {
  const alternate = Object.values(p.imagesByColor ?? {}).find((img) => img !== p.image);
  const aestheticLabel = p.aesthetic.charAt(0).toUpperCase() + p.aesthetic.slice(1);
  const displaySizes = (p.sizes && p.sizes.length > 0 ? p.sizes : ["S", "M", "L", "XL"]).slice(0, 5);
  return (
    <article className="tr-product store-product-card">
      <Link to={`/p/${encodeURIComponent(p.slug)}`} aria-label={p.name}>
        <div className="tr-product-image">
          <CatalogCardImage src={p.image} alt={`${p.name} — garment preview`} />
          {alternate && <CatalogCardImage src={alternate} alt={`${p.name} — alternate color preview`} alternate />}
          {p.isNew && <span className="tr-product-tag">New</span>}
          <span className="tr-product-discover tr-product-sizes" aria-hidden="true">
            {displaySizes.map((sz) => (
              <span key={sz} className="tr-product-size-cell">{sz}</span>
            ))}
          </span>
        </div>
        <div className="tr-product-meta">
          <h3>{p.name}</h3>
          <span>{usd(p.priceFrom)}</span>
        </div>
        <p className="tr-product-type">
          {aestheticLabel} · {p.type === "Tee" ? "Graphic tee" : p.type}
          {p.colors.length > 0 && ` · ${p.colors.length} ${p.colors.length === 1 ? "color" : "colors"}`}
          {!p.commerceSlug && " · Preview"}
        </p>
      </Link>
    </article>
  );
}

export function CardSkeleton({ n = 4 }: { n?: number }) {
  return (
    <>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="store-card-skeleton">
          <div className="skel r45" />
          <div className="skel h-4 mt-3 w-2/3" />
          <div className="skel h-3 mt-2 w-1/3" />
        </div>
      ))}
    </>
  );
}
