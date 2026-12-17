import { articles, type Article } from '../data/articles.ts';
import {
  ARTICLE_LIMITS,
  emptyArticlesCms,
  mergeArticlesCatalog,
  publishProblem,
  validateAndNormalizeArticlesCms,
  validateArticle,
  validSlug,
  type ArticlesCmsConfig,
} from './articles-schema.ts';
import { CmsInputError, createJsonStore } from './cms-storage.ts';

export * from './articles-schema.ts';

const configPath = 'src/data/articles-cms.json';

function check(input: unknown): ArticlesCmsConfig {
  const result = validateAndNormalizeArticlesCms(input);
  if (!result.ok) throw new CmsInputError(result.error);
  return result.data;
}

const store = createJsonStore<ArticlesCmsConfig>({
  localPath: configPath,
  githubPath: () => configPath,
  message: 'chore(cms): update journal articles',
  parse: (contents) => check(JSON.parse(contents)),
  fallback: emptyArticlesCms,
});

export const readArticlesCmsConfig = () => store.read();
export const readArticlesCmsConfigStrict = () => store.readStrict();

export async function readArticlesCatalog(options: { includeDrafts?: boolean } = {}): Promise<Article[]> {
  return mergeArticlesCatalog(articles, await store.read(), options);
}

export async function readArticleBySlug(slug: string): Promise<Article | null> {
  if (!validSlug(slug)) return null;
  return (await readArticlesCatalog()).find((article) => article.slug === slug) ?? null;
}

export async function writeArticlesCmsConfig(config: ArticlesCmsConfig): Promise<ArticlesCmsConfig> {
  return store.write({ ...check(config), updatedAt: new Date().toISOString() });
}

function change(mutate: (current: ArticlesCmsConfig) => void): Promise<ArticlesCmsConfig> {
  return store.update((current) => {
    const next = structuredClone(current);
    mutate(next);
    next.updatedAt = new Date().toISOString();
    return next;
  });
}

const isBase = (slug: string) => articles.some((article) => article.slug === slug);

function setHidden(config: ArticlesCmsConfig, slug: string, hide: boolean) {
  const hidden = new Set(config.hiddenSlugs);
  if (hide) hidden.add(slug);
  else hidden.delete(slug);
  config.hiddenSlugs = [...hidden];
}

export async function upsertCmsArticle(
  input: unknown,
  options: { isNew?: boolean; originalSlug?: string; published?: boolean } = {},
): Promise<ArticlesCmsConfig> {
  const result = validateArticle(input);
  if (!result.ok) throw new CmsInputError(result.error);
  const article = { ...result.data, dateModified: new Date().toISOString() };
  const original = options.isNew ? article.slug : options.originalSlug || article.slug;

  return change((config) => {
    const inCustom = (slug: string) => config.customArticles.some((entry) => entry.slug === slug);
    if (!options.isNew && !isBase(original) && !inCustom(original)) throw new CmsInputError('Artikel tidak ditemukan.', 404);
    if (!options.isNew && isBase(original) && article.slug !== original) {
      throw new CmsInputError('Slug artikel bawaan dikunci agar tautan yang sudah terindeks tidak rusak.');
    }
    if ((options.isNew || article.slug !== original) && (isBase(article.slug) || inCustom(article.slug))) {
      throw new CmsInputError('Slug sudah dipakai artikel lain.', 409);
    }

    const published = options.published ?? !config.hiddenSlugs.includes(original);
    const problem = published ? publishProblem(article) : '';
    if (problem) throw new CmsInputError(problem);

    if (isBase(article.slug)) {
      config.overrides[article.slug] = article;
    } else {
      const index = config.customArticles.findIndex((entry) => entry.slug === original);
      if (index !== -1) config.customArticles[index] = article;
      else if (config.customArticles.length >= ARTICLE_LIMITS.custom) throw new CmsInputError('Batas artikel baru tercapai.');
      else config.customArticles.push(article);
    }
    if (original !== article.slug) setHidden(config, original, false);
    setHidden(config, article.slug, !published);
  });
}

export async function setArticleVisibility(slug: string, published: boolean): Promise<ArticlesCmsConfig> {
  return change((config) => {
    const article = mergeArticlesCatalog(articles, config, { includeDrafts: true }).find((entry) => entry.slug === slug);
    if (!article) throw new CmsInputError('Artikel tidak ditemukan.', 404);
    const problem = published ? publishProblem(article) : '';
    if (problem) throw new CmsInputError(problem);
    setHidden(config, slug, !published);
  });
}

/** Artikel buatan CMS dihapus; artikel bawaan hanya disembunyikan. */
export async function deleteCmsArticle(slug: string): Promise<ArticlesCmsConfig> {
  return change((config) => {
    if (isBase(slug)) return setHidden(config, slug, true);
    if (!config.customArticles.some((entry) => entry.slug === slug)) throw new CmsInputError('Artikel tidak ditemukan.', 404);
    config.customArticles = config.customArticles.filter((entry) => entry.slug !== slug);
    setHidden(config, slug, false);
  });
}
