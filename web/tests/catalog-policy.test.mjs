import test from 'node:test';
import assert from 'node:assert/strict';
import { newVariantPrice } from '../src/lib/catalogPolicy.ts';
import { readFile } from 'node:fs/promises';

test('new options default to the canonical garment price without repricing saved variants', async () => {
  for (const [type, price] of [['Tee', 29], ['Longsleeve', 39], ['Hoodie', 54]]) {
    assert.equal(newVariantPrice(type), price);
    assert.equal(newVariantPrice(type, 47), 47, 'preserve operator/legacy prices');
  }
  assert.equal(newVariantPrice('Crew'), 38, 'retain legacy Crew default outside the new three-type price policy');
  const form = await readFile(new URL('../src/ops/ProductEdit.tsx', import.meta.url), 'utf8');
  assert.match(form, /newVariantPrice\(productType, prevVariants\[0\]\?\.price\)/);
  assert.match(form, /syncVariantsWithOptions\(nextOpts, cur\.variants, prevOpts, defaultBlankId, defaultSupplierId, cur\.type\)/);
});
