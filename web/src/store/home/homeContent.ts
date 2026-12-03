import type { Catalog } from "../useCatalog";

// Home art direction only. Replace these local asset filenames when campaign art lands.
// Keep catalogue records, product URLs and other routes owned by their existing modules.
export const homeMedia = {
  hero: "/drop01/mockups/rootbound-lantern_mockup_front.jpg",
  editorial: "/drop01/mockups/dandelion-feedback_mockup_front.jpg",
  aesthetics: {
    dark: "/drop01/mockups/rootbound-lantern_mockup_front.jpg",
    cute: "/drop01/mockups/cloud-in-a-cup_mockup_front.jpg",
    grunge: "/drop01/mockups/dandelion-feedback_mockup_front.jpg",
    y2k: "/drop01/mockups/bubble-orbit-receiver_mockup_front.jpg",
    'anime-inspired': "/drop01/mockups/waystation-light-courier_mockup_front.jpg",
  } as Record<string, string>,
};

export function getHomeContent(catalog: Catalog) {
  const { products, collections } = catalog;
  const latest = collections.find((c) => c.slug === catalog.latestCollection) ?? collections[0];
  const captions: Record<string, string> = {
    dark: "Made for the after hours",
    cute: "A little softer, a little stranger",
    grunge: "A little rough around the edges",
    y2k: "Future nostalgia",
    'anime-inspired': "Your alternate world",
  };
  const aesthetics = catalog.aesthetics.map((aesthetic) => ({
    ...aesthetic,
    caption: captions[aesthetic.slug] ?? aesthetic.description,
    href: `/shop?aesthetic=${encodeURIComponent(aesthetic.slug)}`,
  }));
  return { latest, collections, aesthetics, arrivals: products.filter((p) => p.isNew).slice(0, 4), bestSellers: products.filter((p) => p.bestSeller).slice(0, 4), featured: products.filter((p) => p.featured).slice(0, 4) };
}
