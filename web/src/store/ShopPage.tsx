import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Empty, ErrorState, Loading } from "../components/ui";
import { Select } from "../components/Select";
import ProductCard from "./ProductCard";
import { filterProducts } from "./catalog";
import { useCatalog } from "./useCatalog";
import "./collections.css";

const PAGE_SIZE = 12;

export default function Shop() {
  const [sp, setSp] = useSearchParams();
  const q = useCatalog(sp.get('collection') || undefined);
  const filters = Object.fromEntries(sp.entries());
  const filterKey = sp.toString();
  const [paging, setPaging] = useState({ key: filterKey, count: PAGE_SIZE });
  const visibleCount = paging.key === filterKey ? paging.count : PAGE_SIZE;
  const sentinelRef = useRef<HTMLDivElement>(null);

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(sp);
    if (value) next.set(key, value);
    else next.delete(key);
    setSp(next, { replace: true });
  };

  const totalItems = q.data ? filterProducts(q.data.products, filters).length : 0;

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || visibleCount >= totalItems || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setPaging((prev) => ({
            key: filterKey,
            count: Math.min(totalItems, (prev.key === filterKey ? prev.count : PAGE_SIZE) + PAGE_SIZE),
          }));
        }
      },
      { rootMargin: "320px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visibleCount, totalItems, filterKey]);

  if (q.isPending)
    return (
      <main id="store-main" className="wrap store-shop">
        <Loading label="Loading the collections" />
      </main>
    );
  if (q.isError)
    return (
      <main id="store-main" className="wrap store-shop">
        <ErrorState error={q.error} retry={() => q.refetch()} />
      </main>
    );

  const { products, collections, aesthetics } = q.data;
  const collection = collections.find((c) => c.slug === filters.collection);
  const aesthetic = aesthetics.find((a) => a.slug.toLowerCase() === filters.aesthetic?.toLowerCase() || a.name.toLowerCase() === filters.aesthetic?.toLowerCase());
  const items = filterProducts(products, filters);
  const grouped = filters.view === "collections" && !filters.collection;
  const shown = grouped ? items : items.slice(0, visibleCount);
  const hasMore = shown.length < items.length;
  const hasPreviews = items.some((p) => !p.commerceSlug);
  const active = [
    "aesthetic",
    "collection",
    "type",
    "size",
    "min",
    "max",
    "q",
    "isNew",
  ].some((k) => filters[k]);

  const groups = [
    {
      key: "aesthetic",
      label: "Aesthetic",
      options: aesthetics.map((a) => [a.slug, a.name]),
    },
    {
      key: "collection",
      label: "Collection",
      options: collections.map((c) => [c.slug, c.name]),
    },
    {
      key: "type",
      label: "Product type",
      options: [...new Set(products.map((p) => p.type))].map((t) => [
        t,
        t === "Longsleeve" ? "Longsleeve" : t,
      ]),
    },
    {
      key: "size",
      label: "Size",
      options: [...new Set(products.filter((p) => !filters.type || p.type === filters.type).flatMap((p) => p.sizes))].map((s) => [
        s,
        s,
      ]),
    },
  ];

  return (
    <main id="store-main" className="wrap store-shop">
      <header className="shop-heading">
        <p className="tr-kicker shop-kicker">
          <span className="tr-live-dot" aria-hidden="true" /> Wear your aesthetic
        </p>
        <h1 className="d2">
          {collection?.name ??
            aesthetic?.name ??
            (filters.view === "collections"
              ? "The collections"
              : filters.isNew
                ? "New arrivals"
                : "Find your world")}
        </h1>
        <p className="muted">
          {collection?.story ??
            aesthetic?.description ??
            "Graphic tees, hoodies, and layers. A little more you."}
        </p>
      </header>

      <div className="shop-filter-bar" aria-label="Product filters">
        {groups.map((g) => {
          const unconfirmedSizes = g.key === "size" && g.options.length === 0;
          const allLabel = unconfirmedSizes ? "Not confirmed" : `All ${g.key === "type" ? "types" : g.label.toLowerCase() + "s"}`;
          return (
            <div key={g.key} className="shop-filter-field">
              <span className="shop-filter-label">{g.label}</span>
              <Select
                variant="store"
                aria-label={g.label}
                disabled={unconfirmedSizes}
                value={(g.key === 'aesthetic' ? aesthetic?.slug : undefined) ?? filters[g.key] ?? ""}
                onChange={(val) => set(g.key, val)}
                options={[
                  { value: "", label: allLabel },
                  ...g.options.map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
          );
        })}
        <fieldset className="price-filter">
          <legend>Price (USD)</legend>
          <div>
            <input
              aria-label="Minimum price"
              type="number"
              min="0"
              placeholder="Min"
              value={filters.min ?? ""}
              onChange={(e) => set("min", e.target.value)}
            />
            <span>–</span>
            <input
              aria-label="Maximum price"
              type="number"
              min="0"
              placeholder="Max"
              value={filters.max ?? ""}
              onChange={(e) => set("max", e.target.value)}
            />
          </div>
        </fieldset>
      </div>

      <div className="shop-results-head">
        <p role="status">
          Showing {shown.length} of {items.length}{" "}
          {items.length === 1 ? "piece" : "pieces"}
          {filters.q && <> for “{filters.q}”</>}
        </p>
        <div>
          {active && (
            <button className="link" onClick={() => setSp({})}>
              Clear filters
            </button>
          )}
          <div className="shop-sort">
            <span>Sort by</span>
            <Select
              variant="store"
              compact
              aria-label="Sort products"
              value={filters.sort ?? ""}
              onChange={(val) => set("sort", val)}
              options={[
                { value: "", label: "Featured" },
                { value: "price_asc", label: "Price: low to high" },
                { value: "price_desc", label: "Price: high to low" },
              ]}
            />
          </div>
        </div>
      </div>

      {hasPreviews && (
        <p className="sample-note">
          Catalog previews · sample designs and pricing. Availability on the product page.
        </p>
      )}

      {items.length ? (
        <>
          {grouped ? collections.map((c) => {
            const members = filterProducts(items, { collection: c.slug });
            return members.length ? <section className="shop-collection-group" data-collection={c.slug} key={c.slug} aria-labelledby={`collection-${c.slug}`}>
              <header><p className="tr-kicker">{aesthetics.find(a => a.slug === c.aesthetic)?.name ?? c.aesthetic}</p><h2 id={`collection-${c.slug}`}><Link to={`/shop?collection=${encodeURIComponent(c.slug)}`}>{c.name}</Link></h2></header>
              <div className="store-product-grid">{members.map(p => <ProductCard key={p.slug} p={p}/>)}</div>
            </section> : null;
          }) : <div className="store-product-grid">
            {shown.map((p) => (
              <ProductCard key={p.slug} p={p} />
            ))}
          </div>}
          {hasMore && (
            <div ref={sentinelRef} className="shop-load-more">
              <button
                type="button"
                className="tr-button tr-button-light"
                onClick={() =>
                  setPaging((prev) => ({
                    key: filterKey,
                    count: Math.min(items.length, (prev.key === filterKey ? prev.count : PAGE_SIZE) + PAGE_SIZE),
                  }))
                }
              >
                Load more ({items.length - shown.length} left)
              </button>
            </div>
          )}
        </>
      ) : (
        <Empty
          title="Nothing in this corner of the world."
          action={
            <button className="btn pri" onClick={() => setSp({})}>
              Reset filters
            </button>
          }
        >
          Try another aesthetic, collection, or size.
        </Empty>
      )}
    </main>
  );
}
