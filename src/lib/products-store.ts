import { products, type Product } from '../data/products.ts';
import { CmsInputError, createJsonStore } from './cms-storage.ts';
import {
  emptyProductsCms,
  mergeProductsCatalog,
  PRODUCT_LIMITS,
  validateAndNormalizeProductsCms,
  validateProduct,
  type ProductsCmsConfig,
} from './products-schema.ts';

export * from './products-schema.ts';

const configPath = 'src/data/products-cms.json';

function check(input: unknown): ProductsCmsConfig {
  const result = validateAndNormalizeProductsCms(input);
  if (!result.ok) throw new CmsInputError(result.error);
  return result.data;
}

const store = createJsonStore<ProductsCmsConfig>({
  localPath: configPath,
  githubPath: () => configPath,
  message: 'chore(cms): update product catalog',
  parse: (contents) => check(JSON.parse(contents)),
  fallback: emptyProductsCms,
});

export const getProductsStoreMode = () => store.mode();
export const readProductsCmsConfig = () => store.read();
export const readProductsCmsConfigStrict = () => store.readStrict();

export async function readProductsCatalog(options: { includeHidden?: boolean } = {}): Promise<Product[]> {
  return mergeProductsCatalog(products, await store.read(), options);
}

export async function writeProductsCmsConfig(config: ProductsCmsConfig): Promise<ProductsCmsConfig> {
  return store.write({ ...check(config), updatedAt: new Date().toISOString() });
}

function change(mutate: (current: ProductsCmsConfig) => void): Promise<ProductsCmsConfig> {
  return store.update((current) => {
    const next = structuredClone(current);
    mutate(next);
    next.updatedAt = new Date().toISOString();
    return next;
  });
}

const exists = (config: ProductsCmsConfig, id: string) =>
  products.some((product) => product.id === id) || config.customProducts.some((product) => product.id === id);

export async function upsertCmsProduct(input: unknown, options: { isNew?: boolean } = {}): Promise<ProductsCmsConfig> {
  const result = validateProduct(input);
  if (!result.ok) throw new CmsInputError(result.error);
  const product = result.data;

  return change((config) => {
    const taken = [...products, ...config.customProducts]
      .some(({ id }) => id.toLowerCase() === product.id.toLowerCase());
    if (options.isNew && taken) throw new CmsInputError(`Kode SKU ${product.id} sudah dipakai.`, 409);

    const base = products.find(({ id }) => id === product.id);
    if (base) {
      // Simpan selisihnya saja agar pembaruan data dasar tetap mengalir.
      const difference = Object.fromEntries(Object.entries(product).filter(([key, value]) =>
        key !== 'id' && JSON.stringify(value) !== JSON.stringify(base[key as keyof Product])));
      if (Object.keys(difference).length) config.overrides[product.id] = difference;
      else delete config.overrides[product.id];
      return;
    }

    const index = config.customProducts.findIndex(({ id }) => id === product.id);
    if (index !== -1) config.customProducts[index] = product;
    else if (!options.isNew) throw new CmsInputError('Produk tidak ditemukan.', 404);
    else if (config.customProducts.length >= PRODUCT_LIMITS.custom) throw new CmsInputError('Batas produk baru tercapai.');
    else config.customProducts.push(product);
  });
}

/** Buang suntingan CMS pada SKU bawaan; status tersembunyi/unggulan tidak disentuh. */
export async function resetCmsProductOverride(id: string): Promise<ProductsCmsConfig> {
  if (!products.some((product) => product.id === id)) throw new CmsInputError('Produk bawaan tidak ditemukan.', 404);
  return change((config) => {
    delete config.overrides[id];
  });
}

export async function deleteOrHideCmsProduct(id: string, mode: 'hide' | 'restore' | 'delete'): Promise<ProductsCmsConfig> {
  return change((config) => {
    if (!exists(config, id)) throw new CmsInputError('Produk tidak ditemukan.', 404);
    const isBase = products.some((product) => product.id === id);
    const hidden = new Set(config.hiddenIds);
    // SKU bawaan hanya bisa disembunyikan, tidak pernah dihapus.
    if (mode === 'delete' && !isBase) {
      config.customProducts = config.customProducts.filter((product) => product.id !== id);
      hidden.delete(id);
    } else if (mode === 'restore') {
      hidden.delete(id);
    } else {
      hidden.add(id);
    }
    config.hiddenIds = [...hidden];
  });
}
