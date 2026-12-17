import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';

// Rute Astro memakai impor tanpa ekstensi; tambahkan ".ts" agar Node bisa memuat handler aslinya.
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    try { return await next(specifier, context); }
    catch (error) {
      if (specifier.startsWith('.')) return next(specifier + '.ts', context);
      throw error;
    }
  }
`));

const { DELETE } = await import('../src/pages/api/cms/upload.ts');
const { createCmsSession } = await import('../src/lib/cms-auth.ts');
const { DEFAULT_HOMEPAGE_CONFIG } = await import('../src/lib/homepage-defaults.ts');
const { deleteHomepageImage, referencesMedia, writeHomepageConfig } = await import('../src/lib/homepage-store.ts');
const { resetCmsProductOverride, upsertCmsProduct } = await import('../src/lib/products-store.ts');
const { upsertCmsArticle, deleteCmsArticle } = await import('../src/lib/articles-store.ts');
const { products } = await import('../src/data/products.ts');

const originalDirectory = process.cwd();
const environmentKeys = [
  'CMS_GITHUB_TOKEN', 'CMS_GITHUB_REPO', 'CMS_GITHUB_BRANCH', 'CMS_GITHUB_PATH',
  'CMS_ADMIN_USER', 'CMS_ADMIN_PASSWORD', 'CMS_SESSION_SECRET', 'VERCEL', 'NODE_ENV',
];
let workspace;

before(async () => {
  environmentKeys.forEach((key) => delete process.env[key]);
  workspace = await mkdtemp(join(tmpdir(), 'linkmanekin-media-'));
  process.chdir(workspace);
  await mkdir('public/uploads/homepage', { recursive: true });
});

after(async () => {
  process.chdir(originalDirectory);
  await rm(workspace, { recursive: true, force: true });
});

const file = (name) => join('public/uploads/homepage', name);
const exists = (name) => access(file(name)).then(() => true, () => false);

function remove(filename, { signedIn = true, origin = 'https://jualmanekin.com' } = {}) {
  const url = new URL('https://jualmanekin.com/api/cms/upload?filename=' + encodeURIComponent(filename));
  const token = signedIn ? createCmsSession('admin') : undefined;
  return DELETE({
    url,
    request: new Request(url, { method: 'DELETE', headers: { origin } }),
    cookies: { get: () => (token ? { value: token } : undefined) },
  });
}

test('reference matching compares whole image paths', () => {
  const url = '/api/cms/media/foto.jpg';
  assert.equal(referencesMedia({ a: [{ image: url }] }, url), true);
  assert.equal(referencesMedia(['https://jualmanekin.com' + url + '?v=2'], url), true);
  assert.equal(referencesMedia({ image: url + 'x', other: '/api/cms/media/a-foto.jpg' }, url), false);
});

test('DELETE removes unused uploads and rejects bad requests', async () => {
  await writeFile(file('bebas.jpg'), 'x');
  assert.equal((await remove('bebas.jpg', { signedIn: false })).status, 401);
  assert.equal((await remove('bebas.jpg', { origin: 'https://example.test' })).status, 403);
  assert.equal((await remove('../homepage.json')).status, 400);
  assert.equal(await exists('bebas.jpg'), true);
  assert.equal((await remove('bebas.jpg')).status, 200);
  assert.equal(await exists('bebas.jpg'), false);
  assert.equal((await remove('bebas.jpg')).status, 404);
  await assert.rejects(deleteHomepageImage('bebas.jpg'), { status: 404 });
});

test('DELETE blocks images still used by the homepage, products or articles', async () => {
  for (const name of ['beranda.webp', 'produk.webp', 'artikel.webp']) await writeFile(file(name), 'x');
  const homepage = structuredClone(DEFAULT_HOMEPAGE_CONFIG);
  homepage.lookbook.items[0].image = '/api/cms/media/beranda.webp';
  await writeHomepageConfig(homepage);
  await upsertCmsProduct({ ...products[0], image: '/api/cms/media/produk.webp' });
  await upsertCmsArticle({
    slug: 'uji-media', title: 'Uji', category: 'Retail Display', excerpt: 'Ringkas.', intro: 'Intro.',
    datePublished: '2026-12-17T09:00:00+07:00', image: '/api/cms/media/artikel.webp',
    sections: [{ heading: 'Bab', paragraphs: ['Isi.'], bullets: [] }], relatedLinks: [],
  }, { isNew: true, published: false });

  for (const name of ['beranda.webp', 'produk.webp', 'artikel.webp']) {
    assert.equal((await remove(name)).status, 409, name);
    assert.equal(await exists(name), true, name);
  }

  await writeHomepageConfig(structuredClone(DEFAULT_HOMEPAGE_CONFIG));
  await resetCmsProductOverride(products[0].id);
  await deleteCmsArticle('uji-media');
  for (const name of ['beranda.webp', 'produk.webp', 'artikel.webp']) {
    assert.equal((await remove(name)).status, 200, name);
  }
});

test('GitHub mode deletes through the Contents API with sha and branch', async (t) => {
  Object.assign(process.env, { CMS_GITHUB_TOKEN: 'token', CMS_GITHUB_REPO: 'test/media', CMS_GITHUB_BRANCH: 'editorial' });
  t.after(() => environmentKeys.forEach((key) => delete process.env[key]));
  const responses = [
    Response.json({ sha: 'old' }), new Response(null, { status: 409 }),
    Response.json({ sha: 'fresh' }), Response.json({}),
  ];
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), method: init.method, body: init.body && JSON.parse(init.body) });
    return responses.shift();
  });
  await deleteHomepageImage('lama.png');
  assert.deepEqual(requests.map(({ method }) => method), ['GET', 'DELETE', 'GET', 'DELETE']);
  assert.ok(requests[0].url.endsWith('/contents/public/uploads/homepage/lama.png?ref=editorial'));
  assert.equal(requests[3].body.sha, 'fresh');
  assert.equal(requests[3].body.branch, 'editorial');
});
