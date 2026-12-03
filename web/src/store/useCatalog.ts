import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { ProductCard as ApiProductCard } from "../lib/types";
import type { FilterableProduct } from "./catalog";

export interface CatalogProduct extends FilterableProduct {
  image: string;
  isPreview?: boolean;
  artwork?: string;
  // Private repo-relative handoff paths, never browser assets or POD eligibility.
  artworkFiles?: { Black: string; White: string };
  featured?: boolean;
  imagesByColor?: Partial<Record<string, string>>;
  colors: { name: string; hex: string }[];
  sizeOptions?: { style: string; sizes: string[] }[];
  bestSeller: boolean;
  commerceSlug: string | null;
}
export interface Collection {
  slug: string;
  name: string;
  aesthetic: string;
  accent: string;
  image: string;
  lookbook?: string;
  story: string;
  note: string;
}
export interface Catalog {
  latestCollection: string;
  aesthetics: { slug: string; name: string; description: string }[];
  collections: Collection[];
  products: CatalogProduct[];
}

export const LIVE_COLLECTION: Collection = {
  slug: "archive-originals",
  name: "Archive Originals",
  aesthetic: "dark",
  accent: "#d6ff3f",
  image: "after-hours.svg",
  story:
    "Original Threadrop graphic tees, hoodies, and crews from our live print catalog — printed after you order and ready to ship.",
  note: "Live catalog · ready to order",
};

const SUPPORTED_TYPES = new Set([
  "tee",
  "hoodie",
  "crew",
  "longsleeve",
  "long sleeve",
  "sweatshirt",
]);

export const catalogAsset = (file: string) => {
  if (!file) return new URL("./assets/night-bloom.svg", import.meta.url).href;
  if (/^(https?:\/\/|\/|data:)/i.test(file)) return file;
  return new URL(`./assets/${file}`, import.meta.url).href;
};

function mapLiveProduct(p: ApiProductCard, collectionSlug?: string): CatalogProduct {
  const sizes = [
    ...new Set(
      (p.quickAdd ?? [])
        .filter((q) => q.available && q.size)
        .map((q) => q.size),
    ),
  ];
  const colors =
    p.colors && p.colors.length > 0
      ? p.colors
      : [{ name: "Black", hex: p.mockColor || "#0A0A0A" }];
  return {
    slug: p.slug,
    name: p.name,
    aesthetic: (p.aesthetic ?? '').toLowerCase(),
    collection: collectionSlug ?? LIVE_COLLECTION.slug,
    type: p.type,
    sizes,
    priceFrom: p.priceFrom,
    isNew: Boolean(p.isNew),
    image: p.image || p.image2 || "night-bloom.svg",
    imagesByColor: p.image2 ? { Alternate: p.image2 } : undefined,
    colors,
    bestSeller: false,
    commerceSlug: p.slug,
  };
}

// The public read model includes non-orderable previews. JSON is outage/old-server fallback only.
export async function loadCatalog(collectionSlug?: string): Promise<Catalog> {
  try {
    const catalog = await api<Catalog>("/api/catalog");
    if (catalog && Array.isArray(catalog.products) && Array.isArray(catalog.collections) && Array.isArray(catalog.aesthetics)) return catalog;
  } catch { /* A stale server or network outage may use the existing offline fallback below. */ }
  const { default: sample } = await import("./catalog.sample.json");
  let live: ApiProductCard[] = [];
  try {
    const res = await api<ApiProductCard[]>("/api/products");
    if (Array.isArray(res)) {
      live = res.filter((p) =>
        SUPPORTED_TYPES.has((p.type ?? "").toLowerCase()),
      );
    }
  } catch {
    live = [];
  }

  if (live.length === 0) return sample;

  // Use the same public collection slugs as the navigation, not an invented archive bucket.
  let dbCollections: Collection[] = [];
  try {
    const cols = await api<{ slug: string; name: string; imageUrl?: string; story?: string }[]>('/api/collections');
    dbCollections = cols.map(c => ({ slug: c.slug, name: c.name, aesthetic: '', accent: '#d6ff3f', image: c.imageUrl ?? '', story: c.story ?? '', note: '' }));
  } catch { /* Keep the existing archive fallback when collection metadata is unavailable. */ }
  // Membership belongs to ProductCollection, never Product.Collection display text.
  // Fetch only the selected collection instead of issuing one request per nav item.
  const dbCollection = dbCollections.find(c => c.slug === collectionSlug);
  const members = dbCollection
    ? new Set((await api<ApiProductCard[]>(`/api/products?collection=${encodeURIComponent(dbCollection.slug)}`)).map(p => p.slug))
    : new Set<string>();
  const liveProducts = live.map((p) => mapLiveProduct(p, members.has(p.slug) ? collectionSlug : undefined));
  const liveSlugs = new Set(liveProducts.map((p) => p.slug));
  const sampleProducts = dbCollection ? [] : sample.products.filter((p) => !liveSlugs.has(p.slug));

  return {
    ...sample,
    collections: [...dbCollections, LIVE_COLLECTION, ...sample.collections.filter(c => !dbCollections.some(db => db.slug === c.slug))],
    products: [...sampleProducts, ...liveProducts],
  };
}

export const useCatalog = (collectionSlug?: string) =>
  useQuery({
    queryKey: ["aesthetic-catalog", collectionSlug ?? ''],
    queryFn: () => loadCatalog(collectionSlug),
    staleTime: 60_000,
  });
