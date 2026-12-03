import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";

import { usd } from "../lib/format";
import { productPageTitle } from "../lib/seoTitle";
import { ErrorState, Modal } from "../components/ui";
import { catalogAsset, useCatalog } from "./useCatalog";
import type { CatalogProduct } from "./useCatalog";
import CommerceProduct from "./CommerceProduct";
import ProductDetailsTabs from "./ProductDetailsTabs";
import RelatedProducts from "./RelatedProducts";

export default function ProductPage() {
  const { slug } = useParams();
  const q = useCatalog();
  const product = q.data?.products.find((p) => p.slug === slug || p.commerceSlug === slug);
  // Own catalog loading/error and preview titles here; once delegated, only
  // CommerceProduct writes the title (never competing parent/child effects).
  const title = q.isPending || q.isError
    ? "Design — Threadrop"
    : product && !product.commerceSlug ? productPageTitle(product.name) : null;
  useEffect(() => { if (title !== null) document.title = title; }, [title]);
  if (q.isPending)
    return (
      <main className="wrap store-section">
        <p>Loading this piece…</p>
      </main>
    );
  if (q.isError)
    return (
      <main className="wrap store-product">
        <ErrorState error={q.error} retry={() => q.refetch()} />
      </main>
    );
  if (!product) return <CommerceProduct />;
  if (product.commerceSlug)
    return <CommerceProduct productSlug={product.commerceSlug} related={<RelatedProducts product={product} />} />;
  return <PreviewProduct key={product.slug} product={product} />;
}
function PreviewProduct({ product: p }: { product: CatalogProduct }) {
  const q = useCatalog();
  const [color, setColor] = useState(p.colors[0]);
  const [style, setStyle] = useState(p.sizeOptions?.[0]?.style ?? "Adult");
  const [size, setSize] = useState("");
  const sizes = p.sizeOptions?.find(s => s.style === style)?.sizes ?? p.sizes;
  const [guide, setGuide] = useState(false);

  useEffect(() => {
    const openGuide = () => setGuide(true);
    window.addEventListener('tr:open-size-guide', openGuide);
    return () => window.removeEventListener('tr:open-size-guide', openGuide);
  }, []);

  const collection = q.data?.collections.find((c) => c.slug === p.collection);
  const currentImg = catalogAsset(p.imagesByColor?.[color.name] ?? p.image);
  const [loupe, setLoupe] = useState<{ x: number; y: number; px: number; py: number } | null>(null);

  return (
    <main id="store-main" className="wrap store-product">
      <nav className="crumb" aria-label="Breadcrumb">
        <Link to="/shop">Shop</Link>
        <span> / </span>
        <Link to={`/shop?collection=${p.collection}`}>{collection?.name}</Link>
        <span> / </span>
        <span>{p.name}</span>
      </nav>
      <div className="store-product-layout">
        <div className="store-product-gallery">
          <div
            className="store-product-stage store-product-preview-stage"
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const x = e.clientX - r.left;
              const y = e.clientY - r.top;
              setLoupe({ x, y, px: (x / r.width) * 100, py: (y / r.height) * 100 });
            }}
            onMouseLeave={() => setLoupe(null)}
          >
            <img
              src={currentImg}
              alt={`${p.name} — ${color.name} graphic apparel concept`}
              loading="lazy"
              decoding="async"
            />
            {loupe && (
              <div
                className="store-product-loupe"
                aria-hidden="true"
                style={{
                  left: loupe.x,
                  top: loupe.y,
                  width: 190,
                  height: 190,
                  backgroundImage: `url("${currentImg}")`,
                  backgroundSize: "240%",
                  backgroundPosition: `${loupe.px}% ${loupe.py}%`,
                }}
              />
            )}
          </div>
          {p.colors.length > 1 && (
            <div className="store-product-thumbs" role="list" aria-label="Product views">
              {p.colors.map((c) => {
                const thumbSrc = catalogAsset(p.imagesByColor?.[c.name] ?? p.image);
                return (
                  <button
                    key={c.name}
                    type="button"
                    className={`store-product-thumb${c.name === color.name ? " is-active" : ""}`}
                    aria-label={`${p.name} — ${c.name}`}
                    onClick={() => setColor(c)}
                  >
                    <img src={thumbSrc} alt="" loading="lazy" decoding="async" />
                  </button>
                );
              })}
            </div>
          )}
          <p className="sample-note">
            AI-assisted digital render · not a photograph
          </p>
        </div>
        <section className="store-product-buy">
          <p className="eyebrow">
            {collection?.name} · {p.type}
          </p>
          <h1 className="d2">{p.name}</h1>
          <p className="store-product-price">{usd(p.priceFrom)}</p>
          <p className="sample-note" role="status">Preview — not available to order</p>
          <p>{p.description}</p>
          <fieldset className="store-product-option">
            <legend>
              <strong>Color:</strong> <span>{color.name}</span>
            </legend>
            <div className="store-product-colors">
              {p.colors.map((c) => (
                <button
                  key={c.name}
                  className={`sw${c.name === color.name ? " on" : ""}`}
                  style={{ background: c.hex }}
                  aria-label={c.name}
                  aria-pressed={c.name === color.name}
                  onClick={() => setColor(c)}
                />
              ))}
            </div>
          </fieldset>
          {p.sizeOptions && p.sizeOptions.length > 0 && <fieldset className="store-product-option">
            <legend><strong>Style:</strong> <span>{style}</span></legend>
            <div className="store-product-sizes">{p.sizeOptions.map(s => <button key={s.style} className={`opt${s.style === style ? ' on' : ''}`} aria-pressed={s.style === style} onClick={() => { setStyle(s.style); setSize(''); }}>{s.style}</button>)}</div>
          </fieldset>}
          <fieldset className="store-product-option">
            <legend>
              <strong>Size:</strong> <span>{size || (sizes.length ? "Select a size" : "Not confirmed yet")}</span>{" "}
              <button
                type="button"
                className="link size-guide-link"
                onClick={() => setGuide(true)}
              >
                Size guide
              </button>
            </legend>
            <div className="store-product-sizes">
              {sizes.map((s) => (
                <button
                  key={s}
                  className={`opt${size === s ? " on" : ""}`}
                  aria-pressed={size === s}
                  onClick={() => setSize(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </fieldset>
          <button className="btn pri block" style={{ marginTop: 24 }} disabled>
            Add to bag
          </button>
          <p className="sample-note">
            Preview only. Samples and supplier details are not verified. This design cannot be ordered yet.
          </p>
          <ProductDetailsTabs
            tabs={[
              {
                id: "about",
                label: "About this design",
                content: (
                  <>
                    <p>{p.slogan}</p>
                    <p>{collection?.story}</p>
                    {p.artwork && <p><a href={catalogAsset(p.artwork)} target="_blank" rel="noreferrer">View print artwork (PNG · 4500 × 5400 · 300 DPI)</a></p>}
                    <p className="store-product-detail-note">
                      {collection?.note} · Created for people who dress like
                      themselves.
                    </p>
                  </>
                ),
              },
              {
                id: "made-to-order",
                label: "Made to order",
                content: (
                  <>
                    <p>
                      Printed after you order, so each piece is made for you — not
                      pulled from a pile of unsold stock.
                    </p>
                    <p>
                      Final material and delivery details will appear when the
                      collection is available to shop.
                    </p>
                  </>
                ),
              },
            ]}
          />
        </section>
      </div>
      <RelatedProducts product={p} />
      {guide && (
        <Modal title="Size guide" closeLabel="Close" onClose={() => setGuide(false)}>
          <div className="store-size-table">
            <p>
              This is a design preview. Final garment measurements will be
              available when this piece launches.
            </p>
            <p style={{ marginTop: 16 }}>
              {p.sizes.length ? `Planned sizes: ${p.sizes.join(", ")}.` : "Sizes have not been confirmed. No size or stock is available to order."}
            </p>
            <p style={{ marginTop: 16 }}>
              For the best fit, compare the final chest width and body length in
              inches with a garment you already own.
            </p>
          </div>
        </Modal>
      )}
    </main>
  );
}
