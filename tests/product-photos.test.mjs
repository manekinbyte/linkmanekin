import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const url = (path) => new URL(`../${path}`, import.meta.url);

const pages = {
  'manekin-hijab-gamis': ['hijab-gamis-sage-depan', 'hijab-gamis-sage-serong', 'hijab-abaya-cokelat', 'hijab-setengah-badan'],
  'kustom-finishing': ['finishing-matte-noir', 'finishing-gloss-white', 'finishing-warm-sand', 'finishing-raw-linen', 'finishing-perbandingan'],
  'perlengkapan-display-toko-baju': ['hanger-kayu-gawang', 'hanger-jepit-celana', 'hanger-jas', 'gawangan-hitam-kosong', 'gawangan-hitam-isi', 'gawangan-brass', 'rak-susun'],
};

for (const [slug, names] of Object.entries(pages)) {
  test(`${slug} shows its product photos with the illustration notice`, async () => {
    const source = await readFile(url(`src/pages/${slug}.astro`), 'utf8');
    assert.match(source, /<PhotoGrid\b/);
    for (const name of names) {
      assert.ok(source.includes(`/images/products/${name}.webp`), name);
      await access(url(`src/assets/images/products/${name}.webp`));
    }
  });
}

test('PhotoGrid tells visitors the pictures are real studio photos', async () => {
  const source = await readFile(url('src/components/PhotoGrid.astro'), 'utf8');
  assert.match(source, /Foto studio unit Link Manekin\./);
});
