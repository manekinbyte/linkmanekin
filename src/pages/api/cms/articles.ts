import type { APIRoute } from 'astro';
import { articles as baseArticles } from '../../../data/articles';
import {
  deleteCmsArticle,
  mergeArticlesCatalog,
  readArticlesCmsConfigStrict,
  setArticleVisibility,
  upsertCmsArticle,
  validateAndNormalizeArticlesCms,
  writeArticlesCmsConfig,
  type ArticlesCmsConfig,
} from '../../../lib/articles-store';
import { handleCms, readCmsBody } from '../../../lib/cms-api';
import { cmsJson, requireCmsUser } from '../../../lib/cms-auth';
import { CmsInputError } from '../../../lib/cms-storage';

export const prerender = false;

function payload(cms: ArticlesCmsConfig) {
  return cmsJson({
    ok: true,
    articles: mergeArticlesCatalog(baseArticles, cms, { includeDrafts: true }),
    baseSlugs: baseArticles.map(({ slug }) => slug),
    hiddenSlugs: cms.hiddenSlugs,
    cms,
  });
}

export const GET: APIRoute = async (context) => {
  const error = requireCmsUser(context);
  if (error) return error;
  return handleCms('Gagal memuat artikel.', async () => payload(await readArticlesCmsConfigStrict()));
};

const save: APIRoute = async (context) => {
  const error = requireCmsUser(context, true);
  if (error) return error;
  return handleCms('Gagal menyimpan artikel.', async () => {
    const body = await readCmsBody(context.request);
    if (body.cms !== undefined) {
      const restored = validateAndNormalizeArticlesCms(body.cms);
      if (!restored.ok) throw new CmsInputError(restored.error);
      return payload(await writeArticlesCmsConfig(restored.data));
    }
    const published = typeof body.published === 'boolean' ? body.published : undefined;
    if (body.article === undefined) {
      if (typeof body.slug !== 'string' || published === undefined) throw new CmsInputError('Tidak ada perubahan yang diminta.');
      return payload(await setArticleVisibility(body.slug, published));
    }
    return payload(await upsertCmsArticle(body.article, {
      published,
      isNew: body.isNew === true,
      originalSlug: typeof body.originalSlug === 'string' ? body.originalSlug : undefined,
    }));
  });
};

export const POST = save;
export const PUT = save;

export const DELETE: APIRoute = async (context) => {
  const error = requireCmsUser(context, true);
  if (error) return error;
  return handleCms('Gagal menghapus artikel.', async () => {
    const slug = context.url.searchParams.get('slug');
    if (!slug) throw new CmsInputError('Slug artikel wajib disertakan.');
    return payload(await deleteCmsArticle(slug));
  });
};
