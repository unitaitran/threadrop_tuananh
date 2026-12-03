import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const origin = process.env.LOA_API || 'http://127.0.0.1:5083';
const output = new URL('../../audit/fix/loA/', import.meta.url);
await mkdir(output, { recursive: true });
const raw = {};
for (const endpoint of ['health', 'filters', 'collections', 'catalog', 'products']) {
  raw[endpoint] = JSON.parse(execFileSync('curl', ['-fsS', `${origin}/api/${endpoint}`], { encoding: 'utf8' }));
}
assert.deepEqual([...raw.filters.aesthetics].sort(), ['Dark', 'Cute', 'Grunge', 'Y2K', 'Anime-inspired'].sort());
assert.equal(raw.collections.length, 5);
assert.ok(raw.collections.every(c => c.count === 7));
assert.equal(raw.catalog.products.length, 35);
const types = {};
for (const p of raw.catalog.products) {
  assert.equal(p.priceFrom, { Tee: 29, Longsleeve: 39, Hoodie: 54 }[p.type]);
  assert.equal(p.isPreview, true);
  assert.equal(p.commerceSlug, null);
  assert.deepEqual(p.sizes, []);
  types[p.type] = (types[p.type] ?? 0) + 1;
}
assert.deepEqual(raw.products, [], 'commerce API stays empty; no sellable preview');
const summary = { origin, database: raw.health.db, source: 'real curl against isolated rebuilt binary; not operator Postgres', aestheticCount: raw.filters.aesthetics.length, collections: raw.collections.map(c => ({ slug: c.slug, count: c.count })), productCount: raw.catalog.products.length, types, sizes: raw.filters.sizes, commerceProducts: raw.products.length, previewPricePolicy: { Tee: 29, Longsleeve: 39, Hoodie: 54 } };
await writeFile(new URL('api-proof.json', output), JSON.stringify({ summary, commands: Object.keys(raw).map(e => `curl -fsS ${origin}/api/${e}`), raw }, null, 2));
console.log(JSON.stringify(summary));
