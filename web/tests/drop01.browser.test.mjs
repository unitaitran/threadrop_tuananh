import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { installReadRateLimitRetry, launchChromium, preparePageCapture } from './playwright-browser.mjs';
import { loadConfiguredPreviewCatalog, assertConfiguredPreviewOptions } from './preview-contract.mjs';
const origin = process.env.STOREFRONT_URL || 'http://localhost:5180';
const output = process.env.DROP_EVIDENCE_DIR;
let browser;
const report = { origin, source: 'Live prepared Preview catalog (20 variants/design), read-only storefront API', cases: [], captures: [], ownedPids: [], errors: [] };
const catalog = await loadConfiguredPreviewCatalog(origin);
const previewProducts = catalog.products.filter(product => product.isPreview && product.commerceSlug === null);
const featured = previewProducts.find(product => product.isNew) || previewProducts[0];
const featuredCollection = catalog.collections.find(collection => collection.slug === featured.collection);
const featuredColor = featured.colors[0];
before(async () => {
  if (output) await mkdir(output, { recursive: true });
  browser = await launchChromium({ liveOrigin: origin });
  const session = await browser.newBrowserCDPSession();
  report.ownedPids = (await session.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id);
  await session.detach();
});
after(async () => {
  await browser?.close();
  if (output) await writeFile(`${output}/drop01-live-report.json`, JSON.stringify(report, null, 2));
});
async function capture(page, name) {
  report.captures.push({ name, ...await preparePageCapture(page) });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name}: horizontal overflow`);
  if (output) {
    await page.screenshot({ path: `${output}/${name}.png`, fullPage: true });
    await page.screenshot({ path: `${output}/${name}-viewport.png` });
  }
}
for (const width of [1440, 390, 1280, 2560]) {
  test(`live storefront renders ${featured.name} preview, collection, search and no cart writes at ${width}px`, async () => {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await installReadRateLimitRetry(page);
    const cartWrites = [];
    page.on('pageerror', e => report.errors.push(e.message));
    // Live reads are allowed; only the usual anonymous session bootstrap may POST.
    page.on('request', r => {
      const path = new URL(r.url()).pathname;
      if ((path.startsWith('/api/cart') && path !== '/api/cart/session' || path.startsWith('/api/orders')) && r.method() !== 'GET') cartWrites.push(`${r.method()} ${path}`);
    });
    try {
      await page.waitForTimeout(250);
      await page.goto(`${origin}/p/${featured.slug}`);
      await page.getByRole('heading', { name: featured.name, exact: true }).waitFor();
      const buy = page.locator('.store-product-buy');
      assert.match(await buy.innerText(), /Preview — not available to order/);
      assert.match(await buy.innerText(), new RegExp(String(featured.priceFrom)));
      assert.equal(await page.getByRole('button', { name: 'Add to bag', exact: true }).isDisabled(), true);
      const image = page.locator('.store-product-stage img');
      const expectedImage = featured.imagesByColor?.[featuredColor.name] || featured.image;
      assert.equal(await image.getAttribute('src'), expectedImage);
      await page.getByRole('button', { name: featuredColor.name, exact: true }).click();
      assert.equal(await page.getByRole('button', { name: featuredColor.name, exact: true }).getAttribute('aria-pressed'), 'true');
      await capture(page, `product-${width}-${featuredColor.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
      await page.waitForTimeout(250);
      await page.goto(`${origin}/shop?collection=${featured.collection}`);
      await page.getByRole('heading', { name: featuredCollection.name, exact: true }).waitFor();
      const expectedProducts = previewProducts.filter(product => product.collection === featured.collection).length;
      assert.ok(await page.locator('.store-product-card').count() >= expectedProducts);
      await capture(page, `collection-${width}`);
      await page.waitForTimeout(250);
      await page.goto(origin);
      await page.locator(`.tr-arrivals .tr-product a[href="/p/${featured.slug}"]`).waitFor();
      await capture(page, `home-${width}`);
      if (width === 1440) {
        await page.locator('.tr-header').getByRole('button', { name: 'Search', exact: true }).click();
        await page.locator('#home-search').fill(featured.name);
        await page.locator('dialog.tr-home-dialog').getByRole('button', { name: 'Search', exact: true }).click();
        await page.waitForURL('**/shop?q=*');
        await page.getByRole('heading', { name: featured.name, exact: true }).waitFor();
        assert.match(await page.locator('.store-product-card').innerText(), /Preview/);
        await capture(page, 'search-preview-1440');
      }
      assert.deepEqual(cartWrites, []);
      report.cases.push({ width, slug: featured.slug, image: expectedImage, collection: featured.collection, cartWrites: 0 });
    } finally { await context.close(); }
  });
}

test('all 35 source preview PDPs use their approved mockup and remain non-orderable', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await installReadRateLimitRetry(page);
  page.on('pageerror', e => report.errors.push(e.message));
  try {
    assert.equal(previewProducts.length, 35);
    for (const product of previewProducts) {

      assert.equal(product.commerceSlug, null, `${product.slug}: no orderable commerce slug`);
      await page.waitForTimeout(250);
      await page.goto(`${origin}/p/${product.slug}`);
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
      const image = page.locator('.store-product-stage img');
      assert.equal(await image.getAttribute('src'), product.imagesByColor?.[product.colors[0].name] || product.image);
      await image.evaluate(img => img.decode());
      assert.match(await page.locator('.store-product-buy').innerText(), /Preview — not available to order/);
      assert.equal(await page.getByRole('button', { name: 'Add to bag', exact: true }).isDisabled(), true);
      await assertConfiguredPreviewOptions(page,product);
      assert.equal(await page.getByRole('link', { name: /View print artwork/ }).count(), 0, `${product.slug}: no unapproved artwork asset`);
    }
    report.cases.push({ allPreviewProducts: previewProducts.length, orderableProducts: 0 });
    assert.deepEqual(report.errors, []);
  } finally { await context.close(); }
});
