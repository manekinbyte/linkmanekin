import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { articles } from '../src/data/articles.ts';
import { products } from '../src/data/products.ts';
import {
  deleteCmsArticle,
  mergeArticlesCatalog,
  readArticleBySlug,
  readArticlesCatalog,
  setArticleVisibility,
  slugify,
  upsertCmsArticle,
  validateAndNormalizeArticlesCms,
} from '../src/lib/articles-store.ts';
import { DEFAULT_HOMEPAGE_CONFIG } from '../src/lib/homepage-defaults.ts';
import { validateAndNormalizeHomepageConfig } from '../src/lib/homepage-schema.ts';
import { readHomepageConfig, writeHomepageConfig } from '../src/lib/homepage-store.ts';
import {
  deleteOrHideCmsProduct,
  mergeProductsCatalog,
  readProductsCatalog,
  readProductsCmsConfig,
  resetCmsProductOverride,
  upsertCmsProduct,
  validateAndNormalizeProductsCms,
  validateProduct,
} from '../src/lib/products-store.ts';

// Setiap berkas test berjalan di proses sendiri; tulis ke folder sementara, bukan ke data repo.
const originalDirectory = process.cwd();
const githubKeys = ['CMS_GITHUB_TOKEN', 'CMS_GITHUB_REPO', 'CMS_GITHUB_BRANCH', 'CMS_GITHUB_PATH'];
let workspace;

before(async () => {
  githubKeys.forEach((key) => delete process.env[key]);
  workspace = await mkdtemp(join(tmpdir(), 'linkmanekin-cms-'));
  process.chdir(workspace);
});

after(async () => {
  process.chdir(originalDirectory);
  await rm(workspace, { recursive: true, force: true });
});

const sample = () => ({
  id: 'NEW-001',
  name: 'Manekin Baru',
  category: 'Casual',
  description: 'SKU tambahan dari CMS.',
  image: '/api/cms/media/manekin-baru.webp',
  material: 'Fiberglass',
  finish: 'Matte Sand',
  dimensions: [{ label: 'Height', value: 170 }],
});

const story = (overrides = {}) => ({
  slug: 'artikel-baru',
  title: 'Artikel Baru',
  category: 'Retail Display',
  excerpt: 'Ringkasan.',
  intro: 'Intro artikel.',
  datePublished: '2026-12-17T09:00:00+07:00',
  image: '/api/cms/media/cover.webp',
  sections: [{ heading: 'Bab satu', paragraphs: ['Isi.'], bullets: ['Poin'] }],
  relatedLinks: [{ href: '/katalog/', label: 'Katalog' }],
  ...overrides,
});

test('a clean checkout serves the base catalog and journal unchanged', async () => {
  for (const [file, key] of [['products-cms', 'customProducts'], ['articles-cms', 'customArticles']]) {
    const committed = JSON.parse(await readFile(new URL(`../src/data/${file}.json`, import.meta.url), 'utf8'));
    assert.equal(committed.version, 1);
    assert.ok(Array.isArray(committed[key]));
  }
  assert.deepEqual(await readProductsCatalog(), products);
  assert.deepEqual(await readArticlesCatalog(), articles);
  assert.ok(products.length >= 101);
  for (const product of products) assert.equal(validateProduct(product).ok, true, product.id);
});

test('product validation blocks bad IDs, unsafe images and unknown categories', () => {
  for (const id of ['', 'x', 'a b', '../etc', '__proto__', 'constructor', 'a'.repeat(33)]) {
    assert.equal(validateProduct({ ...sample(), id }).ok, false, id);
  }
  for (const image of ['javascript:alert(1)', 'data:image/svg+xml,x', '//evil.test/a.png', '/images/../admin', '/admin/x.png']) {
    assert.equal(validateProduct({ ...sample(), image }).ok, false, image);
  }
  assert.equal(validateProduct({ ...sample(), dimensions: [] }).ok, false);
  const result = validateProduct({
    ...sample(),
    category: 'Tidak Ada',
    extra: 'buang',
    dimensions: Array.from({ length: 20 }, () => ({ label: 'H', value: '12' })),
  });
  assert.ok(result.ok);
  assert.equal(result.data.category, 'Display & Kepala');
  assert.equal(result.data.dimensions.length, 8);
  assert.equal(result.data.extra, undefined);
  assert.equal(validateAndNormalizeProductsCms({ version: 2 }).ok, false);
});

test('merging keeps every base SKU and never mutates the source data', () => {
  const snapshot = JSON.stringify(products);
  const config = validateAndNormalizeProductsCms({
    version: 1,
    overrides: { [products[0].id]: { name: 'Nama Baru', image: 'javascript:alert(1)' } },
    customProducts: [sample(), { ...sample(), id: products[1].id }],
    hiddenIds: [products[2].id],
  }).data;
  const all = mergeProductsCatalog(products, config, { includeHidden: true });
  assert.equal(all.length, products.length + 1);
  assert.equal(all[0].name, 'Nama Baru');
  assert.equal(all[0].image, products[0].image);
  assert.equal(all[1].name, products[1].name);
  assert.equal(mergeProductsCatalog(products, config).length, products.length);
  assert.equal(JSON.stringify(products), snapshot);
});

test('product create, edit, hide, restore and delete persist; base SKUs are only hidden', async () => {
  await upsertCmsProduct(sample(), { isNew: true });
  await assert.rejects(upsertCmsProduct(sample(), { isNew: true }), /sudah dipakai/);
  await assert.rejects(upsertCmsProduct({ ...sample(), id: products[0].id.toLowerCase() }, { isNew: true }), /sudah dipakai/);
  await upsertCmsProduct({ ...sample(), name: 'Sudah Diedit' });
  assert.equal((await readProductsCatalog()).at(-1).name, 'Sudah Diedit');

  const base = products[0];
  let config = await upsertCmsProduct({ ...base, finish: 'Gold' });
  assert.deepEqual(config.overrides[base.id], { finish: 'Gold' });
  config = await upsertCmsProduct(base);
  assert.equal(config.overrides[base.id], undefined);

  await deleteOrHideCmsProduct(base.id, 'delete');
  assert.ok(!(await readProductsCatalog()).some(({ id }) => id === base.id));
  assert.ok((await readProductsCatalog({ includeHidden: true })).some(({ id }) => id === base.id));
  await deleteOrHideCmsProduct(base.id, 'restore');
  await deleteOrHideCmsProduct('NEW-001', 'delete');
  assert.deepEqual(await readProductsCatalog(), products);
  await assert.rejects(deleteOrHideCmsProduct('NOPE-1', 'hide'), /tidak ditemukan/);
});

test('resetting an override restores the base SKU and rejects unknown or custom SKUs', async () => {
  const [base] = products;
  await upsertCmsProduct({ ...base, name: 'Nama Sementara', dimensions: [{ label: 'Tinggi', value: 150 }] });
  await deleteOrHideCmsProduct(base.id, 'hide');
  const config = await resetCmsProductOverride(base.id);
  assert.equal(config.overrides[base.id], undefined);
  assert.deepEqual(config.hiddenIds, [base.id], 'status tampil tidak ikut direset');
  assert.deepEqual((await readProductsCatalog({ includeHidden: true }))[0], base);
  await deleteOrHideCmsProduct(base.id, 'restore');
  await assert.rejects(resetCmsProductOverride('NOPE-1'), { status: 404, message: 'Produk bawaan tidak ditemukan.' });
  await assert.rejects(resetCmsProductOverride('NEW-001'), /tidak ditemukan/);
  assert.deepEqual((await readProductsCmsConfig()).overrides, {});
});

test('the public catalog renders live CMS data on demand', async () => {
  const source = await readFile(new URL('../src/pages/katalog.astro', import.meta.url), 'utf8');
  assert.match(source, /export const prerender = false;/);
  assert.match(source, /await readProductsCatalog\(\)/);
  assert.match(source, /catalogProducts=\{liveProducts\}/);
  assert.doesNotMatch(source, /101 (STUDIO|foto)/);
});

test('spec drawer only calls SVG artwork an illustration', async () => {
  const read = (path) => readFile(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const [drawer, script] = await Promise.all([read('components/SpecDrawer.astro'), read('scripts/showroom.ts')]);
  assert.match(drawer, /id="spec-note"/);
  assert.doesNotMatch(drawer, /ilustrasi/i);
  assert.match(script, /endsWith\('\.svg'\)/);
  assert.match(script, /illustration \? 'Ilustrasi' : 'Foto'/);
  assert.match(script, /Visual ini adalah ilustrasi kategori/);
  assert.doesNotMatch(script, /Visual adalah ilustrasi koleksi/);
});

test('concurrent product writes do not overwrite each other', async () => {
  await Promise.all([1, 2, 3].map((number) =>
    upsertCmsProduct({ ...sample(), id: `PAR-${number}` }, { isNew: true })));
  assert.equal((await readProductsCatalog()).length, products.length + 3);
  for (const number of [1, 2, 3]) await deleteOrHideCmsProduct(`PAR-${number}`, 'delete');
});

test('a corrupted CMS file is never silently overwritten, and visitors still get the base catalog', async () => {
  await mkdir('src/data', { recursive: true });
  await writeFile('src/data/products-cms.json', '{rusak');
  assert.deepEqual(await readProductsCatalog(), products);
  await assert.rejects(upsertCmsProduct(sample(), { isNew: true }));
  assert.equal(await readFile('src/data/products-cms.json', 'utf8'), '{rusak');
  await rm('src/data/products-cms.json');
});

test('article validation rejects unsafe slugs and strips unsafe links and images', () => {
  assert.equal(slugify('Étalase Butik: 5 Tips!'), 'etalase-butik-5-tips');
  const config = validateAndNormalizeArticlesCms({
    version: 1,
    customArticles: [
      story({ slug: '../admin' }),
      story({
        image: 'javascript:alert(1)',
        ogImage: 'data:text/html,x',
        relatedLinks: [{ href: 'javascript:alert(1)', label: 'x' }, { href: '/kontak/', label: 'Kontak' }],
      }),
    ],
    hiddenSlugs: ['Bad Slug', 'ok-slug'],
  }).data;
  assert.equal(config.customArticles.length, 1);
  const [article] = config.customArticles;
  assert.equal(article.image, '/images/photos/mannequin-muse.webp');
  assert.equal(article.ogImage, article.image);
  assert.deepEqual(article.relatedLinks, [{ href: '/kontak/', label: 'Kontak' }]);
  assert.deepEqual(config.hiddenSlugs, ['ok-slug']);
  assert.deepEqual(mergeArticlesCatalog(articles, config).slice(1), articles);
});

test('drafts stay private until published, then resolve by slug', async () => {
  await upsertCmsArticle(story(), { isNew: true, published: false });
  assert.equal(await readArticleBySlug('artikel-baru'), null);
  assert.equal((await readArticlesCatalog({ includeDrafts: true })).length, articles.length + 1);
  await setArticleVisibility('artikel-baru', true);
  assert.equal((await readArticleBySlug('artikel-baru')).title, 'Artikel Baru');
  assert.equal((await readArticlesCatalog())[0].slug, 'artikel-baru');
  await assert.rejects(upsertCmsArticle(story(), { isNew: true }), /sudah dipakai/);
  await assert.rejects(
    upsertCmsArticle(story({ slug: 'kosong', sections: [] }), { isNew: true, published: true }),
    /minimal satu bab/,
  );
  await upsertCmsArticle(story({ slug: 'slug-baru' }), { originalSlug: 'artikel-baru' });
  assert.equal(await readArticleBySlug('artikel-baru'), null);
  assert.ok(await readArticleBySlug('slug-baru'));
  await deleteCmsArticle('slug-baru');
  assert.deepEqual(await readArticlesCatalog(), articles);
});

test('base articles can be edited or unpublished but never deleted or re-slugged', async () => {
  const [base] = articles;
  await upsertCmsArticle({ ...base, title: 'Judul Revisi' }, { originalSlug: base.slug });
  assert.equal((await readArticleBySlug(base.slug)).title, 'Judul Revisi');
  await assert.rejects(upsertCmsArticle({ ...base, slug: 'pindah' }, { originalSlug: base.slug }), /dikunci/);
  await deleteCmsArticle(base.slug);
  assert.equal(await readArticleBySlug(base.slug), null);
  assert.equal((await readArticlesCatalog({ includeDrafts: true })).length, articles.length);
  await setArticleVisibility(base.slug, true);
  assert.ok(await readArticleBySlug(base.slug));
  assert.equal(await readArticleBySlug('../../etc/passwd'), null);
});

test('custom featured SKUs survive storage without loosening default validation', async () => {
  const seed = structuredClone(DEFAULT_HOMEPAGE_CONFIG);
  seed.catalog.featuredProductIds = ['NEW-001', 'CS-02', '<script>'];
  assert.deepEqual(validateAndNormalizeHomepageConfig(seed).data.catalog.featuredProductIds, ['CS-02']);
  assert.deepEqual(
    validateAndNormalizeHomepageConfig(seed, { productIds: ['NEW-001'] }).data.catalog.featuredProductIds,
    ['NEW-001', 'CS-02'],
  );
  await writeHomepageConfig(seed);
  assert.deepEqual((await readHomepageConfig()).catalog.featuredProductIds, ['NEW-001', 'CS-02']);
});

test('GitHub mode re-reads and re-applies a product change after a SHA conflict', async (t) => {
  process.env.CMS_GITHUB_TOKEN = 'token';
  process.env.CMS_GITHUB_REPO = 'test/catalog';
  t.after(() => githubKeys.forEach((key) => delete process.env[key]));
  const file = (hiddenIds, sha) => Response.json({
    sha,
    encoding: 'base64',
    content: Buffer.from(JSON.stringify({ version: 1, hiddenIds })).toString('base64'),
  });
  const bodies = [];
  const responses = [file([], 'old'), new Response(null, { status: 409 }), file(['SP-02'], 'fresh'), Response.json({})];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.ok(String(url).includes('/src/data/products-cms.json'));
    if (init.body) bodies.push(JSON.parse(init.body));
    return responses.shift();
  });
  const saved = await deleteOrHideCmsProduct('SP-01', 'hide');
  assert.deepEqual(saved.hiddenIds, ['SP-02', 'SP-01']);
  assert.deepEqual(bodies.map((body) => body.sha), ['old', 'fresh']);
});

test('every mutating CMS endpoint keeps authentication and same-origin checks', async () => {
  const read = (name) => readFile(new URL(`../src/pages/api/cms/${name}.ts`, import.meta.url), 'utf8');
  for (const name of ['products', 'articles', 'homepage', 'reset', 'upload']) {
    const source = await read(name);
    const mutations = source.match(/export const (PUT|POST|DELETE): APIRoute|const save: APIRoute/g) ?? [];
    assert.equal((source.match(/requireCmsUser\(context, true\)/g) ?? []).length, mutations.length, name);
  }
});
