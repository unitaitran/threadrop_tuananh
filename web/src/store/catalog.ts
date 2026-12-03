export interface FilterableProduct {
  slug: string;
  name: string;
  aesthetic: string;
  collection: string;
  collectionSlugs?: string[];
  type: string;
  sizes: string[];
  priceFrom: number;
  isNew: boolean;
  slogan?: string;
  description?: string;
  collectionName?: string;
}
export type CatalogFilters = Partial<
  Record<
    | "aesthetic"
    | "collection"
    | "type"
    | "size"
    | "min"
    | "max"
    | "q"
    | "sort"
    | "isNew",
    string
  >
>;
export function filterProducts<T extends FilterableProduct>(
  products: T[],
  filters: CatalogFilters,
): T[] {
  return products
    .filter(
      (p) =>
        (!filters.aesthetic || p.aesthetic.toLowerCase() === filters.aesthetic.toLowerCase()) &&
        (!filters.collection || p.collection === filters.collection || p.collectionSlugs?.includes(filters.collection)) &&
        (!filters.type || p.type === filters.type) &&
        (!filters.size || p.sizes.includes(filters.size)) &&
        (!filters.min ||
          !Number.isFinite(Number(filters.min)) ||
          p.priceFrom >= Number(filters.min)) &&
        (!filters.max ||
          !Number.isFinite(Number(filters.max)) ||
          p.priceFrom <= Number(filters.max)) &&
        (!filters.q ||
          `${p.name} ${p.aesthetic} ${p.collection} ${p.collectionName ?? ""} ${p.slogan ?? ""} ${p.description ?? ""}`
            .toLowerCase()
            .includes(filters.q.toLowerCase().trim())) &&
        (filters.isNew !== "true" || p.isNew),
    )
    .sort((a, b) =>
      filters.sort === "price_asc"
        ? a.priceFrom - b.priceFrom
        : filters.sort === "price_desc"
          ? b.priceFrom - a.priceFrom
          : 0,
    );
}
