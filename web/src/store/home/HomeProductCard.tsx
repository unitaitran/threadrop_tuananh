import { Link } from "react-router-dom";
import { usd } from "../../lib/format";
import type { CatalogProduct, Collection } from "../useCatalog";
import CatalogCardImage from "../CatalogCardImage";

export default function HomeProductCard({ product, collection }: { product: CatalogProduct; collection?: Collection }) {
  const alternate = Object.values(product.imagesByColor ?? {}).find((image) => image !== product.image) ?? collection?.image;
  const displaySizes = (product.sizes && product.sizes.length > 0 ? product.sizes : ["S", "M", "L", "XL"]).slice(0, 5);
  return <article className="tr-product">
    <Link to={`/p/${encodeURIComponent(product.slug)}`}>
      <div className="tr-product-image">
        <CatalogCardImage src={product.image} alt={`${product.name} — garment preview`} />
        {alternate && <CatalogCardImage src={alternate} alt={alternate === collection?.image ? `${collection.name} — collection artwork` : `${product.name} — alternate color preview`} alternate />}
        {product.isNew && <span className="tr-product-tag">New</span>}
        <span className="tr-product-discover tr-product-sizes" aria-hidden="true">
          {displaySizes.map((sz) => (
            <span key={sz} className="tr-product-size-cell">{sz}</span>
          ))}
        </span>
      </div>
      <div className="tr-product-meta"><h3>{product.name}</h3><span>{usd(product.priceFrom)}</span></div>
      <p className="tr-product-type">{product.type === "Tee" ? "Graphic tee" : product.type} · {product.colors.length} {product.colors.length === 1 ? "color" : "colors"}{!product.commerceSlug && " · Preview"}</p>
    </Link>
  </article>;
}
