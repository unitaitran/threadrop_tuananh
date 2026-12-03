import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchChromium, installReadRateLimitRetry } from './playwright-browser.mjs';

const origin = process.env.STOREFRONT_URL || 'http://localhost:5180';
const sample = JSON.parse(await readFile(new URL('../public/drop01/catalog.json', import.meta.url), 'utf8'));

test('renamed live catalog preserves every slug and renders complete names in Shop, PDP and Search', { timeout: 90000 }, async () => {
  const browser = await launchChromium({ liveOrigin: origin });
  try {
    for (const width of [2560, 1280, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 } });
      try {
        const page = await context.newPage();
        await installReadRateLimitRetry(page);
        await page.goto(`${origin}/shop`);
        await page.locator('.tr-product h3').first().waitFor();
        while (await page.locator('.tr-product h3').count() < 35) {
          const count = await page.locator('.tr-product h3').count();
          await page.evaluate(() => document.querySelector('.shop-load-more button')?.click());
          await page.waitForFunction(previous => document.querySelectorAll('.tr-product h3').length > previous, count);
        }
        const names = await page.locator('.tr-product h3').allTextContents();
        assert.equal(names.length, 35);
        assert.deepEqual([...names].sort(), sample.products.map(p => p.name).sort());
        assert.ok(names.every(name => name.startsWith('Threadrop ') && !name.includes('Threadrop Threadrop')));
        const links = await page.locator('.tr-product > a').evaluateAll(els => els.map(e => e.getAttribute('href')));
        assert.deepEqual(links.sort(), sample.products.map(p => `/p/${p.slug}`).sort());
        const clipped = await page.locator('.tr-product h3').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map(e => e.textContent));
        assert.deepEqual(clipped, [], `clipped Shop names at ${width}`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        const product = [...sample.products].sort((a, b) => b.name.length - a.name.length)[0];
        await page.goto(`${origin}/p/${product.slug}`);
        const title = page.getByRole('heading', { name: product.name, exact: true });
        await title.waitFor();
        await page.evaluate(() => document.fonts.ready);
        // Condensed display fonts can paint below their line box with visible overflow.
        assert.equal(await title.evaluate(e => {
          const style = getComputedStyle(e);
          return e.scrollWidth > e.clientWidth + 1 ||
            (e.scrollHeight > e.clientHeight + 1 && ['hidden', 'clip'].includes(style.overflowY));
        }), false, `clipped PDP title at ${width}`);
        await page.locator('.tr-header button[aria-label="Search"]').click();
        await page.locator('#home-search').fill(product.name);
        await page.locator('dialog form').evaluate(form => form.requestSubmit());
        await page.waitForURL('**/shop?q=*');
        await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('q'), product.name);
        await page.locator('.tr-product h3').first().waitFor();
        assert.equal(await page.locator('.tr-product h3').count(), 1);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});
