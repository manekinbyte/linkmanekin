import assert from 'node:assert/strict';
import test from 'node:test';
import { fitWithin, MAX_SOURCE_BYTES, prepareUpload, shrinkToLimit, SHRINK_STEPS } from '../src/lib/image-shrink.ts';

const limit = 2 * 1024 * 1024;

test('fitWithin menjaga rasio dan tidak memperbesar', () => {
  assert.deepEqual(fitWithin(4000, 3000, 2400), { width: 2400, height: 1800 });
  assert.deepEqual(fitWithin(3000, 4000, 2000), { width: 1500, height: 2000 });
  assert.deepEqual(fitWithin(800, 600, 2400), { width: 800, height: 600 });
});

test('shrinkToLimit berhenti pada langkah pertama yang muat', async () => {
  const calls = [];
  const blob = await shrinkToLimit({ width: 6000, height: 4000 }, limit, async (width, height, quality) => {
    calls.push([width, height, quality]);
    return { size: calls.length === 1 ? limit + 1 : limit };
  });
  assert.equal(blob.size, limit);
  assert.deepEqual(calls, [[2400, 1600, 0.86], [2000, 1333, 0.82]]);
});

test('shrinkToLimit mengembalikan null bila tidak ada hasil yang muat', async () => {
  let calls = 0;
  const blob = await shrinkToLimit({ width: 6000, height: 4000 }, limit, async () => {
    calls += 1;
    return null;
  });
  assert.equal(blob, null);
  assert.equal(calls, SHRINK_STEPS.length);
});

test('prepareUpload meneruskan berkas kecil apa adanya dan menolak sumber raksasa', async () => {
  const small = { name: 'kecil.jpg', size: limit };
  assert.equal(await prepareUpload(small, limit), small);
  await assert.rejects(prepareUpload({ name: 'raksasa.jpg', size: MAX_SOURCE_BYTES + 1 }, limit), /25 MiB/);
});
