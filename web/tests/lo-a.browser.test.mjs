import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchChromium } from './playwright-browser.mjs';
const origin = process.env.STOREFRONT_URL || 'http://localhost:5180';
const sample = JSON.parse(await readFile(new URL('../src/store/catalog.sample.json', import.meta.url), 'utf8'));

test('Shop and PDP prefer the preview API without merging stale JSON; empty success stays empty; outage falls back', async () => {
  const browser = await launchChromium();
  const context = await browser.newContext();
  try {
    const catalog = structuredClone(sample);
    catalog.products[0].name = 'API-owned title';
    let mode = 'ok';
    const page = await context.newPage();
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/catalog') return route.fulfill(mode === 'error' ? { status: 503, json: {} } : { json: mode === 'empty' ? { ...catalog, products: [] } : catalog });
      const json = path === '/api/collections' ? [] : path === '/api/filters' ? { aesthetics: [] }
        : path === '/api/cart/session' ? { token: 'fixture-session' } : path === '/api/cart' ? { lines: [], version: 0 } : path === '/api/settings/public' ? { chatEnabled: false } : [];
      return route.fulfill({ json });
    });
    await page.goto(`${origin}/shop`);
    await page.getByRole('heading', { name: 'API-owned title', exact: true }).waitFor({ timeout: 6000 });
    await page.goto(`${origin}/p/${catalog.products[0].slug}`);
    await page.getByRole('heading', { name: 'API-owned title', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add to bag', exact: true }).isDisabled(), true);
    const load = () => page.evaluate(async () => (await import('/src/store/useCatalog.ts')).loadCatalog());
    mode = 'empty';
    assert.equal((await load()).products.length, 0, 'valid empty API must never resurrect sample products');
    mode = 'error';
    assert.equal((await load()).products[0].name, sample.products[0].name);
    await page.route('**/api/products', route => route.fulfill({ json: [{ slug: 'legacy-fixture', name: 'Legacy fixture', type: 'Tee', aesthetic: 'Dark', priceFrom: 29, isNew: false, quickAdd: [], colors: [{ name: 'Black', hex: '#0A0A0A' }] }] }));
    const legacy = (await load()).products.find(p => p.slug === 'legacy-fixture');
    assert.deepEqual(legacy.sizes, [], 'old-API fallback must not fabricate S–XL');
    assert.equal(legacy.bestSeller, false, 'position in response is not a sales ranking');
    assert.equal(legacy.isNew, false);
  } finally { await context.close(); await browser.close(); }
});

async function fixture(page, catalog, settings = {}) {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const json = path === '/api/catalog' ? catalog : path === '/api/filters' ? { aesthetics: sample.aesthetics.map(a => a.name) }
      : path === '/api/collections' ? sample.collections : path === '/api/settings/public' ? { chatEnabled: false, ...settings }
      : path === '/api/cart/session' ? { token: 'fixture-session' } : path === '/api/cart' ? { lines: [], version: 0 }
      : path === '/api/home' ? { banners: [] } : [];
    return route.fulfill({ json });
  });
}

test('collection view groups all 35 designs under their five collections, and canonical-name links filter correctly', async () => {
  const browser = await launchChromium();
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await fixture(page, sample);
    await page.goto(`${origin}/shop?view=collections`);
    await page.locator('.store-product-card').first().waitFor();
    assert.equal(await page.locator('.shop-collection-group').count(), 5);
    for (const collection of sample.collections) {
      const group = page.locator(`[data-collection="${collection.slug}"]`);
      assert.match(await group.innerText(), new RegExp(collection.name));
      assert.equal(await group.locator('.store-product-card').count(), 7);
    }
    await page.goto(`${origin}/shop?aesthetic=Anime-inspired`);
    await page.getByRole('heading', { name: 'Anime-inspired', exact: true }).waitFor();
    assert.equal(await page.locator('.store-product-card').count(), 7);
    assert.equal(await page.getByRole('button', { name: 'Size', exact: true }).isDisabled(), true);
    assert.match(await page.getByRole('button', { name: 'Size', exact: true }).innerText(), /not confirmed/i);
  } finally { await context.close(); await browser.close(); }
});

test('confirmed sizes narrow by garment type, with no invented sizes for previews', async () => {
  const browser = await launchChromium();
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const catalog = structuredClone(sample);
    for (const [type, size] of [['Tee', 'M'], ['Hoodie', 'XL']]) {
      const p = catalog.products.find(p => p.type === type);
      Object.assign(p, { sizes: [size], isPreview: false, commerceSlug: p.slug });
    }
    await fixture(page, catalog);
    await page.goto(`${origin}/shop?type=Tee`);
    await page.locator('.store-product-card').first().waitFor();
    await page.getByRole('button', { name: 'Size', exact: true }).click();
    assert.deepEqual(await page.getByRole('listbox', { name: 'Size' }).getByRole('option').allTextContents(), ['All sizes', 'M']);
    await page.getByRole('option', { name: 'M', exact: true }).click();
    assert.equal(await page.locator('.store-product-card').count(), 1);
  } finally { await context.close(); await browser.close(); }
});

test('Home applies existing editorial config and hides the empty sales section, with null-safe defaults', async () => {
  const browser = await launchChromium();
  try {
    for (const configured of [true, false]) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        const catalog = { ...sample, products: sample.products.map(p => ({ ...p, featured: false, bestSeller: false })) };
        await fixture(page, catalog, { editorialLabel: configured ? 'Operator edit' : null, editorialTitle: configured ? 'Operator title\nSecond line' : null });
        await page.goto(origin);
        await page.locator('#home-editorial-title').waitFor();
        assert.equal((await page.locator('#home-editorial-title').textContent()).replace(/\s+/g, ' '), configured ? 'Operator title Second line' : 'Make some noise.');
        assert.match(await page.locator('.tr-editorial-copy .tr-kicker').textContent(), configured ? /Operator edit/ : /The grunge edit/);
        assert.equal(await page.locator('.tr-bestsellers').count(), 0);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});
