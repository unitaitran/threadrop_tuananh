import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchChromium, expectFixtureResponse } from './playwright-browser.mjs';
const catalog = JSON.parse(await readFile(new URL('../src/store/catalog.sample.json', import.meta.url), 'utf8'));
let server, browser, origin;
before(async () => {
  server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { host: '127.0.0.1', port: 0, proxy: {} } });
  await server.listen(); origin = `http://127.0.0.1:${server.httpServer.address().port}`; browser = await launchChromium();
});
after(async () => { try { await browser?.close(); } finally { await server?.close(); } });
for (const path of ['/p/missing-design-fixture', '/route-does-not-exist']) {
  test(`${path}: noindex, one h1, and SPA recovery removes noindex`, async () => {
    const context = await browser.newContext(), page = await context.newPage();
    await page.route('**/api/**', route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      assert.equal(request.method(), 'GET', 'error routes must never create carts or mutate');
      if (pathname === '/api/products/missing-design-fixture') { expectFixtureResponse(request, 404); return route.fulfill({ status: 404, json: { title: 'Product not found' } }); }
      const fixtures = { '/api/catalog': catalog, '/api/settings/public': { shopName: 'Threadrop', chatEnabled: false }, '/api/filters': { aesthetics: [] }, '/api/collections': catalog.collections };
      assert.ok(Object.hasOwn(fixtures, pathname), `Unexpected ${pathname}`);
      return route.fulfill({ json: fixtures[pathname] });
    });
    try {
      await page.goto(`${origin}${path}`);
      await page.waitForFunction(() => document.querySelector('meta[name="robots"]')?.content.includes('noindex'), null, { timeout: 3000 });
      assert.equal(await page.locator('main h1').count(), 1);
      for (const width of [2560, 1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        if (process.env.NOTFOUND_EVIDENCE_DIR) {
          await mkdir(process.env.NOTFOUND_EVIDENCE_DIR, { recursive: true });
          await page.screenshot({ path: `${process.env.NOTFOUND_EVIDENCE_DIR}/${path.startsWith('/p/') ? 'missing-product' : 'unknown-route'}-${width}.png`, fullPage: true });
        }
      }
      await page.locator('main').getByRole('link', { name: 'Shop', exact: true }).click();
      await page.waitForFunction(() => location.pathname === '/shop' && !document.querySelector('meta[name="robots"]'));
      assert.equal(await page.title(), 'Shop — Threadrop');
    } finally { await context.close(); }
  });
}
