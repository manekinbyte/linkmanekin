import type { APIRoute } from 'astro';
import { cmsError, cmsJson, requireCmsUser } from '../../../lib/cms-auth';
import { validateAndNormalizeHomepageConfig } from '../../../lib/homepage-schema';
import { getHomepageStoreMode, listCmsMediaOptions, readHomepageConfigStrict, writeHomepageConfig } from '../../../lib/homepage-store';
import { hasImageAsset, imageAsset } from '../../../lib/images';
import { readProductsCatalog } from '../../../lib/products-store';

export const prerender = false;

async function productOptions() {
  const catalog = await readProductsCatalog({ includeHidden: true });
  return catalog.map(({ id, name, category, image }) => ({ id, name, category, image }));
}

export const GET: APIRoute = async (context) => {
  const error = requireCmsUser(context);
  if (error) return error;

  let config, products, mediaLibrary;
  try {
    [config, products, mediaLibrary] = await Promise.all([readHomepageConfigStrict(), productOptions(), listCmsMediaOptions()]);
  } catch {
    return cmsError('Gagal memuat konten beranda.', 502);
  }
  const mediaPreviews = Object.fromEntries(mediaLibrary.filter(hasImageAsset).map(path => [path, imageAsset(path).src]));
  return cmsJson({ ok: true, mode: getHomepageStoreMode(), config, products, mediaLibrary, mediaPreviews });
};

export const PUT: APIRoute = async (context) => {
  const error = requireCmsUser(context, true);
  if (error) return error;

  let input: unknown;
  try {
    input = await context.request.json();
  } catch {
    return cmsError('Data beranda harus berupa JSON yang valid.', 400);
  }

  const productIds = (await productOptions()).map(({ id }) => id);
  const parsed = validateAndNormalizeHomepageConfig(input, { productIds });
  if (!parsed.ok) return cmsError(parsed.error, 400);

  try {
    const config = await writeHomepageConfig({ ...parsed.data, updatedAt: new Date().toISOString() });
    return cmsJson({ ok: true, config, updatedAt: config.updatedAt });
  } catch {
    return cmsError('Gagal menyimpan perubahan beranda.', 500);
  }
};
