import { Link } from "react-router-dom";
import { useCatalog } from "./useCatalog";
import type { CatalogProduct } from "./useCatalog";
import ProductCard from "./ProductCard";
import { Arrow } from "./home/HomeChrome";

/** The same catalog relationships apply to preview and commerce PDPs. */
export default function RelatedProducts({ product: p }: { product: CatalogProduct }) {
  const q = useCatalog();
  const related = q.data?.products
    .filter((x) => x.aesthetic === p.aesthetic && x.slug !== p.slug)
    .slice(0, 4) ?? [];
  if (!related.length) return null;
  return (
    <section className="store-section store-related-section">
      <div className="tr-section-heading">
        <div>
          <p className="tr-kicker">{p.aesthetic} edit</p>
          <h2>More from this world</h2>
        </div>
        <Link className="tr-text-link" to={`/shop?aesthetic=${encodeURIComponent(p.aesthetic)}`}>
          View all <Arrow />
        </Link>
      </div>
      <div className="store-product-grid">
        {related.map((r) => (
          <ProductCard key={r.slug} p={r} />
        ))}
      </div>
    </section>
  );
}
