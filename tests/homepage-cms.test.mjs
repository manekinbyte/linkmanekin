import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { DEFAULT_HOMEPAGE_CONFIG } from '../src/lib/homepage-defaults.ts';
import { imageExtension, readHomepageConfig, writeHomepageConfig } from '../src/lib/homepage-store.ts';
import {
  HOMEPAGE_LIMITS,
  sanitizeHref,
  sanitizeImageSrc,
  validateAndNormalizeHomepageConfig,
} from '../src/lib/homepage-schema.ts';
import {
  createCmsSession,
  loginRetryAfter,
  recordCmsLogin,
  verifyCmsCredentials,
  verifyCmsSession,
  verifySameOrigin,
} from '../src/lib/cms-auth.ts';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const freshConfig = () => structuredClone(DEFAULT_HOMEPAGE_CONFIG);

test('default seed reproduces the typed homepage and survives normalization', async () => {
  const seed = JSON.parse(await read('../src/data/homepage.json'));
  assert.deepEqual(seed, DEFAULT_HOMEPAGE_CONFIG);
  assert.deepEqual(validateAndNormalizeHomepageConfig(seed), { ok: true, data: seed });
  assert.deepEqual(seed.catalog.featuredProductIds, ['SP-01', 'SP-02', 'CS-01', 'CS-02']);
  assert.equal(seed.lookbook.items.length, 8);
  assert.equal(seed.journal.articleCount, 3);
  assert.equal(seed.announcement.enabled, false);
  assert.ok(Object.values(seed.sections).every(Boolean));
});

test('normalization validates version and sections, limits collections and drops unknown data', () => {
  assert.equal(validateAndNormalizeHomepageConfig(null).ok, false);
  assert.equal(validateAndNormalizeHomepageConfig({ version: 2 }).ok, false);
  assert.equal(validateAndNormalizeHomepageConfig({ ...freshConfig(), hero: [] }).ok, false);
  const seed = freshConfig();
  seed.extra = 'discard';
  seed.hero.featuredCards = Array.from({ length: 20 }, () => seed.hero.featuredCards[0]);
  seed.journal.articleCount = 999;
  seed.catalog.featuredProductIds = ['CS-02', 'fake', 'SP-01', 'CS-02'];
  seed.finishing.swatches[0].tone = 'unknown';
  seed.manifesto.links = [];
  seed.studio.intro = 'a'.repeat(10000);
  const result = validateAndNormalizeHomepageConfig(seed);
  assert.ok(result.ok);
  assert.equal(result.data.extra, undefined);
  assert.equal(result.data.hero.featuredCards.length, HOMEPAGE_LIMITS.heroCards);
  assert.equal(result.data.journal.articleCount, 6);
  assert.deepEqual(result.data.catalog.featuredProductIds, ['CS-02', 'SP-01']);
  assert.equal(result.data.finishing.swatches[0].tone, DEFAULT_HOMEPAGE_CONFIG.finishing.swatches[0].tone);
  assert.deepEqual(result.data.manifesto.links, DEFAULT_HOMEPAGE_CONFIG.manifesto.links);
  assert.equal(result.data.studio.intro.length, 1500);
  seed.catalog.featuredProductIds = ['fake'];
  seed.journal.articleCount = -3;
  const fallback = validateAndNormalizeHomepageConfig(seed);
  assert.deepEqual(fallback.data.catalog.featuredProductIds, DEFAULT_HOMEPAGE_CONFIG.catalog.featuredProductIds);
  assert.equal(fallback.data.journal.articleCount, 1);
});

test('unsafe URL schemes, network paths and image traversal fall back in CMS content', () => {
  const bad = [
    'javascript:alert(1)', 'data:text/html,hi', 'vbscript:msgbox(1)', '//example.test/x',
    '/\\example.test/x', 'java\nscript:alert(1)', 'https://user@example.test/',
  ];
  for (const value of bad) {
    assert.equal(sanitizeHref(value, '/safe/'), '/safe/', value);
    assert.equal(sanitizeImageSrc(value, '/images/safe.webp'), '/images/safe.webp', value);
  }
  assert.equal(sanitizeHref('#catalog', '/'), '#catalog');
  assert.equal(sanitizeHref('https://example.test/page', '/'), 'https://example.test/page');
  assert.equal(sanitizeImageSrc('/api/cms/media/preview.png', ''), '/api/cms/media/preview.png');
  assert.equal(sanitizeImageSrc('/images/%2e%2e/admin/', ''), '');
  assert.equal(sanitizeImageSrc('/admin/', ''), '');
  const seed = freshConfig();
  seed.hero.primaryCta.href = 'javascript:alert(1)';
  seed.lookbook.items[0].image = 'data:image/svg+xml,test';
  seed.social.instagram.embedUrl = 'https://example.test/';
  const result = validateAndNormalizeHomepageConfig(seed);
  assert.ok(result.ok);
  assert.equal(result.data.hero.primaryCta.href, DEFAULT_HOMEPAGE_CONFIG.hero.primaryCta.href);
  assert.equal(result.data.lookbook.items[0].image, DEFAULT_HOMEPAGE_CONFIG.lookbook.items[0].image);
  assert.equal(result.data.social.instagram.embedUrl, DEFAULT_HOMEPAGE_CONFIG.social.instagram.embedUrl);
});

test('production authentication fails closed, signs sessions and rejects tampering and expiry', t => {
  const env = {
    VERCEL: '1',
    CMS_ADMIN_USER: 'editor',
    CMS_SESSION_SECRET: 'cms-test-session-secret',
  };
  const keys = [...Object.keys(env), 'CMS_ADMIN_PASSWORD'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, env);
  delete process.env.CMS_ADMIN_PASSWORD;
  assert.equal(verifyCmsCredentials('editor', 'manekin-admin-dev'), false);
  process.env.CMS_ADMIN_PASSWORD = 'cms-test-password';
  assert.equal(verifyCmsCredentials('editor', 'cms-test-password'), true);
  assert.equal(verifyCmsCredentials('editor', 'wrong'), false);
  assert.equal(verifyCmsCredentials('admin', 'cms-test-password'), false);
  const token = createCmsSession('editor');
  const [payload, signature] = token.split('.');
  assert.equal(verifyCmsSession(token), 'editor');
  assert.equal(verifyCmsSession(payload + '.' + (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)), null);
  assert.equal(verifyCmsSession('A' + token), null);
  t.mock.method(Date, 'now', () => 13 * 3600000 + new Date().getTime());
  assert.equal(verifyCmsSession(token), null);
});

test('login limiter isolates IPs, expires entries and resets on success', t => {
  let now = 4000000;
  t.mock.method(Date, 'now', () => now);
  const ip = '192.0.2.15';
  for (let attempt = 0; attempt < 10; attempt++) {
    assert.equal(loginRetryAfter(ip), 0);
    recordCmsLogin(ip, false);
  }
  assert.equal(loginRetryAfter(ip), 900);
  assert.equal(loginRetryAfter('192.0.2.16'), 0);
  recordCmsLogin(ip, true);
  assert.equal(loginRetryAfter(ip), 0);
  for (let attempt = 0; attempt < 10; attempt++) recordCmsLogin(ip, false);
  now += 900001;
  assert.equal(loginRetryAfter(ip), 0);
});

test('CSRF checks require a matching Origin or Referer', () => {
  const request = headers => new Request('https://jualmanekin.com/api/cms/homepage', { method: 'PUT', headers });
  assert.equal(verifySameOrigin(request({ origin: 'https://jualmanekin.com' })), true);
  assert.equal(verifySameOrigin(request({ referer: 'https://jualmanekin.com/admin/' })), true);
  assert.equal(verifySameOrigin(request({ origin: 'https://example.test', referer: 'https://jualmanekin.com/' })), false);
  assert.equal(verifySameOrigin(request({})), false);
});

test('image signature checking accepts four image types and rejects active formats', () => {
  for (const [bytes, expected] of [
    [Buffer.from('ffd8ff', 'hex'), 'jpg'],
    [Buffer.from('89504e470d0a1a0a', 'hex'), 'png'],
    [Buffer.from('RIFF\0\0\0\0WEBP'), 'webp'],
    [Buffer.from('\0\0\0\0ftypavif'), 'avif'],
    [Buffer.from('\0\0\0\0ftypavis'), 'avif'],
    [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), null],
    [Buffer.from('<script>alert(1)</script>'), null],
    [Buffer.from('RIFF'), null],
  ]) assert.equal(imageExtension(bytes), expected);
});

test('GitHub config writes retry with a fresh SHA and immediately update the homepage cache', async t => {
  const githubEnv = {
    CMS_GITHUB_REPO: 'test/homepage',
    CMS_GITHUB_TOKEN: 'cms-test-token',
    CMS_GITHUB_BRANCH: 'editorial',
    CMS_GITHUB_PATH: 'content/homepage.json',
  };
  const previous = Object.fromEntries(Object.keys(githubEnv).map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, githubEnv);
  const requests = [];
  const responses = [
    new Response(null, { status: 404 }),
    Response.json({ sha: 'old' }),
    new Response(null, { status: 409 }),
    Response.json({ sha: 'fresh' }),
    Response.json({ content: {} }),
  ];
  const mock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), method: init.method, body: init.body && JSON.parse(init.body) });
    return responses.shift();
  });
  assert.deepEqual(await readHomepageConfig(), DEFAULT_HOMEPAGE_CONFIG);
  const edit = freshConfig();
  edit.hero.titleLine1 = 'Judul baru';
  await writeHomepageConfig(edit);
  assert.equal((await readHomepageConfig()).hero.titleLine1, 'Judul baru');
  assert.equal(mock.mock.callCount(), 5);
  const endpoint = 'https://api.github.com/repos/test/homepage/contents/content/homepage.json';
  assert.deepEqual(requests.map(({ method, url }) => [method, url]), [
    ['GET', endpoint + '?ref=editorial'],
    ['GET', endpoint + '?ref=editorial'],
    ['PUT', endpoint],
    ['GET', endpoint + '?ref=editorial'],
    ['PUT', endpoint],
  ]);
  assert.equal(requests[2].body.sha, 'old');
  assert.equal(requests[4].body.sha, 'fresh');
  assert.equal(requests[4].body.branch, 'editorial');
  assert.equal(JSON.parse(Buffer.from(requests[4].body.content, 'base64').toString()).hero.titleLine1, 'Judul baru');
});

test('only CMS-driven pages, admin and CMS APIs render on demand, with crawler isolation', async () => {
  const pages = await readdir(new URL('../src/pages/', import.meta.url), { recursive: true });
  const dynamic = [];
  for (const path of pages.map(path => path.replaceAll('\\', '/')).filter(path => /\.(astro|ts)$/.test(path))) {
    if (/export\s+const\s+prerender\s*=\s*false\b/.test(await read('../src/pages/' + path))) dynamic.push(path);
  }
  assert.deepEqual(dynamic.sort(), [
    'admin/index.astro', 'api/cms/articles.ts', 'api/cms/homepage.ts', 'api/cms/login.ts', 'api/cms/logout.ts',
    'api/cms/media/[filename].ts', 'api/cms/products.ts', 'api/cms/reset.ts', 'api/cms/upload.ts',
    'artikel/[slug].astro', 'artikel/index.astro', 'index.astro', 'katalog.astro', 'sitemap.xml.ts',
  ]);
  const robots = await read('../public/robots.txt');
  assert.match(robots, /^Disallow:\s*\/admin\s*$/m);
  assert.match(robots, /^Disallow:\s*\/api\/\s*$/m);
  const admin = await read('../src/pages/admin/index.astro');
  assert.match(admin, /name="robots"\s+content="noindex, nofollow"/);
  assert.doesNotMatch(admin, /import .*Layout\.astro/);
});
