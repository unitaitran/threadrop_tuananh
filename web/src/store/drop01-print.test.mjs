import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Real archived print20 handoff; the current mockup35 must never inherit it.
const catalog = JSON.parse(await readFile(new URL('../../../scripts/fixtures/drop01-v3-print-catalog.json', import.meta.url), 'utf8'));
const current = JSON.parse(await readFile(new URL('./catalog.sample.json', import.meta.url), 'utf8'));
const folders = { dark: 'dark', 'occult-witchy': 'occult', grunge: 'grunge', y2k: 'y2k', anime: 'anime-inspired' };

test('all 20 previews map both shirt colors to private print files without changing legacy artwork or commerce', () => {
  assert.equal(catalog.products.length, 20);
  const paths = new Set();
  for (const p of catalog.products) {
    assert.deepEqual(Object.keys(p.artworkFiles ?? {}).sort(), ['Black', 'White'], p.slug);
    for (const color of ['Black', 'White']) {
      const expected = `data/print-artwork/artwork_print/${folders[p.aesthetic]}/${p.slug}_${color.toLowerCase()}-shirt.png`;
      assert.equal(p.artworkFiles[color], expected);
      paths.add(expected);
    }
    assert.equal(p.artwork, `/drop01-v3/artwork/${p.slug}.png`, 'legacy editorial artwork stays compatible');
    assert.equal(p.commerceSlug, null);
    assert.equal(p.isPreview, true);
    assert.deepEqual(p.sizes, []);
  }
  assert.equal(paths.size, 40);
});

test('all 35 current designs remain distinct mockup-only previews, not legacy print orders', () => {
  assert.equal(current.products.length, 35);
  const legacy = new Set(catalog.products.map(p => p.slug));
  for (const p of current.products) {
    assert.equal(legacy.has(p.slug), false);
    assert.equal(p.artworkFiles, undefined);
    assert.equal(p.artwork, undefined);
    assert.equal(p.commerceSlug, null);
    assert.equal(p.isPreview, true);
    assert.deepEqual(p.sizes, []);
  }
});
