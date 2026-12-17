import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const pages = [
  {
    slug: 'grosir-manekin',
    title: 'Grosir & Supplier Manekin Indonesia',
    heading: 'Supplier & Grosir Manekin untuk Toko, Brand dan Reseller',
    description: 'Supplier manekin untuk butik, brand fashion dan reseller. Pesan satuan atau volume besar, pilih finishing dan pengiriman seluruh Indonesia.',
    cta: 'Minta Penawaran Grosir via WhatsApp',
  },
  {
    slug: 'manekin-full-body',
    title: 'Jual Manekin Full Body Pria & Wanita',
    heading: 'Jual Manekin Full Body untuk Display Toko Fashion',
    description: 'Pilihan manekin full body pria dan wanita untuk butik dan toko fashion. Pilih pose, ukuran dan finishing. Tanya harga via WhatsApp.',
    cta: 'Cek Harga & Model Full Body',
  },
  {
    slug: 'jual-manekin-tangerang',
    title: 'Jual Manekin Tangerang & Jabodetabek',
    heading: 'Toko Manekin Tangerang – Melayani Jakarta dan Jabodetabek',
    description: 'Cari toko manekin di Tangerang? Pilih manekin pria, wanita dan perlengkapan display. Kunjungan workshop dengan janji temu. Hubungi WA.',
    cta: 'Cek Produk & Jadwalkan Kunjungan',
  },
  {
    slug: 'manekin-hijab-gamis',
    title: 'Jual Manekin Hijab & Gamis untuk Butik',
    heading: 'Jual Manekin Hijab dan Gamis untuk Butik Muslim',
    description: 'Pilih manekin untuk display hijab, gamis, abaya dan butik muslim. Konsultasikan pose, proporsi, finishing dan kebutuhan unit via WhatsApp.',
    cta: 'Minta Rekomendasi Manekin Butik',
  },
];

for (const page of pages) {
  test(`${page.slug} is a prerendered buying page with dedicated metadata and CTA`, async () => {
    const source = await read(`src/pages/${page.slug}.astro`);
    assert.match(source, /export const prerender = true;/);
    const layout = source.match(/<Layout\s+([^>]+)>/)?.[1];
    assert.ok(layout);
    assert.equal(layout.match(/\btitle="([^"]+)"/)?.[1], page.title);
    assert.doesNotMatch(layout, /\| Link Manekin/);
    assert.equal(layout.match(/\bdescription="([^"]+)"/)?.[1], page.description);
    assert.match(layout, /breadcrumbs=\{breadcrumbs\}/);
    assert.ok(source.includes(`href: '/${page.slug}/'`));
    assert.deepEqual([...source.matchAll(/<h1>([^<]+)<\/h1>/g)].map((match) => match[1]), [page.heading]);
    assert.match(source, /'@type': 'FAQPage'/);
    assert.match(source, /<script type="application\/ld\+json" set:html=\{faqSchema\}/);
    assert.match(source, /<details>\s*<summary>\{question\}<\/summary>\s*<p>\{answer\}<\/p>/);
    const message = source.match(/https:\/\/wa\.me\/6285139148009\?text=\$\{encodeURIComponent\(("[^"]+")\)\}/)?.[1];
    assert.ok(message && JSON.parse(message).startsWith('Halo Link Manekin,'));
    if (page.slug === 'grosir-manekin') {
      for (const field of ['Nama perusahaan', 'Jenis manekin', 'Jumlah unit', 'Finishing', 'Kota pengiriman']) {
        assert.ok(JSON.parse(message).includes(`\n${field}:`), field);
      }
    }
    assert.ok(source.includes(`href={whatsapp} target="_blank" rel="noopener noreferrer">${page.cta}</a>`));
    assert.doesNotMatch(source, /813-8989-6052|62813|856-7840-534|628567840534/);
  });
}

test('sitemap includes all buying routes and uses an ISO date computed at build time', async () => {
  const source = await read('src/pages/sitemap.xml.ts');
  const staticPages = source.match(/const staticPages = \[([\s\S]*?)\];/)?.[1];
  assert.ok(staticPages);
  for (const { slug } of pages) assert.ok(staticPages.includes(`'/${slug}/'`), slug);
  assert.match(source, /const lastmod = new Date\(\)\.toISOString\(\)\.slice\(0, 10\);/);
  assert.doesNotMatch(source, /2026-10-06/);
});

test('footer and catalog link directly to all buying pages', async () => {
  const paths = ['src/components/Footer.astro', 'src/pages/katalog.astro'];
  const sources = await Promise.all(paths.map(read));
  for (const [index, source] of sources.entries()) {
    for (const { slug } of pages) assert.ok(source.includes(`href="/${slug}/"`), `${paths[index]} → ${slug}`);
  }
});
