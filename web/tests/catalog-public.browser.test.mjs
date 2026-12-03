import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { installReadRateLimitRetry, launchChromium, preparePageCapture } from './playwright-browser.mjs';
import { loadConfiguredPreviewCatalog, assertConfiguredPreviewOptions } from './preview-contract.mjs';

const origin = process.env.STOREFRONT_URL || 'http://localhost:5180';
const evidence = process.env.DROP_EVIDENCE_DIR;
const catalog = await loadConfiguredPreviewCatalog(origin);

test('official 35 previews: live Shop, Home destinations, every filter and PDP (no mocked requests)', { timeout: 600000 }, async () => {
  const browser = await launchChromium({ liveOrigin: origin });
  const report = { mockedRequests: 0, widths: [], pdps: 0, filters: 0, captures: [], ownedPids: [], pageErrors: [], cartWrites: [] };
  const session = await browser.newBrowserCDPSession();
  report.ownedPids = (await session.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id);
  await session.detach();
  try {
    if (evidence) await mkdir(evidence, { recursive: true });
    for (const width of [2560, 1440, 1280, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
      try {
        const page = await context.newPage();
        await installReadRateLimitRetry(page);
        page.on('pageerror', error => report.pageErrors.push(error.message));
        page.on('request', req => {
          const path = new URL(req.url()).pathname;
          if (req.method() !== 'GET' && ((path.startsWith('/api/cart') && path !== '/api/cart/session') || path.startsWith('/api/orders'))) report.cartWrites.push(path);
        });
        await page.goto(`${origin}/shop`);
        await page.locator('.store-product-card').first().waitFor();
        assert.match(await page.locator('.shop-results-head').innerText(), /of 35 pieces/);
        while (await page.locator('.store-product-card').count() < 35) {
          const count = await page.locator('.store-product-card').count();
          // Click without scrolling: scrolling the sentinel can auto-load and
          // detach this button before Playwright's actionability check finishes.
          await page.evaluate(() => document.querySelector('.shop-load-more button')?.click());
          await page.waitForFunction(previous => document.querySelectorAll('.store-product-card').length > previous, count);
        }
        assert.equal(await page.locator('.store-product-card').count(), 35);
        const slugs = await page.locator('.store-product-card').evaluateAll(cards => cards.map(card => card.querySelector('a[href^="/p/"]').getAttribute('href').slice(3)));
        assert.deepEqual(slugs.sort(), catalog.products.map(p => p.slug).sort());
        report.captures.push({ page: 'Shop', width, ...await preparePageCapture(page) });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        if (evidence) await page.screenshot({ path: `${evidence}/shop-${width}-live.png`, fullPage: true });
        await page.goto(origin);
        await page.locator('[data-home-aesthetic]').first().waitFor();
        assert.deepEqual(await page.locator('[data-home-aesthetic]').evaluateAll(links => links.map(a => a.getAttribute('href'))), catalog.aesthetics.map(a => `/shop?aesthetic=${a.slug}`));
        report.captures.push({ page: 'Home', width, ...await preparePageCapture(page) });
        if (evidence) await page.screenshot({ path: `${evidence}/home-${width}-live.png`, fullPage: true });
        if (width === 1440) {
          for (const [key, groups] of [['aesthetic', catalog.aesthetics], ['collection', catalog.collections]]) {
            for (const group of groups) {
              await page.goto(`${origin}/shop?${key}=${group.slug}`);
              await page.getByRole('heading', { name: group.name, exact: true }).waitFor();
              assert.equal(await page.locator('.store-product-card').count(), 7);
              report.filters++;
            }
          }
          for (const product of catalog.products) {
            await page.goto(`${origin}/p/${product.slug}`);
            await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
            assert.equal(await page.getByRole('button', { name: 'Add to bag', exact: true }).isDisabled(), true);
            assert.equal(await page.locator('.store-product-stage img').getAttribute('src'), product.imagesByColor[product.colors[0].name]);
            await page.locator('.store-product-stage img').evaluate(img => img.decode());
            assert.match(await page.locator('.store-product-price').innerText(), new RegExp(String(product.priceFrom)));
            await assertConfiguredPreviewOptions(page,product);
            report.pdps++;
          }
        }
        report.widths.push(width);
      } finally { await context.close(); }
    }
    assert.deepEqual(report.pageErrors, []);
    assert.deepEqual(report.cartWrites, []);
  } finally {
    await browser.close();
    if (evidence) await writeFile(`${evidence}/catalog-public-live-report.json`, JSON.stringify(report, null, 2));
  }
});
