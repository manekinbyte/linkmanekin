import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuote, whatsappUrl, withAdsRef } from '../src/lib/quote.mjs';
const catalog = [
  { id: 'SP-01', name: 'The Sprinter' },
  { id: 'DR-01', name: 'The Atelier' },
];
const input = {
  business: 'Atelier & Co',
  city: 'Tangerang',
  notes: 'Logo A+B?',
  items: [
    { id: 'SP-01', quantity: 3, finish: 'Matte Noir' },
    { id: 'DR-01', quantity: 2, finish: 'Raw Linen' },
  ],
};
test('multi-item quote preserves business, quantities, finish and notes in encoded URL', () => {
  const message = buildQuote(input, catalog);
  assert.match(message, /SP-01 — The Sprinter\n  3 unit · Matte Noir/);
  assert.match(message, /DR-01 — The Atelier\n  2 unit · Raw Linen/);
  const url = new URL(whatsappUrl(message, '6281234567890'));
  assert.equal(url.pathname, '/6281234567890');
  assert.equal(url.searchParams.get('text'), message);
  assert.match(message, /Logo A\+B\?/);
});
test('rejects unknown products, missing business, empty cart and invalid quantities', () => {
  assert.throws(() => buildQuote({ ...input, business: ' ' }, catalog));
  assert.throws(() => buildQuote({ ...input, items: [] }, catalog));
  assert.throws(() =>
    buildQuote(
      { ...input, items: [{ id: 'bad', quantity: 1, finish: 'Noir' }] },
      catalog,
    ),
  );
  for (const quantity of [0, -1, 1.5, 'oops', Infinity, 10000])
    assert.throws(() =>
      buildQuote(
        { ...input, items: [{ id: 'SP-01', quantity, finish: 'Noir' }] },
        catalog,
      ),
    );
});
test('chooses a contact when number is absent and rejects malformed configured numbers', () => {
  assert.equal(new URL(whatsappUrl('Halo')).pathname, '/');
  for (const phone of ['+62812', 'javascript:alert(1)', '08123456789', '123'])
    assert.throws(() => whatsappUrl('Halo', phone));
});

test('withAdsRef appends the last 8 characters of gclid to a WhatsApp link message', () => {
  const url = withAdsRef(whatsappUrl('Halo, tanya manekin & harga', '6285139148009'), 'Cj0KCQiAabc12345678');
  const parsed = new URL(url);
  assert.equal(parsed.pathname, '/6285139148009');
  assert.equal(parsed.searchParams.get('text'), 'Halo, tanya manekin & harga\nRef Iklan: 12345678');
});

test('withAdsRef keeps the link unchanged without gclid or when a ref already exists', () => {
  const plain = whatsappUrl('Halo', '6285139148009');
  assert.equal(withAdsRef(plain, undefined), plain);
  const tagged = whatsappUrl('Halo\n[Ref Iklan: abcdefgh]', '6285139148009');
  assert.equal(withAdsRef(tagged, 'zzzz12345678'), tagged);
});

test('withAdsRef gives a greeting to a WhatsApp link that has no message', () => {
  const url = withAdsRef('https://wa.me/6285139148009', 'abc12345678');
  assert.equal(new URL(url).searchParams.get('text'), 'Halo Link Manekin, saya ingin bertanya.\nRef Iklan: 12345678');
});
