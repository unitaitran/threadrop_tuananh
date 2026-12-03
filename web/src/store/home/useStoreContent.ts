import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

export interface HomeBanner {
  id: number; title: string; text: string; tag: string; kicker: string;
  imageUrl?: string | null; mobileImageUrl?: string | null; ctaText: string; ctaLink: string;
}
export interface StoreCollection { slug: string; name: string }

// The public endpoint applies active dates and admin sort order. Never persist this response locally.
export const useHomeBanners = () => useQuery({
  queryKey: ['home'], queryFn: () => api<{ banners: HomeBanner[] }>('/api/home'), staleTime: 0,
});
export function useStoreNavigation() {
  const filters = useQuery({ queryKey: ['store-nav-filters'], queryFn: () => api<{ aesthetics: string[] }>('/api/filters'), staleTime: 0 });
  const collections = useQuery({ queryKey: ['store-nav-collections'], queryFn: () => api<StoreCollection[]>('/api/collections'), staleTime: 0 });
  return {
    aesthetics: (filters.data?.aesthetics ?? []).map(name => ({ slug: name, name, href: `/shop?aesthetic=${encodeURIComponent(name)}` })),
    collections: collections.data ?? [],
  };
}
