const BRAND = 'Threadrop'
// Catalog names are renamed to "Threadrop <design>" (task t_700ba118), so the
// brand prefix is matched case-insensitively on the trimmed name.
const BRAND_PREFIX = /^threadrop(\s|$)/i

/**
 * PDP <title> value. Only append the brand suffix when the product name does
 * not already carry the brand prefix, so the title never repeats "Threadrop".
 */
export function productPageTitle(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim()
  if (!trimmed) return `Design — ${BRAND}`
  return BRAND_PREFIX.test(trimmed) ? trimmed : `${trimmed} — ${BRAND}`
}
