import { products } from '../data/products.ts';
import { DEFAULT_HOMEPAGE_CONFIG, type HomepageConfig } from './homepage-defaults.ts';

export const HOMEPAGE_LIMITS = {
  heroCards: 12,
  pairStories: 8,
  manifestoLinks: 12,
  lookbookItems: 12,
  swatches: 8,
  studioSteps: 8,
  footerTags: 12,
} as const;

const arrayLimits: Readonly<Record<string, number>> = {
  featuredCards: HOMEPAGE_LIMITS.heroCards,
  pairStories: HOMEPAGE_LIMITS.pairStories,
  links: HOMEPAGE_LIMITS.manifestoLinks,
  items: HOMEPAGE_LIMITS.lookbookItems,
  swatches: HOMEPAGE_LIMITS.swatches,
  steps: HOMEPAGE_LIMITS.studioSteps,
  footerTags: HOMEPAGE_LIMITS.footerTags,
};
const productIds = new Set(products.map(({ id }) => id));
const tones = new Set(['noir', 'white', 'linen', 'gold']);
const orientations = new Set(['portrait', 'landscape']);

function safeUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048 || /[\\\u0000-\u001f\u007f]/u.test(value)) return '';
  return value.trim();
}

function isAbsoluteWebUrl(value: string): boolean {
  if (!/^https?:\/\/[^/]/i.test(value)) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function sanitizeHref(value: unknown, fallback: string): string {
  const url = safeUrl(value);
  if (
    url.startsWith('#') ||
    (url.startsWith('/') && !url.startsWith('//')) ||
    isAbsoluteWebUrl(url)
  ) return url;
  return fallback;
}

export function sanitizeImageSrc(value: unknown, fallback: string): string {
  const url = safeUrl(value);
  const relative = /^\/(?:images|uploads|api\/cms\/media)\//.test(url);
  if (relative) {
    try {
      const pathname = decodeURIComponent(new URL(url, 'https://cms.invalid').pathname);
      if (/^\/(?:images|uploads|api\/cms\/media)\/.+/.test(pathname) &&
          !/[\\\u0000-\u001f\u007f]/u.test(pathname) &&
          !pathname.split('/').some(segment => segment === '.' || segment === '..')) return url;
    } catch {
      return fallback;
    }
  }
  return isAbsoluteWebUrl(url) ? url : fallback;
}

function safeInstagramEmbed(value: unknown, fallback: string): string {
  const url = safeUrl(value);
  if (!isAbsoluteWebUrl(url)) return fallback;
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && !parsed.port &&
    ['instagram.com', 'www.instagram.com'].includes(parsed.hostname) ? url : fallback;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export const productIdPattern = /^[A-Za-z0-9_-]{2,32}$/;

export type HomepageValidationOptions = {
  /** ID tambahan (SKU buatan CMS) yang sah selain katalog bawaan. */
  productIds?: Iterable<string>;
  /** Terima ID berformat benar tanpa mengecek katalog (dipakai untuk konten tersimpan). */
  allowUnknownProductIds?: boolean;
};

type ProductIdCheck = (id: string) => boolean;

function normalize(value: unknown, fallback: unknown, key: string, isProduct: ProductIdCheck): unknown {
  if (key === 'articleCount') {
    const count = typeof value === 'string' && value.trim() ? Number(value) : value;
    return typeof count === 'number' && Number.isFinite(count)
      ? Math.max(1, Math.min(6, Math.round(count)))
      : fallback;
  }
  if (key === 'featuredProductIds') {
    if (!Array.isArray(value)) return fallback;
    const ids = [...new Set(value.slice(0, 100).filter(id => typeof id === 'string' && isProduct(id)))];
    return ids.length ? ids : fallback;
  }
  if (Array.isArray(fallback)) {
    if (!Array.isArray(value)) return structuredClone(fallback);
    const items = value.slice(0, arrayLimits[key] ?? 12)
      .filter(item => record(fallback[0]) ? record(item) : typeof item === 'string' && !!item.trim())
      .map((item, index) => normalize(item, fallback[index] ?? fallback[0], '', isProduct));
    return items.length ? items : structuredClone(fallback);
  }
  if (record(fallback)) {
    const input = record(value) ? value : {};
    return Object.fromEntries(Object.entries(fallback).map(([name, original]) => [
      name, normalize(Object.hasOwn(input, name) ? input[name] : undefined, original, name, isProduct),
    ]));
  }
  if (typeof fallback === 'boolean') return typeof value === 'boolean' ? value : fallback;
  if (typeof fallback !== 'string') return fallback;
  if (key === 'image') return sanitizeImageSrc(value, fallback);
  if (key === 'embedUrl') return safeInstagramEmbed(value, fallback);
  if (key === 'href' || key === 'url' || key.endsWith('Href')) return sanitizeHref(value, fallback);
  if (key === 'tone') return typeof value === 'string' && tones.has(value) ? value : fallback;
  if (key === 'orientation') return typeof value === 'string' && orientations.has(value) ? value : fallback;
  if (key === 'uniqueId') return typeof value === 'string' && /^[\w.]{1,64}$/.test(value) ? value : fallback;
  if (key === 'updatedAt') {
    return typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value))
      ? new Date(value).toISOString()
      : fallback;
  }
  if (typeof value !== 'string' && typeof value !== 'number') return fallback;
  const limit = ['intro', 'description', 'quote', 'text', 'note'].includes(key) ? 1500 : 200;
  return String(value).trim().slice(0, limit);
}

export function validateAndNormalizeHomepageConfig(input: unknown, options: HomepageValidationOptions = {}):
  { ok: true; data: HomepageConfig } | { ok: false; error: string } {
  if (!record(input) || input.version !== 1) {
    return { ok: false, error: 'Format konten halaman utama harus menggunakan versi 1.' };
  }
  for (const [key, value] of Object.entries(DEFAULT_HOMEPAGE_CONFIG)) {
    if (record(value) && (!Object.hasOwn(input, key) || !record(input[key]))) {
      return { ok: false, error: `Bagian “${key}” wajib berupa objek.` };
    }
  }
  // Every returned property is constructed from the typed seed's shape.
  const extraIds = new Set(options.productIds);
  const isProduct: ProductIdCheck = (id) =>
    productIds.has(id) || extraIds.has(id) || (!!options.allowUnknownProductIds && productIdPattern.test(id));
  return { ok: true, data: normalize(input, DEFAULT_HOMEPAGE_CONFIG, '', isProduct) as HomepageConfig };
}
