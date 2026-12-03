import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { filterProducts } from './catalog.ts';

const catalog = JSON.parse(await readFile(new URL('./catalog.sample.json', import.meta.url), 'utf8'));
test('official Drop 01 publishes exactly 35 non-orderable previews in five collections', () => {
  assert.equal(catalog.products.length, 35);
  assert.equal(catalog.aesthetics.length, 5);
  assert.equal(catalog.collections.length, 5);
  assert.deepEqual(catalog.aesthetics.map(a => a.slug), ['dark', 'cute', 'grunge', 'y2k', 'anime-inspired']);
  for (const collection of catalog.collections) {
    assert.equal(catalog.products.filter(p => p.collection === collection.slug).length, 7);
  }
  for (const p of catalog.products) {
    assert.equal(p.commerceSlug, null);
    assert.equal(p.isPreview, true);
    assert.equal(p.priceFrom, { Tee: 29, Longsleeve: 39, Hoodie: 54 }[p.type]);
    assert.equal(p.colors.length, 1, 'only the approved mockup color');
    assert.deepEqual(p.sizes, [], 'no unverified sizes');
    assert.ok(p.description);
    assert.equal(p.artwork, undefined, 'never attach unrelated v3 print files');
    assert.equal(p.image, p.imagesByColor[p.colors[0].name]);
    assert.equal(p.bestSeller, false);
  }
});

test('preview search finds names, collection labels and slogans from the shared catalog', () => {
  for (const product of catalog.products) {
    for (const q of [product.name, product.slogan, catalog.collections.find(c => c.slug === product.collection).name]) {
      assert.ok(filterProducts(catalog.products, { q }).some(p => p.slug === product.slug), `${product.slug}: ${q}`);
    }
  }
});
