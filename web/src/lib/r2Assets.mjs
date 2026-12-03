const FALLBACK_R2_PUBLIC_BASE = 'https://pub-d942661f61d5453db47c9eac8ae33117.r2.dev';
const configuredBase = import.meta.env?.VITE_R2_PUBLIC_BASE_URL || FALLBACK_R2_PUBLIC_BASE;
const R2_PUBLIC_BASE = configuredBase.replace(/\/+$/, '');

export function assetPublicUrl(value) {
  const raw = String(value || '').trim();
  if (/^(https?:\/\/|data:)/i.test(raw)) return raw;
  return `${R2_PUBLIC_BASE}/${raw.replace(/^\/+/, '')}`;
}

export const LOGO_URL = assetPublicUrl('site/threadrop_logo.png');
export const MASCOT_URL = assetPublicUrl('site/threadrop_mascot_AI.png');
