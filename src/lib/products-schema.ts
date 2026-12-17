import { categories, type Category, type Product } from '../data/products.ts';
import { productIdPattern, sanitizeImageSrc } from './homepage-schema.ts';

export { productIdPattern };

export type ProductsCmsConfig = {
  version: 1;
  updatedAt: string;
  overrides: Record<string, Partial<Product>>;
  customProducts: Product[];
  hiddenIds: string[];
};

export const productCategories = categories.filter((category) => category !== 'Semua') as Exclude<Category, 'Semua'>[];
export const fallbackCategory: Category = 'Display & Kepala';
export const PRODUCT_LIMITS = { dimensions: 8, custom: 1000 } as const;

export const emptyProductsCms = (): ProductsCmsConfig => ({
  version: 1,
  updatedAt: new Date(0).toISOString(),
  overrides: {},
  customProducts: [],
  hiddenIds: [],
});

const textLimits = { name: 120, description: 600, material: 80, finish: 80 } as const;
type TextField = keyof typeof textLimits;
const textFields = Object.keys(textLimits) as TextField[];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function cleanText(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, limit);
}

export function validProductId(value: unknown): value is string {
  return typeof value === 'string' && productIdPattern.test(value) && !Object.hasOwn(Object.prototype, value);
}

function cleanDimensions(value: unknown): Product['dimensions'] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const label = cleanText(entry.label, 40);
    const size = Number(entry.value);
    return label && Number.isFinite(size) && size > 0 && size <= 10_000 ? [{ label, value: size }] : [];
  }).slice(0, PRODUCT_LIMITS.dimensions);
}

/** Ambil hanya field yang valid; dipakai untuk override parsial. */
function cleanPartial(input: Record<string, unknown>): Partial<Product> {
  const product: Partial<Product> = {};
  for (const field of textFields) {
    const text = cleanText(input[field], textLimits[field]);
    if (text) product[field] = text;
  }
  if (typeof input.category === 'string') {
    product.category = (productCategories as string[]).includes(input.category) ? input.category as Category : fallbackCategory;
  }
  const image = sanitizeImageSrc(input.image, '');
  if (image) product.image = image;
  const dimensions = cleanDimensions(input.dimensions);
  if (dimensions.length) product.dimensions = dimensions;
  return product;
}

/** Validasi ketat satu produk lengkap (dipakai form editor dan API). */
export function validateProduct(input: unknown): { ok: true; data: Product } | { ok: false; error: string } {
  if (!isRecord(input)) return { ok: false, error: 'Data produk tidak valid.' };
  if (!validProductId(input.id)) return { ok: false, error: 'Kode SKU harus 2–32 karakter: huruf, angka, "-" atau "_".' };
  const partial = cleanPartial(input);
  if (!partial.name) return { ok: false, error: 'Nama produk wajib diisi.' };
  if (!partial.image) return { ok: false, error: 'Gambar wajib berupa URL yang valid (/images/…, unggahan CMS, atau https).' };
  if (!partial.dimensions) return { ok: false, error: 'Isi minimal satu ukuran (label dan angka lebih dari 0).' };
  return {
    ok: true,
    data: {
      id: input.id,
      name: partial.name,
      category: partial.category ?? fallbackCategory,
      description: partial.description ?? partial.name,
      image: partial.image,
      material: partial.material ?? '-',
      finish: partial.finish ?? '-',
      dimensions: partial.dimensions,
    },
  };
}

export function validateAndNormalizeProductsCms(input: unknown):
  { ok: true; data: ProductsCmsConfig } | { ok: false; error: string } {
  if (!isRecord(input) || input.version !== 1) {
    return { ok: false, error: 'Format konten produk harus menggunakan versi 1.' };
  }
  const data = emptyProductsCms();
  if (typeof input.updatedAt === 'string' && Number.isFinite(Date.parse(input.updatedAt))) {
    data.updatedAt = new Date(input.updatedAt).toISOString();
  }
  if (isRecord(input.overrides)) {
    for (const [id, value] of Object.entries(input.overrides)) {
      if (!validProductId(id) || !isRecord(value)) continue;
      const partial = cleanPartial(value);
      if (Object.keys(partial).length) data.overrides[id] = partial;
    }
  }
  if (Array.isArray(input.customProducts)) {
    const seen = new Set<string>();
    for (const value of input.customProducts.slice(0, PRODUCT_LIMITS.custom)) {
      const product = validateProduct(value);
      if (product.ok && !seen.has(product.data.id)) {
        seen.add(product.data.id);
        data.customProducts.push(product.data);
      }
    }
  }
  if (Array.isArray(input.hiddenIds)) data.hiddenIds = [...new Set(input.hiddenIds.filter(validProductId))];
  return { ok: true, data };
}

/** Katalog bawaan + override CMS + SKU baru. Data dasar tidak pernah diubah atau dihapus. */
export function mergeProductsCatalog(
  baseProducts: readonly Product[],
  cmsConfig: ProductsCmsConfig,
  options: { includeHidden?: boolean } = {},
): Product[] {
  const baseIds = new Set(baseProducts.map(({ id }) => id));
  const merged = [
    ...baseProducts.map((product) => Object.hasOwn(cmsConfig.overrides, product.id)
      ? { ...product, ...cmsConfig.overrides[product.id], id: product.id }
      : product),
    ...cmsConfig.customProducts.filter(({ id }) => !baseIds.has(id)),
  ];
  if (options.includeHidden) return merged;
  const hidden = new Set(cmsConfig.hiddenIds);
  return merged.filter(({ id }) => !hidden.has(id));
}
