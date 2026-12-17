import type { Article } from '../data/articles.ts';
import { sanitizeHref, sanitizeImageSrc } from './homepage-schema.ts';
import { cleanText, isRecord } from './products-schema.ts';

export type ArticlesCmsConfig = {
  version: 1;
  updatedAt: string;
  overrides: Record<string, Article>;
  customArticles: Article[];
  hiddenSlugs: string[];
};

export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ARTICLE_LIMITS = { slug: 120, sections: 20, paragraphs: 20, bullets: 20, links: 8, custom: 500 } as const;
const fallbackImage = '/images/photos/mannequin-muse.webp';

export const emptyArticlesCms = (): ArticlesCmsConfig => ({
  version: 1,
  updatedAt: new Date(0).toISOString(),
  overrides: {},
  customArticles: [],
  hiddenSlugs: [],
});

export function validSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= ARTICLE_LIMITS.slug && slugPattern.test(value) &&
    !Object.hasOwn(Object.prototype, value);
}

export function slugify(value: string): string {
  return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, ARTICLE_LIMITS.slug).replace(/^-+|-+$/g, '');
}

function textList(value: unknown, limit: number, length: number): string[] {
  return Array.isArray(value) ? value.map((item) => cleanText(item, length)).filter(Boolean).slice(0, limit) : [];
}

function isoDate(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)) ? value : fallback;
}

export function displayDate(iso: string): string {
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })
    .format(new Date(iso));
}

export function validateArticle(input: unknown): { ok: true; data: Article } | { ok: false; error: string } {
  if (!isRecord(input)) return { ok: false, error: 'Data artikel tidak valid.' };
  const title = cleanText(input.title, 160);
  if (!title) return { ok: false, error: 'Judul artikel wajib diisi.' };
  if (!validSlug(input.slug)) return { ok: false, error: 'Slug hanya boleh huruf kecil, angka, dan tanda hubung (maks. 120).' };

  const sections = (Array.isArray(input.sections) ? input.sections : []).flatMap((section) => {
    if (!isRecord(section)) return [];
    const heading = cleanText(section.heading, 200);
    const paragraphs = textList(section.paragraphs, ARTICLE_LIMITS.paragraphs, 3000);
    const bullets = textList(section.bullets, ARTICLE_LIMITS.bullets, 500);
    if (!heading && !paragraphs.length && !bullets.length) return [];
    return [{ heading, paragraphs, ...(bullets.length ? { bullets } : {}) }];
  }).slice(0, ARTICLE_LIMITS.sections);

  const relatedLinks = (Array.isArray(input.relatedLinks) ? input.relatedLinks : []).flatMap((link) => {
    if (!isRecord(link)) return [];
    const href = sanitizeHref(link.href, '');
    const label = cleanText(link.label, 120);
    return href && label ? [{ href, label }] : [];
  }).slice(0, ARTICLE_LIMITS.links);

  const intro = cleanText(input.intro, 1500);
  const image = sanitizeImageSrc(input.image, fallbackImage);
  const datePublished = isoDate(input.datePublished, new Date().toISOString());

  return {
    ok: true,
    data: {
      slug: input.slug,
      category: cleanText(input.category, 60) || 'Jurnal',
      title,
      excerpt: cleanText(input.excerpt, 400) || intro.slice(0, 200),
      date: cleanText(input.date, 40) || displayDate(datePublished),
      datePublished,
      dateModified: isoDate(input.dateModified, datePublished),
      readingTime: cleanText(input.readingTime, 30) || '3 menit',
      image,
      imageAlt: cleanText(input.imageAlt, 200) || title,
      ogImage: sanitizeImageSrc(input.ogImage, image),
      intro,
      relatedLinks,
      sections,
    },
  };
}

/** Syarat tambahan sebelum artikel boleh tayang. */
export function publishProblem(article: Article): string {
  if (!article.excerpt) return 'Isi ringkasan atau intro sebelum menayangkan artikel.';
  if (!article.sections.length) return 'Tambahkan minimal satu bab sebelum menayangkan artikel.';
  if (article.sections.some((section) => !section.heading || !(section.paragraphs.length || section.bullets?.length))) {
    return 'Setiap bab perlu judul dan isi.';
  }
  return '';
}

export function validateAndNormalizeArticlesCms(input: unknown):
  { ok: true; data: ArticlesCmsConfig } | { ok: false; error: string } {
  if (!isRecord(input) || input.version !== 1) {
    return { ok: false, error: 'Format konten artikel harus menggunakan versi 1.' };
  }
  const data = emptyArticlesCms();
  data.updatedAt = isoDate(input.updatedAt, data.updatedAt);
  if (isRecord(input.overrides)) {
    for (const [slug, value] of Object.entries(input.overrides)) {
      const article = validateArticle(value);
      if (validSlug(slug) && article.ok) data.overrides[slug] = { ...article.data, slug };
    }
  }
  if (Array.isArray(input.customArticles)) {
    const seen = new Set<string>();
    for (const value of input.customArticles.slice(0, ARTICLE_LIMITS.custom)) {
      const article = validateArticle(value);
      if (article.ok && !seen.has(article.data.slug)) {
        seen.add(article.data.slug);
        data.customArticles.push(article.data);
      }
    }
  }
  if (Array.isArray(input.hiddenSlugs)) data.hiddenSlugs = [...new Set(input.hiddenSlugs.filter(validSlug))];
  return { ok: true, data };
}

/** Artikel baru (terbaru dulu) di depan, disusul artikel bawaan dengan urutan aslinya. */
export function mergeArticlesCatalog(
  baseArticles: readonly Article[],
  cmsConfig: ArticlesCmsConfig,
  options: { includeDrafts?: boolean } = {},
): Article[] {
  const baseSlugs = new Set(baseArticles.map(({ slug }) => slug));
  const custom = cmsConfig.customArticles
    .filter(({ slug }) => !baseSlugs.has(slug))
    .sort((a, b) => Date.parse(b.datePublished) - Date.parse(a.datePublished));
  const merged = [
    ...custom,
    ...baseArticles.map((article) => Object.hasOwn(cmsConfig.overrides, article.slug)
      ? cmsConfig.overrides[article.slug]
      : article),
  ];
  if (options.includeDrafts) return merged;
  const hidden = new Set(cmsConfig.hiddenSlugs);
  return merged.filter(({ slug }) => !hidden.has(slug));
}
