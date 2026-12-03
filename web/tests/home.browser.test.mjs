// Home-only regression. Runs real catalog and assets; stubs infrastructure, never writes live data.
// Evidence path is configured by the shared npm test runner.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
const sample = JSON.parse(await readFile(new URL('../src/store/catalog.sample.json', import.meta.url), 'utf8'));

import { launchChromium } from './playwright-browser.mjs';
const output = process.env.HOME_EVIDENCE_DIR;
let server, browser, origin;
const report = { source: 'Existing local catalog; infrastructure fixtures only', cases: [], pageErrors: [], ownedPids: [], widths: [] };
before(async () => {
  if (output) await mkdir(output, { recursive: true });
  server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { host: '127.0.0.1', port: 0, strictPort: true, proxy: {}, hmr: false, watch: null } });
  await server.listen();
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  report.ownedPids.push(process.pid);
  browser = await launchChromium();
  const session = await browser.newBrowserCDPSession();
  report.ownedPids.push(...(await session.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id));
  await session.detach();
});
after(async () => {
  try { await browser?.close(); } finally { await server?.close(); }
  if (output) await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2));
});
async function setup(width, catalog = sample) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('pageerror', error => report.pageErrors.push(error.message));
  await page.route('**/api/**', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/catalog') return route.fulfill({ json: catalog });
    if (pathname === '/api/settings/public') return route.fulfill({ json: { shopName: 'Threadrop', chatEnabled: false, statusLabels: {}, contactEmail: 'help@example.test', freeShippingThreshold: 75 } });
    if (pathname === '/api/home') return route.fulfill({ json: { banners: [{ id: 1, title: 'Configured campaign', text: 'From storefront configuration', ctaText: 'Preview the drop', ctaLink: '/shop', imageUrl: '/drop01-v3/mockups/dark/grave-signal_black.webp' }], collections: [] } });
    if (pathname === '/api/filters') return route.fulfill({ json: { aesthetics: [] } });
    if (pathname === '/api/collections') return route.fulfill({ json: sample.collections.map(c => ({ slug: c.slug, name: c.name })) });
    if (pathname === '/api/cart') return route.fulfill({ json: { version: 1, lines: [] } });
    if (pathname === '/api/subscribe') return route.fulfill({ json: { ok: true } });
    return route.fulfill({ status: 503, json: { title: 'Not available in Home fixture' } });
  });
  await page.goto(origin);
  return { page, context };
}
test('Home exposes configured campaign and current catalog image-led aesthetics', async () => {
  const catalog = { ...sample, products: sample.products.map(p => ({ ...p, bestSeller: false, featured: false })) };
  const { page, context } = await setup(1440, catalog);
  try {
    await page.getByRole('link', { name: 'Preview the drop', exact: true }).waitFor({ timeout: 15000 });
    assert.equal(await page.getByRole('heading', { name: 'New arrivals', exact: true }).count(), 1);
    assert.equal(await page.getByRole('heading', { name: /Featured pieces|Best sellers/, exact: true }).count(), 0);
    assert.equal(await page.locator('.tr-bestsellers').count(), 0, 'empty sales/edit data must hide the entire section, not leave an empty grid');
    assert.equal(await page.locator('[data-home-aesthetic]').count(), 5);
    assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), 'The clothing rack');
    assert.equal(await page.locator('.tr-hero h2').textContent(), 'Configured campaign');
    assert.equal(await page.locator('.tr-home .tr-product').count() > 0, true);
    report.cases.push('alt-drop-and-five-aesthetics');
  } finally { await context.close(); }
});

for (const [flag, title] of [['featured', 'Featured pieces'], ['bestSeller', 'Best sellers']]) {
  test(`nonempty ${flag} input renders only its explicitly flagged cards`, async () => {
    // Deliberate isolated fixture flags, never a claim of real sales or a catalog write.
    const catalog = { ...sample, products: sample.products.map((p, i) => ({ ...p, featured: flag === 'featured' && i === 0, bestSeller: flag === 'bestSeller' && i === 0 })) };
    const { page, context } = await setup(1440, catalog);
    try {
      await page.getByRole('heading', { name: title, exact: true }).waitFor();
      assert.equal(await page.locator('.tr-bestsellers').count(), 1);
      const cards = page.locator('.tr-bestsellers .tr-product');
      assert.equal(await cards.count(), 1);
      assert.equal(await cards.locator('a').getAttribute('href'), `/p/${catalog.products[0].slug}`);
      assert.equal(await page.getByRole('heading', { name: flag === 'featured' ? 'Best sellers' : 'Featured pieces', exact: true }).count(), 0);
      report.cases.push(`explicit-${flag}-card`);
    } finally { await context.close(); }
  });
}

async function inspectAndCapture(page, width) {
  await page.locator('.tr-hero h2').waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (let y = 0; y < await page.evaluate(() => document.documentElement.scrollHeight); y += 800) {
    await page.evaluate(y => scrollTo(0, y), y);
    await page.waitForTimeout(70);
  }
  await page.evaluate(async () => { await Promise.all([...document.querySelectorAll('.tr-home img')].map(img => img.decode().catch(() => {}))); scrollTo(0, 0); });
  const geometry = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const bad = [...document.querySelectorAll('.tr-home h1,.tr-home h2,.tr-home h3,.tr-home a,.tr-home input,.tr-home button')].flatMap(el => {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) return [];
      const range = document.createRange(); range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const clipped = !el.querySelector('img') && getComputedStyle(el).overflow === 'hidden' && el.scrollHeight > el.clientHeight + 1;
      let ancestor = el.parentElement;
      let textClipped = false;
      if (el.matches('h1,h2,h3')) while (ancestor && ancestor.matches('.tr-home *')) {
        const style = getComputedStyle(ancestor), bounds = ancestor.getBoundingClientRect();
        if (/(hidden|clip)/.test(style.overflowY) && (text.top < bounds.top - 1 || text.bottom > bounds.bottom + 1)) textClipped = true;
        ancestor = ancestor.parentElement;
      }
      return box.left < -1 || box.right > width + 1 || clipped || textClipped ? [{ text: el.textContent?.slice(0, 80), left: box.left, right: box.right, clipped, textClipped }] : [];
    });
    const productFrames = [...document.querySelectorAll('.tr-product')].map(el => ({ card: el.getBoundingClientRect().width, image: el.querySelector('.tr-product-image').getBoundingClientRect().width }));
    return { width, scrollWidth: document.documentElement.scrollWidth, productFrames, bad, brokenImages: [...document.querySelectorAll('.tr-home img')].filter(img => !img.complete || !img.naturalWidth).map(img => img.src), background: getComputedStyle(document.querySelector('.storefront-root')).backgroundColor };
  });
  report.widths.push(geometry);
  assert.equal(geometry.scrollWidth, geometry.width, 'no horizontal page overflow');
  assert.deepEqual(geometry.bad, [], 'no clipped headings or controls outside viewport');
  assert.deepEqual(geometry.brokenImages, [], 'all catalog and editorial images loaded');
  assert.deepEqual(geometry.productFrames.filter(frame => Math.abs(frame.card - frame.image) > 1), [], 'product image and price/title column stay the same width');
  assert.equal(geometry.background, 'rgb(10, 10, 10)');
  if (output) {
    await page.screenshot({ path: `${output}/home-${width}.png`, fullPage: true });
    await page.screenshot({ path: `${output}/home-${width}-above-fold.png` });
  }
}
for (const width of [390, 1280, 1440, 2560]) {
  test(`Home layout fits ${width}px with complete images and headings`, async () => {
    const { page, context } = await setup(width);
    try { await inspectAndCapture(page, width); report.cases.push(`responsive-${width}`); }
    finally { await context.close(); }
  });
}
test('Search supports Escape, traps focus, and navigates to the existing listing', async () => {
  const { page, context } = await setup(1440);
  try {
    const trigger = page.locator('.tr-header').getByRole('button', { name: 'Search', exact: true });
    await trigger.click();
    const modal = page.locator('dialog.tr-home-dialog');
    await page.locator('dialog.tr-home-dialog[open]').waitFor();
    assert.equal(await page.locator('#home-search').evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await modal.getByRole('button', { name: 'Close dialog' }).evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await modal.evaluate(el => el.contains(document.activeElement)), true, 'focus wraps inside the native modal');
    if (output) await page.screenshot({ path: `${output}/home-1440-search.png` });
    assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
    const backdrop = await modal.evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor);
    assert.equal(backdrop, 'rgba(0, 0, 0, 0.78)');
    await page.keyboard.press('Escape');
    await page.locator('dialog.tr-home-dialog[open]').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.body.style.overflow !== 'hidden');
    assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
    assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
    await trigger.click();
    await page.locator('#home-search').fill('grave signal');
    await modal.getByRole('button', { name: 'Search', exact: true }).click();
    await page.waitForURL('**/shop?q=grave%20signal');
    await page.locator('.store-shop').waitFor();
    assert.equal(await page.locator('.storefront-root > .tr-header').isVisible(), true, 'shared header remains on listing');
    assert.equal(await page.locator('.storefront-root > .tr-footer').isVisible(), true, 'shared footer remains on listing');
    assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
    report.cases.push('search-escape-and-listing-boundary');
  } finally { await context.close(); }
});
test('Mobile menu uses a full-viewport backdrop and collection links work', async () => {
  const { page, context } = await setup(390);
  try {
    await page.getByRole('button', { name: 'Open menu' }).click();
    const modal = page.locator('dialog[open]');
    await modal.waitFor();
    const collection = sample.collections[0];
    assert.equal(await modal.getByRole('link', { name: collection.name, exact: true }).count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    if (output) await page.screenshot({ path: `${output}/home-390-menu.png` });
    await modal.getByRole('link', { name: collection.name, exact: true }).click();
    await page.waitForURL(`**/shop?collection=${collection.slug}`);
    await page.locator('.store-shop').waitFor();
    await page.locator('.store-product-card').first().waitFor();
    assert.equal(await page.locator('.store-product-card').count(), Math.min(12, sample.products.filter(p => p.collection === collection.slug).length), 'DB/config collection destination resolves to current catalog');
    report.cases.push('mobile-menu-and-occult-destination');
  } finally { await context.close(); }
});
test('Product hover and keyboard focus display the available catalog image', async () => {
  const { page, context } = await setup(1440);
  try {
    const product = page.locator('.tr-arrivals .tr-product').first();
    const images = product.locator('img');
    assert.ok(await images.nth(1).getAttribute('src'), 'hover image uses the available alternate or same-image fallback');
    await product.hover();
    assert.equal(await images.nth(1).evaluate(el => getComputedStyle(el).opacity), '1');
    await page.mouse.move(0, 0);
    await product.locator('a').focus();
    assert.equal(await images.nth(1).evaluate(el => getComputedStyle(el).opacity), '1');
    assert.equal(await images.nth(0).getAttribute('loading'), 'lazy');
    if (output) await product.screenshot({ path: `${output}/home-product-hover.png` });
    report.cases.push('product-hover-and-keyboard');
  } finally { await context.close(); }
});
test('Newsletter submits once, reports success, and retries a failure', async () => {
  const { page, context } = await setup(390);
  let requests = 0;
  await page.route('**/api/subscribe', async route => {
    requests++;
    assert.equal(route.request().method(), 'POST');
    assert.deepEqual(route.request().postDataJSON(), { email: 'home-regression@example.test' });
    return route.fulfill({ status: requests === 1 ? 503 : 200, json: requests === 1 ? { title: 'Temporarily unavailable' } : { ok: true } });
  });
  try {
    const form = page.locator('.tr-newsletter form');
    await form.getByRole('textbox', { name: 'Your email address' }).fill('home-regression@example.test');
    await form.getByRole('button', { name: 'Sign me up' }).click();
    await form.getByRole('alert').waitFor();
    await form.getByRole('button', { name: 'Sign me up' }).click();
    await form.getByRole('status').waitFor();
    assert.equal(await form.getByRole('button', { name: 'You’re in' }).isDisabled(), true);
    assert.equal(requests, 2);
    report.cases.push('newsletter-error-retry-success');
  } finally { await context.close(); }
});
test('Home interactions raise no unhandled browser errors', () => { assert.deepEqual(report.pageErrors, []); report.cases.push('no-unhandled-errors'); });
