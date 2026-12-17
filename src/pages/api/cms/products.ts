import type { APIRoute } from 'astro';
import { products as baseProducts } from '../../../data/products';
import { handleCms, readCmsBody } from '../../../lib/cms-api';
import { cmsJson, requireCmsUser } from '../../../lib/cms-auth';
import { CmsInputError } from '../../../lib/cms-storage';
import { readHomepageConfigStrict, updateHomepageConfig } from '../../../lib/homepage-store';
import {
  deleteOrHideCmsProduct,
  getProductsStoreMode,
  mergeProductsCatalog,
  productCategories,
  readProductsCmsConfigStrict,
  resetCmsProductOverride,
  upsertCmsProduct,
  validateAndNormalizeProductsCms,
  writeProductsCmsConfig,
  type ProductsCmsConfig,
} from '../../../lib/products-store';

export const prerender = false;

function payload(cms: ProductsCmsConfig, extra: object = {}) {
  return cmsJson({
    ok: true,
    mode: getProductsStoreMode(),
    products: mergeProductsCatalog(baseProducts, cms, { includeHidden: true }),
    baseIds: baseProducts.map(({ id }) => id),
    categories: productCategories,
    cms,
    ...extra,
  });
}

async function setFeatured(id: string, featured: boolean) {
  const cms = await readProductsCmsConfigStrict();
  if (!mergeProductsCatalog(baseProducts, cms, { includeHidden: true }).some((product) => product.id === id)) {
    throw new CmsInputError('Produk tidak ditemukan.', 404);
  }
  const homepage = await updateHomepageConfig((config) => {
    const ids = config.catalog.featuredProductIds.filter((entry) => entry !== id);
    if (featured) ids.push(id);
    if (!ids.length) throw new CmsInputError('Beranda memerlukan minimal satu produk unggulan.');
    return { ...config, updatedAt: new Date().toISOString(), catalog: { ...config.catalog, featuredProductIds: ids } };
  });
  return payload(cms, { featuredProductIds: homepage.catalog.featuredProductIds });
}

export const GET: APIRoute = async (context) => {
  const error = requireCmsUser(context);
  if (error) return error;
  return handleCms('Gagal memuat katalog produk.', async () => {
    const [cms, homepage] = await Promise.all([readProductsCmsConfigStrict(), readHomepageConfigStrict()]);
    return payload(cms, { featuredProductIds: homepage.catalog.featuredProductIds });
  });
};

export const POST: APIRoute = async (context) => {
  const error = requireCmsUser(context, true);
  if (error) return error;
  return handleCms('Gagal menyimpan produk.', async () => {
    const body = await readCmsBody(context.request);
    return payload(await upsertCmsProduct(body.product, { isNew: body.isNew === true }));
  });
};

export const PUT: APIRoute = async (context) => {
  const error = requireCmsUser(context, true);
  if (error) return error;
  return handleCms('Gagal memperbarui katalog.', async () => {
    const body = await readCmsBody(context.request);
    if (body.cms !== undefined) {
      const restored = validateAndNormalizeProductsCms(body.cms);
      if (!restored.ok) throw new CmsInputError(restored.error);
      return payload(await writeProductsCmsConfig(restored.data));
    }
    if (typeof body.id !== 'string') throw new CmsInputError('Kode SKU wajib disertakan.');
    if (typeof body.featured === 'boolean') return setFeatured(body.id, body.featured);
    if (typeof body.hidden === 'boolean') {
      return payload(await deleteOrHideCmsProduct(body.id, body.hidden ? 'hide' : 'restore'));
    }
    if (body.resetOverride === true) return payload(await resetCmsProductOverride(body.id));
    throw new CmsInputError('Tidak ada perubahan yang diminta.');
  });
};

export const DELETE: APIRoute = async (context) => {
  const error = requireCmsUser(context, true);
  if (error) return error;
  return handleCms('Gagal menghapus produk.', async () => {
    const id = context.url.searchParams.get('id');
    if (!id) throw new CmsInputError('Kode SKU wajib disertakan.');
    return payload(await deleteOrHideCmsProduct(id, 'delete'));
  });
};
