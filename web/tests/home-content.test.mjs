import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getHomeContent, homeMedia } from '../src/store/home/homeContent.ts';

const catalog = JSON.parse(await readFile(new URL('../src/store/catalog.sample.json', import.meta.url), 'utf8'));
test('Home reads the shared catalog without changing collections or commerce identities', () => {
  const before = JSON.stringify(catalog);
  const edit = getHomeContent(catalog);
  assert.equal(JSON.stringify(catalog), before);
  assert.equal(edit.aesthetics.length, 5);
  assert.equal(edit.collections, catalog.collections);
  assert.deepEqual(edit.aesthetics.map(a => a.slug), catalog.aesthetics.map(a => a.slug));
  for (const product of [...edit.arrivals, ...edit.bestSellers]) {
    assert.equal(catalog.products.find(p => p.slug === product.slug), product);
  }
});
test('New arrivals and best sellers use existing flags, never invented rankings', () => {
  const edit = getHomeContent(catalog);
  assert.deepEqual(edit.arrivals, catalog.products.filter(p => p.isNew).slice(0, 4));
  assert.deepEqual(edit.bestSellers, catalog.products.filter(p => p.bestSeller).slice(0, 4));
});
test('Home features the new Drop 01 preview picks without claiming any sales', () => {
  const edit = getHomeContent(catalog);
  assert.deepEqual(edit.featured, catalog.products.filter(p => p.featured).slice(0, 4));
  assert.ok(edit.featured.every(p => p.isPreview && !p.bestSeller));
});

test('Home derives supported aesthetic destinations from the current catalog', () => {
  const edit = getHomeContent(catalog);
  for (const aesthetic of edit.aesthetics) {
    const url = new URL(aesthetic.href, 'https://example.test');
    const collection = url.searchParams.get('collection');
    const slug = url.searchParams.get('aesthetic');
    assert.equal(url.pathname, '/shop');
    assert.ok(catalog.products.some(p => collection ? p.collection === collection : p.aesthetic === slug));
  }
});
test('Home does not synthesize an Occult aesthetic absent from the source catalog', () => {
  assert.equal(getHomeContent(catalog).aesthetics.some(a => a.slug === 'occult'), false);
});
test('Home handles an empty catalog without synthesizing product cards', () => {
  const edit = getHomeContent({ latestCollection: '', aesthetics: [], collections: [], products: [] });
  assert.equal(edit.latest, undefined);
  assert.deepEqual(edit.arrivals, []);
  assert.deepEqual(edit.bestSellers, []);
});
test('All replaceable Home campaign image references exist', async () => {
  for (const file of [homeMedia.hero, homeMedia.editorial, ...Object.values(homeMedia.aesthetics)]) {
    const url = file.startsWith('/') ? new URL(`../public${file}`, import.meta.url) : new URL(`../src/store/assets/${file}`, import.meta.url);
    assert.ok((await readFile(url)).length > 0);
  }
});
