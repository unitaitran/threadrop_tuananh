import catalogPolicy from '../../../data/catalog-policy.json' with { type: 'json' };

// Only defaults for newly added options; never reprice existing/ordered variants.
export function newVariantPrice(productType: string, existingPrice?: number): number {
  return existingPrice ?? (catalogPolicy.basePrices as Record<string, number>)[productType] ?? 38;
}
